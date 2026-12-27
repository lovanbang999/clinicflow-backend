import { Prisma } from '@prisma/client';

type InvoiceWithService = {
  totalAmount: Prisma.Decimal | number;
  booking: {
    serviceId: string | null;
    service: { name: string } | null;
  } | null;
};

/** Services with the highest invoiced revenue. */
export function rankServicesByRevenue(
  invoices: readonly InvoiceWithService[],
  limit: number,
): { id: string; name: string; count: number; revenue: number }[] {
  const totals = new Map<
    string,
    { name: string; count: number; revenue: number }
  >();

  for (const { booking, totalAmount } of invoices) {
    if (!booking?.serviceId) continue;

    const current = totals.get(booking.serviceId);
    totals.set(booking.serviceId, {
      name: booking.service?.name ?? 'Chưa xác định',
      count: (current?.count ?? 0) + 1,
      revenue: (current?.revenue ?? 0) + Number(totalAmount),
    });
  }

  return Array.from(totals, ([id, total]) => ({ id, ...total }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, limit);
}

/** Most frequent diagnoses, grouped by ICD code when there is one. */
export function rankDiagnoses(
  records: readonly {
    diagnosisCode: string | null;
    diagnosisName: string | null;
  }[],
  limit = 5,
): { code: string | null; name: string; count: number }[] {
  const totals = new Map<
    string,
    { code: string | null; name: string; count: number }
  >();

  for (const { diagnosisCode, diagnosisName } of records) {
    const key = diagnosisCode || diagnosisName!;
    const current = totals.get(key);
    if (current) current.count++;
    else
      totals.set(key, { code: diagnosisCode, name: diagnosisName!, count: 1 });
  }

  return [...totals.values()].sort((a, b) => b.count - a.count).slice(0, limit);
}

/** Count dates per `yyyy-MM` for the last `months` months, empty months included. */
export function countByMonth(
  dates: readonly Date[],
  months: number,
  now: Date,
): { month: string; count: number }[] {
  const toKey = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const counts = new Map<string, number>();

  for (let i = months - 1; i >= 0; i--) {
    counts.set(toKey(new Date(now.getFullYear(), now.getMonth() - i, 1)), 0);
  }
  for (const date of dates) {
    const key = toKey(new Date(date));
    if (counts.has(key)) counts.set(key, counts.get(key)! + 1);
  }
  return Array.from(counts, ([month, count]) => ({ month, count }));
}
