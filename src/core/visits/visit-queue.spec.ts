import {
  QueuePlace,
  ageInMonths,
  compareInQueue,
  priorityOf,
} from './visit-queue';

const NOW = new Date('2027-01-04T03:00:00Z');
const minutesAgo = (minutes: number) =>
  new Date(NOW.getTime() - minutes * 60_000);
const place = (name: string, more: Partial<QueuePlace> = {}) => ({
  name,
  station: 'WAITING_DOCTOR' as const,
  urgent: false,
  paused: false,
  priorityReason: null,
  missedCalls: 0,
  fasting: false,
  since: minutesAgo(10),
  dueAt: null,
  ...more,
});
const order = (...places: ReturnType<typeof place>[]) =>
  [...places].sort((a, b) => compareInQueue(a, b, NOW)).map((p) => p.name);

describe('queue', () => {
  it('calls emergency, interrupted, priority, results, then the others', () => {
    expect(
      order(
        place('early', { dueAt: minutesAgo(-30), since: minutesAgo(90) }),
        place('missed', { missedCalls: 1, since: minutesAgo(80) }),
        place('waited 20', { since: minutesAgo(20) }),
        place('waited 40', { since: minutesAgo(40) }),
        place('fasting', { fasting: true, since: minutesAgo(5) }),
        place('results', { station: 'AWAITING_CONCLUSION' }),
        place('aged 80', { priorityReason: 'AGE_75' }),
        place('interrupted', { paused: true }),
        place('emergency', { urgent: true, since: minutesAgo(1) }),
      ),
    ).toEqual([
      'emergency',
      'interrupted',
      'aged 80',
      'results',
      'fasting',
      'waited 40',
      'waited 20',
      'early',
      'missed',
    ]);
  });

  it('gives priority by age and pregnancy', () => {
    const born = (dateOfBirth: string | null, pregnant = false) =>
      priorityOf(
        { dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null, pregnant },
        NOW,
      );
    expect(born('2021-01-05')).toBe('UNDER_6');
    expect(born('2021-01-04')).toBeNull();
    expect(born('1952-01-04')).toBe('AGE_75');
    expect(born('1952-01-05')).toBeNull();
    expect(born('1995-01-01', true)).toBe('PREGNANT');
    expect(born(null)).toBeNull();
  });

  it('counts whole months', () => {
    expect(ageInMonths(new Date('2026-12-05'), NOW)).toBe(0);
    expect(ageInMonths(new Date('2026-12-04'), NOW)).toBe(1);
  });
});
