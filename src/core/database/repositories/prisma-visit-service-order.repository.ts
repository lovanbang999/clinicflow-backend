import { Injectable } from '@nestjs/common';
import { Prisma, ServiceOrderStatus, VisitServiceOrder } from '@prisma/client';
import { IVisitServiceOrderRepository } from '../interfaces/visit-service-order.repository.interface';
import { PrismaService } from '../prisma/prisma.service';
import {
  AdvancedMedicalRecordWithBooking,
  DoctorSpecialistQueueItem,
  VisitPlaceSelect,
  MedicalRecordDetail,
  VisitServiceOrderDetail,
  VisitServiceOrderWorklistItem,
} from '../types/prisma-payload.types';
import { DOCTOR_ORDERS, RECORD_INCLUDE, withLabOrders } from '../old-orders';
import { VisitOrders } from 'src/core/visits/visit-orders';

@Injectable()
export class PrismaVisitServiceOrderRepository implements IVisitServiceOrderRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly visitOrders: VisitOrders,
  ) {}

  // Visit Service Order

  async hasAccessToVisitServiceOrder(
    bookingId: string,
    performedByUserId: string,
  ): Promise<boolean> {
    const vso = await this.prisma.visitServiceOrder.findFirst({
      where: {
        medicalRecord: { bookingId },
        performedBy: performedByUserId,
        status: { in: ['PAID', 'IN_PROGRESS'] },
      },
    });
    return !!vso;
  }

  async findPaidVsoPerformers(vsoIds: string[]): Promise<string[]> {
    const paidVsos = await this.prisma.visitServiceOrder.findMany({
      where: { id: { in: vsoIds }, performedBy: { not: null } },
      select: { performedBy: true },
    });

    return [
      ...new Set(
        paidVsos
          .map((v) => v.performedBy)
          .filter((id): id is string => id !== null),
      ),
    ];
  }

  startSpecialistExamination(
    vsoId: string,
    doctorId: string,
  ): Promise<VisitServiceOrder> {
    return this.visitOrders.start(vsoId, doctorId);
  }

  async completeSpecialistExamination(
    vsoId: string,
    doctorId: string,
    dto: {
      resultText?: string;
      doctorNotes?: string;
      isAbnormal?: boolean;
      abnormalNote?: string;
      findings?: Prisma.InputJsonValue;
    },
  ): Promise<{
    updatedVso: VisitServiceOrder;
    advanced: boolean;
    record?: MedicalRecordDetail | null;
  }> {
    const { doctorNotes, ...result } = dto;
    const { order, forDoctor } = await this.visitOrders.saveResult(
      vsoId,
      doctorId,
      { ...result, specialistNote: doctorNotes },
    );
    const { record } = await this.findResultsReady(order.medicalRecordId);
    return { updatedVso: order, advanced: forDoctor, record };
  }

  async findResultsReady(
    medicalRecordId: string,
  ): Promise<{ advanced: boolean; record?: MedicalRecordDetail | null }> {
    const record = await this.prisma.medicalRecord.findUnique({
      where: { id: medicalRecordId },
      include: {
        ...RECORD_INCLUDE,
        visit: { select: { station: true, status: true } },
      },
    });
    const visit = record?.visit;
    return {
      advanced:
        !!visit &&
        (visit.station === 'AWAITING_CONCLUSION' || visit.status !== 'OPEN'),
      record: withLabOrders(record) as unknown as MedicalRecordDetail | null,
    };
  }

  async findVisitServiceOrderById(
    id: string,
  ): Promise<VisitServiceOrder | null> {
    return this.prisma.visitServiceOrder.findUnique({
      where: { id },
    });
  }

  withdrawOrder(id: string, actorId: string): Promise<VisitServiceOrder> {
    return this.visitOrders.withdraw(id, actorId);
  }

  async countVisitServiceOrdersByMedicalRecordId(
    medicalRecordId: string,
  ): Promise<number> {
    return this.prisma.visitServiceOrder.count({
      where: { medicalRecordId },
    });
  }

  async findVisitServiceOrdersWorklist(
    status?: string,
  ): Promise<VisitServiceOrderWorklistItem[]> {
    const where: Prisma.VisitServiceOrderWhereInput = {
      status: status
        ? (status as ServiceOrderStatus)
        : {
            in: [ServiceOrderStatus.PENDING, ServiceOrderStatus.IN_PROGRESS],
          },
      ...DOCTOR_ORDERS,
    };

    return this.prisma.visitServiceOrder.findMany({
      where,
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
      include: {
        service: {
          select: { id: true, name: true, category: true, serviceCode: true },
        },
        medicalRecord: {
          include: {
            booking: {
              include: {
                patientProfile: {
                  select: {
                    id: true,
                    patientCode: true,
                    fullName: true,
                    phone: true,
                    gender: true,
                    dateOfBirth: true,
                  },
                },
                doctor: { select: { id: true, fullName: true } },
              },
            },
          },
        },
      },
    }) as unknown as Promise<VisitServiceOrderWorklistItem[]>;
  }

  startVisitServiceOrder(
    orderId: string,
    actorId: string,
  ): Promise<VisitServiceOrder> {
    return this.visitOrders.start(orderId, actorId);
  }

  async completeVisitServiceOrder(
    orderId: string,
    actorId: string,
    dto: {
      resultText?: string;
      findings?: Prisma.InputJsonValue;
      resultFileUrl?: string;
      isAbnormal?: boolean;
      abnormalNote?: string;
    },
  ): Promise<{
    completedOrder: VisitServiceOrder;
    advanced: boolean;
    record?: AdvancedMedicalRecordWithBooking | null;
  }> {
    const { order, forDoctor } = await this.visitOrders.saveResult(
      orderId,
      actorId,
      dto,
    );
    const record = await this.prisma.medicalRecord.findUnique({
      where: { id: order.medicalRecordId },
      include: { booking: { include: { patientProfile: true } } },
    });
    return {
      completedOrder: order,
      advanced: forDoctor,
      record: record as unknown as AdvancedMedicalRecordWithBooking,
    };
  }

  async findVisitServiceOrderDetailById(
    orderId: string,
  ): Promise<VisitServiceOrderDetail | null> {
    return this.prisma.visitServiceOrder.findUnique({
      where: { id: orderId },
      include: {
        service: true,
        medicalRecord: {
          include: {
            booking: {
              include: {
                patientProfile: true,
                doctor: { select: { id: true, fullName: true } },
              },
            },
          },
        },
      },
    }) as unknown as Promise<VisitServiceOrderDetail | null>;
  }

  async findDoctorSpecialistQueue(
    doctorId: string,
    startDate?: Date,
    endDate?: Date,
  ): Promise<DoctorSpecialistQueueItem[]> {
    const vsoStatusFilter = [
      ServiceOrderStatus.PAID,
      ServiceOrderStatus.IN_PROGRESS,
    ];
    const where: Prisma.VisitServiceOrderWhereInput = {
      ...DOCTOR_ORDERS,
      performedBy: doctorId,
      status: { in: vsoStatusFilter },
    };

    if (startDate && endDate) {
      where.createdAt = {
        gte: startDate,
        lte: endDate,
      };
    }

    return this.prisma.visitServiceOrder.findMany({
      where,
      include: {
        service: { select: { id: true, name: true } },
        visit: { select: VisitPlaceSelect },
        medicalRecord: {
          include: {
            booking: {
              include: {
                patientProfile: true,
                doctor: true,
                service: true,
                medicalRecord: {
                  select: {
                    id: true,
                    isFinalized: true,
                    chiefComplaint: true,
                    clinicalFindings: true,
                    diagnosisCode: true,
                    diagnosisName: true,
                    treatmentPlan: true,
                    doctorNotes: true,
                    followUpDate: true,
                    followUpNote: true,
                  },
                },
              },
            },
          },
        },
      },
      orderBy: { queueNumber: { sort: 'asc', nulls: 'first' } },
    });
  }
}
