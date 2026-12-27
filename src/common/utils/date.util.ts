export const CLINIC_TIMEZONE = 'Asia/Ho_Chi_Minh';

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
 * Midnight UTC of today's calendar date in the clinic. Booking dates are stored
 * this way, so the result can be compared with them directly.
 */
export function getClinicTodayUtc(now: Date = new Date()): Date {
  return new Date(`${getClinicDateString(now)}T00:00:00.000Z`);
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
