import {
  DayOfWeek,
  DoctorBreakTime,
  DoctorOffDay,
  DoctorScheduleSlot,
  DoctorWorkingHours,
  Prisma,
} from '@prisma/client';
import { SlotReservation } from '../types/prisma-payload.types';

export const I_SCHEDULE_REPOSITORY = 'IScheduleRepository';

export interface IScheduleRepository {
  // === Schedules ===
  findDoctorWorkingHours(
    doctorId: string,
    dayOfWeek?: DayOfWeek,
  ): Promise<DoctorWorkingHours | null>;
  bulkUpdateDoctorWorkingHoursTransaction(
    doctorId: string,
    items: {
      enabled: boolean;
      dayOfWeek: DayOfWeek;
      startTime: string;
      endTime: string;
      breakStartTime?: string | null;
      breakEndTime?: string | null;
    }[],
  ): Promise<DoctorWorkingHours[]>;
  findDoctorBreakTimes(
    doctorId: string,
    startDate?: Date,
    endDate?: Date,
  ): Promise<DoctorBreakTime[]>;
  findDoctorOffDay(doctorId: string, date: Date): Promise<DoctorOffDay | null>;

  findDoctorScheduleSlot(
    doctorId: string,
    date: Date,
  ): Promise<DoctorScheduleSlot | null>;
  countActiveScheduleSlotsForRoom(
    roomId: string,
    dateGte: Date,
  ): Promise<number>;

  // === Slot Reservations ===
  createSlotReservation(
    data: Omit<SlotReservation, 'id' | 'createdAt'>,
  ): Promise<SlotReservation>;
  findSlotReservation(
    doctorId: string,
    date: Date,
    startTime: string,
  ): Promise<SlotReservation | null>;
  findSlotReservations(
    doctorId: string,
    date: Date,
  ): Promise<SlotReservation[]>;
  deleteSlotReservation(id: string): Promise<SlotReservation>;
  deleteExpiredReservations(): Promise<Prisma.BatchPayload>;
  deleteSlotReservationByDetails(
    doctorId: string,
    date: Date,
    startTime: string,
    patientProfileId: string,
  ): Promise<Prisma.BatchPayload>;
}
