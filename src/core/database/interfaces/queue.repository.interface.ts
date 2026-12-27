import { BookingQueue, Prisma } from '@prisma/client';
import {
  ActiveWalkInQueueForRecalculation,
  BookingForQueue,
  BookingWithRelations,
  FirstInQueueDetail,
  QueueRecordDetail,
  QueueRecordWithRelations,
} from '../types/prisma-payload.types';

export const I_QUEUE_REPOSITORY = 'IQueueRepository';

export interface IQueueRepository {
  checkInTransaction(
    bookingId: string,
    doctorId: string,
    bookingDate: Date,
    isPreBooked: boolean,
    startTime: string | null,
    userId: string,
    estWaitMinutes: number,
  ): Promise<{ booking: BookingWithRelations; queue: BookingQueue }>;

  findBookingForQueue(bookingId: string): Promise<BookingForQueue | null>;
  findLatestQueuePosition(doctorId: string, queueDate: Date): Promise<number>;
  countCheckedInQueue(doctorId: string, queueDate: Date): Promise<number>;
  findQueueRecordsPaginated(
    doctorId?: string,
    date?: string,
    timeSlot?: string,
    page?: number,
    limit?: number,
  ): Promise<[QueueRecordDetail[], number]>;
  findActivePreBookingsForRecalculation(
    doctorId: string,
    bookingDate: Date,
  ): Promise<{ startTime: string | null; endTime: string | null }[]>;
  findActiveWalkInQueueForRecalculation(
    doctorId: string,
    bookingDate: Date,
  ): Promise<ActiveWalkInQueueForRecalculation[]>;

  // === Queues ===
  findQueueByBookingId(
    bookingId: string,
  ): Promise<QueueRecordWithRelations | null>;
  getQueueStatistics(
    doctorId?: string,
    date?: Date,
  ): Promise<{
    totalQueued: number;
    avgWaitTime: number | null;
    longestQueue: number | null;
  }>;

  promoteQueueTransaction(
    bookingId: string,
    promotedBy: string,
    reason: string,
  ): Promise<Prisma.BookingQueueGetPayload<Prisma.BookingQueueFindUniqueArgs>>;
  findFirstInQueue(
    doctorId: string,
    bookingDate: Date,
    timeSlot: string,
  ): Promise<FirstInQueueDetail | null>;
  removeFromQueueAndShiftTransaction(bookingId: string): Promise<void>;
}
