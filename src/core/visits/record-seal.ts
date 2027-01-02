import { Prisma, RecordRetention } from '@prisma/client';
import { createHash } from 'crypto';

type Json = Prisma.InputJsonValue;

/** Plain JSON: dates as text, amounts as numbers, nothing undefined. */
export function toPlainJson(value: unknown): Json {
  return JSON.parse(
    JSON.stringify(value, function (this: Record<string, unknown>, key, v) {
      const raw = this[key];
      return Prisma.Decimal.isDecimal(raw) ? raw.toNumber() : (v as unknown);
    }),
  ) as Json;
}

/** The database sorts the keys of JSON, so the hash must not depend on them. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries
      .map(([key, v]) => `${JSON.stringify(key)}:${canonical(v)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

/** SHA-256 of the content. Anybody can work it out again to see that nothing changed. */
export const sealOf = (content: unknown): string =>
  createHash('sha256').update(canonical(content)).digest('hex');

const YEARS_KEPT: Record<RecordRetention, number> = {
  ORDINARY: 10,
  ACCIDENT: 20,
  DEATH: 30,
};

/** Circular 33/2025: at least 10 years, 20 after an accident, 30 after a death. */
export function keepUntil(signedOn: Date, retention: RecordRetention): Date {
  const until = new Date(signedOn);
  until.setUTCFullYear(until.getUTCFullYear() + YEARS_KEPT[retention]);
  return until;
}
