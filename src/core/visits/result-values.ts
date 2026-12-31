import { Prisma, ValueFlag } from '@prisma/client';
import type { ErrorParams } from 'src/common/exceptions/api.exception';
import type { ErrorCode } from 'src/common/exceptions/errors';

/** Measured values against the ranges of the clinic. Pure. */
export interface Range {
  code: string;
  name: string;
  nameEn: string | null;
  unit: string;
  low: Prisma.Decimal | null;
  high: Prisma.Decimal | null;
  criticalLow: Prisma.Decimal | null;
  criticalHigh: Prisma.Decimal | null;
  /** Limits count only after the clinical lead signed them. */
  criticalSignedAt: Date | null;
  sortOrder: number;
}

export interface MeasuredValue {
  code: string;
  value: number;
}

export function flagOf(value: number, range: Range): ValueFlag {
  const beyond = (limit: Prisma.Decimal | null, sign: 1 | -1) =>
    limit !== null && (value - Number(limit)) * sign > 0;
  if (range.criticalSignedAt) {
    if (beyond(range.criticalLow, -1)) return 'CRITICAL_LOW';
    if (beyond(range.criticalHigh, 1)) return 'CRITICAL_HIGH';
  }
  if (beyond(range.low, -1)) return 'LOW';
  if (beyond(range.high, 1)) return 'HIGH';
  return 'NORMAL';
}

export const isCritical = (flag: ValueFlag) => flag.startsWith('CRITICAL');

export type Judged = Pick<
  Range,
  'code' | 'name' | 'nameEn' | 'unit' | 'low' | 'high' | 'sortOrder'
> & { value: number; flag: ValueFlag };

/** Every value of the test, with its range and whether it is normal. */
export function judge(
  ranges: Range[],
  values: MeasuredValue[],
):
  | { ok: true; rows: Judged[] }
  | { ok: false; code: ErrorCode; params: ErrorParams } {
  const rows: Judged[] = [];
  for (const range of ranges) {
    const value = values.find((v) => v.code === range.code)?.value;
    if (value === undefined) {
      return {
        ok: false,
        code: 'RESULT.VALUE_MISSING',
        params: { name: range.name },
      };
    }
    rows.push({
      code: range.code,
      name: range.name,
      nameEn: range.nameEn,
      unit: range.unit,
      low: range.low,
      high: range.high,
      sortOrder: range.sortOrder,
      value,
      flag: flagOf(value, range),
    });
  }
  return { ok: true, rows };
}

/** One line for screens and papers that show text only. */
export const inWords = (rows: Judged[]) =>
  rows.map((r) => `${r.name}: ${r.value} ${r.unit}`).join('\n');
