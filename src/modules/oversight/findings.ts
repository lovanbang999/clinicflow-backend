import { Prisma } from '@prisma/client';
import { sealOf } from 'src/core/visits/record-seal';

/** What the clinical lead has to look at, worked out from the records. Pure. */
export const FINDINGS = [
  'SEAL_BROKEN', // the copy no longer matches its hash
  'NOT_SIGNED', // the patient went home and nobody signed
  'RESULT_CRITICAL', // dangerous, and the doctor never answered
  'RESULT_UNSEEN', // came after the signature, and nobody opened it
  'PATIENT_DETAILS', // form 15/BV-01 asks for more about the patient
  'CORRECTED', // something was added after the signature
  'PRESCRIPTION_REPLACED',
  'SECTIONS', // advised, not required
  'EMERGENCY', // opened without treating the patient
] as const;
export type Finding = (typeof FINDINGS)[number];

/** Something is wrong / something is missing / good to know. */
export const TONES: Record<Finding, 'BAD' | 'WARN' | 'INFO'> = {
  SEAL_BROKEN: 'BAD',
  NOT_SIGNED: 'BAD',
  RESULT_CRITICAL: 'BAD',
  RESULT_UNSEEN: 'WARN',
  PATIENT_DETAILS: 'WARN',
  EMERGENCY: 'WARN',
  CORRECTED: 'INFO',
  PRESCRIPTION_REPLACED: 'INFO',
  SECTIONS: 'INFO',
};

export const reviewedVisit = {
  id: true,
  code: true,
  status: true,
  visitDate: true,
  signedAt: true,
  doctor: { select: { id: true, fullName: true } },
  patientProfile: {
    select: {
      id: true,
      fullName: true,
      patientCode: true,
      dateOfBirth: true,
      gender: true,
      phone: true,
      nationalId: true,
      address: true,
      occupation: true,
      ethnicity: true,
      dataNoticeAt: true,
    },
  },
  orders: {
    select: {
      id: true,
      approvedAt: true,
      seenAt: true,
      alert: { select: { escalatedAt: true, acknowledgedAt: true } },
    },
  },
  medicalRecord: {
    select: {
      medicalHistory: true,
      treatmentPlan: true,
      snapshot: { select: { content: true, hash: true } },
      addenda: { select: { id: true } },
      allPrescriptions: { select: { id: true, replacesId: true } },
    },
  },
} satisfies Prisma.VisitSelect;

export type ReviewedVisit = Prisma.VisitGetPayload<{
  select: typeof reviewedVisit;
}>;

type Patient = Pick<
  ReviewedVisit['patientProfile'],
  | 'dateOfBirth'
  | 'gender'
  | 'phone'
  | 'nationalId'
  | 'address'
  | 'occupation'
  | 'ethnicity'
  | 'dataNoticeAt'
>;

/** What the record form asks about the patient and nobody has filled in. */
export const PATIENT_NEEDS = [
  'dateOfBirth',
  'gender',
  'phone',
  'nationalId',
  'address',
  'occupation',
  'ethnicity',
  'dataNoticeAt',
] as const satisfies (keyof Patient)[];

export const missingDetails = (patient: Patient) =>
  PATIENT_NEEDS.filter((field) => !patient[field]);

export interface Found {
  finding: Finding;
  /** Tells the same finding from a new one of the same kind. */
  version: string;
  fields: string[];
}

export function findingsOf(visit: ReviewedVisit): Found[] {
  const record = visit.medicalRecord;
  const isOver = visit.status === 'CLOSED' || visit.status === 'LEFT_EARLY';
  const isSigned = !!visit.signedAt;
  const found: Found[] = [];
  const add = (
    finding: Finding,
    isFound: boolean,
    { version = '', fields = [] as string[] } = {},
  ) => {
    if (isFound) found.push({ finding, version, fields });
  };

  add(
    'SEAL_BROKEN',
    isSigned &&
      (!record?.snapshot ||
        sealOf(record.snapshot.content) !== record.snapshot.hash),
  );
  add('NOT_SIGNED', visit.status === 'CLOSED' && !isSigned && !!record);
  add(
    'RESULT_CRITICAL',
    visit.orders.some((o) => o.alert?.escalatedAt && !o.alert.acknowledgedAt),
  );
  const unseen = visit.orders.filter((o) => o.approvedAt && !o.seenAt);
  add('RESULT_UNSEEN', isSigned && unseen.length > 0, {
    version: unseen.map((o) => o.id.slice(0, 8)).join('+'),
  });
  if (!isSigned) return isOver ? found : found.filter(isUrgent);

  const details = missingDetails(visit.patientProfile);
  add('PATIENT_DETAILS', details.length > 0, { fields: details });
  add('CORRECTED', !!record?.addenda.length, {
    version: String(record?.addenda.length),
  });
  const replaced =
    record?.allPrescriptions.filter((p) => p.replacesId).length ?? 0;
  add('PRESCRIPTION_REPLACED', replaced > 0, { version: String(replaced) });
  const sections = (['medicalHistory', 'treatmentPlan'] as const).filter(
    (field) => !record?.[field]?.trim(),
  );
  add('SECTIONS', sections.length > 0, { fields: sections });
  return found;
}

const isUrgent = ({ finding }: Found) => finding === 'RESULT_CRITICAL';

export const keyOf = (id: string, { finding, version }: Found) =>
  [finding, id, version].filter(Boolean).join(':');
