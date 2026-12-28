import { Booking, Prisma } from '@prisma/client';
import { UnbilledOrdersInclude } from 'src/core/database/types/prisma-payload.types';

export const I_BOOKING_ANALYTICS_REPOSITORY = 'IBookingAnalyticsRepository';

export interface IBookingAnalyticsRepository {
  countBookingsByDateRange(gte?: Date, lte?: Date): Promise<number>;
  countCheckInsForDateRange(gte: Date, lte?: Date): Promise<number>;
  countBookingsByStatusAndDateRange(
    status: string | string[],
    gte?: Date,
    lte?: Date,
    dateField?: 'createdAt' | 'bookingDate' | 'checkedInAt',
  ): Promise<number>;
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
  getMostBookedServiceId(): Promise<{
    serviceId: string;
    count: number;
  } | null>;
  getServiceBookingStats(serviceId: string): Promise<{
    totalBookings: number;
    completedBookings: number;
    cancelledBookings: number;
  }>;

  // Analytics-oriented methods
  findBookingsForTopDoctors(filter: {
    gte: Date;
    lte?: Date;
    bookingIds: string[];
  }): Promise<
    Array<{
      id: string;
      doctorId: string;
      doctor: {
        fullName: string;
        avatar: string | null;
        doctorProfile: { specialties: Prisma.JsonValue } | null;
      };
    }>
  >;

  findBookingsForDoctorAnalytics(filter: {
    doctorId: string;
    gte?: Date;
    lte?: Date;
    statuses?: string[];
    selectFields:
      | 'status_source'
      | 'status'
      | 'bookingDate'
      | 'patientProfileId';
  }): Promise<Partial<Booking>[]>;

  findRecentBookingsForDoctor(
    userId: string,
    limit?: number,
  ): Promise<
    Prisma.BookingGetPayload<{
      select: {
        id: true;
        bookingDate: true;
        startTime: true;
        status: true;
        patientProfile: { select: { fullName: true; patientCode: true } };
        service: { select: { name: true } };
        medicalRecord: { select: { diagnosisName: true } };
      };
    }>[]
  >;

  findBookingsForHeatmap(filter: {
    doctorId: string;
    gte: Date;
    statuses: string[];
  }): Promise<Array<{ bookingDate: Date; startTime: string | null }>>;

  findAllPatientIdsForDoctor(
    userId: string,
  ): Promise<Array<{ patientProfileId: string }>>;

  findBookingsForClinicalKPIs(filter: {
    doctorId: string;
    gte: Date;
    statuses: string[];
  }): Promise<
    Array<{
      patientProfileId: string;
      queueRecord: { estimatedWaitMinutes: number | null } | null;
    }>
  >;
  countDoctorBookings(
    doctorId: string,
    filter?: { status?: string | string[]; gte?: Date; lte?: Date },
  ): Promise<number>;
  findDoctorCompletedServices(
    doctorId: string,
  ): Promise<Array<{ service: { name: string } | null }>>;
  getBookingCountBySource(
    gteDate: Date,
    lteDate?: Date,
  ): Promise<Array<{ source: string; count: number }>>;
  getBookingCountByStatus(
    gteDate: Date,
    lteDate?: Date,
  ): Promise<Array<{ status: string; count: number }>>;
  countTotalBookings(): Promise<number>;
}
