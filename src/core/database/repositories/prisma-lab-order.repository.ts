import { HttpStatus, Injectable } from '@nestjs/common';
import {
  LabFormType,
  LabOrder,
  Prisma,
  ServiceOrderStatus,
} from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import { containsText, matchesSearch } from 'src/common/utils/search-text.util';
import { VisitOrders, toOrderInput } from 'src/core/visits/visit-orders';
import { VisitStore } from 'src/core/visits/visit-store';
import { isForPatient } from 'src/core/patients/result-rules';
import {
  ILabOrderRepository,
  LabFileOwner,
} from '../interfaces/lab-order.repository.interface';
import { TECHNICIAN_ORDERS, toLabOrder } from '../old-orders';
import { PrismaService } from '../prisma/prisma.service';

type Repo = ILabOrderRepository;
type Found<K extends keyof Repo> = ReturnType<Repo[K]>;

const patient = {
  select: {
    fullName: true,
    patientCode: true,
    gender: true,
    dateOfBirth: true,
  },
} as const;
const doctor = {
  select: {
    fullName: true,
    doctorProfile: { select: { specialties: true } },
  },
} as const;
const service = {
  select: { id: true, name: true, labFormType: true, categoryId: true },
} as const;

/** Whose test it is. A patient without a booking has only a visit. */
const visitOfOrder = {
  visit: { select: { code: true, doctor, patientProfile: patient } },
  medicalRecord: {
    select: {
      booking: {
        select: {
          id: true,
          bookingCode: true,
          doctorId: true,
          patientProfileId: true,
          doctor,
          patientProfile: patient,
        },
      },
    },
  },
} as const;

/** Tests, which are service orders done by a technician. See old-orders.ts. */
@Injectable()
export class PrismaLabOrderRepository implements ILabOrderRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly store: VisitStore,
    private readonly visitOrders: VisitOrders,
  ) {}

  private async find(query: {
    where: Prisma.VisitServiceOrderWhereInput;
    include?: Prisma.VisitServiceOrderInclude;
    orderBy?: Prisma.VisitServiceOrderOrderByWithRelationInput;
    skip?: number;
    take?: number;
  }) {
    const rows = (await this.prisma.visitServiceOrder.findMany({
      ...query,
      where: { AND: [TECHNICIAN_ORDERS, query.where] },
      orderBy: query.orderBy ?? { createdAt: 'desc' },
      include: { ...visitOfOrder, ...query.include },
    })) as unknown as Prisma.VisitServiceOrderGetPayload<{
      include: typeof visitOfOrder;
    }>[];
    return rows.map(({ visit, medicalRecord, ...row }) => ({
      ...toLabOrder(row),
      booking:
        medicalRecord.booking ??
        (visit && {
          bookingCode: visit.code,
          doctor: visit.doctor,
          patientProfile: visit.patientProfile,
        }),
    }));
  }

  findPendingLabOrdersForBilling(bookingId: string): Promise<LabOrder[]> {
    return this.find({
      where: {
        bookingId,
        status: ServiceOrderStatus.PENDING,
        invoiceItem: null,
      },
      orderBy: { createdAt: 'asc' },
    }) as unknown as Promise<LabOrder[]>;
  }

  async createLabOrder(
    bookingId: string,
    doctorId: string,
    dto: {
      testDescription?: string;
      serviceId?: string;
      assignedTechnicianId?: string;
    },
  ): Promise<LabOrder> {
    const orderId = await this.store.transaction(async (tx) => {
      const chosen = dto.serviceId
        ? await tx.service.findUnique({ where: { id: dto.serviceId } })
        : null;
      if (!chosen) {
        // Typed in by hand it would have no price, and nobody could charge it
        throw new ApiException(
          'SERVICE.NOT_FOUND',
          'Choose the test from the price list',
          HttpStatus.BAD_REQUEST,
        );
      }
      const visitId = await this.store.visitOfBooking(tx, bookingId, doctorId);
      await this.store.withDoctor(tx, visitId, doctorId, { orAtTests: true });
      const { orderIds } = await this.store.order(tx, visitId, doctorId, [
        {
          ...toOrderInput(chosen, dto.assignedTechnicianId),
          note: dto.testDescription,
        },
      ]);
      return orderIds[0];
    });
    return this.labOrder(orderId);
  }

  private async labOrder(id: string): Promise<LabOrder> {
    const [order] = await this.find({ where: { id } });
    return order as unknown as LabOrder;
  }

  findLabOrdersByBookingId(
    bookingId: string,
  ): Found<'findLabOrdersByBookingId'> {
    return this.find({
      where: { bookingId },
      include: {
        service,
        invoiceItem: {
          include: {
            invoice: {
              select: { id: true, invoiceNumber: true, status: true },
            },
          },
        },
      },
    }) as unknown as Found<'findLabOrdersByBookingId'>;
  }

  findPendingLabOrders(): Found<'findPendingLabOrders'> {
    return this.find({
      where: {
        visitId: { not: null }, // Booked for later: nobody waits for it yet
        status: {
          in: [
            ServiceOrderStatus.PENDING,
            ServiceOrderStatus.PAID,
            ServiceOrderStatus.IN_PROGRESS,
          ],
        },
      },
    }) as unknown as Found<'findPendingLabOrders'>;
  }

  async findLabOrderWithRelations(
    id: string,
  ): Promise<Awaited<Found<'findLabOrderWithRelations'>>> {
    const [order] = await this.find({ where: { id }, include: { service } });
    if (!order) return null;
    const medicalRecord = await this.prisma.medicalRecord.findUnique({
      where: { id: order.medicalRecordId },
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
    });
    return { ...order, medicalRecord } as unknown as Awaited<
      Found<'findLabOrderWithRelations'>
    >;
  }

  findRecentCompletedLabOrders(
    patientProfileId: string,
    excludeOrderId: string,
    testName: string,
    serviceId?: string,
  ): Found<'findRecentCompletedLabOrders'> {
    return this.find({
      where: {
        patientProfileId,
        id: { not: excludeOrderId },
        status: ServiceOrderStatus.COMPLETED,
        OR: [...(serviceId ? [{ serviceId }] : []), { serviceName: testName }],
      },
      include: { performer: { select: { fullName: true } } },
      orderBy: { completedAt: 'desc' },
      take: 3,
    }) as unknown as Found<'findRecentCompletedLabOrders'>;
  }

  findReadyToPerformLabOrders(
    technicianId?: string,
    technicianCategoryIds?: string[],
    hasSpecializations?: boolean,
    isAdminOrReceptionist?: boolean,
  ): Found<'findReadyToPerformLabOrders'> {
    const mine: Prisma.VisitServiceOrderWhereInput = hasSpecializations
      ? {
          OR: [
            { performedBy: technicianId },
            {
              performedBy: null,
              service: { categoryId: { in: technicianCategoryIds } },
            },
            { performedBy: null, serviceId: null },
          ],
        }
      : { OR: [{ performedBy: null }, { performedBy: technicianId }] };

    return this.find({
      where: {
        status: {
          in: [ServiceOrderStatus.PAID, ServiceOrderStatus.IN_PROGRESS],
        },
        ...(!isAdminOrReceptionist && technicianId && mine),
      },
      include: {
        service,
        performer: { select: { id: true, fullName: true, avatar: true } },
      },
    }) as unknown as Found<'findReadyToPerformLabOrders'>;
  }

  async getTechnicianStats(
    startOfDay: Date,
    endOfDay: Date,
  ): Promise<{ pending: number; inProgress: number; completedToday: number }> {
    const count = (where: Prisma.VisitServiceOrderWhereInput) =>
      this.prisma.visitServiceOrder.count({
        where: { ...TECHNICIAN_ORDERS, ...where },
      });
    const [pending, inProgress, completedToday] = await Promise.all([
      count({ status: ServiceOrderStatus.PAID }),
      count({ status: ServiceOrderStatus.IN_PROGRESS }),
      count({
        status: ServiceOrderStatus.COMPLETED,
        completedAt: { gte: startOfDay, lte: endOfDay },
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
  }): Promise<Awaited<Found<'findTechnicianHistoryPaginated'>>> {
    const { userId, isTechnician, startDate, endDate, search } = params;
    const conditions: Prisma.VisitServiceOrderWhereInput[] = [
      { status: ServiceOrderStatus.COMPLETED },
    ];
    if (isTechnician && userId) {
      conditions.push({
        OR: [{ performedBy: userId }, { resultById: userId }],
      });
    }
    if (startDate || endDate) {
      conditions.push({ completedAt: { gte: startDate, lte: endDate } });
    }
    if (params.categoryId || params.labFormType) {
      conditions.push({
        service: {
          categoryId: params.categoryId,
          labFormType: params.labFormType as LabFormType | undefined,
        },
      });
    }
    if (search) {
      conditions.push({
        visit: {
          OR: [
            { code: containsText(search) },
            { booking: { bookingCode: containsText(search) } },
            { patientProfile: matchesSearch(search) },
          ],
        },
      });
    }

    const [total, items] = await Promise.all([
      this.prisma.visitServiceOrder.count({
        where: { AND: [TECHNICIAN_ORDERS, ...conditions] },
      }),
      this.find({
        where: { AND: conditions },
        include: { service },
        orderBy: { completedAt: 'desc' },
        skip: params.skip,
        take: params.take,
      }),
    ]);
    return [items, total] as unknown as Awaited<
      Found<'findTechnicianHistoryPaginated'>
    >;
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
    const { resultText, resultFileUrl, isAbnormal, abnormalNote } = dto;
    await this.visitOrders.saveResult(labOrderId, resultAuthorId, {
      resultText,
      resultFileUrl,
      isAbnormal,
      abnormalNote,
    });
    return this.labOrder(labOrderId);
  }

  async findLabFileOwner(fileName: string): Promise<LabFileOwner | null> {
    const order = await this.prisma.visitServiceOrder.findFirst({
      where: {
        OR: [
          { resultFileUrl: { contains: fileName } },
          { files: { has: fileName } },
          { files: { has: `/lab-files/${fileName}` } },
        ],
      },
      select: {
        patientProfileId: true,
        progress: true,
        explanation: true,
        alert: { select: { id: true } },
        medicalRecord: { select: { doctorId: true, signedAt: true } },
      },
    });
    return (
      order && {
        patientProfileId: order.patientProfileId,
        doctorId: order.medicalRecord.doctorId,
        isForPatient: isForPatient(order, order.medicalRecord.signedAt),
      }
    );
  }

  /** The three things the old screen can choose. A result comes with uploadLabResult. */
  async updateLabOrderStatus(
    labOrderId: string,
    status: string,
    actorId: string,
  ): Promise<LabOrder> {
    if (status === 'IN_PROGRESS') {
      await this.visitOrders.start(labOrderId, actorId);
    } else if (status === 'COMPLETED') {
      await this.visitOrders.saveResult(labOrderId, actorId, {});
    } else if (status === 'CANCELLED') {
      await this.visitOrders.decline(labOrderId, 'CANCELLED', actorId);
    } else {
      throw new ApiException(
        'LAB.STATUS_NOT_SET_BY_HAND',
        'Only a payment changes this status',
        HttpStatus.BAD_REQUEST,
      );
    }
    return this.labOrder(labOrderId);
  }

  async findLabOrderForDeletion(
    id: string,
  ): Promise<Awaited<Found<'findLabOrderForDeletion'>>> {
    const [order] = await this.find({
      where: { id },
      include: {
        invoiceItem: {
          include: { invoice: { select: { id: true, status: true } } },
        },
      },
    });
    return (order ?? null) as unknown as Awaited<
      Found<'findLabOrderForDeletion'>
    >;
  }

  async withdrawLabOrder(id: string, actorId: string): Promise<void> {
    await this.visitOrders.withdraw(id, actorId);
  }
}
