import type { Locale } from 'src/common/i18n/locale';
import { AccountType, Prisma, StaffRole, User } from '@prisma/client';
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
    roles: true;
    username: true;
    licenseNumber: true;
    licenseIssuedAt: true;
    isPasswordTemp: true;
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
    roles: true;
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
    roles: true;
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
  createStaff(
    data: Prisma.UserCreateInput,
    roles: StaffRole[],
    grantedBy: string,
    doctorProfile?: Prisma.DoctorProfileCreateWithoutUserInput,
  ): Promise<User>;
  /** Refused when the clinic would have no active owner afterwards. */
  setStaffRoles(
    userId: string,
    roles: StaffRole[],
    grantedBy: string,
    data: Prisma.UserUpdateInput,
  ): Promise<User | 'LAST_OWNER'>;
  /** Suspend or delete. Refused for the last active owner. */
  deactivateStaff(
    id: string,
    data: Prisma.UserUpdateInput,
  ): Promise<User | 'LAST_OWNER'>;
  /** The only read, with findPasswordHash, that includes the password hash. */
  findForLogin(
    accountType: AccountType,
    name: string,
  ): Promise<UserWithProfile | null>;
  findPasswordHash(id: string): Promise<string | null>;
  /** Counts one attempt; the fifth locks. False while the account is locked. */
  takeLoginAttempt(id: string): Promise<boolean>;
  clearLoginAttempts(id: string): Promise<void>;
  isUsernameTaken(username: string): Promise<boolean>;
  update(id: string, data: Prisma.UserUpdateInput): Promise<User>;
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
  findActiveUserIdsByRole(role: StaffRole): Promise<string[]>;
  /** The language somebody reads: an account, or a patient known only by email. */
  findLocale(person: { id?: string; email?: string }): Promise<Locale>;
  /** Saves it on the account and on the patient profile. */
  setLocale(id: string, locale: Locale): Promise<void>;
  findMany<T extends Prisma.UserFindManyArgs>(
    args: Prisma.SelectSubset<T, Prisma.UserFindManyArgs>,
  ): Promise<Prisma.UserGetPayload<T>[]>;
  count(args: Prisma.UserCountArgs): Promise<number>;
  countNewPatients(gte: Date, lte?: Date): Promise<number>;
  // Relation methods
  findByEmailOrPhone(
    email: string,
    phone?: string | null,
  ): Promise<User | null>;
}
