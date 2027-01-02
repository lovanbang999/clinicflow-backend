import type { Locale } from 'src/common/i18n/locale';
import { AccountType, Prisma, StaffRole, User } from '@prisma/client';

export const I_USER_REPOSITORY = 'IUserRepository';

export type UserWithProfile = Prisma.UserGetPayload<{
  include: { patientProfile: true };
}>;

export type PublicDoctorResult = Prisma.UserGetPayload<{
  select: {
    id: true;
    fullName: true;
    avatar: true;
    gender: true;
    licenseNumber: true;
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
  };
}>;

export interface IUserRepository {
  findByEmail(email: string): Promise<User | null>;
  findByPhone(phone: string): Promise<UserWithProfile | null>;
  findById(id: string): Promise<User | null>;
  findByIdWithProfile(id: string): Promise<UserWithProfile | null>;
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
}
