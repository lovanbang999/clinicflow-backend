import { sealOf } from 'src/core/visits/record-seal';
import { ReviewedVisit, findingsOf, keyOf } from './findings';
import { limitProblem } from './limits';

const content = { diagnosis: 'J00' };
const patient = {
  id: 'p1',
  fullName: 'An',
  patientCode: 'BN1',
  dateOfBirth: new Date('1990-01-01'),
  gender: 'MALE',
  phone: '0900',
  nationalId: '001090000001',
  address: 'Ha Noi',
  occupation: 'Teacher',
  ethnicity: 'Kinh',
  dataNoticeAt: new Date(),
};
const record = {
  medicalHistory: 'None',
  treatmentPlan: 'Rest',
  snapshot: { content, hash: sealOf(content) },
  addenda: [],
  allPrescriptions: [{ id: 'rx1', replacesId: null }],
};
const visit = (values: object = {}) =>
  ({
    id: 'v1',
    code: 'K1',
    status: 'CLOSED',
    visitDate: new Date(),
    signedAt: new Date(),
    doctor: { id: 'd1', fullName: 'Binh' },
    patientProfile: patient,
    orders: [],
    medicalRecord: record,
    ...values,
  }) as unknown as ReviewedVisit;
const kinds = (values?: object) =>
  findingsOf(visit(values)).map((f) => f.finding);

describe('Records to review', () => {
  it('leaves a complete record alone', () => {
    expect(kinds()).toEqual([]);
  });

  it.each([
    [
      'SEAL_BROKEN',
      { medicalRecord: { ...record, snapshot: { content: {}, hash: 'x' } } },
    ],
    ['SEAL_BROKEN', { medicalRecord: { ...record, snapshot: null } }],
    ['NOT_SIGNED', { signedAt: null }],
    [
      'RESULT_UNSEEN',
      { orders: [{ id: 'o1', approvedAt: new Date(), seenAt: null }] },
    ],
    ['PATIENT_DETAILS', { patientProfile: { ...patient, address: null } }],
    ['CORRECTED', { medicalRecord: { ...record, addenda: [{ id: 'a1' }] } }],
    [
      'PRESCRIPTION_REPLACED',
      {
        medicalRecord: {
          ...record,
          allPrescriptions: [{ id: 'rx2', replacesId: 'rx1' }],
        },
      },
    ],
    ['SECTIONS', { medicalRecord: { ...record, treatmentPlan: ' ' } }],
  ])('finds %s', (finding, values) => {
    expect(kinds(values)).toEqual([finding]);
  });

  it('shows a dangerous result that nobody answered during the visit', () => {
    const alert = { escalatedAt: new Date(), acknowledgedAt: null };
    const during = { status: 'OPEN', signedAt: null };
    expect(kinds({ ...during, orders: [{ id: 'o1', alert }] })).toEqual([
      'RESULT_CRITICAL',
    ]);
    expect(kinds(during)).toEqual([]);
  });

  it('comes back when another correction is added after the review', () => {
    const keyWith = (addenda: object[]) =>
      keyOf(
        'v1',
        findingsOf(visit({ medicalRecord: { ...record, addenda } }))[0],
      );
    expect(keyWith([{ id: 'a' }])).not.toBe(
      keyWith([{ id: 'a' }, { id: 'b' }]),
    );
  });
});

describe('Limits that raise an alarm', () => {
  const potassium = { code: 'K', low: 3.5, high: 5.1 };
  it.each([
    [{ low: 2.8, high: 6.2 }, null],
    [{ low: null, high: null }, null],
    [{ low: null, high: 6.2 }, null],
    [{ low: 4, high: 6.2 }, 'LIMITS.INSIDE'],
    [{ low: 2.8, high: 5 }, 'LIMITS.INSIDE'],
    [{ low: 6.2, high: 2.8 }, 'LIMITS.ORDER'],
    [{ low: -1, high: 6.2 }, 'LIMITS.NEGATIVE'],
  ])('%j: %s', (limits, problem) => {
    expect(limitProblem(potassium, limits)).toBe(problem);
  });

  it('works with a range that is open on one side', () => {
    const cholesterol = { code: 'CHOL', low: null, high: 5.2 };
    expect(limitProblem(cholesterol, { low: null, high: 4 })).toBe(
      'LIMITS.INSIDE',
    );
    expect(limitProblem(cholesterol, { low: null, high: 10 })).toBeNull();
  });
});
