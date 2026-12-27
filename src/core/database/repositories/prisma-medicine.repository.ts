import { Injectable } from '@nestjs/common';
import { Medicine, Prisma } from '@prisma/client';
import { IMedicineRepository } from '../interfaces/medicine.repository.interface';
import { PrismaService } from '../prisma/prisma.service';
import { getSkip } from 'src/common/utils/pagination.util';

@Injectable()
export class PrismaMedicineRepository implements IMedicineRepository {
  constructor(private readonly prisma: PrismaService) {}

  // Prescription
  // ICD10 Code
  // Medicine

  createMedicine(args: Prisma.MedicineCreateArgs): Promise<Medicine> {
    return this.prisma.medicine.create(args);
  }

  updateMedicine(args: Prisma.MedicineUpdateArgs): Promise<Medicine> {
    return this.prisma.medicine.update(args);
  }

  async findMedicinesWithPagination(
    filters: { isActive?: boolean; search?: string },
    page = 1,
    limit = 10,
  ): Promise<[Medicine[], number]> {
    const { isActive, search } = filters;
    const where: Prisma.MedicineWhereInput = {};

    if (isActive !== undefined) {
      where.isActive = isActive;
    }

    if (search) {
      where.OR = [
        { genericName: { contains: search } },
        { brandName: { contains: search } },
        { code: { contains: search } },
        { notes: { contains: search } },
        { ingredients: { contains: search } },
      ];
    }

    const [medicines, total] = await Promise.all([
      this.prisma.medicine.findMany({
        where,
        skip: getSkip(page, limit),
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.medicine.count({ where }),
    ]);

    return [medicines, total];
  }

  async findMedicineDetail(id: string): Promise<Medicine | null> {
    return this.prisma.medicine.findUnique({
      where: { id },
    });
  }

  async findMedicineByCode(
    code: string,
    excludeId?: string,
  ): Promise<Medicine | null> {
    const where: Prisma.MedicineWhereInput = { code };
    if (excludeId) {
      where.id = { not: excludeId };
    }
    return this.prisma.medicine.findFirst({ where });
  }

  async getMedicineStatistics(): Promise<{
    totalMedicines: number;
    activeMedicines: number;
    outOfStockMedicines: number;
  }> {
    const [totalMedicines, activeMedicines, outOfStockMedicines] =
      await Promise.all([
        this.prisma.medicine.count({}),
        this.prisma.medicine.count({ where: { isActive: true } }),
        this.prisma.medicine.count({ where: { stockQuantity: 0 } }),
      ]);

    return {
      totalMedicines,
      activeMedicines,
      outOfStockMedicines,
    };
  }

  async createMedicinePlain(
    data: Prisma.MedicineCreateInput,
  ): Promise<Medicine> {
    return this.prisma.medicine.create({
      data,
    });
  }

  async updateMedicineById(
    id: string,
    data: Prisma.MedicineUpdateInput,
  ): Promise<Medicine> {
    return this.prisma.medicine.update({
      where: { id },
      data,
    });
  }

  async searchMedicines(query: string): Promise<Medicine[]> {
    if (!query) {
      return this.prisma.medicine.findMany({
        where: { isActive: true },
        take: 10,
        orderBy: { brandName: 'asc' },
      });
    }
    return this.prisma.medicine.findMany({
      where: {
        isActive: true,
        OR: [
          { brandName: { contains: query } },
          { genericName: { contains: query } },
        ],
      },
      take: 20,
      orderBy: { brandName: 'asc' },
    });
  }
}
