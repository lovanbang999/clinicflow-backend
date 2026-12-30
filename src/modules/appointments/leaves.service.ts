import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { DayPart, DoctorLeave, Prisma, StaffRole } from '@prisma/client';
import { dayOf } from 'src/common/dto/fields';
import { ApiException } from 'src/common/exceptions/api.exception';
import { hasPermission } from 'src/common/permissions/permissions';
import type { AuthUser } from 'src/common/types/express';
import { getClinicTodayUtc } from 'src/common/utils/date.util';
import { getDayOfWeek } from 'src/common/utils/time.util';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { RedisService } from 'src/core/redis/redis.service';
import { VisitReader } from 'src/core/visits/visit-reader';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { invalidateDoctorSlotsCache } from 'src/modules/schedules/utils/slots-cache.util';
import { LeavePeriodDto, NewLeaveDto } from './dto/appointment.dto';

type Tx = Prisma.TransactionClient;
type Period = Pick<DoctorLeave, 'doctorId' | 'fromDate' | 'toDate' | 'part'>;

const NOON = '12:00';
const DAY_MS = 86_400_000;
const MAX_DAYS = 90;

/** Doctors away, half a day or longer, and the whole clinic closed. */
@Injectable()
export class LeavesService {
  private readonly logger = new Logger(LeavesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly reader: VisitReader,
    private readonly notifications: NotificationsService,
  ) {}

  /** The reason is between the doctor and the owner. */
  async list(user: AuthUser) {
    const decides = hasPermission(user, 'timeoff.approve');
    const leaves = await this.prisma.doctorLeave.findMany({
      where: {
        toDate: { gte: new Date(getClinicTodayUtc().getTime() - 30 * DAY_MS) },
        ...(!decides && {
          OR: [{ status: 'APPROVED' }, { requestedById: user.id }],
        }),
      },
      orderBy: { fromDate: 'asc' },
    });
    const names = await this.reader.names(
      leaves.flatMap((l) => [l.doctorId, l.requestedById, l.decidedById]),
    );
    return Promise.all(
      leaves.map(async (leave) => {
        const isOwn =
          leave.requestedById === user.id || leave.doctorId === user.id;
        const isWaiting = leave.status === 'PENDING';
        return {
          ...leave,
          reason: decides || isOwn ? leave.reason : null,
          refuseReason: decides || isOwn ? leave.refuseReason : null,
          doctorName: names.get(leave.doctorId ?? '') ?? null,
          decidedBy: names.get(leave.decidedById ?? '') ?? null,
          isOwn,
          affected: isWaiting ? await this.countAffected(leave) : null,
        };
      }),
    );
  }

  /** Appointments that have to move when this is approved. */
  async preview(dto: LeavePeriodDto, user: AuthUser) {
    const period = this.period(dto, user);
    const bookings = await this.prisma.booking.findMany({
      where: this.affected(period),
      select: {
        id: true,
        bookingDate: true,
        startTime: true,
        doctorId: true,
        patientProfile: {
          select: { id: true, fullName: true, patientCode: true, phone: true },
        },
      },
      orderBy: [{ bookingDate: 'asc' }, { startTime: 'asc' }],
    });
    return { count: bookings.length, bookings };
  }

  async ask({ reason, ...dto }: NewLeaveDto, user: AuthUser) {
    const period = this.period(dto, user);
    if (period.fromDate < getClinicTodayUtc()) {
      throw new ApiException(
        'SCHEDULE.PAST_DATE',
        'This day is over',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    const overlap = await this.prisma.doctorLeave.findFirst({
      where: {
        doctorId: period.doctorId,
        status: { in: ['PENDING', 'APPROVED'] },
        fromDate: { lte: period.toDate },
        toDate: { gte: period.fromDate },
        ...(period.part && { OR: [{ part: null }, { part: period.part }] }),
      },
    });
    if (overlap) {
      throw new ApiException(
        'SCHEDULE.LEAVE_OVERLAP',
        'There is already a leave on these days',
        HttpStatus.CONFLICT,
      );
    }
    const leave = await this.prisma.doctorLeave.create({
      data: { ...period, reason, requestedById: user.id },
    });
    // The owner does not ask themself
    if (hasPermission(user, 'timeoff.approve')) {
      return this.approve(leave.id, user);
    }
    await this.quietly(async () => {
      const names = await this.reader.names([user.id]);
      await this.notifications.notifyRole({
        role: StaffRole.OWNER,
        code: 'LEAVE_REQUESTED',
        params: {
          doctorName: names.get(user.id) ?? '',
          from: leave.fromDate.toISOString(),
          to: leave.toDate.toISOString(),
        },
        type: 'ADMIN_ACTIVITY',
        metadata: { leaveId: leave.id },
      });
    });
    return this.list(user);
  }

  /** The days close, and every appointment on them becomes a call to make. */
  async approve(id: string, user: AuthUser) {
    const { leave, doctorIds } = await this.prisma.$transaction(async (tx) => {
      const leave = await this.decide(tx, id, ['PENDING'], {
        status: 'APPROVED',
        decidedById: user.id,
        decidedAt: new Date(),
      });
      const doctorIds = await this.closeDays(tx, leave, user.id);
      const bookings = await tx.booking.findMany({
        where: this.affected(leave),
        select: { id: true, patientProfileId: true, doctorId: true },
      });
      await tx.callTask.createMany({
        data: bookings.map((b) => ({
          kind: 'DOCTOR_AWAY' as const,
          key: `DOCTOR_AWAY:${b.id}:${id}`,
          patientProfileId: b.patientProfileId,
          bookingId: b.id,
          doctorId: b.doctorId,
          leaveId: id,
          dueDate: getClinicTodayUtc(),
        })),
        skipDuplicates: true,
      });
      return { leave, doctorIds };
    });
    await this.forgetSlots(doctorIds);
    await this.tellRequester(leave, user, 'LEAVE_APPROVED');
    return this.list(user);
  }

  async refuse(id: string, reason: string, user: AuthUser) {
    const leave = await this.decide(this.prisma, id, ['PENDING'], {
      status: 'REFUSED',
      refuseReason: reason,
      decidedById: user.id,
      decidedAt: new Date(),
    });
    await this.tellRequester(leave, user, 'LEAVE_REFUSED');
    return this.list(user);
  }

  /** The doctor comes after all: the days open again and nobody is called. */
  async withdraw(id: string, user: AuthUser) {
    const decides = hasPermission(user, 'timeoff.approve');
    const own = await this.prisma.doctorLeave.findUnique({ where: { id } });
    if (!decides && own?.requestedById !== user.id) {
      throw new ApiException(
        'SCHEDULE.FORBIDDEN',
        'This is not your leave',
        HttpStatus.FORBIDDEN,
      );
    }
    const doctorIds = await this.prisma.$transaction(async (tx) => {
      await this.decide(tx, id, ['PENDING', 'APPROVED'], {
        status: 'WITHDRAWN',
        decidedAt: new Date(),
      });
      const days = await tx.doctorOffDay.findMany({
        where: { leaveId: id },
        select: { doctorId: true },
      });
      const parts = await tx.doctorBreakTime.findMany({
        where: { leaveId: id },
        select: { doctorId: true },
      });
      await tx.doctorOffDay.deleteMany({ where: { leaveId: id } });
      await tx.doctorBreakTime.deleteMany({ where: { leaveId: id } });
      await tx.callTask.updateMany({
        where: { leaveId: id, doneAt: null },
        data: { doneAt: new Date() },
      });
      return [...days, ...parts].map((d) => d.doctorId);
    });
    await this.forgetSlots(doctorIds);
    return this.list(user);
  }

  // ── Helpers ────────────────────────────────────────────────────────────

  private period(dto: LeavePeriodDto, user: AuthUser): Period {
    const doctorId = dto.doctorId ?? null;
    if (doctorId !== user.id && !hasPermission(user, 'schedule.manage')) {
      throw new ApiException(
        'SCHEDULE.FORBIDDEN',
        'Doctors can only change their own schedule',
        HttpStatus.FORBIDDEN,
      );
    }
    const fromDate = dayOf(dto.from);
    const toDate = dayOf(dto.to);
    const days = (toDate.getTime() - fromDate.getTime()) / DAY_MS;
    if (days < 0 || days > MAX_DAYS) {
      throw new ApiException(
        'SCHEDULE.WRONG_PERIOD',
        'The last day must be after the first',
        HttpStatus.UNPROCESSABLE_ENTITY,
        'Leave not saved',
        { days: MAX_DAYS },
      );
    }
    return { doctorId, fromDate, toDate, part: dto.part ?? null };
  }

  private affected({ doctorId, fromDate, toDate, part }: Period) {
    const half: Record<DayPart, Prisma.BookingWhereInput> = {
      MORNING: { startTime: { lt: NOON } },
      AFTERNOON: { startTime: { gte: NOON } },
    };
    return {
      ...(doctorId && { doctorId }),
      bookingDate: { gte: fromDate, lte: toDate },
      appointment: 'BOOKED',
      isPreBooked: true,
      ...(part && half[part]),
    } satisfies Prisma.BookingWhereInput;
  }

  private countAffected(period: Period): Promise<number> {
    return this.prisma.booking.count({ where: this.affected(period) });
  }

  private async decide(
    tx: Tx,
    id: string,
    from: DoctorLeave['status'][],
    data: Prisma.DoctorLeaveUpdateManyMutationInput,
  ): Promise<DoctorLeave> {
    const { count } = await tx.doctorLeave.updateMany({
      where: { id, status: { in: from } },
      data,
    });
    if (count === 0) {
      throw new ApiException(
        'SCHEDULE.LEAVE_DECIDED',
        'Somebody has already decided this',
        HttpStatus.CONFLICT,
      );
    }
    return tx.doctorLeave.findUniqueOrThrow({ where: { id } });
  }

  private async closeDays(
    tx: Tx,
    leave: DoctorLeave,
    approvedBy: string,
  ): Promise<string[]> {
    const { id: leaveId, doctorId, fromDate, toDate, part } = leave;
    const hours = await tx.doctorWorkingHours.findMany({
      where: doctorId ? { doctorId } : {},
      select: { doctorId: true, dayOfWeek: true },
    });
    const days: { doctorId: string; day: Date }[] = [];
    for (let t = fromDate.getTime(); t <= toDate.getTime(); t += DAY_MS) {
      const day = new Date(t);
      for (const h of hours) {
        if (h.dayOfWeek === getDayOfWeek(day)) {
          days.push({ doctorId: h.doctorId, day });
        }
      }
    }
    if (part) {
      await tx.doctorBreakTime.createMany({
        data: days.map(({ doctorId, day }) => ({
          doctorId,
          breakDate: day,
          startTime: part === 'MORNING' ? '00:00' : NOON,
          endTime: part === 'MORNING' ? NOON : '23:59',
          leaveId,
        })),
      });
    } else {
      await tx.doctorOffDay.createMany({
        data: days.map(({ doctorId, day }) => ({
          doctorId,
          offDate: day,
          status: 'APPROVED' as const,
          approvedBy,
          leaveId,
        })),
        skipDuplicates: true,
      });
    }
    return [...new Set(days.map((d) => d.doctorId))];
  }

  private async forgetSlots(doctorIds: string[]): Promise<void> {
    for (const doctorId of new Set(doctorIds)) {
      await invalidateDoctorSlotsCache(this.redis, doctorId);
    }
  }

  private async tellRequester(
    leave: DoctorLeave,
    decider: AuthUser,
    code: 'LEAVE_APPROVED' | 'LEAVE_REFUSED',
  ): Promise<void> {
    if (leave.requestedById === decider.id) return;
    await this.quietly(() =>
      this.notifications.createInAppNotification({
        userId: leave.requestedById,
        code,
        params: {
          from: leave.fromDate.toISOString(),
          to: leave.toDate.toISOString(),
          reason: leave.refuseReason ?? '',
        },
        type: 'SYSTEM',
        metadata: { leaveId: leave.id },
      }),
    );
  }

  private async quietly(send: () => Promise<unknown>): Promise<void> {
    try {
      await send();
    } catch (error) {
      this.logger.error(
        'A notice about a leave was not sent',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
