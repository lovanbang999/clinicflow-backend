import {
  isComplete,
  isSmallChild,
  maxDays,
  newPrescriptionCode,
  problemOf,
} from './prescription-rules';

const item = (more = {}) => ({
  medicine: { genericName: 'Amoxicillin', brandName: null, ingredients: null },
  medicineName: 'Amoxicillin 500mg',
  dosage: '1 viên',
  frequency: '3 lần/ngày',
  routeCode: 'ORAL',
  durationDays: 7,
  ...more,
});

describe('prescription rules', () => {
  it('takes only medicines from the catalogue', () => {
    expect(problemOf([item({ medicine: null })], [], [])?.code).toBe(
      'PRESCRIPTION.NOT_IN_CATALOGUE',
    );
  });

  it('stops an allergy until the doctor gives a reason', () => {
    expect(problemOf([item()], ['Penicillin'], [])).toMatchObject({
      code: 'PRESCRIPTION.ALLERGY',
      params: { substance: 'Penicillin' },
    });
    const given = item({ allergyReason: 'Đã thử phản ứng' });
    expect(problemOf([given], ['Penicillin'], [])).toBeNull();
    const blank = item({ allergyReason: '  ' });
    expect(problemOf([blank], ['Penicillin'], [])).not.toBeNull();
  });

  it('allows 30 days, and 90 for a chronic disease', () => {
    const long = (days: number, code: string) =>
      problemOf([item({ durationDays: days })], [], [code]);
    expect(long(30, 'J00')).toBeNull();
    expect(long(31, 'J00')).toMatchObject({
      code: 'PRESCRIPTION.TOO_LONG',
      params: { max: 30 },
    });
    expect(long(90, 'E11.9')).toBeNull();
    expect(long(91, 'E11.9')).not.toBeNull();
    expect(maxDays(['J00', 'I10'])).toBe(90);
    expect(maxDays([null, undefined])).toBe(30);
  });

  it.each(['dosage', 'frequency', 'routeCode', 'durationDays'])(
    'is incomplete without %s',
    (field) => {
      expect(isComplete(item())).toBe(true);
      const empty = field === 'durationDays' ? null : '';
      expect(isComplete(item({ [field]: empty }))).toBe(false);
    },
  );

  it('counts a child up to 72 months', () => {
    expect(isSmallChild(71)).toBe(true);
    expect(isSmallChild(72)).toBe(false);
    expect(isSmallChild(null)).toBe(false);
  });

  it('makes codes of 14 characters', () => {
    const code = newPrescriptionCode();
    expect(code).toMatch(/^[0-9a-z]{12}-C$/);
    expect(newPrescriptionCode()).not.toBe(code);
  });
});
