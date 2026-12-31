import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ApiException } from 'src/common/exceptions/api.exception';
import { currentLocale, DEFAULT_LOCALE } from 'src/common/i18n/locale';
import { translate } from 'src/common/i18n/translate';
import type { AuthUser } from 'src/common/types/express';
import { I_INVOICE_PROVIDER } from 'src/core/connections/providers';
import type { InvoiceProvider } from 'src/core/connections/providers';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { FamilyService } from 'src/modules/access/family.service';
import { AdminSettingsService } from 'src/modules/admin/settings/admin-settings.service';
import { VisitsService } from 'src/modules/visits/visits.service';
import { taxInvoiceHtml } from 'src/modules/cash/tax-invoice-print';

/** What a family paid, still owes, and the papers for it. */
@Injectable()
export class MyInvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly visits: VisitsService,
    private readonly settings: AdminSettingsService,
    @Inject(I_INVOICE_PROVIDER)
    private readonly provider: InvoiceProvider | null,
  ) {}

  async list(user: AuthUser) {
    const visits = await this.prisma.visit.findMany({
      where: {
        patientProfileId: { in: await this.family.openIds(user.id) },
        charges: { some: { status: { not: 'DROPPED' } } },
      },
      select: {
        id: true,
        code: true,
        visitDate: true,
        status: true,
        patientProfileId: true,
        patientProfile: { select: { fullName: true } },
        charges: {
          where: { status: { not: 'DROPPED' } },
          select: {
            id: true,
            kind: true,
            refId: true,
            name: true,
            quantity: true,
            listPrice: true,
            discount: true,
            amount: true,
            status: true,
            refundDue: true,
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        },
        receipts: {
          select: {
            id: true,
            number: true,
            kind: true,
            method: true,
            amount: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'asc' },
        },
      },
      orderBy: [{ visitDate: 'desc' }, { arrivedAt: 'desc' }],
    });
    const taxInvoices = await this.prisma.taxInvoice.findMany({
      where: {
        visitId: { in: visits.map((v) => v.id) },
        status: { not: 'REPLACED' },
      },
      select: {
        id: true,
        number: true,
        kind: true,
        status: true,
        day: true,
        amount: true,
        visitId: true,
      },
      orderBy: { createdAt: 'asc' },
    });
    // Lines keep the name on the receipt; the screen reads them in its language
    const orders = await this.prisma.visitServiceOrder.findMany({
      where: { visitId: { in: visits.map((v) => v.id) } },
      select: { id: true, serviceId: true },
    });
    const serviceOf = new Map(orders.map((o) => [o.id, o.serviceId]));
    const recorded = translate(DEFAULT_LOCALE, 'receipt.consultation');
    const consultation = translate(currentLocale(), 'receipt.consultation');
    const sum = (rows: { amount: number }[]) =>
      rows.reduce((total, row) => total + row.amount, 0);
    return visits.map(({ patientProfile, ...visit }) => ({
      ...visit,
      patientName: patientProfile.fullName,
      charges: visit.charges.map(({ refId, name, ...charge }) => ({
        ...charge,
        serviceId: refId && serviceOf.get(refId),
        serviceName: name === recorded ? consultation : name,
      })),
      paid: sum(visit.charges.filter((c) => c.status === 'PAID')),
      due: sum(
        visit.charges.filter(
          (c) => c.status === 'UNPAID' || c.status === 'OWED',
        ),
      ),
      refunded: sum(visit.charges.filter((c) => c.status === 'REFUNDED')),
      taxInvoices: taxInvoices.filter((i) => i.visitId === visit.id),
    }));
  }

  async receipt(id: string, user: AuthUser): Promise<string> {
    const receipt = await this.prisma.receipt.findFirst({
      where: { id, visit: await this.ofFamily(user) },
      select: { id: true },
    });
    if (!receipt) this.refuseMissing();
    return this.visits.printReceipt(id, user);
  }

  async taxInvoice(id: string, user: AuthUser): Promise<string> {
    const invoice = await this.prisma.taxInvoice.findUnique({
      where: { id },
      include: { lines: true, original: { select: { number: true } } },
    });
    const visit =
      invoice?.visitId &&
      (await this.prisma.visit.findFirst({
        where: { id: invoice.visitId, ...(await this.ofFamily(user)) },
        select: { code: true },
      }));
    if (!invoice || !visit) this.refuseMissing();
    return taxInvoiceHtml(
      { ...invoice, visitCode: visit.code },
      await this.settings.getPrintedClinicProfile(),
      currentLocale(),
      !!this.provider && !this.provider.isReal,
    );
  }

  private async ofFamily(user: AuthUser) {
    return { patientProfileId: { in: await this.family.openIds(user.id) } };
  }

  /** The same answer for a paper of somebody else: numbers are easy to guess. */
  private refuseMissing(): never {
    throw new ApiException(
      'BILLING.RECEIPT_NOT_FOUND',
      'Receipt not found',
      HttpStatus.NOT_FOUND,
    );
  }
}
