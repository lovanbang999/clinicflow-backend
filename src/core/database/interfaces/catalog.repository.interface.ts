import { Category, Room, Prisma, PerformerType } from '@prisma/client';
import {
  ServiceDetailResult,
  ServiceWithFiltersResult,
} from '../types/prisma-payload.types';

export { ServiceDetailResult, ServiceWithFiltersResult };

export const I_CATALOG_REPOSITORY = 'ICatalogRepository';

export interface FindCategoriesResult {
  total: number;
  items: Category[];
}

export interface ActiveServiceWithDoctorsResult {
  id: string;
  name: string;
  price: Prisma.Decimal | number;
  durationMinutes: number;
  maxSlotsPerHour: number | null;
  performerType: PerformerType;
  isProcedure: boolean;
  doctorServices: Array<{
    doctorProfile: {
      user: {
        id: string;
      };
    } | null;
  }>;
}

export interface ICatalogRepository {
  // Category methods
  findCategoryById(
    id: string,
    includeServiceCount?: boolean,
  ): Promise<Prisma.CategoryGetPayload<{
    include: { _count: { select: { services: true } } };
  }> | null>;
  findCategoryByCode(code: string): Promise<Category | null>;
  createCategory(data: Prisma.CategoryUncheckedCreateInput): Promise<Category>;
  findCategories(
    where: Prisma.CategoryWhereInput,
    skip: number,
    take: number,
  ): Promise<FindCategoriesResult>;
  updateCategory(
    id: string,
    data: Prisma.CategoryUncheckedUpdateInput,
  ): Promise<Category>;
  deleteCategory(id: string): Promise<Category>;

  // Service methods
  countServicesByCategory(categoryId: string): Promise<number>;
  findServiceById(
    id: string,
  ): Promise<Prisma.ServiceGetPayload<{ include: { category: true } }> | null>;
  findActiveServicesWithDoctors(
    serviceIds: string[],
  ): Promise<ActiveServiceWithDoctorsResult[]>;

  findServicesWithFilters(filters: {
    isActive?: boolean;
    search?: string;
    category?: string;
    categoryType?: 'EXAMINATION' | 'LAB';
    performedBy?: 'TECHNICIAN' | 'DOCTOR';
  }): Promise<ServiceWithFiltersResult[]>;
  createRoom(data: Prisma.RoomUncheckedCreateInput): Promise<Room>;
  updateRoom(id: string, data: Prisma.RoomUncheckedUpdateInput): Promise<Room>;
  findAdminRoomsPage(
    filters: { search?: string; isActive?: boolean },
    page?: number,
    limit?: number,
  ): Promise<
    [
      Prisma.RoomGetPayload<{
        include: {
          _count: { select: { scheduleSlots: true; doctorProfiles: true } };
        };
      }>[],
      number,
    ]
  >;
  findAdminRoomDetailById(id: string): Promise<Prisma.RoomGetPayload<{
    include: {
      _count: { select: { scheduleSlots: true; doctorProfiles: true } };
    };
  }> | null>;
  findRoomByName(name: string): Promise<Room | null>;
}
