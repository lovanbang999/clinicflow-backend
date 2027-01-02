import { Injectable } from '@nestjs/common';
import { toLocale } from 'src/common/i18n/locale';
import { formatDate, translate } from 'src/common/i18n/translate';
import { clinicDateTime } from 'src/common/utils/date.util';
import { toPhone } from 'src/common/utils/phone.util';
import { getBrandName } from 'src/config/brand.config';
import { providerOf } from 'src/config/connections.config';
import type { MessagePayload } from 'src/core/messages/message-sender';
import { enqueueJobs } from 'src/core/connections/connection-jobs';
import { PrismaService } from 'src/core/database/prisma/prisma.service';

const WORDS = {
  REMINDER: 'messages.reminder',
  MOVED: 'messages.moved',
} as const;

/**
 * Messages about appointments, by SMS or Zalo as the patient chose. Anybody can read a locked phone, so they
 * hold the time and a code: no doctor, no service, no name.
 */
@Injectable()
export class AppointmentTextsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Nothing happens when the patient has not agreed or has no mobile number. */
  async send(kind: keyof typeof WORDS, bookingId: string): Promise<void> {
    if (providerOf('MESSAGE') === 'none') return;
    const booking = await this.prisma.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true,
        bookingCode: true,
        bookingDate: true,
        startTime: true,
        patientProfile: {
          select: {
            phone: true,
            locale: true,
            allowsReminders: true,
            messageChannel: true,
          },
        },
      },
    });
    if (!booking?.startTime) return;
    const { patientProfile: patient, bookingDate, startTime } = booking;
    const phone = toPhone(patient.phone ?? '');
    if (!phone || !patient.allowsReminders) return;
    const clinicPhone = await this.prisma.systemConfig.findUnique({
      where: { key: 'clinic.phone' },
      select: { value: true },
    });
    const code = booking.bookingCode ?? '';
    const day = bookingDate.toISOString().slice(0, 10);
    const startsAt = clinicDateTime(bookingDate, startTime);
    const locale = toLocale(patient.locale);
    const values = {
      clinic: getBrandName(),
      date: formatDate(locale, day),
      time: startTime,
      code,
      phone: clinicPhone?.value ?? '',
    };
    const payload: MessagePayload = {
      phone,
      kind,
      // The translations write the date out themselves
      text: translate(locale, WORDS[kind], { ...values, date: day }),
      validUntil: startsAt.toISOString(),
      ...(patient.messageChannel === 'ZALO'
        ? { channel: 'ZALO', locale, values }
        : { channel: 'SMS' }),
    };
    await enqueueJobs(this.prisma, {
      kind: 'SEND_MESSAGE',
      // One message about each time, however often this is called
      refId: `${kind}:${booking.id}:${day}T${startTime}`,
      label: code,
      payload: { ...payload },
    });
  }
}
