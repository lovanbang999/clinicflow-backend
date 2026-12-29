/**
 * The choices a doctor picks from instead of typing. They are stored as codes,
 * so every language shows exactly the same instruction. What a doctor types
 * stays as it is: nothing of it is ever translated by a machine.
 * The words are in the frontend, messages/<locale>/domain.json.
 */
export const ROUTE_CODES = [
  'ORAL',
  'SUBLINGUAL',
  'TOPICAL',
  'INHALED',
  'EYE_DROPS',
  'EAR_DROPS',
  'NASAL',
  'RECTAL',
  'VAGINAL',
  'IM',
  'IV',
  'SC',
] as const;

export const FREQUENCY_CODES = [
  'ONCE_DAILY',
  'TWICE_DAILY',
  'THREE_DAILY',
  'FOUR_DAILY',
  'EVERY_4H',
  'EVERY_6H',
  'EVERY_8H',
  'EVERY_12H',
  'ONCE_WEEKLY',
  'AS_NEEDED',
] as const;

export const TIMING_CODES = [
  'MORNING',
  'NOON',
  'EVENING',
  'BEDTIME',
  'BEFORE_MEAL',
  'WITH_MEAL',
  'AFTER_MEAL',
] as const;
