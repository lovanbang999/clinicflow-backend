import { bookingErrors } from './booking';
import { clinicErrors } from './clinic';
import { moneyErrors } from './money';
import { peopleErrors } from './people';
import { visitErrors } from './visit';

/**
 * Every refusal of the API, once. The code is the path of its translation in
 * `messages/<language>/errors.json` of the frontend.
 */
export const ERRORS = {
  ...bookingErrors,
  ...clinicErrors,
  ...moneyErrors,
  ...peopleErrors,
  ...visitErrors,
};

export type ErrorCode = keyof typeof ERRORS;
