import { fakeAccess } from 'src/modules/access/testing/fake-access';
import { staffUser } from 'src/common/testing/auth-user';
import { Test, TestingModule } from '@nestjs/testing';
import { BookingStatus } from '@prisma/client';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import {
  I_BOOKING_REPOSITORY,
  IBookingRepository,
} from 'src/core/database/interfaces/booking.repository.interface';
import { IClinicalRepository } from 'src/core/database/interfaces/clinical.repository.interface';
import {
  I_QUEUE_REPOSITORY,
  IQueueRepository,
} from 'src/core/database/interfaces/queue.repository.interface';
import {
  I_VISIT_SERVICE_ORDER_REPOSITORY,
  IVisitServiceOrderRepository,
} from 'src/core/database/interfaces/visit-service-order.repository.interface';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { QueueGateway } from './queue.gateway';
import { QueueService } from './queue.service';

type MockBookingRepo = Partial<
  Record<keyof (IBookingRepository & IQueueRepository), jest.Mock>
>;
type MockClinicalRepo = Partial<
  Record<keyof (IClinicalRepository & IVisitServiceOrderRepository), jest.Mock>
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
  let clinicalRepository: MockClinicalRepo;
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
      markUrgent: jest.fn(),
      findQueueRecordsPaginated: jest.fn(),
      getQueueStatistics: jest.fn(),
      findBookingWithRelations: jest.fn(),
      removeFromQueueAndShiftTransaction: jest.fn(),
      findActivePreBookingsForRecalculation: jest.fn(),
      findActiveWalkInQueueForRecalculation: jest.fn(),
      updateBookingEstimatedTime: jest.fn(),
    };

    clinicalRepository = {
      findDoctorSpecialistQueue: jest.fn().mockResolvedValue([]),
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
        ...fakeAccess().providers,
        { provide: I_BOOKING_REPOSITORY, useValue: bookingRepository },
        { provide: I_QUEUE_REPOSITORY, useValue: bookingRepository },
        {
          provide: I_VISIT_SERVICE_ORDER_REPOSITORY,
          useValue: clinicalRepository,
        },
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

    it('should throw 400 ApiException when booking status is not CONFIRMED', async () => {
      // Arrange
      const booking = buildBookingForQueue({ status: BookingStatus.PENDING });
      (bookingRepository.findBookingForQueue as jest.Mock).mockResolvedValue(
        booking,
      );

      // Act & Assert
      const expectedShape = {
        response: expect.objectContaining({
          messageCode: MessageCodes.BOOKING_INVALID_STATUS,
        }) as unknown,
      };
      await expect(
        service.addToQueue('booking-1', 'user-1'),
      ).rejects.toMatchObject(expectedShape);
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

  describe('getStatistics', () => {
    it('should return queue statistics with rounded average wait time', async () => {
      // Arrange
      (bookingRepository.getQueueStatistics as jest.Mock).mockResolvedValue({
        totalQueued: 5,
        avgWaitTime: 22.7,
        longestQueue: 3,
      });

      // Act
      const result = await service.getStatistics(
        staffUser('RECEPTIONIST'),
        'doctor-1',
        '2026-07-01',
      );

      // Assert
      expect(result).toEqual({
        totalQueued: 5,
        averageWaitTimeMinutes: 23, // Math.round(22.7)
        longestQueuePosition: 3,
      });
    });

    it('should handle null avgWaitTime and longestQueue', async () => {
      // Arrange
      (bookingRepository.getQueueStatistics as jest.Mock).mockResolvedValue({
        totalQueued: 0,
        avgWaitTime: null,
        longestQueue: null,
      });

      // Act
      const result = await service.getStatistics(staffUser('RECEPTIONIST'));

      // Assert
      expect(result.averageWaitTimeMinutes).toBe(0);
      expect(result.longestQueuePosition).toBe(0);
    });
  });

  describe('findByBookingId', () => {
    it('should return queue record when found directly', async () => {
      // Arrange
      const queueRecord = buildQueueRecord();
      (bookingRepository.findQueueByBookingId as jest.Mock).mockResolvedValue(
        queueRecord,
      );

      // Act
      const result = await service.findByBookingId('booking-1');

      // Assert
      expect(result).toEqual(queueRecord);
    });

    it('should return synthetic queue record when queue is missing but booking exists', async () => {
      // Arrange
      (bookingRepository.findQueueByBookingId as jest.Mock).mockResolvedValue(
        null,
      );
      const booking = {
        id: 'booking-1',
        doctorId: 'doctor-1',
        bookingDate: new Date('2026-07-01'),
        isPreBooked: false,
        startTime: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      (
        bookingRepository.findBookingWithRelations as jest.Mock
      ).mockResolvedValue(booking);

      // Act
      const result = await service.findByBookingId('booking-1');

      // Assert
      expect(result.id).toBe('synth-booking-1');
      expect(result.queuePosition).toBe(0);
      expect(result.booking).toEqual(booking);
    });

    it('should throw ApiException when neither queue nor booking is found', async () => {
      // Arrange
      (bookingRepository.findQueueByBookingId as jest.Mock).mockResolvedValue(
        null,
      );
      (
        bookingRepository.findBookingWithRelations as jest.Mock
      ).mockResolvedValue(null);

      // Act & Assert
      await expect(service.findByBookingId('missing')).rejects.toThrow(
        ApiException,
      );
    });
  });

  describe('promoteManually', () => {
    it('marks the visit as an emergency and tells the waiting lists', async () => {
      const booking = { id: 'booking-1', doctorId: 'doctor-1' };
      bookingRepository.markUrgent!.mockResolvedValue(booking);

      const result = await service.promoteManually(
        { bookingId: 'booking-1', reason: 'Chest pain' },
        'desk-1',
      );

      expect(result).toEqual(booking);
      expect(bookingRepository.markUrgent).toHaveBeenCalledWith(
        'booking-1',
        'desk-1',
        'Chest pain',
      );
      expect(queueGateway.broadcastQueueUpdate).toHaveBeenCalledWith(
        'doctor-1',
        'PROMOTED',
        booking,
      );
    });
  });

  describe('findAll', () => {
    const waiting = (id: string, visit: Record<string, unknown>) =>
      buildQueueRecord({
        id,
        booking: {
          ...buildQueueRecord().booking,
          id,
          visit: {
            station: 'WAITING_DOCTOR',
            urgent: false,
            pausedAt: null,
            priorityReason: null,
            missedCalls: 0,
            ...visit,
          },
        },
      });

    it('puts an emergency before those who came earlier', async () => {
      bookingRepository.findQueueRecordsPaginated!.mockResolvedValue([
        [
          waiting('early', { stationSince: new Date('2026-07-01T01:00:00Z') }),
          waiting('emergency', {
            stationSince: new Date('2026-07-01T02:00:00Z'),
            urgent: true,
          }),
        ],
        2,
      ]);

      const { queueRecords } = await service.findAll(
        {},
        staffUser('RECEPTIONIST'),
      );

      expect(queueRecords.map((r) => r.id)).toEqual(['emergency', 'early']);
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
