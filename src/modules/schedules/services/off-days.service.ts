import { coded } from 'src/common/exceptions/coded';
import {
  BadRequestException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import {
  BookingStatus,
  NotificationType,
  OffDayStatus,
  StaffRole,
} from '@prisma/client';
import { format } from 'date-fns';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import {
  I_BOOKING_REPOSITORY,
  IBookingRepository,
} from 'src/core/database/interfaces/booking.repository.interface';
import {
  I_SCHEDULE_REPOSITORY,
  IScheduleRepository,
} from 'src/core/database/interfaces/schedule.repository.interface';
import {
  I_USER_REPOSITORY,
  IUserRepository,
} from 'src/core/database/interfaces/user.repository.interface';
import { PendingOffDayWithDoctor } from 'src/core/database/types/prisma-payload.types';
import { RedisService } from 'src/core/redis/redis.service';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { CreateOffDayDto } from '../dto/create-off-day.dto';
import { invalidateDoctorSlotsCache } from '../utils/slots-cache.util';

@Injectable()
export class OffDaysService {
  private readonly logger = new Logger(OffDaysService.name);

  constructor(
    @Inject(I_BOOKING_REPOSITORY)
    private readonly bookingRepository: IBookingRepository,
    @Inject(I_SCHEDULE_REPOSITORY)
    private readonly scheduleRepository: IScheduleRepository,
    @Inject(I_USER_REPOSITORY) private readonly userRepository: IUserRepository,
    private readonly redisService: RedisService,
    private readonly notificationsService: NotificationsService,
  ) {}

  /**
   * Preview an off day
   */
  async previewOffDay(doctorId: string, date: string) {
    const doctor = await this.userRepository.findById(doctorId);
    if (!doctor?.roles.includes(StaffRole.DOCTOR)) {
      throw new ApiException(
        MessageCodes.USER_NOT_FOUND,
        'Doctor not found',
        404,
        'Preview failed',
      );
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const offDate = new Date(date);
    if (offDate < today) {
      throw new BadRequestException(
        coded('SCHEDULE.PAST_DATE', 'Cannot preview off day for past dates'),
      );
    }

    const dateStart = new Date(date);
    dateStart.setHours(0, 0, 0, 0);
    const dateEnd = new Date(dateStart);
    dateEnd.setHours(23, 59, 59, 999);

    const affectedAppointments =
      await this.bookingRepository.findAffectedBookingsForDateRange(
        doctorId,
        dateStart,
        dateEnd,
      );

    return {
      affectedAppointments: affectedAppointments.map((b) => ({
        id: b.id,
        patientName: b.patientProfile?.fullName ?? 'Unknown',
        patientPhone: b.patientProfile?.phone ?? '',
        serviceName: b.service?.name ?? '',
        startTime: b.startTime,
        status: b.status,
      })),
    };
  }

  /**
   * Create off day for a doctor
   */
  async createOffDay(dto: CreateOffDayDto) {
    const { doctorId, date, reason } = dto;

    const doctor = await this.userRepository.findById(doctorId);
    if (!doctor?.roles.includes(StaffRole.DOCTOR)) {
      throw new ApiException(
        MessageCodes.USER_NOT_FOUND,
        'Doctor not found',
        404,
        'Off day creation failed',
      );
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const offDate = new Date(date);

    if (offDate < today) {
      throw new BadRequestException(
        coded('SCHEDULE.PAST_DATE', 'Cannot create off day for past dates'),
      );
    }

    const existing = await this.scheduleRepository.findDoctorOffDay(
      doctorId,
      new Date(date),
    );
    if (existing) {
      throw new ApiException(
        MessageCodes.SCHEDULE_CONFLICT,
        'Off day already exists for this date',
        409,
        'Off day creation failed',
      );
    }

    const offDateObj = new Date(date);
    offDateObj.setHours(0, 0, 0, 0);
    const offDateEnd = new Date(offDateObj);
    offDateEnd.setHours(23, 59, 59, 999);

    const affectedAppointments =
      await this.bookingRepository.findAffectedBookingsForDateRange(
        doctorId,
        offDateObj,
        offDateEnd,
      );

    const offDay = await this.scheduleRepository.createDoctorOffDayTransaction(
      {
        doctor: { connect: { id: doctorId } },
        offDate: new Date(date),
        reason,
        status: OffDayStatus.PENDING,
      },
      false, // Do not cancel bookings yet
      [], // No cancellation yet
    );

    // Notify Admins
    try {
      await this.notificationsService.notifyRole({
        role: StaffRole.OWNER,
        type: NotificationType.ADMIN_ACTIVITY,
        code: 'OFF_DAY_REQUESTED',
        params: { doctorName: doctor.fullName, date, reason },
        metadata: { offDayId: offDay.id, doctorId, date },
      });
    } catch (err) {
      this.logger.error('Failed to notify owners of off day request:', err);
    }

    await invalidateDoctorSlotsCache(this.redisService, doctorId, date);

    this.logger.log(
      `Successfully created pending off day for doctor ${doctorId} on ${date}.`,
    );

    return {
      id: offDay.id,
      doctorId: offDay.doctorId,
      date: offDay.offDate.toISOString().split('T')[0],
      reason: offDay.reason,
      status: offDay.status,
      affectedAppointments: affectedAppointments.map((b) => ({
        id: b.id,
        patientName: b.patientProfile?.fullName ?? 'Unknown',
        patientPhone: b.patientProfile?.phone ?? '',
        serviceName: b.service?.name ?? '',
        startTime: b.startTime,
        status: b.status,
      })),
      cancelledCount: dto.cancelAffected ? affectedAppointments.length : 0,
    };
  }

  /**
   * Get all off days for a doctor
   */
  async getOffDays(doctorId: string, startDate?: string, endDate?: string) {
    const start = startDate ? new Date(startDate) : undefined;
    const end = endDate ? new Date(endDate) : undefined;

    const offDays = await this.scheduleRepository.findDoctorOffDays(
      doctorId,
      start,
      end,
    );

    return offDays.map((od) => ({
      id: od.id,
      doctorId: od.doctorId,
      date: od.offDate.toISOString().split('T')[0],
      reason: od.reason,
      status: od.status,
    }));
  }

  /**
   * Delete off day
   */
  async deleteOffDay(doctorId: string, date: string) {
    const offDay = await this.scheduleRepository.findDoctorOffDay(
      doctorId,
      new Date(date),
    );

    if (!offDay) {
      throw new ApiException(
        MessageCodes.SCHEDULE_NOT_FOUND,
        'Off day not found',
        404,
        'Deletion failed',
      );
    }

    await this.scheduleRepository.deleteDoctorOffDay(doctorId, new Date(date));

    await invalidateDoctorSlotsCache(this.redisService, doctorId, date);

    this.logger.log(
      `Successfully deleted off day for doctor ${doctorId} on ${date}`,
    );

    return null;
  }

  async getPendingOffDays(): Promise<PendingOffDayWithDoctor[]> {
    return this.scheduleRepository.findPendingOffDaysWithDoctor();
  }

  async approveOffDay(id: string, adminUserId: string) {
    const offDay = await this.scheduleRepository.findDoctorOffDayById(id);
    if (!offDay) {
      throw new ApiException(
        MessageCodes.SCHEDULE_NOT_FOUND || 'SCHEDULE_NOT_FOUND',
        'Off day request not found',
        HttpStatus.NOT_FOUND,
      );
    }

    if (offDay.status !== OffDayStatus.PENDING) {
      throw new BadRequestException(
        coded(
          'SCHEDULE.OFF_DAY_PROCESSED',
          'Off day request is already processed',
        ),
      );
    }

    const doctorId = offDay.doctorId;
    const offDateObj = new Date(offDay.offDate);
    offDateObj.setHours(0, 0, 0, 0);
    const offDateEnd = new Date(offDateObj);
    offDateEnd.setHours(23, 59, 59, 999);

    // Find affected bookings
    const affectedAppointments =
      await this.bookingRepository.findAffectedBookingsForDateRange(
        doctorId,
        offDateObj,
        offDateEnd,
      );

    // Cancel each booking using transaction and send email notifications
    for (const booking of affectedAppointments) {
      try {
        await this.bookingRepository.updateBookingStatusTransaction(
          booking.id,
          BookingStatus.CANCELLED,
          adminUserId,
          `Bác sĩ nghỉ phép vào ngày ${format(offDateObj, 'dd/MM/yyyy')}: ${offDay.reason || 'Nghỉ phép'}`,
        );

        // Send email
        const patientEmail = booking.patientProfile?.email || '';
        if (patientEmail) {
          await this.notificationsService.sendBookingCancellation({
            bookingId: booking.id,
            patientId: booking.patientProfile?.userId || undefined,
            patientName: booking.patientProfile?.fullName ?? '',
            patientEmail,
            doctorName: booking.doctor?.fullName,
            serviceName: booking.service?.name,
            serviceId: booking.serviceId,
            bookingDate: booking.bookingDate,
            startTime: booking.startTime,
            duration: booking.service?.durationMinutes || 30,
            status: 'CANCELLED',
          });
        }
      } catch (err) {
        this.logger.error(
          `Failed to cancel affected booking ${booking.id}:`,
          err,
        );
      }
    }

    // Approve the off day request
    const approvedOffDay = await this.scheduleRepository.updateDoctorOffDay(
      id,
      {
        status: OffDayStatus.APPROVED,
        approver: { connect: { id: adminUserId } },
      },
    );

    // Invalidate slot cache
    await invalidateDoctorSlotsCache(
      this.redisService,
      doctorId,
      offDay.offDate.toISOString().split('T')[0],
    );

    // Send in-app notification to the doctor
    await this.notificationsService.createInAppNotification({
      userId: doctorId,
      code: 'OFF_DAY_APPROVED',
      params: { date: offDay.offDate.toISOString() },
      type: 'SYSTEM',
    });

    return approvedOffDay;
  }

  async rejectOffDay(id: string, adminUserId: string) {
    const offDay = await this.scheduleRepository.findDoctorOffDayById(id);
    if (!offDay) {
      throw new ApiException(
        MessageCodes.SCHEDULE_NOT_FOUND || 'SCHEDULE_NOT_FOUND',
        'Off day request not found',
        HttpStatus.NOT_FOUND,
      );
    }

    if (offDay.status !== OffDayStatus.PENDING) {
      throw new BadRequestException(
        coded(
          'SCHEDULE.OFF_DAY_PROCESSED',
          'Off day request is already processed',
        ),
      );
    }

    // Reject (or delete) the request
    const rejectedOffDay = await this.scheduleRepository.updateDoctorOffDay(
      id,
      {
        status: OffDayStatus.REJECTED,
        approver: { connect: { id: adminUserId } },
      },
    );

    // Send in-app notification to the doctor
    await this.notificationsService.createInAppNotification({
      userId: offDay.doctorId,
      code: 'OFF_DAY_REJECTED',
      params: { date: offDay.offDate.toISOString() },
      type: 'SYSTEM',
    });

    return rejectedOffDay;
  }
}
