import {
  BookingStatus,
  Invoice,
  InvoiceItem,
  InvoiceStatus,
  InvoiceType,
  PaymentMethod,
  Prisma,
} from '@prisma/client';
import {
  InvoiceDetailForFinalizeResult,
  InvoiceDetailForPaymentResult,
  InvoiceDetailPostPaymentResult,
  InvoiceDetailResult,
  InvoiceWithBooking,
} from '../types/prisma-payload.types';

export {
  InvoiceDetailForFinalizeResult,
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
  labOrderIds?: string[];
  visitServiceOrderIds?: string[];
  items?: Array<{
    serviceId?: string;
    itemName: string;
    unitPrice: number;
    quantity?: number;
    sortOrder?: number;
  }>;
}

export interface SyncLabInvoiceOrderInput {
  id: string;
  testName?: string | null;
  service?: { price: number | Prisma.Decimal | null } | null;
}

export interface SyncLabInvoiceVsoInput {
  id: string;
  service?: { price: number | Prisma.Decimal | null; name: string } | null;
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

  syncLabInvoiceTransaction(params: {
    invoiceId: string;
    pendingLabs: SyncLabInvoiceOrderInput[];
    pendingVsos: SyncLabInvoiceVsoInput[];
  }): Promise<{ deleted: boolean }>;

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

  addPaymentTransaction(params: {
    invoiceId: string;
    input: RecordPaymentInput;
    confirmedByUserId: string;
    previouslyPaid: number;
    invoiceTotal: number;
    shouldAutoFinalize: boolean;
    patientPaid: number;
    insuranceCovered: number;
    invoiceType: InvoiceType;
    invoiceBookingId: string;
    currentBookingStatus?: BookingStatus | null;
    invoicePatientProfileUserId?: string | null;
    invoicePatientProfileFullName?: string | null;
    technicians: Array<{ id: string }>;
    onQueueAdd?: () => Promise<any>;
    generateQueueNumber: (
      prefix: string,
      tx: Prisma.TransactionClient,
    ) => Promise<number>;
  }): Promise<{
    paidVsoIds: string[];
    broadcastPayload: {
      labOrderIds: string[];
      patientName: string;
      invoiceId: string;
    } | null;
    needsQueueAdd?: boolean;
    finalized?: boolean;
  }>;

  findDraftInvoiceByType(
    bookingId: string,
    invoiceType: InvoiceType,
  ): Promise<Invoice | null>;
  deleteInvoiceById(id: string): Promise<Invoice>;
  findInvoiceById(id: string): Promise<Invoice | null>;
  findInvoiceDetailForPayment(
    id: string,
  ): Promise<InvoiceDetailForPaymentResult | null>;
  findInvoiceDetailPostPayment(
    id: string,
  ): Promise<InvoiceDetailPostPaymentResult | null>;
  findInvoiceDetailForFinalize(
    id: string,
  ): Promise<InvoiceDetailForFinalizeResult | null>;
  finalizeInvoiceStatus(
    id: string,
    totalInsurance: number,
    totalPatient: number,
  ): Promise<InvoiceDetailPostPaymentResult>;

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
