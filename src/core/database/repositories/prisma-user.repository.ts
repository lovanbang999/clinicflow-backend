import { Injectable } from '@nestjs/common';
import { Prisma, User, UserRole } from '@prisma/client';
import {
  IUserRepository,
  UserPaginationResult,
  UserWithProfile,
} from '../interfaces/user.repository.interface';
import { PrismaService } from '../prisma/prisma.service';
import { UserFilterInput } from '../types/user.repository.types';
import { getSkip } from 'src/common/utils/pagination.util';

const USER_SORT_FIELDS = new Set([
  'createdAt',
  'updatedAt',
  'fullName',
  'email',
  'role',
  'isActive',
]);

@Injectable()
export class PrismaUserRepository implements IUserRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { email } });
  }

  async findByEmailWithProfile(email: string): Promise<UserWithProfile | null> {
    return this.prisma.user.findUnique({
      where: { email },
      include: {
        patientProfile: true,
      },
    });
  }

  async findByPhoneOrEmail(
    phone?: string,
    email?: string,
  ): Promise<UserWithProfile | null> {
    const OR: Prisma.UserWhereInput[] = [];
    if (phone) OR.push({ phone });
    if (email) OR.push({ email });

    if (OR.length === 0) return null;

    return this.prisma.user.findFirst({
      where: {
        OR,
        role: UserRole.PATIENT,
        deletedAt: null,
      },
      include: {
        patientProfile: true,
      },
    });
  }

  async findByPhone(phone: string): Promise<UserWithProfile | null> {
    return this.prisma.user.findFirst({
      where: { phone, role: UserRole.PATIENT, deletedAt: null },
      include: {
        patientProfile: true,
      },
    });
  }

  async findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({
      where: { id },
      include: {
        patientProfile: true,
        doctorProfile: true,
      },
    });
  }

  async findByIdWithProfile(id: string): Promise<UserWithProfile | null> {
    return this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        role: true,
        avatar: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        patientProfile: {
          select: { id: true, patientCode: true },
        },
      },
    }) as unknown as Promise<UserWithProfile | null>;
  }

  async findUsersWithPagination(
    filters: UserFilterInput,
  ): Promise<[UserPaginationResult[], number]> {
    const {
      role,
      isActive,
      isVerified,
      search,
      page = 1,
      limit = 10,
      sortBy = 'createdAt',
      sortOrder = 'desc',
    } = filters;

    // Build where clause
    const where: Prisma.UserWhereInput = { deletedAt: null };

    if (role) {
      where.role = role;
    } else {
      where.role = {
        in: [UserRole.ADMIN, UserRole.RECEPTIONIST, UserRole.TECHNICIAN],
      };
    }

    if (typeof isActive === 'boolean') {
      where.isActive = isActive;
    }

    if (typeof isVerified === 'boolean') {
      where.isVerified = isVerified;
    }

    if (search) {
      where.OR = [
        { fullName: { contains: search } },
        { email: { contains: search } },
        { phone: { contains: search } },
      ];
    }

    const safeSortBy = USER_SORT_FIELDS.has(sortBy) ? sortBy : 'createdAt';
    const skip = getSkip(page, limit);

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: {
          id: true,
          email: true,
          fullName: true,
          phone: true,
          avatar: true,
          dateOfBirth: true,
          gender: true,
          address: true,
          role: true,
          isActive: true,
          createdAt: true,
          updatedAt: true,
          doctorProfile: {
            select: {
              specialties: true,
              qualifications: true,
              yearsOfExperience: true,
              bio: true,
              rating: true,
              reviewCount: true,
            },
          },
          patientProfile: {
            select: { id: true, patientCode: true },
          },
        },
        skip,
        take: limit,
        orderBy: { [safeSortBy]: sortOrder },
      }),
      this.prisma.user.count({ where }),
    ]);
    return [users as UserPaginationResult[], total];
  }

  async createGuestAsUserTransaction(
    guestProfileId: string,
    userData: Prisma.UserCreateInput,
    profileData: Prisma.PatientProfileUpdateInput,
  ): Promise<UserWithProfile> {
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({ data: userData });

      await tx.patientProfile.update({
        where: { id: guestProfileId },
        data: {
          ...profileData,
          isGuest: false,
          user: { connect: { id: user.id } },
        },
      });

      return tx.user.findUnique({
        where: { id: user.id },
        include: { patientProfile: true },
      });
    }) as unknown as Promise<UserWithProfile>;
  }

  async createRegisteredPatient(
    userData: Prisma.UserCreateInput,
    profileData: Prisma.PatientProfileCreateWithoutUserInput,
  ): Promise<UserWithProfile> {
    return this.prisma.user.create({
      data: {
        ...userData,
        patientProfile: { create: profileData },
      },
      include: {
        patientProfile: true,
      },
    }) as unknown as Promise<UserWithProfile>;
  }

  async createAdminUser(
    data: Prisma.UserCreateInput,
    doctorProfileData?: Prisma.DoctorProfileCreateWithoutUserInput,
  ): Promise<User> {
    const userData: Prisma.UserCreateInput = { ...data };

    if (data.role === UserRole.DOCTOR && doctorProfileData) {
      userData.doctorProfile = { create: doctorProfileData };
    }

    return this.prisma.user.create({
      data: userData,
      include: {
        doctorProfile: true,
      },
    });
  }

  async verifyEmailTransaction(
    userId: string,
    verificationCodeId: string,
  ): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.verificationCode.update({
        where: { id: verificationCodeId },
        data: { isUsed: true },
      }),
      this.prisma.user.update({
        where: { id: userId },
        data: { isActive: true, isVerified: true },
      }),
    ]);
  }

  async resetPasswordTransaction(
    userId: string,
    verificationCodeId: string,
    newHashedPassword: string,
  ): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.verificationCode.update({
        where: { id: verificationCodeId },
        data: { isUsed: true },
      }),
      this.prisma.user.update({
        where: { id: userId },
        data: { password: newHashedPassword },
      }),
    ]);
  }

  async update(id: string, data: Prisma.UserUpdateInput): Promise<User> {
    return this.prisma.user.update({
      where: { id },
      data,
      include: {
        patientProfile: true,
        doctorProfile: true,
      },
    });
  }

  async softDelete(id: string): Promise<User> {
    return this.prisma.user.update({
      where: { id },
      data: { deletedAt: new Date(), isActive: false },
    });
  }

  async getUserStatistics(): Promise<{
    totalUsers: number;
    activeUsers: number;
    inactiveUsers: number;
    usersByRole: Record<string, number>;
    doctorProfileCount: number;
  }> {
    const staffRoles = [
      UserRole.ADMIN,
      UserRole.RECEPTIONIST,
      UserRole.TECHNICIAN,
    ];

    const [totalUsers, activeUsers, usersByRole, doctorProfileCount] =
      await Promise.all([
        this.prisma.user.count({
          where: { deletedAt: null, role: { in: staffRoles } },
        }),
        this.prisma.user.count({
          where: { isActive: true, deletedAt: null, role: { in: staffRoles } },
        }),
        this.prisma.user.groupBy({
          by: ['role'],
          where: { deletedAt: null, role: { in: staffRoles } },
          _count: true,
        }),
        this.prisma.doctorProfile.count(),
      ]);

    const roleStats = usersByRole.reduce(
      (acc, item) => {
        acc[item.role] = item._count;
        return acc;
      },
      {} as Record<string, number>,
    );

    return {
      totalUsers,
      activeUsers,
      inactiveUsers: totalUsers - activeUsers,
      usersByRole: roleStats,
      doctorProfileCount,
    };
  }

  async findActiveUserIdsByRole(role: UserRole): Promise<string[]> {
    const users = await this.prisma.user.findMany({
      where: {
        role,
        isActive: true,
        deletedAt: null,
      },
      select: {
        id: true,
      },
    });
    return users.map((u) => u.id);
  }

  async findMany<T extends Prisma.UserFindManyArgs>(
    args: Prisma.SelectSubset<T, Prisma.UserFindManyArgs>,
  ): Promise<Prisma.UserGetPayload<T>[]> {
    return this.prisma.user.findMany(args);
  }

  async count(args: Prisma.UserCountArgs): Promise<number> {
    return this.prisma.user.count(args);
  }

  async countUsersByRoleAndDateRange(
    role: string,
    gte: Date,
    lte?: Date,
  ): Promise<number> {
    return this.prisma.user.count({
      where: {
        role: role as UserRole,
        createdAt: {
          gte,
          ...(lte ? { lte } : {}),
        },
        deletedAt: null,
      },
    });
  }

  async findByEmailOrPhone(
    email: string,
    phone?: string | null,
  ): Promise<User | null> {
    const queryOr: Prisma.UserWhereInput[] = [{ email }];
    if (phone) {
      queryOr.push({ phone });
    }
    return this.prisma.user.findFirst({
      where: { OR: queryOr },
    });
  }
}
