import type { AllergyStatus, VisitOutcome } from '@prisma/client';
import { PrescribedItem, isComplete, isSmallChild } from './prescription-rules';

/** Organ systems of form 15/BV-01. The words are in the frontend. */
export const ORGAN_SYSTEMS = [
  'heart',
  'lungs',
  'abdomen',
  'kidneys',
  'nerves',
  'joints',
  'ent',
  'teeth',
  'eyes',
  'endocrine',
  'gynecology',
  'other',
] as const;
export type OrganSystem = (typeof ORGAN_SYSTEMS)[number];

export interface RecordToCheck {
  chiefComplaint: string | null;
  illnessHistory: string | null;
  clinicalFindings: string | null;
  organExam: unknown;
  diagnosisCode: string | null;
  diagnosisName: string | null;
  medicalHistory: string | null;
  treatmentPlan: string | null;
  outcome: VisitOutcome | null;
  transferTo: string | null;
  transferReason: string | null;
  transferLetter: unknown;
  allergyStatus: AllergyStatus;
  ageMonths: number | null;
  weightKg: number | null;
  accompaniedBy: string | null;
  nationalId: string | null;
  address: string | null;
  prescribed: PrescribedItem[];
}

/**
 * What form 15/BV-01 still lacks. `required` stops the signature, `advised`
 * is only pointed out. Both are codes the interface translates.
 */
export function checkRecord(r: RecordToCheck): {
  required: string[];
  advised: string[];
} {
  const has = (text: string | null) => !!text?.trim();
  const examined =
    has(r.clinicalFindings) ||
    Object.values((r.organExam ?? {}) as Record<string, string>).some(has);
  const prescribed = r.prescribed.length > 0;
  const child = isSmallChild(r.ageMonths);
  const transferred = r.outcome === 'WORSE_TRANSFERRED';

  const missing = (list: [string, boolean][]) =>
    list.filter(([, isMissing]) => isMissing).map(([field]) => field);
  return {
    required: missing([
      ['chiefComplaint', !has(r.chiefComplaint)],
      ['illnessHistory', !has(r.illnessHistory)],
      ['exam', !examined],
      ['diagnosis', !has(r.diagnosisName) && !has(r.diagnosisCode)],
      ['allergies', prescribed && r.allergyStatus === 'UNKNOWN'],
      ['prescriptionDetails', !r.prescribed.every(isComplete)],
      ['dateOfBirth', prescribed && r.ageMonths === null],
      ['weight', prescribed && child && !r.weightKg],
      ['accompaniedBy', prescribed && child && !has(r.accompaniedBy)],
      ['outcome', !r.outcome],
      [
        'transfer',
        transferred &&
          !(has(r.transferTo) && has(r.transferReason) && r.transferLetter),
      ],
    ]),
    advised: missing([
      ['nationalId', !/^\d{12}$/.test(r.nationalId ?? '')],
      ['address', !has(r.address)],
      ['medicalHistory', !has(r.medicalHistory)],
      ['treatmentPlan', !has(r.treatmentPlan)],
      ['allergies', !prescribed && r.allergyStatus === 'UNKNOWN'],
    ]),
  };
}
