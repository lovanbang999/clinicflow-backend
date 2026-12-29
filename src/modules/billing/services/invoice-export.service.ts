import { Inject, Injectable } from '@nestjs/common';
import { InvoiceStatus, InvoiceType } from '@prisma/client';
import { currentLocale } from 'src/common/i18n/locale';
import { MESSAGES } from 'src/common/i18n/messages';
import { formatDateTime, term } from 'src/common/i18n/translate';
import { sumBy } from 'src/common/utils/collection.util';
import {
  I_FINANCE_REPOSITORY,
  IFinanceRepository,
  InvoiceWithBooking,
} from 'src/core/database/interfaces/finance.repository.interface';

@Injectable()
export class InvoiceExportService {
  constructor(
    @Inject(I_FINANCE_REPOSITORY)
    private readonly financeRepository: IFinanceRepository,
  ) {}

  async exportInvoicesToCsv(params: {
    status?: InvoiceStatus;
    invoiceType?: InvoiceType;
    patientProfileId?: string;
    startDate?: string;
    endDate?: string;
    search?: string;
  }) {
    const {
      status,
      patientProfileId,
      invoiceType,
      startDate,
      endDate,
      search,
    } = params;

    const invoices: InvoiceWithBooking[] =
      await this.financeRepository.findInvoicesForExport({
        status,
        patientProfileId,
        invoiceType,
        startDate: startDate ? new Date(startDate) : undefined,
        endDate: endDate ? new Date(endDate) : undefined,
        search,
      });

    const escapeCsv = (
      val:
        | string
        | number
        | boolean
        | Date
        | null
        | undefined
        | { toString(): string },
    ) => {
      if (val === null || val === undefined) return '';
      const str =
        typeof val === 'object' && val !== null ? val.toString() : String(val);
      if (
        str.includes(',') ||
        str.includes('"') ||
        str.includes('\n') ||
        str.includes('\r')
      ) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const locale = currentLocale();
    const headers = Object.values(MESSAGES[locale].invoiceExport).map(
      escapeCsv,
    );

    const rows = invoices.map((invoice) => {
      const paidAmount =
        invoice.status === 'PAID'
          ? Number(invoice.totalAmount)
          : sumBy(invoice.payments, (p) => p.amountPaid);

      const paidAtStr = invoice.paidAt
        ? formatDateTime(locale, invoice.paidAt)
        : '';

      return [
        invoice.invoiceNumber,
        invoice.booking?.bookingCode || '',
        invoice.booking?.patientProfile?.fullName || '',
        invoice.booking?.patientProfile?.patientCode || '',
        term(locale, 'invoiceType', invoice.invoiceType),
        Number(invoice.totalAmount),
        paidAmount,
        term(locale, 'invoiceStatus', invoice.status),
        paidAtStr,
      ].map(escapeCsv);
    });

    const csvContent = [
      headers.join(','),
      ...rows.map((row) => row.join(',')),
    ].join('\n');
    return csvContent;
  }
}
