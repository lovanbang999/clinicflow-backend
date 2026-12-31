import { Test, TestingModule } from '@nestjs/testing';
import { BookingReminderService } from './booking-reminder.service';
import {
  I_BOOKING_REPOSITORY,
  IBookingRepository,
} from 'src/core/database/interfaces/booking.repository.interface';
import { AppointmentTextsService } from './appointment-texts.service';
import { NotificationsService } from './notifications.service';
import { BookingStatus } from '@prisma/client';

type MockBookingRepo = Partial<Record<keyof IBookingRepository, jest.Mock>>;

const buildBooking = (
  overrides: Partial<{
    id: string;
    bookingCode: string;
    startTime: string;
    endTime: string;
    status: BookingStatus;
    patientProfile: {
      userId: string;
      fullName: string;
      user: { email: string } | null;
    } | null;
    doctor: { fullName: string } | null;
    service: { name: string; durationMinutes: number } | null;
  }> = {},
) => ({
  id: 'booking-1',
  bookingCode: 'BK001',
  bookingDate: new Date('2026-05-12T00:00:00Z'),
  startTime: '08:00',
  endTime: '08:30',
  status: BookingStatus.CONFIRMED,
  patientProfile: {
    userId: 'user-1',
    fullName: 'Nguyen Van A',
    user: { email: 'patient@example.com' },
  },
  doctor: { fullName: 'Dr. Smith' },
  service: { name: 'Consultation', durationMinutes: 30 },
  ...overrides,
});

describe('BookingReminderService', () => {
  let service: BookingReminderService;
  let bookingRepository: MockBookingRepo;
  let notificationsService: { sendBookingReminder: jest.Mock };
  const texts = { send: jest.fn().mockResolvedValue(undefined) };

  beforeEach(async () => {
    texts.send.mockClear();
    bookingRepository = {
      findConfirmedBookingsOn: jest.fn(),
    };

    notificationsService = {
      sendBookingReminder: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BookingReminderService,
        { provide: I_BOOKING_REPOSITORY, useValue: bookingRepository },
        { provide: NotificationsService, useValue: notificationsService },
        { provide: AppointmentTextsService, useValue: texts },
      ],
    }).compile();

    service = module.get<BookingReminderService>(BookingReminderService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('sendTomorrowReminders', () => {
    it.each([
      ['2026-05-11T01:00:00Z', '2026-05-12'],
      // 03:00 on 12 May in Vietnam, still 11 May in UTC
      ['2026-05-11T20:00:00Z', '2026-05-13'],
    ])('at %s looks at %s only', async (now, tomorrow) => {
      jest.useFakeTimers({ now: new Date(now) });
      bookingRepository.findConfirmedBookingsOn!.mockResolvedValue([]);

      await service.sendTomorrowReminders();

      expect(bookingRepository.findConfirmedBookingsOn!.mock.calls).toEqual([
        [new Date(`${tomorrow}T00:00:00Z`)],
      ]);
    });

    it('should remind patients with a confirmed booking tomorrow', async () => {
      // Arrange
      const booking = buildBooking();
      (
        bookingRepository.findConfirmedBookingsOn as jest.Mock
      ).mockResolvedValue([booking]);

      // Act
      await service.sendTomorrowReminders();

      // Assert
      expect(bookingRepository.findConfirmedBookingsOn).toHaveBeenCalledTimes(
        1,
      );
      expect(notificationsService.sendBookingReminder).toHaveBeenCalledTimes(1);
      expect(notificationsService.sendBookingReminder).toHaveBeenCalledWith(
        expect.objectContaining({
          bookingId: 'BK001',
          patientId: 'user-1',
          patientName: 'Nguyen Van A',
          patientEmail: 'patient@example.com',
          doctorName: 'Dr. Smith',
          serviceName: 'Consultation',
          startTime: '08:00',
          endTime: '08:30',
          duration: 30,
          status: BookingStatus.CONFIRMED,
        }),
      );
    });

    it('should text patients without an email', async () => {
      // Arrange
      const bookingNoEmail = buildBooking({
        patientProfile: {
          userId: 'user-2',
          fullName: 'Guest Patient',
          user: null,
        },
      });
      (
        bookingRepository.findConfirmedBookingsOn as jest.Mock
      ).mockResolvedValue([bookingNoEmail]);

      // Act
      await service.sendTomorrowReminders();

      // Assert
      expect(notificationsService.sendBookingReminder).not.toHaveBeenCalled();
      expect(texts.send).toHaveBeenCalledWith('REMINDER', 'booking-1');
    });

    it('should skip bookings where patientProfile is null', async () => {
      // Arrange
      const bookingNoProfile = buildBooking({ patientProfile: null });
      (
        bookingRepository.findConfirmedBookingsOn as jest.Mock
      ).mockResolvedValue([bookingNoProfile]);

      // Act
      await service.sendTomorrowReminders();

      // Assert
      expect(notificationsService.sendBookingReminder).not.toHaveBeenCalled();
    });

    it('should handle an empty bookings list without sending any reminders', async () => {
      // Arrange
      (
        bookingRepository.findConfirmedBookingsOn as jest.Mock
      ).mockResolvedValue([]);

      // Act
      await service.sendTomorrowReminders();

      // Assert
      expect(notificationsService.sendBookingReminder).not.toHaveBeenCalled();
    });

    it('should send reminders for multiple valid bookings', async () => {
      // Arrange
      const booking1 = buildBooking({
        id: 'b1',
        bookingCode: 'BK001',
        patientProfile: {
          userId: 'u1',
          fullName: 'Patient A',
          user: { email: 'a@test.com' },
        },
      });
      const booking2 = buildBooking({
        id: 'b2',
        bookingCode: 'BK002',
        patientProfile: {
          userId: 'u2',
          fullName: 'Patient B',
          user: { email: 'b@test.com' },
        },
      });
      (
        bookingRepository.findConfirmedBookingsOn as jest.Mock
      ).mockResolvedValue([booking1, booking2]);

      // Act
      await service.sendTomorrowReminders();

      // Assert
      expect(notificationsService.sendBookingReminder).toHaveBeenCalledTimes(2);
    });

    it('should use fallback defaults when optional fields are missing', async () => {
      // Arrange
      const bookingMinimal = buildBooking({
        bookingCode: undefined as unknown as string,
        id: 'bk-fallback',
        startTime: undefined as unknown as string,
        endTime: undefined as unknown as string,
        doctor: null,
        service: null,
      });
      (
        bookingRepository.findConfirmedBookingsOn as jest.Mock
      ).mockResolvedValue([bookingMinimal]);

      // Act
      await service.sendTomorrowReminders();

      // Assert
      expect(notificationsService.sendBookingReminder).toHaveBeenCalledWith(
        expect.objectContaining({
          bookingId: 'bk-fallback', // fallback to id when code is missing
          doctorName: undefined,
          serviceName: undefined,
          startTime: '',
          endTime: '',
          duration: 30,
        }),
      );
    });

    it('should not throw and log error if repository throws', async () => {
      // Arrange
      (
        bookingRepository.findConfirmedBookingsOn as jest.Mock
      ).mockRejectedValue(new Error('DB connection lost'));

      // Act & Assert: should NOT throw — error is caught internally
      await expect(service.sendTomorrowReminders()).resolves.toBeUndefined();
      expect(notificationsService.sendBookingReminder).not.toHaveBeenCalled();
    });
  });

  describe('sendOneHourReminders', () => {
    it.each([
      // At 06:00 in Vietnam it is 23:00 of the day before in UTC
      ['2026-05-11T23:00:00Z', '2026-05-12', '07:30', '00:00'],
      ['2026-05-12T01:00:00Z', '2026-05-12', '09:00', '02:00'],
      // The hour that follows is already tomorrow
      ['2026-05-12T16:00:00Z', '2026-05-13', '00:15', '17:00'],
    ])(
      'at %s looks at %s and reminds who comes at %s, not at %s',
      async (now, day, startTime, otherTime) => {
        jest.useFakeTimers({ now: new Date(now) });
        bookingRepository.findConfirmedBookingsOn!.mockResolvedValue([
          buildBooking({ startTime }),
          buildBooking({ id: 'b2', startTime: otherTime }),
        ]);

        await service.sendOneHourReminders();

        expect(bookingRepository.findConfirmedBookingsOn).toHaveBeenCalledWith(
          new Date(`${day}T00:00:00Z`),
        );
        expect(notificationsService.sendBookingReminder).toHaveBeenCalledTimes(
          1,
        );
        expect(notificationsService.sendBookingReminder).toHaveBeenCalledWith(
          expect.objectContaining({
            startTime,
            bookingDate: new Date('2026-05-12T00:00:00Z'),
          }),
        );
      },
    );

    it('should skip bookings without startTime during 1-hour reminder', async () => {
      // Arrange
      const bookingNoTime = buildBooking({
        startTime: undefined as unknown as string,
      });
      (
        bookingRepository.findConfirmedBookingsOn as jest.Mock
      ).mockResolvedValue([bookingNoTime]);

      // Act
      await service.sendOneHourReminders();

      // Assert
      expect(notificationsService.sendBookingReminder).not.toHaveBeenCalled();
    });

    it('should not throw if 1h reminder repository call fails', async () => {
      // Arrange
      (
        bookingRepository.findConfirmedBookingsOn as jest.Mock
      ).mockRejectedValue(new Error('Timeout'));

      // Act & Assert
      await expect(service.sendOneHourReminders()).resolves.toBeUndefined();
    });
  });
});
