import type { FREQUENCY_CODES } from 'src/common/constants/prescription-codes.const';

export type DayPartName =
  | 'MORNING'
  | 'NOON'
  | 'EVENING'
  | 'AS_NEEDED'
  | 'OTHER';
type Frequency = (typeof FREQUENCY_CODES)[number];

const ALL_DAY: DayPartName[] = ['MORNING', 'NOON', 'EVENING'];
const PARTS: Record<Frequency, DayPartName[]> = {
  ONCE_DAILY: ['MORNING'],
  TWICE_DAILY: ['MORNING', 'EVENING'],
  THREE_DAILY: ALL_DAY,
  FOUR_DAILY: ALL_DAY,
  EVERY_4H: ALL_DAY,
  EVERY_6H: ALL_DAY,
  EVERY_8H: ALL_DAY,
  EVERY_12H: ['MORNING', 'EVENING'],
  ONCE_WEEKLY: ['OTHER'],
  AS_NEEDED: ['AS_NEEDED'],
};
const TIMES: Record<string, DayPartName> = {
  MORNING: 'MORNING',
  NOON: 'NOON',
  EVENING: 'EVENING',
  BEDTIME: 'EVENING',
};

/** Under which part of the day a medicine is listed. OTHER: only in the doctor's own words. */
export function dayPartsOf(item: {
  frequencyCode: string | null;
  timingCode: string | null;
}): DayPartName[] {
  const parts = PARTS[item.frequencyCode as Frequency] ?? ['OTHER'];
  const time = TIMES[item.timingCode ?? ''];
  return item.frequencyCode === 'ONCE_DAILY' && time ? [time] : parts;
}

/** The first and last day of a course, counted from the day it was handed out. */
export function courseOf(
  start: Date,
  durationDays: number | null,
  today: Date,
): { endsOn: Date | null; daysLeft: number | null; isCurrent: boolean } {
  if (!durationDays) return { endsOn: null, daysLeft: null, isCurrent: false };
  const endsOn = new Date(start.getTime() + (durationDays - 1) * 86_400_000);
  const daysLeft =
    Math.round((endsOn.getTime() - today.getTime()) / 86_400_000) + 1;
  return { endsOn, daysLeft, isCurrent: daysLeft > 0 };
}
