import { coded } from 'src/common/exceptions/coded';
import { Injectable, BadRequestException, Inject } from '@nestjs/common';
import { UploadService } from 'src/modules/upload/upload.service';
import {
  ICatalogRepository,
  I_CATALOG_REPOSITORY,
  ServiceDetailResult,
  ServiceWithFiltersResult,
} from 'src/core/database/interfaces/catalog.repository.interface';
import {
  IBookingRepository,
  I_BOOKING_REPOSITORY,
} from 'src/core/database/interfaces/booking.repository.interface';
import { CreateServiceDto } from './dto/create-service.dto';
import { UpdateServiceDto } from './dto/update-service.dto';

import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import { RedisService } from 'src/core/redis/redis.service';

@Injectable()
export class ServicesService {
  constructor(
    @Inject(I_CATALOG_REPOSITORY)
    private readonly catalogRepository: ICatalogRepository,
    @Inject(I_BOOKING_REPOSITORY)
    private readonly bookingRepository: IBookingRepository,
    private readonly uploadService: UploadService,
    private readonly redisService: RedisService,
  ) {}

  private async clearServicesCache() {
    if (this.redisService.isReady()) {
      await this.redisService.delPattern('cache:services:list:*');
    }
  }

  /**
   * Create a new service
   */
  async create(createServiceDto: CreateServiceDto) {
    const {
      name,
      description,
      iconUrl,
      durationMinutes,
      price,
      maxSlotsPerHour,
      categoryId,
    } = createServiceDto;

    const category = await this.catalogRepository.findCategoryById(categoryId);
    if (!category) {
      throw new BadRequestException(
        coded('CATEGORY.NOT_FOUND', 'Invalid category ID'),
      );
    }

    // Check for duplicate service name
    const existingService =
      await this.catalogRepository.findServiceByName(name);

    if (existingService) {
      throw new ApiException(
        MessageCodes.SERVICE_NAME_EXISTS,
        'Service with this name already exists',
        409,
        'Service creation failed',
      );
    }

    // Validate business rules
    if (durationMinutes <= 0 || durationMinutes > 120) {
      throw new BadRequestException(
        coded(
          'SERVICE.DURATION_RANGE',
          'Duration must be between 1 and 120 minutes',
          { min: 1, max: 120 },
        ),
      );
    }

    if (maxSlotsPerHour <= 0 || maxSlotsPerHour > 10) {
      throw new BadRequestException(
        coded(
          'SERVICE.SLOTS_RANGE',
          'Max slots per hour must be between 1 and 10',
          { min: 1, max: 10 },
        ),
      );
    }

    if (price < 0) {
      throw new BadRequestException(
        coded('SERVICE.PRICE_NEGATIVE', 'Price must be non-negative'),
      );
    }

    // Create service
    const service = await this.catalogRepository.createService({
      name,
      description,
      iconUrl,
      durationMinutes,
      price,
      maxSlotsPerHour,
      categoryId,
      isActive: true,
      tags: [],
    });

    // Evict cache
    await this.clearServicesCache();

    return service;
  }

  /**
   * Get all services with optional filters
   */
  async findAll(filters?: {
    isActive?: boolean;
    search?: string;
    category?: string;
    categoryType?: 'EXAMINATION' | 'LAB';
    performedBy?: 'TECHNICIAN' | 'DOCTOR';
  }): Promise<ServiceWithFiltersResult[]> {
    const cacheKey = `cache:services:list:${JSON.stringify(filters || {})}`;

    // Try to get from Redis cache first
    if (this.redisService.isReady()) {
      const cached =
        await this.redisService.getJson<ServiceWithFiltersResult[]>(cacheKey);
      if (cached) {
        return cached;
      }
    }

    const services = await this.catalogRepository.findServicesWithFilters(
      filters || {},
    );

    // Save to Redis cache (TTL: 12 hours = 43200 seconds)
    if (this.redisService.isReady()) {
      await this.redisService.setJson(cacheKey, services, 43200);
    }

    return services;
  }

  /**
   * Get service by ID
   */
  async findOne(id: string): Promise<ServiceDetailResult> {
    const service = await this.catalogRepository.findServiceDetailById(id);

    if (!service) {
      throw new ApiException(
        MessageCodes.SERVICE_NOT_FOUND,
        'Service not found',
        404,
        'Service retrieval failed',
      );
    }

    return service;
  }

  /**
   * Update service
   */
  async update(id: string, updateServiceDto: UpdateServiceDto) {
    // Check if service exists
    const existingService = await this.catalogRepository.findServiceById(id);

    if (!existingService) {
      throw new ApiException(
        MessageCodes.SERVICE_NOT_FOUND,
        'Service not found',
        404,
        'Service update failed',
      );
    }

    const {
      name,
      iconUrl,
      durationMinutes,
      price,
      maxSlotsPerHour,
      categoryId,
    } = updateServiceDto;

    if (categoryId) {
      const cat = await this.catalogRepository.findCategoryById(categoryId);
      if (!cat)
        throw new BadRequestException(
          coded('CATEGORY.NOT_FOUND', 'Invalid category ID'),
        );
    }

    // If updating name, check for duplicates
    if (name) {
      const duplicateService = await this.catalogRepository.findServiceByName(
        name,
        id,
      );

      if (duplicateService) {
        throw new ApiException(
          MessageCodes.SERVICE_NAME_EXISTS,
          'Service with this name already exists',
          409,
          'Service update failed',
        );
      }
    }

    // If updating icon, delete old icon
    if (
      iconUrl &&
      existingService.iconUrl &&
      iconUrl !== existingService.iconUrl
    ) {
      await this.uploadService.deleteIcon(existingService.iconUrl);
    }

    // Validate business rules if provided
    if (durationMinutes !== undefined) {
      if (durationMinutes <= 0 || durationMinutes > 120) {
        throw new BadRequestException(
          coded(
            'SERVICE.DURATION_RANGE',
            'Duration must be between 1 and 120 minutes',
            { min: 1, max: 120 },
          ),
        );
      }
    }

    if (maxSlotsPerHour !== undefined) {
      if (maxSlotsPerHour <= 0 || maxSlotsPerHour > 10) {
        throw new BadRequestException(
          coded(
            'SERVICE.SLOTS_RANGE',
            'Max slots per hour must be between 1 and 10',
            { min: 1, max: 10 },
          ),
        );
      }
    }

    if (price !== undefined && price < 0) {
      throw new BadRequestException(
        coded('SERVICE.PRICE_NEGATIVE', 'Price must be non-negative'),
      );
    }

    // Update service
    const updatedService = await this.catalogRepository.updateService(
      id,
      updateServiceDto,
    );

    // Evict cache
    await this.clearServicesCache();

    return updatedService;
  }

  /**
   * Soft delete service
   */
  async remove(id: string) {
    // Check if service exists
    const service = await this.catalogRepository.findServiceById(id);

    if (!service) {
      throw new ApiException(
        MessageCodes.SERVICE_NOT_FOUND,
        'Service not found',
        404,
        'Service deletion failed',
      );
    }

    // Check if service is being used in any active bookings
    const activeBookings = await this.bookingRepository.countBookingsByService(
      id,
      ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'IN_PROGRESS'],
    );

    if (activeBookings > 0) {
      throw new ApiException(
        MessageCodes.SERVICE_HAS_ACTIVE_BOOKINGS,
        'Cannot delete service with active bookings',
        400,
        'Service deletion failed',
      );
    }

    // Delete icon if exists
    if (service.iconUrl) {
      await this.uploadService.deleteIcon(service.iconUrl);
    }

    // Soft delete
    const deletedService = await this.catalogRepository.updateService(id, {
      isActive: false,
    });

    // Evict cache
    await this.clearServicesCache();

    return deletedService;
  }

  /**
   * Restore soft-deleted service
   */
  async restore(id: string) {
    const service = await this.catalogRepository.findServiceById(id);

    if (!service) {
      throw new ApiException(
        MessageCodes.SERVICE_NOT_FOUND,
        'Service not found',
        404,
        'Service restore failed',
      );
    }

    if (service.isActive) {
      throw new BadRequestException(
        coded('SERVICE.ALREADY_ACTIVE', 'Service is already active'),
      );
    }

    const restoredService = await this.catalogRepository.updateService(id, {
      isActive: true,
    });

    // Evict cache
    await this.clearServicesCache();

    return restoredService;
  }

  /**
   * Get service statistics
   */
  async getStatistics(serviceId: string) {
    const service = await this.catalogRepository.findServiceById(serviceId);

    if (!service) {
      throw new ApiException(
        MessageCodes.SERVICE_NOT_FOUND,
        'Service not found',
        404,
        'Statistics retrieval failed',
      );
    }

    const [totalBookings, completedBookings, cancelledBookings] =
      await Promise.all([
        this.bookingRepository.countBookingsByService(serviceId),
        this.bookingRepository.countBookingsByService(serviceId, ['COMPLETED']),
        this.bookingRepository.countBookingsByService(serviceId, ['CANCELLED']),
      ]);

    return {
      service: {
        id: service.id,
        name: service.name,
      },
      statistics: {
        totalBookings,
        completedBookings,
        cancelledBookings,
        completionRate:
          totalBookings > 0
            ? Math.round((completedBookings / totalBookings) * 100)
            : 0,
      },
    };
  }
}
