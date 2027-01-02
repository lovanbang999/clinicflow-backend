import { toLocale } from 'src/common/i18n/locale';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AccountType, VerificationType, User } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { randomInt } from 'crypto';
import { permissionsFor } from 'src/common/permissions/permissions';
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
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { LoginDto } from './dto/login.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { StaffLoginDto } from './dto/staff-login.dto';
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
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @Inject(I_USER_REPOSITORY) private readonly userRepository: IUserRepository,
    @Inject(I_TOKEN_REPOSITORY)
    private readonly tokenRepository: ITokenRepository,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly mailService: MailService,
    private readonly otpService: OtpService,
    private readonly tokenService: TokenService,
  ) {}

  private createRefreshTokenExpiredException(): ApiException {
    return new ApiException('AUTH.REFRESH.TOKEN_EXPIRED');
  }

  private createInvalidRefreshTokenException(): ApiException {
    return new ApiException('AUTH.REFRESH.INVALID_TOKEN');
  }

  /**
   * Whether the email has an account is nobody else's business: the answer is
   * the same, and as quick, in every case. The code is made and sent afterwards.
   */
  async forgotPassword({ email }: ForgotPasswordDto) {
    const user = await this.userRepository.findByEmail(email);

    // Staff get a new password from the clinic owner instead
    if (user?.accountType === AccountType.PATIENT) {
      void this.sendResetCode(user, email).catch((error: unknown) =>
        this.logger.warn(
          `No reset code for user ${user.id}: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
    }
    return { email };
  }

  private async sendResetCode(user: User, email: string): Promise<void> {
    const code = await this.otpService.createVerificationCode(
      user.id,
      VerificationType.PASSWORD_RESET,
    );
    await this.mailService.sendPasswordResetEmail(
      email,
      user.fullName,
      code,
      toLocale(user.locale),
    );
  }

  /** Step 2 of a forgotten password. The code stays valid for step 3. */
  async verifyResetOtp({ email, code }: VerifyOtpDto) {
    await this.checkResetCode(email, code);
    return { email };
  }

  /** Step 3 of a forgotten password: checks the code again and uses it up. */
  async resetPassword({ email, code, newPassword }: ResetPasswordDto) {
    const { userId, codeId } = await this.checkResetCode(email, code);
    const hashedPassword = await this.hashPassword(newPassword);

    await this.otpService.markOtpAsUsed(
      userId,
      VerificationType.PASSWORD_RESET,
    );
    await this.userRepository.resetPasswordTransaction(
      userId,
      codeId,
      hashedPassword,
    );
    // Whoever knew the old password is signed out everywhere
    await this.tokenRepository.revokeAllForUser(userId);

    return { email };
  }

  /** One refusal for every reason: a different one would tell who has an account. */
  private async checkResetCode(email: string, code: string) {
    const user = await this.userRepository.findByEmail(email);
    const latest =
      user &&
      (await this.otpService.getOrFetchOtpCode(
        user.id,
        VerificationType.PASSWORD_RESET,
      ));

    if (latest && !latest.isUsed && new Date() <= latest.expiresAt) {
      if (latest.code === code) return { userId: user.id, codeId: latest.id };
      await this.otpService.countWrongTry(
        user.id,
        VerificationType.PASSWORD_RESET,
        latest,
      );
    }
    throw new ApiException('AUTH.VERIFY.INVALID_OTP');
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
      throw new ApiException('AUTH.LOGIN.LOCKED', { minutes: 15 });
    }

    const isPasswordValid = await this.comparePasswords(
      password,
      user?.password ?? NO_ACCOUNT_HASH,
    );
    if (!user || !isPasswordValid) {
      throw new ApiException('AUTH.LOGIN.INVALID_CREDENTIALS');
    }
    await this.userRepository.clearLoginAttempts(user.id);

    // Only somebody who knows the password learns the state of the account
    if (!user.isVerified) {
      throw new ApiException('AUTH.LOGIN.NOT_VERIFIED');
    }
    if (!user.isActive) {
      throw new ApiException('AUTH.LOGIN.ACCOUNT_INACTIVE');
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
      throw new ApiException('AUTH.LOGIN.ACCOUNT_INACTIVE');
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
      throw new ApiException('AUTH.REFRESH.INVALID_TOKEN');
    }

    if (!user.isActive) {
      throw new ApiException('AUTH.LOGIN.ACCOUNT_INACTIVE');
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
      throw new ApiException('AUTH.REFRESH.INVALID_TOKEN');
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
