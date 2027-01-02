import { PatientProfile } from '@prisma/client';

export const I_PROFILE_REPOSITORY = 'IProfileRepository';

export interface IProfileRepository {
  findPatientProfileById(id: string): Promise<PatientProfile | null>;
  patientCodeExists(patientCode: string): Promise<boolean>;

  /** Highest NNNN among codes starting with `prefix`, or 0. */
  findHighestPatientCodeNumber(prefix: string): Promise<number>;
}
