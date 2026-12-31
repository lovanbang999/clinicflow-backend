import { HttpStatus, Injectable } from '@nestjs/common';
import { AccountType, Prisma } from '@prisma/client';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { dayOf } from 'src/common/dto/fields';
import { ApiException } from 'src/common/exceptions/api.exception';
import { currentLocale } from 'src/common/i18n/locale';
import type { AuthUser } from 'src/common/types/express';
import { ACCOUNT_AGE, ageOn } from 'src/common/utils/age.util';
import { getClinicTodayUtc } from 'src/common/utils/date.util';
import { PatientCodeService } from 'src/core/database/patient-code.service';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { logConsents, NO_CONSENT } from 'src/core/patients/consents';
import { AuditService } from 'src/modules/access/audit.service';
import { AuthService } from './auth.service';
import { NewAccountDto } from './dto/phone-login.dto';
import { PhoneCodeService } from './services/phone-code.service';
import { TokenService } from './services/token.service';

/** Patients sign in with their phone and a one-time code. */
@Injectable()
export class PhoneLoginService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly codes: PhoneCodeService,
    private readonly auth: AuthService,
    private readonly tokens: TokenService,
    private readonly patientCodes: PatientCodeService,
    private readonly audit: AuditService,
  ) {}

  /** Signed in, or a ticket to make an account with. */
  async login(phone: string, code: string) {
    const checked = await this.codes.check(phone, code);
    const user = await this.prisma.user.findFirst({
      where: {
        loginPhone: checked.phone,
        accountType: AccountType.PATIENT,
        deletedAt: null,
      },
    });
    if (!user) {
      return { ticket: await this.codes.giveTicket(checked.id) };
    }
    if (!user.isActive) {
      throw new ApiException(
        MessageCodes.ACCOUNT_INACTIVE,
        'Account is inactive',
        HttpStatus.UNAUTHORIZED,
        'Login failed',
      );
    }
    return this.signIn(user);
  }

  /**
   * Always a new profile of its own. Whether the clinic already knows this
   * number is for the front desk to find out, see FamilyDeskService.
   */
  async register({ ticket, ...dto }: NewAccountDto) {
    const phone = await this.codes.phoneOfTicket(ticket);
    const dateOfBirth = dayOf(dto.dateOfBirth);
    const today = getClinicTodayUtc();
    if (dateOfBirth > today) this.refuse('AUTH.PHONE.BIRTHDAY');
    if (ageOn(dateOfBirth, today) < ACCOUNT_AGE) {
      this.refuse('AUTH.PHONE.TOO_YOUNG', { age: ACCOUNT_AGE });
    }
    if (!dto.agrees) this.refuse('AUTH.PHONE.AGREE');
    const patientCode = await this.patientCodes.generate();
    const person = {
      fullName: dto.fullName,
      dateOfBirth,
      gender: dto.gender,
      phone,
      locale: currentLocale(),
    };
    const consents = {
      dataNoticeAt: new Date(),
      allowsReminders: dto.allowsReminders ?? false,
      allowsStatistics: false,
    };
    const user = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.phoneCode.updateMany({
        where: { ticketHash: this.codes.hash(ticket) },
        data: { ticketHash: null },
      });
      if (count === 0) this.refuse('AUTH.PHONE.CODE_OVER');
      const created = await this.unlessTaken(() =>
        tx.user.create({
          data: {
            ...person,
            loginPhone: phone,
            accountType: AccountType.PATIENT,
            isVerified: true,
            isActive: true,
            patientProfile: { create: { ...person, ...consents, patientCode } },
          },
          include: { patientProfile: { select: { id: true } } },
        }),
      );
      await logConsents(
        tx,
        created.patientProfile!.id,
        NO_CONSENT,
        consents,
        created.id,
      );
      return created;
    });
    return this.signIn(user);
  }

  /** An account of before, or a new number for this account. */
  async confirm(user: AuthUser, text: string, code: string) {
    const { phone } = await this.codes.check(text, code);
    await this.prisma.$transaction(async (tx) => {
      await this.unlessTaken(() =>
        tx.user.update({
          where: { id: user.id },
          data: {
            phone,
            loginPhone: phone,
            patientProfile: { update: { phone, phoneCheckedAt: null } },
          },
        }),
      );
    });
    await this.audit.record(user, {
      action: 'PHONE_CHANGE',
      entityType: 'User',
      entityId: user.id,
    });
    return this.auth.getProfile(user.id);
  }

  private async signIn(user: {
    id: string;
    email: string | null;
    accountType: AccountType;
  }) {
    const [profile, tokens] = await Promise.all([
      this.auth.getProfile(user.id),
      this.tokens.generateTokenPair(user),
    ]);
    return { user: profile, ...tokens };
  }

  /** Said only to somebody who has just proved that the number is theirs. */
  private async unlessTaken<T>(save: () => Promise<T>): Promise<T> {
    try {
      return await save();
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ApiException(
          'AUTH.PHONE.IN_USE',
          'Another account signs in with this number',
          HttpStatus.CONFLICT,
        );
      }
      throw error;
    }
  }

  private refuse(code: string, params?: Record<string, number>): never {
    throw new ApiException(
      code,
      'The account was not made',
      HttpStatus.UNPROCESSABLE_ENTITY,
      'The account was not made',
      params,
    );
  }
}
