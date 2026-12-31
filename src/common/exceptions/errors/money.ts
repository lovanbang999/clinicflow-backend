import {
  conflict,
  notFound,
  unauthorized,
  unavailable,
  unprocessable,
} from './error-status';

/** Bills, payments and the cash desk. */
export const moneyErrors = {
  'BILLING.AMOUNT_CHANGED': conflict('The amount to pay has changed'),
  'BILLING.CASH_SHORT': unprocessable('The patient gave less than the total'),
  'BILLING.CHARGE_NEEDED': conflict('Withdraw the order or give a discount'),
  'BILLING.CHARGE_NOT_FOUND': notFound('Charge not found'),
  'BILLING.DISCOUNT_PENDING': conflict(
    'The owner has not answered about the discount yet',
  ),
  'BILLING.DISCOUNT_TOO_HIGH': conflict('A discount this high needs the owner'),
  'BILLING.KEY_REUSED': conflict('This payment belongs to another visit'),
  'BILLING.NOTHING_TO_PAY': conflict('There is nothing to pay or discount'),
  'BILLING.NOTHING_TO_REFUND': conflict('There is nothing to refund'),
  'BILLING.NO_MEDICINE_DISCOUNT': conflict('Medicine is sold at its price'),
  'BILLING.RECEIPT_NOT_FOUND': notFound('Receipt not found'),
  'BILLING.REQUEST_DECIDED': conflict('Somebody has already decided this'),

  'CASHIER.DIFFERENCE_REASON': unprocessable(
    'The count differs from the receipts: say why',
  ),
  'CASHIER.LEFT_TOO_MUCH': unprocessable('More would stay than there is'),
  'CASHIER.NOT_RECEIVER': conflict('This shift is not waiting for you'),
  'CASHIER.NO_SHIFT': conflict(
    'Open a shift before taking or giving back cash',
  ),
  'CASHIER.OPENING_NOTE': unprocessable(
    'Say why the drawer does not hold what was left',
  ),
  'CASHIER.SHIFT_OPEN': conflict('You already have an open shift'),
  'CASHIER.WRONG_RECEIVER': unprocessable(
    'Hand over to the owner or another cashier',
  ),

  'INVOICE.CANNOT_REPLACE': conflict(
    'Only an invoice for one patient can be replaced',
  ),
  'INVOICE.NOTHING_LEFT': conflict(
    'There is nothing left to put on an invoice',
  ),
  'INVOICE.NOT_FOUND': notFound('There is no such invoice'),
  'INVOICE.NOT_IN_USE': conflict('This invoice is not in use'),
  'INVOICE.NOT_SENT': conflict('The provider does not have this invoice yet'),
  'INVOICE.NO_ANSWER': unavailable('The invoice provider does not answer'),
  'INVOICE.ONE_PATIENT': unprocessable('One invoice is for one visit'),

  'QR_PAYMENT.BAD_SIGNATURE': unauthorized('The signature is wrong'),
  'QR_PAYMENT.NOT_CONNECTED': unavailable('No payment provider is connected'),
  'QR_PAYMENT.NOT_FOUND': notFound('There is no such payment'),
  'QR_PAYMENT.NOT_SIMULATED': conflict('Real payments cannot be simulated'),
  'QR_PAYMENT.NO_ANSWER': unavailable('The payment provider does not answer'),

  'PRICE.PAST': unprocessable('A price cannot start on a day that is over'),
  'PRICE.SAME': conflict('This is already the price'),
  'PRICE.STARTED': conflict('This price has started already'),
  'PRICE.UNKNOWN': notFound('This is not in the catalogue'),
};
