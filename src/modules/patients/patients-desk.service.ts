import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import { matchesSearch, toSearchTerm } from 'src/common/utils/search-text.util';
import { dayOf } from 'src/common/dto/fields';
import { PatientCodeService } from 'src/core/database/patient-code.service';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { logConsents } from 'src/core/patients/consents';
import { PatientMerger } from 'src/core/visits/patient-merge';
import { VisitReader } from 'src/core/visits/visit-reader';
import { AuditService } from 'src/modules/access/audit.service';
import {
  MergePatientsDto,
  NewPatientDto,
  PairDto,
  PatientDetailsDto,
} from './dto/patient.dto';

const LIST_SIZE = 50;

const listRow = {
  id: true,
  patientCode: true,
  fullName: true,
  dateOfBirth: true,
  gender: true,
  phone: true,
  nationalId: true,
  address: true,
  isGuest: true,
  createdAt: true,
  visits: {
    select: { visitDate: true },
    orderBy: { visitDate: 'desc' },
    take: 1,
  },
} as const satisfies Prisma.PatientProfileSelect;

type Draft = Pick<
  Partial<NewPatientDto>,
  'fullName' | 'dateOfBirth' | 'nationalId' | 'phone' | 'sharesPhone'
>;

/** Who the clinic knows: names, papers and families. Nothing medical. */
@Injectable()
export class PatientsDeskService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly codes: PatientCodeService,
    private readonly merger: PatientMerger,
    private readonly reader: VisitReader,
    private readonly audit: AuditService,
  ) {}

  /** By name without accents, code, phone or national ID. Old codes work too. */
  async search(text = '') {
    const found = await this.prisma.patientProfile.findMany({
      where: {
        mergedIntoId: null,
        ...(text && {
          OR: [
            matchesSearch(text),
            { mergedFrom: { some: matchesSearch(text) } },
          ],
        }),
      },
      select: {
        ...listRow,
        mergedFrom: { select: { patientCode: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: LIST_SIZE,
    });
    return found.map(({ visits, mergedFrom, ...patient }) => ({
      ...patient,
      lastVisit: visits[0]?.visitDate ?? null,
      oldCodes: mergedFrom.map((p) => p.patientCode),
    }));
  }

  async detail(id: string) {
    const patient = await this.prisma.patientProfile.findUnique({
      where: { id },
      select: {
        ...listRow,
        email: true,
        address: true,
        occupation: true,
        workplace: true,
        ethnicity: true,
        nationality: true,
        emergencyContactName: true,
        emergencyContactPhone: true,
        emergencyContactRelation: true,
        dataNoticeAt: true,
        allowsReminders: true,
        messageChannel: true,
        allowsStatistics: true,
        mergedIntoId: true,
        relatives: { orderBy: { createdAt: 'asc' } },
        visits: {
          select: {
            id: true,
            code: true,
            visitDate: true,
            status: true,
            doctor: { select: { fullName: true } },
          },
          orderBy: { visitDate: 'desc' },
        },
        bookings: {
          where: { appointment: 'BOOKED' },
          select: {
            id: true,
            bookingCode: true,
            bookingDate: true,
            startTime: true,
            doctor: { select: { fullName: true } },
          },
          orderBy: { bookingDate: 'asc' },
        },
      },
    });
    if (!patient) this.refuseMissing();
    const merges = await this.prisma.patientMerge.findMany({
      where: { keptId: id, undoneAt: null },
      select: {
        id: true,
        goneCode: true,
        reason: true,
        createdAt: true,
        byId: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    const names = await this.reader.names(merges.map((m) => m.byId));
    return {
      ...patient,
      merges: merges.map(({ byId, ...merge }) => ({
        ...merge,
        by: names.get(byId) ?? null,
      })),
    };
  }

  async create(dto: NewPatientDto, user: AuthUser) {
    await this.requireNew(dto);
    const { relatives = [], dateOfBirth, nationalId, ...rest } = dto;
    delete rest.sharesPhone;
    const patient = await this.prisma.patientProfile.create({
      data: {
        ...rest,
        nationalId: nationalId || null,
        dateOfBirth: dayOf(dateOfBirth),
        isGuest: true,
        patientCode: await this.codes.generate(),
        relatives: { create: relatives.map((r) => ({ ...r })) },
      },
      select: { id: true },
    });
    await this.log(user, 'PATIENT_EDIT', patient.id, { created: true });
    return this.detail(patient.id);
  }

  async update(id: string, dto: PatientDetailsDto, user: AuthUser) {
    const before = await this.prisma.patientProfile.findUnique({
      where: { id },
      include: { relatives: true },
    });
    if (!before) this.refuseMissing();
    await this.requireNew(
      {
        fullName: dto.fullName ?? before.fullName,
        dateOfBirth:
          dto.dateOfBirth ?? before.dateOfBirth?.toISOString().slice(0, 10),
        nationalId: dto.nationalId,
        phone: dto.phone === before.phone ? undefined : dto.phone,
        sharesPhone: dto.sharesPhone,
      },
      id,
    );
    const { relatives, dateOfBirth, dataNotice, ...rest } = dto;
    delete rest.sharesPhone;
    const data = Object.fromEntries(
      // An emptied box is an empty column
      Object.entries(rest).map(([k, v]) => [k, v === '' ? null : v]),
    );
    await this.prisma.$transaction(async (tx) => {
      const after = await tx.patientProfile.update({
        where: { id },
        data: {
          ...data,
          ...(dateOfBirth && { dateOfBirth: dayOf(dateOfBirth) }),
          ...(dataNotice !== undefined && {
            dataNoticeAt: dataNotice
              ? (before.dataNoticeAt ?? new Date())
              : null,
          }),
          ...(relatives && {
            relatives: {
              deleteMany: {},
              create: relatives.map((r) => ({ ...r })),
            },
          }),
        },
      });
      await logConsents(tx, id, before, after, user.id);
    });
    await this.log(user, 'PATIENT_EDIT', id, { fields: Object.keys(dto) });
    return this.detail(id);
  }

  // ── The same person twice ──────────────────────────────────────────────

  private async requireNew(draft: Draft, exceptId?: string): Promise<void> {
    const { fullName = '', dateOfBirth, nationalId, phone } = draft;
    const other = {
      mergedIntoId: null,
      ...(exceptId && { id: { not: exceptId } }),
    };
    const select = { patientCode: true, fullName: true } as const;
    if (nationalId) {
      const same = await this.prisma.patientProfile.findFirst({
        where: { ...other, nationalId },
        select,
      });
      if (same) this.refuseDuplicate('PATIENT.SAME_NATIONAL_ID', same);
    }
    if (dateOfBirth) {
      const born = await this.prisma.patientProfile.findMany({
        where: { ...other, dateOfBirth: dayOf(dateOfBirth) },
        select,
      });
      const same = born.find(
        (p) => toSearchTerm(p.fullName) === toSearchTerm(fullName),
      );
      if (same) this.refuseDuplicate('PATIENT.SAME_PERSON', same);
    }
    if (phone && !draft.sharesPhone) {
      const same = await this.prisma.patientProfile.findFirst({
        where: { ...other, phone },
        select,
      });
      if (same) this.refuseDuplicate('PATIENT.SAME_PHONE', same);
    }
  }

  private refuseDuplicate(
    code: string,
    { patientCode, fullName }: { patientCode: string; fullName: string },
  ): never {
    throw new ApiException(
      code,
      `Already registered as ${patientCode}`,
      HttpStatus.CONFLICT,
      'The patient was not saved',
      { patientCode, fullName },
    );
  }

  /** Pairs that look like one person, for the clinical lead. */
  async duplicates() {
    const pairs = await this.prisma.$queryRaw<
      { one: string; other: string; why: string }[]
    >`
      SELECT a.id AS one, b.id AS other,
        CASE WHEN a."nationalId" = b."nationalId" THEN 'NATIONAL_ID'
             WHEN a."dateOfBirth" = b."dateOfBirth" AND a.name = b.name THEN 'NAME_AND_BIRTH'
             ELSE 'NAME_AND_PHONE' END AS why
      FROM (SELECT *, to_search_text("fullName") AS name FROM patient_profiles WHERE "mergedIntoId" IS NULL) a
      JOIN (SELECT *, to_search_text("fullName") AS name FROM patient_profiles WHERE "mergedIntoId" IS NULL) b
        ON a.id < b.id AND (a."nationalId" = b."nationalId"
          OR (a.name = b.name AND (a."dateOfBirth" = b."dateOfBirth" OR a.phone = b.phone)))
      WHERE NOT EXISTS (SELECT 1 FROM not_duplicates n
        WHERE n."oneId" = a.id AND n."otherId" = b.id)
      LIMIT 50`;
    const profiles = await this.prisma.patientProfile.findMany({
      where: { id: { in: pairs.flatMap((p) => [p.one, p.other]) } },
      select: {
        ...listRow,
        email: true,
        address: true,
        occupation: true,
        workplace: true,
        ethnicity: true,
        nationality: true,
        bloodType: true,
        emergencyContactName: true,
        emergencyContactPhone: true,
        _count: { select: { visits: true } },
      },
    });
    const byId = new Map(profiles.map((p) => [p.id, p]));
    return pairs.map(({ one, other, why }) => ({
      why,
      patients: [byId.get(one)!, byId.get(other)!],
    }));
  }

  async merge(dto: MergePatientsDto, user: AuthUser) {
    if (!dto.papersChecked) {
      throw new ApiException(
        'PATIENT.CHECK_PAPERS',
        'Compare the identity papers first',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    const { keptId, goneId, take, reason } = dto;
    const { id } = await this.merger.merge(
      { keptId, goneId, take, reason },
      user.id,
    );
    await this.log(user, 'PATIENT_MERGE', keptId, { goneId, reason });
    return { mergeId: id, patient: await this.detail(keptId) };
  }

  async undoMerge(mergeId: string, user: AuthUser) {
    const { goneId } = await this.merger.undo(mergeId, user.id);
    await this.log(user, 'PATIENT_UNMERGE', goneId, { mergeId });
    return this.detail(goneId);
  }

  async notDuplicate({ keptId, goneId }: PairDto, user: AuthUser) {
    const [oneId, otherId] = [keptId, goneId].sort();
    await this.prisma.notDuplicate.upsert({
      where: { oneId_otherId: { oneId, otherId } },
      create: { oneId, otherId, byId: user.id },
      update: {},
    });
    return null;
  }

  private log(
    user: AuthUser,
    action: 'PATIENT_EDIT' | 'PATIENT_MERGE' | 'PATIENT_UNMERGE',
    patientProfileId: string,
    detail: Prisma.InputJsonObject,
  ) {
    return this.audit.record(user, {
      action,
      entityType: 'PatientProfile',
      entityId: patientProfileId,
      patientProfileId,
      detail,
    });
  }

  private refuseMissing(): never {
    throw new ApiException(
      'PATIENT.NOT_FOUND',
      'Patient not found',
      HttpStatus.NOT_FOUND,
    );
  }
}
