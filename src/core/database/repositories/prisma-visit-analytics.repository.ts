import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { getSkip } from 'src/common/utils/pagination.util';
import { matchesSearch } from 'src/common/utils/search-text.util';
import {
  DOCTOR_BOOKING_ROW,
  DOCTOR_PATIENT,
  DOCTOR_VISIT_FACTS,
  DOCTOR_VISIT_ROW,
} from '../interfaces/visit-analytics.repository.interface';
import type {
  DayRange,
  IVisitAnalyticsRepository,
} from '../interfaces/visit-analytics.repository.interface';
import { PrismaService } from '../prisma/prisma.service';

const between = ({ from, to }: DayRange) => ({ gte: from, lte: to });

@Injectable()
export class PrismaVisitAnalyticsRepository implements IVisitAnalyticsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findDoctorVisits(doctorId: string, range: DayRange = {}) {
    return this.prisma.visit.findMany({
      where: { doctorId, visitDate: between(range) },
      select: DOCTOR_VISIT_FACTS,
    });
  }

  findDoctorVisitRows(doctorId: string, range: DayRange = {}, limit?: number) {
    return this.prisma.visit.findMany({
      where: { doctorId, visitDate: between(range) },
      select: DOCTOR_VISIT_ROW,
      orderBy: { arrivedAt: 'desc' },
      take: limit,
    });
  }

  findBookingsWithoutVisit(doctorId: string, day: Date) {
    return this.prisma.booking.findMany({
      where: { doctorId, bookingDate: day, visit: { is: null } },
      select: DOCTOR_BOOKING_ROW,
    });
  }

  async countMissedBookings(doctorId: string, range: DayRange) {
    const groups = await this.prisma.booking.groupBy({
      by: ['status'],
      where: {
        doctorId,
        bookingDate: between(range),
        status: { in: ['CANCELLED', 'NO_SHOW'] },
        // Arrived and left again is a visit
        visit: { is: null },
      },
      _count: true,
    });
    const count = (status: string) =>
      groups.find((group) => group.status === status)?._count ?? 0;
    return { cancelled: count('CANCELLED'), noShow: count('NO_SHOW') };
  }

  async findDoctorTopServices(doctorId: string, limit: number) {
    const groups = await this.prisma.visitServiceOrder.groupBy({
      by: ['serviceName'],
      where: {
        OR: [{ orderedBy: doctorId }, { performedBy: doctorId }],
        progress: { in: ['APPROVED', 'SEEN'] },
      },
      _count: { id: true },
      orderBy: [{ _count: { id: 'desc' } }, { serviceName: 'asc' }],
      take: limit,
    });
    return groups.map(({ serviceName, _count }) => ({
      name: serviceName,
      count: _count.id,
    }));
  }

  /** The same rule as the owner's report: a test belongs to whoever ordered it. */
  async getDoctorRevenue(doctorId: string, from: Date, before: Date) {
    const [{ net }] = await this.prisma.$queryRaw<{ net: number }[]>`
      SELECT COALESCE(SUM(CASE r.kind WHEN 'REFUND' THEN -l.amount ELSE l.amount END), 0)::float8 AS net
      FROM receipt_lines l
      JOIN receipts r ON r.id = l."receiptId"
      JOIN charge_items c ON c.id = l."chargeId"
      LEFT JOIN visit_service_orders o
        ON o.id = c."refId" AND c.kind IN ('SERVICE', 'PROCEDURE')
      WHERE r."createdAt" >= ${from} AND r."createdAt" < ${before}
        AND CASE c.kind WHEN 'CONSULTATION' THEN c."refId" ELSE o."orderedBy" END = ${doctorId}`;
    return net;
  }

  async findDoctorPatients(
    doctorId: string,
    search: string | undefined,
    page: number,
    limit: number,
  ) {
    const seen: Prisma.VisitWhereInput = {
      doctors: {
        some: { doctorId, OR: [{ seen: true }, { status: 'SIGNED' }] },
      },
    };
    const where: Prisma.VisitWhereInput = {
      ...seen,
      ...(search && { patientProfile: matchesSearch(search) }),
    };
    const [groups, all] = await Promise.all([
      this.prisma.visit.groupBy({
        by: ['patientProfileId'],
        where,
        _count: { id: true },
        _max: { arrivedAt: true },
        orderBy: [{ _max: { arrivedAt: 'desc' } }, { patientProfileId: 'asc' }],
        skip: getSkip(page, limit),
        take: limit,
      }),
      this.prisma.visit.findMany({
        where,
        distinct: ['patientProfileId'],
        select: { id: true },
      }),
    ]);

    const ids = groups.map(({ patientProfileId }) => patientProfileId);
    const [profiles, lastVisits] = await Promise.all([
      this.prisma.patientProfile.findMany({
        where: { id: { in: ids } },
        select: DOCTOR_PATIENT,
      }),
      this.prisma.visit.findMany({
        where: { ...seen, patientProfileId: { in: ids } },
        distinct: ['patientProfileId'],
        orderBy: { arrivedAt: 'desc' },
        select: {
          patientProfileId: true,
          visitDate: true,
          medicalRecord: { select: { diagnosisName: true } },
        },
      }),
    ]);

    const patients = groups.map(({ patientProfileId, _count }) => {
      const last = lastVisits.find(
        (visit) => visit.patientProfileId === patientProfileId,
      )!;
      return {
        ...profiles.find(({ id }) => id === patientProfileId)!,
        totalVisits: _count.id,
        lastVisitDate: last.visitDate,
        lastDiagnosis: last.medicalRecord?.diagnosisName ?? null,
      };
    });
    return { patients, total: all.length };
  }
}
