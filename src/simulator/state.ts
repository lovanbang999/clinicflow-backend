import { randomInt } from 'crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname } from 'path';

export const SERVICES = [
  'prescriptions',
  'signatures',
  'invoices',
  'messages',
  'zalo',
  'payments',
] as const;
export type Service = (typeof SERVICES)[number];

/**
 * ok: answers at once.
 * slow: does the work, and answers after everybody has given up.
 * error: does nothing and answers with error 500.
 * duplicate: does the work but the first answer gets lost, so it is asked
 * again. Notices about money are sent twice.
 * refuse: says no.
 */
export const MODES = ['ok', 'slow', 'error', 'duplicate', 'refuse'] as const;
export type Mode = (typeof MODES)[number];

export interface KeyPair {
  key: string;
  certificate: string;
}

export interface SavedInvoice {
  asked: string;
  number: string;
  officialNumber: string;
  authorityCode: string;
  lookupCode: string;
  issuedAt: string;
  xml: string;
}

export interface SavedPayment {
  code: string;
  amount: number;
  noticeUrl: string;
  providerRef: string;
  expiresAt: string;
  paid: number;
}

const empty = () => ({
  modes: Object.fromEntries(SERVICES.map((s) => [s, 'ok'])) as Record<
    Service,
    Mode
  >,
  authority: null as KeyPair | null,
  clock: null as KeyPair | null,
  signers: {} as Record<string, KeyPair>,
  doctors: [] as string[],
  tokens: {} as Record<string, string>,
  /** Code of the prescription and the hash of what was in it. */
  prescriptions: {} as Record<string, string>,
  invoices: {} as Record<string, SavedInvoice>,
  payments: {} as Record<string, SavedPayment>,
});

export type State = ReturnType<typeof empty>;

/** Kept in a file: certificates and invoice numbers outlive a restart. */
export class Store {
  readonly state: State;

  constructor(private readonly file?: string) {
    this.state = {
      ...empty(),
      ...(file && existsSync(file)
        ? (JSON.parse(readFileSync(file, 'utf8')) as State)
        : {}),
    };
    // A file from before a service was added
    this.state.modes = { ...empty().modes, ...this.state.modes };
  }

  save(): void {
    if (!this.file) return;
    mkdirSync(dirname(this.file), { recursive: true });
    // Private keys, even if they are worth nothing
    writeFileSync(this.file, JSON.stringify(this.state), { mode: 0o600 });
  }
}

/** The caller gets an error with these words. */
export class Refusal extends Error {
  constructor(
    readonly status: number,
    readonly body: object,
  ) {
    super('Refused');
  }
}

export const refuse = (message: string, status = 422): never => {
  throw new Refusal(status, { message });
};

export const digits = (count: number) =>
  Array.from({ length: count }, () => randomInt(10)).join('');
