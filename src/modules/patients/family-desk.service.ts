import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import { ADULT_AGE, ageOn } from 'src/common/utils/age.util';
import { getClinicTodayUtc } from 'src/common/utils/date.util';
import { toSearchTerm } from 'src/common/utils/search-text.util';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { AuditService } from 'src/modules/access/audit.service';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { VerifyFamilyDto } from './dto/patient.dto';

const LIST_SIZE = 100;

const personRow = {
  id: true,
  patientCode: true,
  fullName: true,
  dateOfBirth: true,
  gender: true,
  phone: true,
} as const satisfies Prisma.PatientProfileSelect;

type Person = Prisma.PatientProfileGetPayload<{ select: typeof personRow }>;

/**
 * What online accounts leave for the front desk: whose record a relative may
 * open, and whether a new account belongs to somebody the clinic knows.
 */
@Injectable()
export class FamilyDeskService {
  private readonly logger = new Logger(FamilyDeskService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async list() {
    const [links, newcomers] = await Promise.all([
      this.prisma.familyLink.findMany({
        where: { status: 'WAITING' },
        select: {
          id: true,
          relation: true,
          createdAt: true,
          patientProfile: { select: personRow },
          user: { select: { patientProfile: { select: personRow } } },
        },
        orderBy: { createdAt: 'asc' },
        take: LIST_SIZE,
      }),
      this.prisma.patientProfile.findMany({
        where: {
          userId: { not: null },
          phoneCheckedAt: null,
          mergedIntoId: null,
          phone: { not: null },
          visits: { none: {} },
        },
        select: { ...personRow, createdAt: true },
        orderBy: { createdAt: 'asc' },
        take: LIST_SIZE,
      }),
    ]);
    const people = [...links.map((l) => l.patientProfile), ...newcomers];
    const known = await this.prisma.patientProfile.findMany({
      where: {
        mergedIntoId: null,
        OR: [
          { phone: { in: people.flatMap((p) => p.phone ?? []) } },
          { dateOfBirth: { in: people.flatMap((p) => p.dateOfBirth ?? []) } },
        ],
      },
      select: { ...personRow, userId: true },
    });
    const today = getClinicTodayUtc();
    /** The same name and birthday, or the same number for an account holder. */
    const alike = (person: Person, byPhone: boolean) =>
      known
        .filter(
          (k) =>
            k.id !== person.id &&
            !k.userId &&
            ((byPhone && !!k.phone && k.phone === person.phone) ||
              (!!person.dateOfBirth &&
                +(k.dateOfBirth ?? 0) === +person.dateOfBirth &&
                toSearchTerm(k.fullName) === toSearchTerm(person.fullName))),
        )
        .map(({ id, patientCode, fullName, dateOfBirth, gender, phone }) => ({
          id,
          patientCode,
          fullName,
          dateOfBirth,
          gender,
          phone,
        }));
    return {
      links: links.map(({ user, patientProfile, ...link }) => ({
        ...link,
        relative: patientProfile,
        holder: user.patientProfile,
        mustAgree: this.mustAgree(patientProfile.dateOfBirth, today),
        alike: alike(patientProfile, false),
      })),
      newcomers: newcomers
        .map((person) => ({ ...person, alike: alike(person, true) }))
        .filter((person) => person.alike.length > 0),
    };
  }

  /** After comparing the papers of both. An adult has to be there and agree. */
  async verify(id: string, dto: VerifyFamilyDto, user: AuthUser) {
    const link = await this.find(id);
    const { dateOfBirth } = link.patientProfile;
    const agrees = dto.agrees ?? false;
    if (this.mustAgree(dateOfBirth, getClinicTodayUtc()) && !agrees) {
      throw new ApiException(
        'FAMILY.MUST_AGREE',
        'An adult has to agree in person',
        HttpStatus.UNPROCESSABLE_ENTITY,
        'The record was not opened',
        { age: ADULT_AGE },
      );
    }
    await this.decide(id, user, {
      status: 'VERIFIED',
      note: dto.note,
      agreedAt: agrees ? new Date() : null,
    });
    await this.tell(link, 'FAMILY_VERIFIED', {});
    await this.log(user, 'FAMILY_VERIFY', id, link.patientProfileId, {
      agrees,
    });
    return this.list();
  }

  async refuse(id: string, reason: string, user: AuthUser) {
    const link = await this.find(id);
    await this.decide(id, user, { status: 'REFUSED', note: reason });
    await this.tell(link, 'FAMILY_REFUSED', { reason });
    await this.log(user, 'FAMILY_REFUSE', id, link.patientProfileId, {
      reason,
    });
    return this.list();
  }

  /** Two people who share a phone, or the clinical lead was asked to join them. */
  async phoneChecked(patientProfileId: string, user: AuthUser) {
    const { count } = await this.prisma.patientProfile.updateMany({
      where: { id: patientProfileId, userId: { not: null } },
      data: { phoneCheckedAt: new Date(), phoneCheckedById: user.id },
    });
    if (count === 0) this.refuseMissing();
    await this.log(user, 'PHONE_CHECKED', patientProfileId, patientProfileId);
    return this.list();
  }

  private mustAgree(dateOfBirth: Date | null, today: Date): boolean {
    return !dateOfBirth || ageOn(dateOfBirth, today) >= ADULT_AGE;
  }

  private async find(id: string) {
    const link = await this.prisma.familyLink.findUnique({
      where: { id },
      include: { patientProfile: { select: personRow } },
    });
    if (!link) this.refuseMissing();
    return link;
  }

  private async decide(
    id: string,
    user: AuthUser,
    data: Prisma.FamilyLinkUpdateManyMutationInput,
  ): Promise<void> {
    const { count } = await this.prisma.familyLink.updateMany({
      where: { id, status: 'WAITING' },
      data: { ...data, decidedById: user.id, decidedAt: new Date() },
    });
    if (count === 0) {
      throw new ApiException(
        'FAMILY.HANDLED',
        'Somebody has already decided',
        HttpStatus.CONFLICT,
      );
    }
  }

  private async tell(
    link: { userId: string; patientProfile: Person },
    code: 'FAMILY_VERIFIED' | 'FAMILY_REFUSED',
    params: Record<string, string>,
  ): Promise<void> {
    try {
      await this.notifications.createInAppNotification({
        userId: link.userId,
        code,
        params: { patientName: link.patientProfile.fullName, ...params },
        type: 'SYSTEM',
      });
    } catch (error) {
      this.logger.error(
        'The account was not told about a relative',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  private log(
    user: AuthUser,
    action: 'FAMILY_VERIFY' | 'FAMILY_REFUSE' | 'PHONE_CHECKED',
    entityId: string,
    patientProfileId: string,
    detail?: Prisma.InputJsonObject,
  ) {
    return this.audit.record(user, {
      action,
      entityType: 'FamilyLink',
      entityId,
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
