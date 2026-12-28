import { Transform } from 'class-transformer';

/** PostgreSQL compares text by letter case, so emails are stored lower-cased. */
export function normalizeEmail<T>(value: T): T | string {
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}

export const NormalizeEmail = () =>
  Transform(({ value }: { value: unknown }) => normalizeEmail(value));
