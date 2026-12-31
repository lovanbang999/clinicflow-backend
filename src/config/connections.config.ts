/** Outside systems the clinic talks to. Text messages have a module of their own. */
export const CONNECTIONS = [
  'PRESCRIPTION',
  'SIGNATURE',
  'INVOICE',
  'PAYMENT',
] as const;
export type Connection = (typeof CONNECTIONS)[number];

type Env = Record<string, unknown>;

const isProduction = (env: Env) => env.NODE_ENV === 'production';

/** `PRESCRIPTION_PROVIDER` and the like. On a developer's machine: the simulator. */
export const providerOf = (
  connection: Connection | 'MESSAGE',
  env: Env = process.env,
): string =>
  (env[`${connection}_PROVIDER`] as string | undefined)?.trim() ||
  (isProduction(env) ? 'none' : 'simulator');

const DEV_SECRET = 'simulator-on-this-machine';

export const simulatorConfig = (env: Env = process.env) => ({
  url: (env.SIMULATOR_URL as string) || 'http://localhost:4010',
  /** Both sides sign with it, so nobody else can say that money came in. */
  secret:
    (env.SIMULATOR_SECRET as string) || (isProduction(env) ? '' : DEV_SECRET),
});

/** Where the payment provider reports money: this backend, as it sees it. */
export const paymentNoticeUrl = (env: Env = process.env): string =>
  (env.PAYMENT_NOTICE_URL as string) ||
  `http://localhost:${(env.PORT as string) || 3000}/api/payments/notices`;

/** Account of the clinic at the national prescription system. */
export const facilityAccount = (env: Env = process.env) => ({
  code: (env.PRESCRIPTION_FACILITY_CODE as string) || '00001',
  password: (env.PRESCRIPTION_FACILITY_PASSWORD as string) || 'simulated',
  doctorPassword: (env.PRESCRIPTION_DOCTOR_PASSWORD as string) || 'simulated',
});

/** Phones that sign in with one fixed code, to show the app online. */
export function demoLogin(env: Env = process.env) {
  const phones = ((env.DEMO_PHONES as string) ?? '')
    .split(',')
    .map((phone) => phone.trim())
    .filter(Boolean);
  return { phones, code: (env.DEMO_LOGIN_CODE as string)?.trim() ?? '' };
}

/** What is wrong with these settings, for the check at startup. */
export function connectionProblems(env: Env): string[] {
  const usesSimulator = CONNECTIONS.some(
    (connection) => providerOf(connection, env) === 'simulator',
  );
  const usesServer = providerOf('MESSAGE', env) === 'server';
  const { phones, code } = demoLogin(env);
  return [
    // The first 5 characters of every prescription code
    !/^[0-9a-z]{5}$/i.test(facilityAccount(env).code) &&
      'PRESCRIPTION_FACILITY_CODE must have 5 letters or digits',
    // With a secret everybody can read here, anybody could make a receipt
    (usesSimulator || usesServer) &&
      !simulatorConfig(env).secret &&
      'SIMULATOR_SECRET is needed to use a simulator in production',
    phones.length > 0 &&
      !/^\d{6}$/.test(code) &&
      'DEMO_LOGIN_CODE must have 6 digits when DEMO_PHONES is set',
  ].filter((problem) => typeof problem === 'string');
}
