import { Injectable } from '@nestjs/common';
import { BookingQueue, BookingStatus, Prisma } from '@prisma/client';
import { VisitStore } from 'src/core/visits/visit-store';
import { IQueueRepository } from '../interfaces/queue.repository.interface';
import { PrismaService } from '../prisma/prisma.service';
import {
  ActiveWalkInQueueForRecalculation,
  BookingForQueue,
  BookingWithRelations,
  QueueRecordWithRelations,
  BookingInclude,
} from '../types/prisma-payload.types';
import { lockDoctor } from '../row-lock';

@Injectable()
export class PrismaQueueRepository implements IQueueRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly store: VisitStore,
  ) {}

  async checkIn(
    bookingId: string,
    userId: string,
  ): Promise<{ booking: BookingWithRelations; queue: BookingQueue }> {
    return this.store.transaction(async (tx) => {
      await this.store.visitOfBooking(tx, bookingId, userId);
      const [booking, queue] = await Promise.all([
        tx.booking.findUniqueOrThrow({
          where: { id: bookingId },
          include: BookingInclude,
        }),
        tx.bookingQueue.findUniqueOrThrow({ where: { bookingId } }),
      ]);
      return { booking, queue };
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
