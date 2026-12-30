import {
  Invoice,
  InvoiceItem,
  InvoiceStatus,
  InvoiceType,
  PaymentMethod,
  Prisma,
} from '@prisma/client';
import {
  InvoiceDetailForPaymentResult,
  InvoiceDetailPostPaymentResult,
  InvoiceDetailResult,
  InvoiceWithBooking,
} from '../types/prisma-payload.types';

export {
  InvoiceDetailForPaymentResult,
  InvoiceDetailPostPaymentResult,
  InvoiceDetailResult,
  InvoiceWithBooking,
};

export const I_FINANCE_REPOSITORY = 'IFinanceRepository';

export interface CreateInvoiceInput {
  bookingId: string;
  patientProfileId: string;
  invoiceType: InvoiceType;
  invoiceNumber: string;
  notes?: string;
  servicePrice: number;
  bookingService?: { id: string; name: string } | null;
  confirmedById?: string;
  items?: Array<{
    serviceId?: string;
    itemName: string;
    unitPrice: number;
    quantity?: number;
    sortOrder?: number;
  }>;
}

export interface AddInvoiceItemInput {
  serviceId?: string;
  itemName: string;
  unitPrice: number;
  quantity?: number;
  sortOrder?: number;
  labOrderId?: string;
  visitServiceOrderId?: string;
}

export interface RecordPaymentInput {
  paymentMethod: PaymentMethod;
  amountPaid: number;
  insuranceCovered?: number;
  transactionRef?: string;
  insuranceNumber?: string;
  labOrderId?: string;
  notes?: string;
}

export interface PayInvoiceInput {
  invoiceId: string;
  input: RecordPaymentInput;
  confirmedByUserId: string;
  technicians: { id: string }[];
}

export interface InvoicePaid {
  /** The payment checked the patient in. */
  arrived: boolean;
  /** Orders a doctor can start now. */
  paidVsoIds: string[];
  broadcastPayload: {
    labOrderIds: string[];
    patientName: string;
    invoiceId: string;
  } | null;
}

export interface IFinanceRepository {
  createInvoice(args: Prisma.InvoiceCreateArgs): Promise<Invoice>;
  deleteInvoice(args: Prisma.InvoiceDeleteArgs): Promise<Invoice>;
  groupByInvoice(args: Prisma.InvoiceGroupByArgs): Promise<unknown[]>;
  // Business-oriented query and transaction methods
  findInvoiceDetailById(id: string): Promise<InvoiceDetailResult | null>;
  findInvoicesByBookingId(bookingId: string): Promise<InvoiceWithBooking[]>;
  findInvoicesPaginated(filter: {
    status?: InvoiceStatus;
    patientProfileId?: string;
    invoiceType?: InvoiceType;
    startDate?: Date;
    endDate?: Date;
    search?: string;
    skip: number;
    take: number;
  }): Promise<{ items: InvoiceWithBooking[]; total: number }>;
  findInvoicesForExport(filter: {
    status?: InvoiceStatus;
    patientProfileId?: string;
    invoiceType?: InvoiceType;
    startDate?: Date;
    endDate?: Date;
    search?: string;
  }): Promise<InvoiceWithBooking[]>;
  createInvoiceTransaction(params: CreateInvoiceInput): Promise<Invoice>;

  addInvoiceItemTransaction(params: {
    invoiceId: string;
    item: AddInvoiceItemInput;
    quantity: number;
    totalPrice: number;
  }): Promise<InvoiceItem>;

  removeInvoiceItemTransaction(
    invoiceId: string,
    itemId: string,
  ): Promise<void>;

  payInvoiceTransaction(params: PayInvoiceInput): Promise<InvoicePaid>;
  deleteInvoiceById(id: string): Promise<Invoice>;
  findInvoiceById(id: string): Promise<Invoice | null>;
  findInvoiceDetailForPayment(
    id: string,
  ): Promise<InvoiceDetailForPaymentResult | null>;
  findInvoiceDetailPostPayment(
    id: string,
  ): Promise<InvoiceDetailPostPaymentResult | null>;
  // Analytics-oriented methods
  findPaidInvoicesForReport(filter: { gte?: Date; lte?: Date }): Promise<
    Array<{
      id: string;
      invoiceNumber: string;
      invoiceType: string;
      totalAmount: Prisma.Decimal | number;
      paidAt: Date | null;
      booking: {
        patientProfile: { fullName: string; patientCode: string } | null;
        doctor: { fullName: string } | null;
      } | null;
      payments: Array<{ paymentMethod: string }>;
    }>
  >;
}
