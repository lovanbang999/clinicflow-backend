import { DEFAULT_LOCALE, localeFromHeader, LOCALES } from './locale';
import { MESSAGES, NotificationCode } from './messages';
import { formatDate, formatMoney, renderNotification } from './translate';

function leaves(node: object, path = ''): [string, string][] {
  return Object.entries(node).flatMap(([key, value]: [string, unknown]) =>
    typeof value === 'string'
      ? [[`${path}${key}`, value] as [string, string]]
      : leaves(value as object, `${path}${key}.`),
  );
}
const variables = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

describe('messages', () => {
  const reference = leaves(MESSAGES[DEFAULT_LOCALE]);

  it.each(LOCALES)('%s has every text with the same variables', (locale) => {
    const texts = leaves(MESSAGES[locale]);
    expect(texts.map(([key]) => key).sort()).toEqual(
      reference.map(([key]) => key).sort(),
    );
    const byKey = new Map(texts);
    for (const [key, text] of reference) {
      expect([key, variables(byKey.get(key)!)]).toEqual([key, variables(text)]);
    }
  });

  it('writes unknown values as a word instead of leaving a hole', () => {
    for (const locale of LOCALES) {
      for (const code of Object.keys(
        MESSAGES.vi.notifications,
      ) as NotificationCode[]) {
        const { title, content } = renderNotification(locale, code, {});
        expect(`${title} ${content}`).not.toMatch(/[{}]|undefined|null/);
      }
    }
  });
});

describe('formats', () => {
  it('never leaves a doubt which number is the month', () => {
    expect(formatDate('en', '2026-12-08T00:00:00Z')).toBe('08 Dec 2026');
    expect(formatDate('vi', '2026-12-08T00:00:00Z')).toBe('08/12/2026');
  });

  it('writes out the days of a leave', () => {
    const { content } = renderNotification('en', 'LEAVE_APPROVED', {
      from: '2027-01-04T00:00:00.000Z',
      to: '2027-01-05T00:00:00.000Z',
    });
    expect(content).toContain('04 Jan 2027');
    expect(content).toContain('05 Jan 2027');
  });

  it('uses the day of the clinic, not of the server', () => {
    expect(formatDate('en', '2026-12-07T18:00:00Z')).toBe('08 Dec 2026');
  });

  it('keeps money in dong', () => {
    expect(formatMoney('vi', 1250000)).toBe('1.250.000 ₫');
    expect(formatMoney('en', 1250000)).toBe('1,250,000 VND');
  });

  it('takes the first supported language of the browser', () => {
    expect(localeFromHeader('en-US,en;q=0.9,vi;q=0.8')).toBe('en');
    expect(localeFromHeader('fr-FR, en;q=0.5')).toBe('en');
    expect(localeFromHeader('fr')).toBe('vi');
    expect(localeFromHeader(undefined)).toBe('vi');
  });
});
