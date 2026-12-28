import { Injectable } from '@nestjs/common';
import { Booking, BookingStatus, Prisma } from '@prisma/client';
import { IBookingAnalyticsRepository } from '../interfaces/booking-analytics.repository.interface';
import { PrismaService } from '../prisma/prisma.service';
import { toDateColumn } from 'src/common/utils/date.util';
import { UnbilledOrdersInclude } from 'src/core/database/types/prisma-payload.types';

@Injectable()
export class PrismaBookingAnalyticsRepository implements IBookingAnalyticsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async countBookingsByDateRange(gte?: Date, lte?: Date): Promise<number> {
    return this.prisma.booking.count({
      where: {
        ...(gte || lte
          ? {
              createdAt: {
                ...(gte ? { gte } : {}),
                ...(lte ? { lte } : {}),
              },
            }
          : {}),
      },
    });
  }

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

  async countBookingsByStatusAndDateRange(
    status: string | string[],
    gte?: Date,
    lte?: Date,
    dateField: 'createdAt' | 'bookingDate' | 'checkedInAt' = 'createdAt',
  ): Promise<number> {
    const statuses = Array.isArray(status)
      ? (status as BookingStatus[])
      : [status as BookingStatus];
    const dateQuery =
      gte || lte
        ? {
            gte,
            ...(lte ? { lte } : {}),
          }
        : undefined;

    return this.prisma.booking.count({
      where: {
        status: { in: statuses },
        ...(dateQuery ? { [dateField]: dateQuery } : {}),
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

  async getMostBookedServiceId(): Promise<{
    serviceId: string;
    count: number;
  } | null> {
    const topBooking = await this.prisma.booking.groupBy({
      by: ['serviceId'],
      where: { status: BookingStatus.COMPLETED },
      _count: { id: true },
      orderBy: { _count: { id: 'desc' } },
      take: 1,
    });

    if (topBooking.length > 0 && topBooking[0].serviceId) {
      return {
        serviceId: topBooking[0].serviceId,
        count: topBooking[0]._count?.id ?? 0,
      };
    }

    return null;
  }

  async getServiceBookingStats(serviceId: string): Promise<{
    totalBookings: number;
    completedBookings: number;
    cancelledBookings: number;
  }> {
    const [totalBookings, completedBookings, cancelledBookings] =
      await Promise.all([
        this.prisma.booking.count({ where: { serviceId } }),
        this.prisma.booking.count({
          where: { serviceId, status: BookingStatus.COMPLETED },
        }),
        this.prisma.booking.count({
          where: { serviceId, status: BookingStatus.CANCELLED },
        }),
      ]);

    return {
      totalBookings,
      completedBookings,
      cancelledBookings,
    };
  }

  findBookingsForTopDoctors(filter: {
    gte: Date;
    lte?: Date;
    bookingIds: string[];
  }): Promise<
    Array<{
      id: string;
      doctorId: string;
      doctor: {
        fullName: string;
        avatar: string | null;
        doctorProfile: { specialties: Prisma.JsonValue } | null;
      };
    }>
  > {
    return this.prisma.booking.findMany({
      where: { id: { in: filter.bookingIds } },
      select: {
        id: true,
        doctorId: true,
        doctor: {
          select: {
            fullName: true,
            avatar: true,
            doctorProfile: { select: { specialties: true } },
          },
        },
      },
    }) as unknown as Promise<
      Array<{
        id: string;
        doctorId: string;
        doctor: {
          fullName: string;
          avatar: string | null;
          doctorProfile: { specialties: Prisma.JsonValue } | null;
        };
      }>
    >;
  }

  findBookingsForDoctorAnalytics(filter: {
    doctorId: string;
    gte?: Date;
    lte?: Date;
    statuses?: string[];
    selectFields:
      | 'status_source'
      | 'status'
      | 'bookingDate'
      | 'patientProfileId';
  }): Promise<Partial<Booking>[]> {
    const where: Prisma.BookingWhereInput = { doctorId: filter.doctorId };

    if (filter.gte || filter.lte) {
      if (filter.selectFields === 'bookingDate') {
        where.bookingDate = {
          gte: filter.gte && toDateColumn(filter.gte),
          lte: filter.lte && toDateColumn(filter.lte),
        };
      } else {
        where.bookingDate = { gte: filter.gte && toDateColumn(filter.gte) };
      }
    }

    if (filter.statuses && filter.statuses.length > 0) {
      where.status = { in: filter.statuses as BookingStatus[] };
    }

    let select: Prisma.BookingSelect;
    switch (filter.selectFields) {
      case 'status_source':
        select = { status: true, source: true };
        break;
      case 'status':
        select = { status: true };
        break;
      case 'patientProfileId':
        select = { patientProfileId: true };
        break;
      default:
        select = { bookingDate: true };
    }

    return this.prisma.booking.findMany({
      where,
      select,
    }) as unknown as Promise<Partial<Booking>[]>;
  }

  findRecentBookingsForDoctor(
    userId: string,
    limit = 10,
  ): Promise<
    Prisma.BookingGetPayload<{
      select: {
        id: true;
        bookingDate: true;
        startTime: true;
        status: true;
        patientProfile: { select: { fullName: true; patientCode: true } };
        service: { select: { name: true } };
        medicalRecord: { select: { diagnosisName: true } };
      };
    }>[]
  > {
    return this.prisma.booking.findMany({
      where: {
        doctorId: userId,
        status: {
          in: [
            'COMPLETED',
            'IN_PROGRESS',
            'NO_SHOW',
            'CANCELLED',
          ] as BookingStatus[],
        },
      },
      select: {
        id: true,
        bookingDate: true,
        startTime: true,
        status: true,
        patientProfile: { select: { fullName: true, patientCode: true } },
        service: { select: { name: true } },
        medicalRecord: { select: { diagnosisName: true } },
      },
      orderBy: [
        { bookingDate: 'desc' },
        { startTime: { sort: 'desc', nulls: 'last' } },
      ],
      take: limit,
    });
  }

  findBookingsForHeatmap(filter: {
    doctorId: string;
    gte: Date;
    statuses: string[];
  }): Promise<Array<{ bookingDate: Date; startTime: string | null }>> {
    return this.prisma.booking.findMany({
      where: {
        doctorId: filter.doctorId,
        bookingDate: { gte: toDateColumn(filter.gte) },
        status: { in: filter.statuses as BookingStatus[] },
      },
      select: { bookingDate: true, startTime: true },
    }) as unknown as Promise<
      Array<{ bookingDate: Date; startTime: string | null }>
    >;
  }

  async findAllPatientIdsForDoctor(
    userId: string,
  ): Promise<Array<{ patientProfileId: string }>> {
    return this.prisma.booking.findMany({
      where: { doctorId: userId },
      select: { patientProfileId: true },
    });
  }

  findBookingsForClinicalKPIs(filter: {
    doctorId: string;
    gte: Date;
    statuses: string[];
  }): Promise<
    Array<{
      patientProfileId: string;
      queueRecord: { estimatedWaitMinutes: number | null } | null;
    }>
  > {
    return this.prisma.booking.findMany({
      where: {
        doctorId: filter.doctorId,
        bookingDate: { gte: toDateColumn(filter.gte) },
        status: { in: filter.statuses as BookingStatus[] },
      },
      select: {
        patientProfileId: true,
        queueRecord: { select: { estimatedWaitMinutes: true } },
      },
    }) as unknown as Promise<
      Array<{
        patientProfileId: string;
        queueRecord: { estimatedWaitMinutes: number | null } | null;
      }>
    >;
  }

  async countDoctorBookings(
    doctorId: string,
    filter?: { status?: string | string[]; gte?: Date; lte?: Date },
  ): Promise<number> {
    const statuses = filter?.status
      ? Array.isArray(filter.status)
        ? (filter.status as BookingStatus[])
        : [filter.status as BookingStatus]
      : undefined;

    const dateQuery =
      filter?.gte || filter?.lte
        ? {
            gte: filter.gte,
            ...(filter.lte ? { lte: filter.lte } : {}),
          }
        : undefined;

    return this.prisma.booking.count({
      where: {
        doctorId,
        ...(statuses ? { status: { in: statuses } } : {}),
        ...(dateQuery ? { createdAt: dateQuery } : {}),
      },
    });
  }

  findDoctorCompletedServices(
    doctorId: string,
  ): Promise<Array<{ service: { name: string } | null }>> {
    return this.prisma.booking.findMany({
      where: {
        doctorId,
        status: 'COMPLETED',
        serviceId: { not: null },
      },
      select: {
        service: {
          select: {
            name: true,
          },
        },
      },
    }) as unknown as Promise<Array<{ service: { name: string } | null }>>;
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

  async countTotalBookings(): Promise<number> {
    return this.prisma.booking.count();
  }
}
