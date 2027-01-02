import { Inject, Injectable, Logger } from '@nestjs/common';
import { BookingPriority, BookingSource, Prisma } from '@prisma/client';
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
  I_SCHEDULE_REPOSITORY,
  IScheduleRepository,
} from 'src/core/database/interfaces/schedule.repository.interface';
import { SequenceService } from 'src/core/database/sequence.service';
import { RedisService } from 'src/core/redis/redis.service';
import { FamilyService } from 'src/modules/access/family.service';
import { BillingService } from 'src/modules/billing/billing.service';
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
    private readonly validator: BookingValidatorService,
    private readonly bookingNotification: BookingNotificationService,
    private readonly billingService: BillingService,
    private readonly sequenceService: SequenceService,
    private readonly redisService: RedisService,
    private readonly family: FamilyService,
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
      throw new ApiException('BOOKING.CREATE.INVALID_TIME');
    }

    // For themselves or a relative on their list, never for anybody else
    if (!(await this.family.mayBookFor(createdById, patientProfileId))) {
      throw new ApiException('BOOKING.ACCESS_FORBIDDEN');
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
        throw new ApiException('SERVICE.NOT_FOUND');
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
      throw new ApiException('BOOKING.CREATE.SLOT_TAKEN');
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
      await this.billingService.createFeeInvoice(booking.id);
    } catch (e) {
      this.logger.error(
        'Failed to auto-create invoice',
        e instanceof Error ? e.stack : String(e),
      );
    }

    // Notify admins and receptionists of new booking
    await this.bookingNotification.notifyFrontDeskOfBooking(booking, 'CREATED');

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
        throw new ApiException('SERVICE.NOT_FOUND');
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
        throw new ApiException('BOOKING.CREATE.INVALID_TIME');
      }
      // Calculate endTime only if service is already known
      if (service) {
        endTime = this.validator.calculateEndTime(
          startTime,
          service.durationMinutes,
        );
      }
    } else if (priority !== BookingPriority.EMERGENCY) {
      const walkInCount =
        await this.bookingRepository.countActiveWalkInBookings(
          doctorId,
          new Date(`${bookingDate}T00:00:00.000Z`),
        );

      if (walkInCount >= maxWalkIns) {
        throw new ApiException('QUEUE.FULL', { max: maxWalkIns });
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

    // Without a service there is no fee yet
    if (serviceId) {
      try {
        await this.billingService.createFeeInvoice(
          booking.id,
          isPreBooked
            ? 'Receptionist pre-booking invoice'
            : 'Walk-in generated invoice',
        );
      } catch (e) {
        this.logger.error(
          'Failed to auto-create invoice',
          e instanceof Error ? e.stack : String(e),
        );
      }
    }

    await this.bookingNotification.notifyFrontDeskOfBooking(booking, 'CREATED');

    // Invalidate slot cache for this doctor and date
    await invalidateDoctorSlotsCache(this.redisService, doctorId, bookingDate);

    return booking;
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
