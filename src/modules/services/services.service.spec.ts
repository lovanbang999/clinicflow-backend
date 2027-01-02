import { Test, TestingModule } from '@nestjs/testing';
import { ServicesService } from './services.service';
import { I_CATALOG_REPOSITORY } from 'src/core/database/interfaces/catalog.repository.interface';
import { RedisService } from 'src/core/redis/redis.service';

describe('ServicesService', () => {
  let service: ServicesService;
  let catalogRepositoryMock: Record<string, jest.Mock>;
  let redisServiceMock: Record<string, jest.Mock>;

  beforeEach(async () => {
    catalogRepositoryMock = {
      findCategoryById: jest.fn(),
      findServicesWithFilters: jest.fn(),
      findServiceById: jest.fn(),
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
});
