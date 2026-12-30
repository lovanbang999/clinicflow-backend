import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { BookingsService } from './bookings.service';
import { QueueService } from 'src/modules/queue/queue.service';
import {
  I_BOOKING_REPOSITORY,
  IBookingRepository,
} from 'src/core/database/interfaces/booking.repository.interface';
import { Inject } from '@nestjs/common';
import {
  CLINIC_TIMEZONE,
  getClinicTimeString,
  getClinicTodayUtc,
} from 'src/common/utils/date.util';

@Injectable()
export class BookingsCronService {
  private readonly logger = new Logger(BookingsCronService.name);

  constructor(
    @Inject(I_BOOKING_REPOSITORY)
    private readonly bookingRepository: IBookingRepository,
    private readonly bookingsService: BookingsService,
    private readonly queueService: QueueService,
  ) {}

  /**
   * Whoever has not come when the clinic closes did not come. During the day
   * the front desk decides: a late patient is on the way more often than not.
   */
  @Cron('0 22 * * *', { timeZone: CLINIC_TIMEZONE })
  async handleAutoNoShow() {
    const today = getClinicTodayUtc();
    const cutoffTimeStr = getClinicTimeString();

    const overdueBookings = await this.bookingRepository.findOverduePreBookings(
      today,
      cutoffTimeStr,
    );

    if (overdueBookings.length === 0) {
      return;
    }

    this.logger.log(
      `Found ${overdueBookings.length} overdue pre-bookings. Marking as NO_SHOW.`,
    );

    for (const booking of overdueBookings) {
      try {
        await this.bookingsService.markNoShow(booking.id, null);
        this.logger.log(
          `Pre-booking ${booking.bookingCode} auto-marked as NO_SHOW`,
        );

        // After freeing the slot, recalculate estimated times for walk-ins
        this.queueService
          .recalculateEstimatedTimes(
            booking.doctorId,
            booking.bookingDate.toISOString().split('T')[0],
          )
          .catch((err: unknown) => {
            const msg = err instanceof Error ? err.message : String(err);
            this.logger.error(`Failed to recalculate estimated times: ${msg}`);
          });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(
          `Failed to auto-mark booking ${booking.bookingCode} as NO_SHOW: ${message}`,
        );
      }
    }
  }
}
