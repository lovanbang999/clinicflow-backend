import type { FlowConfig } from './flow-config';

type FollowUpConfig = Pick<
  FlowConfig,
  'followUpFeePercent' | 'followUpGraceDays'
>;

/** The last day the lower fee counts. */
export const followUpUntil = (due: Date, config: FollowUpConfig): Date =>
  new Date(due.getTime() + config.followUpGraceDays * 86_400_000);

/**
 * What somebody pays who comes back to the same doctor as agreed, or a little
 * later. Null: the full fee.
 */
export function followUpPrice(
  listPrice: number,
  config: FollowUpConfig,
  due: Date | null | undefined,
  visitDate: Date,
): number | null {
  if (config.followUpFeePercent >= 100 || !due) return null;
  if (visitDate > followUpUntil(due, config)) return null;
  const pays = Math.round((listPrice * config.followUpFeePercent) / 1e5) * 1e3;
  return pays < listPrice ? pays : null;
}
