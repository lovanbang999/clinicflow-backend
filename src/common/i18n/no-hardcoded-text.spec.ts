import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

/**
 * What people read comes from messages/. These files write Vietnamese on
 * purpose: instructions for the AI model, words it may not receive, names stored
 * in the database, and the letters a search has to fold. The simulator answers
 * in the words of the systems it stands for.
 */
const ALLOWED = [
  /common\/i18n\/messages\//,
  /modules\/ai\/assistant-prompt\.ts$/,
  /modules\/ai\/health-words\.ts$/,
  /common\/utils\/search-text\.util\.ts$/,
  /repositories\/prisma-booking\.repository\.ts$/,
  /services\/off-days\.service\.ts$/,
  /src\/scripts\//,
  /src\/simulator\//,
  /\.spec\.ts$/,
];
const VIETNAMESE = /[ăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i;
const SRC = join(__dirname, '../..');

/** Without comments and API documentation, which users never see. */
const visible = (code: string) =>
  code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*@Api\w+\([\s\S]*?^\s*\}?\)\s*$/gm, '')
    .replace(/^\s*@Api\w+\(.*\)\s*$/gm, '')
    .replace(/\/\/.*$/gm, '');

it('has no text for users outside messages/', () => {
  const found = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .map((file) => join(SRC, file))
    .filter((file) => file.endsWith('.ts'))
    .filter((file) => !ALLOWED.some((pattern) => pattern.test(file)))
    .flatMap((file) =>
      visible(readFileSync(file, 'utf8'))
        .split('\n')
        .filter((line) => VIETNAMESE.test(line))
        .map((line) => `${file.slice(SRC.length + 1)}: ${line.trim()}`),
    );
  expect(found).toEqual([]);
});
