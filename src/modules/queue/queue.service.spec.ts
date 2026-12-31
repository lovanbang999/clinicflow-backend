import { Test, TestingModule } from '@nestjs/testing';
import { BookingStatus } from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import {
  I_BOOKING_REPOSITORY,
  IBookingRepository,
} from 'src/core/database/interfaces/booking.repository.interface';
import {
  I_QUEUE_REPOSITORY,
  IQueueRepository,
} from 'src/core/database/interfaces/queue.repository.interface';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { QueueGateway } from './queue.gateway';
import { QueueService } from './queue.service';

type MockBookingRepo = Partial<
  Record<keyof (IBookingRepository & IQueueRepository), jest.Mock>
>;

const buildBookingForQueue = (overrides: Record<string, unknown> = {}) => ({
  id: 'booking-1',
  doctorId: 'doctor-1',
  bookingDate: new Date('2026-07-01'),
  status: BookingStatus.CONFIRMED,
  isPreBooked: false,
  startTime: null,
  patientProfile: { fullName: 'Patient A', userId: 'user-1' },
  ...overrides,
});

const buildQueueRecord = (overrides: Record<string, unknown> = {}) => ({
  id: 'queue-1',
  bookingId: 'booking-1',
  doctorId: 'doctor-1',
  queueDate: new Date('2026-07-01'),
  queuePosition: 1,
  estimatedWaitMinutes: 30,
  isPreBooked: false,
  scheduledTime: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  calledAt: null,
  completedAt: null,
  booking: {
    id: 'booking-1',
    status: BookingStatus.CHECKED_IN,
    bookingDate: new Date('2026-07-01'),
    doctorId: 'doctor-1',
    patientProfile: {
      id: 'pp-1',
      userId: 'user-1',
      fullName: 'Patient A',
      phone: null,
      email: null,
      isGuest: false,
      patientCode: null,
    },
    doctor: { id: 'doctor-1', email: 'doc@clinic.com', fullName: 'Dr. Smith' },
    service: {
      id: 'svc-1',
      name: 'Consultation',
      durationMinutes: 30,
      maxSlotsPerHour: 2,
    },
  },
  ...overrides,
});

describe('QueueService', () => {
  let service: QueueService;
  let bookingRepository: MockBookingRepo;
  let notificationsService: {
    notifyRole: jest.Mock;
    createInAppNotification: jest.Mock;
  };
  let queueGateway: { broadcastQueueUpdate: jest.Mock };

  beforeEach(async () => {
    bookingRepository = {
      findBookingForQueue: jest.fn(),
      findQueueByBookingId: jest.fn(),
      checkIn: jest.fn(),
      removeFromQueueAndShiftTransaction: jest.fn(),
      findActivePreBookingsForRecalculation: jest.fn(),
      findActiveWalkInQueueForRecalculation: jest.fn(),
      updateBookingEstimatedTime: jest.fn(),
    };

    notificationsService = {
      notifyRole: jest.fn().mockResolvedValue(undefined),
      createInAppNotification: jest.fn().mockResolvedValue(undefined),
    };

    queueGateway = {
      broadcastQueueUpdate: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        QueueService,
        { provide: I_BOOKING_REPOSITORY, useValue: bookingRepository },
        { provide: I_QUEUE_REPOSITORY, useValue: bookingRepository },
        { provide: NotificationsService, useValue: notificationsService },
        { provide: QueueGateway, useValue: queueGateway },
      ],
    }).compile();

    service = module.get<QueueService>(QueueService);
  });

  describe('addToQueue (check-in)', () => {
    it('should check in a pre-booked CONFIRMED booking successfully', async () => {
      // Arrange
      const booking = buildBookingForQueue({
        isPreBooked: true,
        startTime: '09:00',
        status: BookingStatus.CONFIRMED,
      });
      const checkInResult = {
        booking: { ...booking, status: BookingStatus.CHECKED_IN },
        queue: { queuePosition: 1 },
      };

      (bookingRepository.findBookingForQueue as jest.Mock).mockResolvedValue(
        booking,
      );
      (bookingRepository.findQueueByBookingId as jest.Mock).mockResolvedValue(
        null,
      );
      (bookingRepository.checkIn as jest.Mock).mockResolvedValue(checkInResult);
      (
        bookingRepository.findActivePreBookingsForRecalculation as jest.Mock
      ).mockResolvedValue([]);
      (
        bookingRepository.findActiveWalkInQueueForRecalculation as jest.Mock
      ).mockResolvedValue([]);

      // Act
      const result = await service.addToQueue('booking-1', 'user-1');

      // Assert
      expect(result).toEqual(checkInResult);
      expect(bookingRepository.checkIn).toHaveBeenCalledWith(
        'booking-1',
        'user-1',
      );
    });

    it('should check in a walk-in booking successfully', async () => {
      // Arrange
      const booking = buildBookingForQueue({
        isPreBooked: false,
        startTime: null,
        status: BookingStatus.CONFIRMED,
      });
      const checkInResult = {
        booking: { ...booking },
        queue: { queuePosition: 3 },
      };

      (bookingRepository.findBookingForQueue as jest.Mock).mockResolvedValue(
        booking,
      );
      (bookingRepository.findQueueByBookingId as jest.Mock).mockResolvedValue(
        null,
      );
      (bookingRepository.checkIn as jest.Mock).mockResolvedValue(checkInResult);
      (
        bookingRepository.findActivePreBookingsForRecalculation as jest.Mock
      ).mockResolvedValue([]);
      (
        bookingRepository.findActiveWalkInQueueForRecalculation as jest.Mock
      ).mockResolvedValue([]);

      // Act
      const result = await service.addToQueue('booking-1', 'user-1');

      // Assert
      expect(result).toEqual(checkInResult);
      expect(bookingRepository.checkIn).toHaveBeenCalledWith(
        'booking-1',
        'user-1',
      );
    });

    it('should throw 404 ApiException when booking is not found', async () => {
      // Arrange
      (bookingRepository.findBookingForQueue as jest.Mock).mockResolvedValue(
        null,
      );

      // Act & Assert
      await expect(
        service.addToQueue('missing-booking', 'user-1'),
      ).rejects.toThrow(ApiException);
    });

    it('checks in an online booking that nobody confirmed', async () => {
      const booking = buildBookingForQueue({ status: BookingStatus.PENDING });
      const checkInResult = { booking, queue: { queuePosition: 1 } };
      (bookingRepository.findBookingForQueue as jest.Mock).mockResolvedValue(
        booking,
      );
      (bookingRepository.checkIn as jest.Mock).mockResolvedValue(checkInResult);
      (
        bookingRepository.findActivePreBookingsForRecalculation as jest.Mock
      ).mockResolvedValue([]);
      (
        bookingRepository.findActiveWalkInQueueForRecalculation as jest.Mock
      ).mockResolvedValue([]);

      await expect(service.addToQueue('booking-1', 'user-1')).resolves.toEqual(
        checkInResult,
      );
    });

    it.each([
      BookingStatus.CANCELLED,
      BookingStatus.NO_SHOW,
      BookingStatus.CHECKED_IN,
      BookingStatus.COMPLETED,
    ])('refuses a booking that is %s', async (status) => {
      (bookingRepository.findBookingForQueue as jest.Mock).mockResolvedValue(
        buildBookingForQueue({ status }),
      );

      await expect(
        service.addToQueue('booking-1', 'user-1'),
      ).rejects.toMatchObject({
        response: expect.objectContaining({
          messageCode: 'BOOKING.UPDATE.INVALID_STATUS',
        }) as unknown,
      });
      expect(bookingRepository.checkIn).not.toHaveBeenCalled();
    });

    it('should broadcast gateway event after successful check-in', async () => {
      // Arrange
      const booking = buildBookingForQueue({ status: BookingStatus.CONFIRMED });
      const checkInResult = { booking, queue: { queuePosition: 1 } };

      (bookingRepository.findBookingForQueue as jest.Mock).mockResolvedValue(
        booking,
      );
      (bookingRepository.findQueueByBookingId as jest.Mock).mockResolvedValue(
        null,
      );
      (bookingRepository.checkIn as jest.Mock).mockResolvedValue(checkInResult);
      (
        bookingRepository.findActivePreBookingsForRecalculation as jest.Mock
      ).mockResolvedValue([]);
      (
        bookingRepository.findActiveWalkInQueueForRecalculation as jest.Mock
      ).mockResolvedValue([]);

      // Act
      await service.addToQueue('booking-1', 'user-1');

      // Assert
      expect(queueGateway.broadcastQueueUpdate).toHaveBeenCalledWith(
        booking.doctorId,
        'CHECK_IN',
        checkInResult,
      );
    });

    it('should notify admin after successful check-in', async () => {
      // Arrange
      const booking = buildBookingForQueue({ status: BookingStatus.CONFIRMED });
      const checkInResult = { booking, queue: { queuePosition: 1 } };

      (bookingRepository.findBookingForQueue as jest.Mock).mockResolvedValue(
        booking,
      );
      (bookingRepository.findQueueByBookingId as jest.Mock).mockResolvedValue(
        null,
      );
      (bookingRepository.checkIn as jest.Mock).mockResolvedValue(checkInResult);
      (
        bookingRepository.findActivePreBookingsForRecalculation as jest.Mock
      ).mockResolvedValue([]);
      (
        bookingRepository.findActiveWalkInQueueForRecalculation as jest.Mock
      ).mockResolvedValue([]);

      // Act
      await service.addToQueue('booking-1', 'user-1');

      // Assert
      const expectedNotification = expect.objectContaining({
        metadata: expect.objectContaining({ bookingId: booking.id }) as unknown,
      }) as unknown;
      expect(notificationsService.notifyRole).toHaveBeenCalledWith(
        expectedNotification,
      );
    });
  });

  describe('removeFromQueue', () => {
    it('should remove from queue and broadcast update', async () => {
      // Arrange
      const queueRecord = buildQueueRecord();
      (bookingRepository.findQueueByBookingId as jest.Mock).mockResolvedValue(
        queueRecord,
      );
      (
        bookingRepository.removeFromQueueAndShiftTransaction as jest.Mock
      ).mockResolvedValue(undefined);

      // Act
      await service.removeFromQueue('booking-1');

      // Assert
      expect(
        bookingRepository.removeFromQueueAndShiftTransaction,
      ).toHaveBeenCalledWith('booking-1');
      expect(queueGateway.broadcastQueueUpdate).toHaveBeenCalledWith(
        queueRecord.doctorId,
        'UPDATE',
        { bookingId: 'booking-1' },
      );
    });

    it('should silently succeed when booking is not in queue', async () => {
      // Arrange
      (bookingRepository.findQueueByBookingId as jest.Mock).mockResolvedValue(
        null,
      );

      // Act
      await service.removeFromQueue('not-in-queue');

      // Assert
      expect(
        bookingRepository.removeFromQueueAndShiftTransaction,
      ).not.toHaveBeenCalled();
      expect(queueGateway.broadcastQueueUpdate).not.toHaveBeenCalled();
    });
  });
});
