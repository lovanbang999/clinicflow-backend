import { isNoticeRight, signNotice } from './notice-signature';

describe('the signature of a notice', () => {
  const fields = { code: 'QR1', amount: 150_000, bankRef: 'FT1' };
  const now = Date.now();
  const time = String(now);
  const signature = signNotice(fields, 'secret', time);
  const check = (over: {
    fields?: Record<string, string | number>;
    secret?: string;
    time?: string;
    signature?: string;
    now?: number;
  }) =>
    isNoticeRight(
      over.fields ?? fields,
      over.secret ?? 'secret',
      'time' in over ? over.time : time,
      'signature' in over ? over.signature : signature,
      over.now ?? now,
    );

  it('is the same whatever the order of the fields', () => {
    const { code, ...rest } = fields;
    expect(check({ fields: { ...rest, code } })).toBe(true);
  });

  it.each([
    ['another amount', { fields: { ...fields, amount: 1 } }],
    ['another secret', { secret: 'guess' }],
    ['no secret', { secret: '' }],
    ['no signature', { signature: undefined }],
    ['a short signature', { signature: 'ab' }],
    ['no time', { time: undefined }],
    ['a time that is no number', { time: 'NaN' }],
    ['another time', { time: String(now + 1) }],
    ['an old notice', { now: now + 6 * 60_000 }],
  ])('refuses %s', (_, over) => {
    expect(check(over)).toBe(false);
  });
});
