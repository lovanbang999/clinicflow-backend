import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { BookingSource, Prisma, StaffRole } from '@prisma/client';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import { clinicDateTime, getClinicTodayUtc } from 'src/common/utils/date.util';
import { getDayOfWeek } from 'src/common/utils/time.util';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import {
  FASTING_UNTIL,
  lastMealAt,
  mayStartAt,
} from 'src/core/patients/fasting';
import { FamilyService } from 'src/modules/access/family.service';
import { CalendarService } from 'src/modules/appointments/calendar.service';
import { BookingsService } from 'src/modules/bookings/bookings.service';
import { BookingCreationService } from 'src/modules/bookings/services/booking-creation.service';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import {
  CancelDto,
  MyAppointmentDto,
  NewTimeDto,
} from './dto/patient-area.dto';
import { doctorRow, MyVisitsService } from './my-visits.service';

const DAY_MS = 86_400_000;
/** How far ahead patients choose a day. */
export const BOOKING_DAYS = 14;
/** Missed and cancelled ones are listed this long. */
const HISTORY_DAYS = 365;

const serviceRow = {
  id: true,
  name: true,
  description: true,
  preparationNotes: true,
  fastingHours: true,
  durationMinutes: true,
  price: true,
  category: { select: { id: true, name: true } },
} as const satisfies Prisma.ServiceSelect;

const bookingRow = {
  id: true,
  bookingCode: true,
  bookingDate: true,
  startTime: true,
  endTime: true,
  status: true,
  appointment: true,
  patientNotes: true,
  cancelReason: true,
  bookedBy: true,
  statusHistory: {
    where: { newStatus: 'CANCELLED', changedBy: { accountType: 'STAFF' } },
    select: { reason: true },
    take: 1,
  },
  patientProfileId: true,
  patientProfile: { select: { fullName: true } },
  doctorId: true,
  doctor: doctorRow,
  visit: { select: { id: true } },
  serviceRequest: {
    select: {
      id: true,
      status: true,
      hasDiabetes: true,
      cancelReason: true,
      items: { orderBy: { name: 'asc' } },
    },
  },
} as const satisfies Prisma.BookingSelect;

type BookingRow = Prisma.BookingGetPayload<{ select: typeof bookingRow }>;

/** The appointments of a family: making, moving and cancelling them online. */
@Injectable()
export class MyAppointmentsService {
  private readonly logger = new Logger(MyAppointmentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly family: FamilyService,
    private readonly calendar: CalendarService,
    private readonly bookings: BookingsService,
    private readonly creation: BookingCreationService,
    private readonly notifications: NotificationsService,
    private readonly visits: MyVisitsService,
  ) {}

  /** Doctors with the days they are away, and the services one can ask for. */
  async options() {
    const today = getClinicTodayUtc();
    const days = Array.from(
      { length: BOOKING_DAYS },
      (_, i) => new Date(today.getTime() + i * DAY_MS),
    );
    const [doctors, services] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          roles: { has: StaffRole.DOCTOR },
          isActive: true,
          deletedAt: null,
          workingHours: { some: { isActive: true } },
        },
        select: {
          ...doctorRow.select,
          doctorProfile: {
            select: {
              ...doctorRow.select.doctorProfile.select,
              bio: true,
              consultationFee: true,
              yearsOfExperience: true,
            },
          },
          workingHours: {
            where: { isActive: true },
            select: { dayOfWeek: true },
          },
          offDays: {
            where: { status: 'APPROVED', offDate: { in: days } },
            select: { offDate: true },
          },
        },
        orderBy: { fullName: 'asc' },
      }),
      this.prisma.service.findMany({
        // Seeing a doctor is an appointment, not something to ask for
        where: {
          isActive: true,
          bookableOnline: true,
          radiation: false,
          performerType: 'TECHNICIAN',
        },
        select: serviceRow,
        orderBy: { name: 'asc' },
      }),
    ]);
    return {
      fastingUntil: FASTING_UNTIL,
      doctors: doctors.map(({ workingHours, offDays, ...doctor }) => {
        const works = new Set(workingHours.map((h) => h.dayOfWeek));
        const away = new Set(offDays.map((d) => d.offDate.getTime()));
        return {
          ...doctor,
          fee: Number(doctor.doctorProfile?.consultationFee ?? 0),
          days: days.map((day) => ({
            date: day.toISOString().slice(0, 10),
            isOpen: works.has(getDayOfWeek(day)) && !away.has(day.getTime()),
          })),
        };
      }),
      services: services.map((s) => ({ ...s, price: Number(s.price) })),
    };
  }

  async list(user: AuthUser) {
    const today = getClinicTodayUtc();
    const [bookings, followUps] = await Promise.all([
      this.bookingsOf(user, {
        OR: [
          { appointment: 'BOOKED', bookingDate: { gte: today } },
          {
            appointment: { in: ['CANCELLED', 'NO_SHOW'] },
            bookingDate: {
              gte: new Date(today.getTime() - HISTORY_DAYS * DAY_MS),
            },
          },
        ],
      }),
      this.visits.followUps(user.id),
    ]);
    const shown = await this.shown(bookings);
    return {
      upcoming: shown.filter((b) => b.appointment === 'BOOKED'),
      ended: shown.filter((b) => b.appointment !== 'BOOKED').reverse(),
      followUps,
    };
  }

  async one(id: string, user: AuthUser) {
    return (await this.shown([await this.find(id, user)]))[0];
  }

  async book({ date, reason, ...dto }: MyAppointmentDto, user: AuthUser) {
    const booking = await this.creation.create(
      {
        ...dto,
        bookingDate: date,
        patientNotes: reason,
        source: BookingSource.ONLINE,
      },
      user.id,
    );
    return this.one(booking.id, user);
  }

  async move(id: string, dto: NewTimeDto, user: AuthUser) {
    const booking = await this.find(id, user);
    this.requireOpen(booking);
    const { serviceRequest } = booking;
    if (serviceRequest) {
      const services = await this.servicesOf([booking]);
      const wanted = serviceRequest.items.flatMap(
        (i) => services.get(i.serviceId) ?? [],
      );
      if (
        !mayStartAt(dto.startTime, wanted, serviceRequest.hasDiabetes ?? false)
      ) {
        throw new ApiException(
          'REQUEST.MORNING_ONLY',
          'Tests on an empty stomach are done in the morning',
          HttpStatus.UNPROCESSABLE_ENTITY,
          'The appointment was not moved',
          { time: FASTING_UNTIL },
        );
      }
    }
    await this.calendar.reschedule(
      id,
      { ...dto, reason: 'Moved by the patient' },
      user,
    );
    await this.tellDesk(booking, dto);
    return this.one(id, user);
  }

  async cancel(id: string, { reason }: CancelDto, user: AuthUser) {
    const booking = await this.find(id, user);
    this.requireOpen(booking);
    await this.bookings.cancelBooking(id, user.id, reason, user);
    await this.prisma.booking.update({
      where: { id },
      data: { cancelReason: reason, cancelledBy: user.id },
    });
    if (booking.serviceRequest) {
      await this.prisma.serviceRequest.update({
        where: { id: booking.serviceRequest.id },
        data: {
          status: 'CANCELLED',
          cancelReason: reason,
          items: {
            updateMany: {
              where: { decision: 'WAITING' },
              data: { decision: 'CANCELLED' },
            },
          },
        },
      });
    }
    return this.one(id, user);
  }

  /** One service less. Without the last one there is nothing left to come for. */
  async dropService(id: string, itemId: string, user: AuthUser) {
    const booking = await this.find(id, user);
    this.requireOpen(booking);
    const items = booking.serviceRequest?.items ?? [];
    const { count } = await this.prisma.serviceRequestItem.updateMany({
      where: {
        id: itemId,
        requestId: booking.serviceRequest?.id ?? '',
        decision: { in: ['WAITING', 'APPROVED'] },
      },
      data: { decision: 'CANCELLED' },
    });
    if (count === 0) {
      throw new ApiException(
        'REQUEST.HANDLED',
        'Somebody has already handled this request',
        HttpStatus.CONFLICT,
      );
    }
    const hasMore = items.some(
      (i) =>
        i.id !== itemId &&
        i.decision !== 'CANCELLED' &&
        i.decision !== 'DECLINED',
    );
    return hasMore
      ? this.one(id, user)
      : this.cancel(id, { reason: 'OTHER' }, user);
  }

  // ── Helpers ────────────────────────────────────────────────────────────

  /**
   * Of a relative whose record is closed only what this account booked: two
   * joined profiles may hold more than the account ever knew about.
   */
  private async bookingsOf(
    user: AuthUser,
    where: Prisma.BookingWhereInput,
  ): Promise<BookingRow[]> {
    const members = await this.family.members(user.id);
    const ids = (canOpen: boolean) =>
      members.filter((m) => m.canOpen === canOpen).map((m) => m.id);
    return this.prisma.booking.findMany({
      where: {
        isPreBooked: true,
        AND: [
          where,
          {
            OR: [
              { patientProfileId: { in: ids(true) } },
              { patientProfileId: { in: ids(false) }, bookedBy: user.id },
            ],
          },
        ],
      },
      select: bookingRow,
      orderBy: [{ bookingDate: 'asc' }, { startTime: 'asc' }],
    });
  }

  private async find(id: string, user: AuthUser): Promise<BookingRow> {
    const [booking] = await this.bookingsOf(user, { id });
    if (!booking) {
      throw new ApiException(
        MessageCodes.BOOKING_NOT_FOUND,
        'Booking not found',
        HttpStatus.NOT_FOUND,
      );
    }
    return booking;
  }

  /** Until the appointment begins. After that the front desk decides. */
  private isOpen({ appointment, visit, bookingDate, startTime }: BookingRow) {
    return (
      appointment === 'BOOKED' &&
      !visit &&
      clinicDateTime(bookingDate, startTime ?? '23:59') > new Date()
    );
  }

  private requireOpen(booking: BookingRow): void {
    if (this.isOpen(booking)) return;
    throw new ApiException(
      'BOOKING.TOO_LATE',
      'This appointment has begun or is over',
      HttpStatus.CONFLICT,
    );
  }

  private async servicesOf(bookings: BookingRow[]) {
    const ids = bookings.flatMap((b) =>
      (b.serviceRequest?.items ?? []).map((i) => i.serviceId),
    );
    const services = await this.prisma.service.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        name: true,
        fastingHours: true,
        preparationNotes: true,
      },
    });
    return new Map(services.map((s) => [s.id, s]));
  }

  private async shown(bookings: BookingRow[]) {
    const [services, away] = await Promise.all([
      this.servicesOf(bookings),
      this.absences(bookings),
    ]);
    return bookings.map((row) => {
      const { serviceRequest } = row;
      const items = (serviceRequest?.items ?? []).map((item) => ({
        id: item.id,
        decision: item.decision,
        reason: item.reason,
        price: item.price,
        changedToName: item.changedToName,
        service: services.get(item.serviceId) ?? {
          id: item.serviceId,
          name: item.name,
          fastingHours: 0,
          preparationNotes: null,
        },
      }));
      const wanted = items.filter(
        (i) => i.decision === 'WAITING' || i.decision === 'APPROVED',
      );
      const isOpen = this.isOpen(row);
      return {
        id: row.id,
        bookingCode: row.bookingCode,
        bookingDate: row.bookingDate,
        startTime: row.startTime,
        endTime: row.endTime,
        appointment: row.appointment,
        reason: row.patientNotes,
        patientProfileId: row.patientProfileId,
        patientName: row.patientProfile.fullName,
        doctor: row.doctor,
        visitId: row.visit?.id ?? null,
        /** The patient's own reason, one of CANCEL_REASONS. */
        cancelReason: row.cancelReason,
        /** The words of the clinic, when the clinic cancelled. */
        clinicReason: row.statusHistory[0]?.reason ?? null,
        isOpen,
        isConfirmed: row.status !== 'PENDING',
        isDoctorAway: isOpen && away(row),
        request: serviceRequest && {
          id: serviceRequest.id,
          status: serviceRequest.status,
          cancelReason: serviceRequest.cancelReason,
          items,
          /** The clinic phones about eating, see mayStartAt(). */
          asksAboutDiabetes:
            (serviceRequest.hasDiabetes ?? false) &&
            wanted.some((i) => i.service.fastingHours > 0),
          lastMealAt: lastMealAt(
            row.bookingDate,
            row.startTime,
            wanted.map((i) => i.service),
            serviceRequest.hasDiabetes ?? false,
          ),
        },
      };
    });
  }

  /** Leave approved after the appointment was made. */
  private async absences(bookings: BookingRow[]) {
    const where = {
      doctorId: { in: bookings.map((b) => b.doctorId) },
    };
    const dates = { in: bookings.map((b) => b.bookingDate) };
    const [offDays, breaks] = await Promise.all([
      this.prisma.doctorOffDay.findMany({
        where: { ...where, offDate: dates, status: 'APPROVED' },
      }),
      this.prisma.doctorBreakTime.findMany({
        where: { ...where, breakDate: dates },
      }),
    ]);
    return ({
      doctorId,
      bookingDate,
      startTime,
    }: Pick<BookingRow, 'doctorId' | 'bookingDate' | 'startTime'>) =>
      offDays.some(
        (d) => d.doctorId === doctorId && +d.offDate === +bookingDate,
      ) ||
      breaks.some(
        (b) =>
          b.doctorId === doctorId &&
          +b.breakDate === +bookingDate &&
          startTime !== null &&
          startTime >= b.startTime &&
          startTime < b.endTime,
      );
  }

  private async tellDesk(booking: BookingRow, to: NewTimeDto): Promise<void> {
    try {
      await this.notifications.notifyRole({
        role: StaffRole.RECEPTIONIST,
        code: 'BOOKING_MOVED_DESK',
        params: {
          patientName: booking.patientProfile.fullName,
          date: `${to.date}T00:00:00.000Z`,
          time: to.startTime,
        },
        type: 'SYSTEM',
        metadata: { bookingId: booking.id },
      });
    } catch (error) {
      this.logger.error(
        'The front desk was not told about a new time',
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
