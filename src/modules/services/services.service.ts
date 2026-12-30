import { Injectable, Inject } from '@nestjs/common';
import {
  ICatalogRepository,
  I_CATALOG_REPOSITORY,
  ServiceDetailResult,
  ServiceWithFiltersResult,
} from 'src/core/database/interfaces/catalog.repository.interface';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import { RedisService } from 'src/core/redis/redis.service';

@Injectable()
export class ServicesService {
  constructor(
    @Inject(I_CATALOG_REPOSITORY)
    private readonly catalogRepository: ICatalogRepository,
    private readonly redisService: RedisService,
  ) {}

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
}
