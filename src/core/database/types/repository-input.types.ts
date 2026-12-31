import { BookingSource, BookingPriority } from '@prisma/client';

export interface CreateOnlinePreBookingInput {
  patientProfileId: string;
  doctorId: string;
  serviceId?: string;
  bookingCode: string;
  bookingDate: Date;
  startTime: string;
  endTime: string;
  source: BookingSource;
  priority: BookingPriority;
  patientNotes?: string;
  createdById?: string | null;
  maxSlotsPerHour: number;
}

export interface CreateReceptionistBookingInput {
  patientProfileId: string;
  doctorId: string;
  serviceId?: string;
  bookingCode: string;
  bookingDate: Date;
  startTime?: string;
  endTime?: string;
  isPreBooked: boolean;
  source: BookingSource;
  priority: BookingPriority;
  patientNotes?: string;
  createdById: string;
  roomId?: string;
  maxSlotsPerHour: number;
  /** Most walk-in patients for this doctor on this day */
  maxWalkIns: number;
}
