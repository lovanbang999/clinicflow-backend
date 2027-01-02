export const CLINIC_TIMEZONE = 'Asia/Ho_Chi_Minh';

const DAY_MS = 86_400_000;

/**
 * Returns the date string in YYYY-MM-DD format in the clinic's local timezone (Asia/Ho_Chi_Minh).
 */
export function getClinicDateString(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: CLINIC_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/**
 * Returns the compact date string in YYYYMMDD format in the clinic's local timezone (Asia/Ho_Chi_Minh).
 */
export function getClinicCompactDateString(date: Date = new Date()): string {
  return getClinicDateString(date).replace(/-/g, '');
}

/**
 * Returns the 24-hour time string in HH:mm format in the clinic's local timezone (Asia/Ho_Chi_Minh).
 */
export function getClinicTimeString(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: CLINIC_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

/**
 * The clinic's calendar day of an instant, as date-only columns (`bookingDate`)
 * store it: midnight UTC. Every range on such a column has to go through this.
 * Midnight in Vietnam is still the day before in UTC, so comparing with it
 * directly moves the range by one day.
 */
export function toDateColumn(instant: Date): Date {
  return new Date(`${getClinicDateString(instant)}T00:00:00.000Z`);
}

/** Today in the clinic, to compare with date-only columns. */
export function getClinicTodayUtc(now: Date = new Date()): Date {
  return toDateColumn(now);
}

/**
 * The moment a day starts in the clinic, `days` from today. For columns that
 * hold a time, such as `createdAt` and `paidAt`.
 */
export function startOfClinicDay(now: Date = new Date(), days = 0): Date {
  const start = new Date(`${getClinicDateString(now)}T00:00:00.000+07:00`);
  return new Date(start.getTime() + days * DAY_MS);
}

/** The moment of a clinic time, "HH:mm", on a day from a date-only column. */
export function clinicDateTime(day: Date, time: string): Date {
  return new Date(`${day.toISOString().slice(0, 10)}T${time}:00.000+07:00`);
}

/** The moment a month starts in the clinic, `months` from the current one. */
export function startOfClinicMonth(now: Date = new Date(), months = 0): Date {
  const [year, month] = getClinicDateString(now).split('-').map(Number);
  const first = new Date(Date.UTC(year, month - 1 + months, 1));
  return new Date(`${first.toISOString().slice(0, 10)}T00:00:00.000+07:00`);
}

/** Every calendar day of the clinic from one instant to another, as YYYY-MM-DD. */
export function listClinicDays(from: Date, to: Date): string[] {
  const days: string[] = [];
  const last = toDateColumn(to).getTime();
  for (let day = toDateColumn(from).getTime(); day <= last; day += DAY_MS) {
    days.push(new Date(day).toISOString().slice(0, 10));
  }
  return days;
}

/** Long English date used in emails, e.g. `Monday, June 1, 2026`. */
export function formatLongDate(date: Date): string {
  return new Date(date).toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}
