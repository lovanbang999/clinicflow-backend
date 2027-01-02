import { Medicine } from '@prisma/client';

export const I_MEDICINE_REPOSITORY = 'IMedicineRepository';

export interface IMedicineRepository {
  searchMedicines(query: string): Promise<Medicine[]>;
}
