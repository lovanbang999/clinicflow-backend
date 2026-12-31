import {
  badRequest,
  conflict,
  forbidden,
  locked,
  notFound,
  tooManyRequests,
  unauthorized,
  unprocessable,
} from './error-status';

/** Accounts, patients and who may see whom. */
export const peopleErrors = {
  'AUTH.LOGIN.ACCOUNT_INACTIVE': unauthorized('Account is inactive'),
  'AUTH.LOGIN.INVALID_CREDENTIALS': unauthorized('Wrong name or password'),
  'AUTH.LOGIN.LOCKED': locked(
    'Too many wrong passwords. Try again in 15 minutes.',
  ),
  'AUTH.LOGIN.NOT_VERIFIED': unauthorized('Please verify your email first'),
  'AUTH.PASSWORD.CHANGE_REQUIRED': forbidden(
    'Change the temporary password first',
  ),
  'AUTH.PASSWORD.CURRENT_WRONG': badRequest('Current password is incorrect'),
  'AUTH.PERMISSION_DENIED': forbidden('You are not allowed to do this'),
  'AUTH.PHONE.ADDRESS_LIMIT': tooManyRequests(
    'Too many codes for this address today',
  ),
  'AUTH.PHONE.AGREE': unprocessable('The person has to agree first'),
  'AUTH.PHONE.BIRTHDAY': unprocessable('The birthday is in the future'),
  'AUTH.PHONE.CODE_OVER': badRequest('The code has expired or was used'),
  'AUTH.PHONE.DAY_LIMIT': tooManyRequests(
    'Too many codes for this number today',
  ),
  'AUTH.PHONE.INVALID': badRequest(
    'A mobile number has 10 digits and starts with 0',
  ),
  'AUTH.PHONE.IN_USE': conflict('Another account signs in with this number'),
  'AUTH.PHONE.NO_TRIES': badRequest('No tries are left for this code'),
  'AUTH.PHONE.TOO_YOUNG': unprocessable('Too young for an own account'),
  'AUTH.PHONE.WAIT': tooManyRequests('Wait before asking for another code'),
  'AUTH.PHONE.WRONG_CODE': badRequest('The code is wrong'),
  'AUTH.REFRESH.INVALID_TOKEN': unauthorized('The session is over'),
  'AUTH.REFRESH.TOKEN_EXPIRED': unauthorized('Refresh token has expired'),
  'AUTH.VERIFY.INVALID_OTP': badRequest('The code is wrong or no longer works'),

  'USER.EMAIL.EXISTS': conflict('Email already exists'),
  'USER.LICENSE.REQUIRED': badRequest(
    'This role needs a practising certificate number and its issue date',
  ),
  'USER.NOT_FOUND': notFound('This person was not found'),
  'USER.ONE_LEAD': conflict('There is already a clinical lead'),
  'USER.OWN_ACCOUNT': forbidden('Cannot lock your own account'),
  'USER.PASSWORD.SAME_AS_OLD': badRequest(
    'New password must be different from current password',
  ),
  'USER.PHONE.EXISTS': conflict('Phone number already exists'),
  'USER.ROLES.LAST_OWNER': conflict(
    'The clinic needs at least one active owner',
  ),
  'USER.USERNAME.EXISTS': conflict('Username already exists'),

  'ACCESS.EMERGENCY.ALREADY_REVIEWED': conflict(
    'This access was already reviewed',
  ),
  'ACCESS.EMERGENCY.NOT_FOUND': notFound('Emergency access not found'),
  'ACCESS.EMERGENCY.NOT_NEEDED': conflict('You can already open this record'),
  'ACCESS.EMERGENCY.OWN_REVIEW': forbidden(
    'Somebody else has to review your own access',
  ),
  'ACCESS.RECORD.NOT_IN_CARE': forbidden('This patient is not in your care'),

  'FAMILY.HANDLED': conflict('Somebody has already decided'),
  'FAMILY.MUST_AGREE': unprocessable('An adult has to agree in person'),
  'FAMILY.RECORD_CLOSED': forbidden('This record is not open to this relative'),
  'FAMILY.TOO_MANY': unprocessable('Too many relatives'),

  'PRIVACY.DONE': conflict('This request was answered already'),
  'PRIVACY.RECEIVED': unprocessable('The request cannot arrive after today'),

  'PATIENT.CANNOT_MERGE': conflict('Choose two profiles that are both in use'),
  'PATIENT.CHECK_PAPERS': unprocessable('Compare the identity papers first'),
  'PATIENT.HAS_OPEN_VISIT': conflict('This patient is at the clinic now'),
  'PATIENT.MERGE_NOT_FOUND': notFound('There is nothing to undo'),
  'PATIENT.NOT_FOUND': notFound('Patient not found'),
  'PATIENT.SAME_NATIONAL_ID': conflict(
    'This ID card number is already registered',
  ),
  'PATIENT.SAME_PERSON': conflict(
    'Somebody with this name and birthday is already registered',
  ),
  'PATIENT.SAME_PHONE': conflict('This phone number is already registered'),
  'PATIENT.TWO_ACCOUNTS': conflict(
    'Both profiles have an account to sign in with',
  ),

  'COMMON.NOT_FOUND': notFound('Not found'),
};
