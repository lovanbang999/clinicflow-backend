import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { AppointmentTextsService } from './appointment-texts.service';
import { NotificationsService } from './notifications.service';
import { format, addDays, startOfDay, endOfDay } from 'date-fns';
import {
  IBookingRepository,
  I_BOOKING_REPOSITORY,
} from 'src/core/database/interfaces/booking.repository.interface';
import { Inject } from '@nestjs/common';
import { CLINIC_TIMEZONE } from 'src/common/utils/date.util';
import { ConfirmedBookingReminder } from 'src/core/database/types/prisma-payload.types';

@Injectable()
export class BookingReminderService {
  private readonly logger = new Logger(BookingReminderService.name);

  constructor(
    @Inject(I_BOOKING_REPOSITORY)
    private readonly bookingRepository: IBookingRepository,
    private readonly notificationsService: NotificationsService,
    private readonly texts: AppointmentTextsService,
  ) {}

  /**
   * Send 24-hour reminder emails every morning at 8:00 AM
   */
  @Cron('0 8 * * *', {
    name: 'booking-reminder-24h',
    timeZone: CLINIC_TIMEZONE,
  })
  async sendTomorrowReminders() {
    this.logger.log('Running 24h booking reminder cron job...');

    const tomorrow = addDays(new Date(), 1);
    const start = startOfDay(tomorrow);
    const end = endOfDay(tomorrow);

    try {
      const bookings =
        await this.bookingRepository.findConfirmedBookingsInTimeRange(
          start,
          end,
        );

      this.logger.log(
        `Found ${bookings.length} bookings for tomorrow (${format(tomorrow, 'dd/MM/yyyy')})`,
      );

      for (const booking of bookings) {
        const email = await this.sendReminder(booking, tomorrow);
        if (!email) continue;

        this.logger.log(
          `Reminder sent to ${email} for booking ${booking.bookingCode}`,
        );
      }
    } catch (error) {
      this.logger.error('Failed to send booking reminders:', error);
    }
  }

  /**
   * Send 1-hour-before reminder — runs every hour at :00
   */
  @Cron('0 * * * *', {
    name: 'booking-reminder-1h',
    timeZone: CLINIC_TIMEZONE,
  })
  async sendOneHourReminders() {
    const now = new Date();
    const oneHourLater = new Date(now.getTime() + 60 * 60 * 1000);
    const targetHour = oneHourLater.getHours().toString().padStart(2, '0');
    const targetDate = format(oneHourLater, 'yyyy-MM-dd');

    try {
      const bookings =
        await this.bookingRepository.findConfirmedBookingsInTimeRange(
          startOfDay(oneHourLater),
          endOfDay(oneHourLater),
        );

      // Filter to only bookings starting in ~1 hour
      const upcomingBookings = bookings.filter((b) => {
        if (!b.startTime) return false;
        const startHour = b.startTime.slice(0, 2);
        return startHour === targetHour;
      });

      this.logger.log(
        `Found ${upcomingBookings.length} bookings at ${targetHour}:xx on ${targetDate}`,
      );

      for (const booking of upcomingBookings) {
        await this.sendReminder(booking, oneHourLater);
      }
    } catch (error) {
      this.logger.error('Failed to send 1h booking reminders:', error);
    }
  }

  /**
   * A text message and an email, whichever the patient has. Returns the address
   * of the email.
   */
  private async sendReminder(
    booking: ConfirmedBookingReminder,
    date: Date,
  ): Promise<string | null> {
    await this.texts.send('REMINDER', booking.id);
    const email = booking.patientProfile?.user?.email;
    if (!email) return null;

    await this.notificationsService.sendBookingReminder({
      bookingId: booking.bookingCode ?? booking.id,
      patientId: booking.patientProfile?.userId ?? undefined,
      patientName: booking.patientProfile?.fullName ?? '',
      patientEmail: email,
      doctorName: booking.doctor?.fullName,
      serviceName: booking.service?.name,
      serviceId: booking.serviceId,
      bookingDate: date,
      startTime: booking.startTime ?? '',
      endTime: booking.endTime ?? '',
      duration: booking.service?.durationMinutes ?? 30,
      status: booking.status,
    });
    return email;
  }
}
