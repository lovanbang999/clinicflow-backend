import { Gender, PriorityReason, VisitStation } from '@prisma/client';

/** Who goes in next. Pure, like visit-flow.ts. */
export interface QueuePlace {
  station: VisitStation;
  urgent: boolean;
  paused: boolean;
  priorityReason: PriorityReason | null;
  /** Called and not there: behind the others of the same group. */
  missedCalls: number;
  /** Must not eat before the tests, so should not wait long. */
  fasting: boolean;
  since: Date;
  /** Start of the appointment, for somebody who came early. */
  dueAt: Date | null;
}

/**
 * Emergencies, interrupted examinations, priority patients, everybody else.
 * Within a group: whoever comes back with results, then by waiting time.
 */
export function compareInQueue(
  a: QueuePlace,
  b: QueuePlace,
  now: Date,
): number {
  const rank = (p: QueuePlace) => [
    p.urgent ? 0 : 1,
    p.paused ? 0 : 1,
    p.missedCalls > 0 ? 1 : 0,
    p.priorityReason ? 0 : 1,
    p.station === VisitStation.AWAITING_CONCLUSION ? 0 : 1,
    // Early for the appointment: those whose turn it is go first
    p.dueAt && p.dueAt > now ? 1 : 0,
    p.fasting ? 0 : 1,
    p.since.getTime(),
  ];
  const left = rank(a);
  const right = rank(b);
  const differs = left.findIndex((value, i) => value !== right[i]);
  return differs === -1 ? 0 : left[differs] - right[differs];
}

/** Women of 10 to 55: the question is asked before every X-ray. */
export function mayBePregnant(
  patient: { dateOfBirth: Date | null; gender: Gender | null },
  on: Date,
): boolean {
  if (patient.gender !== 'FEMALE') return false;
  if (!patient.dateOfBirth) return true;
  const age = ageInMonths(patient.dateOfBirth, on);
  return age >= 120 && age < 672;
}

export const MONTHS_UNDER_6 = 72;
export const MONTHS_FROM_75 = 900;

export function ageInMonths(birth: Date, on: Date): number {
  const months =
    (on.getUTCFullYear() - birth.getUTCFullYear()) * 12 +
    on.getUTCMonth() -
    birth.getUTCMonth();
  return on.getUTCDate() < birth.getUTCDate() ? months - 1 : months;
}

/** Priority nobody has to ask for: it follows from the age or the pregnancy. */
export function priorityOf(
  patient: { dateOfBirth: Date | null; pregnant: boolean | null },
  on: Date,
): PriorityReason | null {
  if (patient.dateOfBirth) {
    const months = ageInMonths(patient.dateOfBirth, on);
    if (months < MONTHS_UNDER_6) return PriorityReason.UNDER_6;
    if (months >= MONTHS_FROM_75) return PriorityReason.AGE_75;
  }
  return patient.pregnant ? PriorityReason.PREGNANT : null;
}
