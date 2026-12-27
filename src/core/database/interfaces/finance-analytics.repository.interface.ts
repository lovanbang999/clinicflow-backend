import { Invoice, InvoiceStatus, Prisma } from '@prisma/client';

export const I_FINANCE_ANALYTICS_REPOSITORY = 'IFinanceAnalyticsRepository';

export interface IFinanceAnalyticsRepository {
  findInvoicesInDateRange(startDate: Date, endDate: Date): Promise<Invoice[]>;

  // Analytics-oriented methods
  findPaidInvoicesForAnalytics(filter: { gte?: Date; lte?: Date }): Promise<
    Array<{
      totalAmount: Prisma.Decimal | number;
      paidAt: Date | null;
      doctorId: string | null;
    }>
  >;

  getRevenueByInvoiceType(filter: {
    gte?: Date;
    lte?: Date;
  }): Promise<
    Array<{ invoiceType: string; _sum: { totalAmount: number | null } }>
  >;

  findPaidInvoicesWithServiceInfo(filter: { gte?: Date; lte?: Date }): Promise<
    Array<{
      totalAmount: Prisma.Decimal | number;
      booking: {
        serviceId: string | null;
        service: { name: string } | null;
      } | null;
    }>
  >;
  getPatientRevenueStats(patientProfileId: string, gte?: Date): Promise<number>;
  getDoctorConsultationRevenue(
    doctorId: string,
    gteDate: Date,
    lteDate?: Date,
  ): Promise<number>;
  getTotalPaidRevenue(gteDate: Date, lteDate?: Date): Promise<number>;
  countInvoicesByStatusAndDateRange(
    statuses: InvoiceStatus[],
    gteDate: Date,
    lteDate?: Date,
  ): Promise<number>;
  groupByPaymentMethod(
    gteDate: Date,
    lteDate?: Date,
  ): Promise<
    Array<{
      paymentMethod: string;
      _sum: { amountPaid: number };
      _count: { _all: number };
    }>
  >;
}
