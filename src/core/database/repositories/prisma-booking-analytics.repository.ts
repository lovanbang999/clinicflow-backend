import { Injectable } from '@nestjs/common';
import { BookingStatus, Prisma } from '@prisma/client';
import { IBookingAnalyticsRepository } from '../interfaces/booking-analytics.repository.interface';
import { PrismaService } from '../prisma/prisma.service';
import { toDateColumn } from 'src/common/utils/date.util';
import { UnbilledOrdersInclude } from 'src/core/database/types/prisma-payload.types';

@Injectable()
export class PrismaBookingAnalyticsRepository implements IBookingAnalyticsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async countCheckInsForDateRange(gte: Date, lte?: Date): Promise<number> {
    return this.prisma.booking.count({
      where: {
        status: {
          in: [
            BookingStatus.CHECKED_IN,
            BookingStatus.IN_PROGRESS,
            BookingStatus.AWAITING_RESULTS,
            BookingStatus.COMPLETED,
          ],
        },
        checkedInAt: {
          gte,
          ...(lte ? { lte } : {}),
        },
      },
    });
  }

  async countActiveAppointmentsGroup(startDate: Date): Promise<number> {
    return this.prisma.booking.count({
      where: {
        bookingDate: { gte: toDateColumn(startDate) },
        status: {
          in: [
            BookingStatus.PENDING,
            BookingStatus.CONFIRMED,
            BookingStatus.CHECKED_IN,
          ],
        },
      },
    });
  }

  async getPatientStatsAndNextBooking(
    patientProfileId: string,
    today: Date,
  ): Promise<{
    stats: {
      upcomingBookings: number;
      completedBookings: number;
      waitingBookings: number;
      totalBookings: number;
    };
    nextBooking: any;
  }> {
    const [
      upcomingBookings,
      completedBookings,
      waitingBookings,
      totalBookings,
    ] = await Promise.all([
      this.prisma.booking.count({
        where: {
          patientProfileId,
          status: BookingStatus.CONFIRMED,
          bookingDate: { gte: toDateColumn(today) },
        },
      }),
      this.prisma.booking.count({
        where: { patientProfileId, status: BookingStatus.COMPLETED },
      }),
      this.prisma.booking.count({
        where: { patientProfileId, status: BookingStatus.CHECKED_IN },
      }),
      this.prisma.booking.count({ where: { patientProfileId } }),
    ]);

    const nextBooking = await this.prisma.booking.findFirst({
      where: {
        patientProfileId,
        status: BookingStatus.CONFIRMED,
        bookingDate: { gte: toDateColumn(today) },
      },
      include: {
        service: { select: { id: true, name: true } },
        doctor: { select: { id: true, fullName: true, avatar: true } },
      },
      orderBy: [
        { bookingDate: 'asc' },
        { startTime: { sort: 'asc', nulls: 'first' } },
      ],
    });

    return {
      stats: {
        upcomingBookings,
        completedBookings,
        waitingBookings,
        totalBookings,
      },
      nextBooking,
    };
  }

  async getReceptionistStats(
    today: Date,
    tomorrow: Date,
  ): Promise<{
    total: number;
    pending: number;
    confirmed: number;
    completed: number;
    cancelled: number;
  }> {
    const stats = await this.prisma.booking.groupBy({
      by: ['status'],
      where: {
        bookingDate: {
          gte: toDateColumn(today),
          lt: toDateColumn(tomorrow),
        },
      },
      _count: {
        _all: true,
      },
    });

    // Also the statuses without a card of their own, such as IN_PROGRESS
    const result = {
      total: stats.reduce((sum, s) => sum + s._count._all, 0),
      pending: 0,
      confirmed: 0,
      completed: 0,
      cancelled: 0,
    };

    stats.forEach((s) => {
      const statusKey = s.status.toLowerCase();
      if (statusKey in result) {
        result[statusKey as keyof typeof result] = s._count._all;
      }
    });

    return result;
  }

  async findBookingsWithInvoicesInDateRange(
    startDate: Date,
    endDate: Date,
  ): Promise<
    Prisma.BookingGetPayload<{
      include: {
        invoices: true;
      } & typeof UnbilledOrdersInclude;
    }>[]
  > {
    return this.prisma.booking.findMany({
      where: {
        bookingDate: {
          gte: toDateColumn(startDate),
          lt: toDateColumn(endDate),
        },
        status: {
          notIn: [BookingStatus.CANCELLED, BookingStatus.NO_SHOW],
        },
      },
      include: {
        invoices: true,
        ...UnbilledOrdersInclude,
      },
    });
  }

  async getDoctorBookingStats(
    doctorId: string,
    startOfToday: Date,
    endOfToday: Date,
  ): Promise<{
    patientsSeenToday: number;
    totalPatientsSeen: number;
    pendingActive: number;
  }> {
    const [patientsSeenToday, totalPatientsSeen, pendingActive] =
      await Promise.all([
        this.prisma.booking.count({
          where: {
            doctorId,
            bookingDate: {
              gte: toDateColumn(startOfToday),
              lt: toDateColumn(endOfToday),
            },
            status: 'COMPLETED',
          },
        }),
        this.prisma.booking.count({
          where: {
            doctorId,
            status: 'COMPLETED',
          },
        }),
        this.prisma.booking.count({
          where: {
            doctorId,
            bookingDate: {
              gte: toDateColumn(startOfToday),
              lt: toDateColumn(endOfToday),
            },
            status: 'CHECKED_IN',
          },
        }),
      ]);

    return {
      patientsSeenToday,
      totalPatientsSeen,
      pendingActive,
    };
  }

  async getBookingDashboardStats(params: {
    startOfToday: Date;
    startOfTomorrow: Date;
    startOfSameLastWeek: Date;
    startOfDayAfterLastWeek: Date;
    startOfMonth: Date;
    startOfLastMonth: Date;
  }): Promise<{
    patientsTodayCount: number;
    patientsLastWeekDayCount: number;
    activeAppointments: number;
    activeAppointmentsLastMonth: number;
  }> {
    const {
      startOfToday,
      startOfTomorrow,
      startOfSameLastWeek,
      startOfDayAfterLastWeek,
      startOfMonth,
      startOfLastMonth,
    } = params;

    const notCancelledOrNoShow = {
      notIn: [BookingStatus.CANCELLED, BookingStatus.NO_SHOW],
    };

    const activeStatuses = [
      BookingStatus.PENDING,
      BookingStatus.CONFIRMED,
      BookingStatus.CHECKED_IN,
      BookingStatus.IN_PROGRESS,
      BookingStatus.AWAITING_RESULTS,
    ];

    const [
      patientsToday,
      patientsLastWeekDay,
      activeAppointments,
      activeAppointmentsLastMonth,
    ] = await Promise.all([
      this.prisma.booking.findMany({
        where: {
          bookingDate: {
            gte: toDateColumn(startOfToday),
            lt: toDateColumn(startOfTomorrow),
          },
          status: notCancelledOrNoShow,
        },
        distinct: ['patientProfileId'],
        select: { patientProfileId: true },
      }),
      this.prisma.booking.findMany({
        where: {
          bookingDate: {
            gte: toDateColumn(startOfSameLastWeek),
            lt: toDateColumn(startOfDayAfterLastWeek),
          },
          status: notCancelledOrNoShow,
        },
        distinct: ['patientProfileId'],
        select: { patientProfileId: true },
      }),
      this.prisma.booking.count({
        where: {
          bookingDate: { gte: toDateColumn(startOfMonth) },
          status: { in: activeStatuses },
        },
      }),
      this.prisma.booking.count({
        where: {
          bookingDate: {
            gte: toDateColumn(startOfLastMonth),
            lt: toDateColumn(startOfMonth),
          },
          status: { in: activeStatuses },
        },
      }),
    ]);

    return {
      patientsTodayCount: patientsToday.length,
      patientsLastWeekDayCount: patientsLastWeekDay.length,
      activeAppointments,
      activeAppointmentsLastMonth,
    };
  }

  async getBookingCountBySource(
    gteDate: Date,
    lteDate?: Date,
  ): Promise<Array<{ source: string; count: number }>> {
    const rows = await this.prisma.booking.groupBy({
      by: ['source'],
      where: {
        createdAt: {
          gte: gteDate,
          ...(lteDate ? { lte: lteDate } : {}),
        },
      },
      _count: {
        _all: true,
      },
    });

    return rows.map((r) => ({
      source: r.source,
      count: r._count?._all ?? 0,
    }));
  }

  async getBookingCountByStatus(
    gteDate: Date,
    lteDate?: Date,
  ): Promise<Array<{ status: string; count: number }>> {
    const rows = await this.prisma.booking.groupBy({
      by: ['status'],
      where: {
        createdAt: {
          gte: gteDate,
          ...(lteDate ? { lte: lteDate } : {}),
        },
      },
      _count: {
        _all: true,
      },
    });

    return rows.map((r) => ({
      status: r.status,
      count: r._count?._all ?? 0,
    }));
  }
}
