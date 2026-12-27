import {
  countByMonth,
  rankDiagnoses,
  rankServicesByRevenue,
} from './ranking.util';

describe('ranking utils', () => {
  it('ranks services by revenue and skips invoices without a service', () => {
    const invoice = (serviceId: string | null, totalAmount: number) => ({
      totalAmount,
      booking: { serviceId, service: serviceId ? { name: serviceId } : null },
    });

    expect(
      rankServicesByRevenue(
        [
          invoice('a', 10),
          invoice('b', 50),
          invoice('a', 5),
          invoice(null, 99),
        ],
        5,
      ),
    ).toEqual([
      { id: 'b', name: 'b', count: 1, revenue: 50 },
      { id: 'a', name: 'a', count: 2, revenue: 15 },
    ]);
  });

  it('groups diagnoses by code, falling back to the name', () => {
    expect(
      rankDiagnoses([
        { diagnosisCode: null, diagnosisName: 'Cảm' },
        { diagnosisCode: 'J02', diagnosisName: 'Viêm họng' },
        { diagnosisCode: 'J02', diagnosisName: 'Viêm họng cấp' },
      ]),
    ).toEqual([
      { code: 'J02', name: 'Viêm họng', count: 2 },
      { code: null, name: 'Cảm', count: 1 },
    ]);
  });

  it('keeps empty months and ignores dates outside the window', () => {
    const dates = [
      new Date(2026, 1, 3),
      new Date(2026, 1, 20),
      new Date(2025, 5, 1),
    ];
    expect(countByMonth(dates, 3, new Date(2026, 2, 15))).toEqual([
      { month: '2026-01', count: 0 },
      { month: '2026-02', count: 2 },
      { month: '2026-03', count: 0 },
    ]);
  });
});
