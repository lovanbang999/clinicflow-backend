import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  BookingStatus,
  NotificationType,
  User,
  UserRole,
} from '@prisma/client';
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
import { RedisService } from 'src/core/redis/redis.service';
import { BillingService } from 'src/modules/billing/billing.service';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { invalidateDoctorSlotsCache } from 'src/modules/schedules/utils/slots-cache.util';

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

    // 5. Notify receptionists
    await this.bookingNotification.notifyReceptionistsOfPayment(
      booking,
      service.name,
    );

    return updated;
  }

  async findAll(filterDto: FilterBookingDto) {
    const { page = 1, limit = 10 } = filterDto;
    const [bookings, total] =
      await this.bookingRepository.findBookingsPaginated(filterDto);

    return {
      bookings,
      pagination: buildPagination(total, page, limit),
    };
  }

  /**
   * Find one booking by ID with ownership validation
   */
  async findOne(id: string, currentUser?: Express.User) {
    const booking = await this.bookingRepository.findBookingById(id);

    if (!booking) {
      throw new ApiException(
        MessageCodes.BOOKING_NOT_FOUND,
        'Booking not found',
        404,
        'Booking retrieval failed',
      );
    }

    // Ownership & Permission Validation
    if (currentUser) {
      const isPatient = currentUser.role === UserRole.PATIENT;
      const isDoctor = currentUser.role === UserRole.DOCTOR;
      const isStaff =
        currentUser.role === UserRole.ADMIN ||
        currentUser.role === UserRole.RECEPTIONIST;

      if (isPatient) {
        // Patient can only see their own bookings
        if (booking.patientProfile.userId !== currentUser.id) {
          throw new ApiException(
            MessageCodes.UNAUTHORIZED,
            'You are not authorized to view this booking',
            403,
          );
        }
      } else if (isDoctor) {
        // Doctor can only see their assigned bookings
        const isAssignedDoctor = booking.doctorId === currentUser.id;

        // If not the main doctor, check if they are assigned to any PAID clinical service order for this booking
        let isSpecialistDoctor = false;
        if (!isAssignedDoctor) {
          isSpecialistDoctor =
            await this.visitServiceOrderRepository.hasAccessToVisitServiceOrder(
              booking.id,
              currentUser.id,
            );
        }

        if (!isAssignedDoctor && !isSpecialistDoctor && !isStaff) {
          throw new ApiException(
            MessageCodes.UNAUTHORIZED,
            'You are not authorized to view this booking',
            403,
          );
        }
      }
      // Staff (Admin/Receptionist) always allowed
    }

    return booking;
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

    const booking = await this.findOne(id, currentUser);

    if (!booking) {
      throw new ApiException(
        MessageCodes.BOOKING_NOT_FOUND,
        'Booking not found',
        404,
        'Status update failed',
      );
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

    // Notify admins of status change
    const statusLabels: Record<string, string> = {
      CONFIRMED: 'đã xác nhận',
      CHECKED_IN: 'đã check-in',
      COMPLETED: 'đã hoàn thành',
      CANCELLED: 'đã hủy',
    };
    if (statusLabels[status]) {
      await this.bookingNotification.notifyAdminsOfBooking(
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
    currentUser?: User,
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

    // Notify admins of cancellation
    await this.bookingNotification.notifyAdminsOfBooking(
      booking,
      'CANCELLED',
      reason ? `Lý do: ${reason}` : undefined,
    );

    return booking;
  }

  /**
   * Delete booking (soft delete — effectively cancel)
   */
  async remove(id: string, userId: string, currentUser?: User) {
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
    const booking = await this.findOne(id, currentUser);

    if (!booking) {
      throw new ApiException(
        MessageCodes.BOOKING_NOT_FOUND,
        'Booking not found',
        404,
        'Start examination failed',
      );
    }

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
    const today = new Date();
    today.setHours(0, 0, 0, 0);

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
      today,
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
      currentUser?: User;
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
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const result = await this.bookingAnalyticsRepository.getReceptionistStats(
      today,
      tomorrow,
    );

    return {
      pending: { value: result.pending, trend: 0, trendDir: 'neutral' },
      confirmed: { value: result.confirmed, trend: 0, trendDir: 'neutral' },
      completed: { value: result.completed, trend: 0, trendDir: 'neutral' },
      cancelled: { value: result.cancelled, trend: 0, trendDir: 'neutral' },
    };
  }
}
