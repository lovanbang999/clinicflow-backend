import type { FamilyLinkStatus } from '@prisma/client';
import { ADULT_AGE, ageOn } from 'src/common/utils/age.util';

/**
 * Whether an account may read the record of a relative: the front desk has seen
 * the papers of both and, from 18 on, the relative agreed in person. A child who
 * turns 18 is asked again, so the record closes on that birthday.
 */
export function canOpenRelative(
  link: { status: FamilyLinkStatus; agreedAt: Date | null },
  dateOfBirth: Date | null,
  today: Date,
): boolean {
  if (link.status !== 'VERIFIED') return false;
  if (link.agreedAt) return true;
  return dateOfBirth !== null && ageOn(dateOfBirth, today) < ADULT_AGE;
}
