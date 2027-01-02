import { createHmac } from 'node:crypto';

/** For codes and keys that are looked up: the database alone does not give them away. */
export const secretHash = (text: string, secret: string): string =>
  createHmac('sha256', secret).update(text).digest('hex');
