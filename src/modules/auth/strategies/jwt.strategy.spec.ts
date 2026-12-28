import type { Request } from 'express';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtStrategy } from './jwt.strategy';
import { ConfigService } from '@nestjs/config';
import { AuthService } from '../auth.service';
import { UnauthorizedException } from '@nestjs/common';

describe('JwtStrategy', () => {
  let strategy: JwtStrategy;
  let authServiceMock: Record<string, jest.Mock>;
  let configServiceMock: Record<string, jest.Mock>;

  beforeEach(async () => {
    authServiceMock = {
      getAuthUser: jest.fn(),
    };
    configServiceMock = {
      getOrThrow: jest.fn().mockReturnValue('mock-secret'),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        JwtStrategy,
        { provide: AuthService, useValue: authServiceMock },
        { provide: ConfigService, useValue: configServiceMock },
      ],
    }).compile();

    strategy = module.get<JwtStrategy>(JwtStrategy);
  });

  it('should be defined', () => {
    expect(strategy).toBeDefined();
  });

  describe('validate', () => {
    const req = { ip: '10.0.0.7', get: () => 'Chrome' } as unknown as Request;

    it('should return the user if validation succeeds', async () => {
      const mockPayload = { sub: 'user-123', email: 'test@clinic.com' };
      const mockUser = {
        id: 'user-123',
        email: 'test@clinic.com',
        roles: ['DOCTOR'],
      };
      authServiceMock.getAuthUser.mockResolvedValue(mockUser);

      const result = await strategy.validate(req, mockPayload);

      expect(authServiceMock.getAuthUser).toHaveBeenCalledWith('user-123');
      expect(result).toEqual({
        ...mockUser,
        ip: '10.0.0.7',
        userAgent: 'Chrome',
      });
    });

    it('should throw UnauthorizedException if user does not exist or is inactive', async () => {
      const mockPayload = { sub: 'user-123', email: 'test@clinic.com' };
      authServiceMock.getAuthUser.mockRejectedValue(
        new UnauthorizedException(),
      );

      await expect(strategy.validate(req, mockPayload)).rejects.toThrow(
        UnauthorizedException,
      );
      expect(authServiceMock.getAuthUser).toHaveBeenCalledWith('user-123');
    });
  });
});
