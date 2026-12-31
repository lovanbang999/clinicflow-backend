import { clinicDateTime } from 'src/common/utils/date.util';

/** Who has not eaten should not wait until the afternoon. */
export const FASTING_UNTIL = '12:00';

interface Fasting {
  fastingHours: number;
}

export const longestFast = (services: Fasting[]): number =>
  Math.max(0, ...services.map((s) => s.fastingHours));

/**
 * Somebody with diabetes must not fast on their own: the clinic phones first,
 * so any time will do.
 */
export const mayStartAt = (
  startTime: string,
  services: Fasting[],
  hasDiabetes: boolean,
): boolean =>
  hasDiabetes || longestFast(services) === 0 || startTime < FASTING_UNTIL;

/** The last moment to eat before the tests. Null: no need to fast. */
export function lastMealAt(
  day: Date,
  startTime: string | null,
  services: Fasting[],
  hasDiabetes: boolean,
): Date | null {
  const hours = longestFast(services);
  if (hours === 0 || hasDiabetes || !startTime) return null;
  return new Date(clinicDateTime(day, startTime).getTime() - hours * 3_600_000);
}
