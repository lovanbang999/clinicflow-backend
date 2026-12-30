import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { dayOf } from 'src/common/dto/fields';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import { formatSequenceCode } from 'src/common/utils/code.util';
import {
  getClinicDateString,
  getClinicTodayUtc,
} from 'src/common/utils/date.util';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { SequenceService } from 'src/core/database/sequence.service';
import { VisitReader } from 'src/core/visits/visit-reader';
import {
  AdjustInvoiceDto,
  BuyerDto,
  ReplaceInvoiceDto,
  SingleInvoiceDto,
} from './cash.dto';

type Tx = Prisma.TransactionClient;

const invoiceRow = {
  lines: true,
  original: { select: { number: true } },
  corrections: { select: { id: true, number: true, kind: true } },
} as const satisfies Prisma.TaxInvoiceInclude;

const buyerOf = (dto: BuyerDto) => ({
  buyerName: dto.buyerName || null,
  buyerTaxCode: dto.buyerTaxCode || null,
  buyerAddress: dto.buyerAddress || null,
  buyerEmail: dto.buyerEmail || null,
});

/**
 * Electronic invoices for money that was received. They wait here until the
 * provider of INT-03 sends them. A line of a receipt is on one invoice only.
 */
@Injectable()
export class TaxInvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequence: SequenceService,
    private readonly reader: VisitReader,
  ) {}

  async list(day?: string) {
    const invoices = await this.prisma.taxInvoice.findMany({
      where: { day: day ? dayOf(day) : getClinicTodayUtc() },
      include: invoiceRow,
      orderBy: { createdAt: 'desc' },
    });
    const names = await this.reader.names(invoices.map((i) => i.createdById));
    return invoices.map((invoice) => ({
      ...invoice,
      createdBy: names.get(invoice.createdById) ?? null,
    }));
  }

  /** For patients who want an invoice of their own. */
  single({ receiptIds, ...buyer }: SingleInvoiceDto, user: AuthUser) {
    return this.create(user, async (tx) => {
      const lines = await this.openLines(tx, {
        receiptId: { in: receiptIds },
      });
      const visits = new Set(lines.map((l) => l.receipt.visitId));
      if (visits.size > 1) {
        throw new ApiException(
          'INVOICE.ONE_PATIENT',
          'One invoice is for one visit',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      return {
        kind: 'SINGLE' as const,
        day: getClinicTodayUtc(),
        visitId: [...visits][0],
        ...buyerOf(buyer),
        ...this.linesData(lines),
      };
    });
  }

  /** Everybody who did not ask for one: together, once a day. */
  daily(day: string, user: AuthUser) {
    const from = new Date(`${day}T00:00:00+07:00`);
    return this.create(user, async (tx) => ({
      kind: 'DAILY' as const,
      day: dayOf(day),
      ...this.linesData(
        await this.openLines(tx, {
          receipt: {
            createdAt: { gte: from, lt: new Date(from.getTime() + 86_400_000) },
          },
        }),
      ),
    }));
  }

  /** Wrong name or tax code: a new invoice takes the place of the old one. */
  replace(id: string, { reason, ...buyer }: ReplaceInvoiceDto, user: AuthUser) {
    return this.create(user, async (tx) => {
      const original = await this.lock(tx, id);
      if (original.kind === 'DAILY' || original.kind === 'ADJUSTMENT') {
        throw new ApiException(
          'INVOICE.CANNOT_REPLACE',
          'Only an invoice for one patient can be replaced',
          HttpStatus.CONFLICT,
        );
      }
      await tx.taxInvoice.update({
        where: { id },
        data: { status: 'REPLACED' },
      });
      // The new invoice holds the receipt lines from now on
      await tx.taxInvoiceLine.updateMany({
        where: { invoiceId: id },
        data: { receiptLineId: null },
      });
      return {
        kind: 'REPLACEMENT' as const,
        day: getClinicTodayUtc(),
        visitId: original.visitId,
        originalId: id,
        reason,
        amount: original.amount,
        ...buyerOf(buyer),
        lines: {
          create: original.lines.map((l) => ({
            receiptLineId: l.receiptLineId,
            name: l.name,
            quantity: l.quantity,
            amount: l.amount,
          })),
        },
      };
    });
  }

  /** Money was given back after the invoice: the difference, below zero. */
  adjust(id: string, { refundId, reason }: AdjustInvoiceDto, user: AuthUser) {
    return this.create(user, async (tx) => {
      const original = await this.lock(tx, id);
      const invoiced = await tx.receiptLine.findMany({
        where: {
          id: { in: original.lines.flatMap((l) => l.receiptLineId ?? []) },
        },
        select: { chargeId: true },
      });
      const lines = await tx.receiptLine.findMany({
        where: {
          receiptId: refundId,
          receipt: { kind: 'REFUND' },
          taxLine: null,
          chargeId: { in: invoiced.map((l) => l.chargeId) },
        },
      });
      if (lines.length === 0) this.refuseNothing();
      return {
        kind: 'ADJUSTMENT' as const,
        day: getClinicTodayUtc(),
        visitId: original.visitId,
        originalId: id,
        reason,
        buyerName: original.buyerName,
        buyerTaxCode: original.buyerTaxCode,
        buyerAddress: original.buyerAddress,
        buyerEmail: original.buyerEmail,
        amount: -lines.reduce((sum, l) => sum + l.amount, 0),
        lines: {
          create: lines.map((l) => ({
            receiptLineId: l.id,
            name: l.name,
            quantity: l.quantity,
            amount: -l.amount,
          })),
        },
      };
    });
  }

  // ── Helpers ────────────────────────────────────────────────────────────

  private async create(
    user: AuthUser,
    prepare: (
      tx: Tx,
    ) => Promise<
      Omit<
        Prisma.TaxInvoiceUncheckedCreateInput,
        'id' | 'number' | 'createdById'
      >
    >,
  ) {
    const prefix = `HD${getClinicDateString().slice(2, 4)}-`;
    return this.prisma.$transaction(async (tx) => {
      const data = await prepare(tx);
      return tx.taxInvoice.create({
        data: {
          ...data,
          number: formatSequenceCode(
            prefix,
            await this.sequence.generateNextSequence(prefix, tx),
          ),
          createdById: user.id,
        },
        include: invoiceRow,
      });
    });
  }

  /** Paid, not given back, and on no invoice yet. */
  private openLines(tx: Tx, where: Prisma.ReceiptLineWhereInput) {
    return tx.receiptLine.findMany({
      where: {
        AND: [where, { receipt: { kind: 'PAYMENT' } }],
        taxLine: null,
        amount: { gt: 0 },
        charge: { status: { not: 'REFUNDED' } },
      },
      include: { receipt: { select: { visitId: true } } },
    });
  }

  private linesData(
    lines: { id: string; name: string; quantity: number; amount: number }[],
  ) {
    if (lines.length === 0) this.refuseNothing();
    return {
      amount: lines.reduce((sum, l) => sum + l.amount, 0),
      lines: {
        create: lines.map((l) => ({
          receiptLineId: l.id,
          name: l.name,
          quantity: l.quantity,
          amount: l.amount,
        })),
      },
    };
  }

  private async lock(tx: Tx, id: string) {
    await tx.$queryRaw`SELECT id FROM tax_invoices WHERE id = ${id} FOR UPDATE`;
    const invoice = await tx.taxInvoice.findUnique({
      where: { id },
      include: { lines: true },
    });
    if (!invoice || invoice.status === 'REPLACED') {
      throw new ApiException(
        'INVOICE.NOT_IN_USE',
        'This invoice is not in use',
        HttpStatus.CONFLICT,
      );
    }
    return invoice;
  }

  private refuseNothing(): never {
    throw new ApiException(
      'INVOICE.NOTHING_LEFT',
      'There is nothing left to put on an invoice',
      HttpStatus.CONFLICT,
    );
  }
}
