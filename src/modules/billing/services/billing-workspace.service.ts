import { Inject, Injectable } from '@nestjs/common';
import {
  BookingPriority,
  BookingStatus,
  InvoiceStatus,
  InvoiceType,
  VisitStep,
} from '@prisma/client';
import { sumBy } from 'src/common/utils/collection.util';
import { getClinicTodayUtc } from 'src/common/utils/date.util';
import {
  I_BOOKING_ANALYTICS_REPOSITORY,
  IBookingAnalyticsRepository,
} from 'src/core/database/interfaces/booking-analytics.repository.interface';
import {
  I_BOOKING_REPOSITORY,
  IBookingRepository,
} from 'src/core/database/interfaces/booking.repository.interface';
import {
  I_FINANCE_ANALYTICS_REPOSITORY,
  IFinanceAnalyticsRepository,
} from 'src/core/database/interfaces/finance-analytics.repository.interface';

@Injectable()
export class BillingWorkspaceService {
  constructor(
    @Inject(I_FINANCE_ANALYTICS_REPOSITORY)
    private readonly financeAnalyticsRepository: IFinanceAnalyticsRepository,
    @Inject(I_BOOKING_REPOSITORY)
    private readonly bookingRepository: IBookingRepository,
    @Inject(I_BOOKING_ANALYTICS_REPOSITORY)
    private readonly bookingAnalyticsRepository: IBookingAnalyticsRepository,
  ) {}

  // Workspace Endpoints

  async getWorkspaceQueue(params: { search?: string }) {
    const todayStart = getClinicTodayUtc();
    const tomorrowStart = new Date(todayStart.getTime() + 86400_000);
    const thirtyDaysAgo = new Date(todayStart.getTime() - 30 * 86400_000);

    const bookings = await this.bookingRepository.findWorkspaceQueueBookings({
      todayStart,
      tomorrowStart,
      thirtyDaysAgo,
      search: params.search,
    });

    const queueItems = bookings.map((booking) => {
      const invoices = booking.invoices || [];
      const totalAmount = sumBy(invoices, (inv) => inv.totalAmount);
      const paidAmount = invoices
        .filter((inv) => inv.status === InvoiceStatus.PAID)
        .reduce((sum, inv) => sum + Number(inv.totalAmount), 0);
      const pendingAmount = totalAmount - paidAmount;

      // Logic to determine workflow step (B1, B3, B8)
      let currentStepCode = 'B1';
      const visitStep = booking.medicalRecord?.visitStep;

      const isConsultationPaid = invoices
        .filter((i) => i.invoiceType === InvoiceType.CONSULTATION)
        .every((i) => i.status === InvoiceStatus.PAID);

      if (booking.status === BookingStatus.COMPLETED) {
        currentStepCode = 'B8';
      } else if (
        visitStep === VisitStep.SERVICES_ORDERED ||
        booking.status === BookingStatus.AWAITING_RESULTS ||
        visitStep === VisitStep.AWAITING_RESULTS ||
        visitStep === VisitStep.RESULTS_READY
      ) {
        currentStepCode = 'B3';
      } else if (
        booking.status === BookingStatus.CHECKED_IN ||
        booking.status === BookingStatus.IN_PROGRESS ||
        visitStep === VisitStep.SYMPTOMS_TAKEN
      ) {
        // Already in progress but might still need B1 if not paid
        currentStepCode = !isConsultationPaid ? 'B1' : 'B3';
      } else if (
        booking.status === BookingStatus.QUEUED &&
        !isConsultationPaid
      ) {
        currentStepCode = 'B1';
      }

      return {
        bookingId: booking.id,
        patientName: booking.patientProfile.fullName,
        patientCode: booking.patientProfile.patientCode,
        doctorName: booking.doctor?.fullName || 'N/A',
        patientGender: booking.patientProfile.gender,
        patientDob: booking.patientProfile.dateOfBirth,
        bookingCode: booking.bookingCode,
        totalAmount,
        paidAmount,
        pendingAmount,
        status: booking.status,
        visitStep: visitStep,
        currentStepCode,
        isUrgent: booking.priority === BookingPriority.URGENT,
        createdAt: booking.createdAt,
        invoiceTypes: invoices.map((i) => i.invoiceType),
      };
    });

    return queueItems;
  }

  async getWorkspaceKpis() {
    const today = getClinicTodayUtc();
    const tomorrow = new Date(today.getTime() + 86400_000);

    const invoices =
      await this.financeAnalyticsRepository.findInvoicesInDateRange(
        today,
        tomorrow,
      );

    // We also need to count bookings that have pending invoices
    const bookingsWithInvoices =
      await this.bookingAnalyticsRepository.findBookingsWithInvoicesInDateRange(
        today,
        tomorrow,
      );

    const awaitingPaymentCount = bookingsWithInvoices.filter((b) =>
      b.invoices.some((inv) => inv.status !== InvoiceStatus.PAID),
    ).length;

    const completedPaymentCount = bookingsWithInvoices.filter(
      (b) =>
        b.invoices.length > 0 &&
        b.invoices.every((inv) => inv.status === InvoiceStatus.PAID),
    ).length;

    const totalRevenue = invoices
      .filter((inv) => inv.status === InvoiceStatus.PAID)
      .reduce((sum, inv) => sum + Number(inv.totalAmount), 0);

    const totalInvoicesValue = sumBy(invoices, (inv) => inv.totalAmount);

    return {
      awaitingPaymentCount,
      completedPaymentCount,
      totalRevenue,
      totalInvoicesValue,
    };
  }
}
