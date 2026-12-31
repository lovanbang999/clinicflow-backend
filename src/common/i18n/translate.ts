import { CLINIC_TIMEZONE } from 'src/common/utils/date.util';
import { DEFAULT_LOCALE, Locale } from './locale';
import { MESSAGES, NotificationCode } from './messages';

type Leaves<T> = {
  [K in keyof T & string]: T[K] extends string ? K : `${K}.${Leaves<T[K]>}`;
}[keyof T & string];

export type MessageKey = Leaves<(typeof MESSAGES)['vi']>;
export type MessageParams = Record<string, string | number | null | undefined>;

const INTL_LOCALE: Record<Locale, string> = { vi: 'vi-VN', en: 'en-GB' };

function dateParts(locale: Locale, instant: Date, options: object) {
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], {
    timeZone: CLINIC_TIMEZONE,
    ...options,
  }).format(instant);
}

/** 28/12/2026 in Vietnamese, 28 Dec 2026 in English: never a guess which is the month. */
export function formatDate(locale: Locale, date: Date | string): string {
  return dateParts(locale, new Date(date), {
    day: '2-digit',
    month: locale === 'vi' ? '2-digit' : 'short',
    year: 'numeric',
  });
}

export function formatDateWithWeekday(
  locale: Locale,
  date: Date | string,
): string {
  const weekday = dateParts(locale, new Date(date), { weekday: 'long' });
  return `${weekday}, ${formatDate(locale, date)}`;
}

export function formatDateTime(locale: Locale, date: Date | string): string {
  const time = dateParts(locale, new Date(date), {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${formatDate(locale, date)} ${time}`;
}

/** Always in Vietnamese dong; only the separators follow the language. */
export function formatMoney(locale: Locale, amount: number): string {
  const digits = new Intl.NumberFormat(INTL_LOCALE[locale], {
    maximumFractionDigits: 0,
  }).format(amount);
  return locale === 'vi' ? `${digits} ₫` : `${digits} VND`;
}

function lookup(locale: Locale, key: string): string | undefined {
  const value = key
    .split('.')
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      MESSAGES[locale],
    );
  return typeof value === 'string' ? value : undefined;
}

/** Values that travel as a code, a date or a number and are written out per language. */
const PARAM_FORMATS: Record<
  string,
  (locale: Locale, value: string | number) => string
> = {
  date: (locale, value) => formatDate(locale, String(value)),
  from: (locale, value) => formatDate(locale, String(value)),
  to: (locale, value) => formatDate(locale, String(value)),
  amount: (locale, value) => formatMoney(locale, Number(value)),
  status: (locale, value) => term(locale, 'bookingStatus', value),
  // A code from the list for patients, or words somebody typed
  reason: (locale, value) => term(locale, 'cancelReasons', value),
  invoiceType: (locale, value) => term(locale, 'invoiceType', value),
};

/** What stands in the sentence when a value is not known. */
const PARAM_FALLBACKS: Record<string, MessageKey> = {
  patientName: 'terms.patient',
  doctorName: 'terms.doctor',
  serviceName: 'terms.consultation',
  reason: 'terms.none',
};

export function term(
  locale: Locale,
  group: 'bookingStatus' | 'cancelReasons' | 'invoiceType' | 'invoiceStatus',
  code: string | number,
): string {
  return lookup(locale, `terms.${group}.${code}`) ?? String(code);
}

export function translate(
  locale: Locale,
  key: MessageKey,
  params: MessageParams = {},
): string {
  const text = lookup(locale, key);
  if (text === undefined) throw new Error(`No text for ${locale}: ${key}`);
  return text.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = params[name];
    if (value === null || value === undefined || value === '') {
      const fallback = PARAM_FALLBACKS[name];
      return fallback ? translate(locale, fallback) : '';
    }
    return PARAM_FORMATS[name]?.(locale, value) ?? String(value);
  });
}

export function renderNotification(
  locale: Locale,
  code: NotificationCode,
  params: MessageParams,
): { title: string; content: string } {
  return {
    title: translate(locale, `notifications.${code}.title`, params),
    content: translate(locale, `notifications.${code}.content`, params),
  };
}

export function isNotificationCode(code: unknown): code is NotificationCode {
  return typeof code === 'string' && code in MESSAGES.vi.notifications;
}

/**
 * The columns of a notification written straight to the database. The text is
 * in Vietnamese; reading the notification renders it again from the code.
 */
export function notificationText(
  code: NotificationCode,
  params: MessageParams = {},
) {
  return { ...renderNotification(DEFAULT_LOCALE, code, params), code, params };
}
