import { RecordToCheck, checkRecord } from './record-check';

const line = {
  medicine: null,
  medicineName: 'Paracetamol',
  dosage: '1 viên',
  frequency: '2 lần/ngày',
  routeCode: 'ORAL',
  durationDays: 3,
};
const record = (more: Partial<RecordToCheck> = {}): RecordToCheck => ({
  chiefComplaint: 'Ho',
  illnessHistory: 'Ho 3 ngày',
  clinicalFindings: 'Họng đỏ',
  organExam: null,
  diagnosisCode: 'J00',
  diagnosisName: 'Viêm mũi họng cấp',
  medicalHistory: 'Không',
  treatmentPlan: 'Nghỉ ngơi',
  outcome: 'STABLE_HOME',
  transferTo: null,
  transferReason: null,
  transferLetter: null,
  allergyStatus: 'NONE',
  ageMonths: 400,
  weightKg: null,
  accompaniedBy: null,
  nationalId: '079190000001',
  address: 'TP.HCM',
  prescribed: [],
  ...more,
});
const required = (more: Partial<RecordToCheck>) =>
  checkRecord(record(more)).required;

describe('checkRecord', () => {
  it('finds nothing in a complete record', () => {
    expect(checkRecord(record())).toEqual({ required: [], advised: [] });
  });

  it.each<[string, Partial<RecordToCheck>]>([
    ['chiefComplaint', { chiefComplaint: ' ' }],
    ['illnessHistory', { illnessHistory: null }],
    ['exam', { clinicalFindings: null }],
    ['diagnosis', { diagnosisCode: null, diagnosisName: null }],
    ['outcome', { outcome: null }],
    ['transfer', { outcome: 'WORSE_TRANSFERRED', transferTo: 'BV Chợ Rẫy' }],
    ['allergies', { allergyStatus: 'UNKNOWN', prescribed: [line] }],
    ['prescriptionDetails', { prescribed: [{ ...line, routeCode: null }] }],
  ])('asks for %s', (field, more) => {
    expect(required(more)).toEqual([field]);
  });

  it('takes the examination of one organ instead of a general one', () => {
    expect(
      required({ clinicalFindings: null, organExam: { ent: 'Họng đỏ' } }),
    ).toEqual([]);
  });

  it('needs weight and a companion only to prescribe for a small child', () => {
    expect(required({ ageMonths: 30 })).toEqual([]);
    expect(required({ ageMonths: 30, prescribed: [line] })).toEqual([
      'weight',
      'accompaniedBy',
    ]);
  });

  it('only advises to ask about allergies when nothing is prescribed', () => {
    expect(checkRecord(record({ allergyStatus: 'UNKNOWN' }))).toEqual({
      required: [],
      advised: ['allergies'],
    });
  });
});
