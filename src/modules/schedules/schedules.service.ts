import { coded } from 'src/common/exceptions/coded';
import {
  BadRequestException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { DayOfWeek, DoctorWorkingHours, StaffRole } from '@prisma/client';
import { BulkUpdateWorkingHoursDto } from './dto/bulk-update-working-hours.dto';
import { CreateBreakTimeDto } from './dto/create-break-time.dto';
import { CreateWorkingHoursDto } from './dto/create-working-hours.dto';

import { format } from 'date-fns';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import {
  I_SCHEDULE_REPOSITORY,
  IScheduleRepository,
} from 'src/core/database/interfaces/schedule.repository.interface';
import {
  I_USER_REPOSITORY,
  IUserRepository,
} from 'src/core/database/interfaces/user.repository.interface';
import { RedisService } from 'src/core/redis/redis.service';
import { invalidateDoctorSlotsCache } from './utils/slots-cache.util';

@Injectable()
export class SchedulesService {
  private readonly logger = new Logger(SchedulesService.name);

  constructor(
    @Inject(I_SCHEDULE_REPOSITORY)
    private readonly scheduleRepository: IScheduleRepository,
    @Inject(I_USER_REPOSITORY) private readonly userRepository: IUserRepository,
    private readonly redisService: RedisService,
  ) {}

  /**
   * Create or update working hours for a doctor
   */
  async createWorkingHours(dto: CreateWorkingHoursDto) {
    const { doctorId, dayOfWeek, startTime, endTime } = dto;

    const doctor = await this.userRepository.findById(doctorId);
    if (!doctor?.roles.includes(StaffRole.DOCTOR)) {
      throw new ApiException(
        MessageCodes.USER_NOT_FOUND,
        'Doctor not found',
        404,
        'Working hours creation failed',
      );
    }

    if (startTime >= endTime) {
      throw new BadRequestException(
        coded('SCHEDULE.START_AFTER_END', 'Start time must be before end time'),
      );
    }

    const existing = await this.scheduleRepository.findDoctorWorkingHours(
      doctorId,
      dayOfWeek,
    );

    let workingHours: DoctorWorkingHours;
    if (existing) {
      workingHours = await this.scheduleRepository.updateDoctorWorkingHours(
        doctorId,
        dayOfWeek,
        { startTime, endTime },
      );
    } else {
      workingHours = await this.scheduleRepository.createDoctorWorkingHours({
        doctor: { connect: { id: doctorId } },
        dayOfWeek,
        startTime,
        endTime,
      });
    }

    await invalidateDoctorSlotsCache(this.redisService, doctorId);

    this.logger.log(
      `Successfully created/updated working hours for doctor ${doctorId} on ${dayOfWeek}`,
    );

    return workingHours;
  }

  /**
   * Get all working hours for a doctor
   */
  async getWorkingHours(doctorId: string) {
    const workingHours =
      await this.scheduleRepository.findWorkingHoursList(doctorId);

    return workingHours;
  }

  /**
   * Delete working hours
   */
  async deleteWorkingHours(doctorId: string, dayOfWeek: DayOfWeek) {
    const workingHours = await this.scheduleRepository.findDoctorWorkingHours(
      doctorId,
      dayOfWeek,
    );

    if (!workingHours) {
      throw new ApiException(
        MessageCodes.SCHEDULE_NOT_FOUND,
        'Working hours not found',
        404,
        'Deletion failed',
      );
    }

    await this.scheduleRepository.deleteDoctorWorkingHours(doctorId, dayOfWeek);

    await invalidateDoctorSlotsCache(this.redisService, doctorId);

    this.logger.log(
      `Successfully deleted working hours for doctor ${doctorId} on ${dayOfWeek}`,
    );

    return null;
  }

  /**
   * Create break time for a doctor
   */
  async createBreakTime(dto: CreateBreakTimeDto) {
    const { doctorId, date, startTime, endTime, reason } = dto;

    const doctor = await this.userRepository.findById(doctorId);
    if (!doctor?.roles.includes(StaffRole.DOCTOR)) {
      throw new ApiException(
        MessageCodes.USER_NOT_FOUND,
        'Doctor not found',
        404,
        'Break time creation failed',
      );
    }

    if (startTime >= endTime) {
      throw new BadRequestException(
        coded('SCHEDULE.START_AFTER_END', 'Start time must be before end time'),
      );
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const breakDate = new Date(date);

    if (breakDate < today) {
      throw new BadRequestException(
        coded('SCHEDULE.PAST_DATE', 'Cannot create break time for past dates'),
      );
    }

    const breakTime = await this.scheduleRepository.createDoctorBreakTime({
      data: { doctorId, breakDate: new Date(date), startTime, endTime, reason },
    });

    await invalidateDoctorSlotsCache(this.redisService, doctorId, date);

    this.logger.log(
      `Successfully created break time for doctor ${doctorId} on ${date} (${startTime} - ${endTime})`,
    );

    return breakTime;
  }

  /**
   * Get all break times for a doctor
   */
  async getBreakTimes(doctorId: string, startDate?: string, endDate?: string) {
    const start = startDate ? new Date(startDate) : undefined;
    const end = endDate ? new Date(endDate) : undefined;

    const breakTimes = await this.scheduleRepository.findDoctorBreakTimes(
      doctorId,
      start,
      end,
    );

    return breakTimes;
  }

  /** With `doctorId`, only a break of that doctor. */
  async deleteBreakTime(id: string, doctorId?: string) {
    // Ideally check existence, but keeping logic consistent
    const deletedBreakTime = await this.scheduleRepository
      .deleteDoctorBreakTime(id, doctorId)
      .catch(() => {
        throw new ApiException(
          MessageCodes.SCHEDULE_NOT_FOUND,
          'Break time not found',
          404,
          'Deletion failed',
        );
      });

    const dateStr = format(deletedBreakTime.breakDate, 'yyyy-MM-dd');
    await invalidateDoctorSlotsCache(
      this.redisService,
      deletedBreakTime.doctorId,
      dateStr,
    );

    this.logger.log(
      `Successfully deleted break time ${id} for doctor ${deletedBreakTime.doctorId} on ${dateStr}`,
    );

    return null;
  }

  // PRIVATE HELPER METHODS

  async bulkUpdateWorkingHours(dto: BulkUpdateWorkingHoursDto) {
    const { doctorId, items } = dto;

    const doctor = await this.userRepository.findById(doctorId);
    if (!doctor?.roles.includes(StaffRole.DOCTOR)) {
      throw new ApiException(
        MessageCodes.USER_NOT_FOUND,
        'Doctor not found',
        HttpStatus.NOT_FOUND,
      );
    }

    for (const item of items) {
      if (item.enabled) {
        if (item.startTime >= item.endTime) {
          throw new BadRequestException(
            coded(
              'SCHEDULE.START_AFTER_END',
              `Start time must be before end time for ${item.dayOfWeek}`,
            ),
          );
        }
        if (item.breakStartTime && item.breakEndTime) {
          if (item.breakStartTime >= item.breakEndTime) {
            throw new BadRequestException(
              coded(
                'SCHEDULE.START_AFTER_END',
                `Break start time must be before break end time for ${item.dayOfWeek}`,
              ),
            );
          }
          if (
            item.breakStartTime < item.startTime ||
            item.breakEndTime > item.endTime
          ) {
            throw new BadRequestException(
              coded(
                'SCHEDULE.BREAK_OUTSIDE_HOURS',
                `Break time must be within working hours for ${item.dayOfWeek}`,
              ),
            );
          }
        }
      }
    }

    const updatedList =
      await this.scheduleRepository.bulkUpdateDoctorWorkingHoursTransaction(
        doctorId,
        items,
      );

    this.logger.log(
      `Successfully bulk updated working hours for doctor ${doctorId}`,
    );

    return updatedList;
  }
}
