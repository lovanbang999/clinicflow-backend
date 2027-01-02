/**
 * How this clinic works: SystemConfig, group FLOW. A value nobody has set has
 * the default here, the same as in the mockup.
 */
export interface FlowConfig {
  /** The consultation fee is paid before the doctor sees the patient. */
  payBefore: boolean;
  /** Vital signs are measured before the doctor sees the patient. */
  vitals: boolean;
  /** Somebody approves a result before the doctor receives it. */
  approveResults: boolean;
  /** The clinic sells medicine. */
  pharmacy: boolean;
  /** Injections, dressings and the like can be ordered. */
  procedures: boolean;
  /** Samples can go to another laboratory. */
  outsideLab: boolean;
  /** What a patient who comes back as agreed pays, in percent of the fee. */
  followUpFeePercent: number;
  /** How many days late still counts as coming back as agreed. */
  followUpGraceDays: number;
  /** What a second specialty in the same visit costs, in percent of the fee. */
  secondDoctorFeePercent: number;
  /** The largest discount a cashier gives without the owner, in percent. */
  cashierMaxDiscount: number;
  /** Patients can chat with the assistant, which sends text to providers abroad. */
  assistant: boolean;
}

export const FLOW_DEFAULTS: FlowConfig = {
  payBefore: true,
  vitals: true,
  approveResults: true,
  pharmacy: true,
  procedures: true,
  outsideLab: true,
  followUpFeePercent: 50,
  followUpGraceDays: 3,
  secondDoctorFeePercent: 100,
  cashierMaxDiscount: 20,
  assistant: true,
};

export const FLOW_CATEGORY = 'FLOW';

/** Ignores rows that are unknown or unreadable, so a typing error cannot stop the clinic. */
export function readFlowConfig(
  rows: { key: string; value: string }[],
): FlowConfig {
  const config = { ...FLOW_DEFAULTS } as Record<string, boolean | number>;
  for (const { key, value } of rows) {
    const name = key.replace(/^flow\./, '');
    if (!Object.hasOwn(FLOW_DEFAULTS, name)) continue;
    if (typeof config[name] === 'boolean') {
      if (value === 'true' || value === 'false')
        config[name] = value === 'true';
    } else if (/^\d+$/.test(value)) {
      config[name] = Number(value);
    }
  }
  return config as unknown as FlowConfig;
}
