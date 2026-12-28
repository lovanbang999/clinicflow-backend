import { Injectable } from '@nestjs/common';
import {
  BookingStatus,
  LabOrderStatus,
  PerformerType,
  Prisma,
  ServiceOrderStatus,
  VisitServiceOrder,
  VisitStep,
} from '@prisma/client';
import { TransactionClient } from '../interfaces/clinical.repository.interface';
import { IVisitServiceOrderRepository } from '../interfaces/visit-service-order.repository.interface';
import { PrismaService } from '../prisma/prisma.service';
import {
  AdvancedMedicalRecordWithBooking,
  DoctorSpecialistQueueItem,
  MedicalRecordDetail,
  VisitServiceOrderDetail,
  VisitServiceOrderWorklistItem,
} from '../types/prisma-payload.types';
import { lockMedicalRecord } from '../row-lock';

@Injectable()
export class PrismaVisitServiceOrderRepository implements IVisitServiceOrderRepository {
  constructor(private readonly prisma: PrismaService) {}
  private readonly visitIncludes = {
    visitServiceOrders: {
      include: { service: true, performer: true },
      orderBy: { createdAt: 'asc' },
    },
    labOrders: {
      include: { result: true, service: true },
      orderBy: { createdAt: 'asc' },
    },
    prescription: {
      include: { items: { orderBy: { sortOrder: 'asc' } } },
    },
    booking: {
      include: {
        doctor: true,
        patientProfile: true,
      },
    },
  } as const;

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

  async startSpecialistExaminationTransaction(
    vsoId: string,
    bookingId: string | null,
    doctorId: string,
    prevBookingStatus?: string,
  ): Promise<VisitServiceOrder> {
    return this.prisma.$transaction(async (tx) => {
      const updatedVso = await tx.visitServiceOrder.update({
        where: { id: vsoId },
        data: { status: ServiceOrderStatus.IN_PROGRESS },
      });

      if (bookingId) {
        await tx.booking.update({
          where: { id: bookingId },
          data: { status: 'AWAITING_RESULTS' },
        });

        await tx.bookingStatusHistory.create({
          data: {
            bookingId,
            oldStatus: (prevBookingStatus ?? 'CHECKED_IN') as BookingStatus,
            newStatus: 'AWAITING_RESULTS',
            changedById: doctorId,
            reason: 'Specialist examination started',
          },
        });
      }

      return updatedVso;
    });
  }

  async completeSpecialistExaminationTransaction(
    vsoId: string,
    dto: {
      resultText?: string;
      doctorNotes?: string;
      isAbnormal?: boolean;
      abnormalNote?: string;
      findings?: Prisma.InputJsonValue;
    },
    include?: Prisma.MedicalRecordInclude,
  ): Promise<{
    updatedVso: VisitServiceOrder;
    advanced: boolean;
    record?: MedicalRecordDetail | null;
  }> {
    const finalInclude = include === undefined ? this.visitIncludes : include;
    return this.prisma.$transaction(async (tx) => {
      const updatedVso = await tx.visitServiceOrder.update({
        where: { id: vsoId },
        data: {
          status: ServiceOrderStatus.COMPLETED,
          resultText: dto.resultText,
          specialistNote: dto.doctorNotes,
          isAbnormal: dto.isAbnormal,
          abnormalNote: dto.abnormalNote,
          findings: dto.findings as Prisma.InputJsonValue,
          completedAt: new Date(),
        },
      });

      const advResult = await this.maybeAdvanceToResultsReady(
        tx,
        updatedVso.medicalRecordId,
        finalInclude,
      );

      return {
        updatedVso,
        advanced: advResult.advanced,
        record: advResult.record,
      };
    });
  }

  async checkAndAdvanceToResultsReadyTransaction(
    medicalRecordId: string,
    include?: Prisma.MedicalRecordInclude,
  ): Promise<{ advanced: boolean; record?: MedicalRecordDetail | null }> {
    const finalInclude = include === undefined ? this.visitIncludes : include;
    return this.prisma.$transaction(async (tx) => {
      return this.maybeAdvanceToResultsReady(tx, medicalRecordId, finalInclude);
    });
  }

  private async maybeAdvanceToResultsReady(
    tx: TransactionClient,
    medicalRecordId: string,
    include?: Prisma.MedicalRecordInclude,
  ): Promise<{ advanced: boolean; record?: MedicalRecordDetail | null }> {
    const finalInclude = include === undefined ? this.visitIncludes : include;
    await lockMedicalRecord(tx, medicalRecordId);
    const allVso = await tx.visitServiceOrder.findMany({
      where: { medicalRecordId },
      select: { status: true },
    });

    const allLabs = await tx.labOrder.findMany({
      where: { medicalRecordId },
      select: { status: true },
    });

    if (allVso.length === 0 && allLabs.length === 0) {
      return { advanced: false };
    }

    const allVsoDone = allVso.every(
      (o) =>
        o.status === ServiceOrderStatus.COMPLETED ||
        o.status === ServiceOrderStatus.CANCELLED,
    );
    const allLabsDone = allLabs.every(
      (o) =>
        o.status === LabOrderStatus.COMPLETED ||
        o.status === LabOrderStatus.CANCELLED,
    );

    const record = await tx.medicalRecord.findUnique({
      where: { id: medicalRecordId },
      include: {
        booking: {
          include: { patientProfile: true },
        },
      },
    });

    if (allVsoDone && allLabsDone) {
      const allowedSteps: VisitStep[] = [
        VisitStep.SERVICES_ORDERED,
        VisitStep.AWAITING_RESULTS,
      ];

      if (record && allowedSteps.includes(record.visitStep)) {
        await tx.medicalRecord.update({
          where: { id: medicalRecordId },
          data: {
            visitStep: VisitStep.RESULTS_READY,
            version: { increment: 1 },
          },
        });

        const updatedRecord = await tx.medicalRecord.findUnique({
          where: { id: medicalRecordId },
          include: finalInclude,
        });

        return {
          advanced: true,
          record: updatedRecord as unknown as MedicalRecordDetail,
        };
      }
    }

    return {
      advanced: false,
      record: record as unknown as MedicalRecordDetail,
    };
  }

  async findVisitServiceOrderById(
    id: string,
  ): Promise<VisitServiceOrder | null> {
    return this.prisma.visitServiceOrder.findUnique({
      where: { id },
    });
  }

  async deleteVisitServiceOrderById(id: string): Promise<VisitServiceOrder> {
    return this.prisma.visitServiceOrder.delete({
      where: { id },
    });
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
      service: {
        performerType: PerformerType.DOCTOR,
      },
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

  async startVisitServiceOrder(
    orderId: string,
    technicianId: string,
  ): Promise<VisitServiceOrder> {
    return this.prisma.visitServiceOrder.update({
      where: { id: orderId },
      data: {
        status: ServiceOrderStatus.IN_PROGRESS,
        performedBy: technicianId,
        startedAt: new Date(),
      },
    });
  }

  async completeVisitServiceOrderTransaction(
    orderId: string,
    technicianId: string,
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
    return this.prisma.$transaction(async (tx) => {
      const completedOrder = await tx.visitServiceOrder.update({
        where: { id: orderId },
        data: {
          status: ServiceOrderStatus.COMPLETED,
          performedBy: technicianId,
          resultText: dto.resultText,
          findings: dto.findings as Prisma.InputJsonValue,
          resultFileUrl: dto.resultFileUrl,
          isAbnormal: dto.isAbnormal,
          abnormalNote: dto.abnormalNote,
          completedAt: new Date(),
        },
      });

      // Auto-advance MedicalRecord to RESULTS_READY if all sibling orders are done
      await lockMedicalRecord(tx, completedOrder.medicalRecordId);
      const allSiblings = await tx.visitServiceOrder.findMany({
        where: { medicalRecordId: completedOrder.medicalRecordId },
        select: { id: true, status: true },
      });

      const allLabs = await tx.labOrder.findMany({
        where: { medicalRecordId: completedOrder.medicalRecordId },
        select: { status: true },
      });

      const allVsoDone = allSiblings.every(
        (o) =>
          o.id === orderId ||
          o.status === ServiceOrderStatus.COMPLETED ||
          o.status === ServiceOrderStatus.CANCELLED,
      );
      const allLabsDone = allLabs.every(
        (o) =>
          o.status === LabOrderStatus.COMPLETED ||
          o.status === LabOrderStatus.CANCELLED,
      );

      if (allVsoDone && allLabsDone) {
        const record = await tx.medicalRecord.findUnique({
          where: { id: completedOrder.medicalRecordId },
          include: {
            booking: {
              include: { patientProfile: true },
            },
          },
        });

        // Only advance if currently AWAITING_RESULTS; never step backward
        if (record && record.visitStep === VisitStep.AWAITING_RESULTS) {
          await tx.medicalRecord.update({
            where: { id: completedOrder.medicalRecordId },
            data: {
              visitStep: VisitStep.RESULTS_READY,
              version: { increment: 1 },
            },
          });

          const updatedRecord = await tx.medicalRecord.findUnique({
            where: { id: completedOrder.medicalRecordId },
            include: {
              booking: {
                include: { patientProfile: true },
              },
            },
          });

          return {
            completedOrder,
            advanced: true,
            record:
              updatedRecord as unknown as AdvancedMedicalRecordWithBooking,
          };
        }
        return {
          completedOrder,
          advanced: false,
          record: record as unknown as AdvancedMedicalRecordWithBooking,
        };
      }

      return { completedOrder, advanced: false };
    });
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
