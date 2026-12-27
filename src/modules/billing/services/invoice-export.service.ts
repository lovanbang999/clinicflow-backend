import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { InvoiceStatus, InvoiceType, User } from '@prisma/client';
import { format } from 'date-fns';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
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
    currentUser?: User;
  }) {
    if (
      params.currentUser &&
      params.currentUser.role !== 'ADMIN' &&
      params.currentUser.role !== 'RECEPTIONIST'
    ) {
      throw new ApiException(
        MessageCodes.BOOKING_ACCESS_FORBIDDEN,
        'Unauthorized access to financial records',
        HttpStatus.FORBIDDEN,
      );
    }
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

    const translateInvoiceType = (type: InvoiceType) => {
      switch (type) {
        case InvoiceType.CONSULTATION:
          return 'Khám bệnh/Tư vấn';
        case InvoiceType.SERVICE:
          return 'Dịch vụ/Xét nghiệm';
        case InvoiceType.PHARMACY:
          return 'Dược phẩm';
        default:
          return type;
      }
    };

    const translateInvoiceStatus = (status: InvoiceStatus) => {
      switch (status) {
        case InvoiceStatus.DRAFT:
          return 'Nháp';
        case InvoiceStatus.OPEN:
          return 'Chờ thanh toán';
        case InvoiceStatus.ISSUED:
          return 'Chờ thanh toán (Đã phát hành)';
        case InvoiceStatus.PAID:
          return 'Đã thanh toán';
        case InvoiceStatus.CANCELLED:
          return 'Đã hủy';
        case InvoiceStatus.REFUNDED:
          return 'Đã hoàn tiền';
        default:
          return status;
      }
    };

    const headers = [
      'Mã hóa đơn',
      'Mã lịch hẹn',
      'Tên bệnh nhân',
      'Mã bệnh nhân',
      'Loại hóa đơn',
      'Tổng tiền (VND)',
      'Đã thanh toán (VND)',
      'Trạng thái',
      'Ngày thanh toán',
    ];

    const rows = invoices.map((invoice) => {
      const paidAmount =
        invoice.status === 'PAID'
          ? Number(invoice.totalAmount)
          : sumBy(invoice.payments, (p) => p.amountPaid);

      const paidAtStr = invoice.paidAt
        ? format(new Date(invoice.paidAt), 'dd/MM/yyyy HH:mm')
        : '';

      return [
        invoice.invoiceNumber,
        invoice.booking?.bookingCode || '',
        invoice.booking?.patientProfile?.fullName || '',
        invoice.booking?.patientProfile?.patientCode || '',
        translateInvoiceType(invoice.invoiceType),
        Number(invoice.totalAmount),
        paidAmount,
        translateInvoiceStatus(invoice.status),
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
