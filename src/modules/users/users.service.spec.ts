import { I_TOKEN_REPOSITORY } from 'src/core/database/interfaces/token.repository.interface';
import { Test, TestingModule } from '@nestjs/testing';
import { I_STAFF_REPOSITORY } from 'src/core/database/interfaces/staff.repository.interface';
import { I_USER_REPOSITORY } from 'src/core/database/interfaces/user.repository.interface';
import { RedisService } from 'src/core/redis/redis.service';
import { UsersService } from './users.service';

describe('UsersService', () => {
  let service: UsersService;
  let mockUserRepository: {
    findByEmail: jest.Mock;
    findByPhone: jest.Mock;
    findPublicDoctors: jest.Mock;
    findById: jest.Mock;
    update: jest.Mock;
  };
  let mockRedisService: {
    isReady: jest.Mock;
    getJson: jest.Mock;
    setJson: jest.Mock;
    delPattern: jest.Mock;
  };

  beforeEach(async () => {
    mockUserRepository = {
      findByEmail: jest.fn(),
      findByPhone: jest.fn(),
      findPublicDoctors: jest.fn(),
      findById: jest.fn(),
      update: jest.fn(),
    };

    mockRedisService = {
      isReady: jest.fn().mockReturnValue(false),
      getJson: jest.fn(),
      setJson: jest.fn(),
      delPattern: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: I_USER_REPOSITORY,
          useValue: mockUserRepository,
        },
        {
          provide: I_TOKEN_REPOSITORY,
          useValue: { revokeAllForUser: jest.fn() },
        },
        {
          provide: I_STAFF_REPOSITORY,
          useValue: mockUserRepository,
        },
        {
          provide: RedisService,
          useValue: mockRedisService,
        },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  describe('findPublicDoctors', () => {
    it('should read from redis cache if redis is ready and cache hit occurs', async () => {
      mockRedisService.isReady.mockReturnValue(true);
      const mockCachedData = {
        users: [{ id: 'd-1', fullName: 'Dr. Cache' }],
        pagination: {},
      };
      mockRedisService.getJson.mockResolvedValue(mockCachedData);

      const result = await service.findPublicDoctors({ serviceId: 'svc-1' });

      expect(result).toBe(mockCachedData);
      expect(mockUserRepository.findPublicDoctors).not.toHaveBeenCalled();
    });

    it('should query repository and cache it when cache misses', async () => {
      mockRedisService.isReady.mockReturnValue(true);
      mockRedisService.getJson.mockResolvedValue(null);
      const mockDbDoctors = [{ id: 'd-2', fullName: 'Dr. DB' }];
      mockUserRepository.findPublicDoctors.mockResolvedValue([
        mockDbDoctors,
        1,
      ]);

      const result = await service.findPublicDoctors({
        serviceId: 'svc-1',
        page: 1,
        limit: 10,
      });

      expect(result.users).toEqual(mockDbDoctors);
      expect(mockRedisService.setJson).toHaveBeenCalledWith(
        expect.stringContaining('cache:doctors:public:svc-1'),
        expect.any(Object) as unknown,
        7200,
      );
    });
  });
});
