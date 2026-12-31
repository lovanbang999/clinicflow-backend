import { Inject, Injectable } from '@nestjs/common';
import { ConnectionJob } from '@prisma/client';
import { NotReadyError } from 'src/core/connections/connection-errors';
import { I_INVOICE_PROVIDER } from 'src/core/connections/providers';
import type { InvoiceProvider, SentBack } from 'src/core/connections/providers';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { AdminSettingsService } from 'src/modules/admin/settings/admin-settings.service';
import type { JobHandler } from './connection-worker';

/** Gives an electronic invoice to the provider and keeps the number it gets. */
@Injectable()
export class InvoiceHandler implements JobHandler {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: AdminSettingsService,
    @Inject(I_INVOICE_PROVIDER)
    private readonly provider: InvoiceProvider | null,
  ) {}

  get isConnected() {
    return !!this.provider;
  }

  async handle({ refId }: ConnectionJob): Promise<SentBack> {
    const invoice = await this.prisma.taxInvoice.findUniqueOrThrow({
      where: { id: refId },
      include: {
        lines: { orderBy: { id: 'asc' } },
        original: { select: { id: true, officialNumber: true } },
      },
    });
    const { original } = invoice;
    if (original && !original.officialNumber) {
      const job = await this.prisma.connectionJob.findUnique({
        where: { kind_refId: { kind: 'SEND_INVOICE', refId: original.id } },
        select: { id: true },
      });
      // Without a job it was replaced before anybody got it
      if (job || invoice.kind === 'ADJUSTMENT') {
        throw new NotReadyError('ORIGINAL_FIRST');
      }
    }
    const isFirst = invoice.kind === 'REPLACEMENT' && !original?.officialNumber;
    const clinic = await this.settings.getPrintedClinicProfile();
    const issued = await this.provider!.issue({
      number: invoice.number,
      kind: isFirst ? 'SINGLE' : invoice.kind,
      day: invoice.day.toISOString().slice(0, 10),
      original: original?.officialNumber ?? undefined,
      reason: (!isFirst && invoice.reason) || undefined,
      seller: {
        name: clinic.name ?? '',
        taxCode: clinic.taxId ?? '',
        address: clinic.address ?? '',
      },
      buyer: {
        name: invoice.buyerName ?? '',
        taxCode: invoice.buyerTaxCode ?? '',
        address: invoice.buyerAddress ?? '',
        email: invoice.buyerEmail ?? '',
      },
      lines: invoice.lines.map(({ name, quantity, amount }) => ({
        name,
        quantity,
        amount,
      })),
      amount: invoice.amount,
    });
    const { officialNumber, authorityCode, lookupCode, issuedAt } = issued;
    await this.prisma.$transaction([
      this.prisma.taxInvoice.update({
        where: { id: invoice.id },
        data: {
          officialNumber,
          authorityCode,
          lookupCode,
          issuedAt: new Date(issuedAt),
        },
      }),
      // One that was replaced meanwhile stays replaced
      this.prisma.taxInvoice.updateMany({
        where: { id: invoice.id, status: 'WAITING' },
        data: { status: 'SENT' },
      }),
    ]);
    return { externalRef: officialNumber };
  }
}
