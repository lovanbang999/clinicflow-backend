import { BookingQueue } from '@prisma/client';
import {
  ActiveWalkInQueueForRecalculation,
  BookingForQueue,
  BookingWithRelations,
  QueueRecordDetail,
  QueueRecordWithRelations,
} from '../types/prisma-payload.types';

export const I_QUEUE_REPOSITORY = 'IQueueRepository';

export interface IQueueRepository {
  checkIn(
    bookingId: string,
    userId: string,
  ): Promise<{ booking: BookingWithRelations; queue: BookingQueue }>;

  findBookingForQueue(bookingId: string): Promise<BookingForQueue | null>;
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

  markUrgent(
    bookingId: string,
    actorId: string,
    reason?: string,
  ): Promise<BookingWithRelations>;
  removeFromQueueAndShiftTransaction(bookingId: string): Promise<void>;
}
