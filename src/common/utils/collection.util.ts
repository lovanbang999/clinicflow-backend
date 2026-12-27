/** Sum a numeric field; Prisma decimals are converted with `Number`. */
export function sumBy<T>(
  items: readonly T[],
  pick: (item: T) => unknown,
): number {
  return items.reduce((sum, item) => sum + Number(pick(item)), 0);
}
