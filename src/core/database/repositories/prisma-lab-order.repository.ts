import { Injectable } from '@nestjs/common';
import {
  LabFormType,
  LabOrder,
  LabOrderStatus,
  Prisma,
  VisitStep,
} from '@prisma/client';
import { ILabOrderRepository } from '../interfaces/lab-order.repository.interface';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class PrismaLabOrderRepository implements ILabOrderRepository {
  constructor(private readonly prisma: PrismaService) {}

  // Visit Service Order
  // Prescription
  // ICD10 Code
  // Medicine

  findPendingLabOrdersForBilling(bookingId: string): Promise<LabOrder[]> {
    return this.prisma.labOrder.findMany({
      where: {
        bookingId,
        status: LabOrderStatus.PENDING,
        invoiceItem: null,
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async createLabOrderTransaction(
    bookingId: string,
    patientProfileId: string,
    doctorId: string,
    medicalRecordId: string,
    currentVisitStep: string | null,
    dto: {
      testName: string;
      testDescription?: string;
      serviceId?: string;
      assignedTechnicianId?: string;
    },
  ): Promise<LabOrder> {
    return this.prisma.$transaction(async (tx) => {
      if (currentVisitStep === 'SYMPTOMS_TAKEN') {
        await tx.medicalRecord.update({
          where: { id: medicalRecordId },
          data: {
            visitStep: VisitStep.SERVICES_ORDERED,
            orderedAt: new Date(),
          },
        });
      }

      return tx.labOrder.create({
        data: {
          bookingId,
          medicalRecordId,
          patientProfileId,
          doctorId,
          testName: dto.testName,
          testDescription: dto.testDescription,
          serviceId: dto.serviceId,
          assignedTechnicianId: dto.assignedTechnicianId ?? null,
          status: LabOrderStatus.PENDING,
        },
      });
    });
  }

  async findLabOrdersByBookingId(bookingId: string): Promise<
    Prisma.LabOrderGetPayload<{
      include: {
        result: true;
        service: {
          select: {
            id: true;
            name: true;
            labFormType: true;
          };
        };
        invoiceItem: {
          include: {
            invoice: {
              select: { id: true; invoiceNumber: true; status: true };
            };
          };
        };
      };
    }>[]
  > {
    return this.prisma.labOrder.findMany({
      where: { bookingId },
      include: {
        result: true,
        service: {
          select: {
            id: true,
            name: true,
            labFormType: true,
          },
        },
        invoiceItem: {
          include: {
            invoice: {
              select: { id: true, invoiceNumber: true, status: true },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findPendingLabOrders(): Promise<
    Prisma.LabOrderGetPayload<{
      include: {
        booking: {
          select: {
            bookingCode: true;
            doctor: {
              select: { fullName: true };
            };
            patientProfile: {
              select: {
                fullName: true;
                patientCode: true;
                gender: true;
                dateOfBirth: true;
              };
            };
          };
        };
      };
    }>[]
  > {
    return this.prisma.labOrder.findMany({
      where: {
        status: {
          in: [LabOrderStatus.PENDING, LabOrderStatus.IN_PROGRESS],
        },
      },
      include: {
        booking: {
          select: {
            bookingCode: true,
            doctor: {
              select: { fullName: true },
            },
            patientProfile: {
              select: {
                fullName: true,
                patientCode: true,
                gender: true,
                dateOfBirth: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findLabOrderWithRelations(
    id: string,
  ): Promise<Prisma.LabOrderGetPayload<{
    include: {
      result: true;
      medicalRecord: {
        select: {
          bloodPressure: true;
          heartRate: true;
          temperature: true;
          spO2: true;
          weightKg: true;
          heightCm: true;
          bmi: true;
          chiefComplaint: true;
          clinicalFindings: true;
          doctorNotes: true;
          allergies: true;
          diagnosisName: true;
        };
      };
      service: {
        select: {
          id: true;
          name: true;
          labFormType: true;
        };
      };
      booking: {
        select: {
          id: true;
          bookingCode: true;
          doctorId: true;
          patientProfileId: true;
          doctor: {
            select: {
              fullName: true;
              doctorProfile: { select: { specialties: true } };
            };
          };
          patientProfile: {
            select: {
              fullName: true;
              patientCode: true;
              gender: true;
              dateOfBirth: true;
            };
          };
        };
      };
    };
  }> | null> {
    return this.prisma.labOrder.findUnique({
      where: { id },
      include: {
        result: true,
        medicalRecord: {
          select: {
            bloodPressure: true,
            heartRate: true,
            temperature: true,
            spO2: true,
            weightKg: true,
            heightCm: true,
            bmi: true,
            chiefComplaint: true,
            clinicalFindings: true,
            doctorNotes: true,
            allergies: true,
            diagnosisName: true,
          },
        },
        service: {
          select: {
            id: true,
            name: true,
            labFormType: true,
          },
        },
        booking: {
          select: {
            id: true,
            bookingCode: true,
            doctorId: true,
            patientProfileId: true,
            doctor: {
              select: {
                fullName: true,
                doctorProfile: { select: { specialties: true } },
              },
            },
            patientProfile: {
              select: {
                fullName: true,
                patientCode: true,
                gender: true,
                dateOfBirth: true,
              },
            },
          },
        },
      },
    });
  }

  async findRecentCompletedLabOrders(
    patientProfileId: string,
    excludeOrderId: string,
    testName: string,
    serviceId?: string,
  ): Promise<
    Prisma.LabOrderGetPayload<{
      include: {
        result: true;
        assignedTechnician: { select: { fullName: true } };
      };
    }>[]
  > {
    return this.prisma.labOrder.findMany({
      where: {
        patientProfileId,
        id: { not: excludeOrderId },
        status: LabOrderStatus.COMPLETED,
        OR: [...(serviceId ? [{ serviceId }] : []), { testName }],
      },
      include: {
        result: true,
        assignedTechnician: { select: { fullName: true } },
      },
      orderBy: { updatedAt: 'desc' },
      take: 3,
    });
  }

  async findReadyToPerformLabOrders(
    technicianId?: string,
    technicianCategoryIds?: string[],
    hasSpecializations?: boolean,
    isAdminOrReceptionist?: boolean,
  ): Promise<
    Prisma.LabOrderGetPayload<{
      include: {
        service: {
          select: {
            id: true;
            name: true;
            labFormType: true;
            categoryId: true;
          };
        };
        booking: {
          select: {
            bookingCode: true;
            doctor: { select: { fullName: true } };
            patientProfile: {
              select: {
                fullName: true;
                patientCode: true;
                gender: true;
                dateOfBirth: true;
              };
            };
          };
        };
        assignedTechnician: {
          select: { id: true; fullName: true; avatar: true };
        };
      };
    }>[]
  > {
    let whereClause: Prisma.LabOrderWhereInput;

    if (isAdminOrReceptionist || !technicianId) {
      whereClause = {
        status: { in: [LabOrderStatus.PAID, LabOrderStatus.IN_PROGRESS] },
      };
    } else if (!hasSpecializations) {
      whereClause = {
        status: { in: [LabOrderStatus.PAID, LabOrderStatus.IN_PROGRESS] },
        OR: [
          { assignedTechnicianId: null },
          { assignedTechnicianId: technicianId },
        ],
      };
    } else {
      whereClause = {
        status: { in: [LabOrderStatus.PAID, LabOrderStatus.IN_PROGRESS] },
        OR: [
          { assignedTechnicianId: technicianId },
          {
            assignedTechnicianId: null,
            service: { categoryId: { in: technicianCategoryIds } },
          },
          {
            assignedTechnicianId: null,
            serviceId: null,
          },
        ],
      };
    }

    return this.prisma.labOrder.findMany({
      where: whereClause,
      include: {
        service: {
          select: {
            id: true,
            name: true,
            labFormType: true,
            categoryId: true,
          },
        },
        booking: {
          select: {
            bookingCode: true,
            doctor: { select: { fullName: true } },
            patientProfile: {
              select: {
                fullName: true,
                patientCode: true,
                gender: true,
                dateOfBirth: true,
              },
            },
          },
        },
        assignedTechnician: {
          select: { id: true, fullName: true, avatar: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getTechnicianStats(
    startOfDay: Date,
    endOfDay: Date,
  ): Promise<{ pending: number; inProgress: number; completedToday: number }> {
    const [pending, inProgress, completedToday] = await Promise.all([
      this.prisma.labOrder.count({
        where: { status: LabOrderStatus.PAID },
      }),
      this.prisma.labOrder.count({
        where: { status: LabOrderStatus.IN_PROGRESS },
      }),
      this.prisma.labOrder.count({
        where: {
          status: LabOrderStatus.COMPLETED,
          updatedAt: {
            gte: startOfDay,
            lte: endOfDay,
          },
        },
      }),
    ]);

    return { pending, inProgress, completedToday };
  }

  async findTechnicianHistoryPaginated(params: {
    userId?: string;
    isTechnician: boolean;
    startDate?: Date;
    endDate?: Date;
    categoryId?: string;
    labFormType?: string;
    search?: string;
    skip: number;
    take: number;
  }): Promise<
    [
      Prisma.LabOrderGetPayload<{
        include: {
          result: true;
          service: {
            select: {
              id: true;
              name: true;
              labFormType: true;
              categoryId: true;
            };
          };
          booking: {
            select: {
              bookingCode: true;
              doctor: {
                select: {
                  fullName: true;
                  doctorProfile: { select: { specialties: true } };
                };
              };
              patientProfile: {
                select: {
                  fullName: true;
                  patientCode: true;
                  gender: true;
                  dateOfBirth: true;
                };
              };
            };
          };
        };
      }>[],
      number,
    ]
  > {
    const where: Prisma.LabOrderWhereInput = {
      status: LabOrderStatus.COMPLETED,
    };

    if (params.isTechnician && params.userId) {
      where.OR = [
        { assignedTechnicianId: params.userId },
        { result: { recordedBy: params.userId } },
      ];
    }

    if (params.startDate || params.endDate) {
      where.updatedAt = {};
      if (params.startDate) {
        where.updatedAt.gte = params.startDate;
      }
      if (params.endDate) {
        where.updatedAt.lte = params.endDate;
      }
    }

    if (params.categoryId || params.labFormType) {
      where.service = {};
      if (params.categoryId) {
        where.service.categoryId = params.categoryId;
      }
      if (params.labFormType) {
        where.service.labFormType = params.labFormType as LabFormType;
      }
    }

    if (params.search) {
      where.booking = {
        OR: [
          { bookingCode: { contains: params.search } },
          {
            patientProfile: {
              OR: [
                { fullName: { contains: params.search } },
                { patientCode: { contains: params.search } },
              ],
            },
          },
        ],
      };
    }

    const [total, items] = await Promise.all([
      this.prisma.labOrder.count({ where }),
      this.prisma.labOrder.findMany({
        where,
        include: {
          result: true,
          service: {
            select: {
              id: true,
              name: true,
              labFormType: true,
              categoryId: true,
            },
          },
          booking: {
            select: {
              bookingCode: true,
              doctor: {
                select: {
                  fullName: true,
                  doctorProfile: { select: { specialties: true } },
                },
              },
              patientProfile: {
                select: {
                  fullName: true,
                  patientCode: true,
                  gender: true,
                  dateOfBirth: true,
                },
              },
            },
          },
        },
        orderBy: { updatedAt: 'desc' },
        skip: params.skip,
        take: params.take,
      }),
    ]);

    return [items, total];
  }

  async uploadLabResultTransaction(
    labOrderId: string,
    resultAuthorId: string,
    dto: {
      resultText?: string;
      resultFileUrl?: string;
      isAbnormal?: boolean;
      abnormalNote?: string;
    },
  ): Promise<LabOrder> {
    return this.prisma.$transaction(async (tx) => {
      await tx.labResult.upsert({
        where: { labOrderId },
        create: {
          labOrderId,
          resultText: dto.resultText,
          resultFileUrl: dto.resultFileUrl,
          isAbnormal: dto.isAbnormal,
          abnormalNote: dto.abnormalNote,
          recordedBy: resultAuthorId,
          resultDate: new Date(),
        },
        update: {
          resultText: dto.resultText,
          resultFileUrl: dto.resultFileUrl,
          isAbnormal: dto.isAbnormal,
          abnormalNote: dto.abnormalNote,
          recordedBy: resultAuthorId,
          resultDate: new Date(),
        },
      });

      return tx.labOrder.update({
        where: { id: labOrderId },
        data: { status: LabOrderStatus.COMPLETED },
        include: { result: true },
      });
    });
  }

  async findLabFileOwner(
    fileName: string,
  ): Promise<{ patientProfileId: string; doctorId: string } | null> {
    const result = await this.prisma.labResult.findFirst({
      where: { resultFileUrl: { contains: fileName } },
      select: {
        labOrder: { select: { patientProfileId: true, doctorId: true } },
      },
    });
    if (result) return result.labOrder;

    const order = await this.prisma.visitServiceOrder.findFirst({
      where: { resultFileUrl: { contains: fileName } },
      select: {
        patientProfileId: true,
        medicalRecord: { select: { doctorId: true } },
      },
    });
    return order
      ? {
          patientProfileId: order.patientProfileId,
          doctorId: order.medicalRecord.doctorId,
        }
      : null;
  }

  async updateLabOrderStatus(
    labOrderId: string,
    status: string,
  ): Promise<LabOrder> {
    return this.prisma.labOrder.update({
      where: { id: labOrderId },
      data: { status: status as LabOrderStatus },
    });
  }

  async findLabOrderForDeletion(id: string): Promise<Prisma.LabOrderGetPayload<{
    include: {
      invoiceItem: {
        include: {
          invoice: {
            select: { id: true; status: true };
          };
        };
      };
    };
  }> | null> {
    return this.prisma.labOrder.findUnique({
      where: { id },
      include: {
        invoiceItem: {
          include: {
            invoice: {
              select: { id: true, status: true },
            },
          },
        },
      },
    });
  }

  async deleteLabOrderById(id: string): Promise<LabOrder> {
    return this.prisma.labOrder.delete({
      where: { id },
    });
  }
}
