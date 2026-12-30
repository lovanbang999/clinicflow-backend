import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DiseaseReport, NotificationType, Prisma } from '@prisma/client';
import { dayOf } from 'src/common/dto/fields';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import { CLINIC_TIMEZONE } from 'src/common/utils/date.util';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { VisitReader } from 'src/core/visits/visit-reader';
import { AuditService } from 'src/modules/access/audit.service';
import type { AuditAction } from 'src/modules/access/audit.service';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { DiseaseReportedDto } from './safety.dto';

const HOUR_MS = 3_600_000;
/** The health station has to know within a day. */
const REPORT_WITHIN_HOURS = 24;
const REMIND_HOURS_BEFORE = 4;
const LIST = 'NOTIFIABLE_DISEASES';

const dueAt = ({ detectedAt }: Pick<DiseaseReport, 'detectedAt'>) =>
  new Date(detectedAt.getTime() + REPORT_WITHIN_HOURS * HOUR_MS);

const timeOf = (date: Date) =>
  date.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: CLINIC_TIMEZONE,
  });

const withVisit = {
  visit: {
    select: {
      id: true,
      code: true,
      visitDate: true,
      doctorId: true,
      doctor: { select: { fullName: true } },
      orders: {
        where: { resultText: { not: null } },
        select: { id: true, serviceId: true, serviceName: true },
      },
      patientProfile: {
        select: {
          id: true,
          fullName: true,
          patientCode: true,
          dateOfBirth: true,
          gender: true,
          phone: true,
          address: true,
          occupation: true,
          workplace: true,
        },
      },
    },
  },
} satisfies Prisma.DiseaseReportInclude;

/** Notifiable diseases: the call to the station, then the national system. */
@Injectable()
export class DiseasesService {
  private readonly logger = new Logger(DiseasesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly reader: VisitReader,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  /** Those of the doctor's own patients, or of everybody for the lead. */
  private mine(user: AuthUser): Prisma.DiseaseReportWhereInput {
    return user.permissions.includes('emr.read.all')
      ? {}
      : { visit: { doctorId: user.id } };
  }

  /** Nobody called the station yet. The red bar on top of the screens. */
  async waiting(user: AuthUser) {
    return this.shown({
      ...this.mine(user),
      withdrawnAt: null,
      reportedAt: null,
    });
  }

  async list(user: AuthUser) {
    const [reports, list, station] = await Promise.all([
      this.shown(this.mine(user)),
      this.diseases(),
      this.station(),
    ]);
    return { reports, list, station };
  }

  /** Whom to call. The owner writes it in the settings. */
  private async station() {
    const rows = await this.prisma.systemConfig.findMany({
      where: {
        key: { in: ['clinic.healthStationName', 'clinic.healthStationPhone'] },
      },
    });
    const valueOf = (key: string) =>
      rows.find((r) => r.key === `clinic.${key}`)?.value || null;
    return {
      name: valueOf('healthStationName'),
      phone: valueOf('healthStationPhone'),
    };
  }

  private async shown(where: Prisma.DiseaseReportWhereInput) {
    const reports = await this.prisma.diseaseReport.findMany({
      where,
      include: withVisit,
      orderBy: { detectedAt: 'asc' },
      take: 300,
    });
    const names = await this.reader.names(
      reports.flatMap((r) => [
        r.reportedById,
        r.caseCodeById,
        r.correctedById,
        r.withdrawnById,
      ]),
    );
    const nameOf = (id: string | null) => names.get(id ?? '') ?? null;
    return reports.map((report) => {
      const due = dueAt(report);
      return {
        ...report,
        dueAt: due,
        isUrgent: due.getTime() - Date.now() <= REMIND_HOURS_BEFORE * HOUR_MS,
        isLate: !!report.reportedAt && report.reportedAt > due,
        step: report.withdrawnAt
          ? 'WITHDRAWN'
          : !report.reportedAt
            ? 'REPORT'
            : report.caseCode
              ? 'DONE'
              : 'CASE_CODE',
        reportedBy: nameOf(report.reportedById),
        caseCodeBy: nameOf(report.caseCodeById),
        correctedBy: nameOf(report.correctedById),
        withdrawnBy: nameOf(report.withdrawnById),
      };
    });
  }

  async reported(id: string, dto: DiseaseReportedDto, user: AuthUser) {
    const report = await this.find(id, user);
    const { onsetOn, how, ...rest } = dto;
    if (dayOf(onsetOn) > report.visit.visitDate) {
      throw new ApiException(
        'DISEASE.ONSET',
        'The first symptoms came before the visit',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    await this.change(
      report,
      { reportedAt: null, withdrawnAt: null },
      {
        ...rest,
        onsetOn: dayOf(onsetOn),
        reportedHow: how,
        reportedAt: new Date(),
        reportedById: user.id,
      },
      'DISEASE.REPORTED',
    );
    return this.logged(user, report, 'DISEASE_REPORT', { to: dto.receivedBy });
  }

  /** The number the national system gave the case. */
  async caseCode(id: string, code: string, user: AuthUser) {
    const report = await this.find(id, user);
    await this.change(
      report,
      { reportedAt: { not: null }, caseCode: null },
      { caseCode: code, caseCodeAt: new Date(), caseCodeById: user.id },
      'DISEASE.REPORT_FIRST',
    );
    return this.logged(user, report, 'DISEASE_CASE_CODE', { code });
  }

  /** It turned out to be something else after the station knew. */
  async correct(id: string, correction: string, user: AuthUser) {
    const report = await this.find(id, user);
    await this.change(
      report,
      { reportedAt: { not: null } },
      { correction, correctedAt: new Date(), correctedById: user.id },
      'DISEASE.REPORT_FIRST',
    );
    return this.logged(user, report, 'DISEASE_CORRECT', { correction });
  }

  /** It turned out to be something else before anybody called. */
  async withdraw(id: string, reason: string, user: AuthUser) {
    const report = await this.find(id, user);
    await this.change(
      report,
      { reportedAt: null, withdrawnAt: null },
      {
        withdrawnReason: reason,
        withdrawnAt: new Date(),
        withdrawnById: user.id,
      },
      'DISEASE.REPORTED',
    );
    return this.logged(user, report, 'DISEASE_WITHDRAW', { reason });
  }

  private async find(id: string, user: AuthUser) {
    const report = await this.prisma.diseaseReport.findFirst({
      where: { id, ...this.mine(user) },
      include: withVisit,
    });
    if (report) return report;
    throw new ApiException(
      'DISEASE.UNKNOWN',
      'There is no such report',
      HttpStatus.NOT_FOUND,
    );
  }

  /** Two people may do the same step: the second one hears about it. */
  private async change(
    { id }: DiseaseReport,
    still: Prisma.DiseaseReportWhereInput,
    data: Prisma.DiseaseReportUpdateManyMutationInput,
    code: string,
  ) {
    const { count } = await this.prisma.diseaseReport.updateMany({
      where: { id, ...still },
      data,
    });
    if (count > 0) return;
    throw new ApiException(
      code,
      'The report is at another step by now',
      HttpStatus.CONFLICT,
    );
  }

  private async logged(
    user: AuthUser,
    report: Prisma.DiseaseReportGetPayload<{ include: typeof withVisit }>,
    action: AuditAction,
    detail: Record<string, string>,
  ) {
    await this.audit.record(user, {
      action,
      entityType: 'DiseaseReport',
      entityId: report.id,
      patientProfileId: report.visit.patientProfile.id,
      detail: { code: report.code, ...detail },
    });
    return this.list(user);
  }

  // ── The list of diseases ───────────────────────────────────────────────

  private async diseases() {
    const [diseases, signed] = await Promise.all([
      this.prisma.notifiableDisease.findMany({ orderBy: { code: 'asc' } }),
      this.prisma.signOff.findFirst({
        where: { subject: LIST },
        orderBy: { signedAt: 'desc' },
      }),
    ]);
    const names = await this.reader.names([signed?.signedById]);
    return {
      diseases,
      signedAt: signed?.signedAt ?? null,
      signedBy: names.get(signed?.signedById ?? '') ?? null,
    };
  }

  /** The names come from the ICD-10 catalogue, never from the request. */
  async signList(codes: string[], user: AuthUser) {
    const [known, listed] = await Promise.all([
      this.prisma.icd10Code.findMany({
        where: { code: { in: codes } },
        select: { code: true, name: true },
      }),
      this.prisma.notifiableDisease.findMany({
        where: { code: { in: codes } },
        select: { code: true, name: true },
      }),
    ]);
    const names = new Map(
      [...known, ...listed].map((d) => [d.code, d.name] as const),
    );
    const unknown = codes.filter((code) => !names.has(code));
    if (unknown.length > 0) {
      throw new ApiException(
        'DISEASE.CODE_UNKNOWN',
        `Not in the ICD-10 catalogue: ${unknown.join(', ')}`,
        HttpStatus.UNPROCESSABLE_ENTITY,
        undefined,
        { codes: unknown.join(', ') },
      );
    }
    const content = codes.map((code) => ({ code, name: names.get(code)! }));
    await this.prisma.$transaction([
      this.prisma.notifiableDisease.updateMany({
        where: { code: { notIn: codes } },
        data: { isActive: false },
      }),
      ...content.map((disease) =>
        this.prisma.notifiableDisease.upsert({
          where: { code: disease.code },
          create: disease,
          update: { isActive: true },
        }),
      ),
      this.prisma.signOff.create({
        data: { subject: LIST, content, signedById: user.id },
      }),
    ]);
    await this.audit.record(user, {
      action: 'DISEASE_LIST_SIGN',
      entityType: 'NotifiableDisease',
      detail: { count: codes.length },
    });
    return this.list(user);
  }

  // ── Four hours left ────────────────────────────────────────────────────

  @Cron(CronExpression.EVERY_5_MINUTES)
  async remind(now = new Date()): Promise<number> {
    const hours = REPORT_WITHIN_HOURS - REMIND_HOURS_BEFORE;
    const open = {
      reportedAt: null,
      withdrawnAt: null,
      remindedAt: null,
    };
    const reports = await this.prisma.diseaseReport.findMany({
      where: {
        ...open,
        detectedAt: { lte: new Date(now.getTime() - hours * HOUR_MS) },
      },
      include: { visit: { select: { code: true, doctorId: true } } },
    });
    let told = 0;
    for (const { id, visit, ...report } of reports) {
      // Two servers may run this: only one of them gets the row
      const { count } = await this.prisma.diseaseReport.updateMany({
        where: { id, ...open },
        data: { remindedAt: now },
      });
      if (count === 0) continue;
      told += 1;
      const notice = {
        code: 'DISEASE_DUE' as const,
        params: {
          visitCode: visit.code,
          time: timeOf(dueAt(report)),
        },
        type: NotificationType.SYSTEM,
        metadata: { diseaseReportId: id },
      };
      try {
        await this.notifications.createInAppNotification({
          userId: visit.doctorId,
          ...notice,
        });
      } catch (error) {
        this.logger.error('Could not remind the doctor', error);
      }
      await this.notifications.notifyRole({ role: 'CLINICAL_LEAD', ...notice });
    }
    return told;
  }
}
