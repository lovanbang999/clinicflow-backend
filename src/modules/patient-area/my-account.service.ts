import { Injectable } from '@nestjs/common';
import type { AuthUser } from 'src/common/types/express';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { logConsents } from 'src/core/patients/consents';
import { VisitRecords } from 'src/core/visits/visit-records';
import { AuditService } from 'src/modules/access/audit.service';
import { FamilyService } from 'src/modules/access/family.service';
import { ComplianceService } from 'src/modules/oversight/compliance.service';
import {
  ConsentsDto,
  MyDataRequestDto,
  ReportAllergyDto,
} from './dto/patient-area.dto';

const LOG_SIZE = 50;
/** What counts as opening the record. Changes of a phone number do not. */
const OPENED = [
  'RECORD_VIEW',
  'RECORD_EDIT',
  'RECORD_PRINT',
  'RECORD_EXPORT',
  'EMERGENCY_OPEN',
];

const accountRow = {
  id: true,
  patientCode: true,
  fullName: true,
  dateOfBirth: true,
  gender: true,
  phone: true,
  address: true,
  occupation: true,
  nationalId: true,
  emergencyContactName: true,
  emergencyContactPhone: true,
  emergencyContactRelation: true,
  allergyStatus: true,
  allergyList: {
    select: {
      id: true,
      substance: true,
      reaction: true,
      needsConfirming: true,
    },
    orderBy: { createdAt: 'asc' },
  },
  chronicConditions: true,
  familyHistory: true,
  bloodType: true,
  dataNoticeAt: true,
  allowsReminders: true,
  messageChannel: true,
  allowsStatistics: true,
  user: { select: { loginPhone: true } },
} as const;

/** What the clinic keeps about the account holder, and what they decide about it. */
@Injectable()
export class MyAccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly records: VisitRecords,
    private readonly audit: AuditService,
    private readonly compliance: ComplianceService,
  ) {}

  async account(user: AuthUser) {
    const { user: login, ...profile } =
      await this.prisma.patientProfile.findUniqueOrThrow({
        where: { userId: user.id },
        select: accountRow,
      });
    const [consents, requests, log] = await Promise.all([
      this.prisma.consent.findMany({
        where: { patientProfileId: profile.id },
        select: { purpose: true, given: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.dataRequest.findMany({
        where: { patientProfileId: profile.id },
        select: {
          id: true,
          number: true,
          kind: true,
          detail: true,
          receivedAt: true,
          dueOn: true,
          status: true,
          result: true,
        },
        orderBy: { receivedAt: 'desc' },
      }),
      this.prisma.auditLog.findMany({
        where: {
          patientProfileId: profile.id,
          action: { in: OPENED },
          actor: { accountType: 'STAFF' },
        },
        select: {
          id: true,
          action: true,
          actorRoles: true,
          createdAt: true,
          actor: { select: { fullName: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: LOG_SIZE,
      }),
    ]);
    const since = (purpose: string) =>
      consents.find((c) => c.purpose === purpose)?.createdAt ?? null;
    return {
      ...profile,
      // Enough to recognise it; the screen may be read over a shoulder
      nationalId: profile.nationalId?.slice(-4) ?? null,
      loginPhone: login?.loginPhone ?? null,
      remindersSince: since('REMINDERS'),
      statisticsSince: since('STATISTICS'),
      requests,
      openedBy: log.map(({ actor, actorRoles, ...line }) => ({
        ...line,
        by: actor?.fullName ?? null,
        roles: actorRoles?.split(',') ?? [],
      })),
    };
  }

  async setConsents(dto: ConsentsDto, user: AuthUser) {
    const id = await this.prisma.$transaction(async (tx) => {
      const before = await tx.patientProfile.findUniqueOrThrow({
        where: { userId: user.id },
        select: {
          id: true,
          dataNoticeAt: true,
          allowsReminders: true,
          allowsStatistics: true,
        },
      });
      await tx.patientProfile.update({ where: { id: before.id }, data: dto });
      await logConsents(tx, before.id, before, { ...before, ...dto }, user.id);
      return before.id;
    });
    await this.audit.record(user, {
      action: 'CONSENT_CHANGE',
      entityType: 'PatientProfile',
      entityId: id,
      patientProfileId: id,
      detail: { ...dto },
    });
    return this.account(user);
  }

  async askAboutData(dto: MyDataRequestDto, user: AuthUser) {
    const { id } = await this.prisma.patientProfile.findUniqueOrThrow({
      where: { userId: user.id },
      select: { id: true },
    });
    await this.compliance.receive({ ...dto, patientProfileId: id }, user);
    return this.account(user);
  }

  /** The doctor sees it at once. Somebody asks again at the next visit. */
  async reportAllergy(dto: ReportAllergyDto, user: AuthUser): Promise<null> {
    const { patientProfileId, substance, reaction } = dto;
    await this.family.requireOpen(user, patientProfileId);
    await this.records.reportAllergy(
      patientProfileId,
      { substance, reaction },
      user.id,
    );
    await this.audit.record(user, {
      action: 'ALLERGY_REPORT',
      entityType: 'PatientAllergy',
      entityId: patientProfileId,
      patientProfileId,
    });
    return null;
  }
}
