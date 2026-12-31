import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { ConnectionJob, JobKind, Prisma } from '@prisma/client';
import {
  NotReadyError,
  RefusedError,
  UnreachableError,
} from 'src/core/connections/connection-errors';
import type { SentBack } from 'src/core/connections/providers';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { InvoiceHandler } from './invoice.handler';
import { MessageHandler } from './message.handler';
import { PrescriptionHandler } from './prescription.handler';
import { SignatureHandler } from './signature.handler';

export interface JobHandler {
  /** False: no provider. The jobs stay until there is one. */
  readonly isConnected: boolean;
  /** Runs again when the answer got lost, so twice has to mean once. */
  handle(job: ConnectionJob): Promise<SentBack>;
}

const EVERY_MS = 10_000;
const AT_ONCE = 50;
const MINUTE = 60_000;
/** Longer than any request may take. A job that is taken is not taken again before. */
const TAKEN_MS = 2 * MINUTE;
/** After each failure, in minutes. The last one goes on until it works. */
const WAITS = [1, 5, 15, 60, 240, 720];

export const waitAfter = (attempts: number): number =>
  WAITS[Math.min(attempts, WAITS.length) - 1] * MINUTE;

/** Sends what is in connection_jobs. Several backends may do it at the same time. */
@Injectable()
export class ConnectionWorker {
  private readonly logger = new Logger(ConnectionWorker.name);
  private readonly handlers: Record<JobKind, JobHandler>;
  private isRunning = false;

  constructor(
    private readonly prisma: PrismaService,
    signatures: SignatureHandler,
    prescriptions: PrescriptionHandler,
    invoices: InvoiceHandler,
    messages: MessageHandler,
  ) {
    this.handlers = {
      SIGN_RECORD: signatures,
      SIGN_PRESCRIPTION: signatures,
      SIGN_ADDENDUM: signatures,
      SEND_PRESCRIPTION: prescriptions,
      SEND_INVOICE: invoices,
      SEND_MESSAGE: messages,
    };
  }

  @Interval(EVERY_MS)
  async tick(): Promise<void> {
    if (process.env.CONNECTION_WORKER === 'off' || this.isRunning) return;
    this.isRunning = true;
    try {
      await this.run();
    } catch (error) {
      this.logger.error('Sending to other systems stopped', error);
    } finally {
      this.isRunning = false;
    }
  }

  /** Everything that is due now. Returns how many were tried. */
  async run(where: Prisma.ConnectionJobWhereInput = {}): Promise<number> {
    const kinds = Object.values(JobKind).filter(
      (kind) => this.handlers[kind].isConnected,
    );
    const due = await this.prisma.connectionJob.findMany({
      where: {
        AND: [where],
        kind: { in: kinds },
        status: 'WAITING',
        nextTryAt: { lte: new Date() },
      },
      orderBy: [{ nextTryAt: 'asc' }, { createdAt: 'asc' }],
      take: AT_ONCE,
    });
    let tried = 0;
    for (const { id, attempts } of due) {
      // Whoever changes the number first has the job
      const [job] = await this.prisma.connectionJob.updateManyAndReturn({
        where: { id, attempts, status: 'WAITING' },
        data: {
          attempts: { increment: 1 },
          nextTryAt: new Date(Date.now() + TAKEN_MS),
        },
      });
      if (!job) continue;
      tried++;
      await this.send(job);
    }
    return tried;
  }

  private async send(job: ConnectionJob): Promise<void> {
    const result = await this.resultOf(job);
    // Gone: an invoice that was replaced before anybody got it
    await this.prisma.connectionJob.updateMany({
      where: { id: job.id, attempts: job.attempts },
      data: result,
    });
  }

  private async resultOf(
    job: ConnectionJob,
  ): Promise<Prisma.ConnectionJobUpdateManyMutationInput> {
    try {
      const { externalRef, answer } = await this.handlers[job.kind].handle(job);
      return {
        status: 'DONE',
        doneAt: new Date(),
        problem: null,
        answer,
        externalRef,
        payload: Prisma.DbNull,
      };
    } catch (error) {
      const next = (ms: number) => new Date(Date.now() + ms);
      if (error instanceof NotReadyError) {
        return { problem: error.problem, nextTryAt: next(MINUTE) };
      }
      if (error instanceof RefusedError) {
        const { problem, answer } = error;
        this.logger.warn(`${job.kind} ${job.label} refused: ${problem}`);
        return { status: 'REFUSED', problem, answer };
      }
      const nextTryAt = next(waitAfter(job.attempts));
      if (error instanceof UnreachableError) {
        return { problem: 'NO_ANSWER', answer: error.answer, nextTryAt };
      }
      this.logger.error(`${job.kind} ${job.label} failed`, error);
      return { problem: 'FAILED', answer: null, nextTryAt };
    }
  }
}
