import { HttpStatus, Injectable } from '@nestjs/common';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { Locale } from 'src/common/i18n/locale';
import type { AuthUser } from 'src/common/types/express';
import { getClinicDateString } from 'src/common/utils/date.util';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { AuditService } from 'src/modules/access/audit.service';
import { CatalogueTranslationsService } from 'src/modules/catalogue/catalogue-translations.service';
import { PeriodDto } from './management.dto';
import {
  ReceiptRow,
  buildReport,
  daysBetween,
  periodBefore,
  sumsOf,
} from './report';
import { reportFile } from './report-file';

const MAX_DAYS = 800;

/** Money the clinic kept: receipts minus refunds, on the day of the receipt. */
@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly translations: CatalogueTranslationsService,
  ) {}

  async revenue({ from, to }: PeriodDto) {
    this.check(from, to);
    const before = periodBefore(from, to, getClinicDateString());
    const [rows, earlier] = await Promise.all([
      this.rows(from, to),
      before ? this.rows(before.from, before.to) : [],
    ]);
    const { net, visits } = sumsOf(earlier);
    return {
      ...buildReport(rows, from, to),
      before: before && earlier.length > 0 ? { ...before, net, visits } : null,
    };
  }

  /** The same numbers as a file. Who took them away is written down. */
  async file(period: PeriodDto, locale: Locale, user: AuthUser) {
    const report = await this.revenue(period);
    const services = await Promise.all(
      report.services.map(async (row) => ({
        ...row,
        serviceName:
          (await this.translations.nameOf(row.serviceId, locale)) ??
          row.serviceName,
      })),
    );
    await this.audit.record(user, {
      action: 'REPORT_EXPORT',
      entityType: 'Report',
      detail: { from: period.from, to: period.to },
    });
    return reportFile({ ...report, services }, locale);
  }

  private check(from: string, to: string) {
    if (from > to || to > getClinicDateString()) {
      throw new ApiException(
        'REPORT.PERIOD',
        'The first day comes before the last, and the last is not after today',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    if (daysBetween(from, to) > MAX_DAYS) {
      throw new ApiException(
        'REPORT.TOO_LONG',
        `At most ${MAX_DAYS} days at a time`,
        HttpStatus.UNPROCESSABLE_ENTITY,
        undefined,
        { max: MAX_DAYS },
      );
    }
  }

  /** A consultation belongs to its doctor, a test to whoever ordered it. */
  private rows(from: string, to: string): Promise<ReceiptRow[]> {
    return this.prisma.$queryRaw<ReceiptRow[]>`
      SELECT * FROM (
        SELECT
          r.id AS "receiptId",
          to_char(r."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS day,
          r."visitId", r.kind::text AS "receiptKind", r.method::text AS method,
          c.kind::text AS "chargeKind",
          o."serviceId", COALESCE(o."serviceName", l.name) AS "serviceName",
          u.id AS "doctorId", u."fullName" AS "doctorName",
          l.discount, l.amount
        FROM receipt_lines l
        JOIN receipts r ON r.id = l."receiptId"
        JOIN charge_items c ON c.id = l."chargeId"
        LEFT JOIN visit_service_orders o
          ON o.id = c."refId" AND c.kind IN ('SERVICE', 'PROCEDURE')
        LEFT JOIN doctor_profiles p
          ON p."userId" = CASE c.kind WHEN 'CONSULTATION' THEN c."refId" ELSE o."orderedBy" END
        LEFT JOIN users u ON u.id = p."userId"
        WHERE r."createdAt" >= ${new Date(`${from}T00:00:00+07:00`)}
          AND r."createdAt" < ${new Date(`${to}T24:00:00+07:00`)}
      ) lines ORDER BY day, "receiptId"`;
  }
}
