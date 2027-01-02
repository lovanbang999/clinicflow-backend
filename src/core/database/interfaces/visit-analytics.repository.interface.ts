import { Prisma } from '@prisma/client';

export const I_VISIT_ANALYTICS_REPOSITORY = 'IVisitAnalyticsRepository';

/** Days as date-only columns hold them, both included. */
export interface DayRange {
  from?: Date;
  to?: Date;
}

export const DOCTOR_VISIT_FACTS = {
  patientProfileId: true,
  visitDate: true,
  status: true,
  arrivedAt: true,
  seenAt: true,
  signedAt: true,
  booking: { select: { source: true } },
} satisfies Prisma.VisitSelect;
export type DoctorVisitFacts = Prisma.VisitGetPayload<{
  select: typeof DOCTOR_VISIT_FACTS;
}>;

export const DOCTOR_VISIT_ROW = {
  id: true,
  visitDate: true,
  status: true,
  station: true,
  arrivedAt: true,
  patientProfile: { select: { fullName: true, patientCode: true } },
  booking: { select: { startTime: true } },
  medicalRecord: { select: { diagnosisName: true } },
} satisfies Prisma.VisitSelect;
export type DoctorVisitRow = Prisma.VisitGetPayload<{
  select: typeof DOCTOR_VISIT_ROW;
}>;

export const DOCTOR_BOOKING_ROW = {
  id: true,
  startTime: true,
  status: true,
  patientProfile: { select: { fullName: true } },
  service: { select: { name: true } },
} satisfies Prisma.BookingSelect;
export type DoctorBookingRow = Prisma.BookingGetPayload<{
  select: typeof DOCTOR_BOOKING_ROW;
}>;

export const DOCTOR_PATIENT = {
  id: true,
  patientCode: true,
  fullName: true,
  phone: true,
  gender: true,
  dateOfBirth: true,
} satisfies Prisma.PatientProfileSelect;
export type DoctorPatient = Prisma.PatientProfileGetPayload<{
  select: typeof DOCTOR_PATIENT;
}> & {
  totalVisits: number;
  lastVisitDate: Date;
  lastDiagnosis: string | null;
};

/**
 * What a doctor did, counted from visits: patients who walked in are there
 * too. A visit belongs to the doctor who signs it, as in the owner's report.
 */
export interface IVisitAnalyticsRepository {
  findDoctorVisits(
    doctorId: string,
    range?: DayRange,
  ): Promise<DoctorVisitFacts[]>;
  /** Newest first. */
  findDoctorVisitRows(
    doctorId: string,
    range?: DayRange,
    limit?: number,
  ): Promise<DoctorVisitRow[]>;
  /** Appointments of a day whose patient has not arrived. */
  findBookingsWithoutVisit(
    doctorId: string,
    day: Date,
  ): Promise<DoctorBookingRow[]>;
  countMissedBookings(
    doctorId: string,
    range: DayRange,
  ): Promise<{ cancelled: number; noShow: number }>;
  /** Services the doctor ordered or did, with a result. */
  findDoctorTopServices(
    doctorId: string,
    limit: number,
  ): Promise<{ name: string; count: number }[]>;
  /** Receipts minus refunds, from one instant up to another. Without medicine. */
  getDoctorRevenue(doctorId: string, from: Date, before: Date): Promise<number>;
  /** Everybody the doctor has seen, invited doctors included. */
  findDoctorPatients(
    doctorId: string,
    search: string | undefined,
    page: number,
    limit: number,
  ): Promise<{ patients: DoctorPatient[]; total: number }>;
}
