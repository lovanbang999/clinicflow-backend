import type { AllergyStatus, Gender, PatientProfile } from '@prisma/client';

/** The parts of a snapshot that go into the export, see VisitRecords.contentToSeal(). */
export interface SealedContent {
  visit: { code: string; date: string };
  patient: Pick<
    PatientProfile,
    'id' | 'patientCode' | 'fullName' | 'nationalId' | 'address' | 'phone'
  > & {
    dateOfBirth: string | null;
    gender: Gender | null;
    allergyStatus: AllergyStatus;
    allergyList: { substance: string; reaction: string | null }[];
  };
  doctors: { role: string; doctor: { id: string; fullName: string } }[];
  record: {
    id: string;
    signedById: string;
    signedAt: string;
    chiefComplaint: string | null;
    illnessHistory: string | null;
    clinicalFindings: string | null;
    treatmentPlan: string | null;
    advice: string | null;
    diagnosisCode: string | null;
    diagnosisName: string | null;
    secondaryDiagnoses: { code: string; name: string }[] | null;
    systolic: number | null;
    diastolic: number | null;
    heartRate: number | null;
    respiratoryRate: number | null;
    temperature: number | null;
    spO2: number | null;
    weightKg: number | null;
    heightCm: number | null;
  };
  orders: {
    id: string;
    name: string;
    progress: string;
    resultText: string | null;
    completedAt: string | null;
    values: {
      name: string;
      nameEn?: string | null;
      value: number;
      unit: string | null;
      low?: number | null;
      high?: number | null;
      flag: string;
    }[];
    procedure: { doneAt: string; note: string | null } | null;
  }[];
  prescription: {
    code: string;
    items: {
      id: string;
      medicineName: string;
      quantity: number;
      unit: string;
      dosage: string;
      frequency: string;
      instructions: string | null;
    }[];
  } | null;
}

interface Source {
  content: SealedContent;
  hash: string;
  signer: { id: string; fullName: string; licenseNumber: string | null };
  clinic: { name: string; address: string; phone: string; license: string };
}

type Resource = { resourceType: string; id: string } & Record<string, unknown>;

const HL7 = 'http://terminology.hl7.org/CodeSystem';
const LOINC = 'http://loinc.org';
const UNITS = 'http://unitsofmeasure.org';
const ICD10 = 'http://hl7.org/fhir/sid/icd-10';
/** Names for the numbers this clinic gives. They do not lead to a page. */
const OWN = 'https://sclinic.tech/fhir/id';

/** LOINC code, English name, unit in UCUM. */
const VITALS = {
  heartRate: ['8867-4', 'Heart rate', '/min'],
  respiratoryRate: ['9279-1', 'Respiratory rate', '/min'],
  temperature: ['8310-5', 'Body temperature', 'Cel'],
  spO2: ['59408-5', 'Oxygen saturation by pulse oximetry', '%'],
  weightKg: ['29463-7', 'Body weight', 'kg'],
  heightCm: ['8302-2', 'Body height', 'cm'],
} as const;
const FLAGS: Record<string, string> = {
  NORMAL: 'N',
  LOW: 'L',
  HIGH: 'H',
  CRITICAL_LOW: 'LL',
  CRITICAL_HIGH: 'HH',
};
const GENDERS: Record<Gender, string> = {
  MALE: 'male',
  FEMALE: 'female',
  OTHER: 'other',
};

const concept = (system: string, code: string, display?: string) => ({
  coding: [{ system, code, ...(display && { display }) }],
  ...(display && { text: display }),
});
const quantity = (value: number, code: string) => ({
  value,
  unit: code,
  system: UNITS,
  code,
});
/** FHIR refuses empty fields. */
const filled = <T extends object>(fields: T) =>
  Object.fromEntries(
    Object.entries(fields).filter(
      ([, value]) =>
        value !== null &&
        value !== undefined &&
        value !== '' &&
        !(Array.isArray(value) && value.length === 0),
    ),
  );
const escape = (text: string) =>
  text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const narrative = (text: string) => ({
  status: 'additional',
  div: `<div xmlns="http://www.w3.org/1999/xhtml">${escape(text)}</div>`,
});

/**
 * A signed record as a FHIR R4 document: one Bundle whose first entry says how
 * the others belong together. Made from the sealed copy, so it is what the
 * doctor signed. It is only a file: nothing sends it anywhere.
 */
export function toFhir({ content, hash, signer, clinic }: Source) {
  const { visit, patient, record, orders, prescription } = content;
  const entries: Resource[] = [];
  const add = (resourceType: string, id: string, fields: object) => {
    entries.push({ resourceType, id, ...filled(fields) });
    return { reference: `${resourceType}/${id}` };
  };
  const id = (part: string) => `${record.id}-${part}`;
  const at = record.signedAt;

  const subject = add('Patient', patient.id, {
    identifier: [
      { system: `${OWN}/patient`, value: patient.patientCode },
      ...(patient.nationalId
        ? [
            {
              type: concept(`${HL7}/v2-0203`, 'NI'),
              system: `${OWN}/national-id`,
              value: patient.nationalId,
            },
          ]
        : []),
    ],
    name: [{ use: 'official', text: patient.fullName }],
    telecom: patient.phone ? [{ system: 'phone', value: patient.phone }] : [],
    gender: patient.gender ? GENDERS[patient.gender] : 'unknown',
    birthDate: patient.dateOfBirth?.slice(0, 10),
    address: patient.address ? [{ text: patient.address, country: 'VN' }] : [],
  });
  const organization = add('Organization', id('clinic'), {
    identifier: clinic.license
      ? [{ system: `${OWN}/clinic-license`, value: clinic.license }]
      : [],
    name: clinic.name,
    telecom: clinic.phone ? [{ system: 'phone', value: clinic.phone }] : [],
    address: clinic.address ? [{ text: clinic.address, country: 'VN' }] : [],
  });
  const author = add('Practitioner', signer.id, {
    identifier: signer.licenseNumber
      ? [{ system: `${OWN}/practice-license`, value: signer.licenseNumber }]
      : [],
    name: [{ text: signer.fullName }],
  });
  const others = content.doctors
    .filter(({ doctor }) => doctor.id !== signer.id)
    .map(({ doctor }) =>
      add('Practitioner', doctor.id, { name: [{ text: doctor.fullName }] }),
    );
  const encounter = add('Encounter', id('visit'), {
    identifier: [{ system: `${OWN}/visit`, value: visit.code }],
    status: 'finished',
    class: { system: `${HL7}/v3-ActCode`, code: 'AMB', display: 'ambulatory' },
    subject,
    participant: [author, ...others].map((individual) => ({ individual })),
    period: { start: visit.date.slice(0, 10), end: at },
    reasonCode: record.chiefComplaint ? [{ text: record.chiefComplaint }] : [],
    serviceProvider: organization,
  });

  const diagnoses = [
    ...(record.diagnosisName
      ? [{ code: record.diagnosisCode ?? '', name: record.diagnosisName }]
      : []),
    ...(record.secondaryDiagnoses ?? []),
  ].map(({ code, name }, i) =>
    add('Condition', id(`diagnosis-${i + 1}`), {
      clinicalStatus: concept(`${HL7}/condition-clinical`, 'active'),
      verificationStatus: concept(`${HL7}/condition-ver-status`, 'confirmed'),
      category: [concept(`${HL7}/condition-category`, 'encounter-diagnosis')],
      code: code ? concept(ICD10, code, name) : { text: name },
      subject,
      encounter,
      recordedDate: at,
      recorder: author,
    }),
  );

  const allergies =
    patient.allergyStatus === 'NONE'
      ? [
          add('AllergyIntolerance', id('allergy-none'), {
            clinicalStatus: concept(
              `${HL7}/allergyintolerance-clinical`,
              'active',
            ),
            verificationStatus: concept(
              `${HL7}/allergyintolerance-verification`,
              'confirmed',
            ),
            code: concept(
              'http://snomed.info/sct',
              '716186003',
              'No known allergy',
            ),
            patient: subject,
          }),
        ]
      : patient.allergyList.map(({ substance, reaction }, i) =>
          add('AllergyIntolerance', id(`allergy-${i + 1}`), {
            clinicalStatus: concept(
              `${HL7}/allergyintolerance-clinical`,
              'active',
            ),
            code: { text: substance },
            patient: subject,
            reaction: reaction ? [{ manifestation: [{ text: reaction }] }] : [],
          }),
        );

  const observation = (name: string, fields: object) =>
    add('Observation', id(name), {
      status: 'final',
      subject,
      encounter,
      effectiveDateTime: at,
      ...fields,
    });
  const vitalSigns = {
    category: [concept(`${HL7}/observation-category`, 'vital-signs')],
  };
  const vitals = Object.entries(VITALS).flatMap(
    ([field, [code, name, unit]]) => {
      const value = record[field as keyof typeof VITALS];
      if (value === null || value === undefined) return [];
      return observation(`vital-${code}`, {
        ...vitalSigns,
        code: concept(LOINC, code, name),
        valueQuantity: quantity(value, unit),
      });
    },
  );
  if (record.systolic && record.diastolic) {
    const part = (code: string, name: string, value: number) => ({
      code: concept(LOINC, code, name),
      valueQuantity: quantity(value, 'mm[Hg]'),
    });
    vitals.push(
      observation('vital-85354-9', {
        ...vitalSigns,
        code: concept(LOINC, '85354-9', 'Blood pressure panel'),
        component: [
          part('8480-6', 'Systolic blood pressure', record.systolic),
          part('8462-4', 'Diastolic blood pressure', record.diastolic),
        ],
      }),
    );
  }

  const results = orders
    .filter((o) => o.progress === 'APPROVED' && !o.procedure)
    .map((order) => {
      const values = order.values.map((value, i) =>
        observation(`result-${order.id.slice(0, 8)}-${i + 1}`, {
          category: [concept(`${HL7}/observation-category`, 'laboratory')],
          code: { text: value.nameEn ?? value.name },
          effectiveDateTime: order.completedAt ?? at,
          valueQuantity: filled({ value: value.value, unit: value.unit }),
          interpretation: FLAGS[value.flag]
            ? [
                concept(
                  `${HL7}/v3-ObservationInterpretation`,
                  FLAGS[value.flag],
                ),
              ]
            : [],
        }),
      );
      return add('DiagnosticReport', order.id, {
        status: 'final',
        code: { text: order.name },
        subject,
        encounter,
        effectiveDateTime: order.completedAt ?? at,
        result: values,
        conclusion: order.resultText,
      });
    });

  const procedures = orders.flatMap(({ id: orderId, name, procedure }) =>
    procedure
      ? add('Procedure', orderId, {
          status: 'completed',
          code: { text: name },
          subject,
          encounter,
          performedDateTime: procedure.doneAt,
          note: procedure.note ? [{ text: procedure.note }] : [],
        })
      : [],
  );

  const medicines = (prescription?.items ?? []).map((item) =>
    add('MedicationRequest', item.id, {
      groupIdentifier: {
        system: `${OWN}/prescription`,
        value: prescription!.code,
      },
      status: 'active',
      intent: 'order',
      medicationCodeableConcept: { text: item.medicineName },
      subject,
      encounter,
      authoredOn: at,
      requester: author,
      dosageInstruction: [
        {
          text: [item.dosage, item.frequency, item.instructions]
            .filter(Boolean)
            .join(', '),
        },
      ],
      dispenseRequest: { quantity: { value: item.quantity, unit: item.unit } },
    }),
  );

  const section = (
    title: string,
    code: string,
    entry: object[],
    text?: string | null,
  ) =>
    entry.length || text
      ? [
          filled({
            title,
            code: concept(LOINC, code),
            text: text ? narrative(text) : undefined,
            entry,
          }),
        ]
      : [];
  const words = (...parts: (string | null)[]) =>
    parts.filter(Boolean).join(' ');
  const composition: Resource = {
    resourceType: 'Composition',
    id: record.id,
    status: 'final',
    type: concept(LOINC, '34108-1', 'Outpatient Note'),
    subject,
    encounter,
    date: at,
    author: [author],
    title: 'Outpatient medical record',
    custodian: organization,
    attester: [{ mode: 'legal', time: at, party: author }],
    section: [
      ...section(
        'History of present illness',
        '10164-2',
        [],
        words(record.chiefComplaint, record.illnessHistory),
      ),
      ...section('Allergies', '48765-2', allergies),
      ...section('Vital signs', '8716-3', vitals),
      ...section('Physical findings', '29545-1', [], record.clinicalFindings),
      ...section('Results', '30954-2', results),
      ...section('Procedures', '47519-4', procedures),
      ...section('Diagnoses', '29308-4', diagnoses),
      ...section('Medicines', '10160-0', medicines),
      ...section(
        'Plan',
        '18776-5',
        [],
        words(record.treatmentPlan, record.advice),
      ),
    ],
  };

  return {
    resourceType: 'Bundle',
    id: record.id,
    /** SHA-256 of the sealed record it was made from. */
    identifier: { system: `${OWN}/record-seal`, value: hash },
    type: 'document',
    timestamp: at,
    entry: [composition, ...entries].map((resource) => ({
      fullUrl: `${OWN}/${resource.resourceType}/${resource.id}`,
      resource,
    })),
  };
}
