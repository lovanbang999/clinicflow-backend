import { timingSafeEqual } from 'crypto';
import { createServer, IncomingMessage } from 'http';
import type { AddressInfo } from 'net';
import { invoiceFile, issueInvoice } from './invoices';
import { createPayment, pay } from './payments';
import { prescriptions } from './prescriptions';
import { sign } from './signatures';
import {
  Mode,
  MODES,
  refuse,
  Refusal,
  Service,
  SERVICES,
  Store,
} from './state';
import { zaloMessage } from './zalo';

const MAX_BODY = 1_000_000;
const LOG_SIZE = 50;

export interface SimulatorOptions {
  port: number;
  host?: string;
  secret: string;
  /** Nothing is kept without it. */
  stateFile?: string;
  slowMs?: number;
}

async function bodyOf(request: IncomingMessage): Promise<object> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request) {
    size += (part as Buffer).length;
    if (size > MAX_BODY) refuse('Too large', 413);
    parts.push(part as Buffer);
  }
  if (!size) return {};
  try {
    return JSON.parse(Buffer.concat(parts).toString()) as object;
  } catch {
    return refuse('Not JSON', 400);
  }
}

const isSame = (given: unknown, secret: string) =>
  typeof given === 'string' &&
  given.length === secret.length &&
  timingSafeEqual(Buffer.from(given), Buffer.from(secret));

/** Every outside system of the clinic in one small server. For development. */
export async function startSimulator(options: SimulatorOptions) {
  const { secret, slowMs = 15_000 } = options;
  if (!secret) throw new Error('The simulator needs a secret');
  const store = new Store(options.stateFile);
  const { state } = store;
  const log: { at: string; path: string; mode: Mode; status: number }[] = [];
  /** Requests whose answer was already lost once. */
  const lost = new Set<string>();

  const answer = (
    service: Service,
    path: string,
    request: IncomingMessage,
    body: object,
  ): object | Promise<object> => {
    if (service === 'prescriptions') {
      const token = request.headers.authorization?.replace(/^bearer /i, '');
      return prescriptions(state, path, body as Record<string, unknown>, token);
    }
    if (!isSame(request.headers['x-simulator-secret'], secret)) {
      refuse('Wrong secret', 401);
    }
    const [, id, action] = path.split('/').map(decodeURIComponent);
    switch (service) {
      case 'signatures':
        return sign(state, body);
      case 'invoices':
        return request.method === 'GET'
          ? invoiceFile(state, id)
          : issueInvoice(state, body);
      case 'messages':
        if (!(body as { id?: string }).id) refuse('The message has no id');
        return {};
      case 'zalo':
        return zaloMessage(body);
      case 'payments':
        return action === 'pay'
          ? pay(
              state,
              id,
              (body as { amount?: number }).amount,
              secret,
              state.modes.payments === 'duplicate' ? 2 : 1,
            )
          : createPayment(state, body);
    }
  };

  const control = (request: IncomingMessage, body: object) => {
    if (!isSame(request.headers['x-simulator-secret'], secret)) {
      refuse('Wrong secret', 401);
    }
    if (request.method === 'PUT') {
      const { service, mode } = body as { service: Service; mode: Mode };
      if (!SERVICES.includes(service) || !MODES.includes(mode)) {
        refuse('There is no such service or mode');
      }
      state.modes[service] = mode;
      lost.clear();
      store.save();
    }
    return { modes: state.modes, log };
  };

  const handle = async (request: IncomingMessage) => {
    const { pathname } = new URL(request.url ?? '/', 'http://simulator');
    if (pathname === '/health') return { ok: true };
    const body = await bodyOf(request);
    if (pathname === '/control') return control(request, body);
    const service = SERVICES.find((name) => pathname.startsWith(`/${name}`));
    if (!service) return refuse('Not found', 404);
    const path = pathname.slice(service.length + 1);
    const mode = state.modes[service];
    const entry = { at: new Date().toISOString(), path: pathname, mode };
    const note = (status: number) => {
      log.unshift({ ...entry, status });
      log.length = Math.min(log.length, LOG_SIZE);
    };
    try {
      if (mode === 'error') throw new Refusal(500, { message: 'Error 500' });
      if (mode === 'refuse') refuse('Refused by the simulator');
      const done = await answer(service, path, request, body);
      store.save();
      if (mode === 'slow') {
        await new Promise((resolve) => setTimeout(resolve, slowMs));
      }
      const key = pathname + JSON.stringify(body);
      const isSending =
        request.method === 'POST' &&
        (service !== 'prescriptions' || path.endsWith('gui-don-thuoc'));
      if (
        mode === 'duplicate' &&
        service !== 'payments' &&
        isSending &&
        !lost.has(key)
      ) {
        lost.add(key);
        throw new Refusal(502, { message: 'The answer got lost' });
      }
      note(200);
      return done;
    } catch (error) {
      note(error instanceof Refusal ? error.status : 500);
      throw error;
    }
  };

  const server = createServer((request, response) => {
    const reply = (status: number, body: object) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    handle(request).then(
      (body) => reply(200, body),
      (error: unknown) =>
        error instanceof Refusal
          ? reply(error.status, error.body)
          : reply(500, { message: String(error) }),
    );
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, options.host ?? '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    state,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
