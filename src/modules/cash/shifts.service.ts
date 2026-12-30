import { HttpStatus, Injectable } from '@nestjs/common';
import { CashShift, PaymentMethod, Prisma, StaffRole } from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import type { AuthUser } from 'src/common/types/express';
import { formatSequenceCode } from 'src/common/utils/code.util';
import {
  getClinicCompactDateString,
  startOfClinicDay,
} from 'src/common/utils/date.util';
import { PrismaService } from 'src/core/database/prisma/prisma.service';
import { SequenceService } from 'src/core/database/sequence.service';
import { VisitReader } from 'src/core/visits/visit-reader';
import { CloseShiftDto, OpenShiftDto } from './cash.dto';

type Tx = Prisma.TransactionClient;

export interface Totals {
  cash: number;
  transfer: number;
  card: number;
  payments: number;
  refunds: number;
}

/** The drawer of a cashier, from the first coin to the hand-over. */
@Injectable()
export class ShiftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequence: SequenceService,
    private readonly reader: VisitReader,
  ) {}

  /** The open shift with what should be in the drawer now, or what the last one left. */
  async current(user: AuthUser) {
    const shift = await this.prisma.cashShift.findFirst({
      where: { cashierId: user.id, status: 'OPEN' },
    });
    if (!shift) {
      return { shift: null, expectedOpening: await this.leftBefore() };
    }
    const totals = await this.totals(this.prisma, shift.id);
    return {
      shift,
      totals,
      expectedCash: shift.openingCash + totals.cash,
      expectedOpening: shift.expectedOpening,
    };
  }

  async open({ openingCash, note }: OpenShiftDto, user: AuthUser) {
    const expectedOpening = await this.leftBefore();
    if (openingCash !== expectedOpening && !note) {
      throw new ApiException(
        'CASHIER.OPENING_NOTE',
        'Say why the drawer does not hold what was left',
        HttpStatus.UNPROCESSABLE_ENTITY,
        'The shift was not opened',
        { amount: expectedOpening },
      );
    }
    const prefix = `CA${getClinicCompactDateString().slice(2)}-`;
    try {
      await this.prisma.cashShift.create({
        data: {
          number: formatSequenceCode(
            prefix,
            await this.sequence.generateNextSequence(prefix),
          ),
          cashierId: user.id,
          openingCash,
          expectedOpening,
          openingNote: note,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ApiException(
          'CASHIER.SHIFT_OPEN',
          'You already have an open shift',
          HttpStatus.CONFLICT,
        );
      }
      throw error;
    }
    return this.current(user);
  }

  async close(dto: CloseShiftDto, user: AuthUser) {
    const id = await this.prisma.$transaction(async (tx) => {
      // Payments hold this row FOR SHARE: after this none can come in any more
      const [shift] = await tx.$queryRaw<
        Pick<CashShift, 'id' | 'openingCash'>[]
      >`SELECT id, "openingCash" FROM cash_shifts
        WHERE "cashierId" = ${user.id} AND status = 'OPEN' FOR UPDATE`;
      if (!shift) this.refuseNone();
      await this.requireReceiver(tx, dto.receiverId, user.id);

      const totals = await this.totals(tx, shift.id);
      const countedCash = Object.entries(dto.denominations).reduce(
        (sum, [note, count]) => sum + Number(note) * count,
        0,
      );
      const expectedCash = shift.openingCash + totals.cash;
      const isDifferent =
        countedCash !== expectedCash ||
        dto.countedTransfer !== totals.transfer ||
        dto.countedCard !== totals.card;
      if (isDifferent && (dto.differenceReason ?? '').length < 5) {
        throw new ApiException(
          'CASHIER.DIFFERENCE_REASON',
          'The count differs from the receipts: say why',
          HttpStatus.UNPROCESSABLE_ENTITY,
          'The shift stays open',
          { expected: expectedCash, counted: countedCash },
        );
      }
      if (dto.leftInDrawer > countedCash) {
        throw new ApiException(
          'CASHIER.LEFT_TOO_MUCH',
          'More would stay than there is',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      await tx.cashShift.update({
        where: { id: shift.id },
        data: {
          status: 'CLOSED',
          closedAt: new Date(),
          denominations: dto.denominations,
          countedCash,
          expectedCash,
          countedTransfer: dto.countedTransfer,
          expectedTransfer: totals.transfer,
          countedCard: dto.countedCard,
          expectedCard: totals.card,
          differenceReason: isDifferent ? dto.differenceReason : null,
          leftInDrawer: dto.leftInDrawer,
          receiverId: dto.receiverId,
        },
      });
      return shift.id;
    });
    return this.detail(id);
  }

  /** Whoever takes the money says so: nobody hands over to themself. */
  async receive(id: string, user: AuthUser) {
    const { count } = await this.prisma.cashShift.updateMany({
      where: { id, status: 'CLOSED', receiverId: user.id },
      data: { status: 'HANDED_OVER', receivedAt: new Date() },
    });
    if (count === 0) {
      throw new ApiException(
        'CASHIER.NOT_RECEIVER',
        'This shift is not waiting for you',
        HttpStatus.CONFLICT,
      );
    }
    return this.detail(id);
  }

  async list() {
    const shifts = await this.prisma.cashShift.findMany({
      orderBy: { openedAt: 'desc' },
      take: 60,
    });
    return this.named(shifts);
  }

  async detail(id: string) {
    const shift = await this.prisma.cashShift.findUnique({ where: { id } });
    if (!shift) this.refuseNone();
    const [named] = await this.named([shift]);
    return { ...named, totals: await this.totals(this.prisma, id) };
  }

  receivers(user: AuthUser) {
    return this.prisma.user.findMany({
      where: {
        id: { not: user.id },
        isActive: true,
        deletedAt: null,
        roles: { hasSome: [StaffRole.OWNER, StaffRole.CASHIER] },
      },
      select: { id: true, fullName: true, roles: true },
      orderBy: { fullName: 'asc' },
    });
  }

  /** Receipts of one day, newest first. */
  async receipts(day?: string) {
    const from = day ? new Date(`${day}T00:00:00+07:00`) : startOfClinicDay();
    const rows = await this.prisma.receipt.findMany({
      where: {
        createdAt: { gte: from, lt: new Date(from.getTime() + 86_400_000) },
      },
      include: {
        lines: { include: { taxLine: { select: { invoiceId: true } } } },
        createdBy: { select: { id: true, fullName: true } },
        _count: { select: { prints: true } },
        visit: {
          select: {
            id: true,
            code: true,
            patientProfile: { select: { fullName: true, patientCode: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(({ _count, ...receipt }) => ({
      ...receipt,
      printCount: _count.prints,
    }));
  }

  // ── Helpers ────────────────────────────────────────────────────────────

  private async leftBefore(): Promise<number> {
    const last = await this.prisma.cashShift.findFirst({
      where: { status: { not: 'OPEN' } },
      orderBy: { closedAt: 'desc' },
      select: { leftInDrawer: true },
    });
    return last?.leftInDrawer ?? 0;
  }

  private async totals(tx: Tx, shiftId: string): Promise<Totals> {
    const rows = await tx.receipt.groupBy({
      by: ['method', 'kind'],
      where: { shiftId },
      _sum: { amount: true },
      _count: true,
    });
    const net = (method: PaymentMethod) =>
      rows
        .filter((r) => r.method === method)
        .reduce(
          (sum, r) =>
            sum + (r.kind === 'REFUND' ? -1 : 1) * (r._sum.amount ?? 0),
          0,
        );
    const count = (kind: string) =>
      rows.filter((r) => r.kind === kind).reduce((sum, r) => sum + r._count, 0);
    return {
      cash: net('CASH'),
      transfer: net('BANK_TRANSFER'),
      card: net('CARD'),
      payments: count('PAYMENT'),
      refunds: count('REFUND'),
    };
  }

  private async named(shifts: CashShift[]) {
    const names = await this.reader.names(
      shifts.flatMap((s) => [s.cashierId, s.receiverId]),
    );
    return shifts.map((shift) => ({
      ...shift,
      cashier: names.get(shift.cashierId) ?? null,
      receiver: names.get(shift.receiverId ?? '') ?? null,
    }));
  }

  private async requireReceiver(tx: Tx, id: string, cashierId: string) {
    const receiver = await tx.user.findFirst({
      where: {
        id,
        isActive: true,
        deletedAt: null,
        roles: { hasSome: [StaffRole.OWNER, StaffRole.CASHIER] },
      },
      select: { id: true },
    });
    if (receiver && id !== cashierId) return;
    throw new ApiException(
      'CASHIER.WRONG_RECEIVER',
      'Hand over to the owner or another cashier',
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }

  private refuseNone(): never {
    throw new ApiException(
      'CASHIER.NO_SHIFT',
      'There is no open shift',
      HttpStatus.CONFLICT,
    );
  }
}
