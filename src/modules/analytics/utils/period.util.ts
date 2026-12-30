import {
  clinicDateTime,
  getClinicTodayUtc,
  startOfClinicDay,
} from 'src/common/utils/date.util';

export interface Period {
  from: Date;
  to: Date;
}

/** Days as date-only columns hold them. The one before is a whole period. */
export function periodAndBefore(
  period: string,
  now: Date,
): { current: Period; previous: Period } {
  const today = getClinicTodayUtc(now);
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth();
  const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));
  const daysAgo = (days: number) => day(year, month, today.getUTCDate() - days);
  const since = (from: Date, prevFrom: Date, prevTo: Date) => ({
    current: { from, to: today },
    previous: { from: prevFrom, to: prevTo },
  });

  switch (period) {
    case '7d':
      return since(daysAgo(6), daysAgo(13), daysAgo(7));
    case '6m':
      return since(
        day(year, month - 5, 1),
        day(year, month - 11, 1),
        day(year, month - 5, 0),
      );
    case 'year':
      return since(day(year, 0, 1), day(year - 1, 0, 1), day(year - 1, 11, 31));
    default:
      return since(
        day(year, month, 1),
        day(year, month - 1, 1),
        day(year, month, 0),
      );
  }
}

/** The same days for columns that hold a time: from the first moment, before the last. */
export const instantsOf = ({ from, to }: Period): [Date, Date] => [
  clinicDateTime(from, '00:00'),
  startOfClinicDay(clinicDateTime(to, '00:00'), 1),
];
