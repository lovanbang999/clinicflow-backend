import { Injectable } from '@nestjs/common';
import { VisitStation } from '@prisma/client';
import {
  getClinicTodayUtc,
  startOfClinicDay,
} from 'src/common/utils/date.util';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { usableBatches } from 'src/core/stock/stock';

const STATIONS: VisitStation[] = [
  'WAITING_VITALS',
  'WAITING_DOCTOR',
  'DIAGNOSTICS',
  'AWAITING_CONCLUSION',
  'CHECKOUT',
];
const LOW_STOCK = 50;
const MAX_MEDICINES = 8;

/**
 * Today in numbers, for the owner. No names of patients and nothing about why
 * they came: a visit appears by its number only.
 */
@Injectable()
export class OverviewService {
  constructor(private readonly prisma: PrismaService) {}

  async today(now = new Date()) {
    const visitDate = getClinicTodayUtc(now);
    const since = startOfClinicDay(now);
    const [receipts, open, visits, doctors, discounts, lowStock] =
      await Promise.all([
        this.prisma.receipt.groupBy({
          by: ['kind'],
          where: { createdAt: { gte: since } },
          _sum: { amount: true },
        }),
        this.prisma.chargeItem.aggregate({
          where: { status: { in: ['UNPAID', 'OWED'] }, visit: { visitDate } },
          _sum: { amount: true },
        }),
        this.prisma.visit.findMany({
          where: { visitDate },
          select: {
            status: true,
            station: true,
            stationSince: true,
            pausedAt: true,
            currentDoctorId: true,
            doctors: { select: { doctorId: true, status: true } },
          },
        }),
        this.doctors(since),
        this.discounts(since),
        this.lowStock(),
      ]);

    const sumOf = (kind: string) =>
      receipts.find((r) => r.kind === kind)?._sum.amount ?? 0;
    const here = visits.filter(
      (v) => v.status === 'OPEN' || v.status === 'CLINICALLY_FINISHED',
    );
    return {
      at: now,
      collected: sumOf('PAYMENT') - sumOf('REFUND'),
      due: open._sum.amount ?? 0,
      here: here.length,
      finished: visits.filter((v) => v.status === 'CLOSED').length,
      stations: STATIONS.map((station) => {
        const waiting = here.filter((v) => v.station === station);
        const total = waiting.reduce(
          (sum, v) => sum + (now.getTime() - v.stationSince.getTime()),
          0,
        );
        return {
          station,
          count: waiting.length,
          minutes: waiting.length
            ? Math.round(total / waiting.length / 60_000)
            : 0,
        };
      }),
      doctors: doctors
        .map((doctor) => ({
          ...doctor,
          waiting: here.filter(
            (v) =>
              v.currentDoctorId === doctor.id &&
              ['WAITING_DOCTOR', 'AWAITING_CONCLUSION'].includes(v.station),
          ).length,
          seen: visits.filter((v) =>
            v.doctors.some(
              (d) => d.doctorId === doctor.id && d.status === 'SIGNED',
            ),
          ).length,
        }))
        .filter((d) => d.waiting + d.seen + d.collected > 0 || d.worksToday),
      discounts,
      lowStock,
    };
  }

  private async doctors(since: Date) {
    const weekday = new Date(since.getTime() + 12 * 3_600_000)
      .toLocaleDateString('en-US', {
        weekday: 'long',
        timeZone: 'Asia/Ho_Chi_Minh',
      })
      .toUpperCase();
    return this.prisma.$queryRaw<
      {
        id: string;
        fullName: string;
        specialties: string[];
        worksToday: boolean;
        collected: number;
      }[]
    >`
      SELECT u.id, u."fullName", p.specialties,
        EXISTS (SELECT 1 FROM doctor_working_hours h
                WHERE h."doctorId" = u.id AND h."isActive" AND h."dayOfWeek"::text = ${weekday}) AS "worksToday",
        COALESCE((
          SELECT SUM(CASE r.kind WHEN 'REFUND' THEN -l.amount ELSE l.amount END)
          FROM receipt_lines l
          JOIN receipts r ON r.id = l."receiptId" AND r."createdAt" >= ${since}
          JOIN charge_items c ON c.id = l."chargeId"
          LEFT JOIN visit_service_orders o ON o.id = c."refId" AND c.kind IN ('SERVICE', 'PROCEDURE')
          WHERE CASE c.kind WHEN 'CONSULTATION' THEN c."refId" ELSE o."orderedBy" END = u.id
        ), 0)::int AS collected
      FROM users u JOIN doctor_profiles p ON p."userId" = u.id
      WHERE u."isActive" AND u."deletedAt" IS NULL AND 'DOCTOR' = ANY (u.roles)
      ORDER BY u."fullName"`;
  }

  /** Given today, so the owner sees them also when nobody had to ask. */
  private async discounts(since: Date) {
    const charges = await this.prisma.chargeItem.findMany({
      where: {
        discount: { gt: 0 },
        discountById: { not: null },
        status: { not: 'DROPPED' },
        updatedAt: { gte: since },
      },
      select: {
        visitId: true,
        discount: true,
        listPrice: true,
        discountReason: true,
        discountById: true,
        visit: { select: { code: true } },
      },
    });
    const byVisit = new Map<string, typeof charges>();
    for (const charge of charges) {
      byVisit.set(charge.visitId, [
        ...(byVisit.get(charge.visitId) ?? []),
        charge,
      ]);
    }
    const names = await this.prisma.user.findMany({
      where: { id: { in: charges.flatMap((c) => c.discountById ?? []) } },
      select: { id: true, fullName: true },
    });
    return [...byVisit].map(([visitId, rows]) => ({
      visitId,
      visitCode: rows[0].visit.code,
      reasonCode: rows[0].discountReason,
      givenBy: names.find((n) => n.id === rows[0].discountById)?.fullName,
      saved: rows.reduce((sum, r) => sum + r.discount, 0),
      percent: Math.round((rows[0].discount / rows[0].listPrice) * 100),
    }));
  }

  /** Medicines the clinic keeps, not everything the catalogue knows. */
  private async lowStock() {
    const medicines = await this.prisma.medicine.findMany({
      where: { isActive: true, batches: { some: {} } },
      select: {
        id: true,
        genericName: true,
        concentration: true,
        defaultUnit: true,
        batches: { where: usableBatches(), select: { quantity: true } },
      },
    });
    return medicines
      .map(({ batches, ...medicine }) => ({
        ...medicine,
        left: batches.reduce((sum, b) => sum + b.quantity, 0),
      }))
      .filter((m) => m.left < LOW_STOCK)
      .sort((a, b) => a.left - b.left)
      .slice(0, MAX_MEDICINES);
  }
}
