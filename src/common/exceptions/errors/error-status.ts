import { HttpStatus } from '@nestjs/common';

export interface ErrorDefinition {
  status: HttpStatus;
  /** English, for the log and for whoever calls the API by hand. */
  message: string;
}

const withStatus = (status: HttpStatus) => (message: string) =>
  ({ status, message }) satisfies ErrorDefinition;

/** The request makes no sense as it was sent. */
export const badRequest = withStatus(HttpStatus.BAD_REQUEST);
/** Nobody is signed in. The interface asks for a new session. */
export const unauthorized = withStatus(HttpStatus.UNAUTHORIZED);
export const forbidden = withStatus(HttpStatus.FORBIDDEN);
export const notFound = withStatus(HttpStatus.NOT_FOUND);
/** Not possible in the present state. */
export const conflict = withStatus(HttpStatus.CONFLICT);
/** Understood, but against a rule of the clinic. */
export const unprocessable = withStatus(HttpStatus.UNPROCESSABLE_ENTITY);
export const locked = withStatus(HttpStatus.LOCKED);
export const tooManyRequests = withStatus(HttpStatus.TOO_MANY_REQUESTS);
export const unavailable = withStatus(HttpStatus.SERVICE_UNAVAILABLE);
