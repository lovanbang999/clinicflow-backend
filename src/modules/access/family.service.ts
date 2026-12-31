import { HttpStatus, Injectable } from '@nestjs/common';
import { FamilyLink, Gender, Prisma } from '@prisma/client';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import { ageOn } from 'src/common/utils/age.util';
import { getClinicTodayUtc } from 'src/common/utils/date.util';
import { PatientCodeService } from 'src/core/database/patient-code.service';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { canOpenRelative } from 'src/core/patients/family-rules';
import { AuditService } from './audit.service';

/** Enough for a large family, too few to collect strangers. */
export const MAX_RELATIVES = 10;

const profileRow = {
  id: true,
  patientCode: true,
  fullName: true,
  dateOfBirth: true,
  gender: true,
  phone: true,
} as const satisfies Prisma.PatientProfileSelect;

type ProfileRow = Prisma.PatientProfileGetPayload<{
  select: typeof profileRow;
}>;

export interface FamilyMember extends Omit<ProfileRow, 'patientCode'> {
  isSelf: boolean;
  /** For the choice of a doctor, and for who has to come along. */
  age: number | null;
  /** Empty for the account holder. */
  linkId: string | null;
  relation: string | null;
  status: FamilyLink['status'];
  /** The front desk opened the record. Without it: appointments only. */
  canOpen: boolean;
  patientCode: string | null;
}

export interface NewRelative {
  fullName: string;
  dateOfBirth: Date;
  gender: Gender;
  phone?: string;
  relation: string;
}

/** Whom an account looks after: whose appointments, and whose records. */
@Injectable()
export class FamilyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly codes: PatientCodeService,
    private readonly audit: AuditService,
  ) {}

  /** The account holder first. */
  async members(userId: string): Promise<FamilyMember[]> {
    const today = getClinicTodayUtc();
    const ageOf = ({ dateOfBirth }: ProfileRow) =>
      dateOfBirth && ageOn(dateOfBirth, today);
    const [own, links] = await Promise.all([
      this.prisma.patientProfile.findUnique({
        where: { userId },
        select: profileRow,
      }),
      this.prisma.familyLink.findMany({
        where: { userId, status: { not: 'REFUSED' } },
        include: { patientProfile: { select: profileRow } },
        orderBy: { createdAt: 'asc' },
      }),
    ]);
    const relatives = links.map(({ patientProfile: profile, ...link }) => {
      const canOpen = canOpenRelative(link, profile.dateOfBirth, today);
      return {
        ...profile,
        age: ageOf(profile),
        isSelf: false,
        linkId: link.id,
        relation: link.relation,
        status: link.status,
        canOpen,
        // Whoever typed a name learns nothing about who has been here before
        patientCode: canOpen ? profile.patientCode : null,
      };
    });
    const self = own && {
      ...own,
      age: ageOf(own),
      isSelf: true,
      linkId: null,
      relation: null,
      status: 'VERIFIED' as const,
      canOpen: true,
    };
    // Two profiles that were joined can leave two links to one person
    const known = new Set<string>(own ? [own.id] : []);
    const once = relatives.filter((r) => {
      if (known.has(r.id)) return false;
      known.add(r.id);
      return true;
    });
    return self ? [self, ...once] : once;
  }

  /** Whose record the account may read. */
  async openIds(userId: string): Promise<string[]> {
    return (await this.members(userId))
      .filter((m) => m.canOpen)
      .map((m) => m.id);
  }

  /** Whose appointments the account may make, move and cancel. */
  async bookableIds(userId: string): Promise<string[]> {
    return (await this.members(userId)).map((m) => m.id);
  }

  /** The other way round: every account that may read this record. */
  async accountsOf(patientProfileId: string): Promise<string[]> {
    const profile = await this.prisma.patientProfile.findUnique({
      where: { id: patientProfileId },
      select: { userId: true, dateOfBirth: true, familyLinks: true },
    });
    if (!profile) return [];
    const today = getClinicTodayUtc();
    const relatives = profile.familyLinks
      .filter((link) => canOpenRelative(link, profile.dateOfBirth, today))
      .map((link) => link.userId);
    return [...new Set([profile.userId ?? [], relatives].flat())];
  }

  async mayBookFor(userId: string, patientProfileId: string): Promise<boolean> {
    return (await this.bookableIds(userId)).includes(patientProfileId);
  }

  async requireBookable(user: AuthUser, id: string): Promise<void> {
    if (!(await this.mayBookFor(user.id, id))) this.refuse();
  }

  async requireOpen(user: AuthUser, id: string): Promise<void> {
    if (!(await this.openIds(user.id)).includes(id)) this.refuse();
  }

  /**
   * Always a new profile, even when the clinic knows somebody of this name and
   * birthday: the answer must not tell who has been a patient here. The front
   * desk joins the two after it has seen the papers.
   */
  async add(user: AuthUser, relative: NewRelative): Promise<FamilyMember[]> {
    const { relation, ...details } = relative;
    const patientCode = await this.codes.generate();
    const link = await this.prisma.$transaction(async (tx) => {
      // One at a time for each account, so nobody gets past the limit
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${user.id} FOR NO KEY UPDATE`;
      const count = await tx.familyLink.count({
        where: { userId: user.id, status: { not: 'REFUSED' } },
      });
      if (count >= MAX_RELATIVES) {
        throw new ApiException(
          'FAMILY.TOO_MANY',
          `At most ${MAX_RELATIVES} relatives`,
          HttpStatus.UNPROCESSABLE_ENTITY,
          'The relative was not added',
          { max: MAX_RELATIVES },
        );
      }
      return tx.familyLink.create({
        data: {
          relation,
          user: { connect: { id: user.id } },
          patientProfile: {
            create: { ...details, patientCode, isGuest: true },
          },
        },
      });
    });
    await this.audit.record(user, {
      action: 'FAMILY_ADD',
      entityType: 'FamilyLink',
      entityId: link.id,
      patientProfileId: link.patientProfileId,
    });
    return this.members(user.id);
  }

  /** The profile stays: the clinic may have treated this person. */
  async remove(user: AuthUser, linkId: string): Promise<FamilyMember[]> {
    const link = await this.prisma.familyLink.findFirst({
      where: { id: linkId, userId: user.id },
    });
    if (!link) this.refuse();
    await this.prisma.familyLink.deleteMany({
      where: { userId: user.id, patientProfileId: link.patientProfileId },
    });
    await this.audit.record(user, {
      action: 'FAMILY_REMOVE',
      entityType: 'FamilyLink',
      entityId: linkId,
      patientProfileId: link.patientProfileId,
    });
    return this.members(user.id);
  }

  private refuse(): never {
    throw new ApiException(
      MessageCodes.BOOKING_ACCESS_FORBIDDEN,
      'This person is not in your family list',
      HttpStatus.FORBIDDEN,
    );
  }
}
