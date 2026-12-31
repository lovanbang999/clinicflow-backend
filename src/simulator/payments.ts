import { signNotice } from '../common/crypto/notice-signature';
import { digits, refuse, SavedPayment, State } from './state';

const NOTICE_TIMEOUT_MS = 5_000;

/** Stands for a bank or a payment company. No account number, on purpose. */
export function createPayment(
  state: State,
  body: Partial<SavedPayment>,
): object {
  const { code, amount, noticeUrl, expiresAt } = body;
  if (!code || !noticeUrl || !expiresAt || !(Number(amount) > 0)) {
    return refuse('Payment is not complete');
  }
  state.payments[code] ??= {
    code,
    amount: Number(amount),
    noticeUrl,
    expiresAt,
    providerRef: `SIM${digits(10)}`,
    paid: 0,
  };
  return {
    providerRef: state.payments[code].providerRef,
    // A phone that scans it shows this text. No banking app accepts it
    qrText: `SIMULATED PAYMENT, NOT A BANK CODE. ${code} ${amount} VND`,
  };
}

/** The patient pays, maybe the wrong amount. The clinic hears about it, signed. */
export async function pay(
  state: State,
  code: string,
  amount: number | undefined,
  secret: string,
  times: number,
): Promise<object> {
  const payment = state.payments[code];
  if (!payment) return refuse('There is no such payment', 404);
  payment.paid++;
  const notice = {
    code,
    amount: amount ?? payment.amount,
    bankRef: `SIMBANK${digits(12)}`,
  };
  const answers: number[] = [];
  for (let i = 0; i < times; i++) {
    const timestamp = String(Date.now());
    try {
      const { status } = await fetch(payment.noticeUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-timestamp': timestamp,
          'x-signature': signNotice(notice, secret, timestamp),
        },
        body: JSON.stringify(notice),
        signal: AbortSignal.timeout(NOTICE_TIMEOUT_MS),
      });
      answers.push(status);
    } catch {
      answers.push(0);
    }
  }
  return { ...notice, answers };
}
