import { Medicine, Prisma } from '@prisma/client';

export const I_MEDICINE_REPOSITORY = 'IMedicineRepository';

export interface IMedicineRepository {
  // Prescription
  // ICD10 Code
  // Medicine
  createMedicine(args: Prisma.MedicineCreateArgs): Promise<Medicine>;
  updateMedicine(args: Prisma.MedicineUpdateArgs): Promise<Medicine>;
  findMedicinesWithPagination(
    filters: { isActive?: boolean; search?: string },
    page?: number,
    limit?: number,
  ): Promise<[Medicine[], number]>;
  findMedicineDetail(id: string): Promise<Medicine | null>;
  findMedicineByCode(
    code: string,
    excludeId?: string,
  ): Promise<Medicine | null>;
  getMedicineStatistics(): Promise<{
    totalMedicines: number;
    activeMedicines: number;
    outOfStockMedicines: number;
  }>;
  createMedicinePlain(data: Prisma.MedicineCreateInput): Promise<Medicine>;
  updateMedicineById(
    id: string,
    data: Prisma.MedicineUpdateInput,
  ): Promise<Medicine>;
  searchMedicines(query: string): Promise<Medicine[]>;
}
