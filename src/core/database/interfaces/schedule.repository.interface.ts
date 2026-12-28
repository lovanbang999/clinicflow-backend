import {
  DayOfWeek,
  DoctorBreakTime,
  DoctorOffDay,
  DoctorScheduleSlot,
  DoctorWorkingHours,
  Prisma,
} from '@prisma/client';
import {
  PendingOffDayWithDoctor,
  SlotReservation,
} from '../types/prisma-payload.types';

export const I_SCHEDULE_REPOSITORY = 'IScheduleRepository';

export interface IScheduleRepository {
  // === Schedules ===
  findDoctorWorkingHours(
    doctorId: string,
    dayOfWeek?: DayOfWeek,
  ): Promise<DoctorWorkingHours | null>;
  findWorkingHoursList(doctorId: string): Promise<DoctorWorkingHours[]>;
  createDoctorWorkingHours(
    data: Prisma.DoctorWorkingHoursCreateInput,
  ): Promise<DoctorWorkingHours>;
  updateDoctorWorkingHours(
    doctorId: string,
    dayOfWeek: DayOfWeek,
    data: Prisma.DoctorWorkingHoursUpdateInput,
  ): Promise<DoctorWorkingHours>;
  deleteDoctorWorkingHours(
    doctorId: string,
    dayOfWeek: DayOfWeek,
  ): Promise<DoctorWorkingHours>;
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

  createDoctorBreakTime(
    data: Prisma.DoctorBreakTimeCreateArgs,
  ): Promise<DoctorBreakTime>;
  findDoctorBreakTimes(
    doctorId: string,
    startDate?: Date,
    endDate?: Date,
  ): Promise<DoctorBreakTime[]>;
  /** With `doctorId`, only when the break belongs to that doctor. */
  deleteDoctorBreakTime(
    id: string,
    doctorId?: string,
  ): Promise<DoctorBreakTime>;

  createDoctorOffDayTransaction(
    data: Prisma.DoctorOffDayCreateInput,
    cancelAffected: boolean,
    affectedBookingIds: string[],
  ): Promise<DoctorOffDay>;
  findDoctorOffDays(
    doctorId: string,
    startDate?: Date,
    endDate?: Date,
  ): Promise<DoctorOffDay[]>;
  findDoctorOffDay(doctorId: string, date: Date): Promise<DoctorOffDay | null>;
  deleteDoctorOffDay(doctorId: string, date: Date): Promise<DoctorOffDay>;
  findDoctorOffDayById(id: string): Promise<DoctorOffDay | null>;
  updateDoctorOffDay(
    id: string,
    data: Prisma.DoctorOffDayUpdateInput,
  ): Promise<DoctorOffDay>;

  findDoctorScheduleSlot(
    doctorId: string,
    date: Date,
  ): Promise<DoctorScheduleSlot | null>;
  countActiveScheduleSlotsForRoom(
    roomId: string,
    dateGte: Date,
  ): Promise<number>;
  findManyDoctorScheduleSlot(
    args: Prisma.DoctorScheduleSlotFindManyArgs,
  ): Promise<
    Prisma.DoctorScheduleSlotGetPayload<Prisma.DoctorScheduleSlotFindManyArgs>[]
  >;
  findPendingOffDaysWithDoctor(): Promise<PendingOffDayWithDoctor[]>;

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
  getScheduleDashboardStats(
    today: Date,
    endOfToday: Date,
  ): Promise<{
    totalAppointments: number;
    todaysSlots: number;
    canceledToday: number;
    avgWaitTime: number;
  }>;
  findAdminScheduleSlots(filters: {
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
  >;
  findAdminScheduleSlotDetail(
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
  }> | null>;
  createScheduleSlot(
    data: Prisma.DoctorScheduleSlotUncheckedCreateInput,
  ): Promise<DoctorScheduleSlot>;
  updateScheduleSlot(
    id: string,
    data: Prisma.DoctorScheduleSlotUncheckedUpdateInput,
  ): Promise<DoctorScheduleSlot>;
}
