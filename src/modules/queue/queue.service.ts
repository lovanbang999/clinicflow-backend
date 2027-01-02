import { Inject, Injectable, Logger } from '@nestjs/common';
import { BookingStatus, NotificationType, StaffRole } from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import {
  I_BOOKING_REPOSITORY,
  IBookingRepository,
} from 'src/core/database/interfaces/booking.repository.interface';
import {
  I_QUEUE_REPOSITORY,
  IQueueRepository,
} from 'src/core/database/interfaces/queue.repository.interface';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { QueueGateway } from './queue.gateway';

/** Somebody who booked online may arrive before the clinic confirmed. */
const MAY_ARRIVE: BookingStatus[] = [
  BookingStatus.PENDING,
  BookingStatus.CONFIRMED,
];

@Injectable()
export class QueueService {
  private readonly logger = new Logger(QueueService.name);

  constructor(
    @Inject(I_BOOKING_REPOSITORY)
    private readonly bookingRepository: IBookingRepository,
    @Inject(I_QUEUE_REPOSITORY)
    private readonly queueRepository: IQueueRepository,
    private readonly notificationsService: NotificationsService,
    private readonly queueGateway: QueueGateway,
  ) {}

  /**
   * Add a booking to the queue (Check-in)
   * This logic is extracted from BookingsService to allow shared use.
   */
  async addToQueue(bookingId: string, userId: string) {
    const booking = await this.queueRepository.findBookingForQueue(bookingId);

    if (!booking) {
      throw new ApiException('BOOKING.NOT_FOUND');
    }

    if (!MAY_ARRIVE.includes(booking.status)) {
      throw new ApiException('BOOKING.UPDATE.INVALID_STATUS');
    }

    const result = await this.queueRepository.checkIn(bookingId, userId);
    const currentPosition = result.queue.queuePosition;

    this.logger.log(
      `Patient checked-in and added to queue successfully: Booking: ${bookingId}, STT: ${currentPosition}, Doctor: ${booking.doctorId}`,
    );

    // Broadcast real-time update
    try {
      this.queueGateway.broadcastQueueUpdate(
        booking.doctorId,
        'CHECK_IN',
        result,
      );
    } catch (err) {
      this.logger.warn(
        `Failed to broadcast queue update for doctor ${booking.doctorId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    // Recalculate estimated times for the doctor's queue today
    try {
      await this.recalculateEstimatedTimes(
        booking.doctorId,
        booking.bookingDate.toISOString().split('T')[0],
      );
    } catch (err) {
      this.logger.error(
        `Failed to recalculate estimated times for doctor ${booking.doctorId} on ${booking.bookingDate.toISOString()}`,
        err instanceof Error ? err.stack : String(err),
      );
    }

    // Notify staff
    try {
      await this.notificationsService.notifyRole({
        role: StaffRole.RECEPTIONIST,
        type: NotificationType.SYSTEM,
        code: 'PATIENT_IN_QUEUE_DESK',
        params: {
          patientName: booking.patientProfile?.fullName,
          position: currentPosition,
        },
        metadata: { bookingId: booking.id, status: BookingStatus.CHECKED_IN },
      });
    } catch (err) {
      this.logger.error(
        `Failed to notify the front desk of booking check-in ${booking.id}`,
        err instanceof Error ? err.stack : String(err),
      );
    }

    try {
      await this.notificationsService.createInAppNotification({
        userId: booking.doctorId,
        code: 'PATIENT_IN_QUEUE_DOCTOR',
        params: {
          patientName: booking.patientProfile?.fullName,
          position: currentPosition,
        },
        type: 'SYSTEM',
        metadata: { bookingId: booking.id, status: BookingStatus.CHECKED_IN },
      });
    } catch (err) {
      this.logger.error(
        `Failed to notify doctor for booking check-in ${booking.id}`,
        err instanceof Error ? err.stack : String(err),
      );
    }

    return result;
  }

  /**
   * Remove from queue (when booking is cancelled)
   */
  async removeFromQueue(bookingId: string) {
    const queueRecord =
      await this.queueRepository.findQueueByBookingId(bookingId);

    if (!queueRecord) {
      return; // Not in queue, nothing to do
    }

    await this.queueRepository.removeFromQueueAndShiftTransaction(bookingId);

    this.logger.log(`Successfully removed booking ${bookingId} from queue`);

    // Broadcast queue update since positions shifted (non-blocking)
    try {
      this.queueGateway.broadcastQueueUpdate(queueRecord.doctorId, 'UPDATE', {
        bookingId,
      });
    } catch (error) {
      this.logger.error(
        `Failed to broadcast queue update after removing booking ${bookingId}:`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  // ============================================
  // PRIVATE HELPER METHODS
  // ============================================

  /**
   * Recalculate estimatedTime for all walk-in patients of a doctor on a given date.
   * Called after each check-in to keep estimated times accurate.
   */
  async recalculateEstimatedTimes(
    doctorId: string,
    bookingDate: string,
  ): Promise<void> {
    const parsedDate = new Date(bookingDate);

    // Fetch all pre-bookings still active today (to find gaps)
    const preBookings =
      await this.queueRepository.findActivePreBookingsForRecalculation(
        doctorId,
        parsedDate,
      );

    // Fetch walk-in queue records for this doctor today
    const walkInQueues =
      await this.queueRepository.findActiveWalkInQueueForRecalculation(
        doctorId,
        parsedDate,
      );

    if (walkInQueues.length === 0) return;

    // Find available gaps between pre-bookings or use end-of-day
    const now = new Date();
    const nowTimeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const lastPreEnd = preBookings.at(-1)?.endTime ?? nowTimeStr;

    let cursor = new Date(bookingDate);
    const [hh, mm] = lastPreEnd.split(':').map(Number);
    cursor.setHours(hh, mm, 0, 0);

    for (const record of walkInQueues) {
      const estTime = new Date(cursor);
      const duration = record.booking.service?.durationMinutes ?? 30;

      await this.bookingRepository.updateBookingEstimatedTime(
        record.booking.id,
        estTime,
      );

      cursor = new Date(cursor.getTime() + duration * 60 * 1000);
    }
  }
}
