import { toSearchTerm } from 'src/common/utils/search-text.util';

/**
 * Does a medicine contain something the patient is allergic to? Compares names
 * without accents and knows the families where one allergy covers all. It is a
 * safety net for the doctor, not a drug database: a name it does not know gives
 * no warning.
 */
const FAMILIES: { names: string[]; members: string[] }[] = [
  {
    names: ['penicillin', 'penicilin', 'beta lactam'],
    members: [
      'penicillin',
      'amoxicillin',
      'amoxicilin',
      'ampicillin',
      'ampicilin',
      'oxacillin',
      'cloxacillin',
      'dicloxacillin',
      'piperacillin',
      'sultamicillin',
      'augmentin',
    ],
  },
  {
    names: ['macrolid', 'macrolide'],
    members: [
      'erythromycin',
      'clarithromycin',
      'azithromycin',
      'roxithromycin',
      'spiramycin',
    ],
  },
  {
    names: ['cephalosporin', 'cephalosporine'],
    members: ['cef', 'ceph'],
  },
  {
    names: ['sulfa', 'sulfamid', 'sulfonamide', 'sulfamide'],
    members: ['sulfa', 'cotrimoxazol', 'co-trimoxazol', 'trimethoprim'],
  },
  {
    names: ['nsaid', 'khang viem khong steroid', 'aspirin'],
    members: [
      'aspirin',
      'acetylsalicylic',
      'ibuprofen',
      'diclofenac',
      'naproxen',
      'ketoprofen',
      'meloxicam',
      'piroxicam',
      'celecoxib',
      'etoricoxib',
      'ketorolac',
      'indomethacin',
    ],
  },
  {
    names: ['paracetamol', 'acetaminophen'],
    members: ['paracetamol', 'acetaminophen', 'panadol', 'efferalgan'],
  },
];

export interface AllergyMedicine {
  genericName: string;
  brandName: string | null;
  ingredients: string | null;
}

/** The first substance of the patient this medicine contains, or null. */
export function findAllergy(
  medicine: AllergyMedicine,
  substances: string[],
  withFamilies = true,
): string | null {
  const contents = toSearchTerm(
    [medicine.genericName, medicine.brandName, medicine.ingredients]
      .filter(Boolean)
      .join(' '),
  );
  return (
    substances.find((substance) =>
      termsOf(substance, withFamilies).some((term) => contents.includes(term)),
    ) ?? null
  );
}

/** "Penicillin (nổi mẩn), tôm" is two substances; a family stands for its members. */
function termsOf(substance: string, withFamilies: boolean): string[] {
  const words = toSearchTerm(substance.replace(/\([^)]*\)/g, ' '))
    .split(/[,;/+\n]| va | and /)
    .map((part) =>
      part
        .replace(/^(di ung|thuoc|allergic to|allergy)( voi| to)? /, '')
        .trim(),
    )
    .filter((part) => part.length > 2);
  if (!withFamilies) return words;
  const families = FAMILIES.filter(({ names, members }) =>
    words.some((word) =>
      [...names, ...members.filter((m) => m.length > 4)].some((name) =>
        word.includes(name),
      ),
    ),
  );
  return [...words, ...families.flatMap((family) => family.members)];
}
