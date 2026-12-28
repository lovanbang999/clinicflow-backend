import { Injectable, Logger } from '@nestjs/common';
import { format } from 'date-fns';
import { vi } from 'date-fns/locale';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { BookingWithRelations } from 'src/core/database/types/prisma-payload.types';
import { BookingStatus, NotificationType, StaffRole } from '@prisma/client';
import { buildBookingEmailData } from 'src/modules/notifications/utils/booking-email.util';

/** Status names for the staff alerts, which are in Vietnamese for now */
const STATUS_LABELS: Record<BookingStatus, string> = {
  PENDING: 'chờ xác nhận',
  CONFIRMED: 'đã xác nhận',
  QUEUED: 'trong hàng đợi',
  CHECKED_IN: 'đã đến, chờ khám',
  IN_PROGRESS: 'đang khám',
  AWAITING_RESULTS: 'chờ kết quả',
  COMPLETED: 'đã khám xong',
  CANCELLED: 'đã hủy',
  NO_SHOW: 'không đến',
};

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
      await this.notificationsService.sendBookingConfirmation({
        ...buildBookingEmailData(booking, email),
        patientNotes: booking.patientNotes ?? undefined,
      });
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
    let title = 'Thông báo lịch hẹn';
    let content = '';

    switch (action) {
      case 'CREATED':
        title = 'Lịch hẹn mới';
        content = `${booking.patientProfile.fullName} vừa đặt khám ${booking.service?.name ?? 'tổng quát'}.`;
        break;
      case 'UPDATED':
        title = 'Cập nhật lịch hẹn';
        content = `Lịch hẹn của ${booking.patientProfile.fullName} đã thay đổi trạng thái sang ${STATUS_LABELS[booking.status]}.`;
        break;
      case 'CANCELLED':
        title = 'Lịch hẹn đã hủy';
        content = `Lịch hẹn của ${booking.patientProfile.fullName} đã bị hủy. ${extraInfo || ''}`;
        break;
    }

    return this.notificationsService.notifyRole({
      role: StaffRole.RECEPTIONIST,
      type: NotificationType.SYSTEM,
      title,
      content,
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
      title: 'Chờ thanh toán & Khám chuyên khoa',
      content: `Bệnh nhân ${booking.patientProfile.fullName} đã hoàn tất tư vấn. Cần thanh toán dịch vụ: ${serviceName}.`,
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
        bookingId: booking.bookingCode ?? booking.id,
        patientId: booking.patientProfile.userId ?? undefined,
        patientName: booking.patientProfile.fullName,
        patientEmail: email,
        doctorName: booking.doctor.fullName,
        serviceName: booking.service?.name ?? 'Khám tổng quát',
        bookingDate: format(new Date(booking.bookingDate), 'EEEE, dd/MM/yyyy', {
          locale: vi,
        }),
        startTime: booking.startTime ?? '',
        endTime: booking.endTime ?? '',
        duration: booking.service?.durationMinutes ?? 0,
        status: booking.status,
      });
    } catch (error) {
      this.logger.error(
        'Failed to send confirmation notification',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
