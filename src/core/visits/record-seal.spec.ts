import { Prisma } from '@prisma/client';
import { keepUntil, sealOf, toPlainJson } from './record-seal';

describe('record seal', () => {
  it('does not depend on the order of the keys', () => {
    expect(sealOf({ a: 1, b: { c: [1, 2], d: null } })).toBe(
      sealOf({ b: { d: null, c: [1, 2] }, a: 1 }),
    );
  });

  it('changes with the content and the order of a list', () => {
    expect(sealOf({ a: 1 })).not.toBe(sealOf({ a: 2 }));
    expect(sealOf([1, 2])).not.toBe(sealOf([2, 1]));
  });

  it('stays the same through the database', () => {
    const content = toPlainJson({
      at: new Date('2027-01-02T03:04:05Z'),
      weight: new Prisma.Decimal('61.5'),
      none: undefined,
    });
    expect(content).toEqual({ at: '2027-01-02T03:04:05.000Z', weight: 61.5 });
    expect(sealOf(JSON.parse(JSON.stringify(content)))).toBe(sealOf(content));
  });

  it.each([
    ['ORDINARY', 2037],
    ['ACCIDENT', 2047],
    ['DEATH', 2057],
  ] as const)('keeps a record: %s until %i', (retention, year) => {
    const until = keepUntil(new Date('2027-05-06T00:00:00Z'), retention);
    expect(until.toISOString()).toBe(`${year}-05-06T00:00:00.000Z`);
  });
});
