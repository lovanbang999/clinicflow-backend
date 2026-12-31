import { Icd10Code } from '@prisma/client';
import { PatientHistoryItem } from '../types/prisma-payload.types';

export const I_CLINICAL_REPOSITORY = 'IClinicalRepository';

export interface IClinicalRepository {
  searchICD10(query: string): Promise<Icd10Code[]>;
  findPatientHistory(
    patientProfileId: string,
    skip: number,
    limit: number,
  ): Promise<[PatientHistoryItem[], number]>;

  // Lab Orders business methods
  // Visit Service Orders business methods
  // Analytics-oriented methods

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
