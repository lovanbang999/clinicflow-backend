/** Human-readable code such as `BK-20260601-0001`. */
export function formatSequenceCode(prefix: string, sequence: number): string {
  return `${prefix}${String(sequence).padStart(4, '0')}`;
}
