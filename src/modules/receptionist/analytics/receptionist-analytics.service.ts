import { Inject, Injectable } from '@nestjs/common';
import { InvoiceStatus, Prisma } from '@prisma/client';
import {
  I_PROFILE_REPOSITORY,
  IProfileRepository,
} from 'src/core/database/interfaces/profile.repository.interface';

import {
  I_BOOKING_ANALYTICS_REPOSITORY,
  IBookingAnalyticsRepository,
} from 'src/core/database/interfaces/booking-analytics.repository.interface';
import {
  I_FINANCE_ANALYTICS_REPOSITORY,
  IFinanceAnalyticsRepository,
} from 'src/core/database/interfaces/finance-analytics.repository.interface';
import { DateRangeQueryDto } from 'src/modules/admin/analytics/dto/date-range.query.dto';
import { rankServicesByRevenue } from 'src/modules/analytics/utils/ranking.util';

@Injectable()
export class ReceptionistAnalyticsService {
  constructor(
    @Inject(I_FINANCE_ANALYTICS_REPOSITORY)
    private readonly financeAnalyticsRepository: IFinanceAnalyticsRepository,
    @Inject(I_BOOKING_ANALYTICS_REPOSITORY)
    private readonly bookingAnalyticsRepository: IBookingAnalyticsRepository,
    @Inject(I_PROFILE_REPOSITORY)
    private readonly profileRepository: IProfileRepository,
  ) {}

  async getOverview(query: DateRangeQueryDto) {
    const { from, to } = query;
    const now = new Date();
    const startOfDay = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    );

    const filterGte = from ? new Date(from) : startOfDay;
    const filterLte = to ? new Date(to) : undefined;

    const [
      totalRevenue,
      checkIns,
      newPatients,
      pendingInvoices,
      revenueByCategoryRaw,
    ] = (await Promise.all([
      // Total Paid Revenue in period
      this.financeAnalyticsRepository.getTotalPaidRevenue(filterGte, filterLte),
      // Successful Check-ins
      this.bookingAnalyticsRepository.countCheckInsForDateRange(
        filterGte,
        filterLte,
      ),
      // New Patients registered
      this.profileRepository.countPatientsByDateRange(filterGte, filterLte),
      // Pending/Draft Invoices
      this.financeAnalyticsRepository.countInvoicesByStatusAndDateRange(
        [InvoiceStatus.DRAFT, InvoiceStatus.OPEN, InvoiceStatus.ISSUED],
        filterGte,
        filterLte,
      ),
      // Revenue by category
      this.financeAnalyticsRepository.getRevenueByInvoiceType({
        gte: filterGte,
        lte: filterLte,
      }),
    ])) as [
      number,
      number,
      number,
      number,
      Array<{ invoiceType: string; _sum: { totalAmount: number | null } }>,
    ];

    const revenueByCategory = {
      CONSULTATION: 0,
      SERVICE: 0,
      PHARMACY: 0,
    };

    if (Array.isArray(revenueByCategoryRaw)) {
      revenueByCategoryRaw.forEach((row) => {
        if (row && row.invoiceType && row._sum?.totalAmount) {
          const type = row.invoiceType as keyof typeof revenueByCategory;
          if (type in revenueByCategory) {
            revenueByCategory[type] = Number(row._sum.totalAmount);
          }
        }
      });
    }

    return {
      totalRevenue,
      checkIns,
      newPatients,
      pendingInvoices,
      revenueByCategory,
    };
  }

  async getRevenueTrend(query: DateRangeQueryDto) {
    const { from, to } = query;
    const now = new Date();
    const weekAgo = new Date(now);
    weekAgo.setDate(now.getDate() - 6);
    weekAgo.setHours(0, 0, 0, 0);

    const filterGte = from ? new Date(from) : weekAgo;
    const filterLte = to ? new Date(to) : undefined;

    const paidInvoices =
      await this.financeAnalyticsRepository.findPaidInvoicesForAnalytics({
        gte: filterGte,
        lte: filterLte,
      });

    // Group by date
    const revenueByDate = new Map<string, number>();

    // Initialize dates in range
    const targetEnd = filterLte || now;
    const daysDiff = Math.ceil(
      (targetEnd.getTime() - filterGte.getTime()) / (1000 * 60 * 60 * 24),
    );

    for (let i = 0; i <= Math.min(daysDiff, 31); i++) {
      const d = new Date(filterGte);
      d.setDate(filterGte.getDate() + i);
      if (d > targetEnd) break;
      revenueByDate.set(d.toISOString().split('T')[0], 0);
    }

    paidInvoices.forEach((inv) => {
      if (inv.paidAt) {
        const key = inv.paidAt.toISOString().split('T')[0];
        if (revenueByDate.has(key)) {
          revenueByDate.set(
            key,
            revenueByDate.get(key)! + Number(inv.totalAmount),
          );
        }
      }
    });

    const chart = Array.from(revenueByDate.entries()).map(
      ([date, revenue]) => ({
        date,
        revenue,
      }),
    );

    return { chart };
  }

  async getOperationalStats(query: DateRangeQueryDto) {
    const { from, to } = query;
    const now = new Date();
    const startOfDay = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    );

    const filterGte = from ? new Date(from) : startOfDay;
    const filterLte = to ? new Date(to) : undefined;

    const [
      bookingSources,
      appointmentStatuses,
      paymentMethods,
      topServicesRaw,
    ] = (await Promise.all([
      // Booking Sources
      this.bookingAnalyticsRepository.getBookingCountBySource(
        filterGte,
        filterLte,
      ),
      // Appointment Statuses
      this.bookingAnalyticsRepository.getBookingCountByStatus(
        filterGte,
        filterLte,
      ),
      // Payment Methods
      this.financeAnalyticsRepository.groupByPaymentMethod(
        filterGte,
        filterLte,
      ),
      // Top Services (Revenue Based)
      this.financeAnalyticsRepository.findPaidInvoicesWithServiceInfo({
        gte: filterGte,
        lte: filterLte,
      }),
    ])) as [
      Array<{ source: string; count: number }>,
      Array<{ status: string; count: number }>,
      Array<{
        paymentMethod: string;
        _sum: { amountPaid: number };
        _count: { _all: number };
      }>,
      Array<{
        totalAmount: Prisma.Decimal | number;
        booking: {
          serviceId: string | null;
          service: { name: string } | null;
        } | null;
      }>,
    ];

    const topServices = rankServicesByRevenue(topServicesRaw, 5);

    return {
      bookingSources: bookingSources.map((s) => ({
        label: s.source,
        value: s.count,
      })),
      appointmentStatuses: appointmentStatuses.map((s) => ({
        label: s.status,
        value: s.count,
      })),
      paymentMethods: paymentMethods.map((p) => ({
        label: p.paymentMethod,
        value: p._sum.amountPaid,
        count: p._count._all,
      })),
      topServices,
    };
  }
}
