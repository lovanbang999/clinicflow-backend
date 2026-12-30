import { Prisma } from '@prisma/client';
import { flagOf, inWords, isCritical, judge, Range } from './result-values';

const d = (n: number) => new Prisma.Decimal(n);
const glucose: Range = {
  code: 'GLU',
  name: 'Glucose',
  nameEn: 'Glucose',
  unit: 'mmol/L',
  low: d(3.9),
  high: d(6.4),
  criticalLow: d(2.5),
  criticalHigh: d(25),
  criticalSignedAt: new Date(),
  sortOrder: 1,
};
const cholesterol: Range = {
  ...glucose,
  code: 'CHOL',
  name: 'Cholesterol',
  low: null,
  high: d(5.2),
  criticalLow: null,
  criticalHigh: null,
};

describe('Measured values', () => {
  it.each([
    [2.4, 'CRITICAL_LOW'],
    [2.5, 'LOW'],
    [3.8, 'LOW'],
    [3.9, 'NORMAL'],
    [6.4, 'NORMAL'],
    [6.5, 'HIGH'],
    [25, 'HIGH'],
    [25.1, 'CRITICAL_HIGH'],
  ])('calls a glucose of %d %s', (value, flag) => {
    expect(flagOf(value, glucose)).toBe(flag);
  });

  it('raises no alarm with limits that nobody signed', () => {
    expect(flagOf(1, { ...glucose, criticalSignedAt: null })).toBe('LOW');
  });

  it('does not judge against a limit that is not there', () => {
    expect(flagOf(0, cholesterol)).toBe('NORMAL');
    expect(flagOf(900, cholesterol)).toBe('HIGH');
  });

  it('tells critical from merely unusual', () => {
    expect(isCritical('CRITICAL_LOW')).toBe(true);
    expect(isCritical('LOW')).toBe(false);
  });

  it('wants every value of the test', () => {
    expect(
      judge([glucose, cholesterol], [{ code: 'GLU', value: 5 }]),
    ).toMatchObject({
      ok: false,
      code: 'RESULT.VALUE_MISSING',
      params: { name: 'Cholesterol' },
    });
  });

  it('keeps the range the value was judged against', () => {
    const result = judge([glucose], [{ code: 'GLU', value: 7 }]);
    expect(result).toMatchObject({
      ok: true,
      rows: [{ value: 7, flag: 'HIGH' }],
    });
    if (result.ok) expect(inWords(result.rows)).toBe('Glucose: 7 mmol/L');
  });
});
