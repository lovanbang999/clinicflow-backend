import type { OrderProgress } from '@prisma/client';

interface ResultState {
  progress: OrderProgress;
  explanation: string | null;
  /** Raised for a critical value. */
  alert: object | null;
}

/** Approved, and the doctor has finished and signed the visit. */
export const isPublished = (
  { progress }: Pick<ResultState, 'progress'>,
  signedAt: Date | null,
): boolean =>
  signedAt !== null && (progress === 'APPROVED' || progress === 'SEEN');

/** Nobody should learn of a dangerous value from a screen, alone. */
export const needsExplaining = ({
  alert,
  explanation,
}: Pick<ResultState, 'alert' | 'explanation'>): boolean =>
  alert !== null && !explanation?.trim();

export const isForPatient = (
  order: ResultState,
  signedAt: Date | null,
): boolean => isPublished(order, signedAt) && !needsExplaining(order);
