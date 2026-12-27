import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import { buildPagination } from 'src/common/utils/pagination.util';
import {
  I_STAFF_REPOSITORY,
  IStaffRepository,
} from 'src/core/database/interfaces/staff.repository.interface';
import {
  I_USER_REPOSITORY,
  IUserRepository,
  PublicDoctorResult,
} from 'src/core/database/interfaces/user.repository.interface';
import { RedisService } from 'src/core/redis/redis.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { CreateUserDto } from './dto/create-user.dto';
import { FilterUserDto } from './dto/filter-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(
    @Inject(I_USER_REPOSITORY) private readonly userRepository: IUserRepository,
    @Inject(I_STAFF_REPOSITORY)
    private readonly staffRepository: IStaffRepository,
    private readonly redisService: RedisService,
  ) {}

  private async clearPublicDoctorsCache() {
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
   * Create a new user (ADMIN only)
   */
  async create(createUserDto: CreateUserDto) {
    const {
      email,
      password,
      fullName,
      phone,
      role,
      specialties,
      qualifications,
      bio,
      yearsOfExperience,
      consultationFee,
    } = createUserDto;

    // Check if email exists
    const existingUser = await this.userRepository.findByEmail(email);

    if (existingUser) {
      throw new ApiException(
        MessageCodes.USER_EMAIL_EXISTS,
        'Email already exists',
        409,
        'User creation failed',
      );
    }

    // Check if phone exists (if provided)
    if (phone) {
      const existingPhone = await this.userRepository.findByPhone(phone);

      if (existingPhone) {
        throw new ApiException(
          MessageCodes.USER_PHONE_EXISTS,
          'Phone number already exists',
          409,
          'User creation failed',
        );
      }
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create user (admin-created users are auto-active)
    const userData = {
      email,
      password: hashedPassword,
      fullName,
      phone,
      role,
      isActive: true,
    };

    // Auto-create DoctorProfile if role is DOCTOR
    let doctorProfileData:
      | Prisma.DoctorProfileCreateWithoutUserInput
      | undefined = undefined;
    if (role === UserRole.DOCTOR) {
      doctorProfileData = {
        specialties: specialties || [],
        qualifications: qualifications || [],
        bio: bio || null,
        yearsOfExperience: yearsOfExperience || 0,
        consultationFee: consultationFee || null,
      };
    }

    const user = await this.userRepository.createAdminUser(
      userData,
      doctorProfileData,
    );

    this.logger.log(
      `Successfully created user ${user.id} with role ${role} by Admin`,
    );

    return user;
  }

  /**
   * Find all users with filters and pagination
   */
  async findAll(filterDto: FilterUserDto) {
    const { page = 1, limit = 10 } = filterDto;

    const [users, total] =
      await this.userRepository.findUsersWithPagination(filterDto);

    return {
      users,
      pagination: buildPagination(total, page, limit),
    };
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
    const cacheKey = `cache:doctors:public:${serviceId || 'all'}:${page}:${limit}`;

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

  /**
   * Find user by email (for internal use)
   */
  async findByEmail(email: string) {
    return this.userRepository.findByEmail(email);
  }

  /**
   * Update user
   */
  async update(id: string, updateUserDto: UpdateUserDto) {
    // Check if user exists
    const existingUser = await this.userRepository.findById(id);

    if (!existingUser) {
      throw new ApiException(
        MessageCodes.USER_NOT_FOUND,
        'User not found',
        404,
        'User update failed',
      );
    }

    // Check email uniqueness if updating email
    if (updateUserDto.email && updateUserDto.email !== existingUser.email) {
      const emailExists = await this.userRepository.findByEmail(
        updateUserDto.email,
      );

      if (emailExists) {
        throw new ApiException(
          MessageCodes.USER_EMAIL_EXISTS,
          'Email already exists',
          409,
          'User update failed',
        );
      }
    }

    // Check phone uniqueness if updating phone
    if (updateUserDto.phone && updateUserDto.phone !== existingUser.phone) {
      const phoneExists = await this.userRepository.findByPhone(
        updateUserDto.phone,
      );

      if (phoneExists) {
        throw new ApiException(
          MessageCodes.USER_PHONE_EXISTS,
          'Phone number already exists',
          409,
          'User update failed',
        );
      }
    }

    // Prepare update data
    const updateData: Prisma.UserUpdateInput = {};

    // Copy allowed fields
    if (
      updateUserDto.email !== undefined &&
      updateUserDto.email !== null &&
      updateUserDto.email !== ''
    )
      updateData.email = updateUserDto.email;
    if (
      updateUserDto.fullName !== undefined &&
      updateUserDto.fullName !== null &&
      updateUserDto.fullName !== ''
    )
      updateData.fullName = updateUserDto.fullName;
    if (
      updateUserDto.phone !== undefined &&
      updateUserDto.phone !== null &&
      updateUserDto.phone !== ''
    )
      updateData.phone = updateUserDto.phone;
    if (updateUserDto.gender !== undefined && updateUserDto.gender !== null)
      updateData.gender = updateUserDto.gender;
    if (
      updateUserDto.address !== undefined &&
      updateUserDto.address !== null &&
      updateUserDto.address !== ''
    )
      updateData.address = updateUserDto.address;
    if (updateUserDto.role !== undefined && updateUserDto.role !== null)
      updateData.role = updateUserDto.role;
    if (updateUserDto.isActive !== undefined && updateUserDto.isActive !== null)
      updateData.isActive = updateUserDto.isActive;
    if (updateUserDto.lockReason !== undefined)
      updateData.lockReason = updateUserDto.lockReason;

    // Hash password if provided
    if (
      updateUserDto.password !== undefined &&
      updateUserDto.password !== null &&
      updateUserDto.password !== ''
    ) {
      updateData.password = await bcrypt.hash(updateUserDto.password, 10);
    }

    // Convert dateOfBirth to Date if provided
    if (
      updateUserDto.dateOfBirth !== undefined &&
      updateUserDto.dateOfBirth !== null &&
      updateUserDto.dateOfBirth !== ''
    ) {
      updateData.dateOfBirth = new Date(updateUserDto.dateOfBirth);
    }

    // Auto-update PatientProfile if role is PATIENT and medical fields are passed
    if (existingUser.role === 'PATIENT') {
      const patientFields: Prisma.PatientProfileUpdateWithoutUserInput = {};
      if (updateUserDto.bloodType !== undefined) {
        patientFields.bloodType = updateUserDto.bloodType;
      }
      if (updateUserDto.heightCm !== undefined) {
        patientFields.heightCm = updateUserDto.heightCm;
      }
      if (updateUserDto.weightKg !== undefined) {
        patientFields.weightKg = updateUserDto.weightKg;
      }
      if (updateUserDto.allergies !== undefined) {
        patientFields.allergies = updateUserDto.allergies;
      }
      if (updateUserDto.chronicConditions !== undefined) {
        patientFields.chronicConditions = updateUserDto.chronicConditions;
      }

      if (Object.keys(patientFields).length > 0) {
        updateData.patientProfile = {
          update: patientFields,
        };
      }
    }

    const updatedUser = await this.userRepository.update(id, updateData);

    this.logger.log(`Successfully updated user ${id}`);

    // Evict public doctors cache if updated user is a doctor
    if (
      existingUser.role === UserRole.DOCTOR ||
      updateUserDto.role === UserRole.DOCTOR
    ) {
      await this.clearPublicDoctorsCache();
    }

    return updatedUser;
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

    // Get user with password
    const user = await this.userRepository.findById(userId);

    if (!user) {
      throw new ApiException(
        MessageCodes.USER_NOT_FOUND,
        'User not found',
        404,
        'Password change failed',
      );
    }

    // Verify current password
    const isPasswordValid = await bcrypt.compare(
      currentPassword,
      user.password,
    );

    if (!isPasswordValid) {
      throw new ApiException(
        MessageCodes.INVALID_CREDENTIALS,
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

    this.logger.log(
      `Successfully changed password for user ${userId} and cleared temporary flag`,
    );

    return null;
  }

  /**
   * Delete user (soft delete: sets deletedAt timestamp + deactivates account)
   */
  async remove(id: string) {
    const user = await this.userRepository.findById(id);

    if (!user) {
      throw new ApiException(
        MessageCodes.USER_NOT_FOUND,
        'User not found',
        404,
        'User deletion failed',
      );
    }

    // Soft delete: stamp deletedAt and deactivate
    const deletedUser = await this.userRepository.softDelete(id);

    this.logger.log(`Successfully soft deleted user ${id}`);

    // Evict public doctors cache if deleted user is a doctor
    if (user.role === UserRole.DOCTOR) {
      await this.clearPublicDoctorsCache();
    }

    return deletedUser;
  }

  /**
   * Get user statistics
   */
  async getStatistics() {
    const stats = await this.userRepository.getUserStatistics();

    return stats;
  }
}
