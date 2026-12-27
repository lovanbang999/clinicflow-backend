import { Injectable } from '@nestjs/common';
import { Invoice, InvoiceStatus, Prisma } from '@prisma/client';
import { IFinanceAnalyticsRepository } from '../interfaces/finance-analytics.repository.interface';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class PrismaFinanceAnalyticsRepository implements IFinanceAnalyticsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findInvoicesInDateRange(
    startDate: Date,
    endDate: Date,
  ): Promise<Invoice[]> {
    return this.prisma.invoice.findMany({
      where: {
        createdAt: {
          gte: startDate,
          lt: endDate,
        },
      },
    });
  }

  async findPaidInvoicesForAnalytics(filter: {
    gte?: Date;
    lte?: Date;
  }): Promise<
    Array<{
      totalAmount: Prisma.Decimal | number;
      paidAt: Date | null;
      doctorId: string | null;
    }>
  > {
    return this.prisma.invoice
      .findMany({
        where: {
          status: 'PAID',
          ...(filter.gte || filter.lte
            ? { paidAt: { gte: filter.gte, lte: filter.lte } }
            : {}),
        },
        select: {
          totalAmount: true,
          paidAt: true,
          booking: { select: { doctorId: true } },
        },
      })
      .then((rows) =>
        rows.map((r) => ({
          totalAmount: r.totalAmount,
          paidAt: r.paidAt,
          doctorId: r.booking?.doctorId ?? null,
        })),
      );
  }

  async getRevenueByInvoiceType(filter: {
    gte?: Date;
    lte?: Date;
  }): Promise<
    Array<{ invoiceType: string; _sum: { totalAmount: number | null } }>
  > {
    const rows = await this.prisma.invoice.groupBy({
      by: ['invoiceType'],
      where: {
        status: 'PAID',
        ...(filter.gte || filter.lte
          ? { paidAt: { gte: filter.gte, lte: filter.lte } }
          : {}),
      },
      _sum: { totalAmount: true },
    } as never);

    return rows as Array<{
      invoiceType: string;
      _sum: { totalAmount: number | null };
    }>;
  }

  async findPaidInvoicesWithServiceInfo(filter: {
    gte?: Date;
    lte?: Date;
  }): Promise<
    Array<{
      totalAmount: Prisma.Decimal | number;
      booking: {
        serviceId: string | null;
        service: { name: string } | null;
      } | null;
    }>
  > {
    return (await this.prisma.invoice.findMany({
      where: {
        status: 'PAID',
        ...(filter.gte || filter.lte
          ? { paidAt: { gte: filter.gte, lte: filter.lte } }
          : {}),
      },
      include: {
        booking: {
          select: {
            serviceId: true,
            service: { select: { name: true } },
          },
        },
      },
    })) as unknown as Array<{
      totalAmount: Prisma.Decimal | number;
      booking: {
        serviceId: string | null;
        service: { name: string } | null;
      } | null;
    }>;
  }

  async getPatientRevenueStats(
    patientProfileId: string,
    gte?: Date,
  ): Promise<number> {
    const agg = await this.prisma.invoice.aggregate({
      where: {
        patientProfileId,
        status: 'PAID',
        ...(gte ? { paidAt: { gte } } : {}),
      },
      _sum: {
        totalAmount: true,
      },
    });
    return Number(agg._sum?.totalAmount ?? 0);
  }

  async getDoctorConsultationRevenue(
    doctorId: string,
    gteDate: Date,
    lteDate?: Date,
  ): Promise<number> {
    const agg = await this.prisma.invoice.aggregate({
      where: {
        booking: { doctorId },
        status: 'PAID',
        invoiceType: 'CONSULTATION',
        paidAt: {
          gte: gteDate,
          ...(lteDate ? { lte: lteDate } : {}),
        },
      },
      _sum: {
        totalAmount: true,
      },
    });
    return Number(agg._sum?.totalAmount ?? 0);
  }

  async getTotalPaidRevenue(gteDate: Date, lteDate?: Date): Promise<number> {
    const agg = await this.prisma.invoice.aggregate({
      where: {
        status: 'PAID',
        paidAt: {
          gte: gteDate,
          ...(lteDate ? { lte: lteDate } : {}),
        },
      },
      _sum: {
        totalAmount: true,
      },
    });
    return Number(agg._sum?.totalAmount ?? 0);
  }

  async countInvoicesByStatusAndDateRange(
    statuses: InvoiceStatus[],
    gteDate: Date,
    lteDate?: Date,
  ): Promise<number> {
    return this.prisma.invoice.count({
      where: {
        status: { in: statuses },
        createdAt: {
          gte: gteDate,
          ...(lteDate ? { lte: lteDate } : {}),
        },
      },
    });
  }

  async groupByPaymentMethod(
    gteDate: Date,
    lteDate?: Date,
  ): Promise<
    Array<{
      paymentMethod: string;
      _sum: { amountPaid: number };
      _count: { _all: number };
    }>
  > {
    const rows = await this.prisma.payment.groupBy({
      by: ['paymentMethod'],
      where: {
        createdAt: {
          gte: gteDate,
          ...(lteDate ? { lte: lteDate } : {}),
        },
      },
      _sum: {
        amountPaid: true,
      },
      _count: {
        _all: true,
      },
    });

    return rows.map((r) => ({
      paymentMethod: r.paymentMethod,
      _sum: { amountPaid: Number(r._sum?.amountPaid ?? 0) },
      _count: { _all: r._count?._all ?? 0 },
    }));
  }
}
