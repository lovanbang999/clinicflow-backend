import {
  connectionProblems,
  demoLogin,
  providerOf,
} from './connections.config';

const production = { NODE_ENV: 'production' };

describe('connections', () => {
  it('are simulated for developers and off in production', () => {
    expect(providerOf('INVOICE', {})).toBe('simulator');
    expect(providerOf('INVOICE', production)).toBe('none');
    expect(connectionProblems({})).toEqual([]);
    expect(connectionProblems(production)).toEqual([]);
  });

  it('need a secret of their own to be simulated in production', () => {
    const demo = { ...production, PAYMENT_PROVIDER: 'simulator' };
    expect(connectionProblems(demo)).toHaveLength(1);
    expect(connectionProblems({ ...demo, SIMULATOR_SECRET: 'x' })).toEqual([]);
  });

  it('need a clinic code that fits into the code of a prescription', () => {
    const codeOf = (PRESCRIPTION_FACILITY_CODE: string) =>
      connectionProblems({ PRESCRIPTION_FACILITY_CODE });
    expect(codeOf('79A12')).toEqual([]);
    expect(codeOf('79001-2')).toHaveLength(1);
  });

  it('need a code of 6 digits for demo phones', () => {
    const DEMO_PHONES = '0900000001, 0900000002';
    expect(demoLogin({ DEMO_PHONES }).phones).toHaveLength(2);
    expect(connectionProblems({ DEMO_PHONES })).toHaveLength(1);
    expect(
      connectionProblems({ DEMO_PHONES, DEMO_LOGIN_CODE: '123456' }),
    ).toEqual([]);
  });
});
