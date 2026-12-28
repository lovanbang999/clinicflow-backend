import { Inject, Injectable, Logger } from '@nestjs/common';
import { AccountType, BookingStatus, NotificationType } from '@prisma/client';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import { QueueGateway } from 'src/modules/queue/queue.gateway';
import { QueueService } from 'src/modules/queue/queue.service';
import { FilterBookingDto } from './dto/filter-booking.dto';
import { UpdateBookingStatusDto } from './dto/update-booking-status.dto';
import { BookingNotificationService } from './services/booking-notification.service';
import { BookingValidatorService } from './services/booking-validator.service';

import { buildPagination } from 'src/common/utils/pagination.util';
import {
  I_BOOKING_ANALYTICS_REPOSITORY,
  IBookingAnalyticsRepository,
} from 'src/core/database/interfaces/booking-analytics.repository.interface';
import {
  I_BOOKING_REPOSITORY,
  IBookingRepository,
} from 'src/core/database/interfaces/booking.repository.interface';
import {
  I_CATALOG_REPOSITORY,
  ICatalogRepository,
} from 'src/core/database/interfaces/catalog.repository.interface';
import {
  I_PROFILE_REPOSITORY,
  IProfileRepository,
} from 'src/core/database/interfaces/profile.repository.interface';
import {
  I_VISIT_SERVICE_ORDER_REPOSITORY,
  IVisitServiceOrderRepository,
} from 'src/core/database/interfaces/visit-service-order.repository.interface';
import { BookingDetail } from 'src/core/database/types/prisma-payload.types';
import { redact } from 'src/common/permissions/data-classes';
import { RedisService } from 'src/core/redis/redis.service';
import { BillingService } from 'src/modules/billing/billing.service';
import {
  hasPermission,
  permissionsBesidesDoctor,
} from 'src/common/permissions/permissions';
import type { AuthUser } from 'src/common/types/express';
import { PatientAccessService } from 'src/modules/access/patient-access.service';
import { AuditService } from 'src/modules/access/audit.service';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { invalidateDoctorSlotsCache } from 'src/modules/schedules/utils/slots-cache.util';
import { startOfClinicDay } from 'src/common/utils/date.util';

const EXAMINATION_STATUSES: BookingStatus[] = [
  BookingStatus.IN_PROGRESS,
  BookingStatus.AWAITING_RESULTS,
  BookingStatus.COMPLETED,
];

@Injectable()
export class BookingsService {
  private readonly logger = new Logger(BookingsService.name);

  constructor(
    @Inject(I_BOOKING_REPOSITORY)
    private readonly bookingRepository: IBookingRepository,
    @Inject(I_BOOKING_ANALYTICS_REPOSITORY)
    private readonly bookingAnalyticsRepository: IBookingAnalyticsRepository,
    @Inject(I_CATALOG_REPOSITORY)
    private readonly catalogRepository: ICatalogRepository,
    @Inject(I_PROFILE_REPOSITORY)
    private readonly profileRepository: IProfileRepository,
    private readonly validator: BookingValidatorService,
    private readonly bookingNotification: BookingNotificationService,
    private readonly queueGateway: QueueGateway,
    private readonly queueService: QueueService,
    private readonly billingService: BillingService,
    @Inject(I_VISIT_SERVICE_ORDER_REPOSITORY)
    private readonly visitServiceOrderRepository: IVisitServiceOrderRepository,
    private readonly notificationsService: NotificationsService,
    private readonly redisService: RedisService,
    private readonly patientAccess: PatientAccessService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * B2 — Mô hình A: BS tư vấn xác định dịch vụ chuyên khoa sau khi hỏi thăm bệnh nhân.
   * Triggers auto-create of CONSULTATION invoice.
   */
  async assignSpecialistService(
    bookingId: string,
    serviceId: string,
    doctorId: string,
    newDoctorId?: string,
  ) {
    const booking =
      await this.bookingRepository.findBookingWithRelations(bookingId);
    if (!booking) {
      throw new ApiException(
        MessageCodes.BOOKING_NOT_FOUND,
        'Booking not found',
        404,
        'Update service failed',
      );
    }

    // Only the assigned doctor or admin can set the service
    if (booking.doctorId !== doctorId) {
      throw new ApiException(
        MessageCodes.BOOKING_ACCESS_FORBIDDEN,
        'Only the assigned doctor can update the service',
        403,
        'Update service failed',
      );
    }

    if (booking.serviceId) {
      throw new ApiException(
        'BOOKING.SERVICE_ALREADY_SET',
        'Service has already been set for this booking',
        409,
        'Update service failed',
      );
    }

    const service = await this.catalogRepository.findServiceById(serviceId);
    if (!service || !service.isActive) {
      throw new ApiException(
        MessageCodes.SERVICE_NOT_FOUND,
        'Service not found or inactive',
        404,
        'Update service failed',
      );
    }

    // 1. Remove from current consultation queue (since consultation is over)
    await this.queueService.removeFromQueue(bookingId);

    // 2. Update booking: assign service, maybe new doctor, and move back to CONFIRMED
    const updated =
      await this.bookingRepository.assignServiceAndMoveToConfirmedTransaction({
        bookingId,
        serviceId,
        doctorId: newDoctorId ?? booking.doctorId,
        oldStatus: booking.status,
        changedById: doctorId,
      });

    // 4. Auto-create specialization invoice
    try {
      await this.billingService.createInvoice({
        bookingId,
        notes: `Specialized service: ${service.name} — assigned by doctor`,
      });
    } catch (e) {
      this.logger.error(
        'Failed to auto-create specialized invoice',
        e instanceof Error ? e.stack : String(e),
      );
    }

    // 5. Notify the cashiers
    await this.bookingNotification.notifyCashiersOfPayment(
      booking,
      service.name,
    );

    return updated;
  }

  async findAll(filterDto: FilterBookingDto, user: AuthUser) {
    // A doctor without another role that handles appointments sees only their own
    const filter = permissionsBesidesDoctor(user).includes('appointment.read')
      ? filterDto
      : { ...filterDto, doctorId: user.id };
    const { page = 1, limit = 10 } = filter;
    const [bookings, total] =
      await this.bookingRepository.findBookingsPaginated(filter);

    return {
      bookings: this.patientAccess.redactOthers(user, bookings),
      pagination: buildPagination(total, page, limit),
    };
  }

  /** One booking, with what this person may see of the visit. */
  async findOne(id: string, user: AuthUser) {
    const booking = await this.getBooking(id);
    const entry = {
      action: 'RECORD_VIEW',
      entityType: 'Booking',
      entityId: id,
    } as const;
    const permissions = await this.patientAccess.check(
      user,
      booking.patientProfileId,
      ['appointment.read', 'care.self'],
      entry,
    );
    if (
      booking.medicalRecord &&
      hasPermission({ permissions }, 'emr.read', 'vitals.read', 'care.self')
    ) {
      await this.auditService.record(user, {
        ...entry,
        patientProfileId: booking.patientProfileId,
      });
    }
    return redact(booking, permissions);
  }

  private async getBooking(id: string) {
    const booking = await this.bookingRepository.findBookingById(id);
    if (!booking) {
      throw new ApiException(
        MessageCodes.BOOKING_NOT_FOUND,
        'Booking not found',
        404,
      );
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
        ? booking.patientProfile.userId === user.id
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

  /** Examining a patient, and writing about it, is not for the front desk. */
  private assertMaySetStatus(
    { status, doctorNotes }: UpdateBookingStatusDto,
    user: AuthUser,
  ): void {
    if (
      (doctorNotes && !hasPermission(user, 'emr.write')) ||
      (EXAMINATION_STATUSES.includes(status) &&
        !hasPermission(user, 'visit.examine'))
    ) {
      throw new ApiException(
        MessageCodes.PERMISSION_DENIED,
        'Only the doctor of the visit can do this',
        403,
      );
    }
  }

  /**
   * Update booking status
   */
  async updateStatus(
    id: string,
    updateStatusDto: UpdateBookingStatusDto,
    changedById?: string | null,
    currentUser?: Express.User,
  ) {
    const { status, reason, doctorNotes } = updateStatusDto;

    const booking = await this.getBooking(id);
    if (currentUser) {
      await this.assertMayChange(booking, currentUser);
      this.assertMaySetStatus(updateStatusDto, currentUser);
      if (doctorNotes) {
        await this.auditService.record(currentUser, {
          action: 'RECORD_EDIT',
          entityType: 'Booking',
          entityId: id,
          patientProfileId: booking.patientProfileId,
        });
      }
    }

    this.validator.validateStatusTransition(booking.status, status);

    const updatedBooking =
      await this.bookingRepository.updateBookingStatusTransaction(
        id,
        status,
        changedById!,
        reason!,
        doctorNotes,
      );

    if (
      status === BookingStatus.CANCELLED ||
      status === BookingStatus.COMPLETED ||
      status === BookingStatus.NO_SHOW
    ) {
      await this.handleBookingCompletion({
        id: booking.id,
        doctorId: booking.doctor.id,
        bookingDate: booking.bookingDate,
        startTime: booking.startTime ?? '',
      });
    }

    if (
      status === BookingStatus.IN_PROGRESS ||
      status === BookingStatus.AWAITING_RESULTS
    ) {
      this.queueGateway.broadcastQueueUpdate(
        updatedBooking.doctorId,
        'UPDATE',
        {
          booking: updatedBooking,
        },
      );
    }

    if (status === BookingStatus.IN_PROGRESS) {
      const patientUserId = updatedBooking.patientProfile?.userId;
      if (patientUserId) {
        this.notificationsService
          .createInAppNotification({
            userId: patientUserId,
            title: 'Đã đến lượt khám của bạn',
            content: `Bác sĩ ${updatedBooking.doctor?.fullName ?? ''} đang chờ bạn. Vui lòng di chuyển vào phòng ${updatedBooking.roomId || 'khám'}.`,
            type: NotificationType.SYSTEM,
            metadata: {
              bookingId: updatedBooking.id,
              roomId: updatedBooking.roomId,
            },
          })
          .catch((err) =>
            this.logger.error('Failed to notify patient of IN_PROGRESS', err),
          );
      }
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
    const statusLabels: Record<string, string> = {
      CONFIRMED: 'đã xác nhận',
      CHECKED_IN: 'đã check-in',
      COMPLETED: 'đã hoàn thành',
      CANCELLED: 'đã hủy',
    };
    if (statusLabels[status]) {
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
      reason ? `Lý do: ${reason}` : undefined,
    );

    return booking;
  }

  /**
   * Delete booking (soft delete — effectively cancel)
   */
  async remove(id: string, userId: string, currentUser?: Express.User) {
    const booking = await this.cancelBooking(
      id,
      userId,
      'Booking deleted',
      currentUser,
    );

    return booking;
  }

  /**
   * Start examination (Move from CHECKED_IN to IN_PROGRESS)
   */
  async startExamination(
    id: string,
    userId: string,
    currentUser?: Express.User,
  ) {
    const booking = await this.getBooking(id);
    if (currentUser) await this.assertMayChange(booking, currentUser);

    // Single Active Patient Rule: Check if doctor already has an active examination
    const activeExam = await this.bookingRepository.findActiveExamination(
      booking.doctorId,
    );

    if (activeExam) {
      throw new ApiException(
        MessageCodes.BOOKING_DOCTOR_BUSY,
        'Bác sĩ đang khám cho một bệnh nhân khác. Vui lòng lưu nháp hoặc hoàn tất phiên khám hiện tại trước khi gọi bệnh nhân tiếp theo.',
        400,
        'Start examination failed',
      );
    }

    return this.updateStatus(
      id,
      {
        status: BookingStatus.IN_PROGRESS,
        reason: 'Examination started by doctor',
      },
      userId, // This is the currentUser.id passed from controller
      currentUser,
    );
  }

  /**
   * Complete visit (Move from IN_PROGRESS to COMPLETED)
   */
  async completeVisit(
    id: string,
    userId: string,
    doctorNotes: string,
    currentUser?: Express.User,
  ) {
    return this.updateStatus(
      id,
      {
        status: BookingStatus.COMPLETED,
        reason: 'Consultation finished',
        doctorNotes,
      },
      userId,
      currentUser,
    );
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
   * Get my bookings (for current patient — filter by patientProfile.userId)
   */
  async findMyBookings(
    userId: string,
    options: {
      status?: string;
      page?: number;
      limit?: number;
    },
  ) {
    const { status, page = 1, limit = 10 } = options;

    // Find the PatientProfile belonging to this user
    const profile =
      await this.profileRepository.findPatientProfileByUserId(userId);

    if (!profile) {
      return {
        bookings: [],
        pagination: { total: 0, page, limit, totalPages: 0 },
      };
    }

    const [bookings, total] =
      await this.bookingRepository.findPatientBookingsPaginated(
        profile.id,
        status,
        page,
        limit,
      );

    return {
      bookings,
      pagination: buildPagination(total, page, limit),
    };
  }

  /**
   * Get patient dashboard statistics
   */
  async getPatientDashboardStats(userId: string) {
    // Find the PatientProfile belonging to this user
    const profile =
      await this.profileRepository.findPatientProfileByUserId(userId);

    if (!profile) {
      return {
        stats: {
          upcomingBookings: 0,
          completedBookings: 0,
          waitingBookings: 0,
          totalBookings: 0,
        },
        nextBooking: null,
      };
    }

    return this.bookingAnalyticsRepository.getPatientStatsAndNextBooking(
      profile.id,
      startOfClinicDay(),
    );
  }

  /**
   * Get unique patients who have had completed visits with this doctor.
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
      await this.bookingRepository.findDoctorPatientsPaginated(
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

  async getReceptionistDashboardStats() {
    const result = await this.bookingAnalyticsRepository.getReceptionistStats(
      startOfClinicDay(),
      startOfClinicDay(new Date(), 1),
    );

    return {
      total: { value: result.total, trend: 0, trendDir: 'neutral' },
      pending: { value: result.pending, trend: 0, trendDir: 'neutral' },
      confirmed: { value: result.confirmed, trend: 0, trendDir: 'neutral' },
      completed: { value: result.completed, trend: 0, trendDir: 'neutral' },
      cancelled: { value: result.cancelled, trend: 0, trendDir: 'neutral' },
    };
  }
}
