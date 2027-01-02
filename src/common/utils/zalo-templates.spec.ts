import { LOCALES } from '../i18n/locale';
import { formatDate, translate } from '../i18n/translate';
import { ZALO_GAPS, ZALO_TEMPLATES } from './zalo-templates';

const WORDS = {
  REMINDER: 'messages.reminder',
  MOVED: 'messages.moved',
} as const;

describe('Zalo templates', () => {
  it('have a number of their own in every language', () => {
    const numbers = Object.values(ZALO_TEMPLATES).flatMap((one) =>
      LOCALES.map((locale) => one[locale]),
    );
    expect(numbers.every(Boolean)).toBe(true);
    expect(new Set(numbers).size).toBe(numbers.length);
  });

  it.each(LOCALES)('have the same gaps as the text message (%s)', (locale) => {
    for (const key of Object.values(WORDS)) {
      const text = translate(locale, key, {
        ...Object.fromEntries(ZALO_GAPS.map((gap) => [gap, `<${gap}>`])),
        date: '2027-01-05',
      }).replace(formatDate(locale, '2027-01-05'), '<date>');
      const gaps = text.match(/<\w+>/g) ?? [];
      expect(gaps.sort()).toEqual(ZALO_GAPS.map((gap) => `<${gap}>`).sort());
    }
  });
});
