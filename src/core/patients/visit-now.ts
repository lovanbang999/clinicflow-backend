import type { DispenseStatus, VisitStation, VisitStatus } from '@prisma/client';

/** What the patient should do at this moment. The words are in the interface. */
export type NowStep =
  | 'CALLED_ABSENT'
  | 'PAY_FIRST'
  | 'VITALS'
  | 'QUEUE'
  | 'WITH_DOCTOR'
  | 'PAY_TESTS'
  | 'TESTS'
  | 'RESULTS'
  | 'PAY_REST'
  | 'PHARMACY'
  | 'FINISHED';

export interface VisitNow {
  status: VisitStatus;
  station: VisitStation;
  missedCalls: number;
  dueAmount: number;
  /** heldForFee(): the consultation is paid first. */
  isHeld: boolean;
  /** Nobody asks for money before an emergency is treated. */
  urgent: boolean;
  /** Only of a signed prescription. */
  dispenseStatus: DispenseStatus | null;
}

/** Null: the visit is over. The same order as visitStep() on the boards of the staff. */
export function nowOf(visit: VisitNow): NowStep | null {
  const { status, station, missedCalls, dueAmount, isHeld } = visit;
  if (status === 'CLOSED' || status === 'LEFT_EARLY') return null;
  const owes = dueAmount > 0;
  switch (station) {
    case 'WAITING_VITALS':
      return isHeld ? 'PAY_FIRST' : 'VITALS';
    case 'WAITING_DOCTOR':
      if (isHeld) return 'PAY_FIRST';
      return missedCalls > 0 ? 'CALLED_ABSENT' : 'QUEUE';
    case 'WITH_DOCTOR':
      return 'WITH_DOCTOR';
    case 'DIAGNOSTICS':
      return owes && !visit.urgent ? 'PAY_TESTS' : 'TESTS';
    case 'AWAITING_CONCLUSION':
      return missedCalls > 0 ? 'CALLED_ABSENT' : 'RESULTS';
    default:
      if (owes) return 'PAY_REST';
      return visit.dispenseStatus === 'WAITING' ||
        visit.dispenseStatus === 'READY'
        ? 'PHARMACY'
        : 'FINISHED';
  }
}
