import { ageOn } from 'src/common/utils/age.util';
import { maskName } from 'src/common/utils/mask-name.util';
import { maskPhone, toPhone } from 'src/common/utils/phone.util';
import { followUpPrice, followUpUntil } from '../visits/follow-up';
import { canOpenRelative } from './family-rules';
import { lastMealAt, mayStartAt } from './fasting';
import { courseOf, dayPartsOf } from './medicine-times';
import { isForPatient, needsExplaining } from './result-rules';
import { nowOf, VisitNow } from './visit-now';

const day = (text: string) => new Date(`${text}T00:00:00.000Z`);

describe('phone numbers', () => {
  it.each([
    ['0912345678', '0912345678'],
    ['+84 912 345 678', '0912345678'],
    ['0912.345.678', '0912345678'],
    ['84912345678', '0912345678'],
    ['0212345678', null], // a landline gets no message
    ['091234567', null],
    ['', null],
  ])('reads %s as %s', (text, phone) => {
    expect(toPhone(text)).toBe(phone);
  });

  it('hides the middle', () => {
    expect(maskPhone('0912345678')).toBe('09** *** 678');
  });
});

describe('maskName', () => {
  it.each([
    ['Nguyễn Thị Lan Anh', 'Nguyễn T. L. Anh'],
    ['Trần Bình', 'T. Bình'],
    ['Madonna', 'Madonna'],
  ])('writes %s as %s', (name, masked) => {
    expect(maskName(name)).toBe(masked);
  });
});

describe('ageOn', () => {
  it('counts the birthday itself', () => {
    expect(ageOn(day('2010-05-20'), day('2028-05-19'))).toBe(17);
    expect(ageOn(day('2010-05-20'), day('2028-05-20'))).toBe(18);
  });
});

describe('canOpenRelative', () => {
  const today = day('2026-12-30');
  const child = day('2015-01-01');
  const adult = day('1960-01-01');
  const verified = { status: 'VERIFIED', agreedAt: null } as const;

  it('needs the front desk', () => {
    const waiting = { status: 'WAITING', agreedAt: null } as const;
    expect(canOpenRelative(waiting, child, today)).toBe(false);
    expect(canOpenRelative(verified, child, today)).toBe(true);
  });

  it('needs an adult to agree in person', () => {
    expect(canOpenRelative(verified, adult, today)).toBe(false);
    expect(
      canOpenRelative({ ...verified, agreedAt: today }, adult, today),
    ).toBe(true);
  });

  it('closes when a child turns 18, and without a birthday', () => {
    expect(canOpenRelative(verified, day('2008-12-31'), today)).toBe(true);
    expect(canOpenRelative(verified, day('2008-12-30'), today)).toBe(false);
    expect(canOpenRelative(verified, null, today)).toBe(false);
  });
});

describe('results for the patient', () => {
  const signedAt = day('2026-12-30');
  const order = { progress: 'SEEN', explanation: null, alert: null } as const;

  it('come with the signature of the doctor', () => {
    expect(isForPatient(order, null)).toBe(false);
    expect(isForPatient(order, signedAt)).toBe(true);
    expect(isForPatient({ ...order, progress: 'APPROVED' }, signedAt)).toBe(
      true,
    );
  });

  it.each(['ORDERED', 'IN_PROGRESS', 'AWAITING_APPROVAL', 'NOT_DONE'] as const)(
    'do not come while %s',
    (progress) => {
      expect(isForPatient({ ...order, progress }, signedAt)).toBe(false);
    },
  );

  it('wait for words of the doctor when a value is critical', () => {
    const critical = { ...order, alert: { id: 'a' } };
    expect(needsExplaining(critical)).toBe(true);
    expect(isForPatient(critical, signedAt)).toBe(false);
    expect(isForPatient({ ...critical, explanation: '  ' }, signedAt)).toBe(
      false,
    );
    expect(isForPatient({ ...critical, explanation: 'Fine' }, signedAt)).toBe(
      true,
    );
  });
});

describe('fasting', () => {
  const blood = [{ fastingHours: 8 }, { fastingHours: 0 }];

  it('keeps the tests in the morning', () => {
    expect(mayStartAt('11:30', blood, false)).toBe(true);
    expect(mayStartAt('12:00', blood, false)).toBe(false);
    expect(mayStartAt('15:00', [{ fastingHours: 0 }], false)).toBe(true);
  });

  it('is never asked of somebody with diabetes', () => {
    expect(mayStartAt('15:00', blood, true)).toBe(true);
    expect(lastMealAt(day('2027-01-04'), '08:00', blood, true)).toBeNull();
  });

  it('counts back from the appointment, in clinic time', () => {
    expect(lastMealAt(day('2027-01-04'), '08:00', blood, false)).toEqual(
      new Date('2027-01-04T00:00:00+07:00'),
    );
    expect(lastMealAt(day('2027-01-04'), '08:00', [], false)).toBeNull();
  });
});

describe('medicines', () => {
  const of = (frequencyCode: string | null, timingCode: string | null = null) =>
    dayPartsOf({ frequencyCode, timingCode });

  it('are listed by the part of the day', () => {
    expect(of('TWICE_DAILY')).toEqual(['MORNING', 'EVENING']);
    expect(of('ONCE_DAILY')).toEqual(['MORNING']);
    expect(of('ONCE_DAILY', 'BEDTIME')).toEqual(['EVENING']);
    expect(of('AS_NEEDED')).toEqual(['AS_NEEDED']);
    expect(of(null)).toEqual(['OTHER']);
  });

  it('end on the last day of the course', () => {
    const start = day('2026-12-28');
    expect(courseOf(start, 5, day('2026-12-30'))).toEqual({
      endsOn: day('2027-01-01'),
      daysLeft: 3,
      isCurrent: true,
    });
    expect(courseOf(start, 5, day('2027-01-01')).isCurrent).toBe(true);
    expect(courseOf(start, 5, day('2027-01-02')).isCurrent).toBe(false);
    expect(courseOf(start, null, start).isCurrent).toBe(false);
  });
});

describe('the price of a return visit', () => {
  const config = { followUpFeePercent: 50, followUpGraceDays: 3 };
  const due = day('2027-01-10');

  it('is lower until a few days after the agreed day', () => {
    expect(followUpUntil(due, config)).toEqual(day('2027-01-13'));
    expect(followUpPrice(300_000, config, due, day('2027-01-13'))).toBe(
      150_000,
    );
    expect(followUpPrice(300_000, config, due, day('2027-01-14'))).toBeNull();
  });

  it('is the full one without an agreed day or a reduction', () => {
    expect(followUpPrice(300_000, config, null, due)).toBeNull();
    expect(
      followUpPrice(300_000, { ...config, followUpFeePercent: 100 }, due, due),
    ).toBeNull();
  });
});

describe('nowOf', () => {
  const visit: VisitNow = {
    status: 'OPEN',
    station: 'WAITING_DOCTOR',
    missedCalls: 0,
    dueAmount: 0,
    isHeld: false,
    urgent: false,
    dispenseStatus: null,
  };
  it.each<[string, Partial<VisitNow>]>([
    ['QUEUE', {}],
    ['PAY_FIRST', { isHeld: true, dueAmount: 1 }],
    ['CALLED_ABSENT', { missedCalls: 1 }],
    ['VITALS', { station: 'WAITING_VITALS' }],
    ['WITH_DOCTOR', { station: 'WITH_DOCTOR', dueAmount: 1 }],
    ['PAY_TESTS', { station: 'DIAGNOSTICS', dueAmount: 1 }],
    ['TESTS', { station: 'DIAGNOSTICS', dueAmount: 1, urgent: true }],
    ['TESTS', { station: 'DIAGNOSTICS' }],
    ['RESULTS', { station: 'AWAITING_CONCLUSION' }],
    ['PAY_REST', { station: 'CHECKOUT', dueAmount: 1 }],
    ['PHARMACY', { station: 'CHECKOUT', dispenseStatus: 'READY' }],
    ['FINISHED', { station: 'CHECKOUT', dispenseStatus: 'DISPENSED' }],
  ])('says %s', (step, change) => {
    expect(nowOf({ ...visit, ...change })).toBe(step);
  });

  it('says nothing after the visit', () => {
    expect(nowOf({ ...visit, status: 'CLOSED' })).toBeNull();
    expect(nowOf({ ...visit, status: 'LEFT_EARLY' })).toBeNull();
  });
});
