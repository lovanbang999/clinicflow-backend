import { HttpStatus, Injectable } from '@nestjs/common';
import { DataRequest, Prisma } from '@prisma/client';
import { dayOf } from 'src/common/dto/fields';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import { formatSequenceCode } from 'src/common/utils/code.util';
import {
  getClinicDateString,
  getClinicTodayUtc,
} from 'src/common/utils/date.util';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { SequenceService } from 'src/core/database/sequence.service';
import { VisitReader } from 'src/core/visits/visit-reader';
import { AuditService } from 'src/modules/access/audit.service';
import { DUTIES, Duty, EMR_DEADLINE, REQUEST_DAYS } from './duties';
import { missingDetails } from './findings';
import { DataRequestDoneDto, NewDataRequestDto } from './oversight.dto';

const DAY_MS = 86_400_000;
const MAX_NAMES = 5;
const patientSelect = {
  id: true,
  fullName: true,
  patientCode: true,
} satisfies Prisma.PatientProfileSelect;

/** What the law asks of the clinic itself, and what patients ask of it. */
@Injectable()
export class ComplianceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequence: SequenceService,
    private readonly reader: VisitReader,
    private readonly audit: AuditService,
  ) {}

  /** The owner gets the number of incomplete patients, the lead their names. */
  async overview(user: AuthUser) {
    const [marks, patients, lead, clinic, openRequests] = await Promise.all([
      this.prisma.dutyMark.findMany(),
      this.prisma.patientProfile.findMany({
        where: { mergedIntoId: null, visits: { some: {} } },
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.user.findFirst({
        where: { roles: { has: 'CLINICAL_LEAD' }, isActive: true },
        select: { fullName: true, licenseNumber: true },
      }),
      this.prisma.systemConfig.findMany({
        where: {
          key: {
            in: ['clinic.name', 'clinic.licenseNumber', 'clinic.facilityCode'],
          },
        },
      }),
      this.prisma.dataRequest.count({ where: { status: 'OPEN' } }),
    ]);
    const names = await this.reader.names(marks.map((m) => m.doneById));
    const incomplete = patients
      .map((p) => ({ ...p, missing: missingDetails(p) }))
      .filter((p) => p.missing.length > 0);
    const seesNames = user.permissions.includes('privacy.manage');
    const setting = (key: string) =>
      clinic.find((c) => c.key === `clinic.${key}`)?.value || null;
    return {
      duties: DUTIES.map((key) => {
        const mark = marks.find((m) => m.key === key);
        return {
          key,
          doneAt: mark?.doneAt ?? null,
          doneBy: names.get(mark?.doneById ?? '') ?? null,
        };
      }),
      deadline: EMR_DEADLINE,
      daysLeft: Math.round(
        (dayOf(EMR_DEADLINE).getTime() - getClinicTodayUtc().getTime()) /
          DAY_MS,
      ),
      incomplete: {
        count: incomplete.length,
        patients: seesNames
          ? incomplete
              .slice(0, MAX_NAMES)
              .map(({ id, fullName, patientCode, missing }) => ({
                id,
                fullName,
                patientCode,
                missing,
              }))
          : [],
      },
      clinic: {
        name: setting('name'),
        licenseNumber: setting('licenseNumber'),
        facilityCode: setting('facilityCode'),
        lead,
      },
      openRequests: seesNames ? openRequests : null,
    };
  }

  async setDuty(key: Duty, isDone: boolean, user: AuthUser) {
    if (isDone) {
      await this.prisma.dutyMark.createMany({
        data: { key, doneById: user.id },
        skipDuplicates: true,
      });
    } else {
      await this.prisma.dutyMark.deleteMany({ where: { key } });
    }
    await this.audit.record(user, {
      action: 'DUTY_CHANGE',
      entityType: 'Duty',
      entityId: key,
      detail: { isDone },
    });
    return this.overview(user);
  }

  // ── What patients ask about their data ─────────────────────────────────

  async requests() {
    const requests = await this.prisma.dataRequest.findMany({
      include: { patientProfile: { select: patientSelect } },
      orderBy: [{ status: 'asc' }, { dueOn: 'asc' }],
      take: 300,
    });
    const names = await this.reader.names(requests.map((r) => r.resolvedById));
    const today = getClinicTodayUtc();
    return requests.map((request) => ({
      ...request,
      isLate: request.status === 'OPEN' && request.dueOn < today,
      resolvedBy: names.get(request.resolvedById ?? '') ?? null,
    }));
  }

  async addRequest(dto: NewDataRequestDto, user: AuthUser) {
    await this.receive(dto, user);
    return this.requests();
  }

  /** From the lead, who was told in person, or from the patient's account. */
  async receive(dto: NewDataRequestDto, user: AuthUser): Promise<void> {
    const today = getClinicDateString();
    const receivedOn = dto.receivedOn ?? today;
    if (receivedOn > today) {
      throw new ApiException(
        'PRIVACY.RECEIVED',
        'The request cannot arrive after today',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    const patient = await this.prisma.patientProfile.count({
      where: { id: dto.patientProfileId },
    });
    if (patient === 0) {
      throw new ApiException(
        'PATIENT.NOT_FOUND',
        'Patient not found',
        HttpStatus.NOT_FOUND,
      );
    }
    const prefix = `YC${today.slice(2, 4)}-`;
    const request = await this.prisma.dataRequest.create({
      data: {
        number: formatSequenceCode(
          prefix,
          await this.sequence.generateNextSequence(prefix),
        ),
        patientProfileId: dto.patientProfileId,
        kind: dto.kind,
        detail: dto.detail,
        receivedAt: dto.receivedOn ? dayOf(receivedOn) : new Date(),
        dueOn: new Date(
          dayOf(receivedOn).getTime() + REQUEST_DAYS[dto.kind] * DAY_MS,
        ),
        createdById: user.id,
      },
    });
    await this.log(user, 'DATA_REQUEST_NEW', request, { kind: dto.kind });
  }

  async finishRequest(id: string, dto: DataRequestDoneDto, user: AuthUser) {
    const { count } = await this.prisma.dataRequest.updateMany({
      where: { id, status: 'OPEN' },
      data: { ...dto, resolvedById: user.id, resolvedAt: new Date() },
    });
    const request = await this.prisma.dataRequest.findUnique({ where: { id } });
    if (count === 0 || !request) {
      throw new ApiException(
        'PRIVACY.DONE',
        'This request was answered already',
        HttpStatus.CONFLICT,
      );
    }
    await this.log(user, 'DATA_REQUEST_DONE', request, { ...dto });
    return this.requests();
  }

  private log(
    user: AuthUser,
    action: 'DATA_REQUEST_NEW' | 'DATA_REQUEST_DONE',
    request: DataRequest,
    detail: Record<string, string>,
  ) {
    return this.audit.record(user, {
      action,
      entityType: 'DataRequest',
      entityId: request.id,
      patientProfileId: request.patientProfileId,
      detail: { number: request.number, ...detail },
    });
  }
}
