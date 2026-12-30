import { HttpStatus, Injectable } from '@nestjs/common';
import {
  MedicineBatch,
  NotificationType,
  Prisma,
  StaffRole,
} from '@prisma/client';
import { dayOf } from 'src/common/dto/fields';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import { getClinicTodayUtc } from 'src/common/utils/date.util';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { VisitReader } from 'src/core/visits/visit-reader';
import { NotificationsService } from 'src/modules/notifications/notifications.service';
import {
  CountBatchDto,
  HoldBatchDto,
  RecallCallDto,
  ReceiveBatchDto,
} from './stock.dto';

type Tx = Prisma.TransactionClient;

const DAY_MS = 86_400_000;
const SOON_DAYS = 60;
const LOW_STOCK = 50;

export type BatchState = 'HELD' | 'EXPIRED' | 'SOON' | 'OK';

export function stateOf(
  { heldAt, expiry }: Pick<MedicineBatch, 'heldAt' | 'expiry'>,
  today = getClinicTodayUtc(),
): BatchState {
  if (heldAt) return 'HELD';
  if (!expiry) return 'OK';
  const days = (expiry.getTime() - today.getTime()) / DAY_MS;
  if (days < 0) return 'EXPIRED';
  return days <= SOON_DAYS ? 'SOON' : 'OK';
}

/** Batches on the shelf. The database adds them up into the stock of a medicine. */
@Injectable()
export class StockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reader: VisitReader,
    private readonly notifications: NotificationsService,
  ) {}

  async list() {
    const medicines = await this.prisma.medicine.findMany({
      where: { isActive: true },
      select: {
        id: true,
        code: true,
        genericName: true,
        brandName: true,
        concentration: true,
        defaultUnit: true,
        batches: {
          where: { OR: [{ quantity: { gt: 0 } }, { heldAt: { not: null } }] },
          orderBy: { expiry: { sort: 'asc', nulls: 'first' } },
        },
      },
      orderBy: { genericName: 'asc' },
    });
    return medicines.map(({ batches, ...medicine }) => {
      const shown = batches.map((b) => ({ ...b, state: stateOf(b) }));
      const usable = shown
        .filter((b) => b.state === 'OK' || b.state === 'SOON')
        .reduce((sum, b) => sum + b.quantity, 0);
      return { ...medicine, batches: shown, usable, isLow: usable < LOW_STOCK };
    });
  }

  async receive(dto: ReceiveBatchDto, user: AuthUser) {
    const expiry = dayOf(dto.expiry);
    if (expiry <= getClinicTodayUtc()) {
      throw new ApiException(
        'STOCK.EXPIRED',
        'This batch is past its date',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    await this.prisma.$transaction(async (tx) => {
      const medicine = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM medicines WHERE id = ${dto.medicineId} FOR NO KEY UPDATE`;
      if (medicine.length === 0) this.refuseMissing();
      const known = await tx.medicineBatch.findFirst({
        where: {
          medicineId: dto.medicineId,
          lot: { equals: dto.lot, mode: 'insensitive' },
        },
      });
      if (known?.heldAt) this.refuseHeld(known.lot);
      if (known && known.expiry?.getTime() !== expiry.getTime()) {
        throw new ApiException(
          'STOCK.OTHER_EXPIRY',
          'This batch was received with another date',
          HttpStatus.CONFLICT,
          'Check the box',
          { lot: known.lot },
        );
      }
      const batch = known
        ? await tx.medicineBatch.update({
            where: { id: known.id },
            data: { quantity: { increment: dto.quantity } },
          })
        : await tx.medicineBatch.create({
            data: { ...dto, expiry, receivedById: user.id },
          });
      await tx.stockMovement.create({
        data: {
          batchId: batch.id,
          kind: 'RECEIVED',
          quantity: dto.quantity,
          reason: dto.supplierBill,
          byId: user.id,
        },
      });
    });
    return this.list();
  }

  async count(id: string, { counted, reason }: CountBatchDto, user: AuthUser) {
    await this.change(id, async (tx, batch) => {
      const difference = counted - batch.quantity;
      if (difference === 0) return;
      if ((reason ?? '').length < 5) {
        throw new ApiException(
          'STOCK.COUNT_REASON',
          'Say why the count differs',
          HttpStatus.UNPROCESSABLE_ENTITY,
          'Nothing was changed',
          { expected: batch.quantity, counted },
        );
      }
      await this.move(tx, batch.id, 'COUNTED', difference, reason, user);
    });
    return this.list();
  }

  /** Out of date or broken: off the shelf for good. */
  async writeOff(id: string, reason: string, user: AuthUser) {
    await this.change(id, async (tx, batch) => {
      if (batch.quantity === 0) return;
      await this.move(tx, id, 'WRITTEN_OFF', -batch.quantity, reason, user);
    });
    return this.list();
  }

  // ── Recall ─────────────────────────────────────────────────────────────

  /** Nobody hands this batch out any more, and everybody who got it is called. */
  async hold(id: string, dto: HoldBatchDto, user: AuthUser) {
    const batch = await this.change(id, async (tx, batch) => {
      if (batch.heldAt) this.refuseHeld(batch.lot);
      await tx.medicineBatch.update({
        where: { id },
        data: {
          heldAt: new Date(),
          heldById: user.id,
          holdReason: dto.reason,
          holdDocument: dto.document,
        },
      });
    });
    const recall = await this.recipients(id);
    await this.notifications.notifyRole({
      role: StaffRole.CLINICAL_LEAD,
      code: 'MEDICINE_RECALLED',
      params: {
        medicineName: batch.medicine.genericName,
        lot: batch.lot,
        count: recall.recipients.length,
      },
      type: NotificationType.SYSTEM,
      metadata: { batchId: id },
    });
    return recall;
  }

  async release(id: string, reason: string, user: AuthUser) {
    await this.change(id, async (tx, batch) => {
      if (!batch.heldAt) return;
      await tx.medicineBatch.update({
        where: { id },
        data: {
          heldAt: null,
          heldById: user.id,
          holdReason: reason,
        },
      });
    });
    return this.list();
  }

  async recipients(id: string) {
    const batch = await this.prisma.medicineBatch.findUnique({
      where: { id },
      include: {
        medicine: {
          select: {
            id: true,
            code: true,
            genericName: true,
            defaultUnit: true,
          },
        },
        movements: { orderBy: { createdAt: 'desc' }, take: 200 },
        recallCalls: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!batch) this.refuseMissing();
    const { movements, recallCalls, ...rest } = batch;
    const given = movements.filter((m) => m.kind === 'DISPENSED');
    const visits = await this.prisma.visit.findMany({
      where: { id: { in: given.flatMap((m) => m.visitId ?? []) } },
      select: {
        id: true,
        visitDate: true,
        patientProfile: {
          select: { id: true, fullName: true, patientCode: true, phone: true },
        },
      },
    });
    const names = await this.reader.names([
      ...recallCalls.map((c) => c.byId),
      ...movements.map((m) => m.byId),
    ]);
    // Whoever calls about a recall needs the number, whatever else they may see
    const recipients = visits.map(({ patientProfile, ...visit }) => ({
      visitId: visit.id,
      date: visit.visitDate,
      patientId: patientProfile.id,
      patientName: patientProfile.fullName,
      code: patientProfile.patientCode,
      callNumber: patientProfile.phone,
      quantity: -given
        .filter((m) => m.visitId === visit.id)
        .reduce((sum, m) => sum + m.quantity, 0),
      calls: recallCalls
        .filter((c) => c.patientProfileId === patientProfile.id)
        .map((c) => ({ ...c, by: names.get(c.byId) ?? null })),
    }));
    return {
      batch: { ...rest, state: stateOf(rest) },
      recipients,
      movements: movements.map((m) => ({
        id: m.id,
        kind: m.kind,
        quantity: m.quantity,
        reason: m.reason,
        createdAt: m.createdAt,
        by: names.get(m.byId ?? '') ?? null,
      })),
    };
  }

  async called(id: string, dto: RecallCallDto, user: AuthUser) {
    await this.prisma.recallCall.create({
      data: { batchId: id, byId: user.id, ...dto },
    });
    return this.recipients(id);
  }

  // ── Helpers ────────────────────────────────────────────────────────────

  private async change(
    id: string,
    work: (tx: Tx, batch: MedicineBatch) => Promise<void>,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const found = await tx.medicineBatch.findUnique({
        where: { id },
        include: { medicine: { select: { genericName: true } } },
      });
      if (!found) this.refuseMissing();
      // The same lock as handing out, see core/stock
      await tx.$queryRaw`SELECT id FROM medicines
        WHERE id = ${found.medicineId} FOR NO KEY UPDATE`;
      const batch = await tx.medicineBatch.findUniqueOrThrow({ where: { id } });
      await work(tx, batch);
      return { ...batch, medicine: found.medicine };
    });
  }

  private async move(
    tx: Tx,
    batchId: string,
    kind: 'COUNTED' | 'WRITTEN_OFF',
    quantity: number,
    reason: string | undefined,
    user: AuthUser,
  ): Promise<void> {
    await tx.medicineBatch.update({
      where: { id: batchId },
      data: { quantity: { increment: quantity } },
    });
    await tx.stockMovement.create({
      data: { batchId, kind, quantity, reason, byId: user.id },
    });
  }

  private refuseHeld(lot: string): never {
    throw new ApiException(
      'STOCK.HELD',
      'This batch is recalled',
      HttpStatus.CONFLICT,
      'Keep it apart',
      { lot },
    );
  }

  private refuseMissing(): never {
    throw new ApiException(
      'STOCK.NOT_FOUND',
      'Medicine or batch not found',
      HttpStatus.NOT_FOUND,
    );
  }
}
