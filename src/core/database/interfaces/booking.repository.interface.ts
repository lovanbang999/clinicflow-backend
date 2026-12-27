import { Booking, BookingStatus, Prisma } from '@prisma/client';
import {
  BookingDetail,
  BookingWithDuration,
  BookingWithRelations,
  ConfirmedBookingReminder,
} from '../types/prisma-payload.types';
import {
  AssignServiceAndMoveToConfirmedInput,
  CreateDirectServiceBookingInput,
  CreateOnlinePreBookingInput,
  CreateReceptionistBookingInput,
} from '../types/repository-input.types';

export const I_BOOKING_REPOSITORY = 'IBookingRepository';

export interface IBookingRepository {
  // Common counts
  countBookingsByService(
    serviceId: string,
    statuses?: string[],
  ): Promise<number>;
  // Generic Booking CRUD
  countBooking(args: Prisma.BookingCountArgs): Promise<number>;
  findManyBooking<T extends Prisma.BookingFindManyArgs>(
    args: Prisma.SelectSubset<T, Prisma.BookingFindManyArgs>,
  ): Promise<Prisma.BookingGetPayload<T>[]>;
  // === Schedules ===
  countActiveBookingsForDoctorInSlot(
    doctorId: string,
    date: Date,
    startTime: string,
  ): Promise<number>;
  findConfirmedBookingsInTimeRange(
    startTime: Date,
    endTime: Date,
  ): Promise<ConfirmedBookingReminder[]>;
  // === Slot Reservations ===
  // === Bookings ===
  createOnlinePreBookingTransaction(
    input: CreateOnlinePreBookingInput,
  ): Promise<BookingWithRelations>;
  createReceptionistBookingTransaction(
    input: CreateReceptionistBookingInput,
  ): Promise<BookingWithRelations>;
  createDirectServiceBookingTransaction(
    input: CreateDirectServiceBookingInput,
  ): Promise<BookingWithRelations>;
  assignServiceAndMoveToConfirmedTransaction(
    input: AssignServiceAndMoveToConfirmedInput,
  ): Promise<Booking>;
  updateBookingStatusTransaction(
    bookingId: string,
    status: BookingStatus,
    changedById: string,
    reason: string,
    doctorNotes?: string,
    extraData?: Prisma.BookingUpdateInput,
  ): Promise<BookingWithRelations>;
  countConfirmedBookingsForSlot(
    doctorId: string,
    date: Date,
    timeSlot: string,
  ): Promise<number>;

  findBookingsPaginated(filterDto: {
    patientProfileId?: string;
    doctorId?: string;
    serviceId?: string;
    status?: BookingStatus;
    date?: string;
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<[BookingWithRelations[], number]>;
  findPatientBookingsPaginated(
    patientProfileId: string,
    statusFilter: string | undefined,
    page: number,
    limit: number,
  ): Promise<[BookingWithRelations[], number]>;
  findDoctorPatientsPaginated(
    doctorId: string,
    search: string | undefined,
    page: number,
    limit: number,
  ): Promise<{ patients: any[]; total: number }>;
  findBookingById(id: string): Promise<BookingDetail | null>;
  findBookingWithRelations(id: string): Promise<BookingWithRelations | null>;
  findActiveExamination(doctorId: string): Promise<Booking | null>;
  findBookingsByDoctorAndDate(
    doctorId: string,
    date: Date,
  ): Promise<BookingWithDuration[]>;
  findAffectedBookingsForDateRange(
    doctorId: string,
    startDate: Date,
    endDate: Date,
  ): Promise<BookingWithRelations[]>;
  updateBookingEstimatedTime(id: string, estimatedTime: Date): Promise<void>;
  // === Queues ===
  // Generic delegates
  count(args: Prisma.BookingCountArgs): Promise<number>;
  findMany<T extends Prisma.BookingFindManyArgs>(
    args: Prisma.SelectSubset<T, Prisma.BookingFindManyArgs>,
  ): Promise<Prisma.BookingGetPayload<T>[]>;
  update(args: Prisma.BookingUpdateArgs): Promise<Booking>;
  // Queue delegates
  // Custom methods to prevent Prisma leakage in BillingService
  findTreatmentRelationship(
    doctorId: string,
    patientProfileId: string,
  ): Promise<Booking | null>;
  findBookingForInvoiceCreation(
    bookingId: string,
  ): Promise<Prisma.BookingGetPayload<{
    include: {
      service: true;
      patientProfile: { select: { id: true; fullName: true } };
    };
  }> | null>;
  findBookingPatientProfileId(
    bookingId: string,
  ): Promise<Prisma.BookingGetPayload<{
    select: { id: true; patientProfileId: true };
  }> | null>;
  findWorkspaceQueueBookings(params: {
    todayStart: Date;
    tomorrowStart: Date;
    thirtyDaysAgo: Date;
    search?: string;
  }): Promise<
    Prisma.BookingGetPayload<{
      include: {
        patientProfile: true;
        doctor: { select: { fullName: true } };
        medicalRecord: true;
        invoices: {
          include: { items: true };
        };
      };
    }>[]
  >;
  findTechnicians(): Promise<
    Prisma.UserGetPayload<{
      select: { id: true };
    }>[]
  >;
  hasTreatmentRelationship(
    doctorId: string,
    patientProfileId: string,
  ): Promise<boolean>;
  countActiveBookingsForPatient(patientProfileId: string): Promise<number>;
  countActiveWalkInBookings(
    doctorId: string,
    bookingDate: Date,
  ): Promise<number>;
  findActiveBookingForPatient(
    patientProfileId: string,
    doctorId: string,
    bookingDate: Date,
  ): Promise<Booking | null>;
  findOverduePreBookings(
    bookingDate: Date,
    cutoffTimeStr: string,
  ): Promise<
    Prisma.BookingGetPayload<{
      select: {
        id: true;
        bookingCode: true;
        doctorId: true;
        bookingDate: true;
      };
    }>[]
  >;
  findBookingForPostVisitEmail(
    bookingId: string,
  ): Promise<Prisma.BookingGetPayload<{
    include: {
      patientProfile: { include: { user: { select: { email: true } } } };
      doctor: true;
      service: true;
    };
  }> | null>;
  findPatientLastAndNextBookings(
    patientProfileIds: string[],
    today: Date,
  ): Promise<
    [
      Prisma.BookingGetPayload<{
        select: {
          patientProfileId: true;
          bookingDate: true;
          doctor: { select: { fullName: true } };
        };
      }>[],
      Prisma.BookingGetPayload<{
        select: {
          patientProfileId: true;
          bookingDate: true;
          doctor: { select: { fullName: true } };
        };
      }>[],
    ]
  >;
  // Analytics-oriented methods
  findTodayBookingsForDoctor(userId: string): Promise<
    Prisma.BookingGetPayload<{
      select: {
        id: true;
        startTime: true;
        endTime: true;
        status: true;
        source: true;
        patientProfile: { select: { fullName: true } };
        service: { select: { name: true } };
      };
    }>[]
  >;
  countActiveBookingsForService(serviceId: string): Promise<number>;
}
