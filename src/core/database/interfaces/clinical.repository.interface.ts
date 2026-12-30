import {
  Icd10Code,
  LabOrder,
  MedicalRecord,
  PerformerType,
  Prescription,
  Prisma,
  VisitServiceOrder,
} from '@prisma/client';
import type {
  PrescriptionInput,
  RecordInput,
} from 'src/core/visits/visit-records';
import {
  MedicalRecordDetail,
  PatientHistoryItem,
} from '../types/prisma-payload.types';

export type TransactionClient = Prisma.TransactionClient;

export const I_CLINICAL_REPOSITORY = 'IClinicalRepository';

export interface IClinicalRepository {
  // Lab Order
  findMedicalRecordByBookingId(
    bookingId: string,
  ): Promise<MedicalRecord | null>;

  // Custom methods to prevent Prisma leakage in MedicalRecordsService
  findMedicalRecordDetailByBookingId(
    bookingId: string,
    include?: Prisma.MedicalRecordInclude,
  ): Promise<MedicalRecordDetail | null>;
  saveSymptoms(
    bookingId: string,
    doctorId: string,
    dto: RecordInput,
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
    services: Array<{
      id: string;
      performerType: PerformerType;
      name: string;
      price: Prisma.Decimal;
      isProcedure: boolean;
      doctorServices?: Array<{
        doctorProfile?: { user?: { id: string } };
      }>;
    }>,
    items: Array<{ serviceId: string; performedBy?: string | null }>,
  ): Promise<{
    record: MedicalRecordDetail;
    orders: VisitServiceOrder[];
    labOrders: LabOrder[];
  }>;
  savePrescription(
    bookingId: string,
    doctorId: string,
    dto: PrescriptionInput,
  ): Promise<MedicalRecordDetail>;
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
  dispensePrescription(
    prescriptionId: string,
    actorId: string,
    pharmacyInvoiceId?: string,
  ): Promise<Prescription>;
  saveDiagnosis(
    bookingId: string,
    doctorId: string,
    dto: RecordInput,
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
