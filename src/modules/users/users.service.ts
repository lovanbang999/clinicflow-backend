import type { Locale } from 'src/common/i18n/locale';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { AccountType, Prisma, StaffRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import { buildPagination } from 'src/common/utils/pagination.util';
import {
  I_STAFF_REPOSITORY,
  IStaffRepository,
} from 'src/core/database/interfaces/staff.repository.interface';
import {
  I_TOKEN_REPOSITORY,
  ITokenRepository,
} from 'src/core/database/interfaces/token.repository.interface';
import {
  I_USER_REPOSITORY,
  IUserRepository,
  PublicDoctorResult,
} from 'src/core/database/interfaces/user.repository.interface';
import { RedisService } from 'src/core/redis/redis.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    @Inject(I_USER_REPOSITORY) private readonly userRepository: IUserRepository,
    @Inject(I_STAFF_REPOSITORY)
    private readonly staffRepository: IStaffRepository,
    @Inject(I_TOKEN_REPOSITORY)
    private readonly tokenRepository: ITokenRepository,
    private readonly redisService: RedisService,
  ) {}

  async clearPublicDoctorsCache() {
    try {
      if (this.redisService.isReady()) {
        await this.redisService.delPattern('cache:doctors:public:*');
      }
    } catch (error) {
      this.logger.error(
        'Failed to clear public doctors cache:',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  /**
   * Find public doctors (no auth required)
   * Returns all active doctors when no serviceId is provided.
   * When serviceId is provided, filters doctors who can perform that service.
   */
  async findPublicDoctors(filters: {
    serviceId?: string;
    page?: number;
    limit?: number;
  }) {
    const { serviceId, page = 1, limit = 100 } = filters;
    const cacheKey = `cache:doctors:public:${serviceId || 'all'}:${page}:${limit}:2`;

    // Try to get from Redis cache first
    if (this.redisService.isReady()) {
      const cached = await this.redisService.getJson<{
        users: PublicDoctorResult[];
        pagination: {
          total: number;
          page: number;
          limit: number;
          totalPages: number;
        };
      }>(cacheKey);
      if (cached) {
        return cached;
      }
    }

    const [users, total] = await this.staffRepository.findPublicDoctors(
      serviceId,
      page,
      limit,
    );

    const result = {
      users,
      pagination: buildPagination(total, page, limit),
    };

    // Save to Redis cache (TTL: 2 hours = 7200 seconds)
    try {
      if (this.redisService.isReady()) {
        await this.redisService.setJson(cacheKey, result, 7200);
      }
    } catch (error) {
      this.logger.error(
        `Failed to cache public doctors:`,
        error instanceof Error ? error.stack : String(error),
      );
    }

    return result;
  }

  /**
   * Find public doctor by ID
   */
  async findPublicDoctor(id: string) {
    const user = await this.staffRepository.findPublicDoctorById(id);

    if (!user) {
      throw new ApiException(
        MessageCodes.USER_NOT_FOUND,
        'Doctor not found',
        404,
        'Doctor retrieval failed',
      );
    }

    return user;
  }

  /**
   * Find one user by ID
   */
  async findOne(id: string) {
    const user = await this.userRepository.findById(id);

    if (!user) {
      throw new ApiException(
        MessageCodes.USER_NOT_FOUND,
        'User not found',
        404,
        'User retrieval failed',
      );
    }

    return user;
  }

  async updateLocale(id: string, locale: Locale) {
    await this.userRepository.setLocale(id, locale);
    return { locale };
  }

  /** People change their own details; the medical ones only for patients. */
  async updateProfile(id: string, dto: UpdateProfileDto) {
    const existing = await this.findOne(id);
    const {
      dateOfBirth,
      bloodType,
      heightCm,
      weightKg,
      allergies,
      chronicConditions,
      ...basics
    } = dto;

    if (basics.phone && basics.phone !== existing.phone) {
      const other = await this.userRepository.findByPhone(basics.phone);
      if (other && other.id !== id) {
        throw new ApiException(
          MessageCodes.USER_PHONE_EXISTS,
          'Phone number already exists',
          409,
          'User update failed',
        );
      }
    }

    const data: Prisma.UserUpdateInput = {
      // An empty field means: leave as it is
      ...Object.fromEntries(
        Object.entries(basics).filter(([, value]) => value),
      ),
      ...(dateOfBirth && { dateOfBirth: new Date(dateOfBirth) }),
    };
    if (existing.accountType === AccountType.PATIENT) {
      data.patientProfile = {
        update: { bloodType, heightCm, weightKg, allergies, chronicConditions },
      };
    }

    const updated = await this.userRepository.update(id, data);
    if (existing.roles.includes(StaffRole.DOCTOR)) {
      await this.clearPublicDoctorsCache();
    }
    return updated;
  }

  /**
   * Update user avatar
   */
  async updateAvatar(id: string, avatarUrl: string) {
    const user = await this.userRepository.findById(id);

    if (!user) {
      throw new ApiException(
        MessageCodes.USER_NOT_FOUND,
        'User not found',
        404,
        'Avatar update failed',
      );
    }

    const updatedUser = await this.userRepository.update(id, {
      avatar: avatarUrl,
    });

    return updatedUser;
  }

  /**
   * Change password
   */
  async changePassword(userId: string, changePasswordDto: ChangePasswordDto) {
    const { currentPassword, newPassword } = changePasswordDto;

    const passwordHash = await this.userRepository.findPasswordHash(userId);

    if (!passwordHash) {
      throw new ApiException(
        MessageCodes.USER_NOT_FOUND,
        'User not found',
        404,
        'Password change failed',
      );
    }

    const isPasswordValid = await bcrypt.compare(currentPassword, passwordHash);

    if (!isPasswordValid) {
      throw new ApiException(
        MessageCodes.CURRENT_PASSWORD_WRONG,
        'Current password is incorrect',
        400,
        'Password change failed',
      );
    }

    if (newPassword === currentPassword) {
      throw new ApiException(
        MessageCodes.USER_PASSWORD_SAME_AS_OLD,
        'New password must be different from current password',
        400,
        'Password change failed',
      );
    }

    // Hash new password
    const hashedPassword = await bcrypt.hash(newPassword, 10);

    // Update password and clear temp flag
    await this.userRepository.update(userId, {
      password: hashedPassword,
      isPasswordTemp: false,
    });
    // Whoever knew the old password is signed out everywhere
    await this.tokenRepository.revokeAllForUser(userId);

    this.logger.log(
      `Successfully changed password for user ${userId} and cleared temporary flag`,
    );

    return null;
  }
}
