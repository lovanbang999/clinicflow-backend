import { HttpStatus, Injectable } from '@nestjs/common';
import {
  Icd10Code,
  LabOrder,
  MedicalRecord,
  PerformerType,
  Prescription,
  Prisma,
  VisitServiceOrder,
} from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import { IClinicalRepository } from '../interfaces/clinical.repository.interface';
import { PrismaService } from '../prisma/prisma.service';
import {
  MedicalRecordDetail,
  PatientHistoryItem,
} from '../types/prisma-payload.types';
import { matchesSearch } from 'src/common/utils/search-text.util';
import { toOrderInput } from 'src/core/visits/visit-orders';
import {
  PrescriptionInput,
  RecordInput,
  VisitRecords,
} from 'src/core/visits/visit-records';
import { VisitStore } from 'src/core/visits/visit-store';
import {
  DOCTOR_ORDERS,
  RECORD_INCLUDE,
  TECHNICIAN_ORDERS,
  withLabOrders,
} from '../old-orders';

@Injectable()
export class PrismaClinicalRepository implements IClinicalRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly store: VisitStore,
    private readonly records: VisitRecords,
  ) {}

  async findMedicalRecordByBookingId(
    bookingId: string,
  ): Promise<MedicalRecord | null> {
    return this.prisma.medicalRecord.findUnique({
      where: { bookingId },
    });
  }

  async findMedicalRecordDetailByBookingId(
    bookingId: string,
    include: Prisma.MedicalRecordInclude = RECORD_INCLUDE,
  ): Promise<MedicalRecordDetail | null> {
    const record = await this.prisma.medicalRecord.findUnique({
      where: { bookingId },
      include,
    });
    return withLabOrders(record) as unknown as MedicalRecordDetail | null;
  }

  private async detailOf(bookingId: string): Promise<MedicalRecordDetail> {
    return (await this.findMedicalRecordDetailByBookingId(bookingId))!;
  }

  async saveSymptoms(
    bookingId: string,
    doctorId: string,
    dto: RecordInput,
  ): Promise<MedicalRecordDetail> {
    await this.store.transaction(async (tx) => {
      const visitId = await this.store.visitOfBooking(tx, bookingId, doctorId);
      const { state } = await this.store.read(tx, visitId);
      if (state.station === 'WAITING_VITALS') {
        // The doctor measured them: nobody waits for the nurse any more
        await this.store.move(tx, visitId, { type: 'VITALS_DONE' }, doctorId);
      }
      await this.records.writeRecord(tx, visitId, doctorId, dto);
    });
    return this.detailOf(bookingId);
  }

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
  > {
    return this.prisma.service.findMany({
      where: { id: { in: serviceIds }, isActive: true },
      include: {
        doctorServices: {
          include: {
            doctorProfile: {
              include: { user: { select: { id: true } } },
            },
          },
          take: 1,
        },
      },
    });
  }

  async orderServicesTransaction(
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
  }> {
    await this.store.transaction(async (tx) => {
      const visitId = await this.store.visitOfBooking(tx, bookingId, doctorId);
      await this.store.withDoctor(tx, visitId, doctorId, { orAtTests: true });
      const existing = await tx.visitServiceOrder.findMany({
        where: { visitId, progress: { not: 'NOT_DONE' } },
        select: { serviceId: true },
      });
      const ordered = new Set(existing.map((o) => o.serviceId));
      const inputs = items.flatMap((item) => {
        const service = services.find((s) => s.id === item.serviceId);
        if (!service || ordered.has(service.id)) return [];
        const performer =
          service.performerType === PerformerType.TECHNICIAN
            ? null
            : (item.performedBy ??
              service.doctorServices?.[0]?.doctorProfile?.user?.id);
        return [toOrderInput(service, performer)];
      });
      if (inputs.length > 0) {
        await this.store.order(tx, visitId, doctorId, inputs);
      }
    });
    const record = await this.detailOf(bookingId);
    return {
      record,
      orders: record.visitServiceOrders,
      labOrders: record.labOrders,
    };
  }

  /** A draft: the visit goes on until the record is signed. */
  async savePrescription(
    bookingId: string,
    doctorId: string,
    dto: PrescriptionInput,
  ): Promise<MedicalRecordDetail> {
    const visitId = await this.store.transaction((tx) =>
      this.store.visitOfBooking(tx, bookingId, doctorId),
    );
    await this.records.savePrescription(visitId, doctorId, dto);
    return this.detailOf(bookingId);
  }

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

  async getPatientClinicalStats(
    patientProfileId: string,
    startOfYear: Date,
  ): Promise<{
    totalVisits: number;
    visitsThisYear: number;
    abnormalResults: number;
  }> {
    const [totalVisits, visitsThisYear, abnormalResults] = await Promise.all([
      this.prisma.medicalRecord.count({
        where: { patientProfileId },
      }),
      this.prisma.medicalRecord.count({
        where: {
          patientProfileId,
          createdAt: { gte: startOfYear },
        },
      }),
      this.prisma.visitServiceOrder.count({
        where: {
          patientProfileId,
          isAbnormal: true,
        },
      }),
    ]);

    return {
      totalVisits,
      visitsThisYear,
      abnormalResults,
    };
  }

  async getDoctorClinicalStats(
    doctorId: string,
    startOfToday: Date,
  ): Promise<{ abnormalLabsToday: number; abnormalVsoToday: number }> {
    const abnormalToday = (kind: { performerType: PerformerType }) =>
      this.prisma.visitServiceOrder.count({
        where: {
          ...kind,
          orderedBy: doctorId,
          isAbnormal: true,
          completedAt: { gte: startOfToday },
        },
      });
    const [abnormalLabsToday, abnormalVsoToday] = await Promise.all([
      abnormalToday(TECHNICIAN_ORDERS),
      abnormalToday(DOCTOR_ORDERS),
    ]);

    return {
      abnormalLabsToday,
      abnormalVsoToday,
    };
  }

  async dispensePrescription(
    prescriptionId: string,
    actorId: string,
    pharmacyInvoiceId?: string,
  ): Promise<Prescription> {
    const { medicalRecord } = await this.prisma.prescription.findUniqueOrThrow({
      where: { id: prescriptionId },
      select: { medicalRecord: { select: { visitId: true } } },
    });
    if (!medicalRecord?.visitId) {
      throw new ApiException(
        'PRESCRIPTION.NOT_FOUND',
        'This prescription was replaced',
        HttpStatus.NOT_FOUND,
      );
    }
    await this.records.dispense(
      medicalRecord.visitId,
      actorId,
      pharmacyInvoiceId,
    );
    return this.prisma.prescription.findUniqueOrThrow({
      where: { id: prescriptionId },
    });
  }

  async saveDiagnosis(
    bookingId: string,
    doctorId: string,
    dto: RecordInput,
  ): Promise<MedicalRecordDetail> {
    await this.store.transaction(async (tx) => {
      const visitId = await this.store.visitOfBooking(tx, bookingId, doctorId);
      await this.store.withDoctor(tx, visitId, doctorId);
      await this.records.writeRecord(tx, visitId, doctorId, {
        ...dto,
        followUpDate: dto.followUpDate || null,
      });
    });
    return this.detailOf(bookingId);
  }

  async findMedicalRecordsForVisitTrend(filter: {
    patientProfileId: string;
    gte: Date;
  }): Promise<Array<{ createdAt: Date }>> {
    return this.prisma.medicalRecord.findMany({
      where: {
        patientProfileId: filter.patientProfileId,
        createdAt: { gte: filter.gte },
      },
      select: { createdAt: true },
    });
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
