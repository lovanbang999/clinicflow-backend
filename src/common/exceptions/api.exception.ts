import { HttpException } from '@nestjs/common';
import { ERRORS, type ErrorCode } from './errors';

export type ErrorParams = Record<string, string | number>;

/** Refuses a request: `throw new ApiException('QUEUE.FULL', { max: 20 })`. */
export class ApiException extends HttpException {
  constructor(
    readonly code: ErrorCode,
    /** Values the interface puts into its translation, such as { minutes: 15 }. */
    params?: ErrorParams,
  ) {
    const { status, message } = ERRORS[code];
    // HttpExceptionFilter makes the full answer out of this
    super({ messageCode: code, message, ...(params && { params }) }, status);
    this.message = `${code}: ${message}`;
  }
}
