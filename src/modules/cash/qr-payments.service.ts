import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Prisma, QrPayment } from '@prisma/client';
import { randomBytes } from 'crypto';
import { isNoticeRight } from 'src/common/crypto/notice-signature';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import { I_PAYMENT_PROVIDER } from 'src/core/connections/providers';
import type { PaymentProvider } from 'src/core/connections/providers';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { VisitDesk } from 'src/core/visits/visit-desk';
import { VisitReader } from 'src/core/visits/visit-reader';
import { VisitNoticesService } from 'src/modules/visits/visit-notices.service';
import type { PaymentNoticeDto, QrPaymentDto } from './cash.dto';

const VALID_MS = 15 * 60_000;

const paymentRow = {
  id: true,
  code: true,
  visitId: true,
  amount: true,
  status: true,
  qrText: true,
  expiresAt: true,
  receivedAmount: true,
  receivedAt: true,
  receiptId: true,
  problem: true,
  bankRef: true,
} as const satisfies Prisma.QrPaymentSelect;

/**
 * Payments by QR code. Only a notice that the provider has signed says that
 * money came in, never the screen of the patient. The receipt is made here, so
 * the cashier does not have to compare amounts.
 */
@Injectable()
export class QrPaymentsService {
  private readonly logger = new Logger(QrPaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly desk: VisitDesk,
    private readonly reader: VisitReader,
    private readonly notices: VisitNoticesService,
    @Inject(I_PAYMENT_PROVIDER)
    private readonly provider: PaymentProvider | null,
  ) {}

  /** For the button: whether there is a provider, and a real one. */
  options() {
    return {
      isConnected: !!this.provider,
      isSimulated: !!this.provider && !this.provider.isReal,
    };
  }

  async create(
    visitId: string,
    { chargeIds, amount }: QrPaymentDto,
    user: AuthUser,
  ) {
    const provider = this.requireProvider();
    const ids = [...new Set(chargeIds)];
    const due = await this.prisma.chargeItem.aggregate({
      where: { visitId, id: { in: ids }, status: { in: ['UNPAID', 'OWED'] } },
      _sum: { amount: true },
      _count: true,
    });
    if (due._count !== ids.length || due._sum.amount !== amount) {
      throw new ApiException(
        'BILLING.AMOUNT_CHANGED',
        `The amount is ${due._sum.amount ?? 0} now`,
        HttpStatus.CONFLICT,
        'No QR code was made',
        { amount: due._sum.amount ?? 0 },
      );
    }
    const code = `SW${randomBytes(5).toString('hex').toUpperCase()}`;
    const expiresAt = new Date(Date.now() + VALID_MS);
    let made: { providerRef: string; qrText: string };
    try {
      made = await provider.create({ code, amount, expiresAt });
    } catch (error) {
      this.logger.warn(`No QR code: ${String(error)}`);
      throw new ApiException(
        'QR_PAYMENT.NO_ANSWER',
        'The payment provider does not answer',
        HttpStatus.SERVICE_UNAVAILABLE,
        'Take the money in another way',
      );
    }
    // One code on the screen at a time
    await this.prisma.qrPayment.updateMany({
      where: { visitId, status: 'WAITING' },
      data: { status: 'CANCELLED' },
    });
    const { id } = await this.prisma.qrPayment.create({
      data: {
        code,
        visitId,
        chargeIds: ids,
        amount,
        expiresAt,
        providerRef: made.providerRef,
        qrText: made.qrText,
        createdById: user.id,
      },
    });
    return this.read(id);
  }

  async read(id: string) {
    const payment = await this.prisma.qrPayment.findUnique({
      where: { id },
      select: paymentRow,
    });
    if (!payment) this.refuseMissing();
    return {
      ...payment,
      isExpired: payment.status === 'WAITING' && payment.expiresAt < new Date(),
      isSimulated: this.options().isSimulated,
    };
  }

  async cancel(id: string) {
    await this.prisma.qrPayment.updateMany({
      where: { id, status: 'WAITING' },
      data: { status: 'CANCELLED' },
    });
    return this.read(id);
  }

  /** As if the patient had paid. The notice comes back the usual way. */
  async simulate(id: string, amount?: number) {
    const provider = this.requireProvider();
    const { code } = await this.read(id);
    if (!provider.simulate) {
      throw new ApiException(
        'QR_PAYMENT.NOT_SIMULATED',
        'Real payments cannot be simulated',
        HttpStatus.CONFLICT,
      );
    }
    await provider.simulate(code, amount).catch((error: unknown) => {
      this.logger.warn(`Not simulated: ${String(error)}`);
      throw new ApiException(
        'QR_PAYMENT.NO_ANSWER',
        'The payment provider does not answer',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    });
    return this.read(id);
  }

  /** Money that came in and has no receipt. */
  async problems() {
    const payments = await this.prisma.qrPayment.findMany({
      where: { status: 'NEEDS_CHECK' },
      select: paymentRow,
      orderBy: { receivedAt: 'desc' },
    });
    const visits = await this.prisma.visit.findMany({
      where: { id: { in: payments.map((p) => p.visitId) } },
      select: {
        id: true,
        code: true,
        patientProfile: { select: { fullName: true } },
      },
    });
    const visitOf = new Map(visits.map((visit) => [visit.id, visit]));
    return payments.map((payment) => ({
      ...payment,
      visit: visitOf.get(payment.visitId) ?? null,
    }));
  }

  async settle(id: string, note: string, user: AuthUser) {
    const { count } = await this.prisma.qrPayment.updateMany({
      where: { id, status: 'NEEDS_CHECK' },
      data: {
        status: 'SETTLED',
        settledNote: note,
        settledById: user.id,
        settledAt: new Date(),
      },
    });
    if (!count) this.refuseMissing();
    return this.read(id);
  }

  // ── The provider reports money ─────────────────────────────────────────

  /** Every good notice is answered with "yes", or the provider sends it for days. */
  async receive(
    notice: PaymentNoticeDto,
    timestamp: string | undefined,
    signature: string | undefined,
  ) {
    const { code, amount, bankRef } = notice;
    const secret = this.provider?.secret ?? '';
    if (
      !isNoticeRight({ code, amount, bankRef }, secret, timestamp, signature)
    ) {
      this.logger.warn('A notice about money with a wrong signature');
      throw new ApiException(
        'QR_PAYMENT.BAD_SIGNATURE',
        'The signature is wrong',
        HttpStatus.UNAUTHORIZED,
      );
    }
    const payment = await this.claim(notice);
    if (payment && ['WAITING', 'CANCELLED'].includes(payment.status)) {
      await this.book(payment, amount);
    }
    return { received: true };
  }

  /** Ties the transfer to its QR code. Null: nothing is left to do for it. */
  private async claim({
    code,
    amount,
    bankRef,
  }: PaymentNoticeDto): Promise<QrPayment | null> {
    const known = await this.prisma.qrPayment.findUnique({
      where: { bankRef },
    });
    // The same notice again. If it was not finished the first time, now
    if (known) return known;
    const payment = await this.prisma.qrPayment.findUnique({
      where: { code },
    });
    if (!payment) this.refuseMissing();
    const received = {
      bankRef,
      receivedAmount: amount,
      receivedAt: new Date(),
    };
    try {
      const [claimed] = await this.prisma.qrPayment.updateManyAndReturn({
        where: { id: payment.id, bankRef: null },
        data: received,
      });
      if (claimed) return claimed;
      // A second transfer with the same code: somebody has to give it back
      await this.prisma.qrPayment.create({
        data: {
          ...received,
          code: `${code}-${bankRef}`,
          visitId: payment.visitId,
          chargeIds: payment.chargeIds,
          amount: payment.amount,
          qrText: payment.qrText,
          providerRef: payment.providerRef,
          expiresAt: payment.expiresAt,
          createdById: payment.createdById,
          status: 'NEEDS_CHECK',
          problem: 'PAID_TWICE',
        },
      });
      return null;
    } catch (error) {
      // Two notices about one transfer at the same moment: the other one has it
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return this.prisma.qrPayment.findUnique({ where: { bankRef } });
      }
      throw error;
    }
  }

  private async book(payment: QrPayment, received: number): Promise<void> {
    const { id, visitId, chargeIds, amount, bankRef, createdById } = payment;
    const finish = (data: Prisma.QrPaymentUpdateManyMutationInput) =>
      this.prisma.qrPayment.updateMany({
        where: { id, status: { in: ['WAITING', 'CANCELLED'] } },
        data,
      });
    if (received !== amount) {
      await finish({ status: 'NEEDS_CHECK', problem: 'WRONG_AMOUNT' });
      return;
    }
    let receiptId: string;
    try {
      receiptId = await this.desk.receipt(
        visitId,
        'PAY',
        {
          chargeIds,
          amount,
          method: 'BANK_TRANSFER',
          transactionRef: bankRef!,
          // The same payment again gives the same receipt
          idempotencyKey: id,
        },
        createdById,
      );
    } catch (error) {
      // Refused: paid in cash meanwhile, or a line changed. The money is here
      if (!(error instanceof HttpException)) throw error;
      this.logger.warn(`${payment.code} was not booked: ${error.message}`);
      await finish({ status: 'NEEDS_CHECK', problem: 'NOTHING_DUE' });
      return;
    }
    await finish({ status: 'PAID', receiptId });
    const people = await this.reader.people(visitId);
    if (people) {
      this.notices.moved(visitId, [people.doctorId, people.currentDoctorId]);
    }
  }

  private requireProvider(): PaymentProvider {
    if (this.provider) return this.provider;
    throw new ApiException(
      'QR_PAYMENT.NOT_CONNECTED',
      'No payment provider is connected',
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }

  private refuseMissing(): never {
    throw new ApiException(
      'QR_PAYMENT.NOT_FOUND',
      'There is no such payment',
      HttpStatus.NOT_FOUND,
    );
  }
}
