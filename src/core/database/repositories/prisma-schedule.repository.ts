import { Injectable } from '@nestjs/common';
import {
  BookingStatus,
  DayOfWeek,
  DoctorBreakTime,
  DoctorOffDay,
  DoctorScheduleSlot,
  DoctorWorkingHours,
  OffDayStatus,
  Prisma,
  ScheduleSlotStatus,
} from '@prisma/client';
import { IScheduleRepository } from '../interfaces/schedule.repository.interface';
import { PrismaService } from '../prisma/prisma.service';
import {
  PendingOffDayWithDoctor,
  SlotReservation,
} from '../types/prisma-payload.types';
import { toDateColumn } from 'src/common/utils/date.util';

@Injectable()
export class PrismaScheduleRepository implements IScheduleRepository {
  constructor(private readonly prisma: PrismaService) {}

  // === Schedules (Working Hours, Breaks, Off Days, Slots) ===
  async findDoctorWorkingHours(
    doctorId: string,
    dayOfWeek?: DayOfWeek,
  ): Promise<DoctorWorkingHours | null> {
    if (dayOfWeek) {
      return this.prisma.doctorWorkingHours.findUnique({
        where: { doctorId_dayOfWeek: { doctorId, dayOfWeek } },
      });
    }
    return this.prisma.doctorWorkingHours.findFirst({ where: { doctorId } });
  }

  async findWorkingHoursList(doctorId: string): Promise<DoctorWorkingHours[]> {
    return this.prisma.doctorWorkingHours.findMany({
      where: { doctorId },
      orderBy: { dayOfWeek: 'asc' },
    });
  }

  async createDoctorWorkingHours(
    data: Prisma.DoctorWorkingHoursCreateInput,
  ): Promise<DoctorWorkingHours> {
    return this.prisma.doctorWorkingHours.create({ data });
  }

  async updateDoctorWorkingHours(
    doctorId: string,
    dayOfWeek: DayOfWeek,
    data: Prisma.DoctorWorkingHoursUpdateInput,
  ): Promise<DoctorWorkingHours> {
    return this.prisma.doctorWorkingHours.update({
      where: { doctorId_dayOfWeek: { doctorId, dayOfWeek } },
      data,
    });
  }

  async deleteDoctorWorkingHours(
    doctorId: string,
    dayOfWeek: DayOfWeek,
  ): Promise<DoctorWorkingHours> {
    return this.prisma.doctorWorkingHours.delete({
      where: { doctorId_dayOfWeek: { doctorId, dayOfWeek } },
    });
  }

  async bulkUpdateDoctorWorkingHoursTransaction(
    doctorId: string,
    items: {
      enabled: boolean;
      dayOfWeek: DayOfWeek;
      startTime: string;
      endTime: string;
      breakStartTime?: string | null;
      breakEndTime?: string | null;
    }[],
  ): Promise<DoctorWorkingHours[]> {
    return this.prisma.$transaction(async (tx) => {
      for (const item of items) {
        if (!item.enabled) {
          await tx.doctorWorkingHours.deleteMany({
            where: { doctorId, dayOfWeek: item.dayOfWeek },
          });
          continue;
        }
        await tx.doctorWorkingHours.upsert({
          where: {
            doctorId_dayOfWeek: { doctorId, dayOfWeek: item.dayOfWeek },
          },
          update: {
            startTime: item.startTime,
            endTime: item.endTime,
            breakStartTime: item.breakStartTime ?? null,
            breakEndTime: item.breakEndTime ?? null,
          },
          create: {
            doctorId,
            dayOfWeek: item.dayOfWeek,
            startTime: item.startTime,
            endTime: item.endTime,
            breakStartTime: item.breakStartTime ?? null,
            breakEndTime: item.breakEndTime ?? null,
          },
        });
      }
      return tx.doctorWorkingHours.findMany({
        where: { doctorId },
        orderBy: { dayOfWeek: 'asc' },
      });
    });
  }

  async createDoctorBreakTime(
    data: Prisma.DoctorBreakTimeCreateArgs,
  ): Promise<DoctorBreakTime> {
    return this.prisma.doctorBreakTime.create(data);
  }

  async findDoctorBreakTimes(
    doctorId: string,
    startDate?: Date,
    endDate?: Date,
  ): Promise<DoctorBreakTime[]> {
    const where: Prisma.DoctorBreakTimeWhereInput = { doctorId };
    if (startDate && endDate) {
      where.breakDate = { gte: startDate, lte: endDate };
    } else if (startDate) {
      where.breakDate = { gte: startDate };
    }
    return this.prisma.doctorBreakTime.findMany({
      where,
      orderBy: [{ breakDate: 'asc' }, { startTime: 'asc' }],
    });
  }

  async deleteDoctorBreakTime(
    id: string,
    doctorId?: string,
  ): Promise<DoctorBreakTime> {
    return this.prisma.doctorBreakTime.delete({ where: { id, doctorId } });
  }

  async createDoctorOffDayTransaction(
    data: Prisma.DoctorOffDayCreateInput,
    cancelAffected: boolean,
    affectedBookingIds: string[],
  ): Promise<DoctorOffDay> {
    return this.prisma.$transaction(async (tx) => {
      const offDay = await tx.doctorOffDay.create({ data });
      if (cancelAffected && affectedBookingIds.length > 0) {
        await tx.booking.updateMany({
          where: { id: { in: affectedBookingIds }, visit: null },
          data: { status: BookingStatus.CANCELLED },
        });
      }
      return offDay;
    });
  }

  async findDoctorOffDays(
    doctorId: string,
    startDate?: Date,
    endDate?: Date,
  ): Promise<DoctorOffDay[]> {
    const where: Prisma.DoctorOffDayWhereInput = { doctorId };
    if (startDate && endDate) {
      where.offDate = { gte: startDate, lte: endDate };
    } else if (startDate) {
      where.offDate = { gte: startDate };
    }
    return this.prisma.doctorOffDay.findMany({
      where,
      orderBy: { offDate: 'asc' },
    });
  }

  async findDoctorOffDay(
    doctorId: string,
    date: Date,
  ): Promise<DoctorOffDay | null> {
    return this.prisma.doctorOffDay.findUnique({
      where: { doctorId_offDate: { doctorId, offDate: date } },
    });
  }

  async deleteDoctorOffDay(
    doctorId: string,
    date: Date,
  ): Promise<DoctorOffDay> {
    return this.prisma.doctorOffDay.delete({
      where: { doctorId_offDate: { doctorId, offDate: date } },
    });
  }

  async findDoctorOffDayById(id: string): Promise<DoctorOffDay | null> {
    return this.prisma.doctorOffDay.findUnique({
      where: { id },
    });
  }

  async updateDoctorOffDay(
    id: string,
    data: Prisma.DoctorOffDayUpdateInput,
  ): Promise<DoctorOffDay> {
    return this.prisma.doctorOffDay.update({
      where: { id },
      data,
    });
  }

  async findDoctorScheduleSlot(
    doctorId: string,
    date: Date,
  ): Promise<DoctorScheduleSlot | null> {
    return this.prisma.doctorScheduleSlot.findFirst({
      where: { doctorId, date, isActive: true },
    });
  }

  async countActiveScheduleSlotsForRoom(
    roomId: string,
    dateGte: Date,
  ): Promise<number> {
    return this.prisma.doctorScheduleSlot.count({
      where: {
        roomId,
        date: { gte: dateGte },
        isActive: true,
      },
    });
  }

  async findManyDoctorScheduleSlot(
    args: Prisma.DoctorScheduleSlotFindManyArgs,
  ): Promise<
    Prisma.DoctorScheduleSlotGetPayload<Prisma.DoctorScheduleSlotFindManyArgs>[]
  > {
    return this.prisma.doctorScheduleSlot.findMany(args);
  }

  async findPendingOffDaysWithDoctor(): Promise<PendingOffDayWithDoctor[]> {
    return this.prisma.doctorOffDay.findMany({
      where: { status: OffDayStatus.PENDING },
      include: {
        doctor: {
          select: {
            id: true,
            fullName: true,
            email: true,
          },
        },
      },
      orderBy: { offDate: 'asc' },
    });
  }

  // === Slot Reservations ===
  async createSlotReservation(
    data: Omit<SlotReservation, 'id' | 'createdAt'>,
  ): Promise<SlotReservation> {
    const prisma = this.prisma as PrismaService & {
      slotReservation: {
        create: (args: {
          data: Omit<SlotReservation, 'id' | 'createdAt'>;
        }) => Promise<SlotReservation>;
      };
    };
    return await prisma.slotReservation.create({ data });
  }

  async findSlotReservation(
    doctorId: string,
    date: Date,
    startTime: string,
  ): Promise<SlotReservation | null> {
    return await this.prisma.slotReservation.findFirst({
      where: {
        doctorId,
        bookingDate: date,
        startTime,
        expiresAt: { gt: new Date() },
      },
    });
  }

  async findSlotReservations(
    doctorId: string,
    date: Date,
  ): Promise<SlotReservation[]> {
    return await this.prisma.slotReservation.findMany({
      where: { doctorId, bookingDate: date, expiresAt: { gt: new Date() } },
    });
  }

  async deleteSlotReservation(id: string): Promise<SlotReservation> {
    return await this.prisma.slotReservation.delete({ where: { id } });
  }

  async deleteExpiredReservations(): Promise<Prisma.BatchPayload> {
    return await this.prisma.slotReservation.deleteMany({
      where: { expiresAt: { lte: new Date() } },
    });
  }

  async deleteSlotReservationByDetails(
    doctorId: string,
    date: Date,
    startTime: string,
    patientProfileId: string,
  ): Promise<Prisma.BatchPayload> {
    return await this.prisma.slotReservation.deleteMany({
      where: { doctorId, bookingDate: date, startTime, patientProfileId },
    });
  }

  async getScheduleDashboardStats(
    today: Date,
    endOfToday: Date,
  ): Promise<{
    totalAppointments: number;
    todaysSlots: number;
    canceledToday: number;
    avgWaitTime: number;
  }> {
    const [totalAppointments, todaysSlots, canceledToday, queuedBookings] =
      await Promise.all([
        this.prisma.booking.count({}),
        this.prisma.doctorScheduleSlot.count({
          where: {
            date: {
              gte: toDateColumn(today),
              lte: toDateColumn(endOfToday),
            },
          },
        }),
        this.prisma.booking.count({
          where: {
            status: BookingStatus.CANCELLED,
            bookingDate: {
              gte: toDateColumn(today),
              lte: toDateColumn(endOfToday),
            },
          },
        }),
        this.prisma.bookingQueue.aggregate({
          _avg: {
            estimatedWaitMinutes: true,
          },
        }),
      ]);

    return {
      totalAppointments,
      todaysSlots,
      canceledToday,
      avgWaitTime: Math.round(queuedBookings._avg?.estimatedWaitMinutes ?? 0),
    };
  }

  async findAdminScheduleSlots(filters: {
    doctorId?: string;
    status?: string;
    isActive?: boolean;
    startDate?: string | Date;
    endDate?: string | Date;
  }): Promise<
    Prisma.DoctorScheduleSlotGetPayload<{
      include: {
        doctor: {
          select: {
            id: true;
            fullName: true;
            doctorProfile: {
              select: { specialties: true };
            };
          };
        };
        room: {
          select: { id: true; name: true };
        };
      };
    }>[]
  > {
    const where: Prisma.DoctorScheduleSlotWhereInput = {};

    if (filters.doctorId) {
      where.doctorId = filters.doctorId;
    }
    if (filters.status) {
      where.status = filters.status.toUpperCase() as ScheduleSlotStatus;
    } else if (filters.isActive !== undefined) {
      where.isActive = filters.isActive;
    }
    if (filters.startDate || filters.endDate) {
      where.date = {};
      if (filters.startDate) where.date.gte = new Date(filters.startDate);
      if (filters.endDate) where.date.lte = new Date(filters.endDate);
    }

    return this.prisma.doctorScheduleSlot.findMany({
      where,
      include: {
        doctor: {
          select: {
            id: true,
            fullName: true,
            doctorProfile: {
              select: { specialties: true },
            },
          },
        },
        room: {
          select: { id: true, name: true },
        },
      },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
    });
  }

  async findAdminScheduleSlotDetail(
    id: string,
  ): Promise<Prisma.DoctorScheduleSlotGetPayload<{
    include: {
      doctor: {
        select: { fullName: true };
      };
      room: {
        select: { id: true; name: true };
      };
    };
  }> | null> {
    return this.prisma.doctorScheduleSlot.findUnique({
      where: { id },
      include: {
        doctor: {
          select: { fullName: true },
        },
        room: {
          select: { id: true, name: true },
        },
      },
    });
  }

  createScheduleSlot(
    data: Prisma.DoctorScheduleSlotUncheckedCreateInput,
  ): Promise<DoctorScheduleSlot> {
    return this.prisma.doctorScheduleSlot.create({
      data,
    });
  }

  updateScheduleSlot(
    id: string,
    data: Prisma.DoctorScheduleSlotUncheckedUpdateInput,
  ): Promise<DoctorScheduleSlot> {
    return this.prisma.doctorScheduleSlot.update({
      where: { id },
      data,
    });
  }
}
