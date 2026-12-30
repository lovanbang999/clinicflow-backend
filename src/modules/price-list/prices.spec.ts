import { readFileSync, readdirSync } from 'fs';
import { join, relative } from 'path';

const SRC = join(__dirname, '../..');
const files = (readdirSync(SRC, { recursive: true }) as string[]).filter(
  (f) => f.endsWith('.ts') && !f.endsWith('.spec.ts'),
);
/** An update of the catalogue that carries a price in its data. */
const WRITES =
  /\.(service|medicine|doctorProfile)\s*\.update(Many)?\(\{[^;]*\b(price|defaultPrice|consultationFee)\b/;

describe('Prices', () => {
  it('are changed in one place only, so the history has no gaps', () => {
    const writers = files.filter((file) =>
      WRITES.test(readFileSync(join(SRC, file), 'utf8')),
    );
    expect(writers).toEqual([
      relative(SRC, join(__dirname, 'prices.service.ts')),
    ]);
  });
});
