import { Injectable, Logger, forwardRef } from '@nestjs/common';
import { MailService } from './mail.service';
import { ConfigService } from '@nestjs/config';
import { NotificationsGateway } from './notifications.gateway';
import {
  NotificationType,
  InvoiceType,
  NotificationChannel,
  Prisma,
  StaffRole,
} from '@prisma/client';
import {
  ISystemRepository,
  I_SYSTEM_REPOSITORY,
} from 'src/core/database/interfaces/system.repository.interface';
import {
  IUserRepository,
  I_USER_REPOSITORY,
} from 'src/core/database/interfaces/user.repository.interface';
import { Inject } from '@nestjs/common';
import { getBrandName } from 'src/config/brand.config';
import { buildFrontendUrl } from 'src/config/frontend.config';
import { currentLocale, Locale } from 'src/common/i18n/locale';
import { NotificationCode } from 'src/common/i18n/messages';
import {
  formatDate,
  formatDateWithWeekday,
  formatMoney,
  isNotificationCode,
  MessageKey,
  MessageParams,
  renderNotification,
  term,
  translate,
} from 'src/common/i18n/translate';
import { CatalogueTranslationsService } from 'src/modules/catalogue/catalogue-translations.service';
import { EmailTemplateRenderer } from './utils/email-template.renderer';

export interface BookingEmailData {
  bookingId: string;
  patientId?: string; // Added to link in-app notification
  patientName: string;
  /** Without an address only the notification is sent. */
  patientEmail?: string | null;
  doctorName?: string;
  /** Vietnamese name; sent in the language of the patient when it has one. */
  serviceName?: string;
  serviceId?: string | null;
  bookingDate: Date | string;
  startTime?: string | null;
  endTime?: string | null;
  duration: number;
  status: string;
  queuePosition?: number;
  estimatedWaitTime?: number;
}

/** What happened, instead of a finished sentence. See common/i18n/messages. */
interface NotificationContent {
  code: NotificationCode;
  params?: MessageParams;
  type: NotificationType;
  metadata?: Prisma.InputJsonValue;
}

type EmailTexts =
  | 'bookingConfirmation'
  | 'queuePromotion'
  | 'bookingCancellation'
  | 'bookingMoved'
  | 'bookingReminder'
  | 'postVisit'
  | 'invoice';

const TEMPLATE_NAMES = [
  'booking-confirmation',
  'booking-cancellation',
  'booking-moved',
  'booking-reminder',
  'post-visit',
  'invoice',
  'queue-promotion',
];

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly templates = new EmailTemplateRenderer(
    TEMPLATE_NAMES,
    this.logger,
  );

  constructor(
    private readonly mailService: MailService,
    private readonly configService: ConfigService,
    @Inject(I_SYSTEM_REPOSITORY)
    private readonly systemRepository: ISystemRepository,
    @Inject(I_USER_REPOSITORY) private readonly userRepository: IUserRepository,
    @Inject(forwardRef(() => NotificationsGateway))
    private readonly gateway: NotificationsGateway,
    private readonly catalogue: CatalogueTranslationsService,
  ) {}

  /**
   * Saves what happened and shows it to the person if they are online.
   * The title and content are only a copy in their language of today.
   */
  async createInAppNotification({
    userId,
    code,
    params = {},
    type,
    metadata,
  }: NotificationContent & { userId: string }) {
    try {
      const locale = await this.userRepository.findLocale({ id: userId });
      const notification = await this.systemRepository.createNotification({
        data: {
          userId,
          ...(await this.render(locale, code, params)),
          code,
          params,
          type,
          channel: NotificationChannel.IN_APP,
          metadata: metadata ?? Prisma.JsonNull,
        },
      });

      // Send via WebSocket if user is connected
      this.gateway.sendToUser(userId, notification);

      return notification;
    } catch (error) {
      this.logger.error('Failed to create in-app notification:', error);
      throw error;
    }
  }

  /**
   * Send notification to all users with a specific role.
   * Useful for notifying all receptionists or all technicians.
   */
  async notifyRole({
    role,
    ...content
  }: NotificationContent & { role: StaffRole }) {
    try {
      const userIds = await this.userRepository.findActiveUserIdsByRole(role);
      return await Promise.all(
        userIds.map((userId) =>
          this.createInAppNotification({ userId, ...content }),
        ),
      );
    } catch (error) {
      this.logger.error(`Failed to notify role ${role}:`, error);
    }
  }

  /** The newest ones, written in the language of the screen that asks. */
  async getMyNotifications(userId: string) {
    const [list, unreadCount] = await Promise.all([
      this.systemRepository.findUserInAppNotifications(userId, 50),
      this.systemRepository.countUnreadInAppNotifications(userId),
    ]);
    const locale = currentLocale();
    const notifications = await Promise.all(
      list.map(async (item) =>
        isNotificationCode(item.code)
          ? {
              ...item,
              ...(await this.render(
                locale,
                item.code,
                (item.params ?? {}) as MessageParams,
              )),
            }
          : item,
      ),
    );
    return { notifications, unreadCount };
  }

  private async render(
    locale: Locale,
    code: NotificationCode,
    params: MessageParams,
  ) {
    const translated = await this.catalogue.nameOf(
      params.serviceId as string | undefined,
      locale,
    );
    return renderNotification(locale, code, {
      brandName: getBrandName(),
      ...params,
      ...(translated && { serviceName: translated }),
    });
  }

  /**
   * Mark notification as read
   */
  async markAsRead(userId: string, id: string) {
    return this.systemRepository.markNotificationAsRead(id, userId);
  }

  /**
   * Mark all as read
   */
  async markAllAsRead(userId: string) {
    return this.systemRepository.markAllNotificationsAsRead(userId);
  }

  async sendBookingConfirmation(data: BookingEmailData): Promise<void> {
    const isPending = data.status === 'PENDING';
    await this.sendAboutBooking('booking confirmation', data, {
      template: 'booking-confirmation',
      texts: 'bookingConfirmation',
      subject: isPending ? 'subjectPending' : 'subject',
      values: () => ({
        isPending,
        isQueued: data.status === 'QUEUED' || !data.startTime,
      }),
      code: isPending ? 'BOOKING_PROCESSING' : 'BOOKING_CONFIRMED',
      type: NotificationType.BOOKING_CONFIRMED,
    });
  }

  /** A place became free for somebody on the waiting list. */
  async sendQueuePromotion(data: BookingEmailData): Promise<void> {
    await this.sendAboutBooking('queue promotion', data, {
      template: 'queue-promotion',
      texts: 'queuePromotion',
      code: 'BOOKING_PROMOTED',
      type: NotificationType.BOOKING_CONFIRMED,
    });
  }

  async sendBookingCancellation(data: BookingEmailData): Promise<void> {
    await this.sendAboutBooking('booking cancellation', data, {
      template: 'booking-cancellation',
      texts: 'bookingCancellation',
      values: (locale) => ({
        rebookUrl: this.buildUrl(locale, '/patient/book'),
      }),
      code: 'BOOKING_CANCELLED',
      type: NotificationType.BOOKING_CANCELLED,
    });
  }

  /** The desk moved it. Told in any case: the patient would come at the wrong time. */
  async sendBookingMoved(data: BookingEmailData): Promise<void> {
    await this.sendAboutBooking('booking moved', data, {
      template: 'booking-moved',
      texts: 'bookingMoved',
      code: 'BOOKING_MOVED',
      type: NotificationType.BOOKING_CONFIRMED,
    });
  }

  async sendBookingReminder(data: BookingEmailData): Promise<void> {
    await this.sendAboutBooking('booking reminder', data, {
      template: 'booking-reminder',
      texts: 'bookingReminder',
      code: 'BOOKING_REMINDER',
      type: NotificationType.APPOINTMENT_REMINDER,
    });
  }

  /**
   * Says that the record is ready, and nothing about the health of the patient:
   * emails pass through a company abroad. The rest is read after signing in.
   */
  async sendPostVisitEmail(data: {
    patientName: string;
    patientEmail: string;
  }): Promise<void> {
    try {
      const locale = await this.recipientLocale(data);
      await this.sendEmail(locale, data.patientEmail, {
        template: 'post-visit',
        texts: 'postVisit',
        name: data.patientName,
        values: { recordsUrl: this.buildUrl(locale, '/patient/records') },
      });
    } catch (error) {
      this.logger.error('Failed to send post-visit email:', error);
    }
  }

  async sendInvoiceEmail(data: {
    patientId?: string; // Added to link in-app notification
    patientName: string;
    patientEmail: string;
    invoiceNumber: string;
    invoiceDate: Date;
    invoiceType: InvoiceType;
    totalAmount: number;
  }): Promise<void> {
    try {
      const { invoiceNumber, invoiceType } = data;
      const locale = await this.recipientLocale(data);
      await this.sendEmail(locale, data.patientEmail, {
        template: 'invoice',
        texts: 'invoice',
        name: data.patientName,
        values: {
          invoiceNumber,
          invoiceDate: formatDate(locale, data.invoiceDate),
          invoiceType: term(locale, 'invoiceType', invoiceType),
          totalAmount: formatMoney(locale, data.totalAmount),
          invoiceUrl: this.buildUrl(locale, '/patient/invoices'),
        },
      });
      if (data.patientId) {
        await this.createInAppNotification({
          userId: data.patientId,
          code: 'INVOICE_ISSUED',
          params: { invoiceNumber, invoiceType },
          type: NotificationType.INVOICE_ISSUED,
          metadata: { invoiceNumber },
        });
      }
    } catch (error) {
      this.logger.error('Failed to send invoice email:', error);
    }
  }

  /**
   * One email and one notification about a booking, in the patient's language.
   * The service and the doctor can hint at an illness, and emails pass through a
   * company abroad, so only the notification inside the app names them.
   */
  private async sendAboutBooking(
    what: string,
    data: BookingEmailData,
    message: {
      template: string;
      texts: EmailTexts;
      subject?: string;
      values?: (locale: Locale) => Record<string, unknown>;
      code: NotificationCode;
      type: NotificationType;
    },
  ): Promise<void> {
    try {
      const locale = await this.recipientLocale(data);
      const date = new Date(data.bookingDate).toISOString();
      const minutes = (count?: number) =>
        count ? translate(locale, 'terms.minutes', { count }) : undefined;

      if (data.patientId) {
        await this.createInAppNotification({
          userId: data.patientId,
          code: message.code,
          params: {
            patientName: data.patientName,
            doctorName: data.doctorName,
            serviceId: data.serviceId,
            serviceName: data.serviceName,
            date,
            time: data.startTime,
          },
          type: message.type,
          metadata: { bookingId: data.bookingId },
        });
      }
      if (!data.patientEmail) return;
      await this.sendEmail(locale, data.patientEmail, {
        ...message,
        name: data.patientName,
        values: {
          bookingId: data.bookingId,
          bookingDate: formatDateWithWeekday(locale, date),
          time: [data.startTime, data.endTime].filter(Boolean).join(' - '),
          duration: minutes(data.duration),
          queuePosition: data.queuePosition,
          estimatedWait: minutes(data.estimatedWaitTime),
          myBookingsUrl: this.buildUrl(locale, '/patient/bookings'),
          ...message.values?.(locale),
        },
      });
    } catch (error) {
      this.logger.error(`Failed to send ${what} email:`, error);
    }
  }

  private async sendEmail(
    locale: Locale,
    to: string,
    {
      template,
      texts,
      subject: subjectKey = 'subject',
      name,
      values,
    }: {
      template: string;
      texts: EmailTexts;
      subject?: string;
      name: string;
      values: Record<string, unknown>;
    },
  ) {
    const subject = translate(
      locale,
      `emails.${texts}.${subjectKey}` as MessageKey,
      { brandName: getBrandName(), ...(values as MessageParams) },
    );
    const html = this.templates.render(
      template,
      {
        ...values,
        name,
        subject,
        subheader: translate(locale, `emails.${texts}.heading`),
      },
      locale,
    );
    await this.mailService.sendMail(to, subject, html);
    this.logger.log(`Email ${template} sent to ${to}`);
  }

  private recipientLocale(data: {
    patientId?: string;
    patientEmail?: string | null;
  }) {
    return this.userRepository.findLocale({
      id: data.patientId,
      email: data.patientEmail ?? undefined,
    });
  }

  private buildUrl(locale: Locale, path: string): string {
    return buildFrontendUrl(
      `/${locale}${path}`,
      this.configService.get<string>('FRONTEND_URL'),
    );
  }
}
