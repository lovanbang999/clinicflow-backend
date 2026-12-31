import { RefusedError, UnreachableError } from './connection-errors';

interface ServiceCall {
  method?: 'GET' | 'POST' | 'PUT';
  headers?: Record<string, string>;
  body?: object;
  timeoutMs?: number;
}

const MAX_ANSWER = 500;
const TIMEOUT_MS = 10_000;

/** The words in an answer, whatever the other side calls them. */
function wordsOf(text: string): string {
  try {
    const { message, danh_sach_cac_loi: errors } = JSON.parse(text) as {
      message?: unknown;
      danh_sach_cac_loi?: unknown;
    };
    const words = errors ? Object.values(errors).flat().join('. ') : message;
    if (typeof words === 'string' && words) return words.slice(0, MAX_ANSWER);
  } catch {
    // Not JSON
  }
  return text.slice(0, MAX_ANSWER);
}

/** One request to another system: its answer, or why there is none. */
export async function callService(
  url: string,
  { method = 'POST', headers, body, timeoutMs = TIMEOUT_MS }: ServiceCall = {},
): Promise<string> {
  let status: number;
  let text: string;
  try {
    const response = await fetch(url, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    ({ status } = response);
    text = await response.text();
  } catch {
    throw new UnreachableError();
  }
  if (status < 300) return text;
  if (status === 401) throw new RefusedError('SIGN_IN', wordsOf(text));
  // Too many requests is a "later", not a "no"
  if (status < 500 && status !== 429 && status !== 408) {
    throw new RefusedError('REFUSED', wordsOf(text));
  }
  throw new UnreachableError(wordsOf(text));
}
