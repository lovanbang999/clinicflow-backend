import { EmergencyAccess, Prisma } from '@prisma/client';

export const I_ACCESS_REPOSITORY = 'IAccessRepository';

export const EmergencyAccessInclude = {
  user: { select: { id: true, fullName: true, username: true } },
  reviewer: { select: { id: true, fullName: true } },
  patientProfile: { select: { id: true, fullName: true, patientCode: true } },
} as const;

export type EmergencyAccessDetail = Prisma.EmergencyAccessGetPayload<{
  include: typeof EmergencyAccessInclude;
}>;

export type AuditLogEntry = Prisma.AuditLogGetPayload<{
  include: {
    actor: { select: { id: true; fullName: true; username: true } };
  };
}> & { patient: { fullName: string; patientCode: string } | null };

export interface AuditLogFilter {
  actorId?: string;
  patientProfileId?: string;
  action?: string;
  search?: string;
  from?: Date;
  to?: Date;
  skip: number;
  take: number;
}

export interface IAccessRepository {
  /** Has (or had) a visit with this doctor, or a service this doctor performs. */
  isInCareOf(doctorId: string, patientProfileId: string): Promise<boolean>;
  /** Their own profile, or a relative whose papers the front desk has checked. */
  mayOpenAsPatient(userId: string, patientProfileId: string): Promise<boolean>;

  addAuditLog(data: Prisma.AuditLogUncheckedCreateInput): Promise<void>;
  findAuditLogs(filter: AuditLogFilter): Promise<[AuditLogEntry[], number]>;

  hasActiveEmergencyAccess(
    userId: string,
    patientProfileId: string,
  ): Promise<boolean>;
  createEmergencyAccess(
    data: Prisma.EmergencyAccessUncheckedCreateInput,
  ): Promise<EmergencyAccessDetail>;
  findActiveEmergencyAccesses(userId: string): Promise<EmergencyAccessDetail[]>;
  findEmergencyAccesses(
    reviewed: boolean | undefined,
    skip: number,
    take: number,
  ): Promise<[EmergencyAccessDetail[], number]>;
  findEmergencyAccess(id: string): Promise<EmergencyAccess | null>;
  /** False when somebody else reviewed it first. */
  reviewEmergencyAccess(
    id: string,
    reviewerId: string,
    note?: string,
  ): Promise<boolean>;
  /** Exact match only, so it cannot be used to browse the patient list. */
  findPatientByCodeOrPhone(codeOrPhone: string): Promise<{
    id: string;
    userId: string | null;
    fullName: string;
    patientCode: string;
    dateOfBirth: Date | null;
    gender: string | null;
  } | null>;
  findPatientUserId(patientProfileId: string): Promise<{
    userId: string | null;
  } | null>;
}
