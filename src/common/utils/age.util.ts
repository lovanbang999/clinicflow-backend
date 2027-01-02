/** Full years on a calendar day. Both are date-only values, midnight UTC. */
export function ageOn(birth: Date, day: Date): number {
  const years = day.getUTCFullYear() - birth.getUTCFullYear();
  const hadBirthday =
    day.getUTCMonth() > birth.getUTCMonth() ||
    (day.getUTCMonth() === birth.getUTCMonth() &&
      day.getUTCDate() >= birth.getUTCDate());
  return hadBirthday ? years : years - 1;
}

/** From here on somebody has an account of their own. */
export const ACCOUNT_AGE = 16;
/** From here on nobody opens their record without their own word. */
export const ADULT_AGE = 18;
