import { coded } from 'src/common/exceptions/coded';
import { BadRequestException, Injectable } from '@nestjs/common';
import {
  BookingStatus,
  Icd10Code,
  LabOrder,
  LabOrderStatus,
  MedicalRecord,
  PerformerType,
  Prescription,
  Prisma,
  ServiceOrderStatus,
  VisitServiceOrder,
  VisitStep,
} from '@prisma/client';
import { IClinicalRepository } from '../interfaces/clinical.repository.interface';
import { PrismaService } from '../prisma/prisma.service';
import {
  MedicalRecordDetail,
  PatientHistoryItem,
} from '../types/prisma-payload.types';
import { matchesSearch } from 'src/common/utils/search-text.util';

@Injectable()
export class PrismaClinicalRepository implements IClinicalRepository {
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

  // Medical Record delegates

  async createMedicalRecordForBooking(
    bookingId: string,
    patientProfileId: string,
    doctorId: string,
  ): Promise<MedicalRecord> {
    return this.prisma.medicalRecord.create({
      data: {
        bookingId,
        patientProfileId,
        doctorId,
        isFinalized: false,
      },
    });
  }

  // Lab Order

  async findMedicalRecordByBookingId(
    bookingId: string,
  ): Promise<MedicalRecord | null> {
    return this.prisma.medicalRecord.findUnique({
      where: { bookingId },
    });
  }

  // Visit Service Order
  // Prescription
  // ICD10 Code
  // Medicine

  findPendingLabsForSync(bookingId: string): Promise<
    Prisma.LabOrderGetPayload<{
      include: { service: { select: { price: true } } };
    }>[]
  > {
    return this.prisma.labOrder.findMany({
      where: {
        bookingId,
        status: LabOrderStatus.PENDING,
      },
      include: { service: { select: { price: true } } },
    });
  }

  findPendingVsosForSync(bookingId: string): Promise<
    Prisma.VisitServiceOrderGetPayload<{
      include: { service: { select: { price: true; name: true } } };
    }>[]
  > {
    return this.prisma.visitServiceOrder.findMany({
      where: {
        bookingId,
        status: ServiceOrderStatus.PENDING,
      },
      include: { service: { select: { price: true, name: true } } },
    });
  }

  async findMedicalRecordDetailByBookingId(
    bookingId: string,
    include?: Prisma.MedicalRecordInclude,
  ): Promise<MedicalRecordDetail | null> {
    return this.prisma.medicalRecord.findUnique({
      where: { bookingId },
      include: include === undefined ? this.visitIncludes : include,
    }) as unknown as Promise<MedicalRecordDetail | null>;
  }

  async saveSymptomsTransaction(
    bookingId: string,
    doctorId: string,
    patientProfileId: string,
    dto: {
      chiefComplaint?: string;
      clinicalFindings?: string;
      doctorNotes?: string;
      bloodPressure?: string;
      heartRate?: number;
      temperature?: number;
      spO2?: number;
      weightKg?: number;
      heightCm?: number;
      bmi?: number;
      medicalHistory?: string;
      allergies?: string;
      additionalSymptoms?: string;
      followUpNote?: string;
    },
    include?: Prisma.MedicalRecordInclude,
  ): Promise<MedicalRecordDetail> {
    const finalInclude = include === undefined ? this.visitIncludes : include;
    return this.prisma.$transaction(async (tx) => {
      return tx.medicalRecord.upsert({
        where: { bookingId },
        create: {
          bookingId,
          patientProfileId,
          doctorId,
          visitStep: VisitStep.SYMPTOMS_TAKEN,
          chiefComplaint: dto.chiefComplaint,
          clinicalFindings: dto.clinicalFindings,
          doctorNotes: dto.doctorNotes,
          bloodPressure: dto.bloodPressure,
          heartRate: dto.heartRate,
          temperature: dto.temperature,
          spO2: dto.spO2,
          weightKg: dto.weightKg,
          heightCm: dto.heightCm,
          bmi: dto.bmi,
          medicalHistory: dto.medicalHistory,
          allergies: dto.allergies,
          additionalSymptoms: dto.additionalSymptoms,
          followUpNote: dto.followUpNote,
          symptomsAt: new Date(),
          version: 1,
        },
        update: {
          chiefComplaint: dto.chiefComplaint,
          clinicalFindings: dto.clinicalFindings,
          doctorNotes: dto.doctorNotes,
          bloodPressure: dto.bloodPressure,
          heartRate: dto.heartRate,
          temperature: dto.temperature,
          spO2: dto.spO2,
          weightKg: dto.weightKg,
          heightCm: dto.heightCm,
          bmi: dto.bmi,
          medicalHistory: dto.medicalHistory,
          allergies: dto.allergies,
          additionalSymptoms: dto.additionalSymptoms,
          followUpNote: dto.followUpNote,
          symptomsAt: new Date(),
          visitStep: VisitStep.SYMPTOMS_TAKEN,
          version: { increment: 1 },
        },
        include: finalInclude,
      });
    }) as unknown as Promise<MedicalRecordDetail>;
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
    booking: { patientProfileId: string; doctorId: string },
    servicesWithDoctors: Array<{
      id: string;
      performerType: PerformerType;
      name: string;
      doctorServices?: Array<{
        doctorProfile?: {
          user?: { id: string };
        };
      }>;
    }>,
    items: Array<{
      serviceId: string;
      performedBy?: string | null;
    }>,
    include?: Prisma.MedicalRecordInclude,
  ): Promise<{
    record: MedicalRecordDetail;
    orders: VisitServiceOrder[];
    labOrders: LabOrder[];
  }> {
    const finalInclude = include === undefined ? this.visitIncludes : include;
    return this.prisma.$transaction(async (tx) => {
      let record = await tx.medicalRecord.findUnique({
        where: { bookingId },
      });
      if (!record) {
        record = await tx.medicalRecord.create({
          data: {
            bookingId,
            patientProfileId: booking.patientProfileId,
            doctorId: booking.doctorId,
            visitStep: VisitStep.SYMPTOMS_TAKEN,
          },
        });
      }

      const lockedSteps: VisitStep[] = [
        VisitStep.DIAGNOSED,
        VisitStep.PRESCRIBED,
        VisitStep.COMPLETED,
      ];
      if (lockedSteps.includes(record.visitStep)) {
        throw new BadRequestException(
          coded(
            'EMR.ORDER_AFTER_CONCLUSION',
            'Cannot order services after diagnosis is finalized',
          ),
        );
      }

      const existing = await tx.visitServiceOrder.findMany({
        where: { medicalRecordId: record.id },
        select: { serviceId: true },
      });
      const existingIds = new Set(existing.map((o) => o.serviceId));
      const newItems = items.filter((i) => !existingIds.has(i.serviceId));

      if (newItems.length > 0) {
        for (const item of newItems) {
          const serviceId = item.serviceId;
          const svc = servicesWithDoctors.find((s) => s.id === serviceId);
          if (!svc) continue;

          if (svc.performerType === PerformerType.TECHNICIAN) {
            await tx.labOrder.create({
              data: {
                medicalRecordId: record.id,
                serviceId,
                patientProfileId: booking.patientProfileId,
                bookingId,
                doctorId: booking.doctorId,
                testName: svc.name,
                status: LabOrderStatus.PENDING,
              },
            });
          } else {
            const specialistUserId =
              item.performedBy ??
              svc?.doctorServices?.[0]?.doctorProfile?.user?.id ??
              null;

            await tx.visitServiceOrder.create({
              data: {
                medicalRecordId: record.id,
                serviceId,
                patientProfileId: booking.patientProfileId,
                bookingId,
                orderedBy: doctorId,
                performedBy: specialistUserId,
                status: ServiceOrderStatus.PENDING,
              },
            });
          }
        }
      }

      const newStep: VisitStep =
        record.visitStep === VisitStep.SYMPTOMS_TAKEN ||
        record.visitStep === VisitStep.SERVICES_ORDERED
          ? VisitStep.SERVICES_ORDERED
          : VisitStep.AWAITING_RESULTS;

      const updated = await tx.medicalRecord.update({
        where: { id: record.id },
        data: {
          visitStep: newStep,
          orderedAt: new Date(),
          version: { increment: 1 },
        },
        include: finalInclude,
      });

      const vsoOrders = await tx.visitServiceOrder.findMany({
        where: { medicalRecordId: record.id },
        include: { service: true },
      });

      const labOrders = await tx.labOrder.findMany({
        where: { medicalRecordId: record.id },
        include: { service: true },
      });

      return {
        record: updated as unknown as MedicalRecordDetail,
        orders: vsoOrders,
        labOrders,
      };
    });
  }

  async savePrescriptionTransaction(
    bookingId: string,
    doctorId: string,
    recordId: string,
    patientProfileId: string,
    oldBookingStatus: string,
    dto: {
      notes?: string;
      items?: Array<{
        visitServiceOrderId?: string;
        labOrderId?: string;
        medicineName: string;
        dosage: string;
        frequency: string;
        routeCode?: string;
        frequencyCode?: string;
        timingCode?: string;
        durationDays?: number;
        quantity: number;
        unit?: string;
        instructions?: string;
        sortOrder?: number;
        medicineId?: string;
        unitPrice?: number;
      }>;
    },
    include?: Prisma.MedicalRecordInclude,
  ): Promise<MedicalRecordDetail | null> {
    const finalInclude = include === undefined ? this.visitIncludes : include;
    return this.prisma.$transaction(async (tx) => {
      const prescription = await tx.prescription.upsert({
        where: { medicalRecordId: recordId },
        create: {
          medicalRecordId: recordId,
          patientProfileId,
          doctorId,
          notes: dto.notes,
          isFulfilledInternally: null,
        },
        update: { notes: dto.notes },
      });

      await tx.prescriptionItem.deleteMany({
        where: { prescriptionId: prescription.id },
      });

      if (dto.items && dto.items.length > 0) {
        await tx.prescriptionItem.createMany({
          data: dto.items.map((item, idx: number) => ({
            prescriptionId: prescription.id,
            visitServiceOrderId: item.visitServiceOrderId,
            labOrderId: item.labOrderId,
            medicineName: item.medicineName,
            dosage: item.dosage,
            frequency: item.frequency,
            routeCode: item.routeCode,
            frequencyCode: item.frequencyCode,
            timingCode: item.timingCode,
            durationDays: item.durationDays,
            quantity: item.quantity,
            unit: item.unit ?? 'viên',
            instructions: item.instructions,
            sortOrder: item.sortOrder ?? idx,
            medicineId: item.medicineId || null,
            unitPrice: item.unitPrice ?? null,
          })),
        });
      }

      await tx.medicalRecord.update({
        where: { id: recordId },
        data: {
          visitStep: VisitStep.COMPLETED,
          isFinalized: true,
          prescribedAt: new Date(),
          version: { increment: 1 },
        },
      });

      await tx.booking.update({
        where: { id: bookingId },
        data: { status: 'COMPLETED', doctorNotes: dto.notes },
      });

      await tx.bookingStatusHistory.create({
        data: {
          bookingId,
          oldStatus: oldBookingStatus as BookingStatus,
          newStatus: 'COMPLETED',
          changedById: doctorId,
          reason: 'Prescription issued — visit finalized',
        },
      });

      return tx.medicalRecord.findUnique({
        where: { id: recordId },
        include: finalInclude,
      });
    }) as unknown as Promise<MedicalRecordDetail | null>;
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
      visitServiceOrders: { include: { service: true } },
      labOrders: { include: { service: true } },
      prescription: {
        include: { items: { orderBy: { sortOrder: 'asc' } } },
      },
    } as const;

    return Promise.all([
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
    ]) as unknown as Promise<[PatientHistoryItem[], number]>;
  }

  async getPatientClinicalStats(
    patientProfileId: string,
    startOfYear: Date,
  ): Promise<{
    totalVisits: number;
    visitsThisYear: number;
    abnormalResults: number;
  }> {
    const [totalVisits, visitsThisYear, abnormalLabs, abnormalServices] =
      await Promise.all([
        this.prisma.medicalRecord.count({
          where: { patientProfileId },
        }),
        this.prisma.medicalRecord.count({
          where: {
            patientProfileId,
            createdAt: { gte: startOfYear },
          },
        }),
        this.prisma.labOrder.count({
          where: { patientProfileId, result: { isAbnormal: true } },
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
      abnormalResults: abnormalLabs + abnormalServices,
    };
  }

  async getDoctorClinicalStats(
    doctorId: string,
    startOfToday: Date,
  ): Promise<{ abnormalLabsToday: number; abnormalVsoToday: number }> {
    const [abnormalLabsToday, abnormalVsoToday] = await Promise.all([
      this.prisma.labOrder.count({
        where: {
          doctorId,
          result: {
            isAbnormal: true,
            createdAt: { gte: startOfToday },
          },
        },
      }),
      this.prisma.visitServiceOrder.count({
        where: {
          orderedBy: doctorId,
          isAbnormal: true,
          completedAt: { gte: startOfToday },
        },
      }),
    ]);

    return {
      abnormalLabsToday,
      abnormalVsoToday,
    };
  }

  async fulfillPrescriptionTransaction(
    prescriptionId: string,
    pharmacyInvoiceId?: string,
  ): Promise<Prescription> {
    return this.prisma.$transaction(async (tx) => {
      return tx.prescription.update({
        where: { id: prescriptionId },
        data: {
          isFulfilledInternally: true,
          fulfilledAt: new Date(),
          ...(pharmacyInvoiceId ? { pharmacyInvoiceId } : {}),
        },
      });
    });
  }

  async saveDiagnosis(
    recordId: string,
    dto: {
      diagnosisCode?: string;
      diagnosisName?: string;
      treatmentPlan?: string;
      doctorNotes?: string;
      followUpDate?: string | Date;
      followUpNote?: string;
    },
    include?: Prisma.MedicalRecordInclude,
  ): Promise<MedicalRecordDetail> {
    const finalInclude = include === undefined ? this.visitIncludes : include;
    return this.prisma.medicalRecord.update({
      where: { id: recordId },
      data: {
        diagnosisCode: dto.diagnosisCode,
        diagnosisName: dto.diagnosisName,
        treatmentPlan: dto.treatmentPlan,
        doctorNotes: dto.doctorNotes,
        followUpDate: dto.followUpDate ? new Date(dto.followUpDate) : null,
        followUpNote: dto.followUpNote,
        visitStep: VisitStep.DIAGNOSED,
        diagnosedAt: new Date(),
        version: { increment: 1 },
      },
      include: finalInclude,
    }) as unknown as Promise<MedicalRecordDetail>;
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
    return (await this.prisma.medicalRecord.findMany({
      where: {
        doctorId: filter.doctorId,
        createdAt: { gte: filter.gte },
      },
      select: {
        patientProfileId: true,
        diagnosisCode: true,
        followUpDate: true,
        labOrders: { select: { id: true } },
      },
    })) as unknown as Array<{
      patientProfileId: string;
      diagnosisCode: string | null;
      followUpDate: Date | null;
      labOrders: Array<{ id: string }>;
    }>;
  }
}
