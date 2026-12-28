import { PrismaPg } from '@prisma/adapter-pg';

const DEFAULT_POOL_MAX = 15;

/**
 * The one place that opens the PostgreSQL pool. The pool size comes from
 * DATABASE_POOL_MAX: `connection_limit` in the URL is not read by `pg`.
 */
export function createPgAdapter(
  connectionString = process.env.DATABASE_URL,
): PrismaPg {
  const max = Number(process.env.DATABASE_POOL_MAX) || DEFAULT_POOL_MAX;
  return new PrismaPg({
    connectionString,
    max,
    connectionTimeoutMillis: 10_000,
  });
}
