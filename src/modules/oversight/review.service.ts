import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import { getClinicTodayUtc } from 'src/common/utils/date.util';
import { buildPagination, getSkip } from 'src/common/utils/pagination.util';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { VisitReader } from 'src/core/visits/visit-reader';
import { AuditService } from 'src/modules/access/audit.service';
import { EmergencyAccessService } from 'src/modules/access/emergency-access.service';
import {
  FINDINGS,
  Finding,
  Found,
  TONES,
  findingsOf,
  keyOf,
  reviewedVisit,
} from './findings';
import { limitProblem } from './limits';
import { LimitsDto } from './oversight.dto';

const DAY_MS = 86_400_000;
/** Older records were looked at when they were new. */
const LOOK_BACK_DAYS = 90;
const PER_PAGE = 20;
const LIMITS = 'CRITICAL_LIMITS';
const EMERGENCY = 'EMERGENCY:';

const numberOf = (value: Prisma.Decimal | null) =>
  value === null ? null : Number(value);

/** The clinical lead looks and reminds. Only the doctor changes a record. */
@Injectable()
export class ReviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reader: VisitReader,
    private readonly audit: AuditService,
    private readonly emergencies: EmergencyAccessService,
  ) {}

  async findings(now = new Date()) {
    const since = new Date(
      getClinicTodayUtc(now).getTime() - LOOK_BACK_DAYS * DAY_MS,
    );
    const [visits, marks, emergencies] = await Promise.all([
      this.prisma.visit.findMany({
        where: { visitDate: { gte: since } },
        select: reviewedVisit,
      }),
      this.prisma.reviewMark.findMany({ select: { key: true } }),
      this.prisma.emergencyAccess.findMany({
        where: { reviewedAt: null },
        include: {
          user: { select: { id: true, fullName: true } },
          patientProfile: {
            select: { id: true, fullName: true, patientCode: true },
          },
        },
      }),
    ]);
    const seen = new Set(marks.map((m) => m.key));
    const row = (found: Found, key: string) => ({
      key,
      finding: found.finding,
      tone: TONES[found.finding],
      fields: found.fields,
    });
    const rows = [
      ...visits.flatMap((visit) => {
        const { id, fullName, patientCode } = visit.patientProfile;
        return findingsOf(visit)
          .map((found) => row(found, keyOf(visit.id, found)))
          .filter(({ key }) => !seen.has(key))
          .map((found) => ({
            ...found,
            visitId: visit.id as string | null,
            visitCode: visit.code as string | null,
            patient: { id, fullName, patientCode },
            who: visit.doctor.fullName,
            at: visit.visitDate,
            note: null as string | null,
          }));
      }),
      ...emergencies.map((access) => ({
        ...row(
          { finding: 'EMERGENCY', version: '', fields: [] },
          `${EMERGENCY}${access.id}`,
        ),
        visitId: null,
        visitCode: null,
        patient: access.patientProfile,
        who: access.user.fullName,
        at: access.createdAt,
        note: access.reason,
      })),
    ];
    const rank = (finding: Finding) => FINDINGS.indexOf(finding);
    const weight = { BAD: 0, WARN: 1, INFO: 2 };
    return rows.sort(
      (a, b) =>
        weight[a.tone] - weight[b.tone] ||
        b.at.getTime() - a.at.getTime() ||
        rank(a.finding) - rank(b.finding),
    );
  }

  /** Looked at. An emergency access is closed where the doctor sees it too. */
  async reviewed(key: string, user: AuthUser) {
    const finding = (await this.findings()).find((f) => f.key === key);
    if (!finding) {
      throw new ApiException(
        'REVIEW.GONE',
        'Somebody has looked at this already',
        HttpStatus.CONFLICT,
      );
    }
    if (key.startsWith(EMERGENCY)) {
      await this.emergencies.review(user, key.slice(EMERGENCY.length));
    } else {
      await this.prisma.reviewMark.createMany({
        data: { key, reviewedById: user.id },
        skipDuplicates: true,
      });
      await this.audit.record(user, {
        action: 'REVIEW_DONE',
        entityType: 'Visit',
        entityId: finding.visitId ?? undefined,
        patientProfileId: finding.patient.id,
        detail: { finding: finding.finding },
      });
    }
    return this.findings();
  }

  async signed(page = 1) {
    const where = { signedAt: { not: null } };
    const [visits, total] = await Promise.all([
      this.prisma.visit.findMany({
        where,
        select: {
          id: true,
          code: true,
          visitDate: true,
          signedAt: true,
          doctor: { select: { id: true, fullName: true } },
          patientProfile: {
            select: { id: true, fullName: true, patientCode: true },
          },
          medicalRecord: {
            select: { diagnosisCode: true, diagnosisName: true },
          },
        },
        orderBy: [{ signedAt: 'desc' }, { id: 'asc' }],
        skip: getSkip(page, PER_PAGE),
        take: PER_PAGE,
      }),
      this.prisma.visit.count({ where }),
    ]);
    return { visits, pagination: buildPagination(total, page, PER_PAGE) };
  }

  // ── Limits that raise an alarm ─────────────────────────────────────────

  async limits() {
    const [parameters, last] = await Promise.all([
      this.prisma.serviceParameter.findMany({
        where: { service: { isActive: true, deletedAt: null } },
        include: { service: { select: { id: true, name: true } } },
        orderBy: [{ service: { name: 'asc' } }, { sortOrder: 'asc' }],
      }),
      this.prisma.signOff.findFirst({
        where: { subject: LIMITS },
        orderBy: { signedAt: 'desc' },
      }),
    ]);
    const names = await this.reader.names([last?.signedById]);
    return {
      signedAt: last?.signedAt ?? null,
      signedBy: names.get(last?.signedById ?? '') ?? null,
      waiting: parameters.filter((p) => !p.criticalSignedAt).length,
      limits: parameters.map((p) => ({
        id: p.id,
        code: p.code,
        name: p.name,
        nameEn: p.nameEn,
        unit: p.unit,
        low: numberOf(p.low),
        high: numberOf(p.high),
        criticalLow: numberOf(p.criticalLow),
        criticalHigh: numberOf(p.criticalHigh),
        isSigned: !!p.criticalSignedAt,
        service: p.service,
      })),
    };
  }

  /** From this moment results are judged by them. */
  async signLimits({ limits }: LimitsDto, user: AuthUser) {
    const known = (await this.limits()).limits;
    const wanted = new Map(limits.map((l) => [l.id, l]));
    if (known.length !== wanted.size || known.some((p) => !wanted.has(p.id))) {
      throw new ApiException(
        'LIMITS.CHANGED',
        'The tests have changed. Open the list again and check it',
        HttpStatus.CONFLICT,
      );
    }
    const content = known.map(({ id, code, name, unit, low, high }) => {
      const limit = {
        low: wanted.get(id)?.low ?? null,
        high: wanted.get(id)?.high ?? null,
      };
      const problem = limitProblem({ code, low, high }, limit);
      if (problem) {
        throw new ApiException(
          problem,
          `${name}: these limits cannot be used`,
          HttpStatus.UNPROCESSABLE_ENTITY,
          undefined,
          { name },
        );
      }
      return { id, code, name, unit, ...limit };
    });
    const signedAt = new Date();
    await this.prisma.$transaction([
      ...content.map(({ id, low, high }) =>
        this.prisma.serviceParameter.update({
          where: { id },
          data: {
            criticalLow: low,
            criticalHigh: high,
            criticalSignedAt: signedAt,
            criticalSignedById: user.id,
          },
        }),
      ),
      this.prisma.signOff.create({
        data: { subject: LIMITS, content, signedById: user.id, signedAt },
      }),
    ]);
    await this.audit.record(user, {
      action: 'LIMITS_SIGN',
      entityType: 'ServiceParameter',
      detail: { count: content.length },
    });
    return this.limits();
  }
}
