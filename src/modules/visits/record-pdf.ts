import { join } from 'path';
import * as PDFDocument from 'pdfkit';
import { RANGE_ROOM, SIGNATURE_ROOM } from 'src/common/crypto/pdf-signature';

const FONTS = join(__dirname, '../../assets/fonts');
const MARGIN = 40;
const SIZE = { text: 10, title: 15, part: 11.5 };
const INK = '#09090b';
const SOFT = '#52525b';

interface Run {
  text: string;
  bold?: boolean;
  soft?: boolean;
}

interface Block {
  kind: 'title' | 'part' | 'line' | 'entry' | 'note';
  runs: Run[];
}

export interface PdfOptions {
  title: string;
  signer: { name: string; reason: string };
  signedAt: Date;
  /** Small print at the end of the document. */
  remarks: string[];
  /** Text at the bottom of each page. */
  footer: (page: number, total: number) => string;
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  '#39': "'",
};
const decode = (text: string) =>
  text
    .replace(/&(amp|lt|gt|quot|#39);/g, (_, name: string) => ENTITIES[name])
    .replace(/\s+/g, ' ');

interface Element {
  tag: string;
  name: string;
  children: (Element | string)[];
}

function parse(html: string): Element {
  const root: Element = { tag: 'body', name: '', children: [] };
  const open = [root];
  const body = /<body>([\s\S]*)<\/body>/.exec(html)?.[1] ?? '';
  for (const [, close, tag, rest, text] of body.matchAll(
    /<(\/?)(\w+)([^>]*)>|([^<]+)/g,
  )) {
    const parent = open[open.length - 1];
    if (text !== undefined) parent.children.push(decode(text));
    else if (close) open.pop();
    else {
      const name = /class="([^"]*)"/.exec(rest)?.[1] ?? '';
      const element: Element = { tag, name, children: [] };
      parent.children.push(element);
      open.push(element);
    }
  }
  return root;
}

const elements = ({ children }: Element) =>
  children.filter((child) => typeof child !== 'string');

const BLOCK_TAGS = ['h1', 'h2', 'p', 'ul', 'ol', 'li', 'div'];

/** The words in it, one after the other. */
const runsOf = (element: Element, look: Omit<Run, 'text'> = {}): Run[] =>
  element.children.flatMap((child) => {
    if (typeof child === 'string') return { text: child, ...look };
    return runsOf(child, {
      bold: look.bold || child.tag === 'b',
      soft: look.soft || ['label', 'empty'].includes(child.name),
    });
  });

const blockOf = (kind: Block['kind'], runs: Run[]): Block[] =>
  runs.some(({ text }) => text.trim()) ? [{ kind, runs }] : [];

function blocksOf(element: Element): Block[] {
  const { tag, name, children } = element;
  if (name === 'note') return blockOf('note', runsOf(element));
  if (name === 'vitals') {
    // One line for all of them
    const cells = elements(element).flatMap((cell) => [
      ...elements(cell).flatMap((part) => [
        ...runsOf(part, { bold: part.tag === 'b', soft: part.tag !== 'b' }),
        { text: ' ' },
      ]),
      { text: '    ' },
    ]);
    return blockOf('line', cells);
  }
  if (tag === 'ul' || tag === 'ol') {
    return elements(element).flatMap((entry, i) => {
      const mark = { text: tag === 'ol' ? `${i + 1}. ` : '- ' };
      const [first, ...rest] = elements(entry);
      // A medicine: name and quantity in one line, how to take it below
      if (first?.tag === 'div') {
        const [medicine, quantity] = elements(first);
        const head = runsOf(medicine, { bold: true });
        return [
          ...blockOf('entry', [
            mark,
            ...head,
            { text: '    ' },
            ...runsOf(quantity),
          ]),
          ...rest.flatMap((part) => blockOf('entry', runsOf(part))),
        ];
      }
      return blockOf('entry', [mark, ...runsOf(entry)]);
    });
  }
  // Words and blocks next to each other: words that follow each other are a line
  const blocks: Block[] = [];
  let line: Element = { tag, name: '', children: [] };
  const end = () => {
    const kind = tag === 'h1' ? 'title' : tag === 'h2' ? 'part' : 'line';
    blocks.push(...blockOf(kind, runsOf(line, { bold: kind !== 'line' })));
    line = { tag, name: '', children: [] };
  };
  for (const child of children) {
    if (typeof child !== 'string' && BLOCK_TAGS.includes(child.tag)) {
      end();
      blocks.push(...blocksOf(child));
    } else line.children.push(child);
  }
  end();
  return blocks;
}

/**
 * Reads a page made by record-print.ts, and only that: a handful of tags. So
 * the signed file and the printed page always say the same.
 */
export function readPage(html: string) {
  const parts = elements(parse(html));
  const header = parts.find(({ tag }) => tag === 'header');
  const footer = parts.find(({ tag }) => tag === 'footer');
  const [left, right] = header ? elements(header) : [];
  return {
    left: left ? blocksOf(left) : [],
    right: right ? blocksOf(right) : [],
    body: parts
      .filter((part) => part !== header && part !== footer)
      .flatMap(blocksOf),
    signature: footer ? blocksOf(footer) : [],
  };
}

/** Letters no font here has, such as emoji, would print as boxes. */
const printable = (text: string) =>
  text.replace(/[\p{Extended_Pictographic}\p{Cc}]/gu, '');

/** A PDF of the page, with an empty place for the signature in it. */
export async function signablePdf(
  html: string,
  options: PdfOptions,
): Promise<Buffer> {
  const { signer, signedAt } = options;
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: MARGIN, left: MARGIN, right: MARGIN, bottom: MARGIN + 16 },
    bufferPages: true,
    info: { Title: options.title, CreationDate: signedAt, ModDate: signedAt },
  });
  const parts: Buffer[] = [];
  doc.on('data', (part: Buffer) => parts.push(part));
  const finished = new Promise<void>((resolve) => doc.on('end', resolve));
  doc.registerFont('text', join(FONTS, 'NotoSans-Regular.ttf'));
  doc.registerFont('bold', join(FONTS, 'NotoSans-Bold.ttf'));

  const full = doc.page.width - 2 * MARGIN;
  const write = (
    { runs, kind }: Block,
    x: number,
    width: number,
    align: 'left' | 'right' | 'center' = 'left',
  ) => {
    doc.fontSize(
      kind === 'title' ? SIZE.title : kind === 'part' ? SIZE.part : SIZE.text,
    );
    doc.x = x;
    runs.forEach(({ text, bold, soft }, i) => {
      const words = printable(kind === 'title' ? text.toUpperCase() : text);
      doc
        .font(bold ? 'bold' : 'text')
        .fillColor(soft ? SOFT : INK)
        .text(i === 0 ? words.trimStart() : words, {
          width,
          align,
          continued: i < runs.length - 1,
        });
    });
  };

  const page = readPage(html);
  const half = (full - 20) / 2;
  page.left.forEach((block) => write(block, MARGIN, half));
  const below = doc.y;
  doc.y = MARGIN;
  // One run each: several cannot be aligned to the right
  page.right.forEach(({ kind, runs }) => {
    const text = runs.map((run) => run.text).join('');
    write({ kind, runs: [{ text }] }, MARGIN + half + 20, half, 'right');
  });
  doc.y = Math.max(below, doc.y) + 6;
  doc
    .moveTo(MARGIN, doc.y)
    .lineTo(MARGIN + full, doc.y)
    .strokeColor('#d4d4d8')
    .stroke();
  doc.y += 10;

  for (const block of page.body) {
    if (block.kind === 'part') doc.y += 7;
    if (block.kind === 'note') {
      const top = doc.y;
      doc.y += 6;
      write(block, MARGIN + 8, full - 16);
      doc
        .rect(MARGIN, top, full, doc.y - top + 6)
        .strokeColor(INK)
        .stroke();
      doc.y += 14;
      continue;
    }
    const indent = block.kind === 'entry' ? 10 : 0;
    const align = block.kind === 'title' ? 'center' : 'left';
    write(block, MARGIN + indent, full - indent, align);
    doc.y += block.kind === 'title' ? 8 : 2;
  }

  // The name of the doctor stays together with the frame around it
  const [role, ...lines] = page.signature;
  const height = 20 + lines.length * 15;
  if (doc.y + height + 24 > doc.page.height - doc.page.margins.bottom) {
    doc.addPage();
  }
  const left = MARGIN + full - 240;
  doc.y += 14;
  if (role) write(role, left, 240, 'center');
  const top = doc.y + 4;
  doc.y = top + 6;
  lines.forEach((block) => write(block, left + 10, 220));
  doc
    .rect(left, top, 240, doc.y - top + 6)
    .strokeColor(INK)
    .stroke();
  doc.y += 20;
  for (const text of options.remarks) {
    doc.font('text').fontSize(8).fillColor(SOFT);
    doc.text(text, MARGIN, doc.y, { width: full });
  }

  const { count } = doc.bufferedPageRange();
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i);
    // Below the margin: pdfkit would start another page there
    doc.page.margins.bottom = 0;
    doc
      .font('text')
      .fontSize(8)
      .fillColor(SOFT)
      .text(
        options.footer(i + 1, count),
        MARGIN,
        doc.page.height - MARGIN + 4,
        { width: full, align: 'right', lineBreak: false },
      );
  }

  addSignaturePlace(doc, signer, signedAt);
  doc.end();
  await finished;
  return Buffer.concat(parts);
}

/** The types ask for data, an object without a stream has none. */
const finish = (ref: PDFKit.PDFKitReference) =>
  (ref as unknown as { end: () => void }).end();

/** What pdfkit does not know by itself: the field that holds the signature. */
function addSignaturePlace(
  doc: PDFKit.PDFDocument,
  { name, reason }: { name: string; reason: string },
  at: Date,
): void {
  const literal = (text: string) => new String(text);
  const signature = doc.ref({
    Type: 'Sig',
    Filter: 'Adobe.PPKLite',
    SubFilter: 'adbe.pkcs7.detached',
    ByteRange: [0, RANGE_ROOM, RANGE_ROOM, RANGE_ROOM],
    Contents: Buffer.alloc(SIGNATURE_ROOM),
    Name: literal(name),
    Reason: literal(reason),
    M: at,
  });
  finish(signature);
  const field = doc.ref({
    Type: 'Annot',
    Subtype: 'Widget',
    FT: 'Sig',
    Rect: [0, 0, 0, 0],
    V: signature,
    T: literal('Signature'),
    F: 132,
    P: doc.page.dictionary,
  });
  finish(field);
  doc.page.annotations.push(field);
  doc.initForm();
  const form = (
    doc as unknown as {
      _root: { data: { AcroForm: { data: Record<string, unknown> } } };
    }
  )._root.data.AcroForm.data;
  form.Fields = [field];
  // There are signatures, and changes only go at the end of the file
  form.SigFlags = 3;
  // A reader that draws the fields again would change the file
  delete form.NeedAppearances;
}
