import { FLOW_DEFAULTS, readFlowConfig } from './flow-config';

describe('readFlowConfig', () => {
  it('has a default for everything', () => {
    expect(readFlowConfig([])).toEqual(FLOW_DEFAULTS);
  });

  it('reads what the clinic has set', () => {
    expect(
      readFlowConfig([
        { key: 'flow.vitals', value: 'false' },
        { key: 'flow.followUpFeePercent', value: '30' },
      ]),
    ).toEqual({ ...FLOW_DEFAULTS, vitals: false, followUpFeePercent: 30 });
  });

  it('ignores what it does not understand', () => {
    expect(
      readFlowConfig([
        { key: 'flow.vitals', value: 'no' },
        { key: 'flow.cashierMaxDiscount', value: '-5' },
        { key: 'flow.unknown', value: '1' },
        { key: 'flow.toString', value: '1' },
      ]),
    ).toEqual(FLOW_DEFAULTS);
  });
});
