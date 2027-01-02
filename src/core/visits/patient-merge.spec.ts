import { readFileSync } from 'fs';
import { join } from 'path';
import { PATIENT_TABLES } from './patient-merge';

/** Not moved: a place held for five minutes, and the log, which nobody may change. */
const STAYS = ['slot_reservations', 'audit_logs'];

it('moves every table that belongs to a patient', () => {
  const schema = readFileSync(
    join(__dirname, '../../../prisma/schema.prisma'),
    'utf8',
  );
  const tables = schema
    .split(/^model /m)
    .slice(1)
    .filter((model) => /^\s+patientProfileId\s/m.test(model))
    .map((model) => /@@map\("(\w+)"\)/.exec(model)![1]);
  expect(tables.filter((t) => !STAYS.includes(t)).sort()).toEqual(
    [...PATIENT_TABLES].sort(),
  );
});
