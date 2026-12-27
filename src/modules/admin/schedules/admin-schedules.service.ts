import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import {
  I_CATALOG_REPOSITORY,
  ICatalogRepository,
} from 'src/core/database/interfaces/catalog.repository.interface';
import {
  I_SCHEDULE_REPOSITORY,
  IScheduleRepository,
} from 'src/core/database/interfaces/schedule.repository.interface';
import {
  I_STAFF_REPOSITORY,
  IStaffRepository,
} from 'src/core/database/interfaces/staff.repository.interface';
import { CreateScheduleDto } from './dto/create-schedule.dto';
import { FilterScheduleDto } from './dto/filter-schedule.dto';
import { UpdateScheduleDto } from './dto/update-schedule.dto';

@Injectable()
export class AdminSchedulesService {
  constructor(
    @Inject(I_SCHEDULE_REPOSITORY)
    private readonly scheduleRepository: IScheduleRepository,
    @Inject(I_STAFF_REPOSITORY)
    private readonly staffRepository: IStaffRepository,
    @Inject(I_CATALOG_REPOSITORY)
    private readonly catalogRepository: ICatalogRepository,
  ) {}

  async getRooms() {
    const rooms = await this.catalogRepository.findActiveRooms();
    return rooms;
  }

  async getStatistics() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);

    const stats = await this.scheduleRepository.getScheduleDashboardStats(
      today,
      endOfToday,
    );

    return stats;
  }

  async findAll(filters: FilterScheduleDto) {
    const slots = await this.scheduleRepository.findAdminScheduleSlots(filters);

    return {
      data: slots,
      meta: {
        total: slots.length,
      },
    };
  }

  private async findById(id: string) {
    const slot = await this.scheduleRepository.findAdminScheduleSlotDetail(id);

    if (!slot) {
      throw new ApiException(
        MessageCodes.SCHEDULE_NOT_FOUND,
        'Schedule slot not found',
        404,
        'Schedule lookup failed',
      );
    }

    return slot;
  }

  async findOne(id: string) {
    const slot = await this.findById(id);

    return slot;
  }

  async create(createDto: CreateScheduleDto) {
    const doctor = await this.staffRepository.findDoctorWithProfile(
      createDto.doctorId,
    );

    if (!doctor) {
      throw new ApiException(
        MessageCodes.USER_NOT_FOUND,
        'Doctor not found',
        404,
        'Schedule creation failed',
      );
    }

    const roomId =
      createDto.roomId && createDto.roomId !== 'none'
        ? createDto.roomId
        : doctor.doctorProfile?.roomId || undefined;

    const newSlot = await this.scheduleRepository.createScheduleSlot({
      ...createDto,
      roomId,
      date: new Date(createDto.date),
    });

    return newSlot;
  }

  async update(id: string, updateDto: UpdateScheduleDto) {
    await this.findById(id); // Check exists

    // Format date string to Date object if updating
    const updateData: Prisma.DoctorScheduleSlotUncheckedUpdateInput = {
      ...updateDto,
      date: updateDto.date ? new Date(updateDto.date) : undefined,
    };

    const updatedSlot = await this.scheduleRepository.updateScheduleSlot(
      id,
      updateData,
    );

    return updatedSlot;
  }

  async remove(id: string) {
    await this.findById(id);

    const deletedSlot = await this.scheduleRepository.updateScheduleSlot(id, {
      isActive: false,
    });

    return deletedSlot;
  }

  async restore(id: string) {
    await this.findById(id);
    const restoredSlot = await this.scheduleRepository.updateScheduleSlot(id, {
      isActive: true,
    });

    return restoredSlot;
  }
}
