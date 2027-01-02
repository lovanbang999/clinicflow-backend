import { Inject, Injectable, Logger } from '@nestjs/common';
import { StaffRole } from '@prisma/client';
import { BulkUpdateWorkingHoursDto } from './dto/bulk-update-working-hours.dto';

import { ApiException } from 'src/common/exceptions/api.exception';
import {
  I_SCHEDULE_REPOSITORY,
  IScheduleRepository,
} from 'src/core/database/interfaces/schedule.repository.interface';
import {
  I_USER_REPOSITORY,
  IUserRepository,
} from 'src/core/database/interfaces/user.repository.interface';

@Injectable()
export class SchedulesService {
  private readonly logger = new Logger(SchedulesService.name);

  constructor(
    @Inject(I_SCHEDULE_REPOSITORY)
    private readonly scheduleRepository: IScheduleRepository,
    @Inject(I_USER_REPOSITORY) private readonly userRepository: IUserRepository,
  ) {}

  // PRIVATE HELPER METHODS

  async bulkUpdateWorkingHours(dto: BulkUpdateWorkingHoursDto) {
    const { doctorId, items } = dto;

    const doctor = await this.userRepository.findById(doctorId);
    if (!doctor?.roles.includes(StaffRole.DOCTOR)) {
      throw new ApiException('USER.NOT_FOUND');
    }

    for (const item of items) {
      if (item.enabled) {
        if (item.startTime >= item.endTime) {
          throw new ApiException('SCHEDULE.START_AFTER_END');
        }
        if (item.breakStartTime && item.breakEndTime) {
          if (item.breakStartTime >= item.breakEndTime) {
            throw new ApiException('SCHEDULE.START_AFTER_END');
          }
          if (
            item.breakStartTime < item.startTime ||
            item.breakEndTime > item.endTime
          ) {
            throw new ApiException('SCHEDULE.BREAK_OUTSIDE_HOURS');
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
