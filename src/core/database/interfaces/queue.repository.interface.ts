import { BookingQueue } from '@prisma/client';
import {
  ActiveWalkInQueueForRecalculation,
  BookingForQueue,
  BookingWithRelations,
  QueueRecordWithRelations,
} from '../types/prisma-payload.types';

export const I_QUEUE_REPOSITORY = 'IQueueRepository';

export interface IQueueRepository {
  checkIn(
    bookingId: string,
    userId: string,
  ): Promise<{ booking: BookingWithRelations; queue: BookingQueue }>;

  findBookingForQueue(bookingId: string): Promise<BookingForQueue | null>;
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
  removeFromQueueAndShiftTransaction(bookingId: string): Promise<void>;
}
