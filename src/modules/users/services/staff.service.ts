import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { AccountType, Prisma, StaffRole, User } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import { LICENSED_ROLES } from 'src/common/permissions/permissions';
import type { AuthUser } from 'src/common/types/express';
import { buildPagination } from 'src/common/utils/pagination.util';
import { generateTemporaryPassword } from 'src/common/utils/password.util';
import {
  I_TOKEN_REPOSITORY,
  ITokenRepository,
} from 'src/core/database/interfaces/token.repository.interface';
import {
  I_USER_REPOSITORY,
  IUserRepository,
} from 'src/core/database/interfaces/user.repository.interface';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { AuditService } from 'src/modules/access/audit.service';
import { CreateStaffDto, DoctorDetailsDto } from '../dto/create-staff.dto';
import { FilterUserDto } from '../dto/filter-user.dto';
import { UpdateStaffDto } from '../dto/update-staff.dto';
import { UsersService } from '../users.service';

/** Accounts of the people who work here, managed by the clinic owner. */
@Injectable()
export class StaffService {
  private readonly logger = new Logger(StaffService.name);

  constructor(
    @Inject(I_USER_REPOSITORY)
    private readonly userRepository: IUserRepository,
    @Inject(I_TOKEN_REPOSITORY)
    private readonly tokenRepository: ITokenRepository,
    private readonly usersService: UsersService,
    private readonly auditService: AuditService,
    private readonly prisma: PrismaService,
  ) {}

  async findAll(filter: FilterUserDto) {
    const { page = 1, limit = 10 } = filter;
    const [users, total] =
      await this.userRepository.findUsersWithPagination(filter);
    return { users, pagination: buildPagination(total, page, limit) };
  }

  getStatistics() {
    return this.userRepository.getUserStatistics();
  }

  async findOne(id: string): Promise<User> {
    const user = await this.userRepository.findById(id);
    // Patients are not managed here, so the owner does not see them either
    if (!user || user.accountType !== AccountType.STAFF || user.deletedAt) {
      throw new ApiException(
        MessageCodes.USER_NOT_FOUND,
        'Staff member not found',
        HttpStatus.NOT_FOUND,
      );
    }
    return user;
  }

  /** Returns the temporary password, which is shown once and never stored. */
  async create(actor: AuthUser, dto: CreateStaffDto) {
    const { roles, licenseIssuedAt, isActive = true, doctor, ...data } = dto;
    this.assertLicensed(roles, dto.licenseNumber, licenseIssuedAt);
    await this.assertFree(dto);
    if (isActive) await this.assertOnlyLead(roles);

    const temporaryPassword = generateTemporaryPassword();
    const user = await this.userRepository.createStaff(
      {
        ...data,
        licenseIssuedAt: licenseIssuedAt && new Date(licenseIssuedAt),
        password: await bcrypt.hash(temporaryPassword, 10),
        isPasswordTemp: true,
        isActive,
        isVerified: true,
      },
      roles,
      actor.id,
      roles.includes(StaffRole.DOCTOR)
        ? {
            ...publicProfile(doctor),
            consultationFee: doctor?.fee,
            ...(doctor?.roomId && {
              room: { connect: { id: doctor.roomId } },
            }),
            services: {
              create: (doctor?.serviceIds ?? []).map((serviceId) => ({
                serviceId,
              })),
            },
          }
        : undefined,
    );

    await this.auditService.record(actor, {
      action: 'STAFF_CREATE',
      entityType: 'User',
      entityId: user.id,
      detail: { roles },
    });
    await this.refreshPublicDoctors(roles);
    this.logger.log(`Created staff account ${user.id} (${roles.join(', ')})`);
    return { ...user, roles, temporaryPassword };
  }

  async update(actor: AuthUser, id: string, dto: UpdateStaffDto) {
    const existing = await this.findOne(id);
    const { roles = existing.roles, licenseIssuedAt, doctor, ...rest } = dto;

    this.assertLicensed(
      roles,
      dto.licenseNumber ?? existing.licenseNumber,
      licenseIssuedAt ?? existing.licenseIssuedAt,
    );
    await this.assertFree(dto, existing);
    if (existing.isActive) await this.assertOnlyLead(roles, id);

    const data: Prisma.UserUpdateInput = {
      ...rest,
      licenseIssuedAt: licenseIssuedAt && new Date(licenseIssuedAt),
    };
    // Appointments and schedules hang on the doctor profile
    if (roles.includes(StaffRole.DOCTOR)) {
      data.doctorProfile = {
        upsert: {
          create: {
            ...publicProfile(doctor),
            roomId: doctor?.roomId,
          },
          update: doctor
            ? {
                ...changedProfile(doctor),
                roomId: doctor.roomId ?? null,
              }
            : {},
        },
      };
    }

    const sameRoles =
      roles.length === existing.roles.length &&
      roles.every((role) => existing.roles.includes(role));
    if (sameRoles) {
      const updated = await this.userRepository.update(id, data);
      await this.setServices(id, roles, doctor?.serviceIds);
      await this.refreshPublicDoctors(roles);
      return updated;
    }

    const updated = this.assertOwnerLeft(
      await this.userRepository.setStaffRoles(id, roles, actor.id, data),
    );
    await this.setServices(id, roles, doctor?.serviceIds);
    await this.auditService.record(actor, {
      action: 'STAFF_ROLES',
      entityType: 'User',
      entityId: id,
      detail: { from: existing.roles, to: roles },
    });
    await this.refreshPublicDoctors([...existing.roles, ...roles]);
    return { ...updated, roles };
  }

  async setActive(
    actor: AuthUser,
    id: string,
    isActive: boolean,
    reason?: string,
  ) {
    const existing = await this.findOne(id);
    const data = { isActive, lockReason: isActive ? null : (reason ?? null) };
    if (isActive) await this.assertOnlyLead(existing.roles, id);
    const updated = isActive
      ? await this.userRepository.update(id, data)
      : await this.deactivate(existing, data);
    await this.auditService.record(actor, {
      action: isActive ? 'STAFF_UNLOCK' : 'STAFF_LOCK',
      entityType: 'User',
      entityId: id,
      ...(data.lockReason && { detail: { reason: data.lockReason } }),
    });
    await this.refreshPublicDoctors(existing.roles);
    return updated;
  }

  /** After too many wrong passwords. The password stays as it is. */
  async unlock(actor: AuthUser, id: string) {
    await this.findOne(id);
    await this.userRepository.update(id, {
      failedLoginCount: 0,
      lockedUntil: null,
    });
    await this.auditService.record(actor, {
      action: 'STAFF_UNLOCK',
      entityType: 'User',
      entityId: id,
    });
    return null;
  }

  remove(id: string) {
    return this.findOne(id).then((existing) =>
      this.deactivate(existing, { isActive: false, deletedAt: new Date() }),
    );
  }

  /** For somebody who forgot theirs: the owner hands over a new one. */
  async resetPassword(actor: AuthUser, id: string) {
    await this.findOne(id);
    const temporaryPassword = generateTemporaryPassword();
    await this.userRepository.update(id, {
      password: await bcrypt.hash(temporaryPassword, 10),
      isPasswordTemp: true,
      failedLoginCount: 0,
      lockedUntil: null,
    });
    await this.tokenRepository.revokeAllForUser(id);
    await this.auditService.record(actor, {
      action: 'STAFF_PASSWORD_RESET',
      entityType: 'User',
      entityId: id,
    });
    return { temporaryPassword };
  }

  private async deactivate(
    user: Pick<User, 'id' | 'roles'>,
    data: Prisma.UserUpdateInput,
  ) {
    const updated = this.assertOwnerLeft(
      await this.userRepository.deactivateStaff(user.id, data),
    );
    await this.tokenRepository.revokeAllForUser(user.id);
    await this.refreshPublicDoctors(user.roles);
    return updated;
  }

  /** Decree 96/2023: one person answers for the medical side of a clinic. */
  private async assertOnlyLead(roles: StaffRole[], id?: string) {
    if (!roles.includes(StaffRole.CLINICAL_LEAD)) return;
    const other = await this.prisma.user.findFirst({
      where: {
        roles: { has: StaffRole.CLINICAL_LEAD },
        isActive: true,
        deletedAt: null,
        id: { not: id },
      },
      select: { fullName: true },
    });
    if (!other) return;
    throw new ApiException(
      'USER.ONE_LEAD',
      `${other.fullName} is the clinical lead already`,
      HttpStatus.CONFLICT,
      undefined,
      { name: other.fullName },
    );
  }

  private async setServices(
    userId: string,
    roles: StaffRole[],
    serviceIds?: string[],
  ) {
    if (!serviceIds || !roles.includes(StaffRole.DOCTOR)) return;
    await this.prisma.$transaction(async (tx) => {
      const { id: doctorProfileId } = await tx.doctorProfile.findUniqueOrThrow({
        where: { userId },
        select: { id: true },
      });
      await tx.doctorService.deleteMany({
        where: { doctorProfileId, serviceId: { notIn: serviceIds } },
      });
      await tx.doctorService.createMany({
        data: serviceIds.map((serviceId) => ({ doctorProfileId, serviceId })),
        skipDuplicates: true,
      });
    });
  }

  private assertOwnerLeft(result: User | 'LAST_OWNER'): User {
    if (result !== 'LAST_OWNER') return result;
    throw new ApiException(
      MessageCodes.USER_LAST_OWNER,
      'The clinic needs at least one active owner',
      HttpStatus.CONFLICT,
    );
  }

  private assertLicensed(
    roles: StaffRole[],
    number?: string | null,
    issuedAt?: string | Date | null,
  ) {
    if ((number && issuedAt) || !roles.some((r) => LICENSED_ROLES.includes(r)))
      return;
    throw new ApiException(
      MessageCodes.USER_LICENSE_REQUIRED,
      'This role needs a practising certificate number and its issue date',
      HttpStatus.BAD_REQUEST,
    );
  }

  /** Clear messages for the usual clashes; the database has the last word. */
  private async assertFree(
    {
      email,
      username,
      phone,
    }: { email?: string; username?: string; phone?: string },
    current?: User,
  ) {
    if (phone && phone !== current?.phone) {
      const other = await this.userRepository.findByPhone(phone);
      if (other && other.accountType === AccountType.STAFF) {
        throw new ApiException(
          MessageCodes.USER_PHONE_EXISTS,
          'Phone number already exists',
          HttpStatus.CONFLICT,
        );
      }
    }
    if (
      email &&
      email !== current?.email &&
      (await this.userRepository.findByEmail(email))
    ) {
      throw new ApiException(
        MessageCodes.USER_EMAIL_EXISTS,
        'Email already exists',
        HttpStatus.CONFLICT,
      );
    }
    if (
      username &&
      username !== current?.username &&
      (await this.userRepository.isUsernameTaken(username))
    ) {
      throw new ApiException(
        MessageCodes.USER_USERNAME_EXISTS,
        'Username already exists',
        HttpStatus.CONFLICT,
      );
    }
  }

  private async refreshPublicDoctors(roles: StaffRole[]) {
    if (roles.includes(StaffRole.DOCTOR)) {
      await this.usersService.clearPublicDoctorsCache();
    }
  }
}

/** What patients read about a doctor. What was not sent stays as it is. */
const changedProfile = (doctor: DoctorDetailsDto) => ({
  specialties: doctor.specialties,
  qualifications: doctor.qualifications,
  yearsOfExperience: doctor.yearsOfExperience,
  bio: doctor.bio === undefined ? undefined : doctor.bio.trim() || null,
});

const publicProfile = (doctor?: DoctorDetailsDto) => ({
  specialties: doctor?.specialties ?? [],
  qualifications: doctor?.qualifications ?? [],
  yearsOfExperience: doctor?.yearsOfExperience ?? 0,
  bio: doctor?.bio?.trim() || null,
});
