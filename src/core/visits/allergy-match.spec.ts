import { findAllergy } from './allergy-match';

const medicine = (genericName: string, more = {}) => ({
  genericName,
  brandName: null,
  ingredients: null,
  ...more,
});

describe('findAllergy', () => {
  it.each([
    ['the same name', medicine('Paracetamol 500mg'), 'paracetamol'],
    ['the family', medicine('Amoxicillin 500mg'), 'Penicillin'],
    ['a sister in the family', medicine('Ampicillin'), 'Amoxicillin'],
    ['the brand', medicine('x', { brandName: 'Augmentin 1g' }), 'penicillin'],
    ['an ingredient', medicine('x', { ingredients: 'Ibuprofen' }), 'NSAID'],
    ['old free text', medicine('Amoxicillin'), 'Dị ứng thuốc Penicillin (mẩn)'],
    ['accents', medicine('Men tiêu hóa', { ingredients: 'Sữa' }), 'sữa'],
  ])('knows a medicine by %s', (_, given, substance) => {
    expect(findAllergy(given, [substance])).toBe(substance);
  });

  it('lets other medicines through', () => {
    expect(findAllergy(medicine('Paracetamol'), ['Penicillin'])).toBeNull();
    expect(findAllergy(medicine('Amoxicillin'), ['Hải sản'])).toBeNull();
    expect(findAllergy(medicine('Amoxicillin'), [])).toBeNull();
  });

  it('names the substance that matched', () => {
    expect(findAllergy(medicine('Cefuroxime'), ['Tôm', 'Cephalosporin'])).toBe(
      'Cephalosporin',
    );
  });
});
