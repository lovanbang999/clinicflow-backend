import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  unauthorized,
  unprocessable,
} from './error-status';

/** Appointments, schedules and the waiting room. */
export const bookingErrors = {
  'BOOKING.ACCESS_FORBIDDEN': forbidden(
    'You can only book for yourself and your relatives',
  ),
  'BOOKING.ALREADY_IN_QUEUE': conflict('The patient has already arrived'),
  'BOOKING.CREATE.DOCTOR_INACTIVE': badRequest('Doctor is not active'),
  'BOOKING.CREATE.DOCTOR_OFF': badRequest(
    'The doctor does not work at this time',
  ),
  'BOOKING.CREATE.DUPLICATE': conflict(
    'This patient already has an active booking with this doctor on this date',
  ),
  'BOOKING.CREATE.INVALID_DATE': badRequest(
    'The appointment has to be in the future',
  ),
  'BOOKING.CREATE.INVALID_TIME': badRequest(
    'startTime is required for pre-bookings',
  ),
  'BOOKING.CREATE.OUTSIDE_HOURS': badRequest(
    "The time is outside the doctor's working hours",
  ),
  'BOOKING.CREATE.SLOT_TAKEN': conflict('This time is no longer free'),
  'BOOKING.DOCTOR_BUSY': conflict('The doctor is still seeing another patient'),
  'BOOKING.DOCTOR_NOT_FOUND': notFound('Doctor not found'),
  'BOOKING.INVALID_STATUS': conflict('This appointment is over or cancelled'),
  'BOOKING.NOT_FOUND': notFound('Booking not found'),
  'BOOKING.SLOT_TAKEN': conflict('The doctor is not free at this time'),
  'BOOKING.TOO_LATE': conflict('This appointment has begun or is over'),
  'BOOKING.UPDATE.INVALID_STATUS': conflict(
    'The booking has changed in the meantime',
  ),
  'BOOKING.UPDATE.INVALID_TRANSITION': conflict(
    'The booking cannot change to this status',
  ),

  'QUEUE.FULL': conflict('The doctor takes no more walk-in patients today'),

  'SCHEDULE.BREAK_OUTSIDE_HOURS': badRequest(
    'The break has to be within the working hours',
  ),
  'SCHEDULE.FORBIDDEN': forbidden('This is not your schedule or appointment'),
  'SCHEDULE.LEAVE_DECIDED': conflict('Somebody has already decided this'),
  'SCHEDULE.LEAVE_OVERLAP': conflict('There is already a leave on these days'),
  'SCHEDULE.PAST_DATE': unprocessable('This day is over'),
  'SCHEDULE.PAST_TIME_SLOT': badRequest(
    'Cannot reserve a time slot that has already passed',
  ),
  'SCHEDULE.SLOT_LOCKED': conflict(
    'Slot is temporarily locked by another user',
  ),
  'SCHEDULE.START_AFTER_END': badRequest('The start has to be before the end'),
  'SCHEDULE.WRONG_PERIOD': unprocessable(
    'The last day must be after the first',
  ),

  'REQUEST.CALL_FIRST': unprocessable(
    'Call the patient first and write down what they said',
  ),
  'REQUEST.HANDLED': conflict('Somebody has already handled this request'),
  'REQUEST.MORNING_ONLY': unprocessable(
    'Tests on an empty stomach are done in the morning',
  ),
  'REQUEST.NOTHING_TO_ORDER': conflict(
    'Everything that was approved is ordered',
  ),
  'REQUEST.NOT_FOUND': notFound('Request not found'),
  'REQUEST.NO_XRAY': unprocessable('A doctor has to order X-rays'),
  'REQUEST.REASON_NEEDED': unprocessable('Tell the patient why'),

  'CALL.DONE': conflict('Somebody has already made this call'),
  'CALL.NO_CONSENT': conflict(
    'The patient has not agreed to messages. Please call',
  ),
  'CALL.WRONG_RESULT': unprocessable(
    'This result does not fit the reason of the call',
  ),

  'DISPLAY.CLOSED': unauthorized('This screen needs a new code'),
  'DISPLAY.CODE': unprocessable('This code is wrong or too old'),
  'DISPLAY.NAME_TAKEN': conflict('Another screen has this name'),
  'DISPLAY.NOT_FOUND': notFound('Screen not found'),

  'ROOM.CREATE.NAME_EXISTS': conflict('Room with this name already exists'),
  'ROOM.DELETE.HAS_ACTIVE_SLOTS': badRequest(
    'This room still has working hours in it',
  ),
  'ROOM.NOT_FOUND': notFound('Room not found'),
};
