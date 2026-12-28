import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  BookingPriority,
  BookingSource,
  NotificationType,
  Prisma,
  UserRole,
} from '@prisma/client';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import { formatSequenceCode } from 'src/common/utils/code.util';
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
  I_SCHEDULE_REPOSITORY,
  IScheduleRepository,
} from 'src/core/database/interfaces/schedule.repository.interface';
import { SequenceService } from 'src/core/database/sequence.service';
import { RedisService } from 'src/core/redis/redis.service';
import { BillingService } from 'src/modules/billing/billing.service';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { invalidateDoctorSlotsCache } from 'src/modules/schedules/utils/slots-cache.util';
import { CreateBookingDto } from '../dto/create-booking.dto';
import { BookingNotificationService } from './booking-notification.service';
import { BookingValidatorService } from './booking-validator.service';

@Injectable()
export class BookingCreationService {
  private readonly logger = new Logger(BookingCreationService.name);

  constructor(
    @Inject(I_BOOKING_REPOSITORY)
    private readonly bookingRepository: IBookingRepository,
    @Inject(I_SCHEDULE_REPOSITORY)
    private readonly scheduleRepository: IScheduleRepository,
    @Inject(I_CATALOG_REPOSITORY)
    private readonly catalogRepository: ICatalogRepository,
    @Inject(I_PROFILE_REPOSITORY)
    private readonly profileRepository: IProfileRepository,
    private readonly validator: BookingValidatorService,
    private readonly bookingNotification: BookingNotificationService,
    private readonly billingService: BillingService,
    private readonly notificationsService: NotificationsService,
    private readonly sequenceService: SequenceService,
    private readonly redisService: RedisService,
  ) {}

  /**
   * Create a new pre-booking (by patient online)
   * startTime is REQUIRED for pre-bookings.
   */
  async create(createBookingDto: CreateBookingDto, createdById: string) {
    const {
      patientProfileId,
      doctorId,
      serviceId,
      bookingDate,
      startTime,
      patientNotes,
      source = BookingSource.ONLINE,
      priority = BookingPriority.NORMAL,
    } = createBookingDto;

    if (!startTime) {
      throw new ApiException(
        MessageCodes.BOOKING_INVALID_TIME,
        'startTime is required for pre-bookings',
        400,
        'Booking creation failed',
      );
    }

    // Ownership check: prevent IDOR where a patient books under another patient's profile
    const patientProfile =
      await this.profileRepository.findPatientProfileById(patientProfileId);
    if (patientProfile && patientProfile.userId !== createdById) {
      throw new ApiException(
        MessageCodes.BOOKING_ACCESS_FORBIDDEN,
        'You can only create bookings for your own patient profile',
        403,
        'Booking creation failed',
      );
    }

    // Online booking validation
    if (source === BookingSource.ONLINE) {
      // serviceId is now optional for online bookings (Consultation path)
    }

    await this.validator.validateBooking({
      ...createBookingDto,
      isPreBooked: true,
    });

    let durationMinutes = 30; // Default: 30 minutes
    let maxSlotsPerHour = 1; // Default

    if (serviceId) {
      const service = await this.catalogRepository.findServiceById(serviceId);
      if (!service) {
        throw new ApiException(
          MessageCodes.SERVICE_NOT_FOUND,
          'Service not found',
          404,
          'Booking creation failed',
        );
      }
      durationMinutes = service.durationMinutes;
      maxSlotsPerHour = service.maxSlotsPerHour;
    }

    const endTime = this.validator.calculateEndTime(startTime, durationMinutes);

    const isAvailable = await this.validator.checkSlotAvailability(
      doctorId,
      bookingDate,
      startTime,
      endTime,
      maxSlotsPerHour,
      patientProfileId,
    );

    if (!isAvailable) {
      throw new ApiException(
        MessageCodes.BOOKING_INVALID_TIME,
        'Time slot is no longer available or is temporarily locked',
        409,
        'Booking validation failed',
      );
    }

    const bookingCode = await this.generateBookingCode(bookingDate);

    const booking =
      await this.bookingRepository.createOnlinePreBookingTransaction({
        patientProfileId,
        doctorId,
        serviceId,
        bookingCode,
        bookingDate: new Date(`${bookingDate}T00:00:00.000Z`),
        startTime,
        endTime,
        source,
        priority,
        patientNotes,
        createdById,
        maxSlotsPerHour,
      });

    this.bookingNotification.sendBookingNotification(booking).catch((error) => {
      this.logger.error(
        'Failed to send booking notification',
        error instanceof Error ? error.stack : String(error),
      );
    });

    // Auto-create invoice
    try {
      await this.billingService.createInvoice({ bookingId: booking.id });
    } catch (e) {
      this.logger.error(
        'Failed to auto-create invoice',
        e instanceof Error ? e.stack : String(e),
      );
    }

    // Notify admins and receptionists of new booking
    await this.bookingNotification.notifyAdminsOfBooking(booking, 'CREATED');
    await this.notificationsService.notifyRole({
      role: UserRole.RECEPTIONIST,
      title: 'Lịch hẹn trực tuyến mới',
      content: `Bệnh nhân ${booking.patientProfile.fullName} vừa đặt lịch khám ${booking.service?.name ?? 'Dịch vụ chưa xác định'} trực tuyến.`,
      type: NotificationType.SYSTEM,
      metadata: { bookingId: booking.id, source: 'ONLINE' },
    });

    // Invalidate slot cache for this doctor and date
    await invalidateDoctorSlotsCache(this.redisService, doctorId, bookingDate);

    return booking;
  }

  /**
   * Create a booking by receptionist/admin.
   * Supports two modes:
   *   - Pre-booking (isPreBooked=true): specific slot is reserved, startTime required.
   *   - Walk-in (isPreBooked=false): patient joins queue, no fixed time needed.
   */
  async createByReceptionist(
    createBookingDto: CreateBookingDto,
    createdById: string,
  ) {
    const {
      patientProfileId,
      doctorId,
      serviceId,
      bookingDate,
      startTime,
      patientNotes,
      source = BookingSource.RECEPTIONIST,
      priority = BookingPriority.NORMAL,
      isPreBooked = false, // Default: walk-in for receptionist
    } = createBookingDto;

    await this.validator.validateBooking(createBookingDto);

    // Service is optional for walk-in consultations — Dotor consulation will be determined after meeting the patient
    let service: Prisma.ServiceGetPayload<{
      include: { category: true };
    }> | null = null;
    if (serviceId) {
      service = await this.catalogRepository.findServiceById(serviceId);
      if (!service) {
        throw new ApiException(
          MessageCodes.SERVICE_NOT_FOUND,
          'Service not found',
          404,
          'Booking creation failed',
        );
      }
    }

    let endTime: string | undefined;

    // Fetch doctor's schedule slot for the day to get room assignment and capacity
    const slot = await this.scheduleRepository.findDoctorScheduleSlot(
      doctorId,
      new Date(`${bookingDate}T00:00:00.000Z`),
    );
    const maxWalkIns = slot?.maxQueueSize ?? 10;

    if (isPreBooked) {
      // Mô hình A: Pre-booking requires startTime, but serviceId is optional
      // (Bác sĩ tư vấn sẽ xác định dịch vụ chuyên khoa sau khi gặp bệnh nhân)
      if (!startTime) {
        throw new ApiException(
          MessageCodes.BOOKING_INVALID_TIME,
          'startTime is required for pre-bookings',
          400,
          'Booking creation failed',
        );
      }
      // Calculate endTime only if service is already known
      if (service) {
        endTime = this.validator.calculateEndTime(
          startTime,
          service.durationMinutes,
        );
      }
    } else {
      const walkInCount =
        await this.bookingRepository.countActiveWalkInBookings(
          doctorId,
          new Date(`${bookingDate}T00:00:00.000Z`),
        );

      if (walkInCount >= maxWalkIns) {
        throw new ApiException(
          MessageCodes.QUEUE_SLOT_FULL,
          `Walk-in queue is full for this doctor today (max ${maxWalkIns})`,
          409,
          'Booking creation failed',
        );
      }
    }

    const bookingCode = await this.generateBookingCode(bookingDate);

    const maxSlotsPerHour = service?.maxSlotsPerHour ?? slot?.maxPatients ?? 1;
    const booking =
      await this.bookingRepository.createReceptionistBookingTransaction({
        patientProfileId,
        doctorId,
        serviceId,
        bookingCode,
        bookingDate: new Date(`${bookingDate}T00:00:00.000Z`),
        startTime,
        endTime,
        isPreBooked,
        source,
        priority,
        patientNotes,
        createdById,
        roomId: slot?.roomId || undefined,
        maxSlotsPerHour,
        maxWalkIns,
      });

    this.bookingNotification.sendBookingNotification(booking).catch((error) => {
      this.logger.error(
        'Failed to send booking notification',
        error instanceof Error ? error.stack : String(error),
      );
    });

    // Auto-create invoice — chỉ khi serviceId đã xác định
    if (serviceId) {
      try {
        await this.billingService.createInvoice({
          bookingId: booking.id,
          notes: isPreBooked
            ? 'Receptionist pre-booking invoice'
            : 'Walk-in generated invoice',
        });
      } catch (e) {
        this.logger.error(
          'Failed to auto-create invoice',
          e instanceof Error ? e.stack : String(e),
        );
      }
    }

    await this.bookingNotification.notifyAdminsOfBooking(booking, 'CREATED');

    // Invalidate slot cache for this doctor and date
    await invalidateDoctorSlotsCache(this.redisService, doctorId, bookingDate);

    return booking;
  }

  /**
   * Mô hình B — "Đặt thẳng dịch vụ" (Mode B Direct Service Walk-in).
   *
   * Bệnh nhân đã biết cần xét nghiệm / chuyên khoa gì.
   * Luồng B3 → B4: KHÔNG tạo CONSULTATION invoice, KHÔNG qua B2 tư vấn.
   *
   * Transaction tạo:
   *  1. Booking (status=CONFIRMED, source=WALK_IN)
   *  2. MedicalRecord (visitStep=SERVICES_ORDERED — bỏ qua SYMPTOMS_TAKEN)
   *  3. LabOrder (TECHNICIAN) hoặc VisitServiceOrder (DOCTOR) cho mỗi service
   *  4. Invoice LAB DRAFT (seeded with all orders)
   */
  async createDirectServiceBooking(
    dto: import('../dto/create-direct-service-booking.dto').CreateDirectServiceBookingDto,
    createdById: string,
  ) {
    const {
      patientProfileId,
      doctorId,
      serviceIds,
      bookingDate,
      isPreBooked = false,
      startTime,
      patientNotes,
      priority = BookingPriority.NORMAL,
    } = dto;

    if (isPreBooked && !startTime) {
      throw new ApiException(
        MessageCodes.BOOKING_INVALID_TIME,
        'startTime is required for pre-bookings',
        400,
        'Direct service booking failed',
      );
    }

    const services =
      await this.catalogRepository.findActiveServicesWithDoctors(serviceIds);

    if (services.length !== serviceIds.length) {
      throw new ApiException(
        MessageCodes.SERVICE_NOT_FOUND,
        'One or more services not found or inactive',
        404,
        'Direct service booking failed',
      );
    }

    // Validate doctor exists and patient profile is valid
    await this.validator.validateBooking({
      patientProfileId,
      doctorId,
      bookingDate,
      isPreBooked,
      // serviceId omitted intentionally — validator handles undefined gracefully
    } as import('../dto/create-booking.dto').CreateBookingDto);

    const slot = await this.scheduleRepository.findDoctorScheduleSlot(
      doctorId,
      new Date(`${bookingDate}T00:00:00.000Z`),
    );
    const maxWalkIns = slot?.maxQueueSize ?? 10;

    if (!isPreBooked) {
      const walkInCount =
        await this.bookingRepository.countActiveWalkInBookings(
          doctorId,
          new Date(`${bookingDate}T00:00:00.000Z`),
        );
      if (walkInCount >= maxWalkIns) {
        throw new ApiException(
          MessageCodes.QUEUE_SLOT_FULL,
          `Walk-in queue is full for this doctor today (max ${maxWalkIns})`,
          409,
          'Direct service booking failed',
        );
      }
    }

    const bookingCode = await this.generateBookingCode(bookingDate);
    const primaryService = services[0];
    let endTime: string | undefined;
    if (isPreBooked && startTime) {
      endTime = this.validator.calculateEndTime(
        startTime,
        primaryService.durationMinutes,
      );
    }

    const serviceAssignments = services.map((svc) => {
      const explicitAssignment = dto.serviceAssignments?.find(
        (a) => a.serviceId === svc.id,
      );
      const fallbackUserId =
        svc.doctorServices?.[0]?.doctorProfile?.user?.id ?? null;
      return {
        serviceId: svc.id,
        performingDoctorId:
          explicitAssignment?.performingDoctorId ?? fallbackUserId ?? null,
      };
    });

    const result =
      await this.bookingRepository.createDirectServiceBookingTransaction({
        patientProfileId,
        doctorId,
        bookingCode,
        bookingDate: new Date(`${bookingDate}T00:00:00.000Z`),
        startTime,
        endTime,
        isPreBooked,
        priority,
        patientNotes,
        createdById,
        roomId: slot?.roomId ?? undefined,
        maxSlotsPerHour:
          primaryService.maxSlotsPerHour ?? slot?.maxPatients ?? 1,
        maxWalkIns,
        services: services.map((s) => ({
          id: s.id,
          name: s.name,
          price: Number(s.price),
          performerType: s.performerType,
        })),
        serviceAssignments,
      });

    // Notify receptionists of new direct service booking
    await this.notificationsService.notifyRole({
      role: UserRole.RECEPTIONIST,
      title: 'Đặt thẳng dịch vụ mới',
      content: `Bệnh nhân ${result.patientProfile.fullName} đã đăng ký ${services.length} dịch vụ trực tiếp. Vui lòng thu phí.`,
      type: NotificationType.SYSTEM,
      metadata: { bookingId: result.id, source: 'DIRECT_SERVICE' },
    });

    // Invalidate slot cache for this doctor and date
    await invalidateDoctorSlotsCache(this.redisService, doctorId, bookingDate);

    return result;
  }

  // ============================================
  // PRIVATE HELPER METHODS
  // ============================================

  /**
   * Generate a human-readable booking code: BK-YYYYMMDD-NNNN
   */
  private async generateBookingCode(bookingDate: string): Promise<string> {
    const compact = bookingDate.replace(/-/g, '');
    const prefix = `BK-${compact}-`;

    const nextNumber = await this.sequenceService.generateNextSequence(prefix);

    return formatSequenceCode(prefix, nextNumber);
  }
}
