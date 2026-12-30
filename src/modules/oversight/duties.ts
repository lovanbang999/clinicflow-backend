/**
 * What the clinic has to prepare itself; no software does it. The words and
 * the law behind each one are in the frontend, by this key.
 */
export const DUTIES = [
  'EMR_RULES',
  'SIGNATURES',
  'NATIONAL_PRESCRIPTIONS',
  'HEALTH_BOOK',
  'IMPACT_ASSESSMENT',
  'BREACH_PLAN',
  'SECURITY_LEVEL',
  'BACKUPS',
  'PUBLIC_NOTICES',
] as const;
export type Duty = (typeof DUTIES)[number];

/** Circular 13/2025: clinics keep electronic records by the end of this day. */
export const EMR_DEADLINE = '2026-12-31';

/** Decree 356/2025 gives a clinic this long to answer a patient. */
export const REQUEST_DAYS = {
  ACCESS: 10,
  COPY: 10,
  CORRECT: 10,
  DELETE: 20,
  RESTRICT: 15,
  WITHDRAW_CONSENT: 15,
} as const;
