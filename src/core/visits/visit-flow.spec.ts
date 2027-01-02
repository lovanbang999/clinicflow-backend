import { FLOW_DEFAULTS, FlowConfig, readFlowConfig } from './flow-config';
import {
  Arrival,
  VisitEvent,
  VisitState,
  amountDue,
  arrive,
  discountOf,
  heldForFee,
  moveVisit,
} from './visit-flow';
import {
  NOT_PRESENT,
  legacyBookingStatus,
  legacyOrderStatus,
  legacyVisitStep,
} from './visit-legacy';
import { QueuePlace, compareInQueue, priorityOf } from './visit-queue';

/** One visit that only moves by the rules, as VisitStore does it. */
class Patient {
  state: VisitState;

  constructor(
    input: Partial<Arrival> = {},
    public config: FlowConfig = FLOW_DEFAULTS,
  ) {
    this.state = arrive(
      {
        doctorId: 'dr-an',
        urgent: false,
        directService: false,
        hasVitals: false,
        fee: fee('dr-an'),
        orders: [],
        ...input,
      },
      config,
    );
  }

  do(event: VisitEvent): this {
    const result = moveVisit(this.state, event, this.config);
    if (!result.ok) throw new Error(`${event.type}: ${result.code}`);
    this.state = result.state;
    return this;
  }

  /** Why this cannot happen now. Nothing may have changed. */
  blocked(event: VisitEvent): string {
    const before = JSON.stringify(this.state);
    const result = moveVisit(this.state, event, this.config);
    expect(JSON.stringify(this.state)).toBe(before);
    return result.ok ? 'ALLOWED' : result.code;
  }

  pay = (...chargeIds: string[]) => this.do({ type: 'PAY', chargeIds });
  take = (doctorId = 'dr-an') =>
    this.do({ type: 'TAKE', doctorId, doctorBusy: false });
  order = (...ids: string[]) =>
    this.do({ type: 'ORDER', doctorId: 'dr-an', orders: ids.map(test) });
  result = (orderId: string) =>
    this.do({ type: 'RESULT', orderId }).do({ type: 'APPROVE', orderId });
  charge = (id: string) => this.state.charges.find((c) => c.id === id)!;
  progress = (id: string) =>
    this.state.orders.find((o) => o.id === id)?.progress;

  /** Fee paid, vital signs measured, in the room. */
  inRoom = () => this.pay('fee-dr-an').do({ type: 'VITALS_DONE' }).take();
}

const fee = (doctorId: string, listPrice = 200_000) => ({
  id: `fee-${doctorId}`,
  kind: 'CONSULTATION' as const,
  refId: doctorId,
  name: 'Consultation',
  listPrice,
});
const test = (id: string) => ({
  id,
  isProcedure: false,
  sentOut: false,
  charge: {
    id: `c-${id}`,
    kind: 'SERVICE' as const,
    refId: id,
    name: id,
    listPrice: 100_000,
  },
});
const medicine = {
  id: 'c-medicine',
  kind: 'MEDICINE' as const,
  refId: 'item-1',
  name: 'Paracetamol 500 mg',
  listPrice: 30_000,
};
const sign = (
  change: Partial<Extract<VisitEvent, { type: 'SIGN' }>> = {},
): VisitEvent => ({
  type: 'SIGN',
  doctorId: 'dr-an',
  missing: [],
  emergencyTransfer: false,
  prescribed: false,
  medicines: [],
  ...change,
});
const signWithMedicine = sign({ prescribed: true, medicines: [medicine] });
const refer = (
  change: Partial<Extract<VisitEvent, { type: 'REFER' }>> = {},
): VisitEvent => ({
  type: 'REFER',
  byId: 'dr-an',
  atDesk: false,
  doctorId: 'dr-binh',
  back: true,
  fee: fee('dr-binh'),
  ...change,
});

describe('The flow of a visit: the bugs of 01-danh-gia-luong.md', () => {
  it('1. a patient without tests is examined, signed and goes home', () => {
    const p = new Patient().inRoom().do(sign());
    expect(p.state).toMatchObject({ status: 'CLOSED', station: 'GONE_HOME' });
    expect(p.state.orders).toEqual([]);
  });

  it('2, 3. does not sign while the record check says that allergies were not asked', () => {
    const p = new Patient().inRoom();
    expect(p.blocked(sign({ missing: ['allergies'] }))).toBe(
      'EMR.RECORD_INCOMPLETE',
    );
  });

  it('4. an emergency goes straight to the doctor, before fee and vital signs', () => {
    const p = new Patient({ urgent: true });
    expect(p.state.station).toBe('WAITING_DOCTOR');
    expect(heldForFee(p.state, p.config)).toBe(false);
    p.take().order('blood');
    expect(p.blocked({ type: 'START_ORDER', orderId: 'blood' })).toBe(
      'ALLOWED',
    );
  });

  it('5. signing with a prescription does not close the visit', () => {
    const p = new Patient().inRoom().do(signWithMedicine);
    expect(p.state).toMatchObject({
      status: 'CLINICALLY_FINISHED',
      station: 'CHECKOUT',
      dispense: 'WAITING',
    });
    expect(p.blocked({ type: 'DISPENSE' })).toBe('VISIT.MEDICINE_UNPAID');
    p.pay('c-medicine').do({ type: 'MEDICINE_READY' }).do({ type: 'DISPENSE' });
    expect(p.state.status).toBe('CLOSED');
  });

  it('6. takes the consultation fee first, or afterwards when the clinic wants', () => {
    const before = new Patient({ hasVitals: true });
    expect(
      before.blocked({ type: 'TAKE', doctorId: 'dr-an', doctorBusy: false }),
    ).toBe('VISIT.FEE_UNPAID');
    expect(before.pay('fee-dr-an').take().state.station).toBe('WITH_DOCTOR');

    const after = new Patient(
      { hasVitals: true },
      { ...FLOW_DEFAULTS, payBefore: false },
    );
    after.take().do(sign());
    expect(after.state.status).toBe('CLINICALLY_FINISHED');
    expect(after.pay('fee-dr-an').state.status).toBe('CLOSED');
  });

  it('7. the fee is a charge with a price, not something free', () => {
    expect(new Patient().charge('fee-dr-an')).toMatchObject({
      amount: 200_000,
      status: 'UNPAID',
    });
  });

  it('8. waits for vital signs, unless the clinic does not measure them', () => {
    const p = new Patient();
    expect(p.state.station).toBe('WAITING_VITALS');
    expect(p.blocked({ type: 'VITALS_DONE' })).toBe('VISIT.FEE_UNPAID');
    p.pay('fee-dr-an').do({ type: 'VITALS_DONE' });
    expect(p.state.station).toBe('WAITING_DOCTOR');

    const off = new Patient({}, { ...FLOW_DEFAULTS, vitals: false });
    expect(off.state.station).toBe('WAITING_DOCTOR');
  });

  it('9. a result is approved, then read by the doctor', () => {
    const p = new Patient().inRoom().order('blood').pay('c-blood');
    p.do({ type: 'START_ORDER', orderId: 'blood' });
    p.do({ type: 'RESULT', orderId: 'blood' });
    expect(p.progress('blood')).toBe('AWAITING_APPROVAL');
    expect(p.state.station).toBe('DIAGNOSTICS');
    p.do({ type: 'APPROVE', orderId: 'blood' });
    expect(p.state.station).toBe('AWAITING_CONCLUSION');
    expect(p.take().progress('blood')).toBe('SEEN');
  });

  it('9b. a result that is not right goes back, with the same or a new sample', () => {
    const p = new Patient().inRoom().order('blood').pay('c-blood');
    p.do({ type: 'RESULT', orderId: 'blood' });
    p.do({ type: 'REDO', orderId: 'blood', newSample: true });
    expect(p.progress('blood')).toBe('ORDERED');
    expect(p.charge('c-blood').status).toBe('PAID'); // not paid twice
    p.do({ type: 'RESULT', orderId: 'blood' });
    p.do({ type: 'REDO', orderId: 'blood', newSample: false });
    expect(p.progress('blood')).toBe('IN_PROGRESS');
  });

  it('10. one test sent to another laboratory does not hold the visit', () => {
    const p = new Patient().inRoom();
    p.do({
      type: 'ORDER',
      doctorId: 'dr-an',
      orders: [test('blood'), { ...test('culture'), sentOut: true }],
    });
    p.pay('c-blood', 'c-culture').result('blood');
    expect(p.state.station).toBe('AWAITING_CONCLUSION');
    p.take().do(sign());
    expect(p.state.status).toBe('CLOSED');
    // Results arriving late still reach the doctor
    p.result('culture');
    expect(p.progress('culture')).toBe('APPROVED');
    p.do({ type: 'SEE_RESULT', orderId: 'culture', doctorId: 'dr-an' });
    expect(p.progress('culture')).toBe('SEEN');
    expect(p.state.status).toBe('CLOSED');
  });

  it('11. somebody who leaves without being seen owes nothing', () => {
    const p = new Patient().do({ type: 'LEAVE' });
    expect(p.state).toMatchObject({
      status: 'LEFT_EARLY',
      station: 'GONE_HOME',
    });
    expect(amountDue(p.state)).toBe(0);
    expect(p.blocked({ type: 'LEAVE' })).toBe('VISIT.ENDED');
  });

  it('12. medicine bought elsewhere is not charged', () => {
    const p = new Patient().inRoom().do(signWithMedicine);
    p.do({ type: 'BOUGHT_ELSEWHERE' });
    expect(p.charge('c-medicine').status).toBe('DROPPED');
    expect(p.state.status).toBe('CLOSED');
  });

  it('13. a paid service that is not done is given back', () => {
    const p = new Patient().inRoom().order('blood').pay('c-blood');
    p.do({ type: 'DECLINE', orderId: 'blood', reason: 'Afraid of needles' });
    expect(p.charge('c-blood')).toMatchObject({
      status: 'PAID',
      refundDue: true,
    });
    p.do({ type: 'REFUND', chargeIds: ['c-blood'] });
    expect(p.charge('c-blood').status).toBe('REFUNDED');
    expect(p.blocked({ type: 'REFUND', chargeIds: ['c-blood'] })).toBe(
      'BILLING.NOTHING_TO_REFUND',
    );
  });
  // 14 (walk-in limit) and 15 (patient codes) are not rules of a visit: see
  // booking-creation.service.spec.ts and patient-code.service.spec.ts
});

describe('The flow of a visit: the cases of 05-ra-soat-luong-kham.md', () => {
  it('1. an examination is interrupted for an emergency and goes on afterwards', () => {
    const p = new Patient().inRoom();
    p.do({ type: 'PAUSE', doctorId: 'dr-an' });
    expect(p.state).toMatchObject({ station: 'WAITING_DOCTOR', paused: true });
    p.take();
    expect(p.state).toMatchObject({ station: 'WITH_DOCTOR', paused: false });
  });

  it('1b. takes nobody while the doctor has somebody in the room', () => {
    const p = new Patient({ urgent: true });
    expect(
      p.blocked({ type: 'TAKE', doctorId: 'dr-an', doctorBusy: true }),
    ).toBe('BOOKING.DOCTOR_BUSY');
  });

  it('2. refusing one service leaves the others; refusing the last goes back to the doctor', () => {
    const p = new Patient().inRoom().order('blood', 'xray');
    expect(p.blocked({ type: 'DECLINE', orderId: 'blood', reason: ' ' })).toBe(
      'VISIT.REASON_NEEDED',
    );
    p.do({ type: 'DECLINE', orderId: 'xray', reason: 'Too expensive' });
    expect(p.state.station).toBe('DIAGNOSTICS');
    expect(p.charge('c-xray').status).toBe('DROPPED');
    p.do({ type: 'DECLINE', orderId: 'blood', reason: 'Too expensive' });
    expect(p.state.station).toBe('AWAITING_CONCLUSION');
    expect(p.state.orders.map((o) => o.notDoneReason)).toEqual([
      'Too expensive',
      'Too expensive',
    ]);
  });

  it('2b. the doctor takes an order back only while it is unpaid', () => {
    const p = new Patient().inRoom().order('blood', 'xray').pay('c-blood');
    expect(p.blocked({ type: 'WITHDRAW', orderId: 'blood' })).toBe(
      'VISIT.ORDER_PAID',
    );
    p.do({ type: 'WITHDRAW', orderId: 'xray' });
    expect(p.progress('xray')).toBeUndefined();
  });

  it('3. leaving after paying for a test that was not done asks for a refund', () => {
    const p = new Patient().inRoom().order('blood').pay('c-blood');
    p.do({ type: 'LEAVE' });
    expect(p.charge('c-blood').refundDue).toBe(true);
    expect(p.charge('fee-dr-an').refundDue).toBe(false); // the doctor saw them
  });

  it('4. leaving early owes what was done, not what was not', () => {
    const p = new Patient({ urgent: true }).take().order('blood', 'xray');
    p.do({ type: 'START_ORDER', orderId: 'blood' }).do({ type: 'LEAVE' });
    expect(p.charge('c-blood').status).toBe('OWED');
    expect(p.charge('fee-dr-an').status).toBe('OWED');
    expect(p.charge('c-xray').status).toBe('DROPPED');
    expect(amountDue(p.state)).toBe(300_000);
    // The sample is still analysed, and the debt can still be paid
    p.result('blood').pay('c-blood', 'fee-dr-an');
    expect(p.state.status).toBe('LEFT_EARLY');
    expect(amountDue(p.state)).toBe(0);
  });

  it('6. a replacement prescription bills the medicine anew', () => {
    const p = new Patient().inRoom().do(signWithMedicine).pay('c-medicine');
    p.do({
      type: 'REPLACE_PRESCRIPTION',
      doctorId: 'dr-an',
      medicines: [{ ...medicine, id: 'c-other' }],
    });
    expect(p.charge('c-medicine').refundDue).toBe(true);
    expect(p.charge('c-other').status).toBe('UNPAID');
    expect(p.state.dispense).toBe('WAITING');
  });

  describe('7. several specialties in one visit', () => {
    it('an invited doctor gives an opinion and sends the patient back', () => {
      const p = new Patient().inRoom().do(refer());
      expect(p.state).toMatchObject({
        currentDoctorId: 'dr-binh',
        doctorId: 'dr-an',
        station: 'WAITING_DOCTOR',
      });
      expect(heldForFee(p.state, p.config)).toBe(true);
      p.pay('fee-dr-binh').take('dr-binh');
      expect(p.blocked(sign({ doctorId: 'dr-binh' }))).toBe(
        'VISIT.NOT_IN_CHARGE',
      );
      expect(p.blocked(refer({ byId: 'dr-binh', doctorId: 'dr-chi' }))).toBe(
        'VISIT.INVITED_CANNOT_REFER',
      );
      p.do({ type: 'FINISH_PART', doctorId: 'dr-binh' });
      expect(p.state).toMatchObject({
        currentDoctorId: 'dr-an',
        station: 'AWAITING_CONCLUSION',
      });
      expect(p.take().do(sign()).state.status).toBe('CLOSED');
    });

    it('a doctor hands the patient over: the other one signs', () => {
      const p = new Patient().inRoom().do(refer({ back: false, fee: null }));
      expect(p.state.doctorId).toBe('dr-binh');
      p.take('dr-binh').do(sign({ doctorId: 'dr-binh' }));
      expect(p.state.status).toBe('CLOSED');
    });

    it('a second specialty asked for at the desk has to be seen before signing', () => {
      const p = new Patient().do(refer({ byId: 'desk', atDesk: true }));
      expect(p.state.currentDoctorId).toBe('dr-an');
      p.inRoom();
      expect(p.blocked(sign())).toBe('VISIT.OTHER_PART_OPEN');
      p.do(refer({ fee: null }));
      expect(p.state.currentDoctorId).toBe('dr-binh');
      expect(p.state.charges).toHaveLength(2);
    });

    it('a referral is taken back until the other doctor starts', () => {
      const p = new Patient().inRoom().do(refer()).pay('fee-dr-binh');
      p.do({ type: 'UNREFER', doctorId: 'dr-binh' });
      expect(p.charge('fee-dr-binh').refundDue).toBe(true);
      expect(p.state.station).toBe('AWAITING_CONCLUSION');
      p.take().do(refer({ fee: { ...fee('dr-binh'), id: 'fee-again' } }));
      p.pay('fee-again').take('dr-binh');
      expect(p.blocked({ type: 'UNREFER', doctorId: 'dr-binh' })).toBe(
        'VISIT.REFERRAL_STARTED',
      );
    });

    it('leaving before the second doctor owes only the first', () => {
      const p = new Patient(
        { hasVitals: true },
        { ...FLOW_DEFAULTS, payBefore: false },
      );
      p.take()
        .do(refer({ back: false }))
        .do({ type: 'LEAVE' });
      expect(p.charge('fee-dr-an').status).toBe('OWED');
      expect(p.charge('fee-dr-binh').status).toBe('DROPPED');
    });

    it('changing the doctor keeps a fee of the same price and refunds another', () => {
      const change = (listPrice: number): VisitEvent => ({
        type: 'CHANGE_DOCTOR',
        doctorId: 'dr-binh',
        fee: fee('dr-binh', listPrice),
      });
      const same = new Patient().pay('fee-dr-an').do(change(200_000));
      expect(same.state.charges).toHaveLength(1);
      expect(heldForFee(same.state, same.config)).toBe(false);

      const other = new Patient().pay('fee-dr-an').do(change(300_000));
      expect(other.charge('fee-dr-an').refundDue).toBe(true);
      expect(other.charge('fee-dr-binh').status).toBe('UNPAID');

      expect(new Patient().inRoom().blocked(change(200_000))).toBe(
        'VISIT.ALREADY_SEEN',
      );
    });
  });

  it('8. an emergency transfer does not wait at the desk; the debt stays', () => {
    const p = new Patient({ urgent: true }).take();
    p.do(sign({ emergencyTransfer: true }));
    expect(p.state).toMatchObject({ status: 'CLOSED', station: 'GONE_HOME' });
    expect(p.charge('fee-dr-an').status).toBe('OWED');
  });

  it('12, 16. procedures and samples sent out can be switched off', () => {
    const config = { ...FLOW_DEFAULTS, procedures: false, outsideLab: false };
    const p = new Patient({}, config).inRoom();
    const order = (change: object): VisitEvent => ({
      type: 'ORDER',
      doctorId: 'dr-an',
      orders: [{ ...test('x'), ...change }],
    });
    expect(p.blocked(order({ isProcedure: true }))).toBe(
      'VISIT.PROCEDURES_OFF',
    );
    expect(p.blocked(order({ sentOut: true }))).toBe('VISIT.OUTSIDE_LAB_OFF');
  });

  it('13. a cashier discounts up to the limit, with a reason, never medicine', () => {
    const p = new Patient();
    const discount = (percent: number, reason = 'Hardship'): VisitEvent => ({
      type: 'DISCOUNT',
      chargeId: 'fee-dr-an',
      percent,
      reason,
      limit: 20,
    });
    expect(p.blocked(discount(30))).toBe('BILLING.DISCOUNT_TOO_HIGH');
    expect(p.blocked(discount(10, ''))).toBe('VISIT.REASON_NEEDED');
    expect(p.do(discount(20)).charge('fee-dr-an').amount).toBe(160_000);
    expect(p.do(discount(0, '')).charge('fee-dr-an').amount).toBe(200_000);
    expect(discountOf(123_000, 15)).toBe(18_000);

    p.inRoom().do(signWithMedicine);
    expect(
      p.blocked({ ...discount(10), chargeId: 'c-medicine' } as VisitEvent),
    ).toBe('BILLING.NO_MEDICINE_DISCOUNT');
  });

  it('13b. what costs nothing needs no payment', () => {
    const p = new Patient({ fee: fee('dr-an', 0) });
    expect(p.charge('fee-dr-an').status).toBe('PAID');
    p.do({ type: 'LEAVE' });
    expect(p.charge('fee-dr-an')).toMatchObject({
      status: 'DROPPED',
      refundDue: false,
    });
  });
});

describe('The flow of a visit: other rules', () => {
  it('does not start a test that is not paid', () => {
    const p = new Patient().inRoom().order('blood');
    for (const type of ['START_ORDER', 'RESULT'] as const) {
      expect(p.blocked({ type, orderId: 'blood' })).toBe('EMR.ORDER_UNPAID');
    }
  });

  it('lets the doctor conclude early once one result is in', () => {
    const take = {
      type: 'TAKE',
      doctorId: 'dr-an',
      doctorBusy: false,
    } as const;
    const p = new Patient().inRoom().order('blood', 'urine');
    p.pay('c-blood', 'c-urine');
    expect(p.blocked({ ...take, early: true })).toBe('EMR.RESULTS_FIRST');
    p.result('blood');
    expect(p.blocked(take)).toBe('EMR.RESULTS_FIRST');
    p.do({ ...take, early: true });
    expect(p.state.station).toBe('WITH_DOCTOR');
    p.do(sign());
    expect(p.state.signed).toBe(true);
    // The other result still comes in, late
    p.result('urine');
    expect(p.progress('urine')).toBe('APPROVED');
  });

  it('gives no conclusion while a test is running', () => {
    const p = new Patient().inRoom().order('blood').pay('c-blood');
    expect(p.blocked(sign())).toBe('EMR.RESULTS_FIRST');
    expect(
      p.blocked({ type: 'TAKE', doctorId: 'dr-an', doctorBusy: false }),
    ).toBe('EMR.RESULTS_FIRST');
  });

  it('frees the doctor while the patient is at the tests', () => {
    expect(new Patient().inRoom().order('blood').state.station).toBe(
      'DIAGNOSTICS',
    );
  });

  it('does not order for a patient the doctor has not seen', () => {
    expect(
      new Patient().blocked({
        type: 'ORDER',
        doctorId: 'dr-an',
        orders: [test('blood')],
      }),
    ).toBe('VISIT.EXAMINE_FIRST');
  });

  it('starts a visit for named services at the tests, without a fee', () => {
    const p = new Patient({
      directService: true,
      fee: null,
      orders: [test('blood')],
    });
    expect(p.state.station).toBe('DIAGNOSTICS');
    p.pay('c-blood').result('blood').take().do(sign());
    expect(p.state.status).toBe('CLOSED');
  });

  it('lets somebody go home who still owes money', () => {
    const p = new Patient(
      { hasVitals: true },
      { ...FLOW_DEFAULTS, payBefore: false },
    );
    p.take().do(signWithMedicine).do({ type: 'CLOSE_WITH_DEBT' });
    expect(p.state).toMatchObject({ status: 'CLOSED', dispense: 'ELSEWHERE' });
    expect(p.charge('fee-dr-an').status).toBe('OWED');
    expect(p.charge('c-medicine').status).toBe('DROPPED');
  });

  it('nobody waits at a step that was switched off', () => {
    const waiting = new Patient();
    waiting.config = { ...FLOW_DEFAULTS, vitals: false };
    waiting.do({ type: 'SETTINGS_CHANGED' });
    expect(waiting.state.station).toBe('WAITING_DOCTOR');

    const p = new Patient().inRoom().order('blood').pay('c-blood');
    p.do({ type: 'RESULT', orderId: 'blood' });
    p.config = { ...FLOW_DEFAULTS, approveResults: false };
    p.do({ type: 'SETTINGS_CHANGED' });
    expect(p.state.station).toBe('AWAITING_CONCLUSION');
  });

  it('reads the settings, and the default for whatever is missing or wrong', () => {
    expect(readFlowConfig([])).toEqual(FLOW_DEFAULTS);
    expect(
      readFlowConfig([
        { key: 'flow.payBefore', value: 'false' },
        { key: 'flow.cashierMaxDiscount', value: '50' },
        { key: 'flow.vitals', value: 'maybe' },
        { key: 'flow.unknown', value: '1' },
      ]),
    ).toEqual({ ...FLOW_DEFAULTS, payBefore: false, cashierMaxDiscount: 50 });
  });
});

describe('What the old screens see', () => {
  const step = (p: Patient, diagnosed = false, prescribed = false) =>
    legacyVisitStep(p.state, { diagnosed, prescribed });

  it('follows a visit with a test from arrival to the end', () => {
    const p = new Patient();
    const seen = () => [legacyBookingStatus(p.state, null), step(p)];
    expect(seen()).toEqual(['CHECKED_IN', 'SYMPTOMS_TAKEN']);
    p.inRoom();
    expect(seen()).toEqual(['IN_PROGRESS', 'SYMPTOMS_TAKEN']);
    p.order('blood');
    expect(seen()).toEqual(['IN_PROGRESS', 'SERVICES_ORDERED']);
    expect(legacyOrderStatus(p.state, p.state.orders[0])).toBe('PENDING');
    p.pay('c-blood');
    expect(seen()).toEqual(['AWAITING_RESULTS', 'AWAITING_RESULTS']);
    expect(legacyOrderStatus(p.state, p.state.orders[0])).toBe('PAID');
    p.result('blood');
    expect(seen()).toEqual(['AWAITING_RESULTS', 'RESULTS_READY']);
    expect(legacyOrderStatus(p.state, p.state.orders[0])).toBe('COMPLETED');
    p.take();
    expect(step(p, true)).toBe('DIAGNOSED');
    expect(step(p, true, true)).toBe('PRESCRIBED');
    p.do(sign());
    expect(seen()).toEqual(['COMPLETED', 'COMPLETED']);
  });

  it('has a word for each way of leaving', () => {
    const p = new Patient().do({ type: 'LEAVE' });
    expect(legacyBookingStatus(p.state, NOT_PRESENT)).toBe('NO_SHOW');
    expect(legacyBookingStatus(p.state, 'Changed their mind')).toBe(
      'CANCELLED',
    );
    const seen = new Patient().inRoom().do({ type: 'LEAVE' });
    expect(legacyBookingStatus(seen.state, null)).toBe('COMPLETED');
    expect(step(seen)).toBeNull();
  });
});

describe('Who goes in next', () => {
  const now = new Date('2026-12-29T03:00:00Z');
  const place = (minutes: number, change: Partial<QueuePlace> = {}) => ({
    station: 'WAITING_DOCTOR' as const,
    urgent: false,
    paused: false,
    priorityReason: null,
    missedCalls: 0,
    fasting: false,
    since: new Date(now.getTime() - minutes * 60_000),
    dueAt: null,
    ...change,
  });

  it('emergencies, interrupted, priority, then waiting time', () => {
    const places = {
      later: place(10),
      longest: place(60),
      old: place(5, { priorityReason: 'AGE_75' }),
      interrupted: place(3, { paused: true }),
      emergency: place(1, { urgent: true }),
      missed: place(90, { missedCalls: 1 }),
      early: place(80, { dueAt: new Date(now.getTime() + 3_600_000) }),
      withResults: place(2, { station: 'AWAITING_CONCLUSION' }),
    };
    const order = Object.entries(places)
      .sort(([, a], [, b]) => compareInQueue(a, b, now))
      .map(([name]) => name);
    expect(order).toEqual([
      'emergency',
      'interrupted',
      'old',
      'withResults',
      'longest',
      'later',
      'early',
      'missed',
    ]);
  });

  it.each([
    ['1951-12-29', null, 'AGE_75'],
    ['1951-12-30', null, null],
    ['2020-12-30', null, 'UNDER_6'],
    ['2020-12-29', null, null],
    ['1996-01-01', true, 'PREGNANT'],
    ['1996-01-01', false, null],
  ])('born %s, pregnant %s: %s', (birth, pregnant, expected) => {
    expect(priorityOf({ dateOfBirth: new Date(birth), pregnant }, now)).toBe(
      expected,
    );
  });
});
