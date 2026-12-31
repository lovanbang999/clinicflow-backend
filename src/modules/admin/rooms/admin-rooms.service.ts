import { Inject, Injectable } from '@nestjs/common';
import { ApiException } from 'src/common/exceptions/api.exception';
import {
  I_CATALOG_REPOSITORY,
  ICatalogRepository,
} from 'src/core/database/interfaces/catalog.repository.interface';
import {
  I_SCHEDULE_REPOSITORY,
  IScheduleRepository,
} from 'src/core/database/interfaces/schedule.repository.interface';
import { CreateRoomDto } from './dto/create-room.dto';
import { FilterRoomDto } from './dto/filter-room.dto';
import { UpdateRoomDto } from './dto/update-room.dto';
import { buildPagination } from 'src/common/utils/pagination.util';

@Injectable()
export class AdminRoomsService {
  constructor(
    @Inject(I_CATALOG_REPOSITORY)
    private readonly catalogRepository: ICatalogRepository,
    @Inject(I_SCHEDULE_REPOSITORY)
    private readonly scheduleRepository: IScheduleRepository,
  ) {}

  async findAll(filter: FilterRoomDto) {
    const { search, isActive, page = 1, limit = 20 } = filter;

    const parsedIsActive =
      isActive !== undefined
        ? String(isActive) === 'true'
          ? true
          : String(isActive) === 'false'
            ? false
            : undefined
        : undefined;

    const [rooms, total] = await this.catalogRepository.findAdminRoomsPage(
      { search, isActive: parsedIsActive },
      page,
      limit,
    );

    return {
      rooms,
      pagination: buildPagination(total, page, limit),
    };
  }

  async create(dto: CreateRoomDto) {
    const existing = await this.catalogRepository.findRoomByName(dto.name);
    if (existing) {
      throw new ApiException('ROOM.CREATE.NAME_EXISTS');
    }

    const room = await this.catalogRepository.createRoom({
      name: dto.name,
      type: dto.type,
      floor: dto.floor,
      capacity: dto.capacity ?? 1,
      notes: dto.notes,
      isActive: dto.isActive ?? true,
    });

    return room;
  }

  async update(id: string, dto: UpdateRoomDto) {
    const existing = await this.catalogRepository.findAdminRoomDetailById(id);
    if (!existing) {
      throw new ApiException('ROOM.NOT_FOUND');
    }

    if (dto.name && dto.name !== existing.name) {
      const duplicate = await this.catalogRepository.findRoomByName(dto.name);
      if (duplicate) {
        throw new ApiException('ROOM.CREATE.NAME_EXISTS');
      }
    }

    const updated = await this.catalogRepository.updateRoom(id, {
      ...(dto.name !== undefined && { name: dto.name }),
      ...(dto.type !== undefined && { type: dto.type }),
      ...(dto.floor !== undefined && { floor: dto.floor }),
      ...(dto.capacity !== undefined && { capacity: dto.capacity }),
      ...(dto.notes !== undefined && { notes: dto.notes }),
      ...(dto.isActive !== undefined && { isActive: dto.isActive }),
    });

    return updated;
  }

  async remove(id: string) {
    const room = await this.catalogRepository.findAdminRoomDetailById(id);
    if (!room) {
      throw new ApiException('ROOM.NOT_FOUND');
    }

    // Block delete if room has upcoming/active schedule slots
    const now = new Date();
    const activeSlots =
      await this.scheduleRepository.countActiveScheduleSlotsForRoom(id, now);

    if (activeSlots > 0) {
      throw new ApiException('ROOM.DELETE.HAS_ACTIVE_SLOTS', {
        count: activeSlots,
      });
    }

    const updated = await this.catalogRepository.updateRoom(id, {
      isActive: false,
    });

    return updated;
  }
}
