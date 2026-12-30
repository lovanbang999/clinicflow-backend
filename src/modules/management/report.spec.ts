import { ReceiptRow, buildReport, periodBefore, sumsOf } from './report';

const row = (values: Partial<ReceiptRow>): ReceiptRow => ({
  receiptId: 'r1',
  day: '2026-12-01',
  visitId: 'v1',
  receiptKind: 'PAYMENT',
  method: 'CASH',
  chargeKind: 'CONSULTATION',
  serviceId: null,
  serviceName: null,
  doctorId: 'd1',
  doctorName: 'Binh',
  discount: 0,
  amount: 200_000,
  ...values,
});
const test = {
  chargeKind: 'SERVICE',
  serviceId: 's1',
  serviceName: 'Glucose',
} as const;
const medicine = {
  chargeKind: 'MEDICINE',
  doctorId: null,
  doctorName: null,
} as const;

const rows = [
  row({}),
  row({ ...test, amount: 90_000, discount: 10_000 }),
  row({ ...medicine, amount: 55_000 }),
  row({
    ...test,
    receiptId: 'r2',
    receiptKind: 'REFUND',
    day: '2027-01-03',
    amount: 90_000,
    discount: 10_000,
  }),
  row({
    receiptId: 'r3',
    visitId: 'v2',
    doctorId: 'd2',
    doctorName: 'An',
    method: 'CARD',
    day: '2027-01-03',
    amount: 300_000,
  }),
  row({
    receiptId: 'r3',
    visitId: 'v2',
    chargeKind: 'OTHER',
    doctorId: null,
    method: 'CARD',
    day: '2027-01-03',
    amount: 15_000,
  }),
];

describe('Revenue report', () => {
  const report = buildReport(rows, '2026-12-01', '2027-01-05');
  const receipts = 200_000 + 90_000 + 55_000 - 90_000 + 300_000 + 15_000;
  const total = (list: { net: number }[]) =>
    list.reduce((sum, { net }) => sum + net, 0);

  it('gives every table the total of the receipts', () => {
    expect(report.total.net).toBe(receipts);
    for (const table of [
      report.days,
      report.months,
      report.doctors,
      report.services,
      report.methods,
      report.chart.points,
    ]) {
      expect(total(table)).toBe(receipts);
    }
    const { consultation, services, medicine, other } = report.total;
    expect(consultation + services + medicine + other).toBe(receipts);
  });

  it('gives medicine a row of its own and no doctor', () => {
    expect(report.doctors.map((d) => [d.doctorId, d.without, d.net])).toEqual([
      ['d2', null, 300_000],
      ['d1', null, 200_000],
      [null, 'MEDICINE', 55_000],
      [null, 'OTHER', 15_000],
    ]);
  });

  it('takes a refund off the number of times and the discount', () => {
    const glucose = report.services.find((s) => s.serviceId === 's1');
    expect(glucose).toMatchObject({ count: 0, discount: 0, net: 0 });
    expect(report.total.refunded).toBe(90_000);
  });

  it('counts a visit once, and a visit with only a refund not at all', () => {
    expect(report.total.visits).toBe(2);
    expect(sumsOf([rows[3]]).visits).toBe(0);
  });

  it('draws a bar for every day, also an empty one', () => {
    expect(report.chart.by).toBe('day');
    expect(report.chart.points).toHaveLength(36);
    const long = buildReport(rows, '2026-10-15', '2027-01-05').chart;
    expect(long.by).toBe('month');
    expect(long.points.map((p) => p.key)).toEqual([
      '2026-10',
      '2026-11',
      '2026-12',
      '2027-01',
    ]);
  });

  it('adds up to nothing without receipts', () => {
    const empty = buildReport([], '2026-12-01', '2026-12-02');
    expect(empty.total.net).toBe(0);
    expect(empty.doctors).toEqual([]);
  });
});

describe('The period to compare with', () => {
  it.each([
    // This month so far: the same days of last month
    ['2026-12-01', '2026-12-30', '2026-12-30', '2026-11-01', '2026-11-30'],
    ['2026-12-01', '2026-12-12', '2026-12-12', '2026-11-01', '2026-11-12'],
    // February is shorter
    ['2026-03-01', '2026-03-30', '2026-03-30', '2026-02-01', '2026-02-28'],
    // A whole month: the whole month before
    ['2026-11-01', '2026-11-30', '2026-12-30', '2026-10-01', '2026-10-31'],
    // Any other: as many days right before
    ['2026-12-24', '2026-12-30', '2026-12-30', '2026-12-17', '2026-12-23'],
  ])('%s to %s on %s', (from, to, today, start, end) => {
    expect(periodBefore(from, to, today)).toEqual({ from: start, to: end });
  });

  it('is nothing for today, which is not over', () => {
    expect(periodBefore('2026-12-30', '2026-12-30', '2026-12-30')).toBeNull();
  });
});
