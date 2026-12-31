import { fakeAccess } from 'src/modules/access/testing/fake-access';
import { staffUser } from 'src/common/testing/auth-user';
import { Test, TestingModule } from '@nestjs/testing';
import { DayOfWeek, OffDayStatus } from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import { I_BOOKING_REPOSITORY } from 'src/core/database/interfaces/booking.repository.interface';
import { I_CATALOG_REPOSITORY } from 'src/core/database/interfaces/catalog.repository.interface';
import { I_SCHEDULE_REPOSITORY } from 'src/core/database/interfaces/schedule.repository.interface';
import { I_USER_REPOSITORY } from 'src/core/database/interfaces/user.repository.interface';
import { RedisService } from 'src/core/redis/redis.service';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { SchedulesService } from './schedules.service';
import { SlotsService } from './services/slots.service';

interface Slot {
  time: string;
  bookedCount: number;
  maxSlots: number;
  available: boolean;
}

interface AvailableSlotsResult {
  availableSlots: Slot[];
  total: number;
  message?: string;
}

/** 03:15 on 11 May in Vietnam, but still 10 May in UTC, where the CI runs. */
const NIGHT_AT_THE_CLINIC = new Date('2026-05-10T20:15:00Z');

describe('SchedulesService', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  let service: SchedulesService;
  let slotsService: SlotsService;
  let bookingRepositoryMock: Record<string, jest.Mock>;
  let userRepositoryMock: Record<string, jest.Mock>;
  let catalogRepositoryMock: Record<string, jest.Mock>;
  let redisServiceMock: Record<string, jest.Mock>;
  let notificationsServiceMock: Record<string, jest.Mock>;

  const access = fakeAccess();

  beforeEach(async () => {
    bookingRepositoryMock = {
      findDoctorWorkingHours: jest.fn(),
      findDoctorBreakTimes: jest.fn(),
      findDoctorOffDay: jest.fn(),
      findBookingsByDoctorAndDate: jest.fn(),
      findSlotReservations: jest.fn(),
      findSlotReservation: jest.fn(),
      deleteSlotReservation: jest.fn(),
      deleteExpiredReservations: jest.fn().mockResolvedValue({ count: 0 }),
      createSlotReservation: jest.fn(),
      deleteSlotReservationByDetails: jest.fn(),
      bulkUpdateDoctorWorkingHoursTransaction: jest.fn(),
      updateBookingStatus: jest.fn(),
    };

    userRepositoryMock = {
      findById: jest.fn(),
      findByIdWithProfile: jest.fn(),
    };

    catalogRepositoryMock = {
      findServiceById: jest.fn(),
    };

    redisServiceMock = {
      isReady: jest.fn().mockReturnValue(false),
      delPattern: jest.fn(),
    };

    notificationsServiceMock = {
      notifyRole: jest.fn(),
      sendBookingCancellation: jest.fn(),
      createInAppNotification: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SchedulesService,
        SlotsService,
        ...access.providers,
        { provide: I_BOOKING_REPOSITORY, useValue: bookingRepositoryMock },
        { provide: I_SCHEDULE_REPOSITORY, useValue: bookingRepositoryMock },
        { provide: I_USER_REPOSITORY, useValue: userRepositoryMock },
        { provide: I_CATALOG_REPOSITORY, useValue: catalogRepositoryMock },
        { provide: RedisService, useValue: redisServiceMock },
        { provide: NotificationsService, useValue: notificationsServiceMock },
      ],
    }).compile();

    service = module.get<SchedulesService>(SchedulesService);
    slotsService = module.get(SlotsService);
  });

  describe('getAvailableSlots', () => {
    const query = {
      doctorId: 'doc-1',
      date: '2028-12-01',
      serviceId: 'svc-1',
    };

    it('should throw ApiException if service not found', async () => {
      catalogRepositoryMock.findServiceById.mockResolvedValue(null);
      await expect(slotsService.getAvailableSlots(query)).rejects.toThrow(
        new ApiException('SERVICE.NOT_FOUND'),
      );
    });

    it('should return empty list with msg if doctor has no working hours', async () => {
      catalogRepositoryMock.findServiceById.mockResolvedValue({
        durationMinutes: 30,
        maxSlotsPerHour: 2,
      });
      bookingRepositoryMock.findDoctorWorkingHours.mockResolvedValue(null);

      const result = (await slotsService.getAvailableSlots(
        query,
      )) as AvailableSlotsResult;

      expect(result.availableSlots).toEqual([]);
      expect(result.message).toBe('Doctor does not work on this day');
    });

    it('should return empty list if doctor is on approved off day', async () => {
      catalogRepositoryMock.findServiceById.mockResolvedValue({
        durationMinutes: 30,
        maxSlotsPerHour: 2,
      });
      bookingRepositoryMock.findDoctorWorkingHours.mockResolvedValue({
        startTime: '08:00',
        endTime: '12:00',
      });
      bookingRepositoryMock.findDoctorOffDay.mockResolvedValue({
        status: OffDayStatus.APPROVED,
        reason: 'Sick',
      });

      const result = (await slotsService.getAvailableSlots(
        query,
      )) as AvailableSlotsResult;

      expect(result.availableSlots).toEqual([]);
      expect(result.message).toContain('Doctor is not available');
    });

    it('should generate slots and exclude break times and booking capacity correctly', async () => {
      catalogRepositoryMock.findServiceById.mockResolvedValue({
        durationMinutes: 30,
        maxSlotsPerHour: 1,
      });
      bookingRepositoryMock.findDoctorWorkingHours.mockResolvedValue({
        startTime: '08:00',
        endTime: '10:00',
        breakStartTime: '09:00',
        breakEndTime: '09:30',
      });
      bookingRepositoryMock.findDoctorOffDay.mockResolvedValue(null);
      bookingRepositoryMock.findDoctorBreakTimes.mockResolvedValue([
        // add one more break time from 08:00 to 08:30
        { startTime: '08:00', endTime: '08:30' },
      ]);
      bookingRepositoryMock.findBookingsByDoctorAndDate.mockResolvedValue([
        { startTime: '09:30', patientProfileId: 'other' },
      ]);
      bookingRepositoryMock.findSlotReservations.mockResolvedValue([]);

      const result = (await slotsService.getAvailableSlots(
        query,
      )) as AvailableSlotsResult;

      // Remaining slot should be 08:30 (since 08:00-08:30 is break, 09:00-09:30 is break, 09:30 is booked)
      expect(result.availableSlots).toEqual([
        {
          time: '08:30',
          bookedCount: 0,
          maxSlots: 1,
          available: true,
        },
        {
          time: '09:30',
          bookedCount: 1,
          maxSlots: 1,
          available: false,
        },
      ]);
    });

    it('should filter past slots if querying for today', async () => {
      jest.useFakeTimers({ now: NIGHT_AT_THE_CLINIC });
      catalogRepositoryMock.findServiceById.mockResolvedValue({
        durationMinutes: 30,
        maxSlotsPerHour: 1,
      });
      bookingRepositoryMock.findDoctorWorkingHours.mockResolvedValue({
        startTime: '00:00',
        endTime: '23:59',
      });
      bookingRepositoryMock.findDoctorOffDay.mockResolvedValue(null);
      bookingRepositoryMock.findDoctorBreakTimes.mockResolvedValue([]);
      bookingRepositoryMock.findBookingsByDoctorAndDate.mockResolvedValue([]);
      bookingRepositoryMock.findSlotReservations.mockResolvedValue([]);

      const result = (await slotsService.getAvailableSlots({
        ...query,
        date: '2026-05-11',
      })) as AvailableSlotsResult;

      const slotAt = (time: string) =>
        result.availableSlots.find((slot) => slot.time === time);
      expect(slotAt('00:00')?.available).toBe(false);
      expect(slotAt('03:00')?.available).toBe(false);
      expect(slotAt('03:30')?.available).toBe(true);
    });
  });

  describe('reserveSlot', () => {
    const user = { id: 'usr-1', accountType: 'PATIENT', roles: [] };
    const date = '2028-12-01';

    it('should throw forbidden if patient reserves for another profile', async () => {
      access.family.mayBookFor.mockResolvedValueOnce(false);

      await expect(
        slotsService.reserveSlot(
          'doc-1',
          date,
          '09:00',
          'profile-other',
          user as unknown as Parameters<SlotsService['reserveSlot']>[4],
        ),
      ).rejects.toThrow(new ApiException('SCHEDULE.FORBIDDEN'));
    });

    it('should throw bad request if reserving a past slot on today', async () => {
      jest.useFakeTimers({ now: NIGHT_AT_THE_CLINIC });
      await expect(
        slotsService.reserveSlot(
          'doc-1',
          '2026-05-11',
          '03:00',
          'profile-own',
          staffUser('OWNER', { id: 'usr-1' }),
        ),
      ).rejects.toThrow(new ApiException('SCHEDULE.PAST_TIME_SLOT'));
    });

    it('should throw conflict if slot is locked by another user', async () => {
      bookingRepositoryMock.findSlotReservation.mockResolvedValue({
        id: 'res-1',
        patientProfileId: 'profile-other',
      });

      await expect(
        slotsService.reserveSlot(
          'doc-1',
          date,
          '10:00',
          'profile-own',
          staffUser('OWNER', { id: 'usr-1' }),
        ),
      ).rejects.toThrow(new ApiException('SCHEDULE.SLOT_LOCKED'));
    });

    it('should delete existing reservation if same patient and create new reservation', async () => {
      bookingRepositoryMock.findSlotReservation.mockResolvedValue({
        id: 'res-1',
        patientProfileId: 'profile-own',
      });
      bookingRepositoryMock.createSlotReservation.mockResolvedValue({
        id: 'res-new',
      });

      const result = await slotsService.reserveSlot(
        'doc-1',
        date,
        '10:00',
        'profile-own',
        staffUser('OWNER', { id: 'usr-1' }),
      );

      expect(bookingRepositoryMock.deleteSlotReservation).toHaveBeenCalledWith(
        'res-1',
      );
      expect(bookingRepositoryMock.createSlotReservation).toHaveBeenCalled();
      expect(result).toEqual({ id: 'res-new' });
    });
  });

  describe('releaseSlot', () => {
    const user = { id: 'usr-1', accountType: 'PATIENT', roles: [] };

    it('should throw forbidden if patient releases for another profile', async () => {
      access.family.mayBookFor.mockResolvedValueOnce(false);

      await expect(
        slotsService.releaseSlot(
          'doc-1',
          '2028-12-01',
          '09:00',
          'profile-other',
          user as unknown as Parameters<SlotsService['releaseSlot']>[4],
        ),
      ).rejects.toThrow(ApiException);
    });

    it('should delete reservation and invalidate slots cache', async () => {
      bookingRepositoryMock.deleteSlotReservationByDetails.mockResolvedValue({
        id: 'res-deleted',
      });
      redisServiceMock.isReady.mockReturnValue(true);

      const result = await slotsService.releaseSlot(
        'doc-1',
        '2028-12-01',
        '09:00',
        'profile-own',
        staffUser('OWNER', { id: 'usr-1' }),
      );

      expect(
        bookingRepositoryMock.deleteSlotReservationByDetails,
      ).toHaveBeenCalledWith(
        'doc-1',
        new Date('2028-12-01'),
        '09:00',
        'profile-own',
      );
      expect(redisServiceMock.delPattern).toHaveBeenCalledWith(
        'cache:slots:doc-1:2028-12-01:*',
      );
      expect(result).toEqual({ id: 'res-deleted' });
    });
  });

  describe('bulkUpdateWorkingHours', () => {
    const dto = {
      doctorId: 'doc-1',
      items: [
        {
          dayOfWeek: DayOfWeek.MONDAY,
          enabled: true,
          startTime: '08:00',
          endTime: '17:00',
          breakStartTime: '12:00',
          breakEndTime: '13:00',
        },
      ],
    };

    it('should throw ApiException if doctor not found or not DOCTOR', async () => {
      userRepositoryMock.findById.mockResolvedValue(null);
      await expect(service.bulkUpdateWorkingHours(dto)).rejects.toThrow(
        ApiException,
      );
    });

    it('should validate times correctly', async () => {
      userRepositoryMock.findById.mockResolvedValue({
        id: 'doc-1',
        accountType: 'STAFF',
        roles: ['DOCTOR'],
      });

      // startTime >= endTime
      await expect(
        service.bulkUpdateWorkingHours({
          doctorId: 'doc-1',
          items: [{ ...dto.items[0], startTime: '17:00', endTime: '08:00' }],
        }),
      ).rejects.toThrow('SCHEDULE.START_AFTER_END');

      // breakStartTime >= breakEndTime
      await expect(
        service.bulkUpdateWorkingHours({
          doctorId: 'doc-1',
          items: [
            { ...dto.items[0], breakStartTime: '13:00', breakEndTime: '12:00' },
          ],
        }),
      ).rejects.toThrow('SCHEDULE.START_AFTER_END');

      // breakStartTime outside working hours
      await expect(
        service.bulkUpdateWorkingHours({
          doctorId: 'doc-1',
          items: [
            { ...dto.items[0], breakStartTime: '07:00', breakEndTime: '08:30' },
          ],
        }),
      ).rejects.toThrow('SCHEDULE.BREAK_OUTSIDE_HOURS');
    });

    it('should bulk update successfully', async () => {
      userRepositoryMock.findById.mockResolvedValue({
        id: 'doc-1',
        accountType: 'STAFF',
        roles: ['DOCTOR'],
      });
      bookingRepositoryMock.bulkUpdateDoctorWorkingHoursTransaction.mockResolvedValue(
        [{ id: 'wh-1' }],
      );

      const result = await service.bulkUpdateWorkingHours(dto);

      expect(
        bookingRepositoryMock.bulkUpdateDoctorWorkingHoursTransaction,
      ).toHaveBeenCalledWith('doc-1', dto.items);
      expect(result).toEqual([{ id: 'wh-1' }]);
    });
  });
});
