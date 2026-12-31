import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PhoneCode } from '@prisma/client';
import { randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { ApiException } from 'src/common/exceptions/api.exception';
import { currentLocale } from 'src/common/i18n/locale';
import { translate } from 'src/common/i18n/translate';
import { startOfClinicDay } from 'src/common/utils/date.util';
import { maskPhone, toPhone } from 'src/common/utils/phone.util';
import { getBrandName } from 'src/config/brand.config';
import { demoLogin } from 'src/config/connections.config';
import { secretHash } from 'src/common/utils/secret-hash.util';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import {
  I_MESSAGE_SENDER,
  IMessageSender,
} from 'src/core/messages/message-sender';

const MINUTE = 60_000;
export const CODE_MINUTES = 5;
export const RESEND_SECONDS = 30;
export const CODE_TRIES = 5;
export const CODES_PER_DAY = 5;
/** A waiting room full of people shares one address. */
export const CODES_PER_ADDRESS = 30;
const TICKET_MINUTES = 15;

/**
 * One-time codes for phone numbers. Every answer is the same whether or not an
 * account has the number, so nobody can find out who is a patient here.
 */
@Injectable()
export class PhoneCodeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Inject(I_MESSAGE_SENDER) private readonly sender: IMessageSender,
  ) {}

  async send(text: string, ipAddress?: string) {
    const phone = this.phoneOf(text);
    const demo = demoLogin();
    const isDemo = demo.phones.some((one) => toPhone(one) === phone);
    const code = isDemo
      ? demo.code
      : String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.prisma.$transaction(async (tx) => {
      // Two requests at the same moment count one after the other
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${phone}))::text`;
      const [last, today, fromAddress] = await Promise.all([
        tx.phoneCode.findFirst({
          where: { phone },
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true },
        }),
        tx.phoneCode.count({
          where: { phone, createdAt: { gte: startOfClinicDay() } },
        }),
        ipAddress
          ? tx.phoneCode.count({
              where: {
                ipAddress,
                createdAt: { gte: new Date(Date.now() - 60 * MINUTE) },
              },
            })
          : 0,
      ]);
      const waited = last ? Date.now() - last.createdAt.getTime() : Infinity;
      // Everybody who looks at the demo shares these numbers
      if (!isDemo && waited < RESEND_SECONDS * 1000) {
        this.refuseMore('AUTH.PHONE.WAIT', { seconds: RESEND_SECONDS });
      }
      if (!isDemo && today >= CODES_PER_DAY) {
        this.refuseMore('AUTH.PHONE.DAY_LIMIT', { max: CODES_PER_DAY });
      }
      if (fromAddress >= CODES_PER_ADDRESS) {
        this.refuseMore('AUTH.PHONE.ADDRESS_LIMIT');
      }
      // Only the newest code works
      if (!isDemo) {
        await tx.phoneCode.updateMany({
          where: { phone, usedAt: null },
          data: { usedAt: new Date() },
        });
      }
      await tx.phoneCode.create({
        data: {
          phone,
          ipAddress,
          codeHash: this.hash(`${phone}:${code}`),
          expiresAt: new Date(Date.now() + CODE_MINUTES * MINUTE),
        },
      });
    });
    if (!isDemo) {
      await this.sender.send({
        channel: 'SMS',
        phone,
        kind: 'LOGIN_CODE',
        text: translate(currentLocale(), 'messages.loginCode', {
          code,
          minutes: CODE_MINUTES,
          clinic: getBrandName(),
        }),
      });
    }
    return {
      sentTo: maskPhone(phone),
      minutes: CODE_MINUTES,
      resendSeconds: RESEND_SECONDS,
      /** No message was sent: the interface says so. */
      isSimulated: !this.sender.isReal,
      /** A number for trying out: the screen shows the code. */
      demoCode: isDemo ? code : undefined,
    };
  }

  /** The number, once its owner has typed the code. A code works once. */
  async check(text: string, code: string): Promise<PhoneCode> {
    const phone = this.phoneOf(text);
    const current = await this.prisma.phoneCode.findFirst({
      where: { phone, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    if (!current) this.refuseCode('AUTH.PHONE.CODE_OVER');
    // Counted before it is compared: many guesses at once are still counted
    const [counted] = await this.prisma.phoneCode.updateManyAndReturn({
      where: { id: current.id, usedAt: null, attempts: { lt: CODE_TRIES } },
      data: { attempts: { increment: 1 } },
    });
    if (!counted) this.refuseCode('AUTH.PHONE.NO_TRIES');
    if (!this.isSame(current.codeHash, this.hash(`${phone}:${code}`))) {
      const count = CODE_TRIES - counted.attempts;
      if (count === 0) this.refuseCode('AUTH.PHONE.NO_TRIES');
      this.refuseCode('AUTH.PHONE.WRONG_CODE', { count });
    }
    const { count } = await this.prisma.phoneCode.updateMany({
      where: { id: current.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (count === 0) this.refuseCode('AUTH.PHONE.CODE_OVER');
    return current;
  }

  /** Lets somebody without an account make one, without a second code. */
  async giveTicket(id: string): Promise<string> {
    const ticket = randomBytes(32).toString('hex');
    await this.prisma.phoneCode.update({
      where: { id },
      data: {
        ticketHash: this.hash(ticket),
        expiresAt: new Date(Date.now() + TICKET_MINUTES * MINUTE),
      },
    });
    return ticket;
  }

  /** The number the ticket stands for. Reading it does not use it up. */
  async phoneOfTicket(ticket: string): Promise<string> {
    const row = await this.prisma.phoneCode.findUnique({
      where: { ticketHash: this.hash(ticket) },
    });
    if (!row || row.expiresAt <= new Date()) {
      this.refuseCode('AUTH.PHONE.CODE_OVER');
    }
    return row.phone;
  }

  hash(text: string): string {
    return secretHash(text, this.config.getOrThrow<string>('JWT_SECRET'));
  }

  private isSame(one: string, other: string): boolean {
    return timingSafeEqual(Buffer.from(one), Buffer.from(other));
  }

  private phoneOf(text: string): string {
    const phone = toPhone(text);
    if (!phone) {
      throw new ApiException(
        'AUTH.PHONE.INVALID',
        'A mobile number has 10 digits and starts with 0',
        HttpStatus.BAD_REQUEST,
      );
    }
    return phone;
  }

  private refuseMore(code: string, params?: Record<string, number>): never {
    throw new ApiException(
      code,
      'Too many codes',
      HttpStatus.TOO_MANY_REQUESTS,
      'No code was sent',
      params,
    );
  }

  private refuseCode(code: string, params?: Record<string, number>): never {
    throw new ApiException(
      code,
      'This code does not work',
      HttpStatus.BAD_REQUEST,
      'The phone was not confirmed',
      params,
    );
  }
}
