import { Injectable } from '@nestjs/common';
import {
  ICatalogRepository,
  FindCategoriesResult,
  ServiceWithFiltersResult,
  ActiveServiceWithDoctorsResult,
} from '../interfaces/catalog.repository.interface';
import { PrismaService } from '../prisma/prisma.service';
import { Category, Prisma, Room } from '@prisma/client';
import { getSkip } from 'src/common/utils/pagination.util';
import { containsText, matchesSearch } from 'src/common/utils/search-text.util';

@Injectable()
export class PrismaCatalogRepository implements ICatalogRepository {
  constructor(private readonly prisma: PrismaService) {}

  // Category methods
  async findCategoryById(
    id: string,
    includeServiceCount = false,
  ): Promise<Prisma.CategoryGetPayload<{
    include: { _count: { select: { services: true } } };
  }> | null> {
    return this.prisma.category.findUnique({
      where: { id },
      include: includeServiceCount
        ? { _count: { select: { services: true } } }
        : undefined,
    }) as unknown as Promise<Prisma.CategoryGetPayload<{
      include: { _count: { select: { services: true } } };
    }> | null>;
  }

  async findCategoryByCode(code: string): Promise<Category | null> {
    return this.prisma.category.findUnique({ where: { code } });
  }

  async createCategory(
    data: Prisma.CategoryUncheckedCreateInput,
  ): Promise<Category> {
    return this.prisma.category.create({ data });
  }

  async findCategories(
    where: Prisma.CategoryWhereInput,
    skip: number,
    take: number,
  ): Promise<FindCategoriesResult> {
    const [total, items] = await Promise.all([
      this.prisma.category.count({ where }),
      this.prisma.category.findMany({
        where,
        orderBy: { name: 'asc' },
        skip,
        take,
      }),
    ]);
    return { total, items };
  }

  async updateCategory(
    id: string,
    data: Prisma.CategoryUncheckedUpdateInput,
  ): Promise<Category> {
    return this.prisma.category.update({ where: { id }, data });
  }

  async deleteCategory(id: string): Promise<Category> {
    return this.prisma.category.delete({ where: { id } });
  }

  // Service methods
  async countServicesByCategory(categoryId: string): Promise<number> {
    return this.prisma.service.count({ where: { categoryId } });
  }

  async findServiceById(
    id: string,
  ): Promise<Prisma.ServiceGetPayload<{ include: { category: true } }> | null> {
    return this.prisma.service.findUnique({
      where: { id },
      include: { category: true },
    });
  }

  async findActiveServicesWithDoctors(
    serviceIds: string[],
  ): Promise<ActiveServiceWithDoctorsResult[]> {
    return (await this.prisma.service.findMany({
      where: { id: { in: serviceIds }, isActive: true },
      include: {
        doctorServices: {
          include: {
            doctorProfile: { include: { user: { select: { id: true } } } },
          },
          take: 1,
        },
      },
    })) as unknown as ActiveServiceWithDoctorsResult[];
  }

  async findServicesWithFilters(filters: {
    isActive?: boolean;
    search?: string;
    category?: string;
    categoryType?: 'EXAMINATION' | 'LAB';
    performedBy?: 'TECHNICIAN' | 'DOCTOR';
  }): Promise<ServiceWithFiltersResult[]> {
    const where: Prisma.ServiceWhereInput = {};

    if (filters?.category && filters.category !== 'all') {
      where.categoryId = filters.category;
    }

    if (filters?.categoryType) {
      where.category = {
        type: filters.categoryType,
      };
    }

    if (filters?.performedBy) {
      where.performerType = filters.performedBy;
    }

    if (filters?.isActive !== undefined) {
      where.isActive = filters.isActive;
    }

    if (filters?.search) {
      where.OR = [
        matchesSearch(filters.search),
        { description: containsText(filters.search) },
      ];
    }

    return this.prisma.service.findMany({
      where,
      include: {
        category: true,
        doctorServices: {
          include: {
            doctorProfile: {
              include: { user: { select: { id: true, fullName: true } } },
            },
          },
        },
      },
      orderBy: { name: 'asc' },
    }) as unknown as Promise<ServiceWithFiltersResult[]>;
  }

  async createRoom(data: Prisma.RoomUncheckedCreateInput): Promise<Room> {
    return this.prisma.room.create({ data });
  }

  async updateRoom(
    id: string,
    data: Prisma.RoomUncheckedUpdateInput,
  ): Promise<Room> {
    return this.prisma.room.update({ where: { id }, data });
  }

  async findAdminRoomsPage(
    filters: { search?: string; isActive?: boolean },
    page = 1,
    limit = 20,
  ): Promise<
    [
      Prisma.RoomGetPayload<{
        include: {
          _count: { select: { scheduleSlots: true; doctorProfiles: true } };
        };
      }>[],
      number,
    ]
  > {
    const where: Prisma.RoomWhereInput = {};

    if (filters.isActive !== undefined) {
      where.isActive = filters.isActive;
    }

    if (filters.search) {
      where.OR = [
        { name: containsText(filters.search) },
        { notes: containsText(filters.search) },
      ];
    }

    const [rooms, total] = await Promise.all([
      this.prisma.room.findMany({
        where,
        include: {
          _count: { select: { scheduleSlots: true, doctorProfiles: true } },
        },
        skip: getSkip(page, limit),
        take: limit,
        orderBy: { name: 'asc' },
      }),
      this.prisma.room.count({ where }),
    ]);

    return [rooms, total] as [
      Prisma.RoomGetPayload<{
        include: {
          _count: { select: { scheduleSlots: true; doctorProfiles: true } };
        };
      }>[],
      number,
    ];
  }

  async findAdminRoomDetailById(id: string): Promise<Prisma.RoomGetPayload<{
    include: {
      _count: { select: { scheduleSlots: true; doctorProfiles: true } };
    };
  }> | null> {
    return this.prisma.room.findUnique({
      where: { id },
      include: {
        _count: { select: { scheduleSlots: true, doctorProfiles: true } },
      },
    }) as unknown as Promise<Prisma.RoomGetPayload<{
      include: {
        _count: { select: { scheduleSlots: true; doctorProfiles: true } };
      };
    }> | null>;
  }

  async findRoomByName(name: string): Promise<Room | null> {
    return this.prisma.room.findFirst({
      where: { name },
    });
  }
}
