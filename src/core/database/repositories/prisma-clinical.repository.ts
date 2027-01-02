import { Injectable } from '@nestjs/common';
import { Icd10Code, Prisma } from '@prisma/client';
import { IClinicalRepository } from '../interfaces/clinical.repository.interface';
import { PrismaService } from '../prisma/prisma.service';
import { PatientHistoryItem } from '../types/prisma-payload.types';
import { matchesSearch } from 'src/common/utils/search-text.util';
import { TECHNICIAN_ORDERS, withLabOrders } from '../old-orders';

@Injectable()
export class PrismaClinicalRepository implements IClinicalRepository {
  constructor(private readonly prisma: PrismaService) {}

  async searchICD10(query: string): Promise<Icd10Code[]> {
    if (!query) {
      return this.prisma.icd10Code.findMany({
        take: 10,
        orderBy: { code: 'asc' },
      });
    }
    return this.prisma.icd10Code.findMany({
      where: matchesSearch(query),
      take: 20,
      orderBy: { code: 'asc' },
    });
  }

  async findPatientHistory(
    patientProfileId: string,
    skip: number,
    limit: number,
  ): Promise<[PatientHistoryItem[], number]> {
    const include = {
      booking: {
        include: {
          doctor: { select: { id: true, fullName: true } },
          service: { select: { id: true, name: true } },
        },
      },
      visit: {
        select: {
          visitDate: true,
          arrivedAt: true,
          status: true,
          doctor: { select: { id: true, fullName: true } },
        },
      },
      visitServiceOrders: { include: { service: true } },
      prescription: {
        include: { items: { orderBy: { sortOrder: 'asc' } } },
      },
    } as const;

    const [records, total] = await Promise.all([
      this.prisma.medicalRecord.findMany({
        where: { patientProfileId },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
        include,
      }),
      this.prisma.medicalRecord.count({
        where: { patientProfileId },
      }),
    ]);
    return [
      records.map(withLabOrders) as unknown as PatientHistoryItem[],
      total,
    ];
  }

  async findDiagnosisRecords(filter: {
    patientProfileId?: string;
    doctorId?: string;
  }): Promise<
    Array<{ diagnosisCode: string | null; diagnosisName: string | null }>
  > {
    const where: Prisma.MedicalRecordWhereInput = {
      diagnosisName: { not: null },
    };
    if (filter.patientProfileId)
      where.patientProfileId = filter.patientProfileId;
    if (filter.doctorId) where.doctorId = filter.doctorId;

    return this.prisma.medicalRecord.findMany({
      where,
      select: { diagnosisCode: true, diagnosisName: true },
    });
  }

  async findMedicalRecordsForKPIs(filter: {
    doctorId: string;
    gte: Date;
  }): Promise<
    Array<{
      patientProfileId: string;
      diagnosisCode: string | null;
      followUpDate: Date | null;
      labOrders: Array<{ id: string }>;
    }>
  > {
    const records = await this.prisma.medicalRecord.findMany({
      where: {
        doctorId: filter.doctorId,
        createdAt: { gte: filter.gte },
      },
      select: {
        patientProfileId: true,
        diagnosisCode: true,
        followUpDate: true,
        visitServiceOrders: {
          where: TECHNICIAN_ORDERS,
          select: { id: true },
        },
      },
    });
    return records.map(({ visitServiceOrders, ...r }) => ({
      ...r,
      labOrders: visitServiceOrders,
    }));
  }
}
