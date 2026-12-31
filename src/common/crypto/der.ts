/**
 * The little of ASN.1 DER that certificates and signatures are made of: every
 * value is a tag, a length and the content. See ITU-T X.690.
 */
export interface DerNode {
  tag: number;
  /** Tag, length and content together. */
  raw: Buffer;
  content: Buffer;
  /** Read when asked: most values have none. */
  children(this: void): DerNode[];
}

export const TAG = {
  INTEGER: 0x02,
  OCTETS: 0x04,
  SEQUENCE: 0x30,
  SET: 0x31,
  UTC_TIME: 0x17,
  TIME: 0x18,
} as const;

function bytesOf(value: number): Buffer {
  const hex = value.toString(16);
  return Buffer.from(hex.length % 2 ? `0${hex}` : hex, 'hex');
}

function encode(tag: number, content: Buffer): Buffer {
  const { length } = content;
  if (length < 0x80)
    return Buffer.concat([Buffer.from([tag, length]), content]);
  const size = bytesOf(length);
  return Buffer.concat([Buffer.from([tag, 0x80 | size.length]), size, content]);
}

const twoDigits = (value: number) => String(value).padStart(2, '0');

function timeText(at: Date): string {
  return [
    at.getUTCFullYear(),
    ...[
      at.getUTCMonth() + 1,
      at.getUTCDate(),
      at.getUTCHours(),
      at.getUTCMinutes(),
      at.getUTCSeconds(),
    ].map(twoDigits),
  ].join('');
}

export const der = {
  raw: encode,
  sequence: (...parts: Buffer[]) => encode(TAG.SEQUENCE, Buffer.concat(parts)),
  /** The parts of a set go in the order of their bytes. */
  set: (...parts: Buffer[]) =>
    encode(
      TAG.SET,
      Buffer.concat([...parts].sort((a, b) => Buffer.compare(a, b))),
    ),
  /** Not negative. */
  integer: (value: number | Buffer) => {
    const bytes = typeof value === 'number' ? bytesOf(value) : value;
    return encode(
      TAG.INTEGER,
      bytes[0] >= 0x80 ? Buffer.concat([Buffer.from([0]), bytes]) : bytes,
    );
  },
  boolean: (value: boolean) => encode(0x01, Buffer.from([value ? 0xff : 0])),
  null: () => Buffer.from([0x05, 0x00]),
  oid: (text: string) => {
    const [first, second, ...rest] = text.split('.').map(Number);
    const bytes = [first * 40 + second];
    for (const part of rest) {
      const groups = [part & 0x7f];
      for (let left = part >>> 7; left > 0; left >>>= 7) {
        groups.unshift((left & 0x7f) | 0x80);
      }
      bytes.push(...groups);
    }
    return encode(0x06, Buffer.from(bytes));
  },
  octets: (content: Buffer) => encode(TAG.OCTETS, content),
  /** `unused`: bits at the end that do not count. */
  bits: (content: Buffer, unused = 0) =>
    encode(0x03, Buffer.concat([Buffer.from([unused]), content])),
  text: (value: string) => encode(0x0c, Buffer.from(value, 'utf8')),
  /** Two digits for the year: certificates want it that way until 2049. */
  shortTime: (at: Date) =>
    encode(TAG.UTC_TIME, Buffer.from(`${timeText(at).slice(2)}Z`)),
  time: (at: Date) => encode(TAG.TIME, Buffer.from(`${timeText(at)}Z`)),
  /** [n], around other values or in place of their own tag. */
  context: (n: number, ...parts: Buffer[]) =>
    encode(0xa0 | n, Buffer.concat(parts)),
};

export function readDer(data: Buffer, at = 0): DerNode {
  const refuse = (): never => {
    throw new Error('Not DER');
  };
  if (at + 2 > data.length) refuse();
  const tag = data[at];
  let start = at + 2;
  let length = data[at + 1];
  if (length & 0x80) {
    const size = length & 0x7f;
    if (size === 0 || size > 4 || start + size > data.length) refuse();
    length = data.readUIntBE(start, size);
    start += size;
  }
  const end = start + length;
  if (end > data.length) refuse();
  const content = data.subarray(start, end);
  return {
    tag,
    raw: data.subarray(at, end),
    content,
    children: () => {
      const nodes: DerNode[] = [];
      for (let next = 0; next < content.length; ) {
        const node = readDer(content, next);
        nodes.push(node);
        next += node.raw.length;
      }
      return nodes;
    },
  };
}

export function readTime({ tag, content }: DerNode): Date {
  const text = content.toString('latin1');
  const full = tag === TAG.UTC_TIME ? `20${text}` : text;
  const [, year, month, day, hour, minute, second] =
    /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)Z$/.exec(full) ?? [];
  if (!year) throw new Error('Not a time');
  return new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}Z`);
}
