import type { ErrorCode } from 'src/common/exceptions/errors';

export interface LimitRange {
  code: string;
  low: number | null;
  high: number | null;
}
export interface Limits {
  low: number | null;
  high: number | null;
}

/**
 * A limit inside the normal range would raise an alarm for healthy people, and
 * one on the wrong side would never raise any. Null: they can be used.
 */
export function limitProblem(
  range: LimitRange,
  limits: Limits,
): ErrorCode | null {
  const { low, high } = limits;
  if ((low !== null && low < 0) || (high !== null && high < 0)) {
    return 'LIMITS.NEGATIVE';
  }
  if (low !== null && high !== null && low >= high) return 'LIMITS.ORDER';
  const normal = range.low ?? range.high;
  if (low !== null && normal !== null && low > normal) return 'LIMITS.INSIDE';
  const top = range.high ?? range.low;
  if (high !== null && top !== null && high < top) return 'LIMITS.INSIDE';
  return null;
}
