import { randomBytes } from 'crypto';

/** Random password; the fixed ending covers upper case, digit and symbol. */
export function generateTemporaryPassword(): string {
  return `${randomBytes(9).toString('base64url')}A1!`;
}
