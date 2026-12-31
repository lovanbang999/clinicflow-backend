/**
 * Shared Prisma payload types for commonly-used booking queries with includes.
 * These allow services to use proper typing when accessing relations.
 */
import { Prisma } from '@prisma/client';

/** Standard select for PatientProfile in booking relations */
export const PatientProfileSelect = {
  select: {
    id: true,
    userId: true,
    fullName: true,
    phone: true,
    email: true,
    isGuest: true,
    patientCode: true,
  },
} as const;

/** Standard select for Doctor in booking relations */
export const DoctorSelect = {
  select: {
    id: true,
    email: true,
    fullName: true,
  },
} as const;

/** Standard select for Service in booking relations */
export const ServiceSelect = {
  select: {
    id: true,
    name: true,
    durationMinutes: true,
    price: true,
    maxSlotsPerHour: true,
  },
} as const;

/** Standard include for Bookings with relations */
export const BookingInclude = {
  patientProfile: PatientProfileSelect,
  doctor: DoctorSelect,
  service: ServiceSelect,
  room: true,
  invoices: {
    select: {
      id: true,
      status: true,
      invoiceType: true,
      totalAmount: true,
    },
  },
} as const;

/** Booking with the standard include (patientProfile, doctor, service) */
export type BookingWithRelations = Prisma.BookingGetPayload<{
  include: typeof BookingInclude;
}>;

/** Booking with duration only (used in scheduling checks) */
export type BookingWithDuration = Prisma.BookingGetPayload<{
  include: { service: { select: { durationMinutes: true } } };
}>;

/** Full booking detail (findBookingById) */
export type BookingDetail = Prisma.BookingGetPayload<{
  include: {
    patientProfile: {
      select: {
        id: true;
        userId: true;
        fullName: true;
        phone: true;
        email: true;
        isGuest: true;
        patientCode: true;
      };
    };
    doctor: { select: { id: true; email: true; fullName: true } };
    service: {
      select: {
        id: true;
        name: true;
        durationMinutes: true;
        price: true;
      };
    };
    room: true;
    queueRecord: true;
    statusHistory: {
      include: {
        changedBy: { select: { id: true; fullName: true; roles: true } };
      };
    };
    medicalRecord: {
      include: {
        prescription: { include: { items: true } };
        visitServiceOrders: true;
      };
    };
  };
}>;

/** Queue record with booking */
export type QueueRecordWithRelations = Prisma.BookingQueueGetPayload<{
  include: {
    booking: {
      include: typeof BookingInclude;
    };
  };
}>;

/** Temporary slot reservation (soft-lock) */
export interface SlotReservation {
  id: string;
  doctorId: string;
  bookingDate: Date;
  startTime: string;
  patientProfileId: string;
  expiresAt: Date;
  createdAt: Date;
}

export type ConfirmedBookingReminder = Prisma.BookingGetPayload<{
  include: {
    patientProfile: {
      select: {
        id: true;
        userId: true;
        fullName: true;
        user: { select: { email: true } };
      };
    };
    doctor: true;
    service: true;
  };
}>;

export type BookingForQueue = Prisma.BookingGetPayload<{
  include: {
    service: true;
    patientProfile: true;
  };
}>;

export type ActiveWalkInQueueForRecalculation = Prisma.BookingQueueGetPayload<{
  include: {
    booking: {
      select: {
        id: true;
        service: { select: { durationMinutes: true } };
      };
    };
  };
}>;

export type PatientHistoryItem = Prisma.MedicalRecordGetPayload<{
  include: {
    booking: {
      include: {
        doctor: { select: { id: true; fullName: true } };
        service: { select: { id: true; name: true } };
      };
    };
    visit: {
      select: {
        visitDate: true;
        arrivedAt: true;
        status: true;
        doctor: { select: { id: true; fullName: true } };
      };
    };
    visitServiceOrders: { include: { service: true } };
    labOrders: { include: { service: true } };
    prescription: {
      include: { items: true };
    };
  };
}>;

export type ServiceWithFiltersResult = Prisma.ServiceGetPayload<{
  include: {
    category: true;
    doctorServices: {
      include: {
        doctorProfile: {
          include: { user: { select: { id: true; fullName: true } } };
        };
      };
    };
  };
}>;

export type ServiceDetailResult = Prisma.ServiceGetPayload<{
  include: {
    category: true;
    doctorServices: {
      include: {
        doctorProfile: {
          include: {
            user: {
              select: {
                id: true;
                fullName: true;
                avatar: true;
                email: true;
              };
            };
          };
        };
      };
    };
  };
}>;
