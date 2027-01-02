import { Injectable } from '@nestjs/common';
import {
  DayOfWeek,
  DoctorBreakTime,
  DoctorOffDay,
  DoctorScheduleSlot,
  DoctorWorkingHours,
  Prisma,
} from '@prisma/client';
import { IScheduleRepository } from '../interfaces/schedule.repository.interface';
import { PrismaService } from '../prisma/prisma.service';
import { SlotReservation } from '../types/prisma-payload.types';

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

  async findDoctorOffDay(
    doctorId: string,
    date: Date,
  ): Promise<DoctorOffDay | null> {
    return this.prisma.doctorOffDay.findUnique({
      where: { doctorId_offDate: { doctorId, offDate: date } },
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
}
