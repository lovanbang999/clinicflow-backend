import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  unprocessable,
} from './error-status';

/** What happens during a visit. */
export const visitErrors = {
  'VISIT.ALREADY_OPEN': conflict('The patient already has an open visit today'),
  'VISIT.ALREADY_SEEN': conflict('The doctor has already seen the patient'),
  'VISIT.DOCTOR_TAKES_PART': conflict('This doctor already takes part'),
  'VISIT.ENDED': conflict('The visit is over or its record is signed'),
  'VISIT.EXAMINE_FIRST': conflict('The doctor has not seen the patient yet'),
  'VISIT.FEE_UNPAID': conflict('The consultation fee is not paid yet'),
  'VISIT.INVITED_CANNOT_REFER': conflict('Only the doctor in charge can refer'),
  'VISIT.IN_CHARGE_SIGNS': conflict('The doctor in charge signs the record'),
  'VISIT.MEDICINE_UNPAID': conflict('The medicine is not paid yet'),
  'VISIT.NOTES_NEEDED': badRequest('Write down your findings first'),
  'VISIT.NOTHING_TO_APPROVE': conflict(
    'There is no result to approve or send back',
  ),
  'VISIT.NOT_ARRIVED': conflict('The patient has not arrived yet'),
  'VISIT.NOT_FOUND': notFound('Visit not found'),
  'VISIT.NOT_IN_CHARGE': forbidden('Only the doctor in charge can do this'),
  'VISIT.NOT_SIGNED': conflict('The doctor has not finished yet'),
  'VISIT.NOT_WAITING': conflict('The patient is not waiting'),
  'VISIT.NOT_WITH_DOCTOR': conflict('The patient is not with this doctor'),
  'VISIT.NO_MEDICINE_WAITING': conflict('No medicine is waiting'),
  'VISIT.NO_ORDERS': conflict('Nothing was ordered'),
  'VISIT.ORDERS_OPEN': conflict('Some orders are not finished'),
  'VISIT.ORDER_FINISHED': conflict('The order already has a result'),
  'VISIT.ORDER_NOT_WAITING': conflict('The order was already started'),
  'VISIT.ORDER_PAID': conflict('Already paid: the cashier has to refund it'),
  'VISIT.OTHER_DOCTOR': forbidden('This visit is with another doctor'),
  'VISIT.OTHER_PART_OPEN': conflict('Another doctor has not finished yet'),
  'VISIT.OUTSIDE_LAB_OFF': conflict('This clinic does not send samples out'),
  'VISIT.PART_CLOSED': conflict('This part is not open'),
  'VISIT.PREGNANCY_NEEDED': conflict(
    'Ask whether the patient is pregnant before an X-ray',
  ),
  'VISIT.PROCEDURES_OFF': conflict('This clinic does not do procedures'),
  'VISIT.REASON_NEEDED': conflict('A reason is needed'),
  'VISIT.REFERRAL_STARTED': conflict('Cannot be taken back any more'),
  'VISIT.REPEAT_REASON': conflict(
    'Already ordered in this visit: say why it is done again',
  ),
  'VISIT.RESULT_NOT_READY': conflict('There is no approved result to read'),
  'VISIT.VITALS_FIRST': conflict('Vital signs are not measured yet'),
  'VISIT.XRAY_REASON': conflict(
    'Say why the X-ray is needed in spite of the pregnancy',
  ),

  'EMR.EXPLAIN_FIRST': conflict('A doctor has to explain a result first'),
  'EMR.NOT_FOUND': notFound('There is no such document'),
  'EMR.NOT_SIGNED': conflict('The record is not signed yet'),
  'EMR.ORDER_NOT_FOUND': notFound('Service order not found'),
  'EMR.ORDER_STARTED': conflict('The order was already started'),
  'EMR.ORDER_UNPAID': conflict('The order is not paid yet'),
  'EMR.RECORD_INCOMPLETE': conflict('Something is missing in the record'),
  'EMR.RESULTS_FIRST': conflict('Some orders are not finished'),
  'EMR.VERSION_CONFLICT': conflict('Somebody else changed this record'),

  'VITALS.CONFIRM': unprocessable('Unusual values: measure again or confirm'),
  'VITALS.WEIGHT_NEEDED': unprocessable('A child under 6 has to be weighed'),

  'PRESCRIPTION.ALLERGY': unprocessable(
    'The patient is allergic to this medicine',
  ),
  'PRESCRIPTION.ANSWERED': conflict('This question is already answered'),
  'PRESCRIPTION.IDENTITY_FIRST': unprocessable(
    'Compare the name and date of birth first',
  ),
  'PRESCRIPTION.INTERACTION': unprocessable(
    'Two of the medicines must not be taken together',
  ),
  'PRESCRIPTION.NOT_IN_CATALOGUE': unprocessable(
    'The medicine is not in the catalogue',
  ),
  'PRESCRIPTION.NOT_SIGNED': conflict('There is no signed prescription'),
  'PRESCRIPTION.NOT_WAITING': conflict(
    'No prescription is waiting at the pharmacy',
  ),
  'PRESCRIPTION.SUPPLEMENT': unprocessable(
    'Dietary supplements cannot be prescribed',
  ),
  'PRESCRIPTION.TOO_LONG': unprocessable(
    'The medicine is prescribed for too many days',
  ),
  'PRESCRIPTION.TOO_OLD': conflict(
    'The prescription is used up: the patient needs a new visit',
  ),

  'ALLERGY.SUBSTANCE_NEEDED': badRequest('Name at least one substance'),

  'RESULT.CALL_DOCTOR_FIRST': conflict(
    'Call the doctor about this result before approving it',
  ),
  'RESULT.EMPTY': unprocessable('Enter the result first'),
  'RESULT.NO_ALERT': conflict('Nothing dangerous is open for this order'),
  'RESULT.READ_BACK': unprocessable('Ask them to read the result back'),
  'RESULT.VALUE_MISSING': unprocessable('A value of this test is missing'),

  'PROCEDURE.ALLERGIES_FIRST': unprocessable('Ask about allergies first'),
  'PROCEDURE.CONSENT_NEEDED': unprocessable('Nobody has agreed yet'),
  'PROCEDURE.EARLY_REASON': unprocessable('Say why the observation ends early'),
  'PROCEDURE.EXPIRED': unprocessable('The medicine is past its date'),
  'PROCEDURE.IDENTITY_FIRST': unprocessable(
    'Compare the name and date of birth first',
  ),
  'PROCEDURE.MEDICINE_NEEDED': unprocessable('Name, batch and date are needed'),
  'PROCEDURE.NOT_OBSERVING': conflict(
    'Nobody is being watched for this procedure',
  ),
  'PROCEDURE.RECALLED': unprocessable('This batch is recalled'),

  'SIGNED_DOCUMENT.NO_SIGNATURE': unprocessable(
    'There is no electronic signature in this file',
  ),
};
