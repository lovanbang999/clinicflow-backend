import { BookingNotificationService } from './booking-notification.service';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import { BookingStatus } from '@prisma/client';

type MockNotificationsService = {
  [K in keyof NotificationsService]: jest.Mock;
};

function makeMockNotificationsService(): MockNotificationsService {
  return {
    sendBookingConfirmation: jest.fn().mockResolvedValue(undefined),
    sendBookingCancellation: jest.fn().mockResolvedValue(undefined),
    sendBookingMoved: jest.fn().mockResolvedValue(undefined),
    notifyRole: jest.fn().mockResolvedValue(undefined),
  } as unknown as MockNotificationsService;
}

function makeBooking(
  overrides: Partial<{
    id: string;
    bookingCode: string;
    bookingDate: Date;
    startTime: string;
    endTime: string;
    status: BookingStatus;
    patientNotes: string | null;
    serviceId: string;
    patientProfile: {
      email: string | null;
      userId: string | null;
      fullName: string;
    };
    doctor: { fullName: string };
    service: { name: string; durationMinutes: number; price: number } | null;
  }> = {},
) {
  return {
    id: 'booking-1',
    bookingCode: 'BK-001',
    bookingDate: new Date('2026-07-15'),
    startTime: '09:00',
    endTime: '09:30',
    status: BookingStatus.CONFIRMED,
    patientNotes: null,
    serviceId: 'svc-1',
    patientProfile: {
      email: 'patient@test.com',
      userId: 'user-1',
      fullName: 'Nguyen Van A',
    },
    doctor: { fullName: 'Dr. Smith' },
    service: { name: 'General Checkup', durationMinutes: 30, price: 200000 },
    ...overrides,
  };
}

describe('BookingNotificationService', () => {
  let service: BookingNotificationService;
  let mockNotifications: MockNotificationsService;
  const texts = { send: jest.fn() };
  const prisma = { booking: { findUniqueOrThrow: jest.fn() } };

  beforeEach(() => {
    mockNotifications = makeMockNotificationsService();
    service = new BookingNotificationService(
      mockNotifications as never,
      texts as never,
      prisma as never,
    );
  });

  describe('sendMovedNotification', () => {
    it('sends a text message, and an email with the new time', async () => {
      const booking = makeBooking({ startTime: '15:30' });
      prisma.booking.findUniqueOrThrow.mockResolvedValue(booking);
      await service.sendMovedNotification('booking-1');
      expect(texts.send).toHaveBeenCalledWith('MOVED', 'booking-1');
      expect(mockNotifications.sendBookingMoved).toHaveBeenCalledWith(
        expect.objectContaining({ startTime: '15:30' }),
      );
    });

    it('does not undo the move when nobody could be told', async () => {
      texts.send.mockRejectedValueOnce(new Error('No database'));
      await expect(
        service.sendMovedNotification('booking-1'),
      ).resolves.toBeUndefined();
    });
  });

  describe('sendBookingNotification', () => {
    it('should call sendBookingConfirmation with correct payload', async () => {
      const booking = makeBooking();

      await service.sendBookingNotification(booking as never);

      expect(mockNotifications.sendBookingConfirmation).toHaveBeenCalledWith(
        expect.objectContaining({
          bookingId: 'booking-1',
          patientEmail: 'patient@test.com',
          doctorName: 'Dr. Smith',
          serviceName: 'General Checkup',
          status: BookingStatus.CONFIRMED,
        }),
      );
    });

    it('sends the notification alone to somebody without an e-mail', async () => {
      const booking = makeBooking({
        patientProfile: { email: null, userId: 'u-1', fullName: 'A' },
      });

      await service.sendBookingNotification(booking as never);

      expect(mockNotifications.sendBookingConfirmation).toHaveBeenCalledWith(
        expect.objectContaining({ patientId: 'u-1', patientEmail: null }),
      );
    });

    it('leaves the name out when there is no service yet', async () => {
      const booking = makeBooking({ service: null });

      await service.sendBookingNotification(booking as never);

      expect(mockNotifications.sendBookingConfirmation).toHaveBeenCalledWith(
        expect.objectContaining({ serviceName: undefined }),
      );
    });

    it('should swallow errors from notificationsService', async () => {
      mockNotifications.sendBookingConfirmation.mockRejectedValue(
        new Error('SMTP failed'),
      );
      const booking = makeBooking();

      await expect(
        service.sendBookingNotification(booking as never),
      ).resolves.not.toThrow();
    });
  });

  describe('sendCancellationNotification', () => {
    it('should call sendBookingCancellation with correct payload', async () => {
      const booking = makeBooking({ status: BookingStatus.CANCELLED });

      await service.sendCancellationNotification(booking as never);

      expect(mockNotifications.sendBookingCancellation).toHaveBeenCalledWith(
        expect.objectContaining({
          bookingId: 'booking-1',
          patientEmail: 'patient@test.com',
          doctorName: 'Dr. Smith',
          status: BookingStatus.CANCELLED,
        }),
      );
    });

    it('sends the notification alone to somebody without an e-mail', async () => {
      const booking = makeBooking({
        patientProfile: { email: null, userId: 'u-1', fullName: 'A' },
      });

      await service.sendCancellationNotification(booking as never);

      expect(mockNotifications.sendBookingCancellation).toHaveBeenCalledWith(
        expect.objectContaining({ patientId: 'u-1', patientEmail: null }),
      );
    });

    it('should swallow errors from notificationsService', async () => {
      mockNotifications.sendBookingCancellation.mockRejectedValue(
        new Error('Network error'),
      );
      const booking = makeBooking();

      await expect(
        service.sendCancellationNotification(booking as never),
      ).resolves.not.toThrow();
    });
  });

  describe('notifyFrontDeskOfBooking', () => {
    it('should notify the front desk with CREATED action', async () => {
      const booking = makeBooking();

      await service.notifyFrontDeskOfBooking(booking as never, 'CREATED');

      expect(mockNotifications.notifyRole).toHaveBeenCalledWith(
        expect.objectContaining({
          role: 'RECEPTIONIST',
          code: 'BOOKING_CREATED_DESK',
          metadata: { bookingId: 'booking-1', status: BookingStatus.CONFIRMED },
        }),
      );
    });

    it('should notify the front desk with UPDATED action', async () => {
      const booking = makeBooking({ status: BookingStatus.IN_PROGRESS });

      await service.notifyFrontDeskOfBooking(booking as never, 'UPDATED');

      expect(mockNotifications.notifyRole).toHaveBeenCalledWith(
        expect.objectContaining({
          code: 'BOOKING_STATUS_DESK',
          params: expect.objectContaining({ status: 'IN_PROGRESS' }) as object,
        }),
      );
    });

    it('should notify the front desk with CANCELLED action and extraInfo', async () => {
      const booking = makeBooking({ status: BookingStatus.CANCELLED });

      await service.notifyFrontDeskOfBooking(
        booking as never,
        'CANCELLED',
        'Patient no-show',
      );

      expect(mockNotifications.notifyRole).toHaveBeenCalledWith(
        expect.objectContaining({
          code: 'BOOKING_CANCELLED_DESK',
          params: expect.objectContaining({
            reason: 'Patient no-show',
          }) as object,
        }),
      );
    });
  });

  describe('notifyCashiersOfPayment', () => {
    it('should notify the cashiers with correct payload', async () => {
      const booking = makeBooking();

      await service.notifyCashiersOfPayment(booking as never, 'X-Ray');

      expect(mockNotifications.notifyRole).toHaveBeenCalledWith(
        expect.objectContaining({
          role: 'CASHIER',
          code: 'PAYMENT_DUE',
          params: expect.objectContaining({ serviceName: 'X-Ray' }) as object,
          metadata: expect.objectContaining({
            bookingId: 'booking-1',
            type: 'PAYMENT_REQUIRED',
          }) as Record<string, unknown>,
        }),
      );
    });
  });

  describe('sendStatusSpecificNotification', () => {
    it('should call sendBookingConfirmation when status is CONFIRMED', async () => {
      const booking = makeBooking({ status: BookingStatus.CONFIRMED });

      await service.sendStatusSpecificNotification(booking as never);

      expect(mockNotifications.sendBookingConfirmation).toHaveBeenCalled();
    });

    it('should skip if status is not CONFIRMED', async () => {
      const booking = makeBooking({ status: BookingStatus.PENDING });

      await service.sendStatusSpecificNotification(booking as never);

      expect(mockNotifications.sendBookingConfirmation).not.toHaveBeenCalled();
    });

    it('sends the notification alone to somebody without an e-mail', async () => {
      const booking = makeBooking({
        status: BookingStatus.CONFIRMED,
        patientProfile: { email: null, userId: 'u-1', fullName: 'A' },
      });

      await service.sendStatusSpecificNotification(booking as never);

      expect(mockNotifications.sendBookingConfirmation).toHaveBeenCalledWith(
        expect.objectContaining({ patientId: 'u-1', patientEmail: null }),
      );
    });

    it('should swallow errors without rethrowing', async () => {
      mockNotifications.sendBookingConfirmation.mockRejectedValue(
        new Error('fail'),
      );
      const booking = makeBooking({ status: BookingStatus.CONFIRMED });

      await expect(
        service.sendStatusSpecificNotification(booking as never),
      ).resolves.not.toThrow();
    });
  });
});
