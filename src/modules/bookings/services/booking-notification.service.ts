import { Injectable, Logger } from '@nestjs/common';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { BookingWithRelations } from 'src/core/database/types/prisma-payload.types';
import { BookingStatus, NotificationType, StaffRole } from '@prisma/client';
import { buildBookingEmailData } from 'src/modules/notifications/utils/booking-email.util';

@Injectable()
export class BookingNotificationService {
  private readonly logger = new Logger(BookingNotificationService.name);

  constructor(private readonly notificationsService: NotificationsService) {}

  /**
   * Send booking creation notification
   */
  async sendBookingNotification(booking: BookingWithRelations): Promise<void> {
    const email = booking.patientProfile.email;
    if (!email) return;

    try {
      await this.notificationsService.sendBookingConfirmation(
        buildBookingEmailData(booking, email),
      );
    } catch (error) {
      this.logger.error(
        'Failed to send booking notification',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  /**
   * Send cancellation notification
   */
  async sendCancellationNotification(
    booking: BookingWithRelations,
  ): Promise<void> {
    const email = booking.patientProfile.email;
    if (!email) return;

    try {
      await this.notificationsService.sendBookingCancellation(
        buildBookingEmailData(booking, email),
      );
    } catch (error) {
      this.logger.error(
        'Failed to send cancellation notification',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  /**
   * Tell the front desk about booking events
   */
  async notifyFrontDeskOfBooking(
    booking: BookingWithRelations,
    action: 'CREATED' | 'UPDATED' | 'CANCELLED',
    extraInfo?: string,
  ) {
    const CODES = {
      CREATED: 'BOOKING_CREATED_DESK',
      UPDATED: 'BOOKING_STATUS_DESK',
      CANCELLED: 'BOOKING_CANCELLED_DESK',
    } as const;

    return this.notificationsService.notifyRole({
      role: StaffRole.RECEPTIONIST,
      type: NotificationType.SYSTEM,
      code: CODES[action],
      params: {
        patientName: booking.patientProfile.fullName,
        serviceId: booking.serviceId,
        serviceName: booking.service?.name,
        status: booking.status,
        reason: extraInfo,
      },
      metadata: { bookingId: booking.id, status: booking.status },
    });
  }

  /**
   * Tell the cashiers that a payment is due after the consultation
   */
  async notifyCashiersOfPayment(
    booking: BookingWithRelations,
    serviceName: string,
  ) {
    return this.notificationsService.notifyRole({
      role: StaffRole.CASHIER,
      type: NotificationType.SYSTEM,
      code: 'PAYMENT_DUE',
      params: {
        patientName: booking.patientProfile.fullName,
        serviceId: booking.serviceId,
        serviceName,
      },
      metadata: {
        bookingId: booking.id,
        serviceId: booking.serviceId,
        type: 'PAYMENT_REQUIRED',
      },
    });
  }

  /**
   * Send status-specific confirmation (Legacy logic from status update)
   */
  async sendStatusSpecificNotification(booking: BookingWithRelations) {
    const email = booking.patientProfile?.email;
    if (!email || booking.status !== BookingStatus.CONFIRMED) return;

    try {
      await this.notificationsService.sendBookingConfirmation({
        ...buildBookingEmailData(booking, email),
        bookingId: booking.bookingCode ?? booking.id,
      });
    } catch (error) {
      this.logger.error(
        'Failed to send confirmation notification',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
