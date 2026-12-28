import { Injectable } from '@nestjs/common';
import {
  Booking,
  BookingSource,
  BookingStatus,
  InvoiceStatus,
  Prisma,
  VisitStep,
} from '@prisma/client';

import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import { IBookingRepository } from '../interfaces/booking.repository.interface';
import { PrismaService } from '../prisma/prisma.service';
import {
  BookingDetail,
  BookingInclude,
  BookingWithDuration,
  BookingWithRelations,
  ConfirmedBookingReminder,
} from '../types/prisma-payload.types';
import {
  AssignServiceAndMoveToConfirmedInput,
  CreateDirectServiceBookingInput,
  CreateOnlinePreBookingInput,
  CreateReceptionistBookingInput,
} from '../types/repository-input.types';
import { getSkip } from 'src/common/utils/pagination.util';
import { formatSequenceCode } from 'src/common/utils/code.util';
import { containsText, matchesSearch } from 'src/common/utils/search-text.util';
import { lockDoctor } from '../row-lock';

const bookingInclude = BookingInclude;

@Injectable()
export class PrismaBookingRepository implements IBookingRepository {
  constructor(private readonly prisma: PrismaService) {}

  countBooking(args: Prisma.BookingCountArgs): Promise<number> {
    return this.prisma.booking.count(args);
  }

  findManyBooking<T extends Prisma.BookingFindManyArgs>(
    args: Prisma.SelectSubset<T, Prisma.BookingFindManyArgs>,
  ): Promise<Prisma.BookingGetPayload<T>[]> {
    return this.prisma.booking.findMany(args) as Promise<
      Prisma.BookingGetPayload<T>[]
    >;
  }

  async countBookingsByService(
    serviceId: string,
    statuses?: string[],
  ): Promise<number> {
    const where: Prisma.BookingWhereInput = { serviceId };
    if (statuses && statuses.length > 0) {
      where.status = { in: statuses as BookingStatus[] };
    }
    return this.prisma.booking.count({ where });
  }

  // === Schedules (Working Hours, Breaks, Off Days, Slots) ===

  async countActiveBookingsForDoctorInSlot(
    doctorId: string,
    date: Date,
    startTime: string,
  ): Promise<number> {
    return this.prisma.booking.count({
      where: {
        doctorId,
        bookingDate: date,
        startTime,
        status: {
          in: [
            BookingStatus.PENDING,
            BookingStatus.CONFIRMED,
            BookingStatus.CHECKED_IN,
            BookingStatus.IN_PROGRESS,
            BookingStatus.AWAITING_RESULTS,
          ],
        },
      },
    });
  }

  async findConfirmedBookingsInTimeRange(
    startTime: Date,
    endTime: Date,
  ): Promise<ConfirmedBookingReminder[]> {
    return this.prisma.booking.findMany({
      where: {
        bookingDate: { gte: startTime, lte: endTime },
        isPreBooked: true,
        startTime: { not: null },
        status: { in: [BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN] },
      },
      include: {
        patientProfile: {
          select: {
            id: true,
            userId: true,
            fullName: true,
            user: { select: { email: true } },
          },
        },
        doctor: true,
        service: true,
      },
    });
  }

  // === Slot Reservations ===
  // === Bookings ===

  async createOnlinePreBookingTransaction(
    input: CreateOnlinePreBookingInput,
  ): Promise<BookingWithRelations> {
    return this.prisma.$transaction(async (tx) => {
      // Acquire row lock on doctor to serialize concurrent slot reservations/bookings
      await lockDoctor(tx, input.doctorId);

      const confirmedBookings = await tx.booking.count({
        where: {
          doctorId: input.doctorId,
          bookingDate: input.bookingDate,
          startTime: input.startTime,
          status: {
            in: [
              BookingStatus.PENDING,
              BookingStatus.CONFIRMED,
              BookingStatus.CHECKED_IN,
              BookingStatus.IN_PROGRESS,
              BookingStatus.AWAITING_RESULTS,
            ],
          },
        },
      });

      if (confirmedBookings >= input.maxSlotsPerHour) {
        throw new ApiException(
          MessageCodes.BOOKING_INVALID_TIME,
          'Time slot is no longer available (Race condition prevented)',
          409,
        );
      }

      const newBooking = await tx.booking.create({
        data: {
          patientProfileId: input.patientProfileId,
          doctorId: input.doctorId,
          serviceId: input.serviceId || undefined,
          bookingCode: input.bookingCode,
          bookingDate: input.bookingDate,
          startTime: input.startTime,
          endTime: input.endTime,
          isPreBooked: true,
          status: BookingStatus.PENDING,
          source: input.source,
          priority: input.priority,
          patientNotes: input.patientNotes,
          bookedBy: null,
          bookingMode: 'CONSULTATION_FIRST',
        },
        include: bookingInclude,
      });

      await tx.bookingStatusHistory.create({
        data: {
          bookingId: newBooking.id,
          oldStatus: null,
          newStatus: BookingStatus.PENDING,
          changedById: input.createdById || null,
          reason: 'Pre-booking created online',
        },
      });

      if (input.source === BookingSource.ONLINE) {
        await tx.slotReservation.deleteMany({
          where: {
            doctorId: input.doctorId,
            bookingDate: input.bookingDate,
            startTime: input.startTime,
            patientProfileId: input.patientProfileId,
          },
        });
      }

      return newBooking as unknown as BookingWithRelations;
    });
  }

  async createReceptionistBookingTransaction(
    input: CreateReceptionistBookingInput,
  ): Promise<BookingWithRelations> {
    return this.prisma.$transaction(async (tx) => {
      if (input.isPreBooked && input.startTime) {
        await lockDoctor(tx, input.doctorId);

        const confirmedBookings = await tx.booking.count({
          where: {
            doctorId: input.doctorId,
            bookingDate: input.bookingDate,
            startTime: input.startTime,
            status: {
              in: [
                BookingStatus.PENDING,
                BookingStatus.CONFIRMED,
                BookingStatus.CHECKED_IN,
                BookingStatus.IN_PROGRESS,
                BookingStatus.AWAITING_RESULTS,
              ],
            },
          },
        });

        if (confirmedBookings >= input.maxSlotsPerHour) {
          throw new ApiException(
            MessageCodes.BOOKING_INVALID_TIME,
            'Time slot is no longer available (Race condition prevented)',
            409,
          );
        }
      } else if (!input.isPreBooked) {
        await this.requireWalkInPlace(tx, input);
      }

      const newBooking = await tx.booking.create({
        data: {
          patientProfileId: input.patientProfileId,
          doctorId: input.doctorId,
          serviceId: input.serviceId || undefined,
          bookingCode: input.bookingCode,
          bookingDate: input.bookingDate,
          startTime: input.isPreBooked ? input.startTime : undefined,
          endTime: input.isPreBooked ? input.endTime : undefined,
          isPreBooked: input.isPreBooked,
          status: input.isPreBooked
            ? BookingStatus.PENDING
            : BookingStatus.CONFIRMED,
          source: input.source,
          priority: input.priority,
          patientNotes: input.patientNotes,
          bookedBy: input.createdById,
          confirmedAt: input.isPreBooked ? null : new Date(),
          roomId: input.roomId || undefined,
          bookingMode: 'CONSULTATION_FIRST',
        },
        include: bookingInclude,
      });

      await tx.bookingStatusHistory.create({
        data: {
          bookingId: newBooking.id,
          oldStatus: null,
          newStatus: input.isPreBooked
            ? BookingStatus.PENDING
            : BookingStatus.CONFIRMED,
          changedById: input.createdById,
          reason: input.isPreBooked
            ? 'Pre-booking created by receptionist, pending confirmation'
            : 'Walk-in booking created by receptionist, auto-confirmed',
        },
      });

      return newBooking as unknown as BookingWithRelations;
    });
  }

  async createDirectServiceBookingTransaction(
    input: CreateDirectServiceBookingInput,
  ): Promise<BookingWithRelations> {
    return this.prisma.$transaction(async (tx) => {
      if (input.isPreBooked && input.startTime) {
        await lockDoctor(tx, input.doctorId);

        const confirmedBookings = await tx.booking.count({
          where: {
            doctorId: input.doctorId,
            bookingDate: input.bookingDate,
            startTime: input.startTime,
            status: {
              in: [
                BookingStatus.PENDING,
                BookingStatus.CONFIRMED,
                BookingStatus.CHECKED_IN,
                BookingStatus.IN_PROGRESS,
                BookingStatus.AWAITING_RESULTS,
              ],
            },
          },
        });

        if (confirmedBookings >= input.maxSlotsPerHour) {
          throw new ApiException(
            MessageCodes.BOOKING_INVALID_TIME,
            'Time slot is no longer available (Race condition prevented)',
            409,
          );
        }
      } else if (!input.isPreBooked) {
        await this.requireWalkInPlace(tx, input);
      }

      const primaryService = input.services[0];

      const newBooking = await tx.booking.create({
        data: {
          patientProfileId: input.patientProfileId,
          doctorId: input.doctorId,
          serviceId: primaryService.id,
          bookingCode: input.bookingCode,
          bookingDate: input.bookingDate,
          startTime: input.isPreBooked ? input.startTime : undefined,
          endTime: input.isPreBooked ? input.endTime : undefined,
          isPreBooked: input.isPreBooked,
          status: BookingStatus.CONFIRMED,
          source: BookingSource.WALK_IN,
          priority: input.priority,
          patientNotes: input.patientNotes,
          bookedBy: input.createdById,
          confirmedAt: new Date(),
          roomId: input.roomId ?? undefined,
          bookingMode: 'DIRECT_SERVICE',
        },
        include: bookingInclude,
      });

      await tx.bookingStatusHistory.create({
        data: {
          bookingId: newBooking.id,
          oldStatus: null,
          newStatus: BookingStatus.CONFIRMED,
          changedById: input.createdById,
          reason:
            'Mode B — Direct service walk-in: patient knows what service they need',
        },
      });

      const medicalRecord = await tx.medicalRecord.create({
        data: {
          bookingId: newBooking.id,
          patientProfileId: input.patientProfileId,
          doctorId: input.doctorId,
          visitStep: VisitStep.SERVICES_ORDERED,
          orderedAt: new Date(),
          version: 1,
        },
      });

      const labOrdersToInvoice: Array<{
        service: (typeof input.services)[0];
        orderId: string;
      }> = [];
      const visitOrdersToInvoice: Array<{
        service: (typeof input.services)[0];
        orderId: string;
      }> = [];

      for (const svc of input.services) {
        if (svc.performerType === 'TECHNICIAN') {
          const labOrder = await tx.labOrder.create({
            data: {
              medicalRecordId: medicalRecord.id,
              serviceId: svc.id,
              patientProfileId: input.patientProfileId,
              bookingId: newBooking.id,
              doctorId: input.doctorId,
              testName: svc.name,
              status: 'PENDING',
            },
          });
          labOrdersToInvoice.push({ service: svc, orderId: labOrder.id });
        } else {
          const explicitAssignment = input.serviceAssignments?.find(
            (a) => a.serviceId === svc.id,
          );
          const performingUserId =
            explicitAssignment?.performingDoctorId ?? null;

          const visitOrder = await tx.visitServiceOrder.create({
            data: {
              medicalRecordId: medicalRecord.id,
              serviceId: svc.id,
              patientProfileId: input.patientProfileId,
              bookingId: newBooking.id,
              orderedBy: input.doctorId,
              performedBy: performingUserId,
              status: 'PENDING',
            },
          });
          visitOrdersToInvoice.push({ service: svc, orderId: visitOrder.id });
        }
      }

      const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const prefix = `INV-${dateStr}-`;

      const generateSequence = async (key: string): Promise<number> => {
        const result = await tx.sequenceCounter.upsert({
          where: { key },
          create: { key, value: 1 },
          update: { value: { increment: 1 } },
        });
        return result.value;
      };

      if (labOrdersToInvoice.length > 0) {
        const count = await generateSequence(prefix);
        const invoiceNumber = formatSequenceCode(prefix, count);
        const totalAmount = labOrdersToInvoice.reduce(
          (sum, item) => sum + Number(item.service.price),
          0,
        );

        await tx.invoice.create({
          data: {
            bookingId: newBooking.id,
            patientProfileId: input.patientProfileId,
            invoiceType: 'SERVICE',
            invoiceNumber,
            subtotal: totalAmount,
            discountAmount: 0,
            vatRate: 0,
            vatAmount: 0,
            taxAmount: 0,
            totalAmount,
            status: 'DRAFT',
            notes: 'Mode B — Thu tiền tại quầy lễ tân (Dịch vụ CLS).',
            items: {
              create: labOrdersToInvoice.map((item, idx) => ({
                itemName: item.service.name,
                unitPrice: Number(item.service.price),
                quantity: 1,
                totalPrice: Number(item.service.price),
                sortOrder: idx,
                labOrderId: item.orderId,
                serviceId: item.service.id,
              })),
            },
          },
        });
      }

      if (visitOrdersToInvoice.length > 0) {
        const count = await generateSequence(prefix);
        const invoiceNumber = formatSequenceCode(prefix, count);
        const totalAmount = visitOrdersToInvoice.reduce(
          (sum, item) => sum + Number(item.service.price),
          0,
        );

        await tx.invoice.create({
          data: {
            bookingId: newBooking.id,
            patientProfileId: input.patientProfileId,
            invoiceType: 'SERVICE',
            invoiceNumber,
            subtotal: totalAmount,
            discountAmount: 0,
            vatRate: 0,
            vatAmount: 0,
            taxAmount: 0,
            totalAmount,
            status: 'DRAFT',
            notes: 'Mode B — Thu tiền tại quầy lễ tân (Khám chuyên khoa).',
            items: {
              create: visitOrdersToInvoice.map((item, idx) => ({
                itemName: item.service.name,
                unitPrice: Number(item.service.price),
                quantity: 1,
                totalPrice: Number(item.service.price),
                sortOrder: idx,
                visitServiceOrderId: item.orderId,
                serviceId: item.service.id,
              })),
            },
          },
        });
      }

      return newBooking as unknown as BookingWithRelations;
    });
  }

  async assignServiceAndMoveToConfirmedTransaction(
    input: AssignServiceAndMoveToConfirmedInput,
  ): Promise<Booking> {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.booking.update({
        where: { id: input.bookingId },
        data: {
          serviceId: input.serviceId,
          doctorId: input.doctorId,
          status: BookingStatus.CONFIRMED,
          checkedInAt: null,
        },
      });

      await tx.bookingStatusHistory.create({
        data: {
          bookingId: input.bookingId,
          oldStatus: input.oldStatus,
          newStatus: BookingStatus.CONFIRMED,
          changedById: input.changedById,
          reason:
            'Service assigned by consultation doctor. Moved to payment stage.',
        },
      });

      return updated;
    });
  }

  async updateBookingStatusTransaction(
    bookingId: string,
    status: BookingStatus,
    changedById: string,
    reason: string,
    doctorNotes?: string,
    extraData?: Prisma.BookingUpdateInput,
  ): Promise<BookingWithRelations> {
    return this.prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: bookingId },
        include: bookingInclude,
      });

      if (!booking) {
        throw new ApiException(
          MessageCodes.BOOKING_NOT_FOUND,
          'Booking not found',
          404,
          'Status update failed',
        );
      }

      const updateData: Prisma.BookingUpdateInput = {
        status,
        doctorNotes: doctorNotes || booking.doctorNotes,
      };

      if (status === BookingStatus.CONFIRMED) {
        updateData.confirmedAt = new Date();
      }
      if (status === BookingStatus.CHECKED_IN) {
        updateData.checkedInAt = new Date();
      }

      if (extraData) {
        Object.assign(updateData, extraData);
      }

      const updated = await tx.booking.update({
        where: { id: bookingId },
        data: updateData,
        include: bookingInclude,
      });

      await tx.bookingStatusHistory.create({
        data: {
          bookingId,
          oldStatus: booking.status,
          newStatus: status,
          changedById,
          reason,
        },
      });

      if (
        status === BookingStatus.CANCELLED ||
        status === BookingStatus.COMPLETED ||
        status === BookingStatus.NO_SHOW
      ) {
        if (status === BookingStatus.COMPLETED) {
          await tx.invoice.updateMany({
            where: {
              bookingId,
              status: { in: [InvoiceStatus.DRAFT, InvoiceStatus.OPEN] },
            },
            data: { status: InvoiceStatus.ISSUED },
          });
        } else {
          await tx.invoice.updateMany({
            where: {
              bookingId,
              status: { in: [InvoiceStatus.DRAFT, InvoiceStatus.OPEN] },
            },
            data: { status: InvoiceStatus.CANCELLED },
          });
        }
      }

      if (status === BookingStatus.IN_PROGRESS) {
        const doctorUser = await tx.user.findUnique({
          where: { id: updated.doctorId },
          include: { doctorProfile: { select: { consultationFee: true } } },
        });
        const fee = Number(doctorUser?.doctorProfile?.consultationFee ?? 0);

        if (fee > 0) {
          const existingConsultation = await tx.invoice.findFirst({
            where: {
              bookingId,
              invoiceType: 'CONSULTATION',
              status: { notIn: ['CANCELLED'] },
            },
          });
          if (!existingConsultation) {
            const count = await tx.invoice.count();
            const invoiceNumber = `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${String(count + 1).padStart(4, '0')}`;
            await tx.invoice.create({
              data: {
                bookingId,
                patientProfileId: updated.patientProfileId,
                invoiceType: 'CONSULTATION',
                invoiceNumber,
                subtotal: fee,
                discountAmount: 0,
                vatRate: 0,
                vatAmount: 0,
                taxAmount: 0,
                totalAmount: fee,
                status: 'DRAFT',
                notes: 'Phí tư vấn — thu tại bước B3 khi BN ra quầy lễ tân',
                items: {
                  create: {
                    itemName: 'Phí khám tư vấn',
                    unitPrice: fee,
                    quantity: 1,
                    totalPrice: fee,
                    sortOrder: 0,
                  },
                },
              },
            });
          }
        }
      }

      return updated as unknown as BookingWithRelations;
    });
  }

  async countConfirmedBookingsForSlot(
    doctorId: string,
    date: Date,
    timeSlot: string,
  ): Promise<number> {
    return this.prisma.booking.count({
      where: {
        doctorId,
        bookingDate: date,
        startTime: timeSlot,
        status: {
          in: [
            BookingStatus.PENDING,
            BookingStatus.CONFIRMED,
            BookingStatus.CHECKED_IN,
            BookingStatus.IN_PROGRESS,
          ],
        },
      },
    });
  }

  async findBookingsPaginated(filterDto: {
    patientProfileId?: string;
    doctorId?: string;
    serviceId?: string;
    status?: BookingStatus;
    date?: string;
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<[BookingWithRelations[], number]> {
    const {
      patientProfileId,
      doctorId,
      serviceId,
      status,
      date,
      search,
      page = 1,
      limit = 10,
    } = filterDto;

    const where: Prisma.BookingWhereInput = {};

    if (patientProfileId) where.patientProfileId = patientProfileId;
    if (doctorId) where.doctorId = doctorId;
    if (serviceId) where.serviceId = serviceId;
    if (status) where.status = status;
    if (date) where.bookingDate = new Date(date);

    if (search) {
      where.OR = [
        { bookingCode: containsText(search) },
        { patientProfile: matchesSearch(search) },
      ];
    }

    const [bookings, total] = await Promise.all([
      this.prisma.booking.findMany({
        where,
        include: bookingInclude,
        skip: getSkip(page, limit),
        take: limit,
        orderBy: [
          { bookingDate: 'desc' },
          { startTime: { sort: 'desc', nulls: 'last' } },
        ],
      }),
      this.prisma.booking.count({ where }),
    ]);

    return [bookings as unknown as BookingWithRelations[], total];
  }

  async findPatientBookingsPaginated(
    patientProfileId: string,
    statusFilter: string | undefined,
    page: number,
    limit: number,
  ): Promise<[BookingWithRelations[], number]> {
    const where: Prisma.BookingWhereInput = {
      patientProfileId,
    };

    if (statusFilter) {
      if (statusFilter === 'upcoming') {
        where.status = {
          in: ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'QUEUED', 'IN_PROGRESS'],
        };
      } else if (statusFilter === 'completed') {
        where.status = 'COMPLETED';
      } else if (statusFilter === 'cancelled') {
        where.status = { in: ['CANCELLED', 'NO_SHOW'] };
      } else if (statusFilter !== 'all') {
        where.status = statusFilter as BookingStatus;
      }
    }

    const [bookings, total] = await Promise.all([
      this.prisma.booking.findMany({
        where,
        include: {
          service: {
            select: {
              id: true,
              name: true,
              durationMinutes: true,
              price: true,
              iconUrl: true,
            },
          },
          doctor: {
            select: {
              id: true,
              fullName: true,
              email: true,
              avatar: true,
            },
          },
          queueRecord: true,
        },
        skip: getSkip(page, limit),
        take: limit,
        orderBy: [
          { bookingDate: 'desc' },
          { startTime: { sort: 'desc', nulls: 'last' } },
        ],
      }),
      this.prisma.booking.count({ where }),
    ]);

    return [bookings as unknown as BookingWithRelations[], total];
  }

  async findDoctorPatientsPaginated(
    doctorId: string,
    search: string | undefined,
    page: number,
    limit: number,
  ): Promise<{ patients: any[]; total: number }> {
    const patientWhere: Prisma.PatientProfileWhereInput = search
      ? matchesSearch(search)
      : {};

    // Get distinct patientProfileIds that have at least one COMPLETED booking with this doctor
    const completedPatientIds = await this.prisma.booking.findMany({
      where: {
        doctorId,
        status: BookingStatus.COMPLETED,
        patientProfile: search ? patientWhere : undefined,
      },
      select: { patientProfileId: true },
      distinct: ['patientProfileId'],
      skip: getSkip(page, limit),
      take: limit,
      orderBy: { bookingDate: 'desc' },
    });

    const totalDistinct = await this.prisma.booking.findMany({
      where: {
        doctorId,
        status: BookingStatus.COMPLETED,
        patientProfile: search ? patientWhere : undefined,
      },
      select: { patientProfileId: true },
      distinct: ['patientProfileId'],
    });

    const ids = completedPatientIds.map((b) => b.patientProfileId);

    const patients = await Promise.all(
      ids.map(async (patientProfileId) => {
        const profile = await this.prisma.patientProfile.findUnique({
          where: { id: patientProfileId },
          select: {
            id: true,
            patientCode: true,
            fullName: true,
            phone: true,
            gender: true,
            dateOfBirth: true,
            bloodType: true,
            allergies: true,
          },
        });

        const [totalVisits, lastVisitRecord] = await Promise.all([
          this.prisma.booking.count({
            where: {
              doctorId,
              patientProfileId,
              status: BookingStatus.COMPLETED,
            },
          }),
          this.prisma.booking.findFirst({
            where: {
              doctorId,
              patientProfileId,
              status: BookingStatus.COMPLETED,
            },
            orderBy: { bookingDate: 'desc' },
            select: { bookingDate: true, service: { select: { name: true } } },
          }),
        ]);

        return {
          ...profile,
          totalVisits,
          lastVisitDate: lastVisitRecord?.bookingDate ?? null,
          lastServiceName: lastVisitRecord?.service?.name ?? null,
        };
      }),
    );

    return {
      patients,
      total: totalDistinct.length,
    };
  }

  async findBookingById(id: string): Promise<BookingDetail | null> {
    return this.prisma.booking.findUnique({
      where: { id },
      include: {
        ...BookingInclude,
        queueRecord: true,
        statusHistory: {
          include: {
            changedBy: { select: { id: true, fullName: true, role: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
        medicalRecord: {
          include: {
            prescription: { include: { items: true } },
            labOrders: true,
          },
        },
      },
    });
  }

  async findBookingWithRelations(
    id: string,
  ): Promise<BookingWithRelations | null> {
    return this.prisma.booking.findUnique({
      where: { id },
      include: bookingInclude,
    }) as unknown as Promise<BookingWithRelations | null>;
  }

  async findActiveExamination(doctorId: string): Promise<Booking | null> {
    return this.prisma.booking.findFirst({
      where: {
        doctorId,
        status: BookingStatus.IN_PROGRESS,
        medicalRecord: null,
      },
    });
  }

  async findBookingsByDoctorAndDate(
    doctorId: string,
    date: Date,
  ): Promise<BookingWithDuration[]> {
    return this.prisma.booking.findMany({
      where: {
        doctorId,
        bookingDate: date,
        status: {
          in: [
            BookingStatus.PENDING,
            BookingStatus.CONFIRMED,
            BookingStatus.CHECKED_IN,
            BookingStatus.IN_PROGRESS,
          ],
        },
      },
      include: {
        service: { select: { durationMinutes: true, maxSlotsPerHour: true } },
      },
    });
  }

  async findAffectedBookingsForDateRange(
    doctorId: string,
    startDate: Date,
    endDate: Date,
  ): Promise<BookingWithRelations[]> {
    return this.prisma.booking.findMany({
      where: {
        doctorId,
        bookingDate: { gte: startDate, lte: endDate },
        status: {
          in: [
            BookingStatus.PENDING,
            BookingStatus.CONFIRMED,
            BookingStatus.CHECKED_IN,
          ],
        },
      },
      include: BookingInclude,
      orderBy: { startTime: { sort: 'asc', nulls: 'first' } },
    });
  }

  async updateBookingEstimatedTime(
    id: string,
    estimatedTime: Date,
  ): Promise<void> {
    await this.prisma.booking.update({
      where: { id },
      data: { estimatedTime },
    });
  }

  // === Queues ===
  // Generic CRUD implementations
  count(args: Prisma.BookingCountArgs): Promise<number> {
    return this.prisma.booking.count(args);
  }

  findMany<T extends Prisma.BookingFindManyArgs>(
    args: Prisma.SelectSubset<T, Prisma.BookingFindManyArgs>,
  ): Promise<Prisma.BookingGetPayload<T>[]> {
    return this.prisma.booking.findMany(args) as Promise<
      Prisma.BookingGetPayload<T>[]
    >;
  }

  update(args: Prisma.BookingUpdateArgs): Promise<Booking> {
    return this.prisma.booking.update(args);
  }

  async findTreatmentRelationship(
    doctorId: string,
    patientProfileId: string,
  ): Promise<any> {
    return this.prisma.booking.findFirst({
      where: {
        doctorId,
        patientProfileId,
      },
    });
  }

  async findBookingForInvoiceCreation(bookingId: string): Promise<any> {
    return this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        service: true,
        patientProfile: { select: { id: true, fullName: true } },
      },
    });
  }

  async findBookingPatientProfileId(bookingId: string): Promise<any> {
    return this.prisma.booking.findUnique({
      where: { id: bookingId },
      select: { id: true, patientProfileId: true },
    });
  }

  async findWorkspaceQueueBookings(params: {
    todayStart: Date;
    tomorrowStart: Date;
    thirtyDaysAgo: Date;
    search?: string;
  }): Promise<
    Prisma.BookingGetPayload<{
      include: {
        patientProfile: true;
        doctor: { select: { fullName: true } };
        medicalRecord: true;
        invoices: {
          include: { items: true };
        };
      };
    }>[]
  > {
    const { todayStart, tomorrowStart, thirtyDaysAgo, search } = params;

    const dateFilter: Prisma.BookingWhereInput = {
      OR: [
        { bookingDate: { gte: todayStart, lt: tomorrowStart } },
        {
          bookingDate: { gte: thirtyDaysAgo, lt: todayStart },
          status: {
            notIn: [
              BookingStatus.CANCELLED,
              BookingStatus.NO_SHOW,
              BookingStatus.COMPLETED,
            ],
          },
        },
      ],
    };

    const searchFilter: Prisma.BookingWhereInput | undefined = search
      ? {
          OR: [
            { bookingCode: containsText(search) },
            { patientProfile: matchesSearch(search) },
          ],
        }
      : undefined;

    const where: Prisma.BookingWhereInput = {
      AND: [
        { status: { notIn: [BookingStatus.CANCELLED, BookingStatus.NO_SHOW] } },
        dateFilter,
        ...(searchFilter ? [searchFilter] : []),
      ],
    };

    return this.prisma.booking.findMany({
      where,
      include: {
        patientProfile: true,
        doctor: { select: { fullName: true } },
        medicalRecord: true,
        invoices: {
          include: { items: true },
        },
      },
      orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async findTechnicians(): Promise<
    Prisma.UserGetPayload<{
      select: { id: true };
    }>[]
  > {
    return this.prisma.user.findMany({
      where: { role: 'TECHNICIAN' },
      select: { id: true },
    });
  }

  async hasTreatmentRelationship(
    doctorId: string,
    patientProfileId: string,
  ): Promise<boolean> {
    const booking = await this.prisma.booking.findFirst({
      where: {
        doctorId,
        patientProfileId,
        status: {
          in: [
            'CONFIRMED',
            'CHECKED_IN',
            'IN_PROGRESS',
            'AWAITING_RESULTS',
            'COMPLETED',
            'PENDING',
            'CANCELLED',
          ],
        },
      },
      select: { id: true },
    });
    return !!booking;
  }

  async countActiveBookingsForPatient(
    patientProfileId: string,
  ): Promise<number> {
    return this.prisma.booking.count({
      where: {
        patientProfileId,
        status: {
          in: ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS'],
        },
      },
    });
  }

  async countActiveWalkInBookings(
    doctorId: string,
    bookingDate: Date,
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<number> {
    return client.booking.count({
      where: {
        doctorId,
        bookingDate,
        isPreBooked: false,
        status: {
          notIn: [BookingStatus.CANCELLED, BookingStatus.NO_SHOW],
        },
      },
    });
  }

  /** The service checks this too, but only the lock stops two desks at once. */
  private async requireWalkInPlace(
    tx: Prisma.TransactionClient,
    input: { doctorId: string; bookingDate: Date; maxWalkIns: number },
  ): Promise<void> {
    await lockDoctor(tx, input.doctorId);
    const count = await this.countActiveWalkInBookings(
      input.doctorId,
      input.bookingDate,
      tx,
    );
    if (count >= input.maxWalkIns) {
      throw new ApiException(
        MessageCodes.QUEUE_SLOT_FULL,
        `Walk-in queue is full for this doctor today (max ${input.maxWalkIns})`,
        409,
        'Booking creation failed',
      );
    }
  }

  async findActiveBookingForPatient(
    patientProfileId: string,
    doctorId: string,
    bookingDate: Date,
  ): Promise<Booking | null> {
    return this.prisma.booking.findFirst({
      where: {
        patientProfileId,
        doctorId,
        bookingDate,
        status: {
          notIn: [
            BookingStatus.CANCELLED,
            BookingStatus.NO_SHOW,
            BookingStatus.COMPLETED,
          ],
        },
      },
    });
  }

  async findOverduePreBookings(
    bookingDate: Date,
    cutoffTimeStr: string,
  ): Promise<
    Prisma.BookingGetPayload<{
      select: {
        id: true;
        bookingCode: true;
        doctorId: true;
        bookingDate: true;
      };
    }>[]
  > {
    return this.prisma.booking.findMany({
      where: {
        isPreBooked: true,
        status: {
          in: [BookingStatus.PENDING, BookingStatus.CONFIRMED],
        },
        bookingDate,
        startTime: {
          lte: cutoffTimeStr,
        },
        checkedInAt: null,
      },
      select: {
        id: true,
        bookingCode: true,
        doctorId: true,
        bookingDate: true,
      },
    });
  }

  async findBookingForPostVisitEmail(
    bookingId: string,
  ): Promise<Prisma.BookingGetPayload<{
    include: {
      patientProfile: { include: { user: { select: { email: true } } } };
      doctor: true;
      service: true;
    };
  }> | null> {
    return this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        patientProfile: { include: { user: { select: { email: true } } } },
        doctor: true,
        service: true,
      },
    });
  }

  async findPatientLastAndNextBookings(
    patientProfileIds: string[],
    today: Date,
  ): Promise<
    [
      Prisma.BookingGetPayload<{
        select: {
          patientProfileId: true;
          bookingDate: true;
          doctor: { select: { fullName: true } };
        };
      }>[],
      Prisma.BookingGetPayload<{
        select: {
          patientProfileId: true;
          bookingDate: true;
          doctor: { select: { fullName: true } };
        };
      }>[],
    ]
  > {
    if (patientProfileIds.length === 0) {
      return [[], []];
    }

    const [lastVisitRecords, nextApptRecords] = await Promise.all([
      this.prisma.booking.findMany({
        where: {
          patientProfileId: { in: patientProfileIds },
          status: BookingStatus.COMPLETED,
        },
        orderBy: { bookingDate: 'desc' },
        distinct: ['patientProfileId'],
        select: {
          patientProfileId: true,
          bookingDate: true,
          doctor: { select: { fullName: true } },
        },
      }),
      this.prisma.booking.findMany({
        where: {
          patientProfileId: { in: patientProfileIds },
          status: {
            in: [
              BookingStatus.PENDING,
              BookingStatus.CONFIRMED,
              BookingStatus.CHECKED_IN,
            ],
          },
          bookingDate: { gte: today },
        },
        orderBy: { bookingDate: 'asc' },
        distinct: ['patientProfileId'],
        select: {
          patientProfileId: true,
          bookingDate: true,
          doctor: { select: { fullName: true } },
        },
      }),
    ]);

    return [lastVisitRecords, nextApptRecords];
  }

  async findTodayBookingsForDoctor(userId: string): Promise<
    Prisma.BookingGetPayload<{
      select: {
        id: true;
        startTime: true;
        endTime: true;
        status: true;
        source: true;
        patientProfile: { select: { fullName: true } };
        service: { select: { name: true } };
      };
    }>[]
  > {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today.getTime() + 86400000);

    return this.prisma.booking.findMany({
      where: {
        doctorId: userId,
        bookingDate: { gte: today, lt: tomorrow },
      },
      select: {
        id: true,
        startTime: true,
        endTime: true,
        status: true,
        source: true,
        patientProfile: { select: { fullName: true } },
        service: { select: { name: true } },
      },
      orderBy: { startTime: { sort: 'asc', nulls: 'first' } },
    });
  }

  async countActiveBookingsForService(serviceId: string): Promise<number> {
    return this.prisma.booking.count({
      where: {
        serviceId,
        status: {
          in: [
            BookingStatus.PENDING,
            BookingStatus.CONFIRMED,
            BookingStatus.CHECKED_IN,
            BookingStatus.IN_PROGRESS,
          ],
        },
      },
    });
  }
}
