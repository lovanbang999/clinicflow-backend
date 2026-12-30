import type { MedicineKind } from '@prisma/client';
import { randomInt } from 'crypto';
import type { ErrorParams } from 'src/common/exceptions/coded';
import { AllergyMedicine, findAllergy } from './allergy-match';
import { MONTHS_UNDER_6 } from './visit-queue';

/** What a prescription has to meet, form and limits of circular 26/2025. Pure. */
export interface PrescribedItem {
  /** Null when the medicine is not in the catalogue, or no longer sold. */
  medicine: (AllergyMedicine & { kind?: MedicineKind }) | null;
  medicineName: string;
  dosage: string;
  frequency: string;
  routeCode?: string | null;
  durationDays?: number | null;
  /** Given in spite of an allergy: why. */
  allergyReason?: string | null;
  /** Given with a medicine it does not go with: why. */
  interactionReason?: string | null;
}

export interface Interaction {
  one: string;
  other: string;
  level: 'WARN' | 'BLOCK';
  /** Code of what may happen; the interface has the words. */
  effect: string;
}

export interface FoundInteraction extends Interaction {
  medicines: [string, string];
  explained: boolean;
}

/** Pairs of the prescription that are on the list. */
export function interactionsOf(
  items: PrescribedItem[],
  list: Interaction[],
): FoundInteraction[] {
  const contains = (item: PrescribedItem, substance: string) =>
    !!item.medicine && !!findAllergy(item.medicine, [substance], false);
  return items.flatMap((a, i) =>
    items.slice(i + 1).flatMap((b) =>
      list
        .filter(
          ({ one, other }) =>
            (contains(a, one) && contains(b, other)) ||
            (contains(a, other) && contains(b, one)),
        )
        .map((found) => ({
          ...found,
          medicines: [a.medicineName, b.medicineName] as [string, string],
          explained: !!(a.interactionReason ?? b.interactionReason)?.trim(),
        })),
    ),
  );
}

export interface Problem {
  code: string;
  reason: string;
  params?: ErrorParams;
}

const MAX_DAYS = 30;
const MAX_DAYS_LONG_TERM = 90;
/** Diseases of the list for long-term prescriptions that this clinic treats. */
const LONG_TERM = /^(E1[01]|I10|J4[45]|K76\.0)/;

export const maxDays = (diagnosisCodes: (string | null | undefined)[]) =>
  diagnosisCodes.some((code) => code && LONG_TERM.test(code))
    ? MAX_DAYS_LONG_TERM
    : MAX_DAYS;

/** Reasons to refuse the medicines, even as a draft. */
export function problemOf(
  items: PrescribedItem[],
  allergies: string[],
  diagnosisCodes: (string | null | undefined)[],
  interactions: Interaction[] = [],
): Problem | null {
  const max = maxDays(diagnosisCodes);
  for (const item of items) {
    const medicine = item.medicineName;
    if (!item.medicine) {
      return {
        code: 'PRESCRIPTION.NOT_IN_CATALOGUE',
        reason: `${medicine} is not in the catalogue`,
        params: { medicine },
      };
    }
    if (item.medicine.kind === 'SUPPLEMENT') {
      return {
        code: 'PRESCRIPTION.SUPPLEMENT',
        reason: `${medicine} is a dietary supplement`,
        params: { medicine },
      };
    }
    const substance = findAllergy(item.medicine, allergies);
    if (substance && !item.allergyReason?.trim()) {
      return {
        code: 'PRESCRIPTION.ALLERGY',
        reason: `The patient is allergic to ${substance}: ${medicine}`,
        params: { medicine, substance },
      };
    }
    if ((item.durationDays ?? 0) > max) {
      return {
        code: 'PRESCRIPTION.TOO_LONG',
        reason: `${medicine}: at most ${max} days`,
        params: { medicine, max },
      };
    }
  }
  const pair = interactionsOf(items, interactions).find(
    (found) => found.level === 'BLOCK' && !found.explained,
  );
  if (pair) {
    const [medicine, other] = pair.medicines;
    return {
      code: 'PRESCRIPTION.INTERACTION',
      reason: `${medicine} and ${other}: ${pair.effect}`,
      params: { medicine, other },
    };
  }
  return null;
}

/** Every line says how to take it: dose, route, times, for how long. */
export const isComplete = (item: PrescribedItem): boolean =>
  !!item.dosage.trim() &&
  !!item.frequency.trim() &&
  !!item.routeCode &&
  !!item.durationDays;

export const isSmallChild = (ageMonths: number | null) =>
  ageMonths !== null && ageMonths < MONTHS_UNDER_6;

/** Five characters the health authority gives a clinic; made up in this project. */
const CLINIC_CODE = '00001';
const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/** 14 characters: the clinic, 7 random ones, "-C" for ordinary medicine. */
export function newPrescriptionCode(): string {
  const random = Array.from(
    { length: 7 },
    () => ALPHABET[randomInt(ALPHABET.length)],
  ).join('');
  return `${CLINIC_CODE}${random}-C`;
}
