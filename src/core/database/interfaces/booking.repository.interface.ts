import { Booking, Prisma } from '@prisma/client';
import {
  BookingDetail,
  BookingWithDuration,
  BookingWithRelations,
  ConfirmedBookingReminder,
} from '../types/prisma-payload.types';
import {
  CreateOnlinePreBookingInput,
  CreateReceptionistBookingInput,
} from '../types/repository-input.types';

/** What the clinic decides about a booking itself; the rest follows the visit. */
export type AppointmentStatus = 'CONFIRMED' | 'CANCELLED' | 'NO_SHOW';

export const I_BOOKING_REPOSITORY = 'IBookingRepository';

export interface IBookingRepository {
  // === Schedules ===
  countActiveBookingsForDoctorInSlot(
    doctorId: string,
    date: Date,
    startTime: string,
  ): Promise<number>;
  /** `day` as `bookingDate` stores it: see toDateColumn(). */
  findConfirmedBookingsOn(day: Date): Promise<ConfirmedBookingReminder[]>;
  // === Slot Reservations ===
  // === Bookings ===
  createOnlinePreBookingTransaction(
    input: CreateOnlinePreBookingInput,
  ): Promise<BookingWithRelations>;
  createReceptionistBookingTransaction(
    input: CreateReceptionistBookingInput,
  ): Promise<BookingWithRelations>;
  updateBookingStatus(
    bookingId: string,
    status: AppointmentStatus,
    changedById: string | null,
    reason: string,
  ): Promise<BookingWithRelations>;
  findBookingById(id: string): Promise<BookingDetail | null>;
  findBookingsByDoctorAndDate(
    doctorId: string,
    date: Date,
  ): Promise<BookingWithDuration[]>;
  updateBookingEstimatedTime(id: string, estimatedTime: Date): Promise<void>;
  // Queue delegates
  // Custom methods to prevent Prisma leakage in BillingService
  findBookingForInvoiceCreation(
    bookingId: string,
  ): Promise<Prisma.BookingGetPayload<{
    include: {
      service: true;
      patientProfile: { select: { id: true; fullName: true } };
    };
  }> | null>;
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
  findPatientToEmail(bookingId: string): Promise<{
    fullName: string;
    user: { email: string | null } | null;
  } | null>;
}
