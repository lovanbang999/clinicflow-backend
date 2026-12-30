import { HttpStatus, Injectable } from '@nestjs/common';
import { CallKind, CallResult, Prisma } from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import {
  getClinicTodayUtc,
  startOfClinicDay,
} from 'src/common/utils/date.util';
import { getDayOfWeek } from 'src/common/utils/time.util';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { VisitReader } from 'src/core/visits/visit-reader';
import { BookingsService } from 'src/modules/bookings/bookings.service';
import { CallAttemptDto } from './dto/appointment.dto';

const DAY_MS = 86_400_000;
const addDays = (day: Date, days: number) =>
  new Date(day.getTime() + days * DAY_MS);

/** What a call about each thing can lead to. */
export const CALL_RESULTS: Record<CallKind, readonly CallResult[]> = {
  DOCTOR_AWAY: ['RESCHEDULED', 'CANCELLED', 'NO_ANSWER'],
  REMINDER: ['WILL_COME', 'RESCHEDULED', 'CANCELLED', 'NO_ANSWER', 'TEXT_SENT'],
  FOLLOW_UP: [
    'BOOKED',
    'WILL_CALL',
    'NO_THANKS',
    'STOP_CALLING',
    'NO_ANSWER',
    'TEXT_SENT',
  ],
  NO_SHOW: ['BOOKED', 'WILL_CALL', 'NO_THANKS', 'NO_ANSWER'],
};
/** The task stays on the list after these. */
const NOT_REACHED: CallResult[] = ['NO_ANSWER', 'TEXT_SENT'];

type NewTask = Omit<Prisma.CallTaskCreateManyInput, 'id'>;

/** Who the front desk has to call, and what came of it. */
@Injectable()
export class CallsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bookings: BookingsService,
    private readonly reader: VisitReader,
  ) {}

  async list() {
    await this.collect();
    const found = await this.prisma.callTask.findMany({
      where: {
        dueDate: { lte: getClinicTodayUtc() },
        OR: [{ doneAt: null }, { doneAt: { gte: startOfClinicDay() } }],
      },
      include: { attempts: { orderBy: { createdAt: 'asc' } } },
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }],
    });
    // Nobody is reminded of an hour that has to move first
    const toMove = new Set(
      found
        .filter((t) => t.kind === 'DOCTOR_AWAY' && !t.doneAt)
        .map((t) => t.bookingId),
    );
    const tasks = found.filter(
      (t) => t.kind !== 'REMINDER' || !toMove.has(t.bookingId),
    );
    const [patients, bookings, names] = await Promise.all([
      this.prisma.patientProfile.findMany({
        where: { id: { in: tasks.map((t) => t.patientProfileId) } },
        select: {
          id: true,
          patientCode: true,
          fullName: true,
          dateOfBirth: true,
          phone: true,
          allowsReminders: true,
          relatives: true,
        },
      }),
      this.prisma.booking.findMany({
        where: { id: { in: tasks.flatMap((t) => t.bookingId ?? []) } },
        select: {
          id: true,
          bookingDate: true,
          startTime: true,
          appointment: true,
          serviceId: true,
          doctorId: true,
        },
      }),
      this.reader.names(
        tasks.flatMap((t) => [t.doctorId, ...t.attempts.map((a) => a.byId)]),
      ),
    ]);
    return tasks.map(({ attempts, ...task }) => ({
      ...task,
      patient: patients.find((p) => p.id === task.patientProfileId) ?? null,
      booking: bookings.find((b) => b.id === task.bookingId) ?? null,
      doctorName: names.get(task.doctorId ?? '') ?? null,
      results: CALL_RESULTS[task.kind],
      attempts: attempts.map(({ byId, ...attempt }) => ({
        ...attempt,
        by: names.get(byId) ?? null,
      })),
    }));
  }

  async record(id: string, { result, note }: CallAttemptDto, user: AuthUser) {
    const task = await this.prisma.callTask.findUnique({ where: { id } });
    if (!task || task.doneAt) {
      throw new ApiException(
        'CALL.DONE',
        'Somebody has already made this call',
        HttpStatus.CONFLICT,
      );
    }
    if (!CALL_RESULTS[task.kind].includes(result)) {
      throw new ApiException(
        'CALL.WRONG_RESULT',
        'This result does not fit the reason of the call',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    if (result === 'TEXT_SENT')
      await this.requireConsent(task.patientProfileId);
    if (result === 'CANCELLED' && task.bookingId) {
      await this.bookings.cancelBooking(
        task.bookingId,
        user.id,
        note || 'Cancelled on the phone',
        user,
      );
    }
    const isDone = !NOT_REACHED.includes(result);
    await this.prisma.callTask.update({
      where: { id },
      data: {
        ...(isDone && { doneAt: new Date(), result }),
        attempts: { create: { result, note, byId: user.id } },
      },
    });
    return this.list();
  }

  private async requireConsent(patientProfileId: string): Promise<void> {
    const patient = await this.prisma.patientProfile.findUniqueOrThrow({
      where: { id: patientProfileId },
      select: { allowsReminders: true },
    });
    if (patient.allowsReminders) return;
    throw new ApiException(
      'CALL.NO_CONSENT',
      'The patient has not agreed to messages. Please call',
      HttpStatus.CONFLICT,
    );
  }

  // ── Which calls there are today ────────────────────────────────────────

  /** Safe to run again and again: the key of a task exists only once. */
  private async collect(): Promise<void> {
    const today = getClinicTodayUtc();
    const [reminders, followUps, noShows] = await Promise.all([
      this.reminders(today),
      this.followUps(today),
      this.noShows(today),
    ]);
    await this.prisma.callTask.createMany({
      data: [...reminders, ...followUps, ...noShows],
      skipDuplicates: true,
    });
    // Cancelled, moved or arrived meanwhile: no need to call any more
    await this.prisma.$executeRaw`
      UPDATE call_tasks t SET "doneAt" = now()
      FROM bookings b
      WHERE b.id = t."bookingId" AND t."doneAt" IS NULL
        AND t.kind IN ('REMINDER', 'DOCTOR_AWAY')
        AND b.appointment <> 'BOOKED'`;
  }

  private async reminders(today: Date): Promise<NewTask[]> {
    const day = await this.nextWorkingDay(today);
    if (!day) return [];
    const bookings = await this.prisma.booking.findMany({
      where: { bookingDate: day, appointment: 'BOOKED', isPreBooked: true },
      select: { id: true, patientProfileId: true, doctorId: true },
    });
    return bookings.map((b) => ({
      kind: 'REMINDER',
      key: `REMINDER:${b.id}:${day.toISOString().slice(0, 10)}`,
      patientProfileId: b.patientProfileId,
      bookingId: b.id,
      doctorId: b.doctorId,
      dueDate: today,
    }));
  }

  /** On Saturday the desk calls the patients of Monday. */
  private async nextWorkingDay(today: Date): Promise<Date | null> {
    const hours = await this.prisma.doctorWorkingHours.findMany({
      where: { isActive: true },
      select: { doctorId: true, dayOfWeek: true },
    });
    const off = await this.prisma.doctorOffDay.findMany({
      where: { status: 'APPROVED', offDate: { gt: today } },
      select: { doctorId: true, offDate: true },
    });
    for (let i = 1; i <= 14; i++) {
      const day = addDays(today, i);
      const works = hours.some(
        (h) =>
          h.dayOfWeek === getDayOfWeek(day) &&
          !off.some(
            (o) =>
              o.doctorId === h.doctorId &&
              o.offDate.getTime() === day.getTime(),
          ),
      );
      if (works) return day;
    }
    return null;
  }

  /** Asked to come back in the next days, and has no appointment yet. */
  private async followUps(today: Date): Promise<NewTask[]> {
    const records = await this.prisma.medicalRecord.findMany({
      where: {
        signedAt: { not: null },
        followUpDate: { gte: addDays(today, -7), lte: addDays(today, 3) },
      },
      select: {
        id: true,
        patientProfileId: true,
        doctorId: true,
        followUpDate: true,
      },
    });
    const patientIds = records.map((r) => r.patientProfileId);
    const [booked, stopped] = await Promise.all([
      this.prisma.booking.findMany({
        where: {
          patientProfileId: { in: patientIds },
          bookingDate: { gte: addDays(today, -7) },
          appointment: { in: ['BOOKED', 'ARRIVED'] },
        },
        select: {
          patientProfileId: true,
          bookingDate: true,
          appointment: true,
        },
      }),
      this.prisma.callTask.findMany({
        where: {
          patientProfileId: { in: patientIds },
          result: 'STOP_CALLING',
        },
        select: { patientProfileId: true },
      }),
    ]);
    const quiet = new Set([
      ...booked
        .filter((b) => b.appointment === 'BOOKED')
        .map((b) => b.patientProfileId),
      ...stopped.map((t) => t.patientProfileId),
    ]);
    return records
      .filter((r) => !quiet.has(r.patientProfileId))
      .map((r) => ({
        kind: 'FOLLOW_UP',
        key: `FOLLOW_UP:${r.id}`,
        patientProfileId: r.patientProfileId,
        doctorId: r.doctorId,
        dueDate: addDays(r.followUpDate!, -3),
      }));
  }

  private async noShows(today: Date): Promise<NewTask[]> {
    const bookings = await this.prisma.booking.findMany({
      where: {
        appointment: 'NO_SHOW',
        bookingDate: { gte: addDays(today, -3), lte: today },
      },
      select: {
        id: true,
        patientProfileId: true,
        doctorId: true,
        bookingDate: true,
      },
    });
    const later = await this.prisma.booking.findMany({
      where: {
        patientProfileId: { in: bookings.map((b) => b.patientProfileId) },
        bookingDate: { gte: today },
        appointment: { in: ['BOOKED', 'ARRIVED'] },
      },
      select: { patientProfileId: true },
    });
    return bookings
      .filter(
        (b) => !later.some((l) => l.patientProfileId === b.patientProfileId),
      )
      .map((b) => ({
        kind: 'NO_SHOW',
        key: `NO_SHOW:${b.id}`,
        patientProfileId: b.patientProfileId,
        bookingId: b.id,
        doctorId: b.doctorId,
        dueDate: b.bookingDate,
      }));
  }
}
