import { HttpStatus } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { ApiException } from 'src/common/exceptions/api.exception';
import { I_CLINICAL_REPOSITORY } from 'src/core/database/interfaces/clinical.repository.interface';
import { I_FINANCE_ANALYTICS_REPOSITORY } from 'src/core/database/interfaces/finance-analytics.repository.interface';
import { I_PROFILE_REPOSITORY } from 'src/core/database/interfaces/profile.repository.interface';
import { I_VISIT_ANALYTICS_REPOSITORY } from 'src/core/database/interfaces/visit-analytics.repository.interface';
import { AnalyticsService } from './analytics.service';
import { instantsOf, periodAndBefore } from './utils/period.util';

/** A Wednesday, 09:30 in the clinic. */
const NOW = new Date('2026-12-30T02:30:00Z');
const at = (day: string, time: string) => new Date(`${day}T${time}:00+07:00`);
const visitOn = (day: string, more: object = {}) => ({
  patientProfileId: 'p-1',
  visitDate: new Date(day),
  status: 'CLOSED',
  arrivedAt: at(day, '08:00'),
  seenAt: at(day, '08:10'),
  signedAt: at(day, '08:30'),
  booking: null,
  ...more,
});

describe('AnalyticsService', () => {
  let service: AnalyticsService;
  let profileRepositoryMock: Record<string, jest.Mock>;
  let clinicalRepositoryMock: Record<string, jest.Mock>;
  let financeRepositoryMock: Record<string, jest.Mock>;
  let visits: Record<string, jest.Mock>;

  beforeEach(async () => {
    jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate'] });
    profileRepositoryMock = {
      findPatientProfileByUserId: jest.fn(),
    };
    clinicalRepositoryMock = {
      findMedicalRecordsForVisitTrend: jest.fn(),
      findDiagnosisRecords: jest.fn(),
      findMedicalRecordsForKPIs: jest.fn(),
    };
    financeRepositoryMock = {
      getPatientRevenueStats: jest.fn(),
    };
    visits = {
      findDoctorVisits: jest.fn().mockResolvedValue([]),
      findDoctorVisitRows: jest.fn().mockResolvedValue([]),
      findBookingsWithoutVisit: jest.fn().mockResolvedValue([]),
      countMissedBookings: jest
        .fn()
        .mockResolvedValue({ cancelled: 0, noShow: 0 }),
      findDoctorTopServices: jest.fn(),
      getDoctorRevenue: jest.fn().mockResolvedValue(0),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AnalyticsService,
        { provide: I_PROFILE_REPOSITORY, useValue: profileRepositoryMock },
        { provide: I_CLINICAL_REPOSITORY, useValue: clinicalRepositoryMock },
        {
          provide: I_FINANCE_ANALYTICS_REPOSITORY,
          useValue: financeRepositoryMock,
        },
        { provide: I_VISIT_ANALYTICS_REPOSITORY, useValue: visits },
      ],
    }).compile();

    service = module.get<AnalyticsService>(AnalyticsService);
  });

  afterEach(() => jest.useRealTimers());

  describe('patient visit trend', () => {
    it('should throw exception if patient profile is not found', async () => {
      profileRepositoryMock.findPatientProfileByUserId.mockResolvedValue(null);

      await expect(service.getPatientVisitTrend('usr-1')).rejects.toThrow(
        new ApiException(
          'PATIENT.NOT_FOUND',
          'Patient profile not found',
          HttpStatus.NOT_FOUND,
        ),
      );
    });

    it('should map medical records into a 12-month trend bucket', async () => {
      profileRepositoryMock.findPatientProfileByUserId.mockResolvedValue({
        id: 'p-1',
      });
      const now = new Date();
      // One record from today, one from 2 months ago
      const twoMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 2, 15);
      clinicalRepositoryMock.findMedicalRecordsForVisitTrend.mockResolvedValue([
        { createdAt: now },
        { createdAt: twoMonthsAgo },
      ]);

      const trend = await service.getPatientVisitTrend('usr-1');

      expect(trend.length).toBe(12);
      const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const prev2MonthKey = `${twoMonthsAgo.getFullYear()}-${String(twoMonthsAgo.getMonth() + 1).padStart(2, '0')}`;

      const currentBucket = trend.find((t) => t.month === currentMonthKey);
      const prev2Bucket = trend.find((t) => t.month === prev2MonthKey);

      expect(currentBucket?.count).toBe(1);
      expect(prev2Bucket?.count).toBe(1);
    });
  });

  describe('patient top diseases', () => {
    it('should throw if patient profile is not found', async () => {
      profileRepositoryMock.findPatientProfileByUserId.mockResolvedValue(null);
      await expect(service.getPatientTopDiseases('usr-1')).rejects.toThrow(
        ApiException,
      );
    });

    it('should aggregate diagnosis codes and names sorted by frequency', async () => {
      profileRepositoryMock.findPatientProfileByUserId.mockResolvedValue({
        id: 'p-1',
      });
      clinicalRepositoryMock.findDiagnosisRecords.mockResolvedValue([
        { diagnosisCode: 'A09', diagnosisName: 'Gastroenteritis' },
        { diagnosisCode: 'A09', diagnosisName: 'Gastroenteritis' },
        { diagnosisCode: 'J00', diagnosisName: 'Common Cold' },
      ]);

      const result = await service.getPatientTopDiseases('usr-1');

      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({
        code: 'A09',
        name: 'Gastroenteritis',
        count: 2,
      });
      expect(result[1]).toEqual({ code: 'J00', name: 'Common Cold', count: 1 });
    });
  });

  describe('patient total spending', () => {
    it('should throw if patient profile is not found', async () => {
      profileRepositoryMock.findPatientProfileByUserId.mockResolvedValue(null);
      await expect(service.getPatientTotalSpending('usr-1')).rejects.toThrow(
        ApiException,
      );
    });

    it('should return total spending and this year spending', async () => {
      profileRepositoryMock.findPatientProfileByUserId.mockResolvedValue({
        id: 'p-1',
      });
      financeRepositoryMock.getPatientRevenueStats.mockImplementation(
        (patientId: string, fromDate?: Date) => {
          return Promise.resolve(fromDate ? 500000 : 1500000);
        },
      );

      const result = await service.getPatientTotalSpending('usr-1');

      expect(result.total).toBe(1500000);
      expect(result.thisYear).toBe(500000);
    });
  });

  describe('doctor top diagnoses', () => {
    it('should return top diagnoses sorted by frequency', async () => {
      clinicalRepositoryMock.findDiagnosisRecords.mockResolvedValue([
        { diagnosisCode: 'I10', diagnosisName: 'Hypertension' },
        { diagnosisCode: 'I10', diagnosisName: 'Hypertension' },
        { diagnosisCode: 'E11', diagnosisName: 'Diabetes Type 2' },
      ]);

      const result = await service.getDoctorTopDiagnoses('doc-1');

      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({
        code: 'I10',
        name: 'Hypertension',
        count: 2,
      });
      expect(result[1]).toEqual({
        code: 'E11',
        name: 'Diabetes Type 2',
        count: 1,
      });
    });
  });

  it('says how the visits and appointments of this month ended', async () => {
    visits.findDoctorVisits.mockResolvedValue([
      visitOn('2026-12-02'),
      visitOn('2026-12-30', { status: 'CLINICALLY_FINISHED' }),
      visitOn('2026-12-30', { status: 'LEFT_EARLY' }),
      visitOn('2026-12-30', { status: 'OPEN' }),
    ]);
    visits.countMissedBookings.mockResolvedValue({ cancelled: 2, noShow: 1 });

    expect(await service.getDoctorBookingStatusBreakdown('doc-1')).toEqual([
      { status: 'COMPLETED', count: 2 },
      { status: 'LEFT_EARLY', count: 1 },
      { status: 'CANCELLED', count: 2 },
      { status: 'NO_SHOW', count: 1 },
    ]);
    expect(visits.findDoctorVisits).toHaveBeenCalledWith('doc-1', {
      from: new Date('2026-12-01'),
      to: new Date('2026-12-30'),
    });
  });

  it('counts visits per month, empty months too', async () => {
    visits.findDoctorVisits.mockResolvedValue([
      visitOn('2026-12-01'),
      visitOn('2026-09-30'),
    ]);
    const months = await service.getDoctorPatientsPerMonth('doc-1');
    expect(months.map(({ month, count }) => [month, count])).toEqual([
      ['2026-07', 0],
      ['2026-08', 0],
      ['2026-09', 1],
      ['2026-10', 0],
      ['2026-11', 0],
      ['2026-12', 1],
    ]);
  });

  it('sums up a period and compares it with the one before', async () => {
    visits.findDoctorVisits
      .mockResolvedValueOnce([
        visitOn('2026-12-02'),
        visitOn('2026-12-03', { booking: { source: 'ONLINE' } }),
        visitOn('2026-12-04', {
          booking: { source: 'RECEPTIONIST' },
          signedAt: at('2026-12-04', '08:50'),
        }),
        visitOn('2026-12-30', {
          status: 'OPEN',
          signedAt: null,
          booking: { source: 'WALK_IN' },
        }),
      ])
      .mockResolvedValueOnce([visitOn('2026-11-02'), visitOn('2026-11-03')]);
    visits.countMissedBookings
      .mockResolvedValueOnce({ cancelled: 1, noShow: 2 })
      .mockResolvedValueOnce({ cancelled: 0, noShow: 0 });
    visits.getDoctorRevenue
      .mockResolvedValueOnce(1000)
      .mockResolvedValueOnce(500);

    expect(await service.getDoctorSummary('doc-1')).toEqual({
      total: 4,
      prevTotal: 2,
      deltaTotal: 100,
      completed: 3,
      prevCompleted: 2,
      deltaCompleted: 50,
      absentCancel: 3,
      prevAbsentCancel: 0,
      deltaAbsentCancel: 0,
      revenue: 1000,
      prevRevenue: 500,
      deltaRevenue: 100,
      sourceBreakdown: { online: 1, walkIn: 2, phone: 1 },
      avgMinutes: 27, // (20 + 20 + 40) / 3
    });
    expect(visits.getDoctorRevenue).toHaveBeenNthCalledWith(
      1,
      'doc-1',
      at('2026-12-01', '00:00'),
      at('2026-12-31', '00:00'),
    );
  });

  it('has no average when nothing was measured', async () => {
    const summary = await service.getDoctorSummary('doc-1');
    expect(summary.avgMinutes).toBeNull();
    expect((await noRecords()).avgWaitMinutes).toBeNull();
  });

  it.each([
    ['7d', '2026-12-24', '2026-12-17', '2026-12-23'],
    ['month', '2026-12-01', '2026-11-01', '2026-11-30'],
    ['6m', '2026-07-01', '2026-01-01', '2026-06-30'],
    ['year', '2026-01-01', '2025-01-01', '2025-12-31'],
  ])('period %s starts on %s', (period, from, prevFrom, prevTo) => {
    expect(periodAndBefore(period, NOW)).toEqual({
      current: { from: new Date(from), to: new Date('2026-12-30') },
      previous: { from: new Date(prevFrom), to: new Date(prevTo) },
    });
  });

  it('starts a day at midnight in the clinic, not in UTC', () => {
    // 01:00 on 1 January in Vietnam, still December in UTC
    const { current } = periodAndBefore(
      'month',
      new Date('2026-12-31T18:00:00Z'),
    );
    expect(instantsOf(current)).toEqual([
      at('2027-01-01', '00:00'),
      at('2027-01-02', '00:00'),
    ]);
  });

  it('shows today: who came and who is still expected, by time', async () => {
    const row = { patientProfile: { fullName: 'A' }, station: 'WITH_DOCTOR' };
    visits.findDoctorVisitRows.mockResolvedValue([
      { ...visitOn('2026-12-30'), ...row, id: 'walk-in' },
      {
        ...visitOn('2026-12-30', { booking: { startTime: '07:30' } }),
        ...row,
        id: 'arrived',
      },
    ]);
    visits.findBookingsWithoutVisit.mockResolvedValue([
      {
        id: 'expected',
        startTime: '07:45',
        status: 'CONFIRMED',
        patientProfile: { fullName: 'B' },
        service: null,
      },
    ]);
    const rows = await service.getDoctorTodaySchedule('doc-1');
    expect(rows.map(({ id, time }) => [id, time])).toEqual([
      ['arrived', '07:30'],
      ['expected', '07:45'],
      ['walk-in', '08:00'],
    ]);
  });

  it('puts arrivals in the hour and weekday of the clinic', async () => {
    visits.findDoctorVisits.mockResolvedValue([
      // A Sunday: 06:15 in the clinic is still Saturday in UTC
      visitOn('2026-12-27', { arrivedAt: at('2026-12-27', '06:15') }),
      visitOn('2026-12-28', { arrivedAt: at('2026-12-28', '14:59') }),
    ]);
    const matrix = await service.getDoctorHeatmap('doc-1');
    expect(matrix).toHaveLength(24);
    expect(matrix[6][0]).toBe(1);
    expect(matrix[14][1]).toBe(1);
    expect(matrix.flat().reduce((sum, n) => sum + n, 0)).toBe(2);
  });

  const noRecords = () => {
    clinicalRepositoryMock.findMedicalRecordsForKPIs.mockResolvedValue([]);
    return service.getDoctorClinicalKPIs('doc-1');
  };

  it('measures waiting, returning patients and complete records', async () => {
    visits.findDoctorVisits.mockResolvedValue([
      // Before the 6 months, but it makes p-1 a returning patient
      visitOn('2026-01-05'),
      visitOn('2026-12-01'),
      visitOn('2026-12-02', {
        patientProfileId: 'p-2',
        seenAt: at('2026-12-02', '08:30'),
      }),
      visitOn('2026-12-03', { patientProfileId: 'p-2', seenAt: null }),
      visitOn('2026-12-03', { patientProfileId: 'p-3', seenAt: null }),
    ]);
    clinicalRepositoryMock.findMedicalRecordsForKPIs.mockResolvedValue([
      { diagnosisCode: 'A09', followUpDate: new Date(), labOrders: [1] },
      { diagnosisCode: null, followUpDate: null, labOrders: [] },
    ]);
    expect(await service.getDoctorClinicalKPIs('doc-1')).toEqual({
      avgWaitMinutes: 20, // (10 + 30) / 2
      returnRate: 67,
      newPatientRate: 33,
      labOrderRate: 50,
      icdUsageRate: 50,
      followUpRate: 50,
      meta: { totalVisits: 4, totalRecords: 2, periodMonths: 6 },
    });
  });

  it('counts this week from Monday', async () => {
    visits.findDoctorVisits.mockResolvedValue([
      visitOn('2026-12-28'),
      visitOn('2026-12-28'),
      visitOn('2026-12-30'),
    ]);
    const week = await service.getDoctorWeeklyBookings('doc-1');
    expect(week.map(({ count }) => count)).toEqual([2, 0, 1, 0, 0, 0, 0]);
    expect(visits.findDoctorVisits).toHaveBeenCalledWith('doc-1', {
      from: new Date('2026-12-28'),
      to: new Date('2027-01-03'),
    });
  });
});
