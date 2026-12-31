import { Injectable } from '@nestjs/common';
import {
  facilityAccount,
  paymentNoticeUrl,
  simulatorConfig,
} from 'src/config/connections.config';
import { callService } from './call-service';
import { RefusedError } from './connection-errors';
import type {
  InvoiceProvider,
  IssuedInvoice,
  NationalPrescription,
  OutgoingInvoice,
  PaymentProvider,
  PrescriptionGateway,
  SignatureProvider,
} from './providers';

/** Somebody waits in front of the screen for these. */
const SHORT_MS = 5_000;

/** To the simulator, which wants to know that it is us. */
export async function callSimulator<T>(
  path: string,
  options: Parameters<typeof callService>[1] = {},
): Promise<T> {
  const { url, secret } = simulatorConfig();
  const text = await callService(`${url}${path}`, {
    ...options,
    headers: { 'x-simulator-secret': secret },
  });
  return JSON.parse(text) as T;
}

/**
 * Speaks the language of decision 808/QD-BYT: the clinic signs in, adds the
 * doctor, the doctor signs in and sends. Tokens are good for 7 days. Only the
 * address makes it a simulator.
 */
@Injectable()
export class SimulatedPrescriptions implements PrescriptionGateway {
  readonly isReal = false;
  private readonly tokens = new Map<string, string>();

  async send(doctorCode: string, prescription: NationalPrescription) {
    const token = this.tokens.get(doctorCode);
    try {
      return await this.post(
        prescription,
        token ?? (await this.signIn(doctorCode)),
      );
    } catch (error) {
      if (!(error instanceof RefusedError) || error.problem !== 'SIGN_IN') {
        throw error;
      }
      if (!token) throw error;
      // The token was too old
      return this.post(prescription, await this.signIn(doctorCode));
    }
  }

  private async post(prescription: NationalPrescription, token: string) {
    const text = await this.call('/api/v1/gui-don-thuoc', prescription, token);
    const { message } = JSON.parse(text) as { message: string };
    return { externalRef: prescription.ma_don_thuoc, answer: message };
  }

  private async signIn(doctorCode: string): Promise<string> {
    this.tokens.delete(doctorCode);
    const account = facilityAccount();
    const clinic = { ma_lien_thong_co_so_kham_chua_benh: account.code };
    const clinicToken = await this.tokenOf('dang-nhap-co-so-kham-chua-benh', {
      ...clinic,
      password: account.password,
    });
    const doctor = { ma_lien_thong_bac_si: doctorCode };
    await this.call('/api/v1/them-bac-si', doctor, clinicToken);
    const token = await this.tokenOf('dang-nhap-bac-si', {
      ...clinic,
      ...doctor,
      password: account.doctorPassword,
    });
    this.tokens.set(doctorCode, token);
    return token;
  }

  private async tokenOf(path: string, body: object): Promise<string> {
    const text = await this.call(`/api/auth/${path}`, body);
    return (JSON.parse(text) as { token: string }).token;
  }

  private call(path: string, body: object, token?: string) {
    return callService(`${simulatorConfig().url}/prescriptions${path}`, {
      body,
      headers: token ? { authorization: `bearer ${token}` } : {},
    });
  }
}

/** Real signatures with certificates that nobody else trusts. */
@Injectable()
export class SimulatedSignatures implements SignatureProvider {
  readonly isReal = false;

  async sign(
    signer: { id: string; name: string; organization: string },
    digest: Buffer,
  ): Promise<Buffer> {
    const { signature } = await callSimulator<{ signature: string }>(
      '/signatures/sign',
      { body: { signer, digest: digest.toString('hex') } },
    );
    return Buffer.from(signature, 'base64');
  }
}

@Injectable()
export class SimulatedInvoices implements InvoiceProvider {
  readonly isReal = false;

  issue(invoice: OutgoingInvoice): Promise<IssuedInvoice> {
    return callSimulator('/invoices', { body: invoice });
  }

  async file(lookupCode: string): Promise<string> {
    const { xml } = await callSimulator<{ xml: string }>(
      `/invoices/${encodeURIComponent(lookupCode)}`,
      { method: 'GET', timeoutMs: SHORT_MS },
    );
    return xml;
  }
}

/** Makes QR codes that no bank understands, and can act as if somebody paid. */
@Injectable()
export class SimulatedPayments implements PaymentProvider {
  readonly isReal = false;

  get secret() {
    return simulatorConfig().secret;
  }

  create(payment: { code: string; amount: number; expiresAt: Date }) {
    return callSimulator<{ providerRef: string; qrText: string }>('/payments', {
      body: { ...payment, noticeUrl: paymentNoticeUrl() },
      timeoutMs: SHORT_MS,
    });
  }

  async simulate(code: string, amount?: number): Promise<void> {
    await callSimulator(`/payments/${encodeURIComponent(code)}/pay`, {
      body: { amount },
    });
  }
}
