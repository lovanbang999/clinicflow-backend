import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AccountType, StaffRole } from '@prisma/client';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import { redact } from 'src/common/permissions/data-classes';
import {
  Permission,
  permissionsBesidesDoctor,
} from 'src/common/permissions/permissions';
import type { AuthUser } from 'src/common/types/express';
import {
  I_ACCESS_REPOSITORY,
  IAccessRepository,
} from 'src/core/database/interfaces/access.repository.interface';
import { AuditEntry, AuditService } from './audit.service';

type RecordEntry = Omit<AuditEntry, 'patientProfileId'>;

/**
 * Decides what somebody may do with the data of one patient.
 * A doctor's permissions count only for patients in their care, or while an
 * emergency access is open. What another role allows them stays: a doctor who
 * also works at the front desk still sees every appointment, without diagnosis.
 */
@Injectable()
export class PatientAccessService {
  constructor(
    @Inject(I_ACCESS_REPOSITORY)
    private readonly accessRepository: IAccessRepository,
    private readonly auditService: AuditService,
  ) {}

  async permissionsOn(
    user: AuthUser,
    patientProfileId: string,
  ): Promise<Permission[]> {
    if (user.accountType === AccountType.PATIENT) {
      const mayOpen = await this.accessRepository.mayOpenAsPatient(
        user.id,
        patientProfileId,
      );
      return mayOpen ? user.permissions : [];
    }
    if (
      !user.roles.includes(StaffRole.DOCTOR) ||
      user.permissions.includes('emr.read.all') ||
      (await this.isTreating(user.id, patientProfileId))
    ) {
      return user.permissions;
    }
    return permissionsBesidesDoctor(user);
  }

  async isTreating(
    doctorId: string,
    patientProfileId: string,
  ): Promise<boolean> {
    return (
      (await this.accessRepository.isInCareOf(doctorId, patientProfileId)) ||
      (await this.accessRepository.hasActiveEmergencyAccess(
        doctorId,
        patientProfileId,
      ))
    );
  }

  /**
   * Stops anybody who holds none of `anyOf` for this patient, and logs the
   * refused attempt. Returns what the person may do with this patient's data.
   */
  async check(
    user: AuthUser,
    patientProfileId: string,
    anyOf: Permission[],
    entry: RecordEntry,
  ): Promise<Permission[]> {
    const permissions = await this.permissionsOn(user, patientProfileId);
    if (!anyOf.some((p) => permissions.includes(p))) {
      return this.refuse(user, patientProfileId, entry);
    }
    return permissions;
  }

  async refuse(
    user: AuthUser,
    patientProfileId: string,
    entry: RecordEntry,
  ): Promise<never> {
    await this.auditService.record(user, {
      ...entry,
      action: 'RECORD_DENIED',
      patientProfileId,
    });
    throw new ApiException(
      user.accountType === AccountType.PATIENT
        ? 'FAMILY.RECORD_CLOSED'
        : MessageCodes.RECORD_NOT_IN_CARE,
      'This patient is not in your care',
      HttpStatus.FORBIDDEN,
    );
  }

  /** check(), and logs the permitted access too: for medical data. */
  async open(
    user: AuthUser,
    patientProfileId: string,
    anyOf: Permission[],
    entry: RecordEntry,
  ): Promise<Permission[]> {
    const permissions = await this.check(user, patientProfileId, anyOf, entry);
    await this.auditService.record(user, { ...entry, patientProfileId });
    return permissions;
  }

  /** For changes only the doctor of the visit may make. */
  async edit(
    user: AuthUser,
    visit: { doctorId: string; patientProfileId: string },
    entry: Omit<RecordEntry, 'action'>,
  ): Promise<void> {
    const edit: RecordEntry = { ...entry, action: 'RECORD_EDIT' };
    if (visit.doctorId !== user.id) {
      await this.refuse(user, visit.patientProfileId, edit);
    }
    await this.auditService.record(user, {
      ...edit,
      patientProfileId: visit.patientProfileId,
    });
  }

  /** open(), then only the fields of `data` the person may see. */
  async read<T>(
    user: AuthUser,
    patientProfileId: string,
    anyOf: Permission[],
    entry: RecordEntry,
    data: T,
  ): Promise<T> {
    return redact(data, await this.open(user, patientProfileId, anyOf, entry));
  }

  /** The answer to a change, for somebody whose access was checked before it. */
  redactFor<T>(permissions: readonly Permission[], data: T): T {
    return redact(data, permissions);
  }

  /** For lists of visits: hides what only the treating doctor may see. */
  redactOthers<T extends { doctorId: string }>(user: AuthUser, rows: T[]): T[] {
    if (
      !user.roles.includes(StaffRole.DOCTOR) ||
      user.permissions.includes('emr.read.all')
    ) {
      return rows;
    }
    const permissions = permissionsBesidesDoctor(user);
    return rows.map((row) =>
      row.doctorId === user.id ? row : redact(row, permissions),
    );
  }
}
