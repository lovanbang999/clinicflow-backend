import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { AuthUser } from 'src/common/types/express';
import {
  I_ACCESS_REPOSITORY,
  IAccessRepository,
} from 'src/core/database/interfaces/access.repository.interface';

/** What somebody did. Kept short and stable: the log is searched by these. */
export const AUDIT_ACTIONS = [
  'RECORD_VIEW',
  'RECORD_EDIT',
  'RECORD_PRINT',
  'RECORD_EXPORT',
  'RECORD_DENIED',
  'PATIENT_EDIT',
  'PATIENT_MERGE',
  'PATIENT_UNMERGE',
  'EMERGENCY_OPEN',
  'EMERGENCY_REVIEW',
  'PAGE_DENIED',
  'STAFF_CREATE',
  'STAFF_ROLES',
  'STAFF_PASSWORD_RESET',
  'STAFF_LOCK',
  'STAFF_UNLOCK',
  'REPORT_EXPORT',
  'PRICE_CHANGE',
  'CATALOGUE_STOP',
  'CATALOGUE_RESUME',
  'SETTINGS_CHANGE',
  'LIMITS_SIGN',
  'REVIEW_DONE',
  'INCIDENT_CALL',
  'INCIDENT_SAVE',
  'INCIDENT_CLOSE',
  'DISEASE_REPORT',
  'DISEASE_CASE_CODE',
  'DISEASE_CORRECT',
  'DISEASE_WITHDRAW',
  'DISEASE_LIST_SIGN',
  'DATA_REQUEST_NEW',
  'DATA_REQUEST_DONE',
  'DUTY_CHANGE',
  'FAMILY_ADD',
  'FAMILY_REMOVE',
  'FAMILY_VERIFY',
  'FAMILY_REFUSE',
  'PHONE_CHANGE',
  'PHONE_CHECKED',
  'CONSENT_CHANGE',
  'ALLERGY_REPORT',
  'SCREEN_CHANGE',
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export interface AuditEntry {
  action: AuditAction;
  entityType: string;
  entityId?: string;
  patientProfileId?: string;
  detail?: Prisma.InputJsonValue;
}

@Injectable()
export class AuditService {
  constructor(
    @Inject(I_ACCESS_REPOSITORY)
    private readonly accessRepository: IAccessRepository,
  ) {}

  /**
   * Adds a line to the log. Callers wait for it: when it cannot be written, the
   * action fails, so nobody reads a record without leaving a trace.
   */
  async record(actor: AuthUser, entry: AuditEntry): Promise<void> {
    await this.accessRepository.addAuditLog({
      actorId: actor.id,
      actorRoles: actor.roles.join(',') || actor.accountType,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      patientProfileId: entry.patientProfileId,
      newValue: entry.detail,
      ipAddress: actor.ip?.replace(/^::ffff:/, ''),
      userAgent: actor.userAgent?.slice(0, 500),
    });
  }
}
