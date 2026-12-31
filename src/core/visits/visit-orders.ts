import { HttpStatus, Injectable } from '@nestjs/common';
import {
  CriticalAlert,
  PerformerType,
  Prisma,
  VisitServiceOrder,
} from '@prisma/client';
import { ApiException } from 'src/common/exceptions/api.exception';
import {
  getClinicCompactDateString,
  getClinicTodayUtc,
} from 'src/common/utils/date.util';
import { formatSequenceCode } from 'src/common/utils/code.util';
import { SequenceService } from '../database/sequence.service';
import { MeasuredValue, inWords, isCritical, judge } from './result-values';
import { VisitStore } from './visit-store';

type Tx = Prisma.TransactionClient;

export interface ResultInput {
  resultText?: string;
  resultFileUrl?: string;
  isAbnormal?: boolean;
  abnormalNote?: string;
  specialistNote?: string;
  findings?: Prisma.InputJsonValue;
  files?: string[];
  /** One number per measurement, for a service that has a list of them. */
  values?: MeasuredValue[];
  /** Something on a picture that cannot wait. Numbers are judged by the range. */
  critical?: string;
}

export interface ResultSaved {
  order: VisitServiceOrder;
  /** The doctor has something to read now: all results are in, or one came late. */
  forDoctor: boolean;
  /** Dangerous: the doctor has to know at once. */
  alert: CriticalAlert | null;
}

export interface ProcedureInput {
  consentBy?: string;
  consentRelation?: string;
  note: string;
  observeMinutes?: number;
  medicines?: { name: string; dose?: string; lot?: string; expiry?: string }[];
}

/** Work on one order: who does it, and what they found. */
@Injectable()
export class VisitOrders {
  constructor(
    private readonly store: VisitStore,
    private readonly sequence: SequenceService,
  ) {}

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

  /** A sample with its own code, which goes on the label. */
  takeSample(orderId: string, actorId: string): Promise<VisitServiceOrder> {
    return this.store.transaction(async (tx) => {
      const { visitId } = await this.find(tx, orderId);
      await this.store.move(
        tx,
        visitId,
        { type: 'START_ORDER', orderId },
        actorId,
      );
      const prefix = `S${getClinicCompactDateString().slice(2)}-`;
      return tx.visitServiceOrder.update({
        where: { id: orderId },
        data: {
          performedBy: actorId,
          sampleCode: formatSequenceCode(
            prefix,
            await this.sequence.generateNextSequence(prefix, tx),
          ),
          sampledAt: new Date(),
          sampledById: actorId,
        },
      });
    });
  }

  /** Analysed elsewhere. The patient does not wait for it. */
  sendOut(
    orderId: string,
    actorId: string,
    out: { place: string; carrier?: string; expectedAt?: string },
  ): Promise<void> {
    return this.store.transaction(async (tx) => {
      const { visitId } = await this.find(tx, orderId);
      await this.store.move(
        tx,
        visitId,
        { type: 'SEND_OUT', orderId },
        actorId,
      );
      await tx.visitServiceOrder.update({
        where: { id: orderId },
        data: {
          sentOutTo: out.place,
          carrier: out.carrier,
          sentOutAt: new Date(),
          expectedAt: out.expectedAt ? new Date(out.expectedAt) : null,
        },
      });
    });
  }

  /** A second result for the same order corrects the first, until the record is signed. */
  saveResult(
    orderId: string,
    actorId: string,
    { values, critical, ...result }: ResultInput,
  ): Promise<ResultSaved> {
    return this.store.transaction(async (tx) => {
      const { visitId } = await this.find(tx, orderId);
      const { state } = await this.store.read(tx, visitId);
      const { progress, serviceId } = await this.find(tx, orderId); // Again, now locked
      const isCorrection = progress === 'APPROVED' || progress === 'SEEN';
      if (isCorrection && state.status !== 'OPEN') {
        throw new ApiException(
          'VISIT.ENDED',
          'The record with this result is signed',
          HttpStatus.CONFLICT,
        );
      }
      const measured = await this.saveValues(tx, orderId, serviceId, values);
      await tx.visitServiceOrder.update({
        where: { id: orderId },
        data: {
          ...result,
          ...(measured && {
            resultText: [measured.text, result.resultText]
              .filter(Boolean)
              .join('\n'),
            isAbnormal: measured.isAbnormal || !!result.isAbnormal,
          }),
          ...(critical && { isAbnormal: true }),
          performedBy: actorId,
          resultById: actorId,
        },
      });
      const finding = [measured?.critical, critical].filter(Boolean).join('; ');
      const alert = finding
        ? await this.raise(tx, {
            orderId,
            visitId,
            doctorId: state.currentDoctorId,
            finding,
            raisedById: actorId,
          })
        : null;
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
        alert,
      };
    });
  }

  private async saveValues(
    tx: Tx,
    orderId: string,
    serviceId: string | null,
    values?: MeasuredValue[],
  ) {
    if (!values?.length || !serviceId) return null;
    const ranges = await tx.serviceParameter.findMany({
      where: { serviceId },
      orderBy: { sortOrder: 'asc' },
    });
    const judged = judge(ranges, values);
    if (!judged.ok) {
      throw new ApiException(
        judged.code,
        judged.reason,
        HttpStatus.UNPROCESSABLE_ENTITY,
        'The result is not complete',
        judged.params,
      );
    }
    const { rows } = judged;
    await tx.orderResultValue.deleteMany({ where: { orderId } });
    await tx.orderResultValue.createMany({
      data: rows.map((row) => ({ ...row, orderId })),
    });
    return {
      text: inWords(rows),
      isAbnormal: rows.some((row) => row.flag !== 'NORMAL'),
      critical: inWords(rows.filter((row) => isCritical(row.flag))).replace(
        /\n/g,
        '; ',
      ),
    };
  }

  /** Again after a correction: whoever knew the old number does not know this one. */
  private raise(
    tx: Tx,
    data: Prisma.CriticalAlertUncheckedCreateInput,
  ): Promise<CriticalAlert> {
    return tx.criticalAlert.upsert({
      where: { orderId: data.orderId },
      create: data,
      update: {
        ...data,
        raisedAt: new Date(),
        calledAt: null,
        calledById: null,
        calledTo: null,
        calledHow: null,
        readBack: false,
        acknowledgedAt: null,
        acknowledgedById: null,
        action: null,
        escalatedAt: null,
      },
    });
  }

  /** The doctor receives it. A dangerous one only after somebody called. */
  approve(orderId: string, actorId: string): Promise<void> {
    return this.store.transaction(async (tx) => {
      const { visitId } = await this.find(tx, orderId);
      const alert = await tx.criticalAlert.findUnique({ where: { orderId } });
      if (alert && !alert.calledAt && !alert.acknowledgedAt) {
        throw new ApiException(
          'RESULT.CALL_DOCTOR_FIRST',
          'Call the doctor about this result before approving it',
          HttpStatus.CONFLICT,
        );
      }
      await this.store.move(tx, visitId, { type: 'APPROVE', orderId }, actorId);
      await tx.visitServiceOrder.update({
        where: { id: orderId },
        data: { approvedAt: new Date(), approvedById: actorId },
      });
    });
  }

  /** Back to be done again, free of charge. What was found stays on file. */
  redo(
    orderId: string,
    actorId: string,
    { reason, newSample }: { reason: string; newSample: boolean },
  ): Promise<void> {
    return this.store.transaction(async (tx) => {
      const { visitId } = await this.find(tx, orderId);
      await this.store.move(
        tx,
        visitId,
        { type: 'REDO', orderId, newSample },
        actorId,
        { detail: { reason } },
      );
      const old = await tx.visitServiceOrder.findUniqueOrThrow({
        where: { id: orderId },
      });
      const before = (old.previousResults ?? []) as Prisma.InputJsonArray;
      await tx.orderResultValue.deleteMany({ where: { orderId } });
      await tx.criticalAlert.deleteMany({ where: { orderId } });
      await tx.visitServiceOrder.update({
        where: { id: orderId },
        data: {
          redoReason: reason,
          previousResults: [
            ...before,
            {
              reason,
              at: new Date().toISOString(),
              byId: actorId,
              sampleCode: old.sampleCode,
              resultText: old.resultText,
            },
          ],
          resultText: null,
          resultFileUrl: null,
          files: [],
          isAbnormal: null,
          abnormalNote: null,
          ...(newSample && { sampleCode: null, sampledAt: null }),
        },
      });
    });
  }

  // ── Dangerous results ──────────────────────────────────────────────────

  /** Somebody called the doctor and had the numbers read back. */
  called(
    orderId: string,
    actorId: string,
    call: { to: string; how: string; readBack: boolean },
  ): Promise<void> {
    return this.store.transaction(async (tx) => {
      await this.openAlert(tx, orderId);
      if (!call.readBack) {
        throw new ApiException(
          'RESULT.READ_BACK',
          'Ask them to read the result back',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      await tx.criticalAlert.update({
        where: { orderId },
        data: {
          calledAt: new Date(),
          calledById: actorId,
          calledTo: call.to,
          calledHow: call.how,
          readBack: true,
        },
      });
    });
  }

  /** The doctor knows, and says what happens next. */
  acknowledge(
    orderId: string,
    actorId: string,
    { action, first }: { action: string; first?: boolean },
  ): Promise<void> {
    return this.store.transaction(async (tx) => {
      const { visitId } = await this.openAlert(tx, orderId);
      await tx.criticalAlert.update({
        where: { orderId },
        data: { acknowledgedAt: new Date(), acknowledgedById: actorId, action },
      });
      const { state } = await this.store.read(tx, visitId);
      if (first && state.status === 'OPEN' && !state.urgent) {
        await this.store.move(
          tx,
          visitId,
          { type: 'SET_URGENT', urgent: true },
          actorId,
        );
      }
    });
  }

  private async openAlert(tx: Tx, orderId: string): Promise<CriticalAlert> {
    const alert = await tx.criticalAlert.findUnique({ where: { orderId } });
    if (alert && !alert.acknowledgedAt) return alert;
    throw new ApiException(
      'RESULT.NO_ALERT',
      'Nothing dangerous is open for this order',
      HttpStatus.CONFLICT,
    );
  }

  // ── Procedures ─────────────────────────────────────────────────────────

  /** Done now. With a time to watch the patient the order stays open until its end. */
  doProcedure(
    orderId: string,
    actorId: string,
    input: ProcedureInput,
  ): Promise<void> {
    return this.store.transaction(async (tx) => {
      const { visitId } = await this.find(tx, orderId);
      await this.store.read(tx, visitId);
      const { service, visit } = await tx.visitServiceOrder.findUniqueOrThrow({
        where: { id: orderId },
        include: {
          service: true,
          visit: { select: { patientProfile: true } },
        },
      });
      await this.checkProcedure(
        tx,
        input,
        service,
        visit!.patientProfile.allergyStatus,
      );
      await this.store.move(
        tx,
        visitId,
        { type: 'START_ORDER', orderId },
        actorId,
      );
      const minutes = input.observeMinutes ?? service?.observeMinutes ?? 0;
      const now = new Date();
      const data = {
        consentBy: input.consentBy,
        consentRelation: input.consentRelation,
        note: input.note,
        doneAt: now,
        doneById: actorId,
        observeUntil: minutes ? new Date(+now + minutes * 60_000) : null,
        endedAt: minutes ? null : now,
        medicines: {
          create: (input.medicines ?? []).map(({ expiry, ...medicine }) => ({
            ...medicine,
            expiry: expiry ? new Date(expiry) : null,
          })),
        },
      };
      await tx.procedureRecord.deleteMany({ where: { orderId } });
      await tx.procedureRecord.create({ data: { ...data, orderId } });
      await tx.visitServiceOrder.update({
        where: { id: orderId },
        data: { performedBy: actorId, resultText: input.note },
      });
      if (!minutes) await this.finish(tx, visitId, orderId, actorId);
    });
  }

  private async checkProcedure(
    tx: Tx,
    { consentBy, medicines = [] }: ProcedureInput,
    service: { invasive: boolean; usesMedicine: boolean } | null,
    allergyStatus: string,
  ): Promise<void> {
    const refuse = (code: string, reason: string) => {
      throw new ApiException(code, reason, HttpStatus.UNPROCESSABLE_ENTITY);
    };
    if (service?.invasive && !consentBy?.trim()) {
      refuse('PROCEDURE.CONSENT_NEEDED', 'Nobody has agreed yet');
    }
    if (!service?.usesMedicine) return;
    if (allergyStatus === 'UNKNOWN') {
      refuse('PROCEDURE.ALLERGIES_FIRST', 'Ask about allergies first');
    }
    const today = getClinicTodayUtc();
    const complete = medicines.some((m) => m.name && m.lot && m.expiry);
    if (!complete) {
      refuse('PROCEDURE.MEDICINE_NEEDED', 'Name, batch and date are needed');
    }
    if (medicines.some((m) => m.expiry && new Date(m.expiry) < today)) {
      refuse('PROCEDURE.EXPIRED', 'The medicine is past its date');
    }
    const lots = medicines.flatMap((m) => m.lot?.trim() ?? []);
    const recalled = await tx.medicineBatch.findFirst({
      where: {
        heldAt: { not: null },
        OR: lots.map((lot) => ({
          lot: { equals: lot, mode: 'insensitive' as const },
        })),
      },
    });
    if (recalled) refuse('PROCEDURE.RECALLED', 'This batch is recalled');
  }

  /** The patient may go on. A reaction is told to the doctor at once. */
  endObservation(
    orderId: string,
    actorId: string,
    { reaction, earlyReason }: { reaction?: string; earlyReason?: string },
  ): Promise<{ visitId: string; alert: CriticalAlert | null }> {
    return this.store.transaction(async (tx) => {
      const { visitId } = await this.find(tx, orderId);
      const { state } = await this.store.read(tx, visitId);
      const record = await tx.procedureRecord.findUnique({
        where: { orderId },
      });
      if (!record || record.endedAt) {
        throw new ApiException(
          'PROCEDURE.NOT_OBSERVING',
          'Nobody is being watched for this procedure',
          HttpStatus.CONFLICT,
        );
      }
      const now = new Date();
      const early = !!record.observeUntil && record.observeUntil > now;
      if (early && !reaction && !earlyReason?.trim()) {
        throw new ApiException(
          'PROCEDURE.EARLY_REASON',
          'Say why the observation ends early',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      await tx.procedureRecord.update({
        where: { orderId },
        data: {
          endedAt: now,
          endedById: actorId,
          reaction,
          endedEarlyReason: early ? earlyReason : null,
        },
      });
      if (reaction) {
        await tx.visitServiceOrder.update({
          where: { id: orderId },
          data: { isAbnormal: true, abnormalNote: reaction },
        });
      }
      const alert = reaction
        ? await this.raise(tx, {
            orderId,
            visitId,
            doctorId: state.currentDoctorId,
            finding: reaction,
            raisedById: actorId,
          })
        : null;
      await this.finish(tx, visitId, orderId, actorId);
      return { visitId, alert };
    });
  }

  private async finish(
    tx: Tx,
    visitId: string,
    orderId: string,
    actorId: string,
  ): Promise<void> {
    await this.store.move(tx, visitId, { type: 'RESULT', orderId }, actorId);
    await tx.visitServiceOrder.update({
      where: { id: orderId },
      data: { resultById: actorId },
    });
  }

  /** What a result means, in the doctor's words for the patient. */
  /**
   * Fixed with the signature, except what is still missing: a result can come
   * later, and a critical one stays hidden from the patient without this.
   */
  explain(orderId: string, explanation: string): Promise<void> {
    return this.store.transaction(async (tx) => {
      const { visitId, explanation: before } = await this.find(tx, orderId);
      const { state } = await this.store.read(tx, visitId);
      if (state.signed && before?.trim()) {
        throw new ApiException(
          'VISIT.ENDED',
          'The record with this result is signed',
          HttpStatus.CONFLICT,
        );
      }
      await tx.visitServiceOrder.update({
        where: { id: orderId },
        data: { explanation },
      });
    });
  }

  // ── Not done ───────────────────────────────────────────────────────────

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
      select: {
        visitId: true,
        explanation: true,
        progress: true,
        serviceId: true,
      },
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
    return { ...order, visitId: order.visitId };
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
    radiation?: boolean;
  },
  performedBy?: string | null,
) => ({
  serviceId: service.id,
  name: service.name,
  performerType: service.performerType,
  isProcedure: service.isProcedure ?? false,
  radiation: service.radiation ?? false,
  price: Number(service.price),
  performedBy,
});
