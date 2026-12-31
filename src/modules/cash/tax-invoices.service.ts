import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { dayOf } from 'src/common/dto/fields';
import { ApiException } from 'src/common/exceptions/api.exception';
import { currentLocale } from 'src/common/i18n/locale';
import type { AuthUser } from 'src/common/types/express';
import { formatSequenceCode } from 'src/common/utils/code.util';
import {
  getClinicDateString,
  getClinicTodayUtc,
} from 'src/common/utils/date.util';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { enqueueJobs, jobRow } from 'src/core/connections/connection-jobs';
import { I_INVOICE_PROVIDER } from 'src/core/connections/providers';
import type { InvoiceProvider } from 'src/core/connections/providers';
import { SequenceService } from 'src/core/database/sequence.service';
import { VisitReader } from 'src/core/visits/visit-reader';
import { AdminSettingsService } from 'src/modules/admin/settings/admin-settings.service';
import { taxInvoiceHtml } from './tax-invoice-print';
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
 * Electronic invoices for money that was received. SEND_INVOICE gives them to
 * the provider. A line of a receipt is on one invoice only.
 */
@Injectable()
export class TaxInvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequence: SequenceService,
    private readonly reader: VisitReader,
    private readonly settings: AdminSettingsService,
    @Inject(I_INVOICE_PROVIDER)
    private readonly provider: InvoiceProvider | null,
  ) {}

  async list(day?: string) {
    const invoices = await this.prisma.taxInvoice.findMany({
      where: { day: day ? dayOf(day) : getClinicTodayUtc() },
      include: invoiceRow,
      orderBy: { createdAt: 'desc' },
    });
    const names = await this.reader.names(invoices.map((i) => i.createdById));
    const jobs = await this.prisma.connectionJob.findMany({
      where: { kind: 'SEND_INVOICE', refId: { in: invoices.map((i) => i.id) } },
      select: jobRow,
    });
    const jobOf = new Map(jobs.map((job) => [job.refId, job]));
    return invoices.map((invoice) => ({
      ...invoice,
      createdBy: names.get(invoice.createdById) ?? null,
      job: jobOf.get(invoice.id) ?? null,
      isSimulated: !!this.provider && !this.provider.isReal,
    }));
  }

  /** To read and to print. */
  async page(id: string): Promise<string> {
    const invoice = await this.find(id);
    const visit =
      invoice.visitId &&
      (await this.prisma.visit.findUnique({
        where: { id: invoice.visitId },
        select: { code: true },
      }));
    return taxInvoiceHtml(
      { ...invoice, visitCode: visit ? visit.code : undefined },
      await this.settings.getPrintedClinicProfile(),
      currentLocale(),
      !!this.provider && !this.provider.isReal,
    );
  }

  /** The file of the provider: this one is the invoice, the page is a copy. */
  async file(id: string): Promise<{ name: string; xml: string }> {
    const { lookupCode, number } = await this.find(id);
    if (!lookupCode) {
      throw new ApiException(
        'INVOICE.NOT_SENT',
        'The provider does not have this invoice yet',
        HttpStatus.CONFLICT,
      );
    }
    try {
      return { name: number, xml: await this.provider!.file(lookupCode) };
    } catch {
      throw new ApiException(
        'INVOICE.NO_ANSWER',
        'The invoice provider does not answer',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  private async find(id: string) {
    const invoice = await this.prisma.taxInvoice.findUnique({
      where: { id },
      include: { lines: true, original: { select: { number: true } } },
    });
    if (invoice) return invoice;
    throw new ApiException(
      'INVOICE.NOT_FOUND',
      'There is no such invoice',
      HttpStatus.NOT_FOUND,
    );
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
      // Refused, or never tried: nobody outside has to hear about the old one
      await tx.connectionJob.deleteMany({
        where: {
          kind: 'SEND_INVOICE',
          refId: id,
          OR: [{ status: 'REFUSED' }, { status: 'WAITING', attempts: 0 }],
        },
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
      const invoice = await tx.taxInvoice.create({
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
      await enqueueJobs(tx, {
        kind: 'SEND_INVOICE',
        refId: invoice.id,
        visitId: invoice.visitId,
        label: invoice.number,
      });
      return invoice;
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
