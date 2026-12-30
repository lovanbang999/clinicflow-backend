import { ageInMonths, MONTHS_UNDER_6 } from './visit-queue';

/** Vital signs somebody should look at twice before saving. Pure. */
export interface MeasuredVitals {
  systolic?: number;
  diastolic?: number;
  heartRate?: number;
  respiratoryRate?: number;
  temperature?: number;
  spO2?: number;
}

/** From this age on the limits of an adult apply. */
const MONTHS_UNDER_16 = 192;

const RANGES: Record<
  keyof MeasuredVitals,
  { low: number; high: number; adultsOnly?: boolean }
> = {
  systolic: { low: 90, high: 139, adultsOnly: true },
  diastolic: { low: 60, high: 89, adultsOnly: true },
  heartRate: { low: 50, high: 100, adultsOnly: true },
  respiratoryRate: { low: 10, high: 24, adultsOnly: true },
  temperature: { low: 35.5, high: 37.4 },
  spO2: { low: 95, high: 100 },
};

export function unusualVitals(
  vitals: MeasuredVitals,
  ageMonths: number | null,
): string[] {
  const adult = ageMonths === null || ageMonths >= MONTHS_UNDER_16;
  return (Object.keys(RANGES) as (keyof MeasuredVitals)[]).filter((name) => {
    const { low, high, adultsOnly } = RANGES[name];
    const value = vitals[name];
    if (value === undefined || (adultsOnly && !adult)) return false;
    return value < low || value > high;
  });
}

/** The same for a saved record, whatever else is in it. */
export const unusualOn = (
  record: object,
  visit: { visitDate: Date; patientProfile: { dateOfBirth: Date | null } },
) =>
  unusualVitals(
    Object.fromEntries(
      Object.entries(record)
        .filter(([name, value]) => name in RANGES && value !== null)
        .map(([name, value]) => [name, Number(value)]),
    ),
    visit.patientProfile.dateOfBirth
      ? ageInMonths(visit.patientProfile.dateOfBirth, visit.visitDate)
      : null,
  );

/** Doses for young children go by weight. */
export const needsWeight = (ageMonths: number | null) =>
  ageMonths !== null && ageMonths < MONTHS_UNDER_6;

/** "120/80", as screens and papers before Phase 6 hold it. */
export function readPressure(text: string | undefined) {
  const [, systolic, diastolic] =
    /^\s*(\d{2,3})\s*\/\s*(\d{2,3})/.exec(text ?? '') ?? [];
  return systolic
    ? { systolic: Number(systolic), diastolic: Number(diastolic) }
    : null;
}
