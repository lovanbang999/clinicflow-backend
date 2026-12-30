import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

/**
 * Only VisitStore moves a visit. These tables follow from it, so nobody else may
 * write them; the rest of this folder may write the parts that carry no state.
 */
const SRC = join(__dirname, '../..');
const OWNER = 'core/visits/';
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter(
  (file) =>
    file.endsWith('.ts') &&
    !file.endsWith('.spec.ts') &&
    !file.startsWith('scripts/'),
);
const writersOf = (table: string) => {
  const write = new RegExp(
    `\\.${table}\\s*\\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\\b`,
  );
  return files.filter((file) =>
    write.test(readFileSync(join(SRC, file), 'utf8')),
  );
};

describe('writers of a visit', () => {
  it.each(['visit', 'visitDoctor', 'visitEvent', 'chargeItem', 'receipt'])(
    'writes %s only in core/visits',
    (table) => {
      const writers = writersOf(table);
      expect(writers.length).toBeGreaterThan(0);
      expect(writers.filter((file) => !file.startsWith(OWNER))).toEqual([]);
    },
  );

  it.each([
    'medicalRecord',
    'visitServiceOrder',
    'prescription',
    'patientAllergy',
    'medicalRecordSnapshot',
    'medicalRecordAddendum',
  ])('writes %s only in core/visits', (table) => {
    expect(writersOf(table).filter((file) => !file.startsWith(OWNER))).toEqual(
      [],
    );
  });

  it('leaves the old order tables alone', () => {
    expect([...writersOf('labOrder'), ...writersOf('labResult')]).toEqual([]);
  });
});
