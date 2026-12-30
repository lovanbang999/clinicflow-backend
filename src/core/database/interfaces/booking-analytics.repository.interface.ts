import { Prisma } from '@prisma/client';
import { UnbilledOrdersInclude } from 'src/core/database/types/prisma-payload.types';

export const I_BOOKING_ANALYTICS_REPOSITORY = 'IBookingAnalyticsRepository';

export interface IBookingAnalyticsRepository {
  countCheckInsForDateRange(gte: Date, lte?: Date): Promise<number>;
  countActiveAppointmentsGroup(startDate: Date): Promise<number>;
  getPatientStatsAndNextBooking(
    patientProfileId: string,
    today: Date,
  ): Promise<{
    stats: {
      upcomingBookings: number;
      completedBookings: number;
      waitingBookings: number;
      totalBookings: number;
    };
    nextBooking: any;
  }>;
  getReceptionistStats(
    today: Date,
    tomorrow: Date,
  ): Promise<{
    total: number;
    pending: number;
    confirmed: number;
    completed: number;
    cancelled: number;
  }>;
  findBookingsWithInvoicesInDateRange(
    startDate: Date,
    endDate: Date,
  ): Promise<
    Prisma.BookingGetPayload<{
      include: {
        invoices: true;
      } & typeof UnbilledOrdersInclude;
    }>[]
  >;
  getDoctorBookingStats(
    doctorId: string,
    startOfToday: Date,
    endOfToday: Date,
  ): Promise<{
    patientsSeenToday: number;
    totalPatientsSeen: number;
    pendingActive: number;
  }>;
  getBookingDashboardStats(params: {
    startOfToday: Date;
    startOfTomorrow: Date;
    startOfSameLastWeek: Date;
    startOfDayAfterLastWeek: Date;
    startOfMonth: Date;
    startOfLastMonth: Date;
  }): Promise<{
    patientsTodayCount: number;
    patientsLastWeekDayCount: number;
    activeAppointments: number;
    activeAppointmentsLastMonth: number;
  }>;
  getBookingCountBySource(
    gteDate: Date,
    lteDate?: Date,
  ): Promise<Array<{ source: string; count: number }>>;
  getBookingCountByStatus(
    gteDate: Date,
    lteDate?: Date,
  ): Promise<Array<{ status: string; count: number }>>;
}
