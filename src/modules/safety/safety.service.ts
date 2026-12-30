import { HttpStatus, Injectable } from '@nestjs/common';
import { NotificationType, StaffRole } from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import { formatSequenceCode } from 'src/common/utils/code.util';
import { getClinicDateString } from 'src/common/utils/date.util';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { SequenceService } from 'src/core/database/sequence.service';
import { VisitReader } from 'src/core/visits/visit-reader';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { NewIncidentDto, SEVERE } from './safety.dto';

const HOUR_MS = 3_600_000;
/** The health station has to know within a day. */
const REPORT_WITHIN_HOURS = 24;

const visitRow = {
  select: {
    id: true,
    code: true,
    doctorId: true,
    patientProfile: {
      select: { id: true, fullName: true, patientCode: true },
    },
  },
} as const;

/** What must not be forgotten: incidents, notifiable diseases, dangerous results. */
@Injectable()
export class SafetyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequence: SequenceService,
    private readonly reader: VisitReader,
    private readonly notifications: NotificationsService,
  ) {}

  // ── Incidents ──────────────────────────────────────────────────────────

  async report(dto: NewIncidentDto, user: AuthUser) {
    if (dto.kind === 'DRUG_REACTION' && !dto.medicine) {
      throw new ApiException(
        'INCIDENT.MEDICINE_NEEDED',
        'Write the name and batch of the medicine',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    const prefix = `SC${getClinicDateString().slice(2, 4)}-`;
    const incident = await this.prisma.incident.create({
      data: {
        ...dto,
        happenedAt: new Date(dto.happenedAt),
        number: formatSequenceCode(
          prefix,
          await this.sequence.generateNextSequence(prefix),
        ),
        reportedById: user.id,
      },
    });
    if (SEVERE.includes(dto.level)) {
      await this.notifications.notifyRole({
        role: StaffRole.CLINICAL_LEAD,
        code: 'INCIDENT_SEVERE',
        params: { number: incident.number, level: incident.level },
        type: NotificationType.SYSTEM,
        metadata: { incidentId: incident.id },
      });
    }
    return incident;
  }

  /** The lead sees all of them, everybody else their own reports. */
  async incidents(user: AuthUser) {
    const seesAll = user.permissions.includes('emergency.review');
    const incidents = await this.prisma.incident.findMany({
      where: seesAll ? {} : { reportedById: user.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const names = await this.reader.names(incidents.map((i) => i.reportedById));
    return incidents.map((i) => ({
      ...i,
      reportedBy: names.get(i.reportedById) ?? null,
    }));
  }

  // ── Notifiable diseases ────────────────────────────────────────────────

  /** Of the doctor's own patients, or of everybody for the lead. */
  async diseases(user: AuthUser) {
    const reports = await this.prisma.diseaseReport.findMany({
      where: {
        withdrawnAt: null,
        reportedAt: null,
        ...(!user.permissions.includes('emr.read.all') && {
          visit: { doctorId: user.id },
        }),
      },
      include: { visit: visitRow },
      orderBy: { detectedAt: 'asc' },
    });
    return reports.map(({ detectedAt, ...report }) => {
      const dueAt = new Date(
        detectedAt.getTime() + REPORT_WITHIN_HOURS * HOUR_MS,
      );
      return {
        ...report,
        detectedAt,
        dueAt,
        isUrgent: dueAt.getTime() - Date.now() <= 4 * HOUR_MS,
      };
    });
  }

  async diseaseReported(id: string, how: string, user: AuthUser) {
    const { count } = await this.prisma.diseaseReport.updateMany({
      where: {
        id,
        reportedAt: null,
        withdrawnAt: null,
        ...(!user.permissions.includes('emr.read.all') && {
          visit: { doctorId: user.id },
        }),
      },
      data: { reportedAt: new Date(), reportedById: user.id, reportedHow: how },
    });
    if (count === 0) {
      throw new ApiException(
        'DISEASE.REPORTED',
        'This was already reported',
        HttpStatus.CONFLICT,
      );
    }
    return this.diseases(user);
  }

  // ── The red bars on top of every screen ────────────────────────────────

  async alerts(user: AuthUser) {
    const can = (p: AuthUser['permissions'][number]) =>
      user.permissions.includes(p);
    const [critical, diseases, severeIncidents] = await Promise.all([
      this.critical(user),
      can('disease.report') ? this.diseases(user) : [],
      can('emergency.review')
        ? this.prisma.incident.findMany({
            where: { status: 'OPEN', level: { in: SEVERE } },
            select: { id: true, number: true, level: true, createdAt: true },
            orderBy: { createdAt: 'asc' },
          })
        : [],
    ]);
    return { critical, diseases, severeIncidents };
  }

  /** The doctor, whoever found it until they called, and later the lead. */
  private async critical(user: AuthUser) {
    const isLead = user.permissions.includes('emr.read.all');
    const alerts = await this.prisma.criticalAlert.findMany({
      where: {
        acknowledgedAt: null,
        OR: [
          { doctorId: user.id },
          { raisedById: user.id, calledAt: null },
          ...(isLead ? [{ escalatedAt: { not: null } }] : []),
        ],
      },
      include: {
        order: {
          select: {
            serviceId: true,
            serviceName: true,
            visit: {
              select: {
                patientProfile: { select: { fullName: true } },
              },
            },
          },
        },
      },
      orderBy: { raisedAt: 'asc' },
    });
    return alerts.map(({ order, ...alert }) => ({
      ...alert,
      serviceId: order.serviceId,
      serviceName: order.serviceName,
      patientName: order.visit?.patientProfile.fullName ?? '',
      isMine: alert.doctorId === user.id,
    }));
  }
}
