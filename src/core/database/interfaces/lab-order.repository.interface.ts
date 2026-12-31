export const I_LAB_ORDER_REPOSITORY = 'ILabOrderRepository';

export interface LabFileOwner {
  patientProfileId: string;
  doctorId: string;
  /** Published, see result-rules.ts. */
  isForPatient: boolean;
}

export interface ILabOrderRepository {
  /** Patient and doctor of the result a stored file is attached to, if any. */
  findLabFileOwner(fileName: string): Promise<LabFileOwner | null>;
}
