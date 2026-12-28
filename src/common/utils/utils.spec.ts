import { DayOfWeek } from '@prisma/client';
import { formatSequenceCode } from './code.util';
import { sumBy } from './collection.util';
import {
  formatLongDate,
  getClinicTodayUtc,
  listClinicDays,
  startOfClinicDay,
  startOfClinicMonth,
  toDateColumn,
} from './date.util';
import { generateTemporaryPassword } from './password.util';
import { buildPagination, getSkip } from './pagination.util';
import { getDayOfWeek, minutesToTime, timeToMinutes } from './time.util';

describe('shared utils', () => {
  it('keeps a range on a date-only column on the same day', () => {
    const now = new Date('2026-12-28T03:00:00Z');
    const day = new Date('2026-12-28T00:00:00Z');
    // Midnight in the clinic is 17:00 of the day before in UTC
    expect(startOfClinicDay(now)).toEqual(new Date('2026-12-27T17:00:00Z'));
    expect(toDateColumn(startOfClinicDay(now))).toEqual(day);
    expect(toDateColumn(day)).toEqual(day);
  });

  it('finds the days and months of the clinic', () => {
    const newYear = new Date('2026-12-31T18:00:00Z'); // 01:00 on 1 January
    expect(startOfClinicMonth(newYear)).toEqual(
      new Date('2026-12-31T17:00:00Z'),
    );
    expect(startOfClinicMonth(newYear, -1)).toEqual(
      new Date('2026-11-30T17:00:00Z'),
    );
    expect(listClinicDays(startOfClinicDay(newYear, -2), newYear)).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ]);
  });

  it('converts between HH:mm and minutes', () => {
    expect(timeToMinutes('08:30')).toBe(510);
    expect(minutesToTime(510)).toBe('08:30');
  });

  it('returns the day of week enum', () => {
    expect(getDayOfWeek(new Date(2026, 4, 31))).toBe(DayOfWeek.SUNDAY);
    expect(getDayOfWeek(new Date(2026, 5, 1))).toBe(DayOfWeek.MONDAY);
  });

  it('uses the clinic calendar date, not the UTC one', () => {
    expect(getClinicTodayUtc(new Date('2026-03-09T16:59:59Z'))).toEqual(
      new Date('2026-03-09T00:00:00Z'),
    );
    expect(getClinicTodayUtc(new Date('2026-03-09T17:00:00Z'))).toEqual(
      new Date('2026-03-10T00:00:00Z'),
    );
  });

  it('formats long dates for emails', () => {
    expect(formatLongDate(new Date(2026, 5, 1))).toBe('Monday, June 1, 2026');
  });

  it('builds pagination metadata', () => {
    expect(buildPagination(21, 2, 10)).toEqual({
      total: 21,
      page: 2,
      limit: 10,
      totalPages: 3,
    });
    expect(getSkip(3, 10)).toBe(20);
  });

  it('pads sequence codes and sums numeric strings', () => {
    expect(formatSequenceCode('BK-20260601-', 7)).toBe('BK-20260601-0007');
    expect(sumBy([{ a: '1.5' }, { a: 2 }], (x) => x.a)).toBe(3.5);
  });

  it('generates temporary passwords without Math.random', () => {
    const random = jest.spyOn(Math, 'random');
    const passwords = Array.from({ length: 100 }, generateTemporaryPassword);

    expect(random).not.toHaveBeenCalled();
    random.mockRestore();
    expect(new Set(passwords).size).toBe(100);
    for (const password of passwords) {
      expect(password).toMatch(/^[\w-]{12}A1!$/);
    }
  });
});
