import { AccountType, Prisma } from '@prisma/client';
import type { Permission } from './permissions';

/**
 * Which kind of data a response field holds, and who may receive it.
 * The API removes a field when the reader holds none of the permissions of its
 * class, so no endpoint has to remember to leave it out.
 *
 * data-classes.spec.ts fails when a new column of a medical or billing table is
 * neither listed here nor in OPEN_FIELDS of that test.
 */
const DATA_CLASSES: { readers: Permission[]; fields: string[] }[] = [
  {
    // Diagnosis and everything the doctor writes down
    readers: ['emr.read', 'care.self'],
    fields: [
      'chiefComplaint',
      'additionalSymptoms',
      'clinicalFindings',
      'doctorNotes',
      'medicalHistory',
      'diagnosisCode',
      'diagnosisName',
      'treatmentPlan',
      'followUpNote',
      'chronicConditions',
      'familyHistory',
      'illnessHistory',
      'organExam',
      'preliminaryDiagnosis',
      'secondaryDiagnoses',
      'advice',
      'outcome',
      'transferTo',
      'transferReason',
      'transferLetter',
      'diseaseReports',
      'addenda',
      'snapshot',
      // Between the doctors of one visit, see VisitReader
      'referralQuestion',
      'opinion',
    ],
  },
  {
    readers: ['vitals.read', 'care.self'],
    fields: [
      'bloodPressure',
      'systolic',
      'diastolic',
      'heartRate',
      'respiratoryRate',
      'temperature',
      'spO2',
      'weightKg',
      'unusualVitals',
      'heightCm',
      'bmi',
      'bloodType',
    ],
  },
  {
    readers: ['allergy.read', 'care.self'],
    fields: ['allergies', 'allergyStatus', 'allergyList', 'allergyReason'],
  },
  {
    // The desk asks, for the queue; doctors and technicians need it before an X-ray
    readers: [
      'appointment.manage',
      'emr.read',
      'vitals.read',
      'result.write',
      'care.self',
    ],
    fields: ['pregnant', 'mayBePregnant', 'radiationReason'],
  },
  {
    // Why somebody comes, in their own words
    readers: ['appointment.manage', 'emr.read', 'vitals.read', 'care.self'],
    fields: ['patientNotes'],
  },
  {
    // What the doctor asks of whoever does the order, see VisitReader
    readers: ['order.read', 'result.read', 'care.self'],
    fields: ['orderNote'],
  },
  {
    readers: ['result.read', 'care.self'],
    fields: [
      'resultText',
      'resultFileUrl',
      'isAbnormal',
      'abnormalNote',
      'specialistNote',
      'findings',
      'recentResults',
      'values',
      'files',
      'previousResults',
      'explanation',
      'alert',
      'alerts',
    ],
  },
  {
    readers: ['prescription.read', 'care.self'],
    fields: [
      'prescription',
      'prescriptions',
      'prescriptionItems',
      'dosage',
      'instructions',
      'interactionReason',
    ],
  },
  {
    readers: [
      'invoice.read',
      'report.revenue',
      'report.cashdesk',
      'report.own',
      'care.self',
    ],
    fields: [
      'invoice',
      'invoices',
      'invoiceItem',
      'invoiceItems',
      'pharmacyInvoice',
      'payments',
      'subtotal',
      'totalAmount',
      'amountPaid',
      'patientPaid',
      'insuranceCovered',
      'totalRevenue',
      'revenue',
      'charges',
      'receipts',
      'listPrice',
      'discount',
      'discountReason',
      'cashGiven',
      'discountRequests',
      'dueAmount',
      'refundAmount',
    ],
  },
];

/** Removed for everybody, whatever they may do. */
const SECRET_FIELDS = [
  'password',
  'failedLoginCount',
  'lockedUntil',
  'refreshTokens',
  'verificationCodes',
  'searchText',
];

/**
 * How to reach a patient. Doctors and the clinic itself have a phone and an
 * email too, so these count only inside a patient: see isPatient().
 */
const PATIENT_CONTACT_FIELDS = [
  'phone',
  'email',
  'address',
  'nationalId',
  'insuranceNumber',
  'insuranceProvider',
  'insuranceType',
  'insuranceExpiry',
  'insuranceCardFront',
  'insuranceCardBack',
  'loginPhone',
  'emergencyContactName',
  'emergencyContactPhone',
  'emergencyContactRelation',
  'occupation',
  'ethnicity',
  'nationality',
  'workplace',
  'relatives',
];
const CONTACT_READERS: Permission[] = ['patient.contact', 'care.self'];

const READERS = new Map<string, Permission[]>([
  ...SECRET_FIELDS.map((field): [string, Permission[]] => [field, []]),
  ...DATA_CLASSES.flatMap(({ readers, fields }) =>
    fields.map((field): [string, Permission[]] => [field, readers]),
  ),
]);
const CONTACT = new Set(PATIENT_CONTACT_FIELDS);

export const CLASSIFIED_FIELDS: ReadonlySet<string> = new Set([
  ...READERS.keys(),
  ...CONTACT,
]);

function isPatient(key: string, value: Record<string, unknown>): boolean {
  return (
    key === 'patientProfile' ||
    key === 'patient' ||
    'patientCode' in value ||
    value.accountType === AccountType.PATIENT
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !(value instanceof Date) &&
    !Buffer.isBuffer(value) &&
    !Prisma.Decimal.isDecimal(value)
  );
}

/** A copy of `data` without the fields that somebody with these permissions may not see. */
export function redact<T>(data: T, permissions: readonly Permission[]): T {
  const allowed = new Set(permissions);
  const mayRead = (readers: Permission[]) =>
    readers.some((p) => allowed.has(p));
  const contactAllowed = mayRead(CONTACT_READERS);

  const copy = (value: unknown, key: string, inPatient: boolean): unknown => {
    if (Array.isArray(value)) {
      return value.map((item) => copy(item, key, inPatient));
    }
    if (!isRecord(value)) return value;

    const patient = inPatient || isPatient(key, value);
    const result: Record<string, unknown> = {};
    for (const [field, content] of Object.entries(value)) {
      const readers = READERS.get(field);
      if (readers && !mayRead(readers)) continue;
      if (patient && !contactAllowed && CONTACT.has(field)) continue;
      result[field] = copy(content, field, patient);
    }
    return result;
  };

  return copy(data, '', false) as T;
}
