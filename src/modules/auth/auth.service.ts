import { currentLocale, toLocale } from 'src/common/i18n/locale';
import { coded } from 'src/common/exceptions/coded';
import {
  HttpStatus,
  Inject,
  Injectable,
  UnauthorizedException,
  forwardRef,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  AccountType,
  NotificationType,
  StaffRole,
  VerificationType,
} from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { randomInt } from 'crypto';
import { permissionsFor } from 'src/common/permissions/permissions';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import {
  ITokenRepository,
  I_TOKEN_REPOSITORY,
} from 'src/core/database/interfaces/token.repository.interface';
import {
  IUserRepository,
  I_USER_REPOSITORY,
  UserWithProfile,
} from 'src/core/database/interfaces/user.repository.interface';
import { MailService } from 'src/modules/notifications/mail.service';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { ResendOtpDto } from './dto/resend-otp.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { StaffLoginDto } from './dto/staff-login.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import { OtpService } from './services/otp.service';
import { TokenService } from './services/token.service';

interface JwtPayload {
  sub: string;
  email: string | null;
}

/** Compared with when no account matches, so both answers take equally long. */
const NO_ACCOUNT_HASH = bcrypt.hashSync(randomInt(1e12).toString(), 10);

@Injectable()
export class AuthService {
  constructor(
    @Inject(I_USER_REPOSITORY) private readonly userRepository: IUserRepository,
    @Inject(I_TOKEN_REPOSITORY)
    private readonly tokenRepository: ITokenRepository,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly mailService: MailService,
    // Notifications depends on AuthService for socket sign-in
    @Inject(forwardRef(() => NotificationsService))
    private readonly notificationsService: NotificationsService,
    private readonly otpService: OtpService,
    private readonly tokenService: TokenService,
  ) {}

  private createRefreshTokenExpiredException(): ApiException {
    return new ApiException(
      MessageCodes.REFRESH_TOKEN_EXPIRED,
      'Refresh token has expired',
      401,
      'Token refresh failed',
    );
  }

  private createInvalidRefreshTokenException(): ApiException {
    return new ApiException(
      MessageCodes.INVALID_REFRESH_TOKEN,
      'Invalid or expired refresh token',
      401,
      'Token refresh failed',
    );
  }

  /**
   * Register a new patient
   */
  async register(registerDto: RegisterDto) {
    const { email, password, fullName, phone } = registerDto;

    // Check if user already exists
    const existingUser = await this.userRepository.findByEmail(email);

    if (existingUser) {
      throw new ApiException(
        MessageCodes.EMAIL_ALREADY_EXISTS,
        'Email already registered',
        409,
        'Registration failed',
      );
    }

    // Hash password
    const hashedPassword = await this.hashPassword(password);

    // Create user with isActive = false
    const patientCode = `PT-${Date.now().toString().slice(-6)}-${phone ? phone.slice(-4) : randomInt(1000, 9999)}`;
    const user = await this.userRepository.createRegisteredPatient(
      {
        email,
        password: hashedPassword,
        fullName,
        phone,
        isActive: false,
        locale: currentLocale(),
      },
      { patientCode, fullName },
    );

    // Generate OTP code
    const otpCode = await this.otpService.createVerificationCode(
      user.id,
      VerificationType.EMAIL_VERIFICATION,
    );

    // Send verification email
    await this.mailService.sendVerificationEmail(
      email,
      fullName,
      otpCode,
      toLocale(user.locale),
    );

    // Notify admins of new registration
    await this.notificationsService.notifyRole({
      role: StaffRole.RECEPTIONIST,
      type: NotificationType.SYSTEM,
      code: 'PATIENT_REGISTERED',
      params: { patientName: fullName },
      metadata: { userId: user.id },
    });

    return { email };
  }

  /**
   * Verify email with OTP code
   */
  async verifyEmail(verifyEmailDto: VerifyEmailDto) {
    const { email, code } = verifyEmailDto;

    // Find user
    const user = await this.userRepository.findByEmailWithProfile(email);

    if (!user) {
      throw new ApiException(
        MessageCodes.USER_NOT_FOUND,
        'User not found',
        404,
        'Verification failed',
      );
    }

    // Find latest verification code from Redis or Postgres fallback
    const latestCode = await this.otpService.getOrFetchOtpCode(
      user.id,
      VerificationType.EMAIL_VERIFICATION,
    );

    if (!latestCode) {
      throw new ApiException(
        MessageCodes.OTP_NOT_FOUND,
        'No code was requested',
        400,
        'Verification failed',
      );
    }

    if (latestCode.isUsed) {
      throw new ApiException(
        MessageCodes.OTP_USED,
        'The code was already used or replaced',
        400,
        'Verification failed',
      );
    }

    // Check if code is expired
    if (new Date() > latestCode.expiresAt) {
      throw new ApiException(
        MessageCodes.OTP_EXPIRED,
        'The code has expired',
        400,
        'Verification failed',
      );
    }

    if (latestCode.code !== code) {
      const newAttempts = await this.otpService.handleInvalidAttempt(
        user.id,
        VerificationType.EMAIL_VERIFICATION,
        latestCode,
      );

      throw new ApiException(
        MessageCodes.INVALID_OTP,
        `Wrong code, ${5 - newAttempts} attempts left`,
        400,
        'Verification failed',
        { count: 5 - newAttempts },
      );
    }

    // Clear from Redis Cache
    await this.otpService.markOtpAsUsed(
      user.id,
      VerificationType.EMAIL_VERIFICATION,
    );

    // Mark code as used and activate user inside a transaction hidden in the repository
    await this.userRepository.verifyEmailTransaction(user.id, latestCode.id);

    // Send welcome email
    await this.mailService.sendWelcomeEmail(
      email,
      user.fullName,
      toLocale(user.locale),
    );

    // Generate tokens
    const tokens = await this.tokenService.generateTokenPair(user);

    return { user: this.toProfile({ ...user, isActive: true }), ...tokens };
  }

  /**
   * Resend OTP code
   */
  async resendOtp(resendOtpDto: ResendOtpDto) {
    const { email } = resendOtpDto;

    const user = await this.userRepository.findByEmail(email);

    if (!user) {
      throw new ApiException(
        MessageCodes.USER_NOT_FOUND,
        'User not found',
        404,
        'Resend OTP failed',
      );
    }

    if (user.isActive) {
      throw new ApiException(
        'AUTH.VERIFY.ALREADY_VERIFIED',
        'Account is already verified',
        400,
        'Resend OTP failed',
      );
    }

    // Generate new OTP code
    const otpCode = await this.otpService.createVerificationCode(
      user.id,
      VerificationType.EMAIL_VERIFICATION,
    );

    // Send verification email
    await this.mailService.sendVerificationEmail(
      email,
      user.fullName,
      otpCode,
      toLocale(user.locale),
    );

    return { email };
  }

  /**
   * Request password reset OTP
   */
  async forgotPassword(forgotPasswordDto: ForgotPasswordDto) {
    const { email } = forgotPasswordDto;

    const user = await this.userRepository.findByEmail(email);

    // Staff get a new password from the clinic owner instead
    if (user?.accountType !== AccountType.PATIENT) {
      // Don't throw error to prevent email enumeration, just return success
      return { email };
    }

    // Generate password reset OTP code using the correct VerificationType
    const otpCode = await this.otpService.createVerificationCode(
      user.id,
      VerificationType.PASSWORD_RESET,
    );

    await this.mailService.sendPasswordResetEmail(
      email,
      user.fullName,
      otpCode,
      toLocale(user.locale),
    );

    return { email };
  }

  /**
   * Verify the password-reset OTP (Step 2 of forgot-password flow)
   * Does NOT mark the code as used — that happens in resetPassword().
   */
  async verifyResetOtp(dto: VerifyOtpDto) {
    const { email, code } = dto;

    const user = await this.userRepository.findByEmail(email);

    if (!user) {
      throw new ApiException(
        MessageCodes.USER_NOT_FOUND,
        'User not found',
        404,
        'OTP verification failed',
      );
    }

    const latestCode = await this.otpService.getOrFetchOtpCode(
      user.id,
      VerificationType.PASSWORD_RESET,
    );

    if (!latestCode) {
      throw new ApiException(
        MessageCodes.OTP_NOT_FOUND,
        'No code was requested',
        400,
        'OTP verification failed',
      );
    }

    if (latestCode.isUsed) {
      throw new ApiException(
        MessageCodes.OTP_USED,
        'The code was already used or replaced',
        400,
        'OTP verification failed',
      );
    }

    // Check if code is expired
    if (new Date() > latestCode.expiresAt) {
      throw new ApiException(
        MessageCodes.OTP_EXPIRED,
        'The code has expired',
        400,
        'OTP verification failed',
      );
    }

    if (latestCode.code !== code) {
      const newAttempts = await this.otpService.handleInvalidAttempt(
        user.id,
        VerificationType.PASSWORD_RESET,
        latestCode,
      );

      throw new ApiException(
        MessageCodes.INVALID_OTP,
        `Wrong code, ${5 - newAttempts} attempts left`,
        400,
        'OTP verification failed',
        { count: 5 - newAttempts },
      );
    }

    return { email };
  }

  /**
   * Reset password using verified OTP (Step 3 of forgot-password flow)
   * Re-validates the OTP, marks it as used and updates the password atomically.
   */
  async resetPassword(dto: ResetPasswordDto) {
    const { email, code, newPassword } = dto;

    const user = await this.userRepository.findByEmail(email);

    if (!user) {
      throw new ApiException(
        MessageCodes.USER_NOT_FOUND,
        'User not found',
        404,
        'Password reset failed',
      );
    }

    const latestCode = await this.otpService.getOrFetchOtpCode(
      user.id,
      VerificationType.PASSWORD_RESET,
    );

    if (!latestCode) {
      throw new ApiException(
        MessageCodes.OTP_NOT_FOUND,
        'No code was requested',
        400,
        'Password reset failed',
      );
    }

    if (latestCode.isUsed) {
      throw new ApiException(
        MessageCodes.OTP_USED,
        'The code was already used or replaced',
        400,
        'Password reset failed',
      );
    }

    if (new Date() > latestCode.expiresAt) {
      throw new ApiException(
        MessageCodes.OTP_EXPIRED,
        'The code has expired',
        400,
        'Password reset failed',
      );
    }

    if (latestCode.code !== code) {
      const newAttempts = await this.otpService.handleInvalidAttempt(
        user.id,
        VerificationType.PASSWORD_RESET,
        latestCode,
      );

      throw new ApiException(
        MessageCodes.INVALID_OTP,
        `Wrong code, ${5 - newAttempts} attempts left`,
        400,
        'Password reset failed',
        { count: 5 - newAttempts },
      );
    }

    const hashedPassword = await this.hashPassword(newPassword);

    // Clear from Redis Cache
    await this.otpService.markOtpAsUsed(
      user.id,
      VerificationType.PASSWORD_RESET,
    );

    // Mark code as used and update the password in one atomic transaction
    await this.userRepository.resetPasswordTransaction(
      user.id,
      latestCode.id,
      hashedPassword,
    );
    // Whoever knew the old password is signed out everywhere
    await this.tokenRepository.revokeAllForUser(user.id);

    return { email };
  }

  /** Patients sign in with their email. */
  login({ email, password }: LoginDto) {
    return this.signIn(AccountType.PATIENT, email, password);
  }

  /** Staff sign in with the username the clinic gave them. */
  staffLogin({ username, password }: StaffLoginDto) {
    return this.signIn(AccountType.STAFF, username, password);
  }

  private async signIn(
    accountType: AccountType,
    name: string,
    password: string,
  ) {
    const user = await this.userRepository.findForLogin(accountType, name);

    if (user && !(await this.userRepository.takeLoginAttempt(user.id))) {
      throw new ApiException(
        MessageCodes.ACCOUNT_LOCKED,
        'Too many wrong passwords. Try again in 15 minutes.',
        HttpStatus.LOCKED,
        'Login failed',
        { minutes: 15 },
      );
    }

    const isPasswordValid = await this.comparePasswords(
      password,
      user?.password ?? NO_ACCOUNT_HASH,
    );
    if (!user || !isPasswordValid) {
      throw new ApiException(
        MessageCodes.INVALID_CREDENTIALS,
        'Wrong name or password',
        401,
        'Login failed',
      );
    }
    await this.userRepository.clearLoginAttempts(user.id);

    // Only somebody who knows the password learns the state of the account
    if (!user.isVerified) {
      throw new ApiException(
        MessageCodes.ACCOUNT_NOT_VERIFIED,
        'Please verify your email first',
        401,
        'Login failed',
      );
    }
    if (!user.isActive) {
      throw new ApiException(
        MessageCodes.ACCOUNT_INACTIVE,
        'Account is inactive',
        401,
        'Login failed',
      );
    }

    const tokens = await this.tokenService.generateTokenPair(user);
    return { user: this.toProfile(user), ...tokens };
  }

  /**
   * Refresh access token using refresh token
   */
  async refreshToken(refreshToken: string | undefined) {
    if (!refreshToken) throw this.createInvalidRefreshTokenException();

    try {
      this.jwtService.verify<JwtPayload>(refreshToken, {
        secret: this.configService.getOrThrow<string>('JWT_REFRESH_SECRET'),
      });
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'TokenExpiredError') {
        throw this.createRefreshTokenExpiredException();
      }
      throw this.createInvalidRefreshTokenException();
    }

    // Check if refresh token exists in database and not revoked
    const storedToken =
      await this.tokenRepository.findByTokenWithUser(refreshToken);

    if (!storedToken || storedToken.isRevoked) {
      throw this.createInvalidRefreshTokenException();
    }

    // Check if token is expired
    if (new Date() > storedToken.expiresAt) {
      throw this.createRefreshTokenExpiredException();
    }

    // Check if user account is still active and not soft-deleted
    if (
      !storedToken.user ||
      !storedToken.user.isActive ||
      storedToken.user.deletedAt
    ) {
      await this.tokenRepository.revokeToken(refreshToken);
      throw new ApiException(
        MessageCodes.ACCOUNT_INACTIVE,
        'Account is deactivated',
        401,
        'Token refresh failed',
      );
    }

    // A token works once: of two requests at the same time, one is refused
    if (!(await this.tokenRepository.revokeToken(refreshToken))) {
      throw this.createInvalidRefreshTokenException();
    }

    return this.tokenService.generateTokenPair(storedToken.user);
  }

  /**
   * Logout - revoke refresh token
   */
  async logout(refreshToken: string | undefined) {
    if (refreshToken) await this.tokenRepository.revokeToken(refreshToken);

    return null;
  }

  /**
   * Validate user (used by JWT strategy)
   */
  async validateUser(userId: string): Promise<UserWithProfile> {
    const user = await this.userRepository.findByIdWithProfile(userId);

    if (!user) {
      throw new UnauthorizedException(
        coded('USER.NOT_FOUND', 'User not found'),
      );
    }

    if (!user.isActive) {
      throw new UnauthorizedException(
        coded('AUTH.LOGIN.ACCOUNT_INACTIVE', 'Account is deactivated'),
      );
    }

    return user;
  }

  /**
   * Verify access token (used by websockets)
   */
  async verifyAccessToken(token: string): Promise<JwtPayload> {
    try {
      const payload = await this.jwtService.verifyAsync<JwtPayload>(token, {
        secret: this.configService.getOrThrow<string>('JWT_SECRET'),
      });
      return payload;
    } catch {
      throw new UnauthorizedException(
        coded('AUTH.REFRESH.INVALID_TOKEN', 'Invalid token'),
      );
    }
  }

  /** The signed-in person, as guards, services and sockets see them. */
  async getAuthUser(userId: string): Promise<AuthUser> {
    const user = await this.validateUser(userId);
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      accountType: user.accountType,
      roles: user.roles,
      permissions: permissionsFor(user.accountType, user.roles),
      isPasswordTemp: user.isPasswordTemp,
    };
  }

  /**
   * Get current user profile
   */
  async getProfile(userId: string) {
    return this.toProfile(await this.validateUser(userId));
  }

  /** What the interface needs about the signed-in person. */
  private toProfile(user: UserWithProfile) {
    return {
      id: user.id,
      email: user.email,
      username: user.username,
      fullName: user.fullName,
      phone: user.phone,
      /** Patients of before Phase 8 still have to confirm their number. */
      phoneConfirmed: user.loginPhone !== null,
      avatar: user.avatar,
      locale: user.locale,
      accountType: user.accountType,
      roles: user.roles,
      permissions: permissionsFor(user.accountType, user.roles),
      isActive: user.isActive,
      isPasswordTemp: user.isPasswordTemp,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      patientProfile: user.patientProfile && {
        id: user.patientProfile.id,
        patientCode: user.patientProfile.patientCode,
      },
    };
  }

  /**
   * Hash password
   */
  private async hashPassword(password: string): Promise<string> {
    const saltRounds = 10;
    return bcrypt.hash(password, saltRounds);
  }

  /**
   * Compare passwords
   */
  private async comparePasswords(
    plainPassword: string,
    hashedPassword: string,
  ): Promise<boolean> {
    return bcrypt.compare(plainPassword, hashedPassword);
  }
}
