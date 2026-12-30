import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { MessageCodes } from 'src/common/constants/message-codes.const';
import { ApiException } from 'src/common/exceptions/api.exception';
import {
  getClinicTimeString,
  getClinicTodayUtc,
  startOfClinicMonth,
  toDateColumn,
} from 'src/common/utils/date.util';
import {
  I_CLINICAL_REPOSITORY,
  IClinicalRepository,
} from 'src/core/database/interfaces/clinical.repository.interface';
import {
  I_FINANCE_ANALYTICS_REPOSITORY,
  IFinanceAnalyticsRepository,
} from 'src/core/database/interfaces/finance-analytics.repository.interface';
import {
  I_PROFILE_REPOSITORY,
  IProfileRepository,
} from 'src/core/database/interfaces/profile.repository.interface';
import {
  I_VISIT_ANALYTICS_REPOSITORY,
  IVisitAnalyticsRepository,
} from 'src/core/database/interfaces/visit-analytics.repository.interface';
import type { DoctorVisitFacts } from 'src/core/database/interfaces/visit-analytics.repository.interface';
import { instantsOf, periodAndBefore } from './utils/period.util';
import { countByMonth, rankDiagnoses } from './utils/ranking.util';

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
/** Monday first, by the number JavaScript gives the day. */
const WEEK = [
  { day: 'T2', dow: 1 },
  { day: 'T3', dow: 2 },
  { day: 'T4', dow: 3 },
  { day: 'T5', dow: 4 },
  { day: 'T6', dow: 5 },
  { day: 'T7', dow: 6 },
  { day: 'CN', dow: 0 },
];

const isFinished = ({ status }: Pick<DoctorVisitFacts, 'status'>) =>
  status === 'CLINICALLY_FINISHED' || status === 'CLOSED';

/** Average minutes, or null when nothing was measured. */
function averageMinutes(spans: readonly [Date | null, Date | null][]) {
  const minutes = spans.flatMap(([start, end]) =>
    start && end && end >= start
      ? [(end.getTime() - start.getTime()) / MINUTE_MS]
      : [],
  );
  return minutes.length
    ? Math.round(minutes.reduce((sum, m) => sum + m, 0) / minutes.length)
    : null;
}

const percent = (part: number, whole: number) =>
  whole ? Math.round((part / whole) * 100) : 0;
/** Growth in percent. Nothing before means nothing to compare with. */
const growth = (now: number, before: number) => percent(now - before, before);

@Injectable()
export class AnalyticsService {
  constructor(
    @Inject(I_PROFILE_REPOSITORY)
    private readonly profileRepository: IProfileRepository,
    @Inject(I_CLINICAL_REPOSITORY)
    private readonly clinicalRepository: IClinicalRepository,
    @Inject(I_FINANCE_ANALYTICS_REPOSITORY)
    private readonly financeAnalyticsRepository: IFinanceAnalyticsRepository,
    @Inject(I_VISIT_ANALYTICS_REPOSITORY)
    private readonly visits: IVisitAnalyticsRepository,
  ) {}

  // PATIENT ANALYTICS

  async getPatientVisitTrend(userId: string) {
    const profile = await this.getPatientProfile(userId);

    const now = new Date();
    const twelveMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 11, 1);

    const records =
      await this.clinicalRepository.findMedicalRecordsForVisitTrend({
        patientProfileId: profile.id,
        gte: twelveMonthsAgo,
      });

    return countByMonth(
      records.map((r) => r.createdAt),
      12,
      now,
    );
  }

  async getPatientTopDiseases(userId: string) {
    const profile = await this.getPatientProfile(userId);

    const records = await this.clinicalRepository.findDiagnosisRecords({
      patientProfileId: profile.id,
    });

    return rankDiagnoses(records);
  }

  async getPatientTotalSpending(userId: string) {
    const profile = await this.getPatientProfile(userId);

    const now = new Date();
    const startOfYear = new Date(now.getFullYear(), 0, 1);

    const [total, thisYear] = await Promise.all([
      this.financeAnalyticsRepository.getPatientRevenueStats(profile.id),
      this.financeAnalyticsRepository.getPatientRevenueStats(
        profile.id,
        startOfYear,
      ),
    ]);

    return {
      total,
      thisYear,
    };
  }

  // DOCTOR ANALYTICS

  async getDoctorTopDiagnoses(userId: string) {
    const records = await this.clinicalRepository.findDiagnosisRecords({
      doctorId: userId,
    });

    return rankDiagnoses(records);
  }

  /** How the visits and appointments of this month ended. */
  async getDoctorBookingStatusBreakdown(userId: string) {
    const { current } = periodAndBefore('month', new Date());
    const [visits, missed] = await Promise.all([
      this.visits.findDoctorVisits(userId, current),
      this.visits.countMissedBookings(userId, current),
    ]);

    return [
      { status: 'COMPLETED', count: visits.filter(isFinished).length },
      {
        status: 'LEFT_EARLY',
        count: visits.filter(({ status }) => status === 'LEFT_EARLY').length,
      },
      { status: 'CANCELLED', count: missed.cancelled },
      { status: 'NO_SHOW', count: missed.noShow },
    ];
  }

  async getDoctorPatientsPerMonth(userId: string) {
    const now = new Date();
    const visits = await this.visits.findDoctorVisits(userId, {
      from: toDateColumn(startOfClinicMonth(now, -5)),
    });
    return countByMonth(
      visits.map(({ visitDate }) => visitDate),
      6,
      getClinicTodayUtc(now),
    );
  }

  /** Summary stats with optional period filter (7d | month | 6m | year) */
  async getDoctorSummary(userId: string, period = 'month') {
    const { current, previous } = periodAndBefore(period, new Date());
    const [visits, before, missed, missedBefore, revenue, prevRevenue] =
      await Promise.all([
        this.visits.findDoctorVisits(userId, current),
        this.visits.findDoctorVisits(userId, previous),
        this.visits.countMissedBookings(userId, current),
        this.visits.countMissedBookings(userId, previous),
        this.visits.getDoctorRevenue(userId, ...instantsOf(current)),
        this.visits.getDoctorRevenue(userId, ...instantsOf(previous)),
      ]);

    const total = visits.length;
    const prevTotal = before.length;
    const completed = visits.filter(isFinished).length;
    const prevCompleted = before.filter(isFinished).length;
    const absentCancel = missed.cancelled + missed.noShow;
    const prevAbsentCancel = missedBefore.cancelled + missedBefore.noShow;

    // Without an appointment the patient walked in
    const sourceBreakdown = { online: 0, walkIn: 0, phone: 0 };
    for (const { booking } of visits) {
      if (!booking || booking.source === 'WALK_IN') sourceBreakdown.walkIn++;
      else if (booking.source === 'ONLINE') sourceBreakdown.online++;
      else sourceBreakdown.phone++;
    }

    return {
      total,
      prevTotal,
      deltaTotal: growth(total, prevTotal),
      completed,
      prevCompleted,
      deltaCompleted: growth(completed, prevCompleted),
      absentCancel,
      prevAbsentCancel,
      deltaAbsentCancel: growth(absentCancel, prevAbsentCancel),
      revenue,
      prevRevenue,
      deltaRevenue: growth(revenue, prevRevenue),
      sourceBreakdown,
      /** From the first look at the patient to the signature, tests included. */
      avgMinutes: averageMinutes(
        visits.map(({ seenAt, signedAt }) => [seenAt, signedAt]),
      ),
    };
  }

  /** The ten latest visits of this doctor */
  async getDoctorRecentPatients(userId: string) {
    return this.visits.findDoctorVisitRows(userId, {}, 10);
  }

  /** Today: everybody who arrived, and the appointments still expected or missed. */
  async getDoctorTodaySchedule(userId: string) {
    const today = getClinicTodayUtc();
    const [visits, bookings] = await Promise.all([
      this.visits.findDoctorVisitRows(userId, { from: today, to: today }),
      this.visits.findBookingsWithoutVisit(userId, today),
    ]);

    return [
      ...visits.map((visit) => ({
        id: visit.id,
        time: visit.booking?.startTime ?? getClinicTimeString(visit.arrivedAt),
        patientName: visit.patientProfile.fullName,
        visit: { status: visit.status, station: visit.station },
        booking: null,
      })),
      ...bookings.map((booking) => ({
        id: booking.id,
        time: booking.startTime,
        patientName: booking.patientProfile.fullName,
        visit: null,
        booking: {
          status: booking.status,
          serviceName: booking.service?.name ?? null,
        },
      })),
    ].sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''));
  }

  /**
   * Arrivals by hour and day of the week, over the last 12 weeks.
   * 24 rows (hours 0-23) of 7 numbers (Sun=0 … Sat=6).
   */
  async getDoctorHeatmap(userId: string) {
    const visits = await this.visits.findDoctorVisits(userId, {
      from: new Date(getClinicTodayUtc().getTime() - 84 * DAY_MS),
    });
    const matrix = Array.from({ length: 24 }, () => Array<number>(7).fill(0));
    for (const { visitDate, arrivedAt } of visits) {
      const hour = Number(getClinicTimeString(arrivedAt).slice(0, 2));
      matrix[hour][visitDate.getUTCDay()]++;
    }
    return matrix;
  }

  /**
   * Clinical figures of the last 6 months:
   *  1. avgWaitMinutes  – from arrival until the doctor takes the patient
   *  2. returnRate      – % patients with more than one visit to this doctor
   *  3. labOrderRate    – % medical records with a test
   *  4. icdUsageRate    – % medical records with an ICD-10 code
   *  5. newPatientRate  – % patients on their first visit to this doctor
   *  6. followUpRate    – % medical records with a follow-up date
   */
  async getDoctorClinicalKPIs(userId: string) {
    const since = startOfClinicMonth(new Date(), -5);
    const firstDay = toDateColumn(since);
    const [allVisits, records] = await Promise.all([
      this.visits.findDoctorVisits(userId),
      this.clinicalRepository.findMedicalRecordsForKPIs({
        doctorId: userId,
        gte: since,
      }),
    ]);

    const visits = allVisits.filter(({ visitDate }) => visitDate >= firstDay);
    const visitsOf = new Map<string, number>();
    for (const { patientProfileId } of allVisits) {
      visitsOf.set(patientProfileId, (visitsOf.get(patientProfileId) ?? 0) + 1);
    }
    const patients = [...new Set(visits.map((v) => v.patientProfileId))];
    const returned = patients.filter((id) => visitsOf.get(id)! > 1).length;

    const totalRecords = records.length;
    const share = (test: (record: (typeof records)[number]) => boolean) =>
      percent(records.filter(test).length, totalRecords);

    return {
      avgWaitMinutes: averageMinutes(
        visits.map(({ arrivedAt, seenAt }) => [arrivedAt, seenAt]),
      ),
      returnRate: percent(returned, patients.length),
      labOrderRate: share(({ labOrders }) => labOrders.length > 0),
      icdUsageRate: share(({ diagnosisCode }) => !!diagnosisCode),
      newPatientRate: percent(patients.length - returned, patients.length),
      followUpRate: share(({ followUpDate }) => !!followUpDate),
      meta: { totalVisits: visits.length, totalRecords, periodMonths: 6 },
    };
  }

  /** The five services this doctor ordered or did most, with a result */
  async getDoctorTopServices(userId: string) {
    return this.visits.findDoctorTopServices(userId, 5);
  }

  /** Visits on each day of this week */
  async getDoctorWeeklyBookings(userId: string) {
    const today = getClinicTodayUtc();
    const sinceMonday = (today.getUTCDay() + 6) % 7;
    const monday = new Date(today.getTime() - sinceMonday * DAY_MS);
    const visits = await this.visits.findDoctorVisits(userId, {
      from: monday,
      to: new Date(monday.getTime() + 6 * DAY_MS),
    });
    return WEEK.map(({ day, dow }) => ({
      day,
      count: visits.filter(({ visitDate }) => visitDate.getUTCDay() === dow)
        .length,
    }));
  }

  private async getPatientProfile(userId: string) {
    const profile =
      await this.profileRepository.findPatientProfileByUserId(userId);
    if (!profile) {
      throw new ApiException(
        MessageCodes.PATIENT_NOT_FOUND,
        'Patient profile not found',
        HttpStatus.NOT_FOUND,
      );
    }
    return profile;
  }
}
