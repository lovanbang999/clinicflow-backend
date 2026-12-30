import { DEFAULT_LOCALE } from 'src/common/i18n/locale';
import { translate } from 'src/common/i18n/translate';
import { HttpStatus, Injectable } from '@nestjs/common';
import {
  BookingPriority,
  AppointmentStatus,
  BookingStatus,
  ChargeItem,
  InvoiceStatus,
  InvoiceType,
  PaymentMethod,
  PerformerType,
  Prisma,
  Receipt,
  ServiceOrderStatus,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { ApiException } from 'src/common/exceptions/api.exception';
import {
  getClinicCompactDateString,
  getClinicTodayUtc,
} from 'src/common/utils/date.util';
import { formatSequenceCode } from 'src/common/utils/code.util';
import { FLOW_CATEGORY, FlowConfig, readFlowConfig } from './flow-config';
import {
  FlowCharge,
  NewCharge,
  NewOrder,
  VisitEvent,
  VisitState,
  arrive,
  moveVisit,
} from './visit-flow';
import {
  RecordProgress,
  invoiceTypeOf,
  isOnInvoice,
  legacyBookingStatus,
  legacyOrderStatus,
  legacyVisitStep,
} from './visit-legacy';
import { mayBePregnant, priorityOf } from './visit-queue';
import { PrismaService } from '../database/prisma/prisma.service';
import { lockDoctor, lockVisit } from '../database/row-lock';
import { SequenceService } from '../database/sequence.service';

type Tx = Prisma.TransactionClient;

/** What an order needs besides its place in the flow. */
export interface OrderInput {
  /** Already in the table: chosen when the appointment was made. */
  plannedId?: string;
  serviceId: string | null;
  name: string;
  performerType: PerformerType;
  isProcedure: boolean;
  price: number;
  performedBy?: string | null;
  note?: string | null;
  sentOutTo?: string | null;
  expectedAt?: Date | null;
  /** The same test again in this visit: why. */
  repeatReason?: string | null;
  /** Uses X-rays: somebody has asked whether the patient is pregnant. */
  radiation?: boolean;
  radiationReason?: string | null;
}

export interface ArrivalInput {
  /** Null for a patient who came without a booking. */
  bookingId: string | null;
  patientProfileId: string;
  doctorId: string;
  visitDate: Date;
  urgent: boolean;
  pregnant?: boolean | null;
  /** Services the patient came for: no consultation fee. */
  patientNotes?: string;
  directServices?: OrderInput[];
}

export interface MoveDetails {
  /** Kept with the event, for whoever reads the history of the visit. */
  detail?: Prisma.InputJsonObject;
  /** Why the visit ended early. */
  endReason?: string;
  /** Required by PAY and REFUND: every movement of money has a receipt. */
  payment?: {
    method: PaymentMethod;
    transactionRef?: string;
    note?: string;
    /** What the patient handed over, for the change on the receipt. */
    cashGiven?: number;
    idempotencyKey?: string;
  };
}

export interface Moved {
  visitId: string;
  before: VisitState;
  state: VisitState;
  receipt: Receipt | null;
}

const visitRows = {
  orders: { orderBy: { createdAt: 'asc' } },
  charges: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
  doctors: { orderBy: { createdAt: 'asc' } },
  medicalRecord: {
    select: {
      id: true,
      diagnosedAt: true,
      prescribedAt: true,
      visitStep: true,
      prescription: { select: { id: true, dispenseStatus: true } },
    },
  },
  booking: { select: { id: true, status: true, priority: true } },
} as const satisfies Prisma.VisitInclude;

type VisitRow = Prisma.VisitGetPayload<{ include: typeof visitRows }>;

/**
 * The only code that writes the state of a visit. Every change locks the visit,
 * asks visit-flow.ts, saves the difference, adds an event, and works out the
 * columns and invoices the old screens read. See docs/adr/0001.
 */
@Injectable()
export class VisitStore {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequence: SequenceService,
  ) {}

  /** Several changes that belong together. */
  transaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(work, { timeout: 15_000 });
  }

  async config(tx: Tx = this.prisma): Promise<FlowConfig> {
    return readFlowConfig(
      await tx.systemConfig.findMany({
        where: { category: FLOW_CATEGORY },
        select: { key: true, value: true },
      }),
    );
  }

  async visitIdOfBooking(
    bookingId: string,
    tx: Tx = this.prisma,
  ): Promise<string | null> {
    const visit = await tx.visit.findUnique({
      where: { bookingId },
      select: { id: true },
    });
    return visit?.id ?? null;
  }

  /** Does this doctor have somebody in the room now? Lock the doctor first. */
  async isDoctorBusy(
    tx: Tx,
    doctorId: string,
    exceptVisitId?: string,
  ): Promise<boolean> {
    const other = await tx.visit.findFirst({
      where: {
        currentDoctorId: doctorId,
        status: 'OPEN',
        station: 'WITH_DOCTOR',
        // A visit somebody forgot to finish yesterday does not block today
        visitDate: { gte: getClinicTodayUtc() },
        ...(exceptVisitId && { id: { not: exceptVisitId } }),
      },
      select: { id: true },
    });
    return other !== null;
  }

  // ── Arriving ───────────────────────────────────────────────────────────

  /** Opens the visit with its record, fee and place in the queue. */
  async arrive(
    tx: Tx,
    input: ArrivalInput,
    actorId: string | null,
  ): Promise<{ visitId: string; state: VisitState }> {
    // Two desks checking in the same patient: the second waits here, then finds the visit
    await lockDoctor(tx, input.doctorId);
    const { bookingId } = input;
    if (bookingId && (await this.visitIdOfBooking(bookingId, tx))) {
      throw new ApiException(
        'BOOKING.ALREADY_IN_QUEUE',
        'The patient has already arrived',
        HttpStatus.CONFLICT,
      );
    }

    if (bookingId) await this.requireExpected(tx, bookingId);

    const config = await this.config(tx);
    const patient = await tx.patientProfile.findUniqueOrThrow({
      where: { id: input.patientProfileId },
      select: { dateOfBirth: true },
    });
    const direct =
      input.directServices ?? (await this.plannedServices(tx, bookingId));
    const fees = direct.length
      ? []
      : await this.feesOnArrival(tx, input, config);
    const orders = direct.map((order) => this.newOrder(order));

    const [fee = null, ...extra] = fees.map((f) => f.charge);
    let state = arrive(
      {
        doctorId: input.doctorId,
        urgent: input.urgent,
        directService: direct.length > 0,
        hasVitals: false,
        fee,
        orders: orders.map((o) => o.flow),
      },
      config,
    );
    for (const charge of extra) {
      state = this.decide(state, { type: 'ADD_CHARGE', charge }, config);
    }

    const visitId = randomUUID();
    const prefix = `V-${input.visitDate.toISOString().slice(0, 10).replace(/-/g, '')}-`;
    const pregnant = input.pregnant ?? null;
    await tx.visit.create({
      data: {
        id: visitId,
        code: formatSequenceCode(
          prefix,
          await this.sequence.generateNextSequence(prefix, tx),
        ),
        bookingId,
        patientProfileId: input.patientProfileId,
        visitDate: input.visitDate,
        patientNotes: input.patientNotes,
        pregnant,
        priorityReason: priorityOf(
          { dateOfBirth: patient.dateOfBirth, pregnant },
          input.visitDate,
        ),
        createdById: actorId,
        ...this.columns(state),
      },
    });
    const owner = {
      visitId,
      patientProfileId: input.patientProfileId,
      doctorId: input.doctorId,
    };
    // Services chosen when the appointment was made already have a record
    const record = bookingId
      ? await tx.medicalRecord.upsert({
          where: { bookingId },
          create: { ...owner, bookingId },
          update: owner,
          select: { id: true },
        })
      : await tx.medicalRecord.create({ data: owner, select: { id: true } });
    await tx.visitDoctor.createMany({
      data: state.doctors.map((d) => ({ visitId, ...d })),
    });
    await this.createOrders(tx, {
      visitId,
      bookingId,
      patientProfileId: input.patientProfileId,
      medicalRecordId: record.id,
      orderedBy: input.doctorId,
      orders,
    });
    await tx.chargeItem.createMany({
      data: state.charges.map((c) => ({
        visitId,
        ...c,
        invoiceItemId: fees.find((f) => f.charge.id === c.id)?.invoiceItemId,
      })),
    });
    await this.logEvent(tx, visitId, 'ARRIVE', actorId, {
      urgent: input.urgent,
    });
    if (bookingId) {
      await tx.invoice.updateMany({ where: { bookingId }, data: { visitId } });
      await this.joinQueue(tx, bookingId, input);
    }
    await this.copyToInvoices(tx, visitId, state, null);
    await this.copyToOldColumns(tx, visitId, state, actorId);
    return { visitId, state };
  }

  private async requireExpected(tx: Tx, bookingId: string): Promise<void> {
    const booking = await tx.booking.findUniqueOrThrow({
      where: { id: bookingId },
      select: { appointment: true },
    });
    if (booking.appointment !== AppointmentStatus.BOOKED) {
      throw new ApiException(
        'BOOKING.INVALID_STATUS',
        'This appointment is over or cancelled',
        HttpStatus.CONFLICT,
      );
    }
  }

  /** An appointment for named services: they are kept until the patient comes. */
  async planServices(
    tx: Tx,
    booking: { id: string; patientProfileId: string; doctorId: string },
    services: OrderInput[],
  ): Promise<void> {
    const { id: bookingId, patientProfileId, doctorId } = booking;
    const record = await tx.medicalRecord.create({
      data: { bookingId, patientProfileId, doctorId },
      select: { id: true },
    });
    await this.createOrders(tx, {
      visitId: null,
      bookingId,
      patientProfileId,
      medicalRecordId: record.id,
      orderedBy: doctorId,
      orders: services.map((service) => this.newOrder(service)),
    });
  }

  private async plannedServices(
    tx: Tx,
    bookingId: string | null,
  ): Promise<OrderInput[]> {
    if (!bookingId) return [];
    const orders = await tx.visitServiceOrder.findMany({
      where: { bookingId, visitId: null },
      include: { service: true },
      orderBy: { createdAt: 'asc' },
    });
    return orders.map((o) => ({
      plannedId: o.id,
      serviceId: o.serviceId,
      name: o.serviceName,
      performerType: o.performerType,
      isProcedure: o.service?.isProcedure ?? false,
      price: Number(o.service?.price ?? 0),
      performedBy: o.performedBy,
    }));
  }

  /**
   * The consultation fee. A booking with a service has an invoice since it was
   * made: its lines become the charges, at the price agreed then.
   */
  private async feesOnArrival(
    tx: Tx,
    input: ArrivalInput,
    config: FlowConfig,
  ): Promise<{ charge: NewCharge; invoiceItemId?: string }[]> {
    const { bookingId, doctorId } = input;
    const agreed = bookingId
      ? await tx.invoiceItem.findMany({
          where: {
            charge: null,
            invoice: {
              bookingId,
              status: { notIn: ['CANCELLED', 'REFUNDED'] },
            },
          },
          orderBy: { sortOrder: 'asc' },
        })
      : [];
    if (agreed.length > 0) {
      const lines = agreed.map((item, i) => ({
        invoiceItemId: item.id,
        charge: {
          id: randomUUID(),
          kind: i === 0 ? ('CONSULTATION' as const) : ('OTHER' as const),
          refId: i === 0 ? doctorId : null,
          name: item.itemName,
          quantity: item.quantity,
          listPrice: Math.round(Number(item.totalPrice)),
        },
      }));
      const [first] = lines;
      Object.assign(
        first.charge,
        await this.followUpOffer(tx, input, config, first.charge.listPrice),
      );
      return lines;
    }

    const booking = bookingId
      ? await tx.booking.findUnique({
          where: { id: bookingId },
          select: { service: { select: { name: true, price: true } } },
        })
      : null;
    const fee = await this.consultationFee(tx, doctorId, booking?.service);
    const offer = await this.followUpOffer(tx, input, config, fee.listPrice);
    return [{ charge: { ...fee, ...offer } }];
  }

  /** What this doctor's consultation costs, as a new line. */
  async consultationFee(
    tx: Tx,
    doctorId: string,
    service?: { name: string; price: Prisma.Decimal } | null,
    percent = 100,
  ): Promise<NewCharge> {
    const profile = service
      ? null
      : await tx.doctorProfile.findUnique({
          where: { userId: doctorId },
          select: { consultationFee: true },
        });
    const price = Number(service?.price ?? profile?.consultationFee ?? 0);
    return {
      id: randomUUID(),
      kind: 'CONSULTATION',
      refId: doctorId,
      name: service?.name ?? translate(DEFAULT_LOCALE, 'receipt.consultation'),
      listPrice: Math.round((price * percent) / 100),
    };
  }

  /** Back to the same doctor on the agreed day, or a little later: a lower fee. */
  private async followUpOffer(
    tx: Tx,
    input: ArrivalInput,
    config: FlowConfig,
    listPrice: number,
  ): Promise<Pick<NewCharge, 'discount' | 'discountReason'>> {
    if (config.followUpFeePercent >= 100) return {};
    const last = await tx.medicalRecord.findFirst({
      where: {
        patientProfileId: input.patientProfileId,
        doctorId: input.doctorId,
        followUpDate: { not: null },
        signedAt: { not: null },
      },
      orderBy: { signedAt: 'desc' },
      select: { followUpDate: true },
    });
    const daysLate = last?.followUpDate
      ? (input.visitDate.getTime() - last.followUpDate.getTime()) / 86_400_000
      : Infinity;
    if (daysLate > config.followUpGraceDays) return {};
    const pays =
      Math.round((listPrice * config.followUpFeePercent) / 1e5) * 1e3;
    const discount = Math.max(0, listPrice - pays);
    return discount > 0 ? { discount, discountReason: 'FOLLOW_UP' } : {};
  }

  private async joinQueue(
    tx: Tx,
    bookingId: string,
    { doctorId, visitDate }: ArrivalInput,
  ): Promise<void> {
    const booking = await tx.booking.findUniqueOrThrow({
      where: { id: bookingId },
      select: { isPreBooked: true, startTime: true },
    });
    const [last, waiting] = await Promise.all([
      tx.bookingQueue.findFirst({
        where: { doctorId, queueDate: visitDate },
        orderBy: { queuePosition: 'desc' },
        select: { queuePosition: true },
      }),
      tx.visit.count({
        where: {
          currentDoctorId: doctorId,
          visitDate,
          status: 'OPEN',
          station: { in: ['WAITING_VITALS', 'WAITING_DOCTOR'] },
        },
      }),
    ]);
    await tx.bookingQueue.create({
      data: {
        bookingId,
        doctorId,
        queueDate: visitDate,
        queuePosition: (last?.queuePosition ?? 0) + 1,
        estimatedWaitMinutes: Math.max(0, waiting - 1) * 30,
        isPreBooked: booking.isPreBooked,
        scheduledTime: booking.startTime,
      },
    });
  }

  /** TAKE: one patient at a time in each doctor's room. */
  async take(
    tx: Tx,
    visitId: string,
    doctorId: string,
    early = false,
  ): Promise<Moved> {
    await lockDoctor(tx, doctorId);
    const doctorBusy = await this.isDoctorBusy(tx, doctorId, visitId);
    return this.move(
      tx,
      visitId,
      { type: 'TAKE', doctorId, doctorBusy, early },
      doctorId,
    );
  }

  /** TAKE, unless the patient is already in the room, or may be at the tests. */
  async withDoctor(
    tx: Tx,
    visitId: string,
    doctorId: string,
    { orAtTests = false } = {},
  ): Promise<void> {
    await lockDoctor(tx, doctorId);
    const { station } = (await this.read(tx, visitId)).state;
    if (station === 'WITH_DOCTOR') return;
    if (station === 'DIAGNOSTICS' && orAtTests) return;
    await this.take(tx, visitId, doctorId);
  }

  /** The visit of a booking. Whoever works on it before check-in checks it in. */
  async visitOfBooking(
    tx: Tx,
    bookingId: string,
    actorId: string | null,
  ): Promise<string> {
    const visitId = await this.visitIdOfBooking(bookingId, tx);
    if (visitId) return visitId;
    const booking = await tx.booking.findUniqueOrThrow({
      where: { id: bookingId },
      select: {
        patientProfileId: true,
        doctorId: true,
        bookingDate: true,
        priority: true,
      },
    });
    // Somebody else may be checking the patient in at this moment
    await lockDoctor(tx, booking.doctorId);
    const openedMeanwhile = await this.visitIdOfBooking(bookingId, tx);
    if (openedMeanwhile) return openedMeanwhile;
    const arrived = await this.arrive(
      tx,
      {
        bookingId,
        patientProfileId: booking.patientProfileId,
        doctorId: booking.doctorId,
        visitDate: booking.bookingDate,
        urgent: booking.priority === BookingPriority.EMERGENCY,
      },
      actorId,
    );
    return arrived.visitId;
  }

  /** After a change of the record that the old columns follow. */
  async refreshOldColumns(tx: Tx, visitId: string, actorId: string) {
    const { state } = await this.read(tx, visitId);
    await this.copyToOldColumns(tx, visitId, state, actorId);
  }

  // ── Moving ─────────────────────────────────────────────────────────────

  /** Reads and locks a visit. Everything after this sees it unchanged. */
  async read(
    tx: Tx,
    visitId: string,
  ): Promise<{ row: VisitRow; state: VisitState }> {
    await lockVisit(tx, visitId);
    const row = await tx.visit.findUnique({
      where: { id: visitId },
      include: visitRows,
    });
    if (!row) {
      throw new ApiException(
        'VISIT.NOT_FOUND',
        'Visit not found',
        HttpStatus.NOT_FOUND,
      );
    }
    return { row, state: this.stateOf(row) };
  }

  /** Applies one event, or stops with the reason it is not possible. */
  async move(
    tx: Tx,
    visitId: string,
    event: VisitEvent,
    actorId: string | null,
    details: MoveDetails = {},
  ): Promise<Moved> {
    const { row, state: before } = await this.read(tx, visitId);
    const state = this.decide(before, event, await this.config(tx));
    const receipt =
      event.type === 'PAY' || event.type === 'REFUND'
        ? await this.save(tx, row, before, state, actorId, details, {
            kind: event.type === 'PAY' ? 'PAYMENT' : 'REFUND',
            chargeIds: event.chargeIds,
          })
        : await this.save(tx, row, before, state, actorId, details);
    await this.logEvent(tx, visitId, event.type, actorId, {
      ...this.about(event),
      ...details.detail,
      ...(details.endReason && { reason: details.endReason }),
      ...(receipt && { receipt: receipt.number }),
    });
    return { visitId, before, state, receipt };
  }

  /** ORDER, with everything the orders need besides their place in the flow. */
  async order(
    tx: Tx,
    visitId: string,
    doctorId: string,
    inputs: OrderInput[],
  ): Promise<Moved & { orderIds: string[] }> {
    const { row, state: before } = await this.read(tx, visitId);
    await this.checkOrders(tx, row, inputs);
    const orders = inputs.map((input) => this.newOrder(input));
    const event: VisitEvent = {
      type: 'ORDER',
      doctorId,
      orders: orders.map((o) => o.flow),
    };
    const state = this.decide(before, event, await this.config(tx));
    await this.createOrders(tx, {
      visitId,
      bookingId: row.bookingId,
      patientProfileId: row.patientProfileId,
      medicalRecordId: row.medicalRecord!.id,
      orderedBy: doctorId,
      orders,
    });
    await this.save(tx, row, before, state, doctorId, {});
    await this.logEvent(tx, visitId, 'ORDER', doctorId, {
      orders: inputs.map((o) => o.name),
    });
    const orderIds = orders.map((o) => o.flow.id);
    return { visitId, before, state, receipt: null, orderIds };
  }

  /** What has to be asked or explained before something is ordered. */
  private async checkOrders(
    tx: Tx,
    row: VisitRow,
    inputs: OrderInput[],
  ): Promise<void> {
    const again = inputs.find(
      (input) =>
        input.serviceId &&
        !input.repeatReason?.trim() &&
        row.orders.some(
          (o) => o.serviceId === input.serviceId && o.progress !== 'NOT_DONE',
        ),
    );
    if (again) {
      throw new ApiException(
        'VISIT.REPEAT_REASON',
        `${again.name} is already ordered in this visit`,
        HttpStatus.CONFLICT,
        'Say why it is done again',
        { service: again.name },
      );
    }
    const xray = inputs.find((input) => input.radiation);
    if (!xray) return;
    const patient = await tx.patientProfile.findUniqueOrThrow({
      where: { id: row.patientProfileId },
      select: { dateOfBirth: true, gender: true },
    });
    if (!mayBePregnant(patient, row.visitDate)) return;
    if (row.pregnant === null) {
      throw new ApiException(
        'VISIT.PREGNANCY_NEEDED',
        'Ask whether the patient is pregnant before an X-ray',
        HttpStatus.CONFLICT,
      );
    }
    if (row.pregnant && !xray.radiationReason?.trim()) {
      throw new ApiException(
        'VISIT.XRAY_REASON',
        'Say why the X-ray is needed in spite of the pregnancy',
        HttpStatus.CONFLICT,
      );
    }
  }

  private decide(
    state: VisitState,
    event: VisitEvent,
    config: FlowConfig,
  ): VisitState {
    const result = moveVisit(state, event, config);
    if (result.ok) return result.state;
    throw new ApiException(
      result.code,
      result.reason,
      result.code.endsWith('_NOT_FOUND')
        ? HttpStatus.NOT_FOUND
        : HttpStatus.CONFLICT,
      'This is not possible now',
      result.params,
    );
  }

  private stateOf(row: VisitRow): VisitState {
    return {
      status: row.status,
      station: row.station,
      doctorId: row.doctorId,
      currentDoctorId: row.currentDoctorId,
      urgent: row.urgent,
      paused: row.pausedAt !== null,
      seen: row.seenAt !== null,
      signed: row.signedAt !== null,
      missedCalls: row.missedCalls,
      directService: row.directService,
      orders: row.orders.map((o) => ({
        id: o.id,
        progress: o.progress,
        sentOut: o.sentOutTo !== null,
        notDoneReason: o.notDoneReason,
      })),
      charges: row.charges.map((c) => this.flowCharge(c)),
      doctors: row.doctors.map(
        ({ doctorId, role, status, invitedById, seen }) => ({
          doctorId,
          role,
          status,
          invitedById,
          seen,
        }),
      ),
      dispense:
        (row.status === 'CLINICALLY_FINISHED' || row.status === 'CLOSED'
          ? row.medicalRecord?.prescription?.dispenseStatus
          : null) ?? null,
    };
  }

  private flowCharge(c: ChargeItem): FlowCharge {
    const { id, kind, refId, name, quantity, listPrice } = c;
    const { discount, discountReason, amount, status, refundDue } = c;
    return {
      id,
      kind,
      refId,
      name,
      quantity,
      listPrice,
      discount,
      discountReason,
      amount,
      status,
      refundDue,
    };
  }

  private columns(state: VisitState, row?: VisitRow) {
    const now = new Date();
    const since = (is: boolean, was?: Date | null) =>
      is ? (was ?? now) : null;
    const ended = state.status === 'CLOSED' || state.status === 'LEFT_EARLY';
    return {
      status: state.status,
      station: state.station,
      doctorId: state.doctorId,
      currentDoctorId: state.currentDoctorId,
      urgent: state.urgent,
      directService: state.directService,
      missedCalls: state.missedCalls,
      pausedAt: since(state.paused, row?.pausedAt),
      seenAt: since(state.seen, row?.seenAt),
      signedAt: since(state.signed, row?.signedAt),
      endedAt: since(ended, row?.endedAt),
      ...(row &&
        row.station !== state.station &&
        // Interrupted: keeps the place it had
        !state.paused && { stationSince: now }),
    };
  }

  private async save(
    tx: Tx,
    row: VisitRow,
    before: VisitState,
    state: VisitState,
    actorId: string | null,
    details: MoveDetails,
    money?: { kind: 'PAYMENT' | 'REFUND'; chargeIds: string[] },
  ): Promise<Receipt | null> {
    const visitId = row.id;
    await tx.visit.update({
      where: { id: visitId },
      data: {
        ...this.columns(state, row),
        version: { increment: 1 },
        ...(details.endReason !== undefined && {
          endReason: details.endReason,
        }),
      },
    });

    const oldOrders = new Map(before.orders.map((o) => [o.id, o]));
    const keep = new Set(state.orders.map((o) => o.id));
    for (const o of state.orders) {
      const was = oldOrders.get(o.id);
      if (!was || was.progress === o.progress) continue;
      await tx.visitServiceOrder.update({
        where: { id: o.id },
        data: {
          progress: o.progress,
          notDoneReason: o.notDoneReason,
          ...(o.progress === 'IN_PROGRESS' && { startedAt: new Date() }),
          ...(o.progress === 'SEEN' && { seenAt: new Date() }),
        },
      });
    }

    await this.saveDoctors(tx, visitId, before, state);
    await this.saveCharges(tx, visitId, before, state, actorId);

    const prescription = row.medicalRecord?.prescription;
    if (prescription && state.dispense && state.dispense !== before.dispense) {
      const handedOut = state.dispense === 'DISPENSED';
      await tx.prescription.update({
        where: { id: prescription.id },
        data: {
          dispenseStatus: state.dispense,
          isFulfilledInternally: handedOut
            ? true
            : state.dispense === 'ELSEWHERE'
              ? false
              : null,
          fulfilledAt: handedOut ? new Date() : null,
        },
      });
    }

    const receipt = money
      ? await this.writeReceipt(tx, visitId, state, actorId, details, money)
      : null;
    // Orders taken back leave the table; charges and events remember them
    const gone = before.orders.filter((o) => !keep.has(o.id)).map((o) => o.id);
    await this.copyToInvoices(tx, visitId, state, receipt);
    if (gone.length > 0) {
      await tx.visitServiceOrder.deleteMany({ where: { id: { in: gone } } });
    }
    await this.copyToOldColumns(tx, visitId, state, actorId);
    return receipt;
  }

  private async saveDoctors(
    tx: Tx,
    visitId: string,
    before: VisitState,
    state: VisitState,
  ): Promise<void> {
    const same = (a: VisitState['doctors'], b: VisitState['doctors']) =>
      JSON.stringify(a) === JSON.stringify(b);
    if (same(before.doctors, state.doctors)) return;
    const now = state.doctors.map((d) => d.doctorId);
    await tx.visitDoctor.deleteMany({
      where: { visitId, doctorId: { notIn: now } },
    });
    for (const doctor of state.doctors) {
      const old = before.doctors.find((d) => d.doctorId === doctor.doctorId);
      if (old && same([old], [doctor])) continue;
      const signedAt =
        doctor.status === 'SIGNED' && old?.status !== 'SIGNED'
          ? { signedAt: new Date() }
          : {};
      await tx.visitDoctor.upsert({
        where: { visitId_doctorId: { visitId, doctorId: doctor.doctorId } },
        create: { visitId, ...doctor, ...signedAt },
        update: { ...doctor, ...signedAt },
      });
    }
  }

  private async saveCharges(
    tx: Tx,
    visitId: string,
    before: VisitState,
    state: VisitState,
    actorId: string | null,
  ): Promise<void> {
    const old = new Map(before.charges.map((c) => [c.id, c]));
    for (const charge of state.charges) {
      const was = old.get(charge.id);
      if (!was) {
        await tx.chargeItem.create({ data: { visitId, ...charge } });
      } else if (JSON.stringify(was) !== JSON.stringify(charge)) {
        await tx.chargeItem.update({
          where: { id: charge.id },
          data: {
            refId: charge.refId,
            discount: charge.discount,
            discountReason: charge.discountReason,
            amount: charge.amount,
            status: charge.status,
            refundDue: charge.refundDue,
            ...(was.discount !== charge.discount && { discountById: actorId }),
          },
        });
      }
    }
  }

  private async writeReceipt(
    tx: Tx,
    visitId: string,
    state: VisitState,
    actorId: string | null,
    { payment }: MoveDetails,
    { kind, chargeIds }: { kind: 'PAYMENT' | 'REFUND'; chargeIds: string[] },
  ): Promise<Receipt> {
    if (!payment || !actorId) {
      throw new Error('Money moves only with a method and a cashier');
    }
    const charges = state.charges.filter((c) => chargeIds.includes(c.id));
    const shiftId = await this.openShift(tx, actorId, payment.method);
    const day = getClinicCompactDateString().slice(2);
    const prefix = `${kind === 'PAYMENT' ? 'PT' : 'PH'}${day}-`;
    const number = formatSequenceCode(
      prefix,
      await this.sequence.generateNextSequence(prefix, tx),
    );
    return tx.receipt.create({
      data: {
        number,
        visitId,
        kind,
        method: payment.method,
        amount: charges.reduce((sum, c) => sum + c.amount, 0),
        transactionRef: payment.transactionRef,
        note: payment.note,
        cashGiven: payment.cashGiven,
        idempotencyKey: payment.idempotencyKey,
        shiftId,
        createdById: actorId,
        lines: {
          create: charges.map((c) => ({
            chargeId: c.id,
            name: c.name,
            quantity: c.quantity,
            listPrice: c.listPrice,
            discount: c.discount,
            amount: c.amount,
          })),
        },
      },
    });
  }

  /** Cash belongs to somebody's drawer. Locked: a shift that is closing takes no more. */
  private async openShift(
    tx: Tx,
    cashierId: string,
    method: PaymentMethod,
  ): Promise<string | null> {
    const [shift] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM cash_shifts
      WHERE "cashierId" = ${cashierId} AND status = 'OPEN' FOR SHARE`;
    if (!shift && method === PaymentMethod.CASH) {
      throw new ApiException(
        'CASHIER.NO_SHIFT',
        'Open a shift before taking or giving back cash',
        HttpStatus.CONFLICT,
        'No money was booked',
      );
    }
    return shift?.id ?? null;
  }

  private newOrder(input: OrderInput): { flow: NewOrder; input: OrderInput } {
    const id = input.plannedId ?? randomUUID();
    return {
      input,
      flow: {
        id,
        isProcedure: input.isProcedure,
        sentOut: !!input.sentOutTo,
        charge: {
          id: randomUUID(),
          kind: input.isProcedure ? 'PROCEDURE' : 'SERVICE',
          refId: id,
          name: input.name,
          listPrice: Math.round(input.price),
        },
      },
    };
  }

  private async createOrders(
    tx: Tx,
    {
      orders,
      ...shared
    }: {
      visitId: string | null;
      bookingId: string | null;
      patientProfileId: string;
      medicalRecordId: string;
      orderedBy: string;
      orders: { flow: NewOrder; input: OrderInput }[];
    },
  ): Promise<void> {
    const planned = orders.flatMap((o) => o.input.plannedId ?? []);
    if (planned.length > 0) {
      await tx.visitServiceOrder.updateMany({
        where: { id: { in: planned } },
        data: { visitId: shared.visitId },
      });
      return;
    }
    const start = Date.now();
    await tx.visitServiceOrder.createMany({
      data: orders.map(({ flow, input }, i) => ({
        ...shared,
        id: flow.id,
        serviceId: input.serviceId,
        serviceName: input.name,
        performerType: input.performerType,
        performedBy: input.performedBy ?? null,
        note: input.note,
        repeatReason: input.repeatReason,
        radiationReason: input.radiationReason,
        sentOutTo: input.sentOutTo,
        expectedAt: input.expectedAt,
        createdAt: new Date(start + i), // Keeps the order they were chosen in
      })),
    });
  }

  private async logEvent(
    tx: Tx,
    visitId: string,
    type: string,
    actorId: string | null,
    detail: Prisma.InputJsonObject,
  ): Promise<void> {
    await tx.visitEvent.create({ data: { visitId, type, actorId, detail } });
  }

  /** Ids and short answers only: the history is not a second medical record. */
  private about(event: VisitEvent): Prisma.InputJsonObject {
    const facts: Record<string, string | number | boolean> = {};
    for (const [key, value] of Object.entries(event) as [string, unknown][]) {
      if (key === 'type') continue;
      if (['string', 'number', 'boolean'].includes(typeof value)) {
        facts[key] = value as string;
      }
    }
    return facts;
  }

  // ── Copies for the screens of before Phase 6 ───────────────────────────

  private async copyToOldColumns(
    tx: Tx,
    visitId: string,
    state: VisitState,
    actorId: string | null,
  ): Promise<void> {
    const row = await tx.visit.findUniqueOrThrow({
      where: { id: visitId },
      include: visitRows,
    });
    await this.copyOrderStatus(tx, row, state);
    await this.copyVisitStep(tx, row, state);
    if (row.booking) {
      await this.copyBookingStatus(tx, row, state, actorId);
      if (state.status !== 'OPEN') await this.leaveQueue(tx, row.booking.id);
    }
  }

  private async copyVisitStep(tx: Tx, row: VisitRow, state: VisitState) {
    const record = row.medicalRecord;
    if (!record) return;
    const progress: RecordProgress = {
      diagnosed: record.diagnosedAt !== null,
      prescribed: record.prescribedAt !== null,
    };
    const visitStep = legacyVisitStep(state, progress);
    if (visitStep === null || visitStep === record.visitStep) return;
    await tx.medicalRecord.update({
      where: { id: record.id },
      data: {
        visitStep,
        isFinalized: state.signed,
        // A signed record accepts no other change
        ...(visitStep === 'SERVICES_ORDERED' && { orderedAt: new Date() }),
      },
    });
  }

  private async copyBookingStatus(
    tx: Tx,
    row: VisitRow,
    state: VisitState,
    actorId: string | null,
  ): Promise<void> {
    const old = row.booking!;
    const status = legacyBookingStatus(state, row.endReason);
    const doctorId = state.doctorId;
    if (status !== old.status) {
      await tx.bookingStatusHistory.create({
        data: {
          bookingId: old.id,
          oldStatus: old.status,
          newStatus: status,
          changedById: actorId,
          reason: row.endReason ?? `Visit ${row.code}: ${state.station}`,
        },
      });
    }
    await tx.booking.update({
      where: { id: old.id },
      data: {
        status,
        doctorId,
        ...(state.urgent !== (old.priority === BookingPriority.EMERGENCY) && {
          priority: state.urgent
            ? BookingPriority.EMERGENCY
            : BookingPriority.NORMAL,
        }),
        ...(status === BookingStatus.CANCELLED && {
          cancelReason: row.endReason,
          cancelledBy: actorId,
        }),
        ...(status === BookingStatus.CHECKED_IN &&
          old.status !== BookingStatus.CHECKED_IN && {
            checkedInAt: row.arrivedAt,
          }),
      },
    });
    await this.moveQueuePlace(tx, old.id, doctorId);
  }

  /** Another doctor before the examination: at the end of that doctor's queue. */
  private async moveQueuePlace(
    tx: Tx,
    bookingId: string,
    doctorId: string,
  ): Promise<void> {
    const place = await tx.bookingQueue.findUnique({ where: { bookingId } });
    if (!place || place.doctorId === doctorId) return;
    const last = await tx.bookingQueue.aggregate({
      where: { doctorId, queueDate: place.queueDate },
      _max: { queuePosition: true },
    });
    await tx.bookingQueue.update({
      where: { bookingId },
      data: { doctorId, queuePosition: (last._max.queuePosition ?? 0) + 1 },
    });
  }

  private async leaveQueue(tx: Tx, bookingId: string): Promise<void> {
    await tx.bookingQueue.deleteMany({ where: { bookingId } });
  }

  private async copyOrderStatus(tx: Tx, row: VisitRow, state: VisitState) {
    const day = getClinicCompactDateString();
    let newlyPayable = false;
    for (const order of state.orders) {
      const old = row.orders.find((o) => o.id === order.id);
      const status = legacyOrderStatus(state, order);
      if (!old || old.status === status) continue;
      const isLab = old.performerType === PerformerType.TECHNICIAN;
      const getsNumber =
        status === ServiceOrderStatus.PAID && old.queueNumber === null;
      newlyPayable ||= getsNumber;
      await tx.visitServiceOrder.update({
        where: { id: order.id },
        data: {
          status,
          ...(getsNumber && {
            paidAt: new Date(),
            queueNumber: await this.sequence.generateNextSequence(
              `QUEUE_${isLab ? 'LAB' : 'VSO'}_${day}`,
              tx,
            ),
          }),
          ...(status === ServiceOrderStatus.COMPLETED && {
            completedAt: old.completedAt ?? new Date(),
          }),
        },
      });
    }
    if (newlyPayable) await this.suggestOrder(tx, row.id);
  }

  /** Which paid test to do first: those that need preparation, then the shortest queue. */
  private async suggestOrder(tx: Tx, visitId: string): Promise<void> {
    const orders = await tx.visitServiceOrder.findMany({
      where: { visitId, status: ServiceOrderStatus.PAID },
      include: { service: true },
    });
    const sorted = [...orders].sort(
      (a, b) =>
        Number(!!b.service?.preparationNotes) -
          Number(!!a.service?.preparationNotes) ||
        (a.queueNumber ?? 9999) - (b.queueNumber ?? 9999) ||
        (a.service?.durationMinutes ?? 0) - (b.service?.durationMinutes ?? 0),
    );
    for (const [i, order] of sorted.entries()) {
      await tx.visitServiceOrder.update({
        where: { id: order.id },
        data: {
          suggestedOrder: i + 1,
          groupKey: `${order.performerType}-${order.service?.categoryId || 'none'}`,
        },
      });
    }
  }

  /**
   * One open invoice per kind (consultation, services, medicine) with the lines
   * that are charged now. A paid invoice gets no new lines: the next one does.
   */
  private async copyToInvoices(
    tx: Tx,
    visitId: string,
    state: VisitState,
    receipt: Receipt | null,
  ): Promise<void> {
    const visit = await tx.visit.findUniqueOrThrow({
      where: { id: visitId },
      select: {
        bookingId: true,
        patientProfileId: true,
        charges: {
          include: { invoiceItem: { select: { id: true, invoiceId: true } } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        },
      },
    });

    if (receipt) await this.copyPayment(tx, receipt, visit.charges);

    for (const charge of visit.charges) {
      if (charge.listPrice === 0) continue;
      if (isOnInvoice(charge.status) && !charge.invoiceItem) {
        await this.addInvoiceLine(tx, { ...visit, id: visitId }, charge);
      } else if (!isOnInvoice(charge.status) && charge.invoiceItem) {
        await tx.invoiceItem.delete({ where: { id: charge.invoiceItem.id } });
      }
    }

    const invoices = await tx.invoice.findMany({
      where: { visitId, status: { not: InvoiceStatus.CANCELLED } },
      include: {
        items: { include: { charge: true } },
        payments: { select: { id: true } },
        prescription: { select: { id: true } },
      },
    });
    for (const invoice of invoices) {
      const charges = invoice.items.flatMap((i) => i.charge ?? []);
      if (charges.length === 0) {
        // Lines from before the visit core have no charge: leave such an invoice alone
        if (invoice.items.length > 0) continue;
        if (invoice.payments.length === 0 && !invoice.prescription) {
          await tx.invoice.delete({ where: { id: invoice.id } });
        } else {
          await tx.invoice.update({
            where: { id: invoice.id },
            data: { status: InvoiceStatus.REFUNDED },
          });
        }
        continue;
      }
      const total = (of: (c: ChargeItem) => number) =>
        charges.reduce((sum, c) => sum + of(c), 0);
      const paid = charges.filter((c) => c.status === 'PAID').length;
      const allPaid = paid === charges.length;
      const status = allPaid
        ? InvoiceStatus.PAID
        : state.status !== 'OPEN'
          ? InvoiceStatus.ISSUED
          : paid > 0
            ? InvoiceStatus.OPEN
            : InvoiceStatus.DRAFT;
      await tx.invoice.update({
        where: { id: invoice.id },
        data: {
          status,
          subtotal: total((c) => c.listPrice),
          discountAmount: total((c) => c.discount),
          totalAmount: total((c) => c.amount),
          paidAt: allPaid ? (invoice.paidAt ?? new Date()) : null,
          patientCoPayment: total((c) => (c.status === 'PAID' ? c.amount : 0)),
        },
      });
    }
  }

  private async copyPayment(
    tx: Tx,
    receipt: Receipt,
    charges: (ChargeItem & { invoiceItem: { invoiceId: string } | null })[],
  ): Promise<void> {
    const lines = await tx.receiptLine.findMany({
      where: { receiptId: receipt.id },
    });
    const perInvoice = new Map<string, number>();
    for (const line of lines) {
      const invoiceId = charges.find((c) => c.id === line.chargeId)?.invoiceItem
        ?.invoiceId;
      if (!invoiceId) continue;
      perInvoice.set(invoiceId, (perInvoice.get(invoiceId) ?? 0) + line.amount);
    }
    const sign = receipt.kind === 'REFUND' ? -1 : 1;
    for (const [invoiceId, amount] of perInvoice) {
      await tx.payment.create({
        data: {
          invoiceId,
          amountPaid: sign * amount,
          patientPaid: sign * amount,
          paymentMethod: receipt.method,
          transactionRef: receipt.transactionRef,
          confirmedBy: receipt.createdById,
          notes: receipt.note ?? receipt.number,
        },
      });
    }
  }

  private async addInvoiceLine(
    tx: Tx,
    visit: { id: string; bookingId: string | null; patientProfileId: string },
    charge: ChargeItem,
  ): Promise<void> {
    const invoiceType: InvoiceType = invoiceTypeOf(charge.kind);
    let invoice = await tx.invoice.findFirst({
      where: {
        visitId: visit.id,
        invoiceType,
        status: {
          in: [InvoiceStatus.DRAFT, InvoiceStatus.OPEN, InvoiceStatus.ISSUED],
        },
      },
      select: { id: true },
    });
    if (!invoice) {
      const prefix = `INV-${getClinicCompactDateString()}-`;
      invoice = await tx.invoice.create({
        data: {
          visitId: visit.id,
          bookingId: visit.bookingId,
          patientProfileId: visit.patientProfileId,
          invoiceType,
          invoiceNumber: formatSequenceCode(
            prefix,
            await this.sequence.generateNextSequence(prefix, tx),
          ),
          subtotal: 0,
          totalAmount: 0,
        },
        select: { id: true },
      });
    }
    const order =
      charge.kind === 'SERVICE' || charge.kind === 'PROCEDURE'
        ? await tx.visitServiceOrder.findUnique({
            where: { id: charge.refId ?? '' },
            select: { id: true, serviceId: true },
          })
        : null;
    const item = await tx.invoiceItem.create({
      data: {
        invoiceId: invoice.id,
        itemName: charge.name,
        quantity: charge.quantity,
        unitPrice: charge.listPrice / charge.quantity,
        totalPrice: charge.listPrice,
        visitServiceOrderId: order?.id,
        serviceId: order?.serviceId,
        sortOrder: await tx.invoiceItem.count({
          where: { invoiceId: invoice.id },
        }),
      },
      select: { id: true },
    });
    await tx.chargeItem.update({
      where: { id: charge.id },
      data: { invoiceItemId: item.id },
    });
  }
}
