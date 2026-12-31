import { randomBytes, randomInt } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import { getClinicTodayUtc } from 'src/common/utils/date.util';
import { maskName } from 'src/common/utils/mask-name.util';
import { secretHash } from 'src/common/utils/secret-hash.util';
import { getDayOfWeek } from 'src/common/utils/time.util';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { VisitReader } from 'src/core/visits/visit-reader';
import { AuditService } from 'src/modules/access/audit.service';

const CODE_MINUTES = 15;
const NEXT = 4;
const SEEN_EVERY = 60_000;

const screenRow = {
  id: true,
  name: true,
  codeExpiresAt: true,
  openedAt: true,
  lastSeenAt: true,
} as const satisfies Prisma.DisplayScreenSelect;

/**
 * Televisions in the waiting room. Nobody signs in on them: a code from the
 * front desk gives the television a key that shows numbers and nothing else.
 */
@Injectable()
export class DisplaysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reader: VisitReader,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
  ) {}

  list() {
    return this.prisma.displayScreen.findMany({
      select: screenRow,
      orderBy: { name: 'asc' },
    });
  }

  async add(name: string, user: AuthUser) {
    try {
      const { id } = await this.prisma.displayScreen.create({
        data: { name, createdById: user.id },
      });
      return await this.newCode(id, user);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ApiException(
          'DISPLAY.NAME_TAKEN',
          'Another screen has this name',
          HttpStatus.CONFLICT,
        );
      }
      throw error;
    }
  }

  /** The only moment the code can be read. The old key stops working. */
  async newCode(id: string, user: AuthUser) {
    const code = String(randomInt(10 ** 8)).padStart(8, '0');
    const { count } = await this.prisma.displayScreen.updateMany({
      where: { id },
      data: {
        codeHash: this.hash(code),
        codeExpiresAt: new Date(Date.now() + CODE_MINUTES * 60_000),
        keyHash: null,
        openedAt: null,
      },
    });
    if (count === 0) this.refuseMissing();
    await this.log(id, user);
    return { code, minutes: CODE_MINUTES, screens: await this.list() };
  }

  async remove(id: string, user: AuthUser) {
    const { count } = await this.prisma.displayScreen.deleteMany({
      where: { id },
    });
    if (count === 0) this.refuseMissing();
    await this.log(id, user);
    return this.list();
  }

  /** On the television. A code works once. */
  async open(code: string) {
    const key = randomBytes(32).toString('hex');
    const { count } = await this.prisma.displayScreen.updateMany({
      where: { codeHash: this.hash(code), codeExpiresAt: { gt: new Date() } },
      data: {
        codeHash: null,
        codeExpiresAt: null,
        keyHash: this.hash(key),
        openedAt: new Date(),
      },
    });
    if (count === 0) {
      throw new ApiException(
        'DISPLAY.CODE',
        'This code is wrong or too old',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    return { key };
  }

  /**
   * One column for each room with a doctor today. No doctor, no specialty and
   * no reason: a full waiting room reads this.
   */
  async board(key: string | undefined, now = new Date()) {
    const screen =
      key &&
      (await this.prisma.displayScreen.findUnique({
        where: { keyHash: this.hash(key) },
      }));
    if (!screen) {
      throw new ApiException(
        'DISPLAY.CLOSED',
        'This screen needs a new code',
        HttpStatus.UNAUTHORIZED,
      );
    }
    if (now.getTime() - (screen.lastSeenAt?.getTime() ?? 0) > SEEN_EVERY) {
      await this.prisma.displayScreen.updateMany({
        where: { id: screen.id },
        data: { lastSeenAt: now },
      });
    }
    const today = getClinicTodayUtc(now);
    const [visits, doctors] = await Promise.all([
      this.reader.waiting(today),
      this.prisma.doctorProfile.findMany({
        where: { roomId: { not: null }, user: { isActive: true } },
        select: {
          userId: true,
          room: { select: { id: true, name: true } },
          user: {
            select: {
              workingHours: {
                where: { isActive: true, dayOfWeek: getDayOfWeek(today) },
                select: { id: true },
              },
              offDays: {
                where: { status: 'APPROVED', offDate: today },
                select: { id: true },
              },
            },
          },
        },
      }),
    ]);
    const rooms = new Map<string, { name: string; doctorIds: string[] }>();
    for (const { userId, room, user } of doctors) {
      const isWorking =
        user.workingHours.length > 0 && user.offDays.length === 0;
      const hasPatients = visits.some((v) => v.currentDoctorId === userId);
      if (!room || (!isWorking && !hasPatients)) continue;
      const known = rooms.get(room.id) ?? { name: room.name, doctorIds: [] };
      rooms.set(room.id, {
        ...known,
        doctorIds: [...known.doctorIds, userId],
      });
    }
    const ticket = ({ code, patientProfile }: (typeof visits)[number]) => ({
      number: code.split('-').at(-1),
      name: maskName(patientProfile.fullName),
    });
    return {
      screen: screen.name,
      now,
      rooms: [...rooms]
        .map(([id, { name, doctorIds }]) => {
          const here = visits.filter((v) =>
            doctorIds.includes(v.currentDoctorId),
          );
          const waiting = here.filter(
            (v) =>
              v.station === 'WAITING_DOCTOR' ||
              v.station === 'AWAITING_CONCLUSION',
          );
          const present = waiting.filter((v) => v.missedCalls === 0);
          return {
            id,
            name,
            current: here
              .filter((v) => v.station === 'WITH_DOCTOR')
              .map(ticket),
            next: present.slice(0, NEXT).map(ticket),
            waiting: present.length,
            missed: waiting.filter((v) => v.missedCalls > 0).map(ticket),
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true })),
    };
  }

  private hash(text: string): string {
    return secretHash(
      `display:${text}`,
      this.config.getOrThrow<string>('JWT_SECRET'),
    );
  }

  private log(id: string, user: AuthUser) {
    return this.audit.record(user, {
      action: 'SCREEN_CHANGE',
      entityType: 'DisplayScreen',
      entityId: id,
    });
  }

  private refuseMissing(): never {
    throw new ApiException(
      'DISPLAY.NOT_FOUND',
      'Screen not found',
      HttpStatus.NOT_FOUND,
    );
  }
}
