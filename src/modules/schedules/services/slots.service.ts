import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { OffDayStatus, AccountType } from '@prisma/client';
import { format } from 'date-fns';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import {
  getClinicDateString,
  getClinicTimeString,
} from 'src/common/utils/date.util';
import {
  getDayOfWeek,
  minutesToTime,
  timeToMinutes,
} from 'src/common/utils/time.util';
import {
  I_BOOKING_REPOSITORY,
  IBookingRepository,
} from 'src/core/database/interfaces/booking.repository.interface';
import {
  I_CATALOG_REPOSITORY,
  ICatalogRepository,
} from 'src/core/database/interfaces/catalog.repository.interface';
import {
  I_SCHEDULE_REPOSITORY,
  IScheduleRepository,
} from 'src/core/database/interfaces/schedule.repository.interface';
import {
  I_USER_REPOSITORY,
  IUserRepository,
} from 'src/core/database/interfaces/user.repository.interface';
import { SlotReservation } from 'src/core/database/types/prisma-payload.types';
import { RedisService } from 'src/core/redis/redis.service';
import { AvailableSlotsQueryDto } from '../dto/available-slots-query.dto';
import { invalidateDoctorSlotsCache } from '../utils/slots-cache.util';

@Injectable()
export class SlotsService {
  private readonly logger = new Logger(SlotsService.name);

  constructor(
    @Inject(I_BOOKING_REPOSITORY)
    private readonly bookingRepository: IBookingRepository,
    @Inject(I_SCHEDULE_REPOSITORY)
    private readonly scheduleRepository: IScheduleRepository,
    @Inject(I_USER_REPOSITORY) private readonly userRepository: IUserRepository,
    @Inject(I_CATALOG_REPOSITORY)
    private readonly catalogRepository: ICatalogRepository,
    private readonly redisService: RedisService,
  ) {}

  /**
   * Get available time slots for a doctor on a specific date
   */
  async getAvailableSlots(queryDto: AvailableSlotsQueryDto) {
    const { doctorId, date, serviceId } = queryDto;
    // const cacheKey = `cache:slots:${doctorId}:${date}:${serviceId ?? ''}:${queryDto.patientId ?? ''}`;

    // Temporarily bypass Redis cache for debugging
    /*
    if (this.redisService.isReady()) {
      const cachedData = await this.redisService.getJson<{
        availableSlots: any[];
        total: number;
        message?: string;
      }>(cacheKey);
      if (cachedData) {
        return cachedData;
      }
    }
    */

    let durationMinutes = 30; // Default: 30 minutes
    let maxSlotsPerHour = 1; // Default: 1 slot per slot (usually matching doctor availability)

    if (serviceId) {
      const service = await this.catalogRepository.findServiceById(serviceId);
      if (!service) {
        throw new ApiException(
          MessageCodes.SERVICE_NOT_FOUND,
          'Service not found',
          404,
          'Available slots retrieval failed',
        );
      }
      durationMinutes = service.durationMinutes;
      maxSlotsPerHour = service.maxSlotsPerHour;
    }

    const requestedDate = new Date(date);
    const dayOfWeek = getDayOfWeek(requestedDate);

    const workingHours = await this.scheduleRepository.findDoctorWorkingHours(
      doctorId,
      dayOfWeek,
    );

    if (!workingHours) {
      const resultData = {
        availableSlots: [],
        message: 'Doctor does not work on this day',
        total: 0,
        debug: {
          doctorId,
          date,
          dayOfWeek,
          workingHours: null,
          requestedDateStr: requestedDate.toISOString(),
          serverTime: new Date().toISOString(),
        },
      };

      return resultData;
    }

    const offDay = await this.scheduleRepository.findDoctorOffDay(
      doctorId,
      new Date(date),
    );

    if (offDay && offDay.status === OffDayStatus.APPROVED) {
      const resultData = {
        availableSlots: [],
        message: `Doctor is not available: ${offDay.reason || 'Off day'}`,
        total: 0,
        debug: {
          doctorId,
          date,
          dayOfWeek,
          workingHours: {
            startTime: workingHours.startTime,
            endTime: workingHours.endTime,
          },
          offDay: { reason: offDay.reason, status: offDay.status },
          requestedDateStr: requestedDate.toISOString(),
          serverTime: new Date().toISOString(),
        },
      };

      return resultData;
    }

    const breakTimes = await this.scheduleRepository.findDoctorBreakTimes(
      doctorId,
      new Date(date),
      new Date(date),
    );

    const allSlots = this.generateTimeSlots(
      workingHours.startTime,
      workingHours.endTime,
      durationMinutes,
    );

    const { breakStartTime, breakEndTime } = workingHours;
    let slotsAfterRecurringBreaks = allSlots;
    if (breakStartTime && breakEndTime) {
      slotsAfterRecurringBreaks = allSlots.filter((slot) => {
        return !this.isTimeConflict(
          slot,
          durationMinutes,
          breakStartTime,
          breakEndTime,
        );
      });
    }

    const slotsAfterBreaks = slotsAfterRecurringBreaks.filter((slot) => {
      return !breakTimes.some((breakTime) => {
        return this.isTimeConflict(
          slot,
          durationMinutes,
          breakTime.startTime,
          breakTime.endTime,
        );
      });
    });

    const availableSlots = await this.getDetailedSlots(
      slotsAfterBreaks,
      doctorId,
      date,
      maxSlotsPerHour,
      queryDto.patientId,
    );

    const resultData = {
      availableSlots,
      total: availableSlots.length,
      debug: {
        doctorId,
        date,
        dayOfWeek,
        workingHours: {
          startTime: workingHours.startTime,
          endTime: workingHours.endTime,
          isActive: workingHours.isActive,
        },
        offDay: null,
        breakTimesCount: breakTimes.length,
        allSlotsCount: allSlots.length,
        slotsAfterBreaksCount: slotsAfterBreaks.length,
        requestedDateStr: requestedDate.toISOString(),
        serverTime: new Date().toISOString(),
        serverTimezoneOffset: new Date().getTimezoneOffset(),
      },
    };

    return resultData;
  }

  // PRIVATE HELPER METHODS

  private generateTimeSlots(
    startTime: string,
    endTime: string,
    durationMinutes: number,
  ): string[] {
    const slots: string[] = [];
    let currentMinutes = timeToMinutes(startTime);
    const endMinutes = timeToMinutes(endTime);

    while (currentMinutes + durationMinutes <= endMinutes) {
      slots.push(minutesToTime(currentMinutes));
      currentMinutes += 30; // Move by 30-minute intervals
    }

    return slots;
  }

  private isTimeConflict(
    slotTime: string,
    slotDuration: number,
    breakStart: string,
    breakEnd: string,
  ): boolean {
    const slotStartMinutes = timeToMinutes(slotTime);
    const slotEndMinutes = slotStartMinutes + slotDuration;
    const breakStartMinutes = timeToMinutes(breakStart);
    const breakEndMinutes = timeToMinutes(breakEnd);

    return (
      slotStartMinutes < breakEndMinutes && slotEndMinutes > breakStartMinutes
    );
  }

  private async getDetailedSlots(
    slots: string[],
    doctorId: string,
    date: string,
    maxSlotsPerHour: number,
    patientId?: string,
  ): Promise<
    Array<{
      time: string;
      bookedCount: number;
      maxSlots: number;
      available: boolean;
    }>
  > {
    const detailedSlots: Array<{
      time: string;
      bookedCount: number;
      maxSlots: number;
      available: boolean;
    }> = [];

    const [existingBookings, activeReservations] = await Promise.all([
      this.bookingRepository.findBookingsByDoctorAndDate(
        doctorId,
        new Date(date),
      ),
      this.scheduleRepository.findSlotReservations(doctorId, new Date(date)),
    ]);

    const patientBookings = patientId
      ? existingBookings.filter(
          (booking) => booking.patientProfileId === patientId,
        )
      : [];

    const patientReservations = patientId
      ? activeReservations.filter(
          (res: SlotReservation) => res.patientProfileId === patientId,
        )
      : [];

    // Check if we are looking at today to filter past slots
    const now = new Date();
    // Use local date string comparison to avoid timezone issues with toDateString()
    const todayStr = format(now, 'yyyy-MM-dd');
    const isToday = date === todayStr;
    const currentTimeStr = format(now, 'HH:mm');

    for (const slot of slots) {
      const patientHasBooking = patientBookings.some(
        (booking) => booking.startTime === slot,
      );

      const patientHasReservation = patientReservations.some(
        (res: SlotReservation) => res.startTime === slot,
      );

      // If date is today, check if slot time has passed
      if (isToday && slot < currentTimeStr) {
        detailedSlots.push({
          time: slot,
          bookedCount: maxSlotsPerHour,
          maxSlots: maxSlotsPerHour,
          available: false,
        });
        continue;
      }

      // If patient already booked this slot, they can't book it again
      if (patientHasBooking) {
        detailedSlots.push({
          time: slot,
          bookedCount: maxSlotsPerHour,
          maxSlots: maxSlotsPerHour,
          available: false,
        });
        continue;
      }

      const bookingCount = existingBookings.filter(
        (booking) => booking.startTime === slot,
      ).length;

      const reservationCount = activeReservations.filter(
        (res: SlotReservation) =>
          res.startTime === slot && res.patientProfileId !== patientId,
      ).length;

      const totalOccupied = bookingCount + reservationCount;

      detailedSlots.push({
        time: slot,
        bookedCount: totalOccupied,
        maxSlots: maxSlotsPerHour,
        available: totalOccupied < maxSlotsPerHour || patientHasReservation,
      });
    }

    return detailedSlots;
  }

  async reserveSlot(
    doctorId: string,
    date: string,
    startTime: string,
    patientProfileId: string,
    user: Express.User,
  ) {
    // Auth check
    if (user.accountType === AccountType.PATIENT) {
      const userWithProfile = await this.userRepository.findByIdWithProfile(
        user.id,
      );
      if (
        !userWithProfile?.patientProfile ||
        userWithProfile.patientProfile.id !== patientProfileId
      ) {
        throw new ApiException(
          'SCHEDULE.FORBIDDEN',
          'You can only reserve slots for your own profile',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    // 0. Check if reserving a past date or past time slot (clinic timezone)
    const now = new Date();
    const todayStr = getClinicDateString(now);
    const currentTimeStr = getClinicTimeString(now);
    if (date < todayStr || (date === todayStr && startTime < currentTimeStr)) {
      throw new ApiException(
        'SCHEDULE.PAST_TIME_SLOT',
        'Cannot reserve a time slot that has already passed',
        HttpStatus.BAD_REQUEST,
        'SchedulesService.reserveSlot',
      );
    }

    // Purge stale expired reservations so unique constraint does not falsely reject valid requests
    await this.scheduleRepository.deleteExpiredReservations();

    // 1. Check if already reserved or booked
    const [existingReservation] = await Promise.all([
      this.scheduleRepository.findSlotReservation(
        doctorId,
        new Date(date),
        startTime,
      ),
    ]);

    if (
      existingReservation &&
      existingReservation.patientProfileId !== patientProfileId
    ) {
      throw new ApiException(
        'SCHEDULE.SLOT_LOCKED',
        'Slot is temporarily locked by another user',
        409,
      );
    }

    // 2. Create reservation (expires in 5 minutes)
    const expiresAt = new Date();
    expiresAt.setMinutes(expiresAt.getMinutes() + 5);

    try {
      if (existingReservation) {
        // Refresh expiration if it's the same patient
        // We delete the existing one first to avoid P2002 if we create, or just let it update if repo supports it.
        // Actually, if we just delete and recreate:
        await this.scheduleRepository.deleteSlotReservation(
          existingReservation.id,
        );
      }

      const reservation = await this.scheduleRepository.createSlotReservation({
        doctorId,
        bookingDate: new Date(date),
        startTime,
        patientProfileId,
        expiresAt,
      });

      await invalidateDoctorSlotsCache(this.redisService, doctorId, date);

      this.logger.log(
        `Successfully reserved slot for doctor ${doctorId} on ${date} at ${startTime} for patient profile ${patientProfileId}`,
      );

      return reservation;
    } catch (error: unknown) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code: string }).code === 'P2002'
      ) {
        throw new ApiException(
          'SCHEDULE.SLOT_LOCKED',
          'Slot is temporarily locked by another user',
          409,
        );
      }
      throw error;
    }
  }

  async releaseSlot(
    doctorId: string,
    date: string,
    startTime: string,
    patientProfileId: string,
    user: Express.User,
  ) {
    // Auth check
    if (user.accountType === AccountType.PATIENT) {
      const userWithProfile = await this.userRepository.findByIdWithProfile(
        user.id,
      );
      if (
        !userWithProfile?.patientProfile ||
        userWithProfile.patientProfile.id !== patientProfileId
      ) {
        throw new ApiException(
          'SCHEDULE.FORBIDDEN',
          'You can only release slots for your own profile',
          HttpStatus.FORBIDDEN,
        );
      }
    }

    const result = await this.scheduleRepository.deleteSlotReservationByDetails(
      doctorId,
      new Date(date),
      startTime,
      patientProfileId,
    );

    await invalidateDoctorSlotsCache(this.redisService, doctorId, date);

    this.logger.log(
      `Successfully released slot for doctor ${doctorId} on ${date} at ${startTime} for patient profile ${patientProfileId}`,
    );

    return result;
  }
}
