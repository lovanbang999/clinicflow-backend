import { Prisma } from '@prisma/client';
import { DEFAULT_LOCALE, Locale } from 'src/common/i18n/locale';
import type { TranslatedFields } from './catalogue-translations.service';

type Texts = Partial<Record<Locale, TranslatedFields>>;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !(value instanceof Date) &&
    !Buffer.isBuffer(value) &&
    !Prisma.Decimal.isDecimal(value)
  );
}

/**
 * A copy of `data` in which every service, category, room, doctor and medicine
 * reads in `locale`. A text without a translation stays Vietnamese.
 *
 * With `withAll`, each entry also gets `translations` with its texts in every
 * language, for the people who edit the catalogue. Names that were written into
 * an invoice, a prescription or a record have no id of their own here, so they
 * stay as they were.
 */
export function translateResponse<T>(
  data: T,
  texts: ReadonlyMap<string, Texts>,
  locale: Locale,
  withAll = false,
): T {
  const copy = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(copy);
    if (!isPlainRecord(value)) return value;

    const result: Record<string, unknown> = {};
    for (const [key, content] of Object.entries(value)) {
      result[key] = copy(content);
    }
    // An order names its service itself. Screens show the translated name;
    // printed records are made elsewhere, from the name that was ordered.
    if (
      typeof value.serviceId === 'string' &&
      typeof value.serviceName === 'string'
    ) {
      const name = texts.get(value.serviceId)?.[locale]?.name;
      if (name) result.serviceName = name;
    }
    const own = typeof value.id === 'string' ? texts.get(value.id) : undefined;
    if (!own) return result;

    if (withAll) {
      const names = Object.keys(Object.values(own)[0] ?? {});
      result.translations = {
        [DEFAULT_LOCALE]: Object.fromEntries(
          names.map((name) => [name, value[name] ?? null]),
        ),
        ...own,
      };
    }
    for (const [name, text] of Object.entries(own[locale] ?? {})) {
      if (text && name in result) result[name] = text;
    }
    return result;
  };
  return copy(data) as T;
}
