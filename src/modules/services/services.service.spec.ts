import { Test, TestingModule } from '@nestjs/testing';
import { ServicesService } from './services.service';
import { I_CATALOG_REPOSITORY } from 'src/core/database/interfaces/catalog.repository.interface';
import { RedisService } from 'src/core/redis/redis.service';
import { ApiException } from 'src/common/exceptions/api.exception';
import { MessageCodes } from 'src/common/constants/message-codes.const';

describe('ServicesService', () => {
  let service: ServicesService;
  let catalogRepositoryMock: Record<string, jest.Mock>;
  let redisServiceMock: Record<string, jest.Mock>;

  beforeEach(async () => {
    catalogRepositoryMock = {
      findCategoryById: jest.fn(),
      findServiceByName: jest.fn(),
      createService: jest.fn(),
      findServicesWithFilters: jest.fn(),
      findServiceDetailById: jest.fn(),
      findServiceById: jest.fn(),
      updateService: jest.fn(),
    };

    redisServiceMock = {
      isReady: jest.fn().mockReturnValue(false),
      delPattern: jest.fn(),
      getJson: jest.fn(),
      setJson: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ServicesService,
        { provide: I_CATALOG_REPOSITORY, useValue: catalogRepositoryMock },
        { provide: RedisService, useValue: redisServiceMock },
      ],
    }).compile();

    service = module.get<ServicesService>(ServicesService);
  });

  describe('findAll', () => {
    const filters = { search: 'Test' };
    const mockServices = [{ id: '1', name: 'Test Service' }];

    it('should return cached result if cache hit', async () => {
      redisServiceMock.isReady.mockReturnValue(true);
      redisServiceMock.getJson.mockResolvedValue(mockServices);

      const result = await service.findAll(filters);

      expect(redisServiceMock.getJson).toHaveBeenCalledWith(
        `cache:services:list:${JSON.stringify(filters)}`,
      );
      expect(
        catalogRepositoryMock.findServicesWithFilters,
      ).not.toHaveBeenCalled();
      expect(result).toEqual(mockServices);
    });

    it('should query catalogRepository and cache result on cache miss', async () => {
      redisServiceMock.isReady.mockReturnValue(true);
      redisServiceMock.getJson.mockResolvedValue(null);
      catalogRepositoryMock.findServicesWithFilters.mockResolvedValue(
        mockServices,
      );

      const result = await service.findAll(filters);

      expect(
        catalogRepositoryMock.findServicesWithFilters,
      ).toHaveBeenCalledWith(filters);
      expect(redisServiceMock.setJson).toHaveBeenCalledWith(
        `cache:services:list:${JSON.stringify(filters)}`,
        mockServices,
        43200,
      );
      expect(result).toEqual(mockServices);
    });

    it('should fall back to repository directly if Redis is not ready', async () => {
      redisServiceMock.isReady.mockReturnValue(false);
      catalogRepositoryMock.findServicesWithFilters.mockResolvedValue(
        mockServices,
      );

      const result = await service.findAll(filters);

      expect(redisServiceMock.getJson).not.toHaveBeenCalled();
      expect(
        catalogRepositoryMock.findServicesWithFilters,
      ).toHaveBeenCalledWith(filters);
      expect(result).toEqual(mockServices);
    });
  });

  describe('findOne', () => {
    it('should return service detail if exists', async () => {
      const mockDetail = { id: 'svc-id', name: 'Service Name' };
      catalogRepositoryMock.findServiceDetailById.mockResolvedValue(mockDetail);

      const result = await service.findOne('svc-id');

      expect(catalogRepositoryMock.findServiceDetailById).toHaveBeenCalledWith(
        'svc-id',
      );
      expect(result).toEqual(mockDetail);
    });

    it('should throw ApiException if service not found', async () => {
      catalogRepositoryMock.findServiceDetailById.mockResolvedValue(null);

      await expect(service.findOne('svc-id')).rejects.toThrow(
        new ApiException(
          MessageCodes.SERVICE_NOT_FOUND,
          'Service not found',
          404,
          'Service retrieval failed',
        ),
      );
    });
  });
});
