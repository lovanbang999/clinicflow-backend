import { HttpStatus, Injectable } from '@nestjs/common';
import { PerformerType, Prisma, VisitServiceOrder } from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import { VisitStore } from './visit-store';

type Tx = Prisma.TransactionClient;

export interface ResultInput {
  resultText?: string;
  resultFileUrl?: string;
  isAbnormal?: boolean;
  abnormalNote?: string;
  specialistNote?: string;
  findings?: Prisma.InputJsonValue;
}

export interface ResultSaved {
  order: VisitServiceOrder;
  /** The doctor has something to read now: all results are in, or one came late. */
  forDoctor: boolean;
}

/** Work on one order: who does it, and what they found. */
@Injectable()
export class VisitOrders {
  constructor(private readonly store: VisitStore) {}

  start(orderId: string, actorId: string): Promise<VisitServiceOrder> {
    return this.store.transaction(async (tx) => {
      const { visitId } = await this.find(tx, orderId);
      await this.store.move(
        tx,
        visitId,
        { type: 'START_ORDER', orderId },
        actorId,
      );
      return tx.visitServiceOrder.update({
        where: { id: orderId },
        data: { performedBy: actorId },
      });
    });
  }

  /** A second result for the same order corrects the first, until the record is signed. */
  saveResult(
    orderId: string,
    actorId: string,
    result: ResultInput,
  ): Promise<ResultSaved> {
    return this.store.transaction(async (tx) => {
      const { visitId } = await this.find(tx, orderId);
      const { state } = await this.store.read(tx, visitId);
      const { progress } = await this.find(tx, orderId); // Again, now locked
      const isCorrection = progress === 'APPROVED' || progress === 'SEEN';
      if (isCorrection && state.status !== 'OPEN') {
        throw new ApiException(
          'VISIT.ENDED',
          'The record with this result is signed',
          HttpStatus.CONFLICT,
        );
      }
      await tx.visitServiceOrder.update({
        where: { id: orderId },
        data: { ...result, performedBy: actorId, resultById: actorId },
      });
      const after = isCorrection
        ? state
        : (
            await this.store.move(
              tx,
              visitId,
              { type: 'RESULT', orderId },
              actorId,
            )
          ).state;
      return {
        order: await tx.visitServiceOrder.findUniqueOrThrow({
          where: { id: orderId },
        }),
        forDoctor:
          after.status !== 'OPEN' || after.station === 'AWAITING_CONCLUSION',
      };
    });
  }

  /** Ordered by mistake: gone, with its charge. Refused once paid or started. */
  withdraw(
    orderId: string,
    actorId: string | null,
  ): Promise<VisitServiceOrder> {
    return this.store.transaction(async (tx) => {
      const order = await tx.visitServiceOrder.findUniqueOrThrow({
        where: { id: orderId },
      });
      if (order.visitId) {
        await this.store.move(
          tx,
          order.visitId,
          { type: 'WITHDRAW', orderId },
          actorId,
        );
      } else {
        await tx.visitServiceOrder.delete({ where: { id: orderId } });
      }
      return order;
    });
  }

  /** The patient does not want it, or it cannot be done. Stays in the record. */
  decline(orderId: string, reason: string, actorId: string): Promise<void> {
    return this.store.transaction(async (tx) => {
      const { visitId } = await this.find(tx, orderId);
      await this.store.move(
        tx,
        visitId,
        { type: 'DECLINE', orderId, reason },
        actorId,
      );
    });
  }

  private async find(tx: Tx, orderId: string) {
    const order = await tx.visitServiceOrder.findUnique({
      where: { id: orderId },
      select: { visitId: true, progress: true },
    });
    if (!order) {
      throw new ApiException(
        'EMR.ORDER_NOT_FOUND',
        'Service order not found',
        HttpStatus.NOT_FOUND,
      );
    }
    if (!order.visitId) {
      throw new ApiException(
        'VISIT.NOT_ARRIVED',
        'The patient has not arrived yet',
        HttpStatus.CONFLICT,
      );
    }
    return { visitId: order.visitId, progress: order.progress };
  }
}

/** Services as they come from the catalogue, ready to order. */
export const toOrderInput = (
  service: {
    id: string;
    name: string;
    price: Prisma.Decimal | number;
    performerType: PerformerType;
    isProcedure?: boolean;
  },
  performedBy?: string | null,
) => ({
  serviceId: service.id,
  name: service.name,
  performerType: service.performerType,
  isProcedure: service.isProcedure ?? false,
  price: Number(service.price),
  performedBy,
});
