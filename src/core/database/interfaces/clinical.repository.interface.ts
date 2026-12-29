import {
  Icd10Code,
  LabOrder,
  MedicalRecord,
  PerformerType,
  Prescription,
  Prisma,
  VisitServiceOrder,
} from '@prisma/client';
import {
  MedicalRecordDetail,
  PatientHistoryItem,
} from '../types/prisma-payload.types';

export type TransactionClient = Prisma.TransactionClient;

export const I_CLINICAL_REPOSITORY = 'IClinicalRepository';

export interface IClinicalRepository {
  // Medical Record delegates
  createMedicalRecordForBooking(
    bookingId: string,
    patientProfileId: string,
    doctorId: string,
  ): Promise<MedicalRecord>;

  // Lab Order
  findMedicalRecordByBookingId(
    bookingId: string,
  ): Promise<MedicalRecord | null>;

  // Visit Service Order
  // Prescription
  // ICD10 Code
  // Medicine
  // Custom methods to prevent Prisma leakage in BillingService
  findPendingLabsForSync(bookingId: string): Promise<
    Prisma.LabOrderGetPayload<{
      include: { service: { select: { price: true } } };
    }>[]
  >;
  findPendingVsosForSync(bookingId: string): Promise<
    Prisma.VisitServiceOrderGetPayload<{
      include: { service: { select: { price: true; name: true } } };
    }>[]
  >;
  // Custom methods to prevent Prisma leakage in MedicalRecordsService
  findMedicalRecordDetailByBookingId(
    bookingId: string,
    include?: Prisma.MedicalRecordInclude,
  ): Promise<MedicalRecordDetail | null>;
  saveSymptomsTransaction(
    bookingId: string,
    doctorId: string,
    patientProfileId: string,
    dto: {
      chiefComplaint?: string;
      clinicalFindings?: string;
      doctorNotes?: string;
      bloodPressure?: string;
      heartRate?: number;
      temperature?: number;
      spO2?: number;
      weightKg?: number;
      heightCm?: number;
      bmi?: number;
      medicalHistory?: string;
      allergies?: string;
      additionalSymptoms?: string;
      followUpNote?: string;
    },
    include?: Prisma.MedicalRecordInclude,
  ): Promise<MedicalRecordDetail>;
  findActiveServicesWithDoctors(serviceIds: string[]): Promise<
    Prisma.ServiceGetPayload<{
      include: {
        doctorServices: {
          include: {
            doctorProfile: {
              include: { user: { select: { id: true } } };
            };
          };
        };
      };
    }>[]
  >;
  orderServicesTransaction(
    bookingId: string,
    doctorId: string,
    booking: { patientProfileId: string; doctorId: string },
    servicesWithDoctors: Array<{
      id: string;
      performerType: PerformerType;
      name: string;
      doctorServices?: Array<{
        doctorProfile?: {
          user?: { id: string };
        };
      }>;
    }>,
    items: Array<{
      serviceId: string;
      performedBy?: string | null;
    }>,
    include?: Prisma.MedicalRecordInclude,
  ): Promise<{
    record: MedicalRecordDetail;
    orders: VisitServiceOrder[];
    labOrders: LabOrder[];
  }>;
  savePrescriptionTransaction(
    bookingId: string,
    doctorId: string,
    recordId: string,
    patientProfileId: string,
    oldBookingStatus: string,
    dto: {
      notes?: string;
      items?: Array<{
        visitServiceOrderId?: string;
        labOrderId?: string;
        medicineName: string;
        dosage: string;
        frequency: string;
        routeCode?: string;
        frequencyCode?: string;
        timingCode?: string;
        durationDays?: number;
        quantity: number;
        unit?: string;
        instructions?: string;
        sortOrder?: number;
        medicineId?: string;
        unitPrice?: number;
      }>;
    },
    include?: Prisma.MedicalRecordInclude,
  ): Promise<MedicalRecordDetail | null>;
  searchICD10(query: string): Promise<Icd10Code[]>;
  findPatientHistory(
    patientProfileId: string,
    skip: number,
    limit: number,
  ): Promise<[PatientHistoryItem[], number]>;
  getPatientClinicalStats(
    patientProfileId: string,
    startOfYear: Date,
  ): Promise<{
    totalVisits: number;
    visitsThisYear: number;
    abnormalResults: number;
  }>;
  getDoctorClinicalStats(
    doctorId: string,
    startOfToday: Date,
  ): Promise<{ abnormalLabsToday: number; abnormalVsoToday: number }>;
  fulfillPrescriptionTransaction(
    prescriptionId: string,
    pharmacyInvoiceId?: string,
  ): Promise<Prescription>;
  saveDiagnosis(
    recordId: string,
    dto: {
      diagnosisCode?: string;
      diagnosisName?: string;
      treatmentPlan?: string;
      doctorNotes?: string;
      followUpDate?: string | Date;
      followUpNote?: string;
    },
    include?: Prisma.MedicalRecordInclude,
  ): Promise<MedicalRecordDetail>;

  // Lab Orders business methods
  // Visit Service Orders business methods
  // Analytics-oriented methods
  findMedicalRecordsForVisitTrend(filter: {
    patientProfileId: string;
    gte: Date;
  }): Promise<Array<{ createdAt: Date }>>;

  findDiagnosisRecords(filter: {
    patientProfileId?: string;
    doctorId?: string;
  }): Promise<
    Array<{ diagnosisCode: string | null; diagnosisName: string | null }>
  >;

  findMedicalRecordsForKPIs(filter: { doctorId: string; gte: Date }): Promise<
    Array<{
      patientProfileId: string;
      diagnosisCode: string | null;
      followUpDate: Date | null;
      labOrders: Array<{ id: string }>;
    }>
  >;
}
