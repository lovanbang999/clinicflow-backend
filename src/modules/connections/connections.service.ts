import { HttpStatus, Injectable } from '@nestjs/common';
import { ConnectionJob, JobKind } from '@prisma/client';
import { checkPdf } from 'src/common/crypto/pdf-signature';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { Permission } from 'src/common/permissions/permissions';
import type { AuthUser } from 'src/common/types/express';
import {
  Connection,
  CONNECTIONS,
  providerOf,
} from 'src/config/connections.config';
import { jobRow } from 'src/core/connections/connection-jobs';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { ConnectionWorker } from './connection-worker';

const KINDS: Record<Exclude<Connection, 'PAYMENT'> | 'MESSAGE', JobKind[]> = {
  PRESCRIPTION: ['SEND_PRESCRIPTION'],
  SIGNATURE: ['SIGN_RECORD', 'SIGN_PRESCRIPTION', 'SIGN_ADDENDUM'],
  INVOICE: ['SEND_INVOICE'],
  MESSAGE: ['SEND_MESSAGE'],
};

/** Besides the owner, who may send again what they are responsible for. */
const RESENDERS: Record<JobKind, Permission> = {
  SIGN_RECORD: 'emr.sign',
  SIGN_PRESCRIPTION: 'emr.sign',
  SIGN_ADDENDUM: 'emr.sign',
  SEND_PRESCRIPTION: 'emr.sign',
  SEND_INVOICE: 'invoice.edit',
  SEND_MESSAGE: 'settings.edit',
};

/** The first failure is often over a minute later. The third one is a problem. */
const PATIENCE = 3;
const LIST_SIZE = 100;

/** What the clinic is connected to, what waits, and sending it again. */
@Injectable()
export class ConnectionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly worker: ConnectionWorker,
  ) {}

  async overview() {
    const [counts, problems, payments] = await Promise.all([
      this.prisma.connectionJob.groupBy({
        by: ['kind', 'status'],
        _count: true,
        _max: { doneAt: true },
      }),
      this.prisma.connectionJob.findMany({
        where: {
          OR: [
            { status: 'REFUSED' },
            { status: 'WAITING', attempts: { gte: PATIENCE } },
          ],
        },
        select: jobRow,
        orderBy: { createdAt: 'desc' },
        take: LIST_SIZE,
      }),
      this.prisma.qrPayment.groupBy({
        by: ['status'],
        _count: true,
        _max: { receivedAt: true },
      }),
    ]);
    const last = (dates: (Date | null)[]) =>
      dates.reduce((a, b) => (!a || (b && b > a) ? b : a), null);
    const connections = [...CONNECTIONS, 'MESSAGE' as const].map((name) => {
      const provider = providerOf(name);
      const state = {
        name,
        /** The interface has words for these three. */
        mode:
          provider === 'none'
            ? ('NONE' as const)
            : provider === 'simulator' || provider === 'server'
              ? ('SIMULATED' as const)
              : ('REAL' as const),
      };
      if (name === 'PAYMENT') {
        const of = (...statuses: string[]) =>
          payments.filter(({ status }) => statuses.includes(status));
        const sum = (rows: { _count: number }[]) =>
          rows.reduce((total, row) => total + row._count, 0);
        return {
          ...state,
          waiting: sum(of('WAITING')),
          refused: sum(of('NEEDS_CHECK')),
          done: sum(of('PAID', 'SETTLED')),
          lastDoneAt: last(of('PAID').map((row) => row._max.receivedAt)),
        };
      }
      const mine = counts.filter(({ kind }) => KINDS[name].includes(kind));
      const count = (status: string) =>
        mine
          .filter((row) => row.status === status)
          .reduce((total, row) => total + row._count, 0);
      return {
        ...state,
        waiting: count('WAITING'),
        refused: count('REFUSED'),
        done: count('DONE'),
        lastDoneAt: last(mine.map((row) => row._max.doneAt)),
      };
    });
    return { connections, problems };
  }

  /** Now, and not after the wait. The answer is on the job that comes back. */
  async retry(id: string, user: AuthUser) {
    const job = await this.prisma.connectionJob.findUnique({ where: { id } });
    if (!job) {
      throw new ApiException(
        'CONNECTION.NOT_FOUND',
        'There is nothing to send with this number',
        HttpStatus.NOT_FOUND,
      );
    }
    this.requireMine(job, user);
    // One that is on its way right now is left alone
    await this.prisma.connectionJob.updateMany({
      where: { id, attempts: job.attempts, status: { not: 'DONE' } },
      data: { status: 'WAITING', nextTryAt: new Date() },
    });
    await this.worker.run({ id });
    return this.prisma.connectionJob.findUniqueOrThrow({
      where: { id },
      select: jobRow,
    });
  }

  private requireMine({ kind }: ConnectionJob, { permissions }: AuthUser) {
    if (
      permissions.includes('settings.edit') ||
      permissions.includes(RESENDERS[kind])
    ) {
      return;
    }
    throw new ApiException(
      'CONNECTION.NOT_YOURS',
      'Another role sends this again',
      HttpStatus.FORBIDDEN,
    );
  }

  /** Whether a file was signed here, and is still what was signed. */
  async checkDocument(content: Buffer | undefined) {
    const found = content && checkPdf(content);
    if (!found) {
      throw new ApiException(
        'SIGNED_DOCUMENT.NO_SIGNATURE',
        'There is no electronic signature in this file',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    const known = await this.prisma.signedDocument.findFirst({
      where: { certificate: found.certificate },
      select: { id: true },
    });
    const { isIntact, signerName, signedAt, stampedAt } = found;
    return {
      isIntact,
      /** Anybody can make a certificate with the name of a doctor on it. */
      isFromHere: !!known,
      signerName,
      signedAt: stampedAt ?? signedAt,
    };
  }
}
