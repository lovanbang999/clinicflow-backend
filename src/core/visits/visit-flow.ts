import type {
  ChargeKind,
  ChargeStatus,
  DispenseStatus,
  OrderProgress,
  VisitDoctorRole,
  VisitDoctorStatus,
  VisitStation,
  VisitStatus,
} from '@prisma/client';
import type { ErrorParams } from 'src/common/exceptions/coded';
import type { FlowConfig } from './flow-config';

/**
 * The rules of a visit: what may happen now, and what it changes.
 *
 * Pure: no database, no clock, no random ids. Whatever it needs comes in with
 * the state, the event or the settings. VisitStore saves the result; nothing
 * else may change these fields. The rules follow the mockup (assets/data.js).
 */
export interface FlowOrder {
  id: string;
  progress: OrderProgress;
  /** Analysed by another laboratory: nobody waits for it here. */
  sentOut: boolean;
  notDoneReason?: string | null;
}

export interface FlowCharge {
  id: string;
  kind: ChargeKind;
  /** The order, the doctor (consultation) or the prescription item (medicine). */
  refId: string | null;
  name: string;
  quantity: number;
  listPrice: number;
  discount: number;
  discountReason: string | null;
  amount: number;
  status: ChargeStatus;
  refundDue: boolean;
}

export interface FlowDoctor {
  doctorId: string;
  role: VisitDoctorRole;
  status: VisitDoctorStatus;
  invitedById: string | null;
  /** Has had the patient in the room. */
  seen: boolean;
}

export interface VisitState {
  status: VisitStatus;
  station: VisitStation;
  /** Signs the record. */
  doctorId: string;
  /** Whose waiting list the patient is on, or who is examining them. */
  currentDoctorId: string;
  urgent: boolean;
  /** The examination was interrupted; the patient goes in again before the others. */
  paused: boolean;
  /** A doctor has seen the patient in this visit. */
  seen: boolean;
  signed: boolean;
  missedCalls: number;
  directService: boolean;
  orders: FlowOrder[];
  charges: FlowCharge[];
  doctors: FlowDoctor[];
  /** Null: nothing prescribed. */
  dispense: DispenseStatus | null;
}

export type NewCharge = Pick<
  FlowCharge,
  'id' | 'kind' | 'refId' | 'name' | 'listPrice'
> & { quantity?: number; discount?: number; discountReason?: string };

export interface NewOrder {
  id: string;
  isProcedure: boolean;
  sentOut: boolean;
  charge: NewCharge;
}

export type VisitEvent =
  | { type: 'PAY'; chargeIds: string[] }
  | { type: 'REFUND'; chargeIds: string[] }
  | {
      type: 'DISCOUNT';
      chargeId: string;
      percent: number;
      reason: string;
      /** The largest discount this person may give, in percent. */
      limit: number;
    }
  | { type: 'ADD_CHARGE'; charge: NewCharge }
  | { type: 'DROP_CHARGE'; chargeId: string }
  | { type: 'VITALS_DONE' }
  | { type: 'SET_URGENT'; urgent: boolean }
  | { type: 'MISSED_CALL' }
  /** `early`: with some results in while others are still being made. */
  | { type: 'TAKE'; doctorId: string; doctorBusy: boolean; early?: boolean }
  | { type: 'PAUSE'; doctorId: string }
  | { type: 'ORDER'; doctorId: string; orders: NewOrder[] }
  | { type: 'WITHDRAW'; orderId: string }
  | { type: 'DECLINE'; orderId: string; reason: string }
  | { type: 'START_ORDER'; orderId: string }
  | { type: 'RESULT'; orderId: string }
  | { type: 'SEND_OUT'; orderId: string }
  | { type: 'APPROVE'; orderId: string }
  | { type: 'REDO'; orderId: string; newSample: boolean }
  | { type: 'SEE_RESULT'; orderId: string; doctorId: string }
  | {
      type: 'REFER';
      byId: string;
      /** Asked for at the front desk, not by the doctor who is examining. */
      atDesk: boolean;
      doctorId: string;
      /** The invited doctor gives an opinion and sends the patient back. */
      back: boolean;
      fee: NewCharge | null;
    }
  | { type: 'UNREFER'; doctorId: string }
  | { type: 'FINISH_PART'; doctorId: string }
  | { type: 'CHANGE_DOCTOR'; doctorId: string; fee: NewCharge | null }
  | {
      type: 'SIGN';
      doctorId: string;
      /** What the record still lacks, see record-check.ts. */
      missing: string[];
      /** Goes straight to another hospital: nobody waits at the desk. */
      emergencyTransfer: boolean;
      prescribed: boolean;
      medicines: NewCharge[];
    }
  | { type: 'REPLACE_PRESCRIPTION'; doctorId: string; medicines: NewCharge[] }
  | { type: 'MEDICINE_READY' }
  | { type: 'DISPENSE' }
  | { type: 'BOUGHT_ELSEWHERE' }
  | { type: 'LEAVE' }
  | { type: 'CLOSE_WITH_DEBT' }
  | { type: 'SETTINGS_CHANGED' };

export type VisitEventType = VisitEvent['type'];

export type FlowResult =
  | { ok: true; state: VisitState }
  | { ok: false; code: string; reason: string; params?: ErrorParams };

class Blocked extends Error {
  constructor(
    readonly code: string,
    readonly reason: string,
    readonly params?: ErrorParams,
  ) {
    super(reason);
  }
}

// ── Reading a state ──────────────────────────────────────────────────────

export const isDue = (c: FlowCharge) =>
  c.status === 'UNPAID' || c.status === 'OWED';

export const amountDue = (state: VisitState) =>
  state.charges.filter(isDue).reduce((sum, c) => sum + c.amount, 0);

const isWaiting = (state: Pick<VisitState, 'station'>) =>
  state.station === 'WAITING_VITALS' || state.station === 'WAITING_DOCTOR';

/** Waiting for the consultation fee, when this clinic takes it first. */
export function heldForFee(
  state: Pick<VisitState, 'urgent' | 'station' | 'currentDoctorId'> & {
    charges: Pick<FlowCharge, 'kind' | 'status' | 'refId'>[];
  },
  config: Pick<FlowConfig, 'payBefore'>,
): boolean {
  return (
    config.payBefore &&
    !state.urgent &&
    isWaiting(state) &&
    state.charges.some(
      (c) =>
        c.kind === 'CONSULTATION' &&
        c.status === 'UNPAID' &&
        c.refId === state.currentDoctorId,
    )
  );
}

export const chargeOfOrder = (state: VisitState, orderId: string) =>
  state.charges.find((c) => c.refId === orderId && c.status !== 'DROPPED');

/** Tests are paid before they are done, except for an emergency. */
export function mayStart(state: VisitState, orderId: string): boolean {
  const charge = chargeOfOrder(state, orderId);
  return state.urgent || !charge || charge.status === 'PAID';
}

const isWorking = (o: FlowOrder) =>
  o.progress === 'ORDERED' ||
  o.progress === 'IN_PROGRESS' ||
  o.progress === 'AWAITING_APPROVAL';

/** Orders somebody in this building still has to finish. */
export const openOrders = (state: VisitState) =>
  state.orders.filter((o) => isWorking(o) && !o.sentOut);

// ── Starting a visit ─────────────────────────────────────────────────────

export interface Arrival {
  doctorId: string;
  urgent: boolean;
  directService: boolean;
  /** Vital signs were already measured today. */
  hasVitals: boolean;
  /** Null for a patient who comes only for named services. */
  fee: NewCharge | null;
  orders: NewOrder[];
}

export function arrive(input: Arrival, config: FlowConfig): VisitState {
  const state: VisitState = {
    status: 'OPEN',
    station: 'WAITING_DOCTOR',
    doctorId: input.doctorId,
    currentDoctorId: input.doctorId,
    urgent: input.urgent,
    paused: false,
    seen: false,
    signed: false,
    missedCalls: 0,
    directService: input.directService,
    orders: [],
    charges: [],
    doctors: [
      {
        doctorId: input.doctorId,
        role: 'IN_CHARGE',
        status: 'WAITING',
        invitedById: null,
        seen: false,
      },
    ],
    dispense: null,
  };
  if (input.fee) addCharge(state, input.fee);
  if (input.orders.length > 0) {
    addOrders(state, input.orders, config);
    state.station = 'DIAGNOSTICS';
  } else if (config.vitals && !input.urgent && !input.hasVitals) {
    state.station = 'WAITING_VITALS';
  }
  return state;
}

// ── Moving a visit ───────────────────────────────────────────────────────

/** The new state, or why this cannot happen now. Leaves `before` untouched. */
export function moveVisit(
  before: VisitState,
  event: VisitEvent,
  config: FlowConfig,
): FlowResult {
  const state: VisitState = {
    ...before,
    orders: before.orders.map((o) => ({ ...o })),
    charges: before.charges.map((c) => ({ ...c })),
    doctors: before.doctors.map((d) => ({ ...d })),
  };
  try {
    applyEvent(state, event, config);
    closeWhenDone(state);
    return { ok: true, state };
  } catch (error) {
    if (error instanceof Blocked) {
      const { code, reason, params } = error;
      return { ok: false, code, reason, ...(params && { params }) };
    }
    throw error;
  }
}

function applyEvent(s: VisitState, e: VisitEvent, config: FlowConfig): void {
  switch (e.type) {
    case 'PAY':
      return pay(s, e.chargeIds);
    case 'REFUND':
      return refund(s, e.chargeIds);
    case 'DISCOUNT':
      return discount(s, e);
    case 'ADD_CHARGE':
      if (s.status !== 'OPEN' && s.status !== 'CLINICALLY_FINISHED') {
        block('VISIT.ENDED', 'The visit is over');
      }
      return addCharge(s, e.charge);
    case 'DROP_CHARGE':
      return dropCharge(s, e.chargeId);

    case 'VITALS_DONE':
      requireOpen(s);
      // Measured again later, or by the doctor: nobody moves
      if (s.station !== 'WAITING_VITALS') return;
      if (heldForFee(s, config)) {
        block('VISIT.FEE_UNPAID', 'The consultation fee is not paid yet');
      }
      s.station = 'WAITING_DOCTOR';
      return;
    case 'SET_URGENT':
      requireOpen(s);
      s.urgent = e.urgent;
      if (e.urgent && s.station === 'WAITING_VITALS') {
        s.station = 'WAITING_DOCTOR';
      }
      return;
    case 'MISSED_CALL':
      requireOpen(s);
      if (!isWaiting(s) && s.station !== 'AWAITING_CONCLUSION') {
        block('VISIT.NOT_WAITING', 'The patient is not waiting');
      }
      s.missedCalls += 1;
      return;

    case 'TAKE':
      return take(s, e, config);
    case 'PAUSE':
      requireWith(s, e.doctorId);
      doctorOf(s, e.doctorId).status = 'WAITING';
      s.paused = true;
      s.station = s.orders.some((o) => o.progress !== 'NOT_DONE')
        ? 'AWAITING_CONCLUSION'
        : 'WAITING_DOCTOR';
      return;

    case 'ORDER':
      return order(s, e, config);
    case 'WITHDRAW': {
      const { order: o, charge } = notStarted(s, e.orderId);
      if (charge?.status === 'PAID' && charge.amount > 0) {
        block('VISIT.ORDER_PAID', 'Already paid: the cashier has to refund it');
      }
      if (charge) charge.status = 'DROPPED';
      s.orders = s.orders.filter((x) => x !== o);
      return testsDone(s);
    }
    case 'DECLINE': {
      const { order: o, charge } = notStarted(s, e.orderId);
      requireReason(e.reason);
      o.progress = 'NOT_DONE';
      o.notDoneReason = e.reason;
      if (charge) release(charge);
      return testsDone(s);
    }
    case 'START_ORDER': {
      const o = orderOf(s, e.orderId);
      if (o.progress !== 'ORDERED') {
        block('VISIT.ORDER_NOT_WAITING', 'The order was already started');
      }
      requirePaid(s, o);
      o.progress = 'IN_PROGRESS';
      return;
    }
    // A result is never refused because the visit is over: it reaches the doctor late
    case 'RESULT': {
      const o = orderOf(s, e.orderId);
      if (o.progress !== 'ORDERED' && o.progress !== 'IN_PROGRESS') {
        block('VISIT.ORDER_FINISHED', 'The order already has a result');
      }
      requirePaid(s, o);
      // Nobody approves an injection or a dressing: it is done
      o.progress =
        config.approveResults && chargeOfOrder(s, o.id)?.kind !== 'PROCEDURE'
          ? 'AWAITING_APPROVAL'
          : 'APPROVED';
      return testsDone(s);
    }
    case 'SEND_OUT': {
      const o = orderOf(s, e.orderId);
      if (!config.outsideLab) {
        block('VISIT.OUTSIDE_LAB_OFF', 'This clinic does not send samples out');
      }
      if (o.progress !== 'ORDERED' && o.progress !== 'IN_PROGRESS') {
        block('VISIT.ORDER_FINISHED', 'The order already has a result');
      }
      requirePaid(s, o);
      o.progress = 'IN_PROGRESS';
      o.sentOut = true;
      return testsDone(s);
    }
    case 'APPROVE': {
      const o = orderOf(s, e.orderId);
      if (o.progress !== 'AWAITING_APPROVAL') {
        block('VISIT.NOTHING_TO_APPROVE', 'There is no result to approve');
      }
      o.progress = 'APPROVED';
      return testsDone(s);
    }
    case 'REDO': {
      const o = orderOf(s, e.orderId);
      if (o.progress !== 'AWAITING_APPROVAL') {
        block('VISIT.NOTHING_TO_APPROVE', 'There is no result to send back');
      }
      o.progress = e.newSample ? 'ORDERED' : 'IN_PROGRESS';
      return;
    }
    case 'SEE_RESULT': {
      const o = orderOf(s, e.orderId);
      doctorOf(s, e.doctorId);
      if (o.progress !== 'APPROVED') {
        block('VISIT.RESULT_NOT_READY', 'There is no approved result to read');
      }
      o.progress = 'SEEN';
      return;
    }

    case 'REFER':
      return refer(s, e);
    case 'UNREFER': {
      requireOpen(s);
      const guest = s.doctors.find((d) => d.doctorId === e.doctorId);
      if (
        !guest ||
        guest.role !== 'INVITED' ||
        guest.status !== 'WAITING' ||
        guest.seen
      ) {
        return block('VISIT.REFERRAL_STARTED', 'Cannot be taken back any more');
      }
      guest.status = 'CANCELLED';
      releaseFeeOf(s, e.doctorId);
      if (s.currentDoctorId === e.doctorId) backToDoctorInCharge(s);
      return;
    }
    case 'FINISH_PART': {
      requireWith(s, e.doctorId);
      const guest = doctorOf(s, e.doctorId);
      if (guest.role !== 'INVITED') {
        block('VISIT.IN_CHARGE_SIGNS', 'The doctor in charge signs the record');
      }
      if (openOrders(s).length > 0) {
        block('VISIT.ORDERS_OPEN', 'Some orders are not finished');
      }
      guest.status = 'SIGNED';
      return backToDoctorInCharge(s);
    }
    case 'CHANGE_DOCTOR':
      return changeDoctor(s, e);

    case 'SIGN':
      return sign(s, e, config);
    case 'REPLACE_PRESCRIPTION':
      return replacePrescription(s, e, config);
    case 'MEDICINE_READY':
      if (s.dispense !== 'WAITING') {
        block('VISIT.NO_MEDICINE_WAITING', 'No medicine is waiting');
      }
      s.dispense = 'READY';
      return;
    case 'DISPENSE':
      if (s.dispense !== 'WAITING' && s.dispense !== 'READY') {
        block('VISIT.NO_MEDICINE_WAITING', 'No medicine is waiting');
      }
      if (s.charges.some((c) => c.kind === 'MEDICINE' && isDue(c))) {
        block('VISIT.MEDICINE_UNPAID', 'The medicine is not paid yet');
      }
      s.dispense = 'DISPENSED';
      return;
    case 'BOUGHT_ELSEWHERE':
      if (s.dispense !== 'WAITING' && s.dispense !== 'READY') {
        block('VISIT.NO_MEDICINE_WAITING', 'No medicine is waiting');
      }
      s.dispense = 'ELSEWHERE';
      releaseMedicine(s);
      return;

    case 'LEAVE':
      return leave(s);
    case 'CLOSE_WITH_DEBT':
      if (s.status !== 'CLINICALLY_FINISHED') {
        block('VISIT.NOT_SIGNED', 'The doctor has not finished yet');
      }
      if (s.dispense === 'WAITING' || s.dispense === 'READY') {
        s.dispense = 'ELSEWHERE';
        releaseMedicine(s);
      }
      owe(s);
      s.status = 'CLOSED';
      s.station = 'GONE_HOME';
      return;

    case 'SETTINGS_CHANGED':
      if (!config.vitals && s.station === 'WAITING_VITALS') {
        s.station = 'WAITING_DOCTOR';
      }
      if (!config.approveResults) {
        for (const o of s.orders) {
          if (o.progress === 'AWAITING_APPROVAL') o.progress = 'APPROVED';
        }
        testsDone(s);
      }
      if (!config.pharmacy && s.dispense === 'WAITING') {
        if (
          !s.charges.some((c) => c.kind === 'MEDICINE' && c.status === 'PAID')
        ) {
          s.dispense = 'ELSEWHERE';
          releaseMedicine(s);
        }
      }
      return;
  }
}

// ── The doctor ───────────────────────────────────────────────────────────

function take(
  s: VisitState,
  e: Extract<VisitEvent, { type: 'TAKE' }>,
  config: FlowConfig,
): void {
  requireOpen(s);
  if (s.currentDoctorId !== e.doctorId) {
    block('VISIT.OTHER_DOCTOR', 'The patient is waiting for another doctor');
  }
  if (s.station === 'WAITING_VITALS') {
    block('VISIT.VITALS_FIRST', 'Vital signs are not measured yet');
  }
  const isEarly = !!e.early && s.orders.some((o) => o.progress === 'APPROVED');
  if (s.station === 'DIAGNOSTICS' && !isEarly) {
    block('EMR.RESULTS_FIRST', 'Some orders are not finished');
  }
  if (
    s.station !== 'WAITING_DOCTOR' &&
    s.station !== 'AWAITING_CONCLUSION' &&
    s.station !== 'DIAGNOSTICS'
  ) {
    block('VISIT.NOT_WAITING', 'The patient is not waiting');
  }
  if (heldForFee(s, config)) {
    block('VISIT.FEE_UNPAID', 'The consultation fee is not paid yet');
  }
  if (e.doctorBusy) {
    block('BOOKING.DOCTOR_BUSY', 'The doctor is still seeing another patient');
  }
  s.station = 'WITH_DOCTOR';
  s.paused = false;
  s.seen = true;
  s.missedCalls = 0;
  const doctor = doctorOf(s, e.doctorId);
  doctor.status = 'EXAMINING';
  doctor.seen = true;
  for (const o of s.orders) if (o.progress === 'APPROVED') o.progress = 'SEEN';
}

function order(
  s: VisitState,
  e: Extract<VisitEvent, { type: 'ORDER' }>,
  config: FlowConfig,
): void {
  requireOpen(s);
  if (s.currentDoctorId !== e.doctorId) {
    block('VISIT.OTHER_DOCTOR', 'The patient is with another doctor');
  }
  if (!s.seen && !s.directService) {
    block('VISIT.EXAMINE_FIRST', 'The doctor has not seen the patient yet');
  }
  addOrders(s, e.orders, config);
  if (s.orders.some((o) => isWorking(o) && !o.sentOut)) {
    if (s.station === 'WITH_DOCTOR') {
      doctorOf(s, e.doctorId).status = 'WAITING';
    }
    s.station = 'DIAGNOSTICS';
    s.paused = false;
  }
}

/** All results are in: back to the same doctor. Samples sent out do not count. */
function testsDone(s: VisitState): void {
  if (s.station === 'DIAGNOSTICS' && openOrders(s).length === 0) {
    s.station = 'AWAITING_CONCLUSION';
  }
}

function refer(s: VisitState, e: Extract<VisitEvent, { type: 'REFER' }>): void {
  requireOpen(s);
  if (s.doctorId !== e.byId && !e.atDesk) {
    // Somebody who was invited gives an opinion; they do not invite others
    block('VISIT.INVITED_CANNOT_REFER', 'Only the doctor in charge can refer');
  }
  if (!e.atDesk) requireWith(s, e.byId);
  if (openOrders(s).length > 0) {
    block('VISIT.ORDERS_OPEN', 'Some orders are not finished');
  }
  const known = s.doctors.find((d) => d.doctorId === e.doctorId);
  if (!e.atDesk && known?.role === 'INVITED' && isPlanned(s, known)) {
    // Asked for at the desk when the patient arrived: now it is their turn
    return sendTo(s, e.doctorId);
  }
  if (e.doctorId === s.doctorId || (known && known.status !== 'CANCELLED')) {
    block('VISIT.DOCTOR_TAKES_PART', 'This doctor already takes part');
  }
  if (s.doctors.some((d) => d.role === 'INVITED' && isActive(d)) && !e.back) {
    block('VISIT.OTHER_PART_OPEN', 'Another doctor has not finished yet');
  }

  if (known) s.doctors = s.doctors.filter((d) => d !== known);
  s.doctors.push({
    doctorId: e.doctorId,
    role: e.back ? 'INVITED' : 'IN_CHARGE',
    status: 'WAITING',
    invitedById: e.byId,
    seen: false,
  });
  if (e.fee) addCharge(s, e.fee);

  // Planned at the desk: the patient sees the first doctor first
  if (e.atDesk) return;
  sendTo(s, e.doctorId);
  if (!e.back) {
    doctorOf(s, e.byId).status = 'SIGNED';
    s.doctorId = e.doctorId;
  }
}

function sendTo(s: VisitState, doctorId: string): void {
  doctorOf(s, s.currentDoctorId).status = 'WAITING';
  s.currentDoctorId = doctorId;
  s.station = 'WAITING_DOCTOR';
  s.paused = false;
}

const isPlanned = (s: VisitState, d: FlowDoctor) =>
  d.status === 'WAITING' && !d.seen && s.currentDoctorId !== d.doctorId;

function backToDoctorInCharge(s: VisitState): void {
  s.currentDoctorId = s.doctorId;
  s.station = 'AWAITING_CONCLUSION';
  s.paused = false;
}

function changeDoctor(
  s: VisitState,
  e: Extract<VisitEvent, { type: 'CHANGE_DOCTOR' }>,
): void {
  requireOpen(s);
  if (s.seen || !isWaiting(s)) {
    block('VISIT.ALREADY_SEEN', 'The doctor has already seen the patient');
  }
  if (s.doctors.some((d) => d.doctorId === e.doctorId)) {
    block('VISIT.DOCTOR_TAKES_PART', 'This doctor already takes part');
  }
  const own = s.charges.find(
    (c) =>
      c.kind === 'CONSULTATION' &&
      c.refId === s.doctorId &&
      c.status !== 'DROPPED',
  );
  if (own && e.fee && own.listPrice === e.fee.listPrice) {
    own.refId = e.doctorId; // Same price: what was paid stays paid
  } else {
    if (own) release(own);
    if (e.fee) addCharge(s, e.fee);
  }
  const place = doctorOf(s, s.doctorId);
  place.doctorId = e.doctorId;
  s.doctorId = e.doctorId;
  s.currentDoctorId = e.doctorId;
}

function sign(
  s: VisitState,
  e: Extract<VisitEvent, { type: 'SIGN' }>,
  config: FlowConfig,
): void {
  requireOpen(s);
  if (s.doctorId !== e.doctorId) {
    block('VISIT.NOT_IN_CHARGE', 'Only the doctor in charge signs the record');
  }
  requireWith(s, e.doctorId);
  if (s.doctors.some((d) => d.role === 'INVITED' && isActive(d))) {
    block('VISIT.OTHER_PART_OPEN', 'Another doctor has not finished yet');
  }
  if (e.missing.length > 0) {
    block('EMR.RECORD_INCOMPLETE', `Missing: ${e.missing.join(', ')}`, {
      fields: e.missing.join(','),
    });
  }
  // Nobody starts what was not paid; what is paid or under way still comes in, late
  for (const o of s.orders) {
    const charge = chargeOfOrder(s, o.id);
    if (o.progress === 'ORDERED' && charge?.status === 'UNPAID' && !s.urgent) {
      o.progress = 'NOT_DONE';
      o.notDoneReason = 'SIGNED_BEFORE_DONE';
      charge.status = 'DROPPED';
    }
  }
  s.signed = true;
  s.status = 'CLINICALLY_FINISHED';
  s.station = 'CHECKOUT';
  doctorOf(s, e.doctorId).status = 'SIGNED';
  prescribe(s, e.prescribed && !e.emergencyTransfer, e.medicines, config);
  if (e.prescribed && e.emergencyTransfer) s.dispense = 'ELSEWHERE';
  if (e.emergencyTransfer) {
    owe(s);
    s.status = 'CLOSED';
    s.station = 'GONE_HOME';
  }
}

function prescribe(
  s: VisitState,
  prescribed: boolean,
  medicines: NewCharge[],
  config: FlowConfig,
): void {
  if (!prescribed) {
    s.dispense = null;
  } else if (!config.pharmacy) {
    s.dispense = 'ELSEWHERE';
  } else {
    s.dispense = 'WAITING';
    for (const medicine of medicines) addCharge(s, medicine);
  }
}

function replacePrescription(
  s: VisitState,
  e: Extract<VisitEvent, { type: 'REPLACE_PRESCRIPTION' }>,
  config: FlowConfig,
): void {
  if (!s.signed || s.dispense === null) {
    block('PRESCRIPTION.NOT_SIGNED', 'There is no signed prescription');
  }
  if (s.doctorId !== e.doctorId) {
    block('VISIT.NOT_IN_CHARGE', 'Only the doctor in charge can replace it');
  }
  // Medicine already handed out stays paid; the rest is billed anew
  if (s.dispense !== 'DISPENSED') releaseMedicine(s);
  if (s.status === 'CLOSED') {
    s.status = 'CLINICALLY_FINISHED';
    s.station = 'CHECKOUT';
  }
  prescribe(s, true, e.medicines, config);
}

function leave(s: VisitState): void {
  requireOpen(s);
  for (const o of s.orders) {
    if (o.progress !== 'ORDERED') continue; // Under way: the result still comes
    o.progress = 'NOT_DONE';
    o.notDoneReason = 'LEFT_EARLY';
    const charge = chargeOfOrder(s, o.id);
    if (charge) release(charge);
  }
  for (const c of s.charges) {
    if (c.kind !== 'CONSULTATION') continue;
    if (!s.doctors.some((d) => d.doctorId === c.refId && d.seen)) release(c);
  }
  for (const d of s.doctors) if (isActive(d)) d.status = 'CANCELLED';
  owe(s);
  s.paused = false;
  s.status = 'LEFT_EARLY';
  s.station = 'GONE_HOME';
}

// ── Money ────────────────────────────────────────────────────────────────

function pay(s: VisitState, chargeIds: string[]): void {
  if (chargeIds.length === 0) block('BILLING.NOTHING_TO_PAY', 'Nothing to pay');
  for (const id of chargeIds) {
    const charge = chargeOf(s, id);
    if (!isDue(charge)) {
      block('BILLING.NOTHING_TO_PAY', `${charge.name} is not to be paid`);
    }
    charge.status = 'PAID';
  }
}

function refund(s: VisitState, chargeIds: string[]): void {
  if (chargeIds.length === 0) {
    block('BILLING.NOTHING_TO_REFUND', 'Nothing to refund');
  }
  for (const id of chargeIds) {
    const charge = chargeOf(s, id);
    if (!charge.refundDue) {
      block(
        'BILLING.NOTHING_TO_REFUND',
        `${charge.name} is not to be refunded`,
      );
    }
    charge.status = 'REFUNDED';
    charge.refundDue = false;
  }
}

/** Of the list price, rounded to 1,000 dong so that it can be paid in cash. */
export const discountOf = (listPrice: number, percent: number) =>
  Math.min(listPrice, Math.round((listPrice * percent) / 100_000) * 1000);

function discount(
  s: VisitState,
  e: Extract<VisitEvent, { type: 'DISCOUNT' }>,
): void {
  const charge = chargeOf(s, e.chargeId);
  if (!isDue(charge)) {
    block('BILLING.NOTHING_TO_PAY', `${charge.name} is not to be paid`);
  }
  if (charge.kind === 'MEDICINE') {
    block('BILLING.NO_MEDICINE_DISCOUNT', 'Medicine is sold at its price');
  }
  if (e.percent > e.limit) {
    block(
      'BILLING.DISCOUNT_TOO_HIGH',
      `More than ${e.limit}% needs the owner`,
      {
        max: e.limit,
      },
    );
  }
  if (e.percent > 0) requireReason(e.reason);
  charge.discount = discountOf(charge.listPrice, e.percent);
  charge.discountReason = charge.discount > 0 ? e.reason : null;
  charge.amount = charge.listPrice - charge.discount;
  if (charge.amount === 0) charge.status = 'PAID';
}

function addCharge(s: VisitState, n: NewCharge): void {
  const discounted = n.discount ?? 0;
  const amount = n.listPrice - discounted;
  s.charges.push({
    id: n.id,
    kind: n.kind,
    refId: n.refId,
    name: n.name,
    quantity: n.quantity ?? 1,
    listPrice: n.listPrice,
    discount: discounted,
    discountReason: n.discountReason ?? null,
    amount,
    status: amount === 0 ? 'PAID' : 'UNPAID',
    refundDue: false,
  });
}

function addOrders(s: VisitState, orders: NewOrder[], config: FlowConfig) {
  if (orders.length === 0) block('VISIT.NO_ORDERS', 'Nothing was ordered');
  for (const n of orders) {
    if (n.isProcedure && !config.procedures) {
      block('VISIT.PROCEDURES_OFF', 'This clinic does not do procedures');
    }
    if (n.sentOut && !config.outsideLab) {
      block('VISIT.OUTSIDE_LAB_OFF', 'This clinic does not send samples out');
    }
    s.orders.push({ id: n.id, progress: 'ORDERED', sentOut: n.sentOut });
    addCharge(s, n.charge);
  }
}

function dropCharge(s: VisitState, chargeId: string): void {
  const charge = chargeOf(s, chargeId);
  if (!isDue(charge)) {
    block('BILLING.NOTHING_TO_PAY', `${charge.name} is not to be paid`);
  }
  if (charge.kind !== 'OTHER') {
    block('BILLING.CHARGE_NEEDED', 'Withdraw the order or give a discount');
  }
  charge.status = 'DROPPED';
}

/** It will not be done: drop what is due, give back what was paid. */
function release(charge: FlowCharge): void {
  if (isDue(charge)) charge.status = 'DROPPED';
  else if (charge.status === 'PAID') {
    if (charge.amount === 0) charge.status = 'DROPPED';
    else charge.refundDue = true;
  }
}

function releaseFeeOf(s: VisitState, doctorId: string): void {
  for (const c of s.charges) {
    if (c.kind === 'CONSULTATION' && c.refId === doctorId) release(c);
  }
}

function releaseMedicine(s: VisitState): void {
  for (const c of s.charges) if (c.kind === 'MEDICINE') release(c);
}

/** The patient is gone: what is still due stays due. */
function owe(s: VisitState): void {
  for (const c of s.charges) if (c.status === 'UNPAID') c.status = 'OWED';
}

/** Signed, paid and the medicine handed out: the visit closes by itself. */
function closeWhenDone(s: VisitState): void {
  if (
    s.status === 'CLINICALLY_FINISHED' &&
    s.dispense !== 'WAITING' &&
    s.dispense !== 'READY' &&
    !s.charges.some((c) => isDue(c) || c.refundDue)
  ) {
    s.status = 'CLOSED';
    s.station = 'GONE_HOME';
  }
}

// ── Checks ───────────────────────────────────────────────────────────────

function block(code: string, reason: string, params?: ErrorParams): never {
  throw new Blocked(code, reason, params);
}

const isActive = (d: FlowDoctor) =>
  d.status === 'WAITING' || d.status === 'EXAMINING';

function requireOpen(s: VisitState): void {
  if (s.status !== 'OPEN') block('VISIT.ENDED', 'The visit is over');
}

function requireWith(s: VisitState, doctorId: string): void {
  requireOpen(s);
  if (s.station !== 'WITH_DOCTOR' || s.currentDoctorId !== doctorId) {
    if (openOrders(s).length > 0) {
      block('EMR.RESULTS_FIRST', 'Some orders are not finished');
    }
    block('VISIT.NOT_WITH_DOCTOR', 'The patient is not with this doctor');
  }
}

function requireReason(reason: string): void {
  if (!reason.trim()) block('VISIT.REASON_NEEDED', 'A reason is needed');
}

function requirePaid(s: VisitState, o: FlowOrder): void {
  if (o.progress === 'ORDERED' && !mayStart(s, o.id)) {
    block('EMR.ORDER_UNPAID', 'The order is not paid yet');
  }
}

function orderOf(s: VisitState, id: string): FlowOrder {
  return (
    s.orders.find((o) => o.id === id) ??
    block('EMR.ORDER_NOT_FOUND', 'Order not found')
  );
}

function chargeOf(s: VisitState, id: string): FlowCharge {
  return (
    s.charges.find((c) => c.id === id) ??
    block('BILLING.CHARGE_NOT_FOUND', 'Charge not found')
  );
}

function doctorOf(s: VisitState, id: string): FlowDoctor {
  return (
    s.doctors.find((d) => d.doctorId === id) ??
    block('VISIT.OTHER_DOCTOR', 'This doctor does not take part in the visit')
  );
}

function notStarted(s: VisitState, orderId: string) {
  const found = orderOf(s, orderId);
  if (found.progress !== 'ORDERED') {
    block('EMR.ORDER_STARTED', 'The order was already started');
  }
  return { order: found, charge: chargeOfOrder(s, orderId) };
}
