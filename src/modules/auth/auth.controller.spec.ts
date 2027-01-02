import type { Request } from 'express';
import { Test, TestingModule } from '@nestjs/testing';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { UnauthorizedException } from '@nestjs/common';
import { LoginDto } from './dto/login.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';

describe('AuthController', () => {
  let controller: AuthController;
  let serviceMock: Record<string, jest.Mock>;
  const res = { cookie: jest.fn(), clearCookie: jest.fn() };
  const req = {
    headers: { cookie: 'lang=vi; sclinic_refresh=old-refresh' },
  } as Request;
  const tokens = { accessToken: 'access', refreshToken: 'refresh' };

  /** No script may see the refresh token, so it is never in the answer. */
  function expectOnlyCookie(result: unknown) {
    expect(result).toEqual({ accessToken: 'access' });
    expect(res.cookie).toHaveBeenCalledWith(
      'sclinic_refresh',
      'refresh',
      expect.objectContaining({ httpOnly: true, sameSite: 'lax' }),
    );
  }

  beforeEach(async () => {
    jest.clearAllMocks();
    serviceMock = {
      register: jest.fn(),
      forgotPassword: jest.fn(),
      verifyResetOtp: jest.fn(),
      resetPassword: jest.fn(),
      login: jest.fn(),
      staffLogin: jest.fn(),
      refreshToken: jest.fn(),
      logout: jest.fn(),
      getProfile: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        {
          provide: AuthService,
          useValue: serviceMock,
        },
      ],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  it('forgotPassword should delegate to AuthService.forgotPassword', async () => {
    const dto: ForgotPasswordDto = { email: 'test@example.com' };
    serviceMock.forgotPassword.mockResolvedValue({ message: 'OTP Sent' });
    const result = await controller.forgotPassword(dto);
    expect(result).toEqual({ message: 'OTP Sent' });
    expect(serviceMock.forgotPassword).toHaveBeenCalledWith(dto);
  });

  it('verifyResetOtp should delegate to AuthService.verifyResetOtp', async () => {
    const dto: VerifyOtpDto = { email: 'test@example.com', code: '123456' };
    serviceMock.verifyResetOtp.mockResolvedValue({ message: 'Valid OTP' });
    const result = await controller.verifyResetOtp(dto);
    expect(result).toEqual({ message: 'Valid OTP' });
    expect(serviceMock.verifyResetOtp).toHaveBeenCalledWith(dto);
  });

  it('resetPassword should delegate to AuthService.resetPassword', async () => {
    const dto: ResetPasswordDto = {
      email: 'test@example.com',
      code: '123456',
      newPassword: 'newPassword123',
    };
    serviceMock.resetPassword.mockResolvedValue({ message: 'Reset done' });
    const result = await controller.resetPassword(dto);
    expect(result).toEqual({ message: 'Reset done' });
    expect(serviceMock.resetPassword).toHaveBeenCalledWith(dto);
  });

  it('login should delegate to AuthService.login', async () => {
    const dto: LoginDto = {
      email: 'test@example.com',
      password: 'password123',
    };
    serviceMock.login.mockResolvedValue(tokens);
    const result = await controller.login(dto, res as never);
    expectOnlyCookie(result);
    expect(serviceMock.login).toHaveBeenCalledWith(dto);
  });

  it('refreshToken reads the cookie and replaces it', async () => {
    serviceMock.refreshToken.mockResolvedValue(tokens);
    expectOnlyCookie(await controller.refreshToken(req, res as never));
    expect(serviceMock.refreshToken).toHaveBeenCalledWith('old-refresh');
  });

  it('logout ends the session and clears the cookie', async () => {
    serviceMock.logout.mockResolvedValue(null);
    await controller.logout(req, res as never);
    expect(serviceMock.logout).toHaveBeenCalledWith('old-refresh');
    expect(res.clearCookie).toHaveBeenCalledWith(
      'sclinic_refresh',
      expect.objectContaining({ path: '/api/auth' }),
    );
  });

  it('staffLogin uses the staff sign-in', async () => {
    const dto = { username: 'an.nv', password: 'x' };
    serviceMock.staffLogin.mockResolvedValue(tokens);
    expectOnlyCookie(await controller.staffLogin(dto, res as never));
    expect(serviceMock.staffLogin).toHaveBeenCalledWith(dto);
  });

  it('getProfile should delegate to AuthService.getProfile using current user id', async () => {
    serviceMock.getProfile.mockResolvedValue({
      id: 'u-1',
      email: 'test@example.com',
    });
    const result = await controller.getProfile('u-1');
    expect(result).toEqual({ id: 'u-1', email: 'test@example.com' });
    expect(serviceMock.getProfile).toHaveBeenCalledWith('u-1');
  });

  it('should propagate UnauthorizedException from login service', async () => {
    const dto: LoginDto = { email: 'test@example.com', password: 'wrong' };
    serviceMock.login.mockRejectedValue(
      new UnauthorizedException('Invalid credentials'),
    );
    await expect(controller.login(dto, res as never)).rejects.toThrow(
      UnauthorizedException,
    );
  });
});
