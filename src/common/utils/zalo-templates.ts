import type { Locale } from '../i18n/locale';

/**
 * Zalo sends no free text. A company registers its messages, waits until Zalo
 * has approved them, and afterwards only sends the number of one and what goes
 * into its gaps. The words are those of "messages" in the translations: change
 * them there, and they have to be approved again under a new number.
 */
export const ZALO_TEMPLATES = {
  REMINDER: { vi: 'SW-REMINDER-VI-1', en: 'SW-REMINDER-EN-1' },
  MOVED: { vi: 'SW-MOVED-VI-1', en: 'SW-MOVED-EN-1' },
} as const satisfies Record<string, Record<Locale, string>>;
export type ZaloTemplate = keyof typeof ZALO_TEMPLATES;

/** The gaps in all of them. A time and a code: never a disease or a name. */
export const ZALO_GAPS = ['clinic', 'date', 'time', 'code', 'phone'] as const;
export type ZaloValues = Record<(typeof ZALO_GAPS)[number], string>;

/** Longer values are refused. */
export const ZALO_MAX_VALUE = 100;
