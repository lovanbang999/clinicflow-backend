import { Injectable } from '@nestjs/common';
import { BookingQueue, BookingStatus, Prisma } from '@prisma/client';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import { IQueueRepository } from '../interfaces/queue.repository.interface';
import { PrismaService } from '../prisma/prisma.service';
import {
  ActiveWalkInQueueForRecalculation,
  BookingForQueue,
  BookingWithRelations,
  FirstInQueueDetail,
  QueueRecordDetail,
  QueueRecordWithRelations,
  BookingInclude,
  PatientProfileSelect,
} from '../types/prisma-payload.types';
import { getSkip } from 'src/common/utils/pagination.util';
import { lockDoctor } from '../row-lock';

@Injectable()
export class PrismaQueueRepository implements IQueueRepository {
  constructor(private readonly prisma: PrismaService) {}

  async checkInTransaction(
    bookingId: string,
    doctorId: string,
    bookingDate: Date,
    isPreBooked: boolean,
    startTime: string | null,
    userId: string,
    estWaitMinutes: number,
  ): Promise<{ booking: BookingWithRelations; queue: BookingQueue }> {
    return this.prisma.$transaction(async (tx) => {
      // Serialize concurrent queue check-ins for the same doctor
      await lockDoctor(tx, doctorId);

      const existingQueue = await tx.bookingQueue.findUnique({
        where: { bookingId },
      });
      if (existingQueue) {
        throw new ApiException(
          MessageCodes.BOOKING_ALREADY_IN_QUEUE,
          'Booking is already in the queue',
          409,
          'Add to queue failed',
        );
      }

      const latest = await tx.bookingQueue.findFirst({
        where: {
          doctorId,
          queueDate: bookingDate,
        },
        orderBy: { queuePosition: 'desc' },
        select: { queuePosition: true },
      });
      const currentPosition = (latest?.queuePosition ?? 0) + 1;

      const updatedBooking = await tx.booking.update({
        where: { id: bookingId },
        data: {
          status: BookingStatus.CHECKED_IN,
          checkedInAt: new Date(),
        },
        include: BookingInclude,
      });

      await tx.bookingStatusHistory.create({
        data: {
          bookingId,
          oldStatus: BookingStatus.CONFIRMED,
          newStatus: BookingStatus.CHECKED_IN,
          changedById: userId,
          reason: 'Patient checked in at reception',
        },
      });

      const queueRecord = await tx.bookingQueue.create({
        data: {
          bookingId,
          doctorId,
          queueDate: bookingDate,
          queuePosition: currentPosition,
          estimatedWaitMinutes: estWaitMinutes,
          isPreBooked,
          scheduledTime: startTime,
        },
      });
      return { booking: updatedBooking, queue: queueRecord };
    });
  }

  async findBookingForQueue(
    bookingId: string,
  ): Promise<BookingForQueue | null> {
    return this.prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        service: true,
        patientProfile: true,
      },
    });
  }

  async findLatestQueuePosition(
    doctorId: string,
    queueDate: Date,
  ): Promise<number> {
    const latest = await this.prisma.bookingQueue.findFirst({
      where: {
        doctorId,
        queueDate,
      },
      orderBy: {
        queuePosition: 'desc',
      },
      select: {
        queuePosition: true,
      },
    });
    return latest ? latest.queuePosition : 0;
  }

  async countCheckedInQueue(
    doctorId: string,
    queueDate: Date,
  ): Promise<number> {
    return this.prisma.bookingQueue.count({
      where: {
        doctorId,
        queueDate,
        booking: { status: BookingStatus.CHECKED_IN },
      },
    });
  }

  async findQueueRecordsPaginated(
    doctorId?: string,
    date?: string,
    timeSlot?: string,
    page: number = 1,
    limit: number = 10,
  ): Promise<[QueueRecordDetail[], number]> {
    const bookingWhere: Prisma.BookingWhereInput = {
      status: {
        in: [
          BookingStatus.CHECKED_IN,
          BookingStatus.IN_PROGRESS,
          BookingStatus.COMPLETED,
        ],
      },
    };

    if (doctorId) {
      bookingWhere.doctorId = doctorId;
    }

    if (date) {
      bookingWhere.bookingDate = new Date(date);
    }

    if (timeSlot) {
      bookingWhere.startTime = timeSlot;
    }

    const where: Prisma.BookingQueueWhereInput = {
      booking: bookingWhere,
    };

    const skip = getSkip(page, limit);

    const [queueRecords, total] = await Promise.all([
      this.prisma.bookingQueue.findMany({
        where,
        include: {
          booking: {
            include: {
              ...BookingInclude,
              // What the doctor's queue card shows; roles without the
              // permission do not receive the medical part
              patientProfile: {
                select: {
                  ...PatientProfileSelect.select,
                  gender: true,
                  dateOfBirth: true,
                  allergies: true,
                  chronicConditions: true,
                },
              },
              medicalRecord: {
                select: {
                  id: true,
                  visitStep: true,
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
        orderBy: [
          { booking: { bookingDate: 'asc' } },
          { queuePosition: 'asc' },
        ],
        skip,
        take: limit,
      }),
      this.prisma.bookingQueue.count({ where }),
    ]);

    return [queueRecords, total];
  }

  async findActivePreBookingsForRecalculation(
    doctorId: string,
    bookingDate: Date,
  ): Promise<{ startTime: string | null; endTime: string | null }[]> {
    return this.prisma.booking.findMany({
      where: {
        doctorId,
        bookingDate,
        isPreBooked: true,
        startTime: { not: null },
        status: {
          notIn: [
            BookingStatus.CANCELLED,
            BookingStatus.NO_SHOW,
            BookingStatus.COMPLETED,
          ],
        },
      },
      select: { startTime: true, endTime: true },
      orderBy: { startTime: 'asc' },
    });
  }

  async findActiveWalkInQueueForRecalculation(
    doctorId: string,
    bookingDate: Date,
  ): Promise<ActiveWalkInQueueForRecalculation[]> {
    return this.prisma.bookingQueue.findMany({
      where: {
        doctorId,
        queueDate: bookingDate,
        isPreBooked: false,
        booking: {
          status: {
            notIn: [
              BookingStatus.CANCELLED,
              BookingStatus.NO_SHOW,
              BookingStatus.COMPLETED,
            ],
          },
        },
      },
      include: {
        booking: {
          select: {
            id: true,
            service: { select: { durationMinutes: true } },
          },
        },
      },
      orderBy: { queuePosition: 'asc' },
    });
  }

  // === Queues ===

  async findQueueByBookingId(
    bookingId: string,
  ): Promise<QueueRecordWithRelations | null> {
    return this.prisma.bookingQueue.findUnique({
      where: { bookingId },
      include: {
        booking: {
          include: {
            patientProfile: true,
            doctor: true,
            service: true,
            invoices: BookingInclude.invoices,
          },
        },
      } as never,
    }) as unknown as Promise<QueueRecordWithRelations | null>;
  }

  async getQueueStatistics(
    doctorId?: string,
    date?: Date,
  ): Promise<{
    totalQueued: number;
    avgWaitTime: number | null;
    longestQueue: number | null;
  }> {
    const bookingWhere: Prisma.BookingWhereInput = {
      status: { in: [BookingStatus.CHECKED_IN, BookingStatus.IN_PROGRESS] },
    };
    if (doctorId) bookingWhere.doctorId = doctorId;
    if (date) bookingWhere.bookingDate = date;

    const where: Prisma.BookingQueueWhereInput = { booking: bookingWhere };

    const [totalQueued, avgWaitTime, longestQueue] = await Promise.all([
      this.prisma.bookingQueue.count({ where }),
      this.prisma.bookingQueue.aggregate({
        where,
        _avg: { estimatedWaitMinutes: true },
      }),
      this.prisma.bookingQueue.findFirst({
        where,
        orderBy: { queuePosition: 'desc' },
        select: { queuePosition: true },
      }),
    ]);

    return {
      totalQueued,
      avgWaitTime: avgWaitTime._avg.estimatedWaitMinutes,
      longestQueue: longestQueue?.queuePosition ?? null,
    };
  }

  async promoteQueueTransaction(
    bookingId: string,
    promotedBy: string,
    reason: string,
  ): Promise<any> {
    return this.prisma.$transaction(async (tx) => {
      const queueRecord = await this.lockQueueOf(tx, bookingId);
      if (!queueRecord) return null;

      const updatedBooking = await tx.booking.update({
        where: { id: bookingId },
        data: { status: BookingStatus.CONFIRMED },
        select: {
          ...BookingInclude,
          id: true,
          bookingCode: true,
          bookingDate: true,
          startTime: true,
          endTime: true,
          isPreBooked: true,
          status: true,
          doctorId: true,
        },
      });

      await tx.bookingStatusHistory.create({
        data: {
          bookingId,
          oldStatus: BookingStatus.CHECKED_IN,
          newStatus: BookingStatus.CONFIRMED,
          changedById: promotedBy,
          reason,
        },
      });

      await tx.bookingQueue.delete({ where: { bookingId } });

      await this.closeGap(tx, queueRecord);

      return updatedBooking;
    });
  }

  async findFirstInQueue(
    doctorId: string,
    bookingDate: Date,
    timeSlot: string,
  ): Promise<FirstInQueueDetail | null> {
    return this.prisma.bookingQueue.findFirst({
      where: {
        booking: {
          doctorId,
          bookingDate,
          startTime: timeSlot,
          status: BookingStatus.CHECKED_IN,
        },
      },
      orderBy: { queuePosition: 'asc' },
      include: { booking: { include: { service: true } } },
    });
  }

  async removeFromQueueAndShiftTransaction(bookingId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const queueRecord = await this.lockQueueOf(tx, bookingId);
      if (!queueRecord) return;

      await tx.bookingQueue.delete({ where: { bookingId } });

      await this.closeGap(tx, queueRecord);
    });
  }

  /** Lock the doctor's queue, then read the record: it may have moved meanwhile. */
  private async lockQueueOf(tx: Prisma.TransactionClient, bookingId: string) {
    const found = await tx.bookingQueue.findUnique({
      where: { bookingId },
      select: { doctorId: true },
    });
    if (!found) return null;

    await lockDoctor(tx, found.doctorId);
    return tx.bookingQueue.findUnique({
      where: { bookingId },
      include: { booking: { select: { startTime: true } } },
    });
  }

  /**
   * Move everyone behind the removed record up by one. Numbers are unique per
   * doctor and day, so the whole day moves, lowest number first; only patients
   * still waiting for the same time slot get a shorter wait.
   */
  private async closeGap(
    tx: Prisma.TransactionClient,
    removed: {
      doctorId: string;
      queueDate: Date;
      queuePosition: number;
      booking: { startTime: string | null };
    },
  ): Promise<void> {
    const behind = await tx.bookingQueue.findMany({
      where: {
        doctorId: removed.doctorId,
        queueDate: removed.queueDate,
        queuePosition: { gt: removed.queuePosition },
      },
      select: {
        id: true,
        queuePosition: true,
        estimatedWaitMinutes: true,
        booking: { select: { startTime: true, status: true } },
      },
      orderBy: { queuePosition: 'asc' },
    });

    for (const queue of behind) {
      const waitsForSameSlot =
        queue.booking.status === BookingStatus.CHECKED_IN &&
        queue.booking.startTime === removed.booking.startTime;
      await tx.bookingQueue.update({
        where: { id: queue.id },
        data: {
          queuePosition: queue.queuePosition - 1,
          ...(waitsForSameSlot && {
            estimatedWaitMinutes: queue.estimatedWaitMinutes - 30,
          }),
        },
      });
    }
  }
}
