import { Prisma, User, UserRole } from '@prisma/client';
import { UserFilterInput } from '../types/user.repository.types';

export const I_USER_REPOSITORY = 'IUserRepository';

export type UserWithProfile = Prisma.UserGetPayload<{
  include: { patientProfile: true };
}>;

export type TechnicianSpecializationDetail =
  Prisma.TechnicianSpecializationGetPayload<{
    include: { category: { select: { id: true; name: true; code: true } } };
  }>;

export type UserPaginationResult = Prisma.UserGetPayload<{
  select: {
    id: true;
    email: true;
    fullName: true;
    phone: true;
    avatar: true;
    dateOfBirth: true;
    gender: true;
    address: true;
    role: true;
    isActive: true;
    createdAt: true;
    updatedAt: true;
    doctorProfile: {
      select: {
        specialties: true;
        qualifications: true;
        yearsOfExperience: true;
        bio: true;
        rating: true;
        reviewCount: true;
      };
    };
    patientProfile: {
      select: { id: true; patientCode: true };
    };
  };
}>;

export type PublicDoctorResult = Prisma.UserGetPayload<{
  select: {
    id: true;
    email: true;
    fullName: true;
    phone: true;
    avatar: true;
    dateOfBirth: true;
    gender: true;
    address: true;
    role: true;
    isActive: true;
    createdAt: true;
    updatedAt: true;
    doctorProfile: {
      select: {
        specialties: true;
        qualifications: true;
        yearsOfExperience: true;
        bio: true;
        consultationFee: true;
        rating: true;
        reviewCount: true;
        services: {
          select: {
            service: {
              select: {
                id: true;
                name: true;
                categoryId: true;
                durationMinutes: true;
                price: true;
              };
            };
          };
        };
      };
    };
    workingHours: {
      select: {
        dayOfWeek: true;
        startTime: true;
        endTime: true;
      };
    };
    offDays: {
      select: {
        offDate: true;
        reason: true;
      };
    };
  };
}>;

export type PublicDoctorByIdResult = Prisma.UserGetPayload<{
  select: {
    id: true;
    email: true;
    fullName: true;
    phone: true;
    avatar: true;
    gender: true;
    role: true;
    isActive: true;
    createdAt: true;
    updatedAt: true;
    doctorProfile: {
      select: {
        specialties: true;
        qualifications: true;
        yearsOfExperience: true;
        bio: true;
        consultationFee: true;
        rating: true;
        reviewCount: true;
      };
    };
    workingHours: {
      select: {
        dayOfWeek: true;
        startTime: true;
        endTime: true;
      };
    };
    offDays: {
      select: {
        offDate: true;
        reason: true;
      };
    };
  };
}>;

export interface IUserRepository {
  findByEmail(email: string): Promise<User | null>;
  findByEmailWithProfile(email: string): Promise<UserWithProfile | null>;
  findByPhoneOrEmail(
    phone?: string,
    email?: string,
  ): Promise<UserWithProfile | null>;
  findByPhone(phone: string): Promise<UserWithProfile | null>;
  findById(id: string): Promise<User | null>;
  findByIdWithProfile(id: string): Promise<UserWithProfile | null>;
  findUsersWithPagination(
    filters: UserFilterInput,
  ): Promise<[UserPaginationResult[], number]>;
  createGuestAsUserTransaction(
    guestProfileId: string,
    userData: Prisma.UserCreateInput,
    profileData: Prisma.PatientProfileUpdateInput,
  ): Promise<UserWithProfile>;
  createRegisteredPatient(
    userData: Prisma.UserCreateInput,
    profileData: Prisma.PatientProfileCreateWithoutUserInput,
  ): Promise<UserWithProfile>;
  createAdminUser(
    data: Prisma.UserCreateInput,
    doctorProfileData?: Prisma.DoctorProfileCreateWithoutUserInput,
  ): Promise<User>;
  update(id: string, data: Prisma.UserUpdateInput): Promise<User>;
  softDelete(id: string): Promise<User>;
  getUserStatistics(): Promise<{
    totalUsers: number;
    activeUsers: number;
    inactiveUsers: number;
    usersByRole: Record<string, number>;
    doctorProfileCount: number;
  }>;
  verifyEmailTransaction(
    userId: string,
    verificationCodeId: string,
  ): Promise<void>;
  resetPasswordTransaction(
    userId: string,
    verificationCodeId: string,
    newHashedPassword: string,
  ): Promise<void>;
  findActiveUserIdsByRole(role: UserRole): Promise<string[]>;
  findMany<T extends Prisma.UserFindManyArgs>(
    args: Prisma.SelectSubset<T, Prisma.UserFindManyArgs>,
  ): Promise<Prisma.UserGetPayload<T>[]>;
  count(args: Prisma.UserCountArgs): Promise<number>;
  countUsersByRoleAndDateRange(
    role: string,
    gte: Date,
    lte?: Date,
  ): Promise<number>;
  // Relation methods
  findByEmailOrPhone(
    email: string,
    phone?: string | null,
  ): Promise<User | null>;
}
