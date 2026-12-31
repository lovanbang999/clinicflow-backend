import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AppointmentStatus,
  BookingSource,
  BookingStatus,
  Prisma,
  StaffRole,
} from '@prisma/client';
import { dayOf } from 'src/common/dto/fields';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import { minutesToTime, timeToMinutes } from 'src/common/utils/time.util';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { lockDoctor } from 'src/core/database/row-lock';
import { RedisService } from 'src/core/redis/redis.service';
import { BookingsService } from 'src/modules/bookings/bookings.service';
import { BookingNotificationService } from 'src/modules/bookings/services/booking-notification.service';
import { BookingCreationService } from 'src/modules/bookings/services/booking-creation.service';
import { SlotsService } from 'src/modules/schedules/services/slots.service';
import { invalidateDoctorSlotsCache } from 'src/modules/schedules/utils/slots-cache.util';
import {
  NewAppointmentDto,
  RescheduleDto,
  SlotDto,
} from './dto/appointment.dto';

const bookingRow = {
  id: true,
  bookingCode: true,
  bookingDate: true,
  startTime: true,
  endTime: true,
  status: true,
  appointment: true,
  source: true,
  doctorId: true,
  patientNotes: true,
  service: { select: { id: true, name: true, durationMinutes: true } },
  patientProfile: {
    select: {
      id: true,
      patientCode: true,
      fullName: true,
      dateOfBirth: true,
      gender: true,
      phone: true,
    },
  },
  visit: { select: { id: true, status: true, station: true } },
  serviceRequest: { select: { id: true, status: true } },
} as const satisfies Prisma.BookingSelect;

/** Appointments: who comes when, and moving them to another time. */
@Injectable()
export class CalendarService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly slots: SlotsService,
    private readonly creation: BookingCreationService,
    private readonly bookings: BookingsService,
    private readonly redis: RedisService,
    private readonly notices: BookingNotificationService,
  ) {}

  /** Doctors with their hours and absences, and every appointment between two days. */
  async calendar(from: string, to: string) {
    const days = { gte: dayOf(from), lte: dayOf(to) };
    const [doctors, bookings] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          roles: { has: StaffRole.DOCTOR },
          isActive: true,
          deletedAt: null,
        },
        select: {
          id: true,
          fullName: true,
          doctorProfile: {
            select: { specialties: true, consultationFee: true },
          },
          workingHours: {
            select: {
              dayOfWeek: true,
              startTime: true,
              endTime: true,
              breakStartTime: true,
              breakEndTime: true,
            },
          },
          offDays: {
            where: { offDate: days, status: 'APPROVED' },
            select: { offDate: true },
          },
          breakTimes: {
            where: { breakDate: days },
            select: { breakDate: true, startTime: true, endTime: true },
          },
        },
        orderBy: { fullName: 'asc' },
      }),
      this.prisma.booking.findMany({
        where: { bookingDate: days, isPreBooked: true },
        select: bookingRow,
        orderBy: [{ bookingDate: 'asc' }, { startTime: 'asc' }],
      }),
    ]);
    return { doctors, bookings };
  }

  /** By phone or at the desk. The patient has already agreed: confirmed at once. */
  async book(dto: NewAppointmentDto, user: AuthUser) {
    await this.requireFree(dto, dto.serviceId, dto.patientProfileId);
    const booking = await this.creation.createByReceptionist(
      {
        patientProfileId: dto.patientProfileId,
        doctorId: dto.doctorId,
        serviceId: dto.serviceId,
        bookingDate: dto.date,
        startTime: dto.startTime,
        patientNotes: dto.note,
        isPreBooked: true,
        source: BookingSource.PHONE,
      },
      user.id,
    );
    await this.bookings.updateStatus(
      booking.id,
      { status: BookingStatus.CONFIRMED, reason: 'Booked by phone' },
      user.id,
      user,
    );
    return this.booking(booking.id);
  }

  async reschedule(id: string, dto: RescheduleDto, user: AuthUser) {
    const before = await this.prisma.booking.findUnique({
      where: { id },
      include: { service: { select: { durationMinutes: true } } },
    });
    if (!before) {
      throw new ApiException(
        'BOOKING.NOT_FOUND',
        'Booking not found',
        HttpStatus.NOT_FOUND,
      );
    }
    await this.requireFree(
      dto,
      before.serviceId ?? undefined,
      before.patientProfileId,
    );
    await this.prisma.$transaction(async (tx) => {
      await lockDoctor(tx, dto.doctorId);
      const taken = await tx.booking.count({
        where: {
          id: { not: id },
          doctorId: dto.doctorId,
          bookingDate: dayOf(dto.date),
          startTime: dto.startTime,
          appointment: {
            in: [AppointmentStatus.BOOKED, AppointmentStatus.ARRIVED],
          },
        },
      });
      const service = before.serviceId
        ? await tx.service.findUnique({
            where: { id: before.serviceId },
            select: { maxSlotsPerHour: true },
          })
        : null;
      if (taken >= (service?.maxSlotsPerHour ?? 1)) this.refuseTaken();
      const { count } = await tx.booking.updateMany({
        where: { id, appointment: AppointmentStatus.BOOKED, visit: null },
        data: {
          doctorId: dto.doctorId,
          bookingDate: dayOf(dto.date),
          startTime: dto.startTime,
          endTime: minutesToTime(
            timeToMinutes(dto.startTime) +
              (before.service?.durationMinutes ?? 30),
          ),
          reminderSentAt: null,
        },
      });
      if (count === 0) {
        throw new ApiException(
          'BOOKING.INVALID_STATUS',
          'This appointment is over or cancelled',
          HttpStatus.CONFLICT,
        );
      }
      await tx.bookingStatusHistory.create({
        data: {
          bookingId: id,
          oldStatus: before.status,
          newStatus: before.status,
          changedById: user.id,
          reason: dto.reason ?? 'Moved to another time',
        },
      });
    });
    await Promise.all(
      [before.doctorId, dto.doctorId].map((doctorId) =>
        invalidateDoctorSlotsCache(this.redis, doctorId),
      ),
    );
    const isSameTime =
      before.startTime === dto.startTime &&
      before.bookingDate.getTime() === dayOf(dto.date).getTime();
    // Another doctor at the same time matters to the patient too
    if (!isSameTime || before.doctorId !== dto.doctorId) {
      await this.notices.sendMovedNotification(id);
    }
    return this.booking(id);
  }

  booking(id: string) {
    return this.prisma.booking.findUniqueOrThrow({
      where: { id },
      select: bookingRow,
    });
  }

  private async requireFree(
    { doctorId, date, startTime }: SlotDto,
    serviceId?: string,
    patientId?: string,
  ): Promise<void> {
    const { availableSlots } = await this.slots.getAvailableSlots({
      doctorId,
      date,
      serviceId,
      patientId,
    });
    const slots: { time: string; available: boolean }[] = availableSlots;
    if (!slots.some((s) => s.time === startTime && s.available)) {
      this.refuseTaken();
    }
  }

  private refuseTaken(): never {
    throw new ApiException(
      'BOOKING.SLOT_TAKEN',
      'The doctor is not free at this time',
      HttpStatus.CONFLICT,
    );
  }
}
