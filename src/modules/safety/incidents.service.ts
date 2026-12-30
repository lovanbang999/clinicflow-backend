import { HttpStatus, Injectable } from '@nestjs/common';
import { Incident, NotificationType, StaffRole } from '@prisma/client';
import { dayOf } from 'src/common/dto/fields';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import { formatSequenceCode } from 'src/common/utils/code.util';
import { getClinicDateString } from 'src/common/utils/date.util';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { SequenceService } from 'src/core/database/sequence.service';
import { VisitReader } from 'src/core/visits/visit-reader';
import { AuditService } from 'src/modules/access/audit.service';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import {
  IncidentCallDto,
  IncidentReviewDto,
  NewIncidentDto,
  SEVERE,
} from './safety.dto';

const HOUR_MS = 3_600_000;
const SHORTEST_ANSWER = 5;

const dayText = (day?: Date | null) => day?.toISOString().slice(0, 10);

/** Circular 43/2018: a severe one is phoned through within the hour. */
export const callDue = (incident: Pick<Incident, 'createdAt'>) =>
  new Date(incident.createdAt.getTime() + HOUR_MS);

/** The first thing that is still missing before an incident can be closed. */
export function closeProblem(
  incident: Pick<Incident, 'level' | 'calledAt'> & {
    cause?: string | null;
    prevention?: string | null;
    responsibleId?: string | null;
    dueOn?: unknown;
    sentOn?: unknown;
  },
): string | null {
  const isSevere = SEVERE.includes(incident.level);
  const isShort = (text?: string | null) =>
    (text ?? '').trim().length < SHORTEST_ANSWER;
  if (isSevere && !incident.calledAt) return 'INCIDENT.CALL_FIRST';
  if (isShort(incident.cause)) return 'INCIDENT.CAUSE_NEEDED';
  if (isShort(incident.prevention)) return 'INCIDENT.PREVENTION_NEEDED';
  if (!incident.responsibleId || !incident.dueOn) {
    return 'INCIDENT.RESPONSIBLE_NEEDED';
  }
  if (isSevere && !incident.sentOn) return 'INCIDENT.SEND_FIRST';
  return null;
}

/** Something went wrong: who reports it, and what the clinical lead does. */
@Injectable()
export class IncidentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequence: SequenceService,
    private readonly reader: VisitReader,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  async report(dto: NewIncidentDto, user: AuthUser) {
    if (dto.kind === 'DRUG_REACTION' && !dto.medicine) {
      this.refuse('INCIDENT.MEDICINE_NEEDED');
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
  async list(user: AuthUser) {
    const seesAll = user.permissions.includes('emergency.review');
    const incidents = await this.prisma.incident.findMany({
      where: seesAll ? {} : { reportedById: user.id },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const [names, patients] = await Promise.all([
      this.reader.names(
        incidents.flatMap((i) => [
          i.reportedById,
          i.calledById,
          i.responsibleId,
          i.closedById,
        ]),
      ),
      this.prisma.patientProfile.findMany({
        where: {
          id: { in: incidents.flatMap((i) => i.patientProfileId ?? []) },
        },
        select: {
          id: true,
          fullName: true,
          patientCode: true,
          dateOfBirth: true,
          gender: true,
        },
      }),
    ]);
    const nameOf = (id: string | null) => names.get(id ?? '') ?? null;
    return incidents.map((incident) => ({
      ...incident,
      isSevere: SEVERE.includes(incident.level),
      callDueAt: callDue(incident),
      patient: patients.find((p) => p.id === incident.patientProfileId) ?? null,
      reportedBy: nameOf(incident.reportedById),
      calledBy: nameOf(incident.calledById),
      responsible: nameOf(incident.responsibleId),
      closedBy: nameOf(incident.closedById),
    }));
  }

  /** Who can be made responsible for putting it right. */
  staff() {
    return this.prisma.user.findMany({
      where: { accountType: 'STAFF', isActive: true, deletedAt: null },
      select: { id: true, fullName: true, roles: true },
      orderBy: { fullName: 'asc' },
    });
  }

  async seen(id: string, user: AuthUser) {
    await this.prisma.incident.updateMany({
      where: { id, seenAt: null },
      data: { seenAt: new Date() },
    });
    return this.list(user);
  }

  async called(id: string, { to, at }: IncidentCallDto, user: AuthUser) {
    const incident = await this.open(id);
    const calledAt = new Date(at);
    if (calledAt < incident.happenedAt || calledAt > new Date()) {
      this.refuse('INCIDENT.CALL_TIME');
    }
    await this.prisma.incident.update({
      where: { id },
      data: {
        calledAt,
        calledTo: to,
        calledById: user.id,
        seenAt: incident.seenAt ?? new Date(),
      },
    });
    await this.log(user, incident, 'INCIDENT_CALL', { to, at });
    return this.list(user);
  }

  async review(id: string, dto: IncidentReviewDto, user: AuthUser) {
    const incident = await this.open(id);
    const { close, dueOn, sentOn, ...rest } = dto;
    const text = {
      cause: rest.cause || null,
      prevention: rest.prevention || null,
      responsibleId: rest.responsibleId ?? null,
      sentTo: rest.sentTo || null,
      dueOn: dueOn ? dayOf(dueOn) : null,
      sentOn: sentOn ? dayOf(sentOn) : null,
    };
    if (!text.sentOn !== !text.sentTo) this.refuse('INCIDENT.SENT_BOTH');
    if (
      sentOn &&
      (sentOn > getClinicDateString() ||
        sentOn < getClinicDateString(incident.happenedAt))
    ) {
      this.refuse('INCIDENT.SENT_ON');
    }
    if (text.responsibleId) {
      const staff = await this.prisma.user.count({
        where: { id: text.responsibleId, accountType: 'STAFF', isActive: true },
      });
      if (staff === 0) this.refuse('INCIDENT.RESPONSIBLE_NEEDED');
    }
    const problem =
      close &&
      closeProblem({ ...text, level: dto.level, calledAt: incident.calledAt });
    if (problem) this.refuse(problem);

    const { count } = await this.prisma.incident.updateMany({
      where: { id, closedAt: null },
      data: {
        ...text,
        level: dto.level,
        ...(dto.level !== incident.level && {
          reportedLevel: incident.reportedLevel ?? incident.level,
        }),
        seenAt: incident.seenAt ?? new Date(),
        ...(close && {
          status: 'CLOSED',
          closedAt: new Date(),
          closedById: user.id,
        }),
      },
    });
    if (count === 0) this.refuse('INCIDENT.CLOSED');
    await this.log(user, incident, close ? 'INCIDENT_CLOSE' : 'INCIDENT_SAVE', {
      level: dto.level,
      ...(dto.level !== incident.level && { before: incident.level }),
      dueOn: dayText(text.dueOn) ?? null,
    });
    return this.list(user);
  }

  private async open(id: string): Promise<Incident> {
    const incident = await this.prisma.incident.findUnique({ where: { id } });
    if (!incident) {
      throw new ApiException(
        'INCIDENT.UNKNOWN',
        'There is no such report',
        HttpStatus.NOT_FOUND,
      );
    }
    if (incident.closedAt) this.refuse('INCIDENT.CLOSED');
    return incident;
  }

  private log(
    user: AuthUser,
    incident: Incident,
    action: 'INCIDENT_CALL' | 'INCIDENT_SAVE' | 'INCIDENT_CLOSE',
    detail: Record<string, string | null>,
  ) {
    return this.audit.record(user, {
      action,
      entityType: 'Incident',
      entityId: incident.id,
      patientProfileId: incident.patientProfileId ?? undefined,
      detail: { number: incident.number, ...detail },
    });
  }

  private refuse(code: string): never {
    throw new ApiException(
      code,
      REASONS[code],
      code === 'INCIDENT.CLOSED'
        ? HttpStatus.CONFLICT
        : HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
}

const REASONS: Record<string, string> = {
  'INCIDENT.MEDICINE_NEEDED': 'Write the name and batch of the medicine',
  'INCIDENT.CALL_TIME': 'The call was after the incident and before now',
  'INCIDENT.CALL_FIRST': 'A severe incident has to be phoned through first',
  'INCIDENT.CAUSE_NEEDED': 'Write the cause',
  'INCIDENT.PREVENTION_NEEDED': 'Write how it is prevented',
  'INCIDENT.RESPONSIBLE_NEEDED': 'Say who does it and by when',
  'INCIDENT.SEND_FIRST': 'Send the report on paper first',
  'INCIDENT.SENT_BOTH': 'Write both the day and who received it',
  'INCIDENT.SENT_ON': 'The report was sent after the incident and before now',
  'INCIDENT.CLOSED': 'This report is closed',
};
