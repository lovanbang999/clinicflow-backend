import {
  HttpStatus,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PriceChange, PricedKind, Prisma } from '@prisma/client';
import { dayOf } from 'src/common/dto/fields';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import { getClinicTodayUtc } from 'src/common/utils/date.util';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { VisitReader } from 'src/core/visits/visit-reader';
import { AuditService } from 'src/modules/access/audit.service';
import { CatalogueCache } from './catalogue-cache';
import { NewPriceDto } from './price-list.dto';

type Tx = Prisma.TransactionClient;
type Target = Pick<PriceChange, 'kind' | 'refId'>;

/**
 * The only place that changes a price (prices.spec.ts looks after that). The
 * catalogue holds today's price; the history says since when, and what comes.
 */
@Injectable()
export class PricesService implements OnApplicationBootstrap {
  private readonly logger = new Logger(PricesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly reader: VisitReader,
    private readonly audit: AuditService,
    private readonly cache: CatalogueCache,
  ) {}

  async history(kind: PricedKind, refId: string) {
    const [price, changes] = await Promise.all([
      this.priceNow(this.prisma, { kind, refId }),
      this.prisma.priceChange.findMany({
        where: { kind, refId, cancelledAt: null },
        orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
        take: 50,
      }),
    ]);
    const names = await this.reader.names(changes.map((c) => c.createdById));
    return {
      price,
      changes: changes.map((change) => ({
        ...change,
        price: Number(change.price),
        previousPrice: change.previousPrice && Number(change.previousPrice),
        createdBy: names.get(change.createdById ?? '') ?? null,
      })),
    };
  }

  async change(
    { kind, refId, price, effectiveFrom }: NewPriceDto,
    user: AuthUser,
  ) {
    const today = getClinicTodayUtc();
    const from = effectiveFrom ? dayOf(effectiveFrom) : today;
    if (from < today) {
      throw new ApiException(
        'PRICE.PAST',
        'A price cannot start on a day that is over',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    const startsNow = from.getTime() === today.getTime();
    const before = await this.prisma.$transaction(async (tx) => {
      const before = await this.priceNow(tx, { kind, refId });
      if (startsNow && before === price) {
        throw new ApiException(
          'PRICE.SAME',
          'This is already the price',
          HttpStatus.CONFLICT,
        );
      }
      // A second price for the same day takes the place of the first
      await tx.priceChange.updateMany({
        where: {
          kind,
          refId,
          effectiveFrom: from,
          appliedAt: null,
          cancelledAt: null,
        },
        data: { cancelledAt: new Date() },
      });
      await tx.priceChange.create({
        data: {
          kind,
          refId,
          price,
          previousPrice: startsNow ? before : null,
          effectiveFrom: from,
          appliedAt: startsNow ? new Date() : null,
          createdById: user.id,
        },
      });
      if (startsNow) await this.write(tx, { kind, refId }, price);
      return before;
    });
    await this.audit.record(user, {
      action: 'PRICE_CHANGE',
      entityType: kind,
      entityId: refId,
      detail: { from: before, to: price, effectiveFrom: from.toISOString() },
    });
    if (startsNow) await this.cache.clear();
    return this.history(kind, refId);
  }

  /** Takes back a price that has not started yet. */
  async cancel(id: string, user: AuthUser) {
    const { count } = await this.prisma.priceChange.updateMany({
      where: { id, appliedAt: null, cancelledAt: null },
      data: { cancelledAt: new Date() },
    });
    const change = await this.prisma.priceChange.findUnique({ where: { id } });
    if (count === 0 || !change) {
      throw new ApiException(
        'PRICE.STARTED',
        'This price has started already',
        HttpStatus.CONFLICT,
      );
    }
    await this.audit.record(user, {
      action: 'PRICE_CHANGE',
      entityType: change.kind,
      entityId: change.refId,
      detail: { cancelled: Number(change.price) },
    });
    return this.history(change.kind, change.refId);
  }

  onApplicationBootstrap() {
    void this.applyDue().catch((error) => this.logger.error(error));
  }

  /** Prices whose day has come. Two servers may run this: one gets the row. */
  @Cron(CronExpression.EVERY_10_MINUTES)
  async applyDue(now = new Date()): Promise<number> {
    const due = await this.prisma.priceChange.findMany({
      where: {
        appliedAt: null,
        cancelledAt: null,
        effectiveFrom: { lte: getClinicTodayUtc(now) },
      },
      orderBy: { effectiveFrom: 'asc' },
    });
    let applied = 0;
    for (const { id, price, ...target } of due) {
      const isMine = await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.priceChange.updateMany({
          where: { id, appliedAt: null, cancelledAt: null },
          data: {
            appliedAt: now,
            previousPrice: await this.priceNow(tx, target),
          },
        });
        if (count > 0) await this.write(tx, target, Number(price));
        return count > 0;
      });
      if (isMine) applied += 1;
    }
    if (applied > 0) {
      this.logger.log(`${applied} new prices start today`);
      await this.cache.clear();
    }
    return applied;
  }

  /** Null: a doctor whose fee nobody has set. */
  private async priceNow(tx: Tx, { kind, refId }: Target) {
    const found = await this.find(tx, kind, refId);
    if (!found) {
      throw new ApiException(
        'PRICE.UNKNOWN',
        'This is not in the catalogue',
        HttpStatus.NOT_FOUND,
      );
    }
    return found.price === null ? null : Number(found.price);
  }

  private async find(tx: Tx, kind: PricedKind, id: string) {
    switch (kind) {
      case 'SERVICE':
        return tx.service.findUnique({
          where: { id },
          select: { price: true },
        });
      case 'MEDICINE': {
        const medicine = await tx.medicine.findUnique({
          where: { id },
          select: { defaultPrice: true },
        });
        return medicine && { price: medicine.defaultPrice };
      }
      case 'CONSULTATION': {
        const doctor = await tx.doctorProfile.findUnique({
          where: { userId: id },
          select: { consultationFee: true },
        });
        return doctor && { price: doctor.consultationFee };
      }
    }
  }

  private async write(tx: Tx, { kind, refId: id }: Target, price: number) {
    switch (kind) {
      case 'SERVICE':
        await tx.service.update({ where: { id }, data: { price } });
        break;
      case 'MEDICINE':
        await tx.medicine.update({
          where: { id },
          data: { defaultPrice: price },
        });
        break;
      case 'CONSULTATION':
        await tx.doctorProfile.update({
          where: { userId: id },
          data: { consultationFee: price },
        });
    }
  }
}
