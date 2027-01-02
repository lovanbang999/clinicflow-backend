import {
  BookingStatus,
  InvoiceType,
  OrderProgress,
  ServiceOrderStatus,
  VisitStep,
} from '@prisma/client';
import type { ChargeKind, ChargeStatus } from '@prisma/client';
import { FlowOrder, VisitState, chargeOfOrder } from './visit-flow';

/**
 * The visit in the words of the screens of before Phase 6. These values are
 * copies: nothing may be decided from them. Goes away with those screens.
 */
export interface RecordProgress {
  diagnosed: boolean;
  prescribed: boolean;
}

/** Leaving because nobody answered the call is what the old screens call a no-show. */
export const NOT_PRESENT = 'NOT_PRESENT';

const isPaid = (state: VisitState, order: FlowOrder) =>
  chargeOfOrder(state, order.id)?.status === 'PAID';

/** Before anything is paid or started, the old screens still show the examination. */
const testsUnderWay = (state: VisitState) =>
  state.orders.some(
    (o) =>
      o.progress !== OrderProgress.NOT_DONE &&
      (o.progress !== OrderProgress.ORDERED || isPaid(state, o)),
  );

export function legacyBookingStatus(
  state: VisitState,
  endReason: string | null,
): BookingStatus {
  if (state.status === 'LEFT_EARLY') {
    if (state.seen) return BookingStatus.COMPLETED;
    return endReason === NOT_PRESENT
      ? BookingStatus.NO_SHOW
      : BookingStatus.CANCELLED;
  }
  if (state.status !== 'OPEN') return BookingStatus.COMPLETED;
  switch (state.station) {
    case 'WITH_DOCTOR':
      return BookingStatus.IN_PROGRESS;
    case 'DIAGNOSTICS':
      if (testsUnderWay(state)) return BookingStatus.AWAITING_RESULTS;
      return state.seen ? BookingStatus.IN_PROGRESS : BookingStatus.CHECKED_IN;
    case 'AWAITING_CONCLUSION':
      return BookingStatus.AWAITING_RESULTS;
    default:
      return BookingStatus.CHECKED_IN;
  }
}

/** Null: keep what the record says, the visit ended before the conclusion. */
export function legacyVisitStep(
  state: VisitState,
  record: RecordProgress,
): VisitStep | null {
  if (state.signed) return VisitStep.COMPLETED;
  if (state.status !== 'OPEN') return null;
  if (state.station === 'DIAGNOSTICS') {
    return testsUnderWay(state)
      ? VisitStep.AWAITING_RESULTS
      : VisitStep.SERVICES_ORDERED;
  }
  if (record.prescribed) return VisitStep.PRESCRIBED;
  if (record.diagnosed) return VisitStep.DIAGNOSED;
  const hasResults = state.orders.some(
    (o) => o.progress !== OrderProgress.NOT_DONE,
  );
  return hasResults || state.station === 'AWAITING_CONCLUSION'
    ? VisitStep.RESULTS_READY
    : VisitStep.SYMPTOMS_TAKEN;
}

export function legacyOrderStatus(
  state: VisitState,
  order: FlowOrder,
): ServiceOrderStatus {
  switch (order.progress) {
    case OrderProgress.ORDERED:
      return state.urgent || isPaid(state, order)
        ? ServiceOrderStatus.PAID
        : ServiceOrderStatus.PENDING;
    case OrderProgress.IN_PROGRESS:
    case OrderProgress.AWAITING_APPROVAL:
      return ServiceOrderStatus.IN_PROGRESS;
    case OrderProgress.NOT_DONE:
      return ServiceOrderStatus.CANCELLED;
    default:
      return ServiceOrderStatus.COMPLETED;
  }
}

export function invoiceTypeOf(kind: ChargeKind): InvoiceType {
  if (kind === 'CONSULTATION') return InvoiceType.CONSULTATION;
  return kind === 'MEDICINE' ? InvoiceType.PHARMACY : InvoiceType.SERVICE;
}

/** Refunded and dropped charges are on no invoice; their receipts stay. */
export const isOnInvoice = (status: ChargeStatus) =>
  status !== 'DROPPED' && status !== 'REFUNDED';
