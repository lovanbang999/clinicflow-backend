/**
 * Longest text accepted per kind of field. MySQL cut `String` columns at 191
 * characters; PostgreSQL has no limit, so requests are checked instead.
 */
export const TEXT_LIMIT = {
  /** Names, codes, phone numbers, search boxes */
  SHORT: 191,
  PASSWORD: 128,
  /** Reasons, addresses, short notes */
  NOTE: 1000,
  URL: 2048,
  /** What a doctor writes in one box of the medical record */
  LONG: 5000,
  /** Test results and medicine leaflets */
  REPORT: 20000,
} as const;
