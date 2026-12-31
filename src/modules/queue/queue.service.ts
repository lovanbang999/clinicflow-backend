import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  BookingStatus,
  NotificationType,
  Prisma,
  ServiceOrderStatus,
  StaffRole,
  VisitStation,
} from '@prisma/client';
import { endOfDay, parseISO, startOfDay } from 'date-fns';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import {
  I_BOOKING_REPOSITORY,
  IBookingRepository,
} from 'src/core/database/interfaces/booking.repository.interface';
import {
  I_QUEUE_REPOSITORY,
  IQueueRepository,
} from 'src/core/database/interfaces/queue.repository.interface';
import {
  I_VISIT_SERVICE_ORDER_REPOSITORY,
  IVisitServiceOrderRepository,
} from 'src/core/database/interfaces/visit-service-order.repository.interface';
import {
  QueueRecordWithRelations,
  VisitPlaceSelect,
} from 'src/core/database/types/prisma-payload.types';
import { redact } from 'src/common/permissions/data-classes';
import { permissionsBesidesDoctor } from 'src/common/permissions/permissions';
import type { AuthUser } from 'src/common/types/express';
import { PatientAccessService } from 'src/modules/access/patient-access.service';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { PromoteQueueDto } from './dto/promote-queue.dto';
import { QueueFilterDto } from './dto/queue-filter.dto';
import { QueueGateway } from './queue.gateway';
import { buildPagination } from 'src/common/utils/pagination.util';
import { QueuePlace, compareInQueue } from 'src/core/visits/visit-queue';
import { clinicDateTime } from 'src/common/utils/date.util';

export interface QueueRecordMixed {
  id: string;
  bookingId: string;
  doctorId: string;
  queueDate: Date;
  queuePosition: number;
  estimatedWaitMinutes: number;
  isPreBooked: boolean;
  scheduledTime: string | null;
  createdAt: Date;
  updatedAt: Date;
  calledAt: Date | null;
  completedAt: Date | null;
  booking: {
    id: string;
    bookingCode: string | null;
    bookingDate: Date;
    startTime: string | null;
    endTime: string | null;
    status: BookingStatus;
    visit?: Prisma.VisitGetPayload<{ select: typeof VisitPlaceSelect }> | null;
    patientProfile: {
      id: string;
      userId: string | null;
      fullName: string;
      phone: string | null;
      email: string | null;
      isGuest: boolean;
      patientCode: string | null;
    } | null;
    doctor: {
      id: string;
      email: string | null;
      fullName: string;
    } | null;
    service: {
      id: string;
      name: string;
      durationMinutes?: number;
      price?: Prisma.Decimal | number;
      maxSlotsPerHour?: number;
    } | null;
    medicalRecord?: {
      id: string;
      isFinalized: boolean;
      chiefComplaint: string | null;
      clinicalFindings: string | null;
      diagnosisCode: string | null;
      diagnosisName: string | null;
      treatmentPlan: string | null;
      doctorNotes: string | null;
      followUpDate: Date | null;
      followUpNote: string | null;
    } | null;
  };
  isVisitServiceOrder?: boolean;
  visitServiceOrderId?: string;
}

@Injectable()
export class QueueService {
  private readonly logger = new Logger(QueueService.name);

  constructor(
    @Inject(I_BOOKING_REPOSITORY)
    private readonly bookingRepository: IBookingRepository,
    @Inject(I_QUEUE_REPOSITORY)
    private readonly queueRepository: IQueueRepository,
    @Inject(I_VISIT_SERVICE_ORDER_REPOSITORY)
    private readonly visitServiceOrderRepository: IVisitServiceOrderRepository,
    private readonly notificationsService: NotificationsService,
    private readonly queueGateway: QueueGateway,
    private readonly patientAccess: PatientAccessService,
  ) {}

  /**
   * Add a booking to the queue (Check-in)
   * This logic is extracted from BookingsService to allow shared use.
   */
  async addToQueue(bookingId: string, userId: string) {
    const booking = await this.queueRepository.findBookingForQueue(bookingId);

    if (!booking) {
      throw new ApiException(
        MessageCodes.BOOKING_NOT_FOUND,
        'Booking not found',
        404,
        'Add to queue failed',
      );
    }

    if (booking.status !== BookingStatus.CONFIRMED) {
      throw new ApiException(
        MessageCodes.BOOKING_INVALID_STATUS,
        'Only confirmed bookings can be added to queue',
        400,
        'Add to queue failed',
      );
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
   * Get all queued bookings with filters
   */
  async findAll(filterDto: QueueFilterDto, user: AuthUser) {
    const { date, timeSlot, page = 1, limit = 10 } = filterDto;
    const doctorId = this.visibleDoctor(user, filterDto.doctorId);

    const [queueRecords, total] =
      await this.queueRepository.findQueueRecordsPaginated(
        doctorId,
        date,
        timeSlot,
        page,
        limit,
      );

    // A doctor's services for other doctors' patients are in the same queue, once
    // they can start (paid, or an emergency)
    const mixedRecords: QueueRecordMixed[] = [...queueRecords];

    if (doctorId) {
      const startDate = date ? startOfDay(parseISO(date)) : undefined;
      const endDate = date ? endOfDay(parseISO(date)) : undefined;

      const vsoOrders =
        await this.visitServiceOrderRepository.findDoctorSpecialistQueue(
          doctorId,
          startDate,
          endDate,
        );

      // Map each VSO into the same shape as a QueueRecord
      for (const vso of vsoOrders) {
        if (!vso.medicalRecord?.booking) continue;
        const booking = vso.medicalRecord.booking;

        // Override booking status for specialist view to match VSO lifecycle
        let overriddenStatus: BookingStatus = booking.status;
        const status = vso.status;
        if (status === ServiceOrderStatus.PAID) {
          overriddenStatus = BookingStatus.CHECKED_IN;
        } else if (status === ServiceOrderStatus.IN_PROGRESS) {
          overriddenStatus = BookingStatus.IN_PROGRESS;
        } else if (status === ServiceOrderStatus.COMPLETED) {
          overriddenStatus = BookingStatus.COMPLETED;
        }

        mixedRecords.push({
          id: `vso-${vso.id}`, // synthetic id
          bookingId: booking.id,
          doctorId: doctorId,
          queueDate: booking.bookingDate,
          queuePosition: vso.queueNumber ?? 99999,
          estimatedWaitMinutes: 0,
          isPreBooked: false,
          scheduledTime: null,
          createdAt: vso.createdAt,
          updatedAt: vso.updatedAt,
          calledAt: null,
          completedAt: null,
          booking: {
            ...booking,
            visit: vso.visit,
            status: overriddenStatus,
            service: vso.service,
          },
          // Custom flags for Frontend routing
          isVisitServiceOrder: true,
          visitServiceOrderId: vso.id,
        });
      }
    }

    const now = new Date();
    const sortedRecords = [...mixedRecords].sort((a, b) =>
      compareInQueue(this.placeOf(a), this.placeOf(b), now),
    );

    return {
      queueRecords: this.patientAccess.redactOthers(user, sortedRecords),
      pagination: buildPagination(total, page, limit),
    };
  }

  private placeOf(record: QueueRecordMixed): QueuePlace {
    const { visit } = record.booking;
    return {
      station: visit?.station ?? VisitStation.WAITING_DOCTOR,
      urgent: visit?.urgent ?? false,
      paused: !record.isVisitServiceOrder && !!visit?.pausedAt,
      priorityReason: visit?.priorityReason ?? null,
      missedCalls: record.isVisitServiceOrder ? 0 : (visit?.missedCalls ?? 0),
      fasting: false,
      since: visit?.stationSince ?? record.createdAt,
      dueAt: record.scheduledTime
        ? clinicDateTime(record.queueDate, record.scheduledTime)
        : null,
    };
  }

  /** A doctor without another role in the waiting room sees only their own queue. */
  private visibleDoctor(user: AuthUser, asked?: string): string | undefined {
    return permissionsBesidesDoctor(user).includes('queue.read')
      ? asked
      : user.id;
  }

  /** The place of one visit in the queue, with what this person may see of it. */
  async findForUser(bookingId: string, user: AuthUser) {
    const record = await this.findByBookingId(bookingId);
    const permissions = await this.patientAccess.check(
      user,
      record.booking.patientProfileId,
      ['queue.read'],
      {
        action: 'RECORD_VIEW',
        entityType: 'BookingQueue',
        entityId: bookingId,
      },
    );
    return redact(record, permissions);
  }

  /**
   * Get queue by booking ID
   */
  async findByBookingId(bookingId: string): Promise<QueueRecordWithRelations> {
    const queueRecord =
      await this.queueRepository.findQueueByBookingId(bookingId);

    if (!queueRecord) {
      // Fallback: If no BookingQueue record exists (e.g. for direct-service walk-ins that bypassed checkIn),
      // we can construct a synthetic QueueRecord if the booking exists.
      const booking =
        await this.bookingRepository.findBookingWithRelations(bookingId);

      if (!booking) {
        throw new ApiException(
          MessageCodes.QUEUE_NOT_FOUND,
          'Queue record not found',
          404,
          'Queue retrieval failed',
        );
      }

      // Return synthetic queue record
      return {
        id: `synth-${booking.id}`,
        bookingId: booking.id,
        doctorId: booking.doctorId,
        queueDate: booking.bookingDate,
        queuePosition: 0,
        estimatedWaitMinutes: 0,
        isPreBooked: booking.isPreBooked,
        scheduledTime: booking.startTime,
        createdAt: booking.createdAt,
        updatedAt: booking.updatedAt,
        calledAt: null,
        completedAt: null,
        booking,
      };
    }

    return queueRecord;
  }

  /**
   * Get queue statistics
   */
  async getStatistics(user: AuthUser, doctorId?: string, date?: string) {
    const stats = await this.queueRepository.getQueueStatistics(
      this.visibleDoctor(user, doctorId),
      date ? new Date(date) : undefined,
    );

    return {
      totalQueued: stats.totalQueued,
      averageWaitTimeMinutes: Math.round(stats.avgWaitTime ?? 0),
      longestQueuePosition: stats.longestQueue || 0,
    };
  }

  /** The front desk sees an emergency: this patient goes first. */
  async promoteManually(
    { bookingId, reason }: PromoteQueueDto,
    promotedBy: string,
  ) {
    const booking = await this.queueRepository.markUrgent(
      bookingId,
      promotedBy,
      reason,
    );
    this.queueGateway.broadcastQueueUpdate(
      booking.doctorId,
      'PROMOTED',
      booking,
    );
    return booking;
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
