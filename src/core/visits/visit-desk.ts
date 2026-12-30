import { HttpStatus, Injectable } from '@nestjs/common';
import { PaymentMethod, Prisma, StaffRole } from '@prisma/client';
import { randomUUID } from 'crypto';
import { ApiException } from 'src/common/exceptions/api.exception';
import { getClinicTodayUtc } from 'src/common/utils/date.util';
import { PrismaService } from '../database/prisma/prisma.service';
import { lockDoctor } from '../database/row-lock';
import { priorityOf } from './visit-queue';
import { OrderInput, VisitStore } from './visit-store';

type Tx = Prisma.TransactionClient;

export interface WalkInInput {
  patientProfileId: string;
  doctorId: string;
  urgent?: boolean;
  pregnant?: boolean;
  services: OrderInput[];
}

export interface ReferralInput {
  doctorId: string;
  /** The invited doctor gives an opinion and sends the patient back. */
  back: boolean;
  question?: string;
}

export interface PaymentInput {
  chargeIds: string[];
  /** What the cashier saw on the screen, in dong. */
  amount: number;
  method: PaymentMethod;
  transactionRef?: string;
  note?: string;
}

const DEFAULT_WALK_INS = 10;

/** What people at the desk and doctors do that needs a price or a doctor looked up. */
@Injectable()
export class VisitDesk {
  constructor(
    private readonly prisma: PrismaService,
    private readonly store: VisitStore,
  ) {}

  /** A patient without an appointment. */
  walkIn(input: WalkInInput, actorId: string): Promise<string> {
    return this.store.transaction(async (tx) => {
      const { doctorId, patientProfileId, urgent = false } = input;
      const today = getClinicTodayUtc();
      await this.requireDoctor(tx, doctorId);
      await lockDoctor(tx, doctorId);
      if (!urgent) await this.requirePlace(tx, doctorId, today);
      await this.requireNotHere(tx, patientProfileId, today);
      const { visitId } = await this.store.arrive(
        tx,
        {
          bookingId: null,
          patientProfileId,
          doctorId,
          visitDate: today,
          urgent,
          pregnant: input.pregnant,
          directServices: input.services,
        },
        actorId,
      );
      return visitId;
    });
  }

  /** Emergencies are never refused for want of a place. */
  private async requirePlace(
    tx: Tx,
    doctorId: string,
    day: Date,
  ): Promise<void> {
    const [slot, bookings, visits] = await Promise.all([
      tx.doctorScheduleSlot.findFirst({
        where: { doctorId, date: day, isActive: true },
        select: { maxQueueSize: true },
      }),
      tx.booking.count({
        where: {
          doctorId,
          bookingDate: day,
          isPreBooked: false,
          status: { notIn: ['CANCELLED', 'NO_SHOW'] },
        },
      }),
      tx.visit.count({ where: { doctorId, visitDate: day, bookingId: null } }),
    ]);
    const max = slot?.maxQueueSize ?? DEFAULT_WALK_INS;
    if (bookings + visits < max) return;
    throw new ApiException(
      'QUEUE.FULL',
      `The doctor takes no more walk-in patients today (max ${max})`,
      HttpStatus.CONFLICT,
      'The visit was not opened',
      { max },
    );
  }

  private async requireNotHere(
    tx: Tx,
    patientProfileId: string,
    day: Date,
  ): Promise<void> {
    const open = await tx.visit.findFirst({
      where: { patientProfileId, visitDate: day, status: 'OPEN' },
      select: { id: true },
    });
    if (!open) return;
    throw new ApiException(
      'VISIT.ALREADY_OPEN',
      'The patient already has an open visit today',
      HttpStatus.CONFLICT,
    );
  }

  private async requireDoctor(tx: Tx, doctorId: string): Promise<void> {
    const doctor = await tx.user.findFirst({
      where: {
        id: doctorId,
        isActive: true,
        deletedAt: null,
        roles: { has: StaffRole.DOCTOR },
      },
      select: { id: true },
    });
    if (doctor) return;
    throw new ApiException(
      'BOOKING.DOCTOR_NOT_FOUND',
      'Doctor not found',
      HttpStatus.NOT_FOUND,
    );
  }

  /** Emergency or not, pregnant or not: both change the place in the queue. */
  setPriority(
    visitId: string,
    { urgent, pregnant }: { urgent?: boolean; pregnant?: boolean },
    actorId: string,
  ): Promise<void> {
    return this.store.transaction(async (tx) => {
      const { row, state } = await this.store.read(tx, visitId);
      if (urgent !== undefined && urgent !== state.urgent) {
        await this.store.move(
          tx,
          visitId,
          { type: 'SET_URGENT', urgent },
          actorId,
        );
      }
      if (pregnant !== undefined) {
        const { dateOfBirth } = await tx.patientProfile.findUniqueOrThrow({
          where: { id: row.patientProfileId },
          select: { dateOfBirth: true },
        });
        await tx.visit.update({
          where: { id: visitId },
          data: {
            pregnant,
            priorityReason: priorityOf(
              { dateOfBirth, pregnant },
              row.visitDate,
            ),
          },
        });
      }
    });
  }

  /** To another specialty, by the doctor in charge or asked for at the desk. */
  refer(
    visitId: string,
    byId: string,
    atDesk: boolean,
    { doctorId, back, question }: ReferralInput,
  ): Promise<void> {
    return this.store.transaction(async (tx) => {
      await this.requireDoctor(tx, doctorId);
      const { row } = await this.store.read(tx, visitId);
      const { secondDoctorFeePercent } = await this.store.config(tx);
      const isWrongRoom =
        !back && !atDesk && !(await this.hasNotes(tx, visitId));
      const fee = isWrongRoom
        ? null // Nobody examined anything yet: one fee is enough
        : await this.store.consultationFee(
            tx,
            doctorId,
            null,
            secondDoctorFeePercent,
          );
      await this.store.move(
        tx,
        visitId,
        {
          type: 'REFER',
          byId: atDesk ? row.doctorId : byId,
          atDesk,
          doctorId,
          back,
          fee,
        },
        byId,
        { detail: question ? { question } : {} },
      );
      if (question) {
        await tx.visitDoctor.update({
          where: { visitId_doctorId: { visitId, doctorId } },
          data: { question },
        });
      }
    });
  }

  private async hasNotes(tx: Tx, visitId: string): Promise<boolean> {
    const record = await tx.medicalRecord.findUnique({
      where: { visitId },
      select: {
        illnessHistory: true,
        clinicalFindings: true,
        diagnosisName: true,
      },
    });
    return Object.values(record ?? {}).some((text) => !!text);
  }

  /** Before the first doctor saw the patient. */
  changeDoctor(
    visitId: string,
    doctorId: string,
    actorId: string,
  ): Promise<void> {
    return this.store.transaction(async (tx) => {
      await this.requireDoctor(tx, doctorId);
      const { state } = await this.store.read(tx, visitId);
      const fee = state.directService
        ? null
        : await this.store.consultationFee(tx, doctorId);
      await this.store.move(
        tx,
        visitId,
        { type: 'CHANGE_DOCTOR', doctorId, fee },
        actorId,
      );
    });
  }

  addCharge(
    visitId: string,
    charge: { name: string; unitPrice: number; quantity: number },
    actorId: string,
  ): Promise<void> {
    return this.store.transaction(async (tx) => {
      await this.store.move(
        tx,
        visitId,
        {
          type: 'ADD_CHARGE',
          charge: {
            id: randomUUID(),
            kind: 'OTHER',
            refId: null,
            name: charge.name,
            quantity: charge.quantity,
            listPrice: charge.unitPrice * charge.quantity,
          },
        },
        actorId,
      );
    });
  }

  /** A receipt for the lines that are paid, or for those given back. */
  receipt(
    visitId: string,
    type: 'PAY' | 'REFUND',
    { chargeIds, amount, method, transactionRef, note }: PaymentInput,
    actorId: string,
  ): Promise<string> {
    return this.store.transaction(async (tx) => {
      const { state } = await this.store.read(tx, visitId);
      const due = state.charges
        .filter((c) => chargeIds.includes(c.id))
        .reduce((sum, c) => sum + c.amount, 0);
      if (due !== amount) {
        // A line changed after the cashier told the patient the amount
        throw new ApiException(
          'BILLING.AMOUNT_CHANGED',
          `The amount is ${due} now`,
          HttpStatus.CONFLICT,
          'No money was booked',
          { amount: due },
        );
      }
      const { receipt } = await this.store.move(
        tx,
        visitId,
        { type, chargeIds: [...new Set(chargeIds)] },
        actorId,
        { payment: { method, transactionRef, note } },
      );
      return receipt!.id;
    });
  }

  /** The owner changed how the clinic works: patients who are here follow. */
  async settingsChanged(actorId: string): Promise<void> {
    const visits = await this.prisma.visit.findMany({
      where: { status: { in: ['OPEN', 'CLINICALLY_FINISHED'] } },
      select: { id: true },
    });
    for (const { id } of visits) {
      await this.store.transaction((tx) =>
        this.store.move(tx, id, { type: 'SETTINGS_CHANGED' }, actorId),
      );
    }
  }
}
