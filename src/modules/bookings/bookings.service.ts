import { Inject, Injectable, Logger } from '@nestjs/common';
import { AccountType, BookingStatus } from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import { QueueGateway } from 'src/modules/queue/queue.gateway';
import { QueueService } from 'src/modules/queue/queue.service';
import { BookingNotificationService } from './services/booking-notification.service';
import { BookingValidatorService } from './services/booking-validator.service';

import { buildPagination } from 'src/common/utils/pagination.util';
import {
  AppointmentStatus,
  I_BOOKING_REPOSITORY,
  IBookingRepository,
} from 'src/core/database/interfaces/booking.repository.interface';
import {
  I_VISIT_SERVICE_ORDER_REPOSITORY,
  IVisitServiceOrderRepository,
} from 'src/core/database/interfaces/visit-service-order.repository.interface';
import { BookingDetail } from 'src/core/database/types/prisma-payload.types';
import { RedisService } from 'src/core/redis/redis.service';
import { hasPermission } from 'src/common/permissions/permissions';
import type { AuthUser } from 'src/common/types/express';
import { FamilyService } from 'src/modules/access/family.service';
import { PatientAccessService } from 'src/modules/access/patient-access.service';
import { invalidateDoctorSlotsCache } from 'src/modules/schedules/utils/slots-cache.util';
import {
  I_VISIT_ANALYTICS_REPOSITORY,
  IVisitAnalyticsRepository,
} from 'src/core/database/interfaces/visit-analytics.repository.interface';

/** Changes the front desk wants to hear about. */
const REPORTED_STATUSES = new Set<BookingStatus>([
  BookingStatus.CONFIRMED,
  BookingStatus.CANCELLED,
]);

@Injectable()
export class BookingsService {
  private readonly logger = new Logger(BookingsService.name);

  constructor(
    @Inject(I_BOOKING_REPOSITORY)
    private readonly bookingRepository: IBookingRepository,
    @Inject(I_VISIT_ANALYTICS_REPOSITORY)
    private readonly visitAnalyticsRepository: IVisitAnalyticsRepository,
    private readonly validator: BookingValidatorService,
    private readonly bookingNotification: BookingNotificationService,
    private readonly queueGateway: QueueGateway,
    private readonly queueService: QueueService,
    @Inject(I_VISIT_SERVICE_ORDER_REPOSITORY)
    private readonly visitServiceOrderRepository: IVisitServiceOrderRepository,
    private readonly redisService: RedisService,
    private readonly patientAccess: PatientAccessService,
    private readonly family: FamilyService,
  ) {}

  private async getBooking(id: string) {
    const booking = await this.bookingRepository.findBookingById(id);
    if (!booking) {
      throw new ApiException('BOOKING.NOT_FOUND');
    }
    return booking;
  }

  /**
   * The front desk may change any booking and patients their own. A doctor may
   * change only visits they hold, or where they perform an ordered service.
   */
  private async assertMayChange(
    booking: BookingDetail,
    user: AuthUser,
  ): Promise<void> {
    const allowed =
      user.accountType === AccountType.PATIENT
        ? await this.family.mayBookFor(user.id, booking.patientProfileId)
        : hasPermission(user, 'appointment.manage') ||
          booking.doctorId === user.id ||
          (await this.visitServiceOrderRepository.hasAccessToVisitServiceOrder(
            booking.id,
            user.id,
          ));
    if (!allowed) {
      await this.patientAccess.refuse(user, booking.patientProfileId, {
        action: 'RECORD_EDIT',
        entityType: 'Booking',
        entityId: booking.id,
      });
    }
  }

  /**
   * Confirm or cancel an appointment, or note that nobody came. What happens
   * after the patient arrives belongs to the visit.
   */
  async updateStatus(
    id: string,
    { status, reason }: { status: AppointmentStatus; reason?: string },
    changedById?: string | null,
    currentUser?: Express.User,
  ) {
    const booking = await this.getBooking(id);
    if (currentUser) {
      await this.assertMayChange(booking, currentUser);
    }

    this.validator.validateStatusTransition(booking.status, status);

    const updatedBooking = await this.bookingRepository.updateBookingStatus(
      id,
      status,
      changedById ?? null,
      reason ?? 'Status changed',
    );

    if (
      status === BookingStatus.CANCELLED ||
      status === BookingStatus.NO_SHOW
    ) {
      await this.handleBookingCompletion({
        id: booking.id,
        doctorId: booking.doctor.id,
        bookingDate: booking.bookingDate,
        startTime: booking.startTime ?? '',
      });
    }

    if (status === BookingStatus.CANCELLED) {
      this.bookingNotification
        .sendCancellationNotification(updatedBooking)
        .catch((error) => {
          this.logger.error(
            'Failed to send cancellation notification',
            error instanceof Error ? error.stack : String(error),
          );
        });
    }

    if (status === BookingStatus.CONFIRMED) {
      this.bookingNotification
        .sendStatusSpecificNotification(updatedBooking)
        .catch((error) => {
          this.logger.error(
            'Failed to send confirmation notification',
            error instanceof Error ? error.stack : String(error),
          );
        });
    }

    // Tell the front desk about the change
    if (REPORTED_STATUSES.has(status)) {
      await this.bookingNotification.notifyFrontDeskOfBooking(
        updatedBooking,
        'UPDATED',
      );
    }

    // Invalidate slot cache for this doctor and date
    await invalidateDoctorSlotsCache(
      this.redisService,
      updatedBooking.doctorId,
      updatedBooking.bookingDate,
    );

    return updatedBooking;
  }

  /**
   * Cancel booking
   */
  async cancelBooking(
    id: string,
    userId: string,
    reason?: string,
    currentUser?: Express.User,
  ) {
    const booking = await this.updateStatus(
      id,
      {
        status: BookingStatus.CANCELLED,
        reason: reason || 'Cancelled by user',
      },
      userId,
      currentUser,
    );

    if (!booking) return null;

    await this.bookingNotification.notifyFrontDeskOfBooking(
      booking,
      'CANCELLED',
      reason,
    );

    return booking;
  }

  /**
   * Mark as no-show (Move from CHECKED_IN to NO_SHOW)
   */
  async markNoShow(
    id: string,
    userId: string | null,
    currentUser?: Express.User,
  ) {
    return this.updateStatus(
      id,
      {
        status: BookingStatus.NO_SHOW,
        reason: 'Patient did not arrive within 30 minutes of check-in',
      },
      userId,
      currentUser,
    );
  }

  /**
   * Everybody this doctor has seen, also as an invited doctor.
   * Supports pagination and search by name / patient code / phone.
   */
  async findMyPatients(
    doctorId: string,
    options: {
      search?: string;
      page?: number;
      limit?: number;
    },
  ) {
    const { search, page = 1, limit = 10 } = options;

    const { patients, total } =
      await this.visitAnalyticsRepository.findDoctorPatients(
        doctorId,
        search,
        page,
        limit,
      );

    return {
      patients,
      pagination: buildPagination(total, page, limit),
    };
  }

  async checkIn(bookingId: string, userId: string) {
    const result = await this.queueService.addToQueue(bookingId, userId);
    return result;
  }

  // ============================================
  // PRIVATE HELPER METHODS
  // ============================================

  /**
   * Handle booking completion logic
   */
  private async handleBookingCompletion(booking: {
    id: string;
    doctorId: string;
    bookingDate: Date;
    startTime: string;
  }): Promise<void> {
    await this.queueService.removeFromQueue(booking.id);

    this.queueGateway.broadcastQueueUpdate(booking.doctorId, 'UPDATE', {
      bookingId: booking.id,
      status: 'REMOVED',
    });
  }
}
