import { Inject, Injectable } from '@nestjs/common';
import { BookingStatus, UserRole } from '@prisma/client';
import {
  I_BOOKING_ANALYTICS_REPOSITORY,
  IBookingAnalyticsRepository,
} from 'src/core/database/interfaces/booking-analytics.repository.interface';
import {
  I_FINANCE_ANALYTICS_REPOSITORY,
  IFinanceAnalyticsRepository,
} from 'src/core/database/interfaces/finance-analytics.repository.interface';
import {
  I_PROFILE_REPOSITORY,
  IProfileRepository,
} from 'src/core/database/interfaces/profile.repository.interface';
import {
  I_STAFF_REPOSITORY,
  IStaffRepository,
} from 'src/core/database/interfaces/staff.repository.interface';
import {
  I_USER_REPOSITORY,
  IUserRepository,
} from 'src/core/database/interfaces/user.repository.interface';
import { DateRangeQueryDto } from '../analytics/dto/date-range.query.dto';
import { sumBy } from 'src/common/utils/collection.util';

@Injectable()
export class AdminDashboardService {
  constructor(
    @Inject(I_BOOKING_ANALYTICS_REPOSITORY)
    private readonly bookingAnalyticsRepository: IBookingAnalyticsRepository,
    @Inject(I_FINANCE_ANALYTICS_REPOSITORY)
    private readonly financeAnalyticsRepository: IFinanceAnalyticsRepository,
    @Inject(I_PROFILE_REPOSITORY)
    private readonly profileRepository: IProfileRepository,
    @Inject(I_USER_REPOSITORY) private readonly userRepository: IUserRepository,
    @Inject(I_STAFF_REPOSITORY)
    private readonly staffRepository: IStaffRepository,
  ) {}

  async getDashboardOverview(query: DateRangeQueryDto) {
    const { from, to } = query;
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);

    const filterGte = from ? new Date(from) : undefined;
    const filterLte = to ? new Date(to) : undefined;
    const periodGte = filterGte || startOfMonth;

    const [
      totalPatients,
      totalDoctors,
      totalBookings,
      periodPatients,
      comparisonPatients,
      currentPeriodInvoices,
      allPaid,
    ] = await Promise.all([
      this.profileRepository.countTotalPatients(),
      this.staffRepository.countActiveDoctors(),
      this.bookingAnalyticsRepository.countTotalBookings(),
      this.profileRepository.countPatientsByDateRange(periodGte, filterLte),
      !from
        ? this.profileRepository.countPatientsByDateRange(
            startOfLastMonth,
            new Date(startOfMonth.getTime() - 1),
          )
        : Promise.resolve(0),
      this.financeAnalyticsRepository.findPaidInvoicesForAnalytics({
        gte: periodGte,
        lte: filterLte,
      }),
      this.financeAnalyticsRepository.findPaidInvoicesForAnalytics({}),
    ]);

    const totalRevenue = sumBy(allPaid, (inv) => inv.totalAmount);

    const periodRevenue = sumBy(
      currentPeriodInvoices,
      (inv) => inv.totalAmount,
    );

    const periodBookings =
      await this.bookingAnalyticsRepository.countBookingsByDateRange(
        periodGte,
        filterLte,
      );

    let revenueGrowthPct = 0;
    let lastMonthRevenue = 0;
    let lastMonthBookings = 0;

    if (!from) {
      const [lmRev, lmBookings] = await Promise.all([
        Promise.resolve(
          allPaid
            .filter(
              (inv) =>
                inv.paidAt &&
                inv.paidAt >= startOfLastMonth &&
                inv.paidAt < startOfMonth,
            )
            .reduce((sum, inv) => sum + Number(inv.totalAmount), 0),
        ),
        this.bookingAnalyticsRepository.countBookingsByDateRange(
          startOfLastMonth,
          new Date(startOfMonth.getTime() - 1),
        ),
      ]);

      lastMonthRevenue = lmRev;
      lastMonthBookings = lmBookings;

      revenueGrowthPct =
        lastMonthRevenue > 0
          ? Math.round(
              ((periodRevenue - lastMonthRevenue) / lastMonthRevenue) * 100,
            )
          : 0;
    }

    return {
      totalUsers: totalPatients,
      totalDoctors,
      totalBookings,
      totalRevenue,
      trends: {
        newPatientsThisMonth: periodPatients,
        newPatientsLastMonth: comparisonPatients,
        newBookingsThisMonth: periodBookings,
        newBookingsLastMonth: from ? 0 : lastMonthBookings,
        currentMonthRevenue: periodRevenue,
        lastMonthRevenue,
        revenueGrowthPct,
      },
    };
  }

  // GET /admin/dashboard/monthly-stats?month=YYYY-MM
  // Panel: bookingCount, newPatients, successRate, revenue
  async getMonthlyStats(month?: string) {
    let year: number, monthIndex: number;
    if (month) {
      const [y, m] = month.split('-').map(Number);
      year = y;
      monthIndex = m - 1;
    } else {
      const now = new Date();
      year = now.getFullYear();
      monthIndex = now.getMonth();
    }

    const start = new Date(year, monthIndex, 1);
    const end = new Date(year, monthIndex + 1, 0, 23, 59, 59);

    const [bookingCount, completedCount, newPatients, paidInvoices] =
      await Promise.all([
        this.bookingAnalyticsRepository.countBookingsByDateRange(start, end),
        this.bookingAnalyticsRepository.countBookingsByStatusAndDateRange(
          BookingStatus.COMPLETED,
          start,
          end,
        ),
        this.userRepository.countUsersByRoleAndDateRange(
          UserRole.PATIENT,
          start,
          end,
        ),
        this.financeAnalyticsRepository.findPaidInvoicesForAnalytics({
          gte: start,
          lte: end,
        }),
      ]);

    const revenue = sumBy(paidInvoices, (inv) => inv.totalAmount);

    const successRate =
      bookingCount > 0 ? Math.round((completedCount / bookingCount) * 100) : 0;

    return {
      month: `${year}-${String(monthIndex + 1).padStart(2, '0')}`,
      bookingCount,
      newPatients,
      successRate,
      revenue,
    };
  }
}
