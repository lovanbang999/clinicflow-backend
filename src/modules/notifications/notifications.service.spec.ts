import { runWithLocale } from 'src/common/i18n/locale';
import { CatalogueTranslationsService } from 'src/modules/catalogue/catalogue-translations.service';
import { Test, TestingModule } from '@nestjs/testing';
import { NotificationsService } from './notifications.service';
import { MailService } from './mail.service';
import { ConfigService } from '@nestjs/config';
import { NotificationsGateway } from './notifications.gateway';
import { I_SYSTEM_REPOSITORY } from 'src/core/database/interfaces/system.repository.interface';
import { I_USER_REPOSITORY } from 'src/core/database/interfaces/user.repository.interface';
import { NotificationType, StaffRole } from '@prisma/client';

describe('NotificationsService', () => {
  let service: NotificationsService;
  let mailServiceMock: Record<string, jest.Mock>;
  let configServiceMock: Record<string, jest.Mock>;
  let systemRepositoryMock: Record<string, jest.Mock>;
  let userRepositoryMock: Record<string, jest.Mock>;
  let gatewayMock: Record<string, jest.Mock>;

  beforeEach(async () => {
    mailServiceMock = {
      sendMail: jest.fn().mockResolvedValue(undefined),
    };

    configServiceMock = {
      get: jest
        .fn()
        .mockImplementation((key: string, defaultValue?: unknown) => {
          if (key === 'FRONTEND_URL') return 'http://localhost:3000';
          return defaultValue;
        }),
    };

    systemRepositoryMock = {
      createNotification: jest.fn(),
      findUserInAppNotifications: jest.fn(),
      countUnreadInAppNotifications: jest.fn(),
      markNotificationAsRead: jest.fn(),
      markAllNotificationsAsRead: jest.fn(),
    };

    userRepositoryMock = {
      findActiveUserIdsByRole: jest.fn(),
      findLocale: jest.fn().mockResolvedValue('vi'),
    };

    gatewayMock = {
      sendToUser: jest.fn(),
      broadcastToRole: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NotificationsService,
        { provide: MailService, useValue: mailServiceMock },
        { provide: ConfigService, useValue: configServiceMock },
        { provide: I_SYSTEM_REPOSITORY, useValue: systemRepositoryMock },
        { provide: I_USER_REPOSITORY, useValue: userRepositoryMock },
        { provide: NotificationsGateway, useValue: gatewayMock },
        {
          provide: CatalogueTranslationsService,
          useValue: {
            nameOf: (id: string | undefined, locale: string) =>
              Promise.resolve(id && locale === 'en' ? 'Cardiology' : undefined),
          },
        },
      ],
    }).compile();

    service = module.get<NotificationsService>(NotificationsService);
  });

  describe('createInAppNotification', () => {
    it('should create a notification in system repository and send via gateway', async () => {
      const mockNotif = { id: 'notif-1', title: 'Hello', content: 'World' };
      systemRepositoryMock.createNotification.mockResolvedValue(mockNotif);

      const result = await service.createInAppNotification({
        userId: 'user-1',
        code: 'RESULTS_READY_PATIENT',
        type: NotificationType.SYSTEM,
      });

      expect(result).toEqual(mockNotif);
      expect(systemRepositoryMock.createNotification).toHaveBeenCalled();
      expect(gatewayMock.sendToUser).toHaveBeenCalledWith('user-1', mockNotif);
    });

    it('should throw error and log if createNotification fails', async () => {
      systemRepositoryMock.createNotification.mockRejectedValue(
        new Error('DB Error'),
      );

      await expect(
        service.createInAppNotification({
          userId: 'user-1',
          code: 'RESULTS_READY_PATIENT',
          type: NotificationType.SYSTEM,
        }),
      ).rejects.toThrow('DB Error');
    });
  });

  describe('notifyRole', () => {
    it('should notify all active users with the role once each', async () => {
      userRepositoryMock.findActiveUserIdsByRole.mockResolvedValue([
        'user-1',
        'user-2',
      ]);
      const mockNotif = { id: 'notif-1', title: 'Hello', content: 'World' };
      systemRepositoryMock.createNotification.mockResolvedValue(mockNotif);

      const result = await service.notifyRole({
        role: StaffRole.TECHNICIAN,
        code: 'RESULTS_READY_PATIENT',
        type: NotificationType.SYSTEM,
      });

      expect(result?.length).toBe(2);
      // A broadcast to the role as well would show everybody the alert twice
      expect(gatewayMock.sendToUser).toHaveBeenCalledTimes(2);
      expect(gatewayMock.broadcastToRole).not.toHaveBeenCalled();
    });
  });

  describe('getMyNotifications', () => {
    it('should return user notifications and unread count', async () => {
      systemRepositoryMock.findUserInAppNotifications.mockResolvedValue([
        { id: 'notif-1' },
      ]);
      systemRepositoryMock.countUnreadInAppNotifications.mockResolvedValue(1);

      const result = await service.getMyNotifications('user-1');
      expect(result.notifications).toEqual([{ id: 'notif-1' }]);
      expect(result.unreadCount).toBe(1);
    });
  });

  describe('languages', () => {
    const saved = {
      id: 'notif-1',
      title: 'Lịch hẹn đã bị hủy',
      content: 'cũ',
      code: 'BOOKING_PROMOTED',
      params: {
        serviceId: 'svc-1',
        serviceName: 'Khám tim mạch',
        date: '2026-12-28T00:00:00.000Z',
      },
    };

    it('rewrites saved notifications in the language of the screen', async () => {
      systemRepositoryMock.findUserInAppNotifications.mockResolvedValue([
        saved,
      ]);

      const english = await runWithLocale('en', () =>
        service.getMyNotifications('user-1'),
      );
      const vietnamese = await runWithLocale('vi', () =>
        service.getMyNotifications('user-1'),
      );

      expect(english.notifications[0].content).toBe(
        'Your appointment for Cardiology moved from the waiting list to confirmed.',
      );
      expect(vietnamese.notifications[0].content).toBe(
        'Lịch hẹn Khám tim mạch của bạn đã chuyển từ danh sách chờ sang xác nhận.',
      );
    });

    it('sends the email in the language of the patient, not of the desk', async () => {
      userRepositoryMock.findLocale.mockResolvedValue('en');

      await runWithLocale('vi', () =>
        service.sendBookingCancellation({
          bookingId: 'BK-1',
          patientName: 'Alex',
          patientEmail: 'alex@example.com',
          serviceId: 'svc-1',
          serviceName: 'Khám tim mạch',
          bookingDate: new Date('2026-12-28'),
          startTime: '09:00',
          duration: 30,
          status: 'CANCELLED',
        }),
      );

      const [, subject, html] = mailServiceMock.sendMail.mock.calls[0] as [
        string,
        string,
        string,
      ];
      expect(subject).toBe('Appointment cancelled - Seedwell Clinic');
      expect(html).toContain('Monday, 28 Dec 2026');
      expect(html).not.toContain('Cardiology');
      expect(html).toContain('Book a new appointment');
      expect(html).not.toMatch(/[ăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệ]/i);
    });
  });

  describe('markAsRead & markAllAsRead', () => {
    it('should mark notification as read', async () => {
      systemRepositoryMock.markNotificationAsRead.mockResolvedValue({
        id: 'notif-1',
        isRead: true,
      });
      const result = await service.markAsRead('user-1', 'notif-1');
      expect(result.isRead).toBe(true);
      expect(systemRepositoryMock.markNotificationAsRead).toHaveBeenCalledWith(
        'notif-1',
        'user-1',
      );
    });

    it('should mark all notifications as read', async () => {
      systemRepositoryMock.markAllNotificationsAsRead.mockResolvedValue({
        count: 5,
      });
      const result = await service.markAllAsRead('user-1');
      expect(result.count).toBe(5);
      expect(
        systemRepositoryMock.markAllNotificationsAsRead,
      ).toHaveBeenCalledWith('user-1');
    });
  });

  describe('Email Notification Methods', () => {
    const mockEmailData = {
      bookingId: 'booking-1',
      patientId: 'patient-1',
      patientName: 'Test Patient',
      patientEmail: 'patient@example.com',
      doctorName: 'Doctor Strange',
      serviceName: 'General Consultation',
      bookingDate: '2026-07-10',
      duration: 30,
      status: 'CONFIRMED',
    };

    it('should send booking confirmation email and trigger in-app notification', async () => {
      systemRepositoryMock.createNotification.mockResolvedValue({
        id: 'notif-1',
      });

      await service.sendBookingConfirmation(mockEmailData);

      expect(mailServiceMock.sendMail).toHaveBeenCalledWith(
        'patient@example.com',
        expect.any(String),
        expect.any(String),
      );
      expect(systemRepositoryMock.createNotification).toHaveBeenCalled();
    });

    it('should send queue promotion email and trigger in-app notification', async () => {
      systemRepositoryMock.createNotification.mockResolvedValue({
        id: 'notif-1',
      });

      await service.sendQueuePromotion(mockEmailData);

      expect(mailServiceMock.sendMail).toHaveBeenCalledWith(
        'patient@example.com',
        expect.any(String),
        expect.any(String),
      );
      expect(systemRepositoryMock.createNotification).toHaveBeenCalled();
    });

    it('should send booking cancellation email and trigger in-app notification', async () => {
      systemRepositoryMock.createNotification.mockResolvedValue({
        id: 'notif-1',
      });

      await service.sendBookingCancellation(mockEmailData);

      expect(mailServiceMock.sendMail).toHaveBeenCalledWith(
        'patient@example.com',
        expect.any(String),
        expect.any(String),
      );
      expect(systemRepositoryMock.createNotification).toHaveBeenCalled();
    });

    it('should send booking reminder email and trigger in-app notification', async () => {
      systemRepositoryMock.createNotification.mockResolvedValue({
        id: 'notif-1',
      });

      await service.sendBookingReminder(mockEmailData);

      expect(mailServiceMock.sendMail).toHaveBeenCalledWith(
        'patient@example.com',
        expect.any(String),
        expect.any(String),
      );
      expect(systemRepositoryMock.createNotification).toHaveBeenCalled();
    });

    it.each([
      ['confirmation', 'sendBookingConfirmation', '/vi/patient/bookings'],
      ['waiting list', 'sendQueuePromotion', '/vi/patient/bookings'],
      ['cancellation', 'sendBookingCancellation', '/vi/patient/book'],
      ['reminder', 'sendBookingReminder', '/vi/patient/bookings'],
    ] as const)(
      'keeps the service and the doctor out of the %s email',
      async (_, send, link) => {
        await service[send](mockEmailData);

        const [, subject, html] = mailServiceMock.sendMail.mock
          .calls[0] as string[];
        expect(html).toContain('booking-1');
        expect(html).toContain(`http://localhost:3000${link}'`);
        expect(subject + html).not.toMatch(/strange|general consultation/i);
        // Inside the app the patient still reads who and what
        expect(systemRepositoryMock.createNotification).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({
              params: expect.objectContaining({
                doctorName: 'Doctor Strange',
                serviceName: 'General Consultation',
              }) as unknown,
            }) as unknown,
          }),
        );
      },
    );

    it('tells only that the record is ready after a visit', async () => {
      const visit = {
        ...mockEmailData,
        diagnosisName: 'Secret diagnosis',
        doctorName: 'Secret doctor',
        serviceName: 'Secret service',
        hasPrescription: true,
      };

      await service.sendPostVisitEmail(visit);

      expect(mailServiceMock.sendMail).toHaveBeenCalledTimes(1);
      const [to, subject, html] = mailServiceMock.sendMail.mock
        .calls[0] as string[];
      expect(to).toBe('patient@example.com');
      expect(html).toContain('/patient/records');
      expect(subject + html).not.toMatch(
        /secret|chẩn đoán|bác sĩ|thuốc|xét nghiệm/i,
      );
    });

    it('should send invoice email and trigger in-app notification', async () => {
      systemRepositoryMock.createNotification.mockResolvedValue({
        id: 'notif-1',
      });

      await service.sendInvoiceEmail({
        patientId: 'patient-1',
        patientName: 'Test Patient',
        patientEmail: 'patient@example.com',
        invoiceNumber: 'INV-001',
        invoiceDate: new Date('2026-07-10'),
        invoiceType: 'SERVICE',
        totalAmount: 500000,
      });

      expect(mailServiceMock.sendMail).toHaveBeenCalledWith(
        'patient@example.com',
        expect.any(String),
        expect.stringContaining("http://localhost:3000/vi/patient/invoices'"),
      );
      expect(systemRepositoryMock.createNotification).toHaveBeenCalled();
    });
  });

  describe('notifyRole recipients', () => {
    it('should notify the people with the role and emit via gateway', async () => {
      userRepositoryMock.findActiveUserIdsByRole.mockResolvedValue(['admin-1']);
      systemRepositoryMock.createNotification.mockResolvedValue({
        id: 'notif-1',
      });

      await service.notifyRole({
        role: StaffRole.OWNER,
        type: NotificationType.SYSTEM,
        code: 'OFF_DAY_REQUESTED',
      });

      expect(systemRepositoryMock.createNotification).toHaveBeenCalled();
      expect(gatewayMock.sendToUser).toHaveBeenCalledWith('admin-1', {
        id: 'notif-1',
      });
    });

    it('should return early if nobody has the role', async () => {
      userRepositoryMock.findActiveUserIdsByRole.mockResolvedValue([]);

      await service.notifyRole({
        role: StaffRole.OWNER,
        type: NotificationType.SYSTEM,
        code: 'OFF_DAY_REQUESTED',
      });

      expect(systemRepositoryMock.createNotification).not.toHaveBeenCalled();
    });
  });
});
