import { Injectable } from '@nestjs/common';
import {
  Booking,
  BookingPriority,
  BookingSource,
  BookingStatus,
  InvoiceStatus,
  Prisma,
} from '@prisma/client';
import { NOT_PRESENT } from 'src/core/visits/visit-legacy';
import { VisitStore } from 'src/core/visits/visit-store';
import { withLabOrders } from '../old-orders';

import { ApiException } from 'src/common/exceptions/api.exception';
import {
  AppointmentStatus,
  IBookingRepository,
} from '../interfaces/booking.repository.interface';
import { PrismaService } from '../prisma/prisma.service';
import {
  BookingDetail,
  BookingInclude,
  BookingWithDuration,
  BookingWithRelations,
  ConfirmedBookingReminder,
} from '../types/prisma-payload.types';
import {
  CreateOnlinePreBookingInput,
  CreateReceptionistBookingInput,
} from '../types/repository-input.types';
import { lockDoctor } from '../row-lock';
import { toDateColumn } from 'src/common/utils/date.util';

const bookingInclude = BookingInclude;

/** What can happen to an appointment while the patient is not here yet. */
@Injectable()
export class PrismaBookingRepository implements IBookingRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly store: VisitStore,
  ) {}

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
        bookingDate: {
          gte: toDateColumn(startTime),
          lte: toDateColumn(endTime),
        },
        isPreBooked: true,
        startTime: { not: null },
        status: { in: [BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN] },
        // Only people who said yes to reminders
        patientProfile: { allowsReminders: true },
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
        throw new ApiException('BOOKING.CREATE.SLOT_TAKEN');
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
          bookedBy: input.createdById,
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
          throw new ApiException('BOOKING.CREATE.SLOT_TAKEN');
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

  /** After the patient arrived, giving up the appointment ends the visit. */
  async updateBookingStatus(
    bookingId: string,
    status: AppointmentStatus,
    changedById: string | null,
    reason: string,
  ): Promise<BookingWithRelations> {
    if (await this.store.visitIdOfBooking(bookingId)) {
      await this.leaveVisit(bookingId, status, changedById, reason);
    } else {
      await this.changeAppointment(bookingId, status, changedById, reason);
    }
    return this.findWithRelations(bookingId);
  }

  private async changeAppointment(
    bookingId: string,
    status: AppointmentStatus,
    changedById: string | null,
    reason: string,
  ): Promise<void> {
    await this.store.transaction(async (tx) => {
      const booking = await this.findWithRelations(bookingId, tx);
      // The status the caller saw: a check-in at the same moment wins
      const { count } = await tx.booking.updateMany({
        where: { id: bookingId, status: booking.status, visit: null },
        data: {
          status,
          ...(status === BookingStatus.CONFIRMED && {
            confirmedAt: new Date(),
          }),
        },
      });
      if (count === 0) {
        throw new ApiException('BOOKING.UPDATE.INVALID_STATUS');
      }
      await tx.bookingStatusHistory.create({
        data: {
          bookingId,
          oldStatus: booking.status,
          newStatus: status,
          changedById,
          reason,
        },
      });
      if (status !== BookingStatus.CONFIRMED) {
        await tx.invoice.updateMany({
          where: {
            bookingId,
            status: { in: [InvoiceStatus.DRAFT, InvoiceStatus.OPEN] },
          },
          data: { status: InvoiceStatus.CANCELLED },
        });
      }
    });
  }

  private async leaveVisit(
    bookingId: string,
    status: AppointmentStatus,
    actorId: string | null,
    reason: string,
  ): Promise<void> {
    if (status === BookingStatus.CONFIRMED) {
      throw new ApiException('BOOKING.UPDATE.INVALID_TRANSITION');
    }
    await this.store.transaction(async (tx) => {
      const visitId = await this.store.visitOfBooking(tx, bookingId, actorId);
      await this.store.move(tx, visitId, { type: 'LEAVE' }, actorId, {
        endReason: status === BookingStatus.NO_SHOW ? NOT_PRESENT : reason,
      });
    });
  }

  private async findWithRelations(
    id: string,
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<BookingWithRelations> {
    const booking = await client.booking.findUnique({
      where: { id },
      include: bookingInclude,
    });
    if (!booking) {
      throw new ApiException('BOOKING.NOT_FOUND');
    }
    return booking as unknown as BookingWithRelations;
  }

  async findBookingById(id: string): Promise<BookingDetail | null> {
    const booking = await this.prisma.booking.findUnique({
      where: { id },
      include: {
        ...BookingInclude,
        queueRecord: true,
        statusHistory: {
          include: {
            changedBy: { select: { id: true, fullName: true, roles: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
        medicalRecord: {
          include: {
            prescription: { include: { items: true } },
            visitServiceOrders: { include: { service: true } },
          },
        },
      },
    });
    return (booking && {
      ...booking,
      medicalRecord: withLabOrders(booking.medicalRecord),
    }) as unknown as BookingDetail | null;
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

  async updateBookingEstimatedTime(
    id: string,
    estimatedTime: Date,
  ): Promise<void> {
    await this.prisma.booking.update({
      where: { id },
      data: { estimatedTime },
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
    input: {
      doctorId: string;
      bookingDate: Date;
      maxWalkIns: number;
      priority: BookingPriority;
    },
  ): Promise<void> {
    if (input.priority === BookingPriority.EMERGENCY) return;
    await lockDoctor(tx, input.doctorId);
    const count = await this.countActiveWalkInBookings(
      input.doctorId,
      input.bookingDate,
      tx,
    );
    if (count >= input.maxWalkIns) {
      throw new ApiException('QUEUE.FULL', { max: input.maxWalkIns });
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

  async findPatientToEmail(bookingId: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        patientProfile: {
          select: { fullName: true, user: { select: { email: true } } },
        },
      },
    });
    return booking?.patientProfile ?? null;
  }
}
