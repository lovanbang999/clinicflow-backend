import { Locale, toLocale } from 'src/common/i18n/locale';
import { Injectable } from '@nestjs/common';
import { AccountType, Prisma, StaffRole, User } from '@prisma/client';
import {
  IUserRepository,
  UserWithProfile,
} from '../interfaces/user.repository.interface';
import { PrismaService } from '../prisma/prisma.service';

const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

class NoOwnerLeft extends Error {}

function lastOwnerResult(error: unknown): 'LAST_OWNER' {
  if (error instanceof NoOwnerLeft) return 'LAST_OWNER';
  throw error;
}

/** Two owners who demote each other at the same time have to take turns. */
async function lockOwners(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$queryRaw`
    SELECT id FROM users WHERE roles @> ARRAY['OWNER']::"StaffRole"[]
    ORDER BY id FOR UPDATE`;
}

async function hasActiveOwner(tx: Prisma.TransactionClient): Promise<boolean> {
  const owner = await tx.user.findFirst({
    where: {
      roles: { has: StaffRole.OWNER },
      isActive: true,
      deletedAt: null,
    },
    select: { id: true },
  });
  return owner !== null;
}

@Injectable()
export class PrismaUserRepository implements IUserRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { email } });
  }

  async findByPhone(phone: string): Promise<UserWithProfile | null> {
    return this.prisma.user.findFirst({
      where: { phone, accountType: AccountType.PATIENT, deletedAt: null },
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
        username: true,
        fullName: true,
        phone: true,
        accountType: true,
        roles: true,
        avatar: true,
        isActive: true,
        isPasswordTemp: true,
        createdAt: true,
        updatedAt: true,
        patientProfile: {
          select: { id: true, patientCode: true },
        },
      },
    }) as unknown as Promise<UserWithProfile | null>;
  }

  async createStaff(
    data: Prisma.UserCreateInput,
    roles: StaffRole[],
    grantedBy: string,
    doctorProfile?: Prisma.DoctorProfileCreateWithoutUserInput,
  ): Promise<User> {
    return this.prisma.user.create({
      data: {
        ...data,
        accountType: AccountType.STAFF,
        staffRoles: {
          create: roles.map((role) => ({
            role,
            grantedByUser: { connect: { id: grantedBy } },
          })),
        },
        ...(doctorProfile ? { doctorProfile: { create: doctorProfile } } : {}),
      },
      include: { doctorProfile: true },
    });
  }

  async setStaffRoles(
    userId: string,
    roles: StaffRole[],
    grantedBy: string,
    data: Prisma.UserUpdateInput,
  ): Promise<User | 'LAST_OWNER'> {
    return this.prisma
      .$transaction(async (tx) => {
        await lockOwners(tx);
        await tx.staffRoleAssignment.deleteMany({
          where: { userId, role: { notIn: roles } },
        });
        // Roles the person already has keep their date and who granted them
        await tx.staffRoleAssignment.createMany({
          data: roles.map((role) => ({ userId, role, grantedBy })),
          skipDuplicates: true,
        });
        const user = await tx.user.update({ where: { id: userId }, data });
        if (!(await hasActiveOwner(tx))) throw new NoOwnerLeft();
        return user;
      })
      .catch(lastOwnerResult);
  }

  async deactivateStaff(
    id: string,
    data: Prisma.UserUpdateInput,
  ): Promise<User | 'LAST_OWNER'> {
    return this.prisma
      .$transaction(async (tx) => {
        await lockOwners(tx);
        const user = await tx.user.update({ where: { id }, data });
        if (!(await hasActiveOwner(tx))) throw new NoOwnerLeft();
        return user;
      })
      .catch(lastOwnerResult);
  }

  async findForLogin(
    accountType: AccountType,
    name: string,
  ): Promise<UserWithProfile | null> {
    return this.prisma.user.findFirst({
      where: {
        accountType,
        deletedAt: null,
        OR:
          accountType === AccountType.STAFF
            ? [{ username: name }, { email: name }]
            : [{ email: name }],
      },
      include: { patientProfile: true },
      omit: { password: false },
    }) as Promise<UserWithProfile | null>;
  }

  async findPasswordHash(id: string): Promise<string | null> {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { password: true },
    });
    return user?.password ?? null;
  }

  async takeLoginAttempt(id: string): Promise<boolean> {
    // One statement, so a burst of parallel guesses cannot pass the limit
    const taken = await this.prisma.$executeRaw`
      UPDATE users SET
        "failedLoginCount" = CASE WHEN "lockedUntil" IS NULL
          THEN "failedLoginCount" + 1 ELSE 1 END,
        "lockedUntil" = CASE
          WHEN "lockedUntil" IS NULL AND "failedLoginCount" + 1 >= ${MAX_LOGIN_ATTEMPTS}::int
          THEN (now() AT TIME ZONE 'UTC') + make_interval(mins => ${LOCK_MINUTES}::int) END
      WHERE id = ${id}
        AND ("lockedUntil" IS NULL OR "lockedUntil" <= (now() AT TIME ZONE 'UTC'))`;
    return taken === 1;
  }

  async clearLoginAttempts(id: string): Promise<void> {
    await this.prisma.user.update({
      where: { id },
      data: { failedLoginCount: 0, lockedUntil: null },
      select: { id: true },
    });
  }

  async isUsernameTaken(username: string): Promise<boolean> {
    return (await this.prisma.user.count({ where: { username } })) > 0;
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
        data: {
          password: newHashedPassword,
          isPasswordTemp: false,
          failedLoginCount: 0,
          lockedUntil: null,
        },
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

  async findActiveUserIdsByRole(role: StaffRole): Promise<string[]> {
    const users = await this.prisma.user.findMany({
      where: {
        roles: { has: role },
        isActive: true,
        deletedAt: null,
      },
      select: {
        id: true,
      },
    });
    return users.map((u) => u.id);
  }

  async findLocale({
    id,
    email,
  }: {
    id?: string;
    email?: string;
  }): Promise<Locale> {
    const account =
      id || email
        ? await this.prisma.user.findFirst({
            where: id ? { id } : { email },
            select: { locale: true },
          })
        : null;
    if (account || !email) return toLocale(account?.locale);
    const guest = await this.prisma.patientProfile.findFirst({
      where: { email },
      orderBy: { updatedAt: 'desc' },
      select: { locale: true },
    });
    return toLocale(guest?.locale);
  }

  async setLocale(id: string, locale: Locale): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id }, data: { locale } }),
      this.prisma.patientProfile.updateMany({
        where: { userId: id },
        data: { locale },
      }),
    ]);
  }
}
