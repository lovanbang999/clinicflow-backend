import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  unavailable,
  unprocessable,
} from './error-status';

/** Medicines, services, safety and running the clinic. */
export const clinicErrors = {
  'MEDICINE.CODE_EXISTS': conflict('Medicine with this code already exists'),
  'MEDICINE.IS_SUPPLEMENT': unprocessable(
    'This registration number belongs to a dietary supplement',
  ),
  'MEDICINE.OUT_OF_STOCK': conflict('Not enough of this medicine in stock'),

  'STOCK.COUNT_REASON': unprocessable('Say why the count differs'),
  'STOCK.EXPIRED': unprocessable('This batch is past its date'),
  'STOCK.HELD': conflict('This batch is recalled'),
  'STOCK.NOT_FOUND': notFound('Medicine or batch not found'),
  'STOCK.OTHER_EXPIRY': conflict('This batch was received with another date'),

  'SERVICE.NOT_FOUND': notFound('Service not found'),

  'CATEGORY.CREATE.CODE_EXISTS': conflict('Category code already exists'),
  'CATEGORY.DELETE.HAS_SERVICES': conflict(
    'Cannot delete category with associated services',
  ),
  'CATEGORY.NOT_FOUND': notFound('Category not found'),

  'CATALOGUE.NAME_REQUIRED': badRequest('A translation needs a name'),
  'CATALOGUE.NAME_TAKEN': conflict('There is a service with this name'),
  'CATALOGUE.NOT_ONLINE': unprocessable(
    'X-rays and procedures need the order of a doctor',
  ),
  'CATALOGUE.RANGE': unprocessable('The range is upside down'),
  'CATALOGUE.UNKNOWN_LANGUAGE': badRequest('Not a language to translate into'),

  'UPLOAD.NOT_FOUND': notFound('File not found'),
  'UPLOAD.NO_FILE': badRequest('No file provided'),
  'UPLOAD.TOO_LARGE': badRequest('The file is too large'),
  'UPLOAD.TYPE_NOT_ALLOWED': badRequest('This type of file is not allowed'),
  'UPLOAD.VIEW_DENIED': forbidden('You are not allowed to view this file'),

  'MESSAGE.NOT_CONNECTED': unavailable('No text message provider is connected'),

  'CONNECTION.NOT_FOUND': notFound('There is nothing to send with this number'),
  'CONNECTION.NOT_YOURS': forbidden('Another role sends this again'),

  'DISEASE.CODE_UNKNOWN': unprocessable('Not in the ICD-10 catalogue'),
  'DISEASE.ONSET': unprocessable('The first symptoms came before the visit'),
  'DISEASE.REPORTED': conflict('The case is already reported'),
  'DISEASE.REPORT_FIRST': conflict('Report the case first'),
  'DISEASE.UNKNOWN': notFound('There is no such report'),

  'INCIDENT.CALL_FIRST': unprocessable(
    'A severe incident has to be phoned through first',
  ),
  'INCIDENT.CALL_TIME': unprocessable(
    'The call was after the incident and before now',
  ),
  'INCIDENT.CAUSE_NEEDED': unprocessable('Write the cause'),
  'INCIDENT.CLOSED': conflict('This report is closed'),
  'INCIDENT.MEDICINE_NEEDED': unprocessable(
    'Write the name and batch of the medicine',
  ),
  'INCIDENT.PREVENTION_NEEDED': unprocessable('Write how it is prevented'),
  'INCIDENT.RESPONSIBLE_NEEDED': unprocessable('Say who does it and by when'),
  'INCIDENT.SEND_FIRST': unprocessable('Send the report on paper first'),
  'INCIDENT.SENT_BOTH': unprocessable('Write both the day and who received it'),
  'INCIDENT.SENT_ON': unprocessable(
    'The report was sent after the incident and before now',
  ),
  'INCIDENT.UNKNOWN': notFound('There is no such report'),

  'LIMITS.CHANGED': conflict(
    'The tests have changed. Open the list again and check it',
  ),
  'LIMITS.INSIDE': unprocessable('The limits are inside the normal range'),
  'LIMITS.NEGATIVE': unprocessable('A limit cannot be below zero'),
  'LIMITS.ORDER': unprocessable(
    'The lower limit has to be below the upper one',
  ),

  'REVIEW.GONE': conflict('Somebody has looked at this already'),

  'REPORT.PERIOD': unprocessable(
    'The first day comes before the last, and the last is not after today',
  ),
  'REPORT.TOO_LONG': unprocessable('Too many days for one report'),

  'AI.ASSISTANT.OFF': unavailable('The assistant is switched off'),
  'AI.NOTICE_NEEDED': badRequest(
    'The person has to agree that messages are sent abroad',
  ),
  'AI.SESSION.NOT_FOUND': notFound('Session not found or access denied'),
};
