export const I_FINANCE_REPOSITORY = 'IFinanceRepository';

export interface CreateFeeInvoiceInput {
  bookingId: string;
  patientProfileId: string;
  invoiceNumber: string;
  notes?: string;
  service?: { id: string; name: string; price: number } | null;
}

export interface IFinanceRepository {
  /**
   * The invoice for the consultation, made with the booking. The invoices of a
   * visit follow its charges by themselves.
   */
  createFeeInvoice(input: CreateFeeInvoiceInput): Promise<void>;
}
