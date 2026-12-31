import { createHmac, timingSafeEqual } from 'crypto';

/** A notice older than this could be an old one that somebody sends again. */
const VALID_MS = 5 * 60_000;

type Fields = Record<string, string | number>;

/** HMAC-SHA256 over the time and every field in alphabetical order. */
export function signNotice(
  fields: Fields,
  secret: string,
  timestamp: string,
): string {
  const text = Object.keys(fields)
    .sort()
    .map((key) => `${key}=${fields[key]}`)
    .join('&');
  return createHmac('sha256', secret)
    .update(`${timestamp}.${text}`)
    .digest('hex');
}

/** Whether the notice comes from somebody who has the secret, and is recent. */
export function isNoticeRight(
  fields: Fields,
  secret: string,
  timestamp: string | undefined,
  signature: string | undefined,
  now = Date.now(),
): boolean {
  if (!secret || !timestamp || !signature) return false;
  // "NaN" must not get through: every comparison with it is false
  if (!(Math.abs(now - Number(timestamp)) <= VALID_MS)) return false;
  const expected = Buffer.from(signNotice(fields, secret, timestamp));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
