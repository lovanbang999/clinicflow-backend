import type { ChargeKind, PaymentMethod, ReceiptKind } from '@prisma/client';

/** The report of the owner, worked out from the lines of the receipts. Pure. */
export interface ReceiptRow {
  receiptId: string;
  /** Day in the clinic, YYYY-MM-DD */
  day: string;
  visitId: string;
  receiptKind: ReceiptKind;
  method: PaymentMethod;
  chargeKind: ChargeKind;
  serviceId: string | null;
  serviceName: string | null;
  doctorId: string | null;
  doctorName: string | null;
  /** Both above zero, also on a refund */
  discount: number;
  amount: number;
}

export interface Sums {
  visits: number;
  consultation: number;
  services: number;
  medicine: number;
  other: number;
  /** What patients did not have to pay */
  discount: number;
  /** Already taken off every other column */
  refunded: number;
  net: number;
}

const COLUMN: Record<
  ChargeKind,
  'consultation' | 'services' | 'medicine' | 'other'
> = {
  CONSULTATION: 'consultation',
  SERVICE: 'services',
  PROCEDURE: 'services',
  MEDICINE: 'medicine',
  OTHER: 'other',
};

const signOf = (row: ReceiptRow) => (row.receiptKind === 'REFUND' ? -1 : 1);
const netOf = (rows: ReceiptRow[]) =>
  rows.reduce((sum, row) => sum + signOf(row) * row.amount, 0);
const visitsOf = (rows: ReceiptRow[]) =>
  new Set(rows.filter((r) => r.receiptKind === 'PAYMENT').map((r) => r.visitId))
    .size;

export function sumsOf(rows: ReceiptRow[]): Sums {
  const sums: Sums = {
    visits: visitsOf(rows),
    consultation: 0,
    services: 0,
    medicine: 0,
    other: 0,
    discount: 0,
    refunded: 0,
    net: netOf(rows),
  };
  for (const row of rows) {
    sums[COLUMN[row.chargeKind]] += signOf(row) * row.amount;
    sums.discount += signOf(row) * row.discount;
    if (row.receiptKind === 'REFUND') sums.refunded += row.amount;
  }
  return sums;
}

function groupBy<K>(
  rows: ReceiptRow[],
  keyOf: (row: ReceiptRow) => K,
): [K, ReceiptRow[]][] {
  const groups = new Map<K, ReceiptRow[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return [...groups];
}

const monthOf = (day: string) => day.slice(0, 7);
const byKey = (rows: ReceiptRow[], keyOf: (row: ReceiptRow) => string) =>
  groupBy(rows, keyOf)
    .map(([key, group]) => ({ key, ...sumsOf(group) }))
    .sort((a, b) => b.key.localeCompare(a.key));

/** Medicine is sold by the clinic, not by a doctor, so it has a row of its own. */
function byDoctor(rows: ReceiptRow[]) {
  const ownerOf = (row: ReceiptRow) =>
    row.chargeKind === 'MEDICINE' ? 'MEDICINE' : (row.doctorId ?? 'OTHER');
  return groupBy(rows, ownerOf)
    .map(([key, group]) => {
      const { visits, consultation, services, net } = sumsOf(group);
      const isPerson = key !== 'MEDICINE' && key !== 'OTHER';
      return {
        doctorId: isPerson ? key : null,
        doctorName: isPerson ? group[0].doctorName : null,
        /** Why the money belongs to nobody */
        without: isPerson ? null : key,
        visits,
        consultation,
        services,
        net,
      };
    })
    .sort(
      (a, b) =>
        Number(a.without !== null) - Number(b.without !== null) ||
        b.net - a.net,
    );
}

function byService(rows: ReceiptRow[]) {
  const nameOf = (row: ReceiptRow) =>
    COLUMN[row.chargeKind] === 'services'
      ? (row.serviceId ?? row.serviceName ?? row.chargeKind)
      : row.chargeKind;
  return groupBy(rows, nameOf)
    .map(([, group]) => {
      const [first] = group;
      const isService = COLUMN[first.chargeKind] === 'services';
      return {
        kind: first.chargeKind,
        serviceId: isService ? first.serviceId : null,
        serviceName: isService ? first.serviceName : null,
        count: group.reduce((sum, row) => sum + signOf(row), 0),
        discount: sumsOf(group).discount,
        net: netOf(group),
      };
    })
    .sort((a, b) => b.net - a.net);
}

function byMethod(rows: ReceiptRow[]) {
  return groupBy(rows, (row) => row.method)
    .map(([method, group]) => ({
      method,
      count: new Set(group.map((row) => row.receiptId)).size,
      net: netOf(group),
    }))
    .sort((a, b) => b.net - a.net);
}

const DAY_MS = 86_400_000;
export const addDays = (day: string, days: number) =>
  new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
const endOfMonth = (day: string, months = 0) => {
  const [year, month] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month + months, 0)).toISOString().slice(0, 10);
};
/** The same day some months earlier, or the last day when that month is shorter. */
const monthBefore = (day: string) => {
  const end = endOfMonth(day, -1);
  const same = `${end.slice(0, 8)}${day.slice(8)}`;
  return same < end ? same : end;
};

/**
 * What to compare with: the same days of the month before, or as many days
 * right before. Today is not over, so it is compared with nothing.
 */
export function periodBefore(
  from: string,
  to: string,
  today: string,
): { from: string; to: string } | null {
  if (from === today) return null;
  const inOneMonth = from.endsWith('-01') && monthOf(from) === monthOf(to);
  if (inOneMonth && (to === endOfMonth(from) || to === today)) {
    return {
      from: monthBefore(from),
      to: to === endOfMonth(from) ? endOfMonth(from, -1) : monthBefore(to),
    };
  }
  const length = daysBetween(from, to) + 1;
  return { from: addDays(from, -length), to: addDays(from, -1) };
}

const MONTHLY_AFTER_DAYS = 61;

/** One bar for every day or month, also for those without a receipt. */
function chart(rows: ReceiptRow[], from: string, to: string) {
  const isMonthly = daysBetween(from, to) > MONTHLY_AFTER_DAYS;
  const keys: string[] = [];
  if (isMonthly) {
    for (
      let day = `${monthOf(from)}-01`;
      day <= to;
      day = addDays(endOfMonth(day), 1)
    ) {
      keys.push(monthOf(day));
    }
  } else {
    for (let day = from; day <= to; day = addDays(day, 1)) keys.push(day);
  }
  const groups = new Map(
    groupBy(rows, (row) => (isMonthly ? monthOf(row.day) : row.day)),
  );
  return {
    by: isMonthly ? ('month' as const) : ('day' as const),
    points: keys.map((key) => {
      const group = groups.get(key) ?? [];
      return { key, net: netOf(group), visits: visitsOf(group) };
    }),
  };
}

/** Every table adds up to `total`, and `total` to the receipts. */
export function buildReport(rows: ReceiptRow[], from: string, to: string) {
  return {
    from,
    to,
    total: { ...sumsOf(rows), lines: rows.length },
    chart: chart(rows, from, to),
    days: byKey(rows, (row) => row.day),
    months: byKey(rows, (row) => monthOf(row.day)),
    doctors: byDoctor(rows),
    services: byService(rows),
    methods: byMethod(rows),
  };
}

export type Report = ReturnType<typeof buildReport>;
