import { sha256 } from './certificate';
import { checkSignature, CheckedSignature } from './signed-data';

/** Room for the signature, in bytes. Filled up with zeros. */
export const SIGNATURE_ROOM = 12_288;
/** As wide as the longest number that will be written over it. */
export const RANGE_ROOM = 9_999_999_999;

/** A PDF with an empty place for the signature, see record-pdf.ts. */
export interface PreparedPdf {
  pdf: Buffer;
  /** SHA-256 of everything except that place. */
  digest: Buffer;
}

const rest = (pdf: Buffer, [, end, start, length]: number[]) =>
  Buffer.concat([pdf.subarray(0, end), pdf.subarray(start, start + length)]);

/** Writes down which bytes are signed: all of them but the signature itself. */
export function preparePdf(empty: Buffer): PreparedPdf {
  const pdf = Buffer.from(empty);
  const mark = '/Contents <';
  const from = pdf.indexOf(`${mark}${'00'.repeat(64)}`) + mark.length - 1;
  const to = pdf.indexOf('>', from) + 1;
  const place = `/ByteRange [0 ${`${RANGE_ROOM} `.repeat(3).trim()}]`;
  const at = pdf.indexOf(place);
  if (from < mark.length || at < 0) {
    throw new Error('The PDF has no place for a signature');
  }
  const range = [0, from, to, pdf.length - to];
  pdf.write(`/ByteRange [${range.join(' ')}]`.padEnd(place.length), at);
  return { pdf, digest: sha256(rest(pdf, range)) };
}

export function putSignature({ pdf }: PreparedPdf, signature: Buffer): Buffer {
  if (signature.length > SIGNATURE_ROOM) {
    throw new Error('The signature is longer than its place');
  }
  const signed = Buffer.from(pdf);
  const [, from] = rangeOf(signed)!;
  signed.write(signature.toString('hex'), from + 1);
  return signed;
}

function rangeOf(pdf: Buffer): number[] | null {
  const found = [
    ...pdf
      .toString('latin1')
      .matchAll(/\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g),
  ].at(-1);
  return found ? found.slice(1).map(Number) : null;
}

/** Null when there is no signature that can be read. */
export function checkPdf(pdf: Buffer): CheckedSignature | null {
  const range = rangeOf(pdf);
  if (!range) return null;
  const [start, from, to, length] = range;
  const hex = pdf.subarray(from + 1, to - 1).toString('latin1');
  if (!/^[0-9a-f]+$/i.test(hex)) return null;
  try {
    const checked = checkSignature(
      Buffer.from(hex, 'hex'),
      sha256(rest(pdf, range)),
    );
    // Something added at the end is not covered by the signature
    const isWhole = start === 0 && to + length === pdf.length;
    return { ...checked, isIntact: checked.isIntact && isWhole };
  } catch {
    return null;
  }
}
