import { KeyObject, randomBytes, sign, verify, X509Certificate } from 'crypto';
import { algorithm, OID, readCertificate, sha256 } from './certificate';
import { der, DerNode, readDer, readTime, TAG } from './der';

const CMS = {
  data: '1.2.840.113549.1.7.1',
  signedData: '1.2.840.113549.1.7.2',
  contentType: '1.2.840.113549.1.9.3',
  messageDigest: '1.2.840.113549.1.9.4',
  signingTime: '1.2.840.113549.1.9.5',
  signingCertificate: '1.2.840.113549.1.9.16.2.47',
  timestampInfo: '1.2.840.113549.1.9.16.1.4',
  timestampToken: '1.2.840.113549.1.9.16.2.14',
} as const;
/** Policies get their numbers from an authority. This one is for examples. */
const TIMESTAMP_POLICY = '2.999.1';

export interface Signer {
  key: KeyObject;
  certificate: Buffer;
  /** Certificates that vouch for it, sent along. */
  chain?: Buffer[];
}

interface SignInput {
  signer: Signer;
  /** SHA-256 of what is signed. The content itself stays where it is. */
  digest: Buffer;
  /** Kept inside the signature, for a timestamp. */
  inside?: { type: string; content: Buffer };
  at?: Date;
  /** Gets the signature and gives a timestamp over it. */
  stamp?: (signature: Buffer) => Buffer;
}

const attribute = (oid: string, value: Buffer) =>
  der.sequence(der.oid(oid), der.set(value));

/**
 * A signature as CMS SignedData (RFC 5652), the form PDF files hold. What the
 * key signs is a small list: the kind of content, its SHA-256, the time and the
 * certificate. So the document never has to leave the clinic to be signed.
 */
export function signDigest({ signer, digest, inside, at, stamp }: SignInput) {
  const type = inside?.type ?? CMS.data;
  const { serial, issuer } = readCertificate(signer.certificate);
  const attributes = [
    attribute(CMS.contentType, der.oid(type)),
    attribute(CMS.messageDigest, der.octets(digest)),
    ...(at ? [attribute(CMS.signingTime, der.shortTime(at))] : []),
    // Otherwise the certificate could be swapped for another with the same key
    attribute(
      CMS.signingCertificate,
      der.sequence(
        der.sequence(der.sequence(der.octets(sha256(signer.certificate)))),
      ),
    ),
  ];
  const signedList = der.set(...attributes);
  const signature = sign('sha256', signedList, signer.key);
  const info = der.sequence(
    der.integer(1),
    der.sequence(issuer, serial),
    algorithm(OID.sha256),
    // The same bytes with [0] in place of the tag of the set
    Buffer.concat([Buffer.from([0xa0]), signedList.subarray(1)]),
    algorithm(OID.rsa),
    der.octets(signature),
    ...(stamp
      ? [der.context(1, attribute(CMS.timestampToken, stamp(signature)))]
      : []),
  );
  return der.sequence(
    der.oid(CMS.signedData),
    der.context(
      0,
      der.sequence(
        der.integer(inside ? 3 : 1),
        der.set(algorithm(OID.sha256)),
        der.sequence(
          der.oid(type),
          ...(inside ? [der.context(0, der.octets(inside.content))] : []),
        ),
        der.context(0, signer.certificate, ...(signer.chain ?? [])),
        der.set(info),
      ),
    ),
  );
}

/** A timestamp (RFC 3161): somebody else says that this existed at that moment. */
export function makeTimestamp(signer: Signer, data: Buffer, at: Date): Buffer {
  const content = der.sequence(
    der.integer(1),
    der.oid(TIMESTAMP_POLICY),
    der.sequence(algorithm(OID.sha256), der.octets(sha256(data))),
    der.integer(Buffer.concat([Buffer.from([1]), randomBytes(8)])),
    der.time(at),
  );
  return signDigest({
    signer,
    digest: sha256(content),
    inside: { type: CMS.timestampInfo, content },
  });
}

// ── Reading ──────────────────────────────────────────────────────────────

const only = (nodes: DerNode[], tag: number) => {
  const found = nodes.find((node) => node.tag === tag);
  if (!found) throw new Error('Not a signature');
  return found;
};

/** The value of an attribute in a [0] or [1] list. */
function valueOf(list: DerNode | undefined, oid: string): DerNode | undefined {
  const name = der.oid(oid);
  const found = list
    ?.children()
    .map((node) => node.children())
    .find(([key]) => key.raw.equals(name));
  return found?.[1].children()[0];
}

function parse(signature: Buffer) {
  const [type, wrapped] = readDer(signature).children();
  if (!type.raw.equals(der.oid(CMS.signedData))) {
    throw new Error('Not a signature');
  }
  const parts = wrapped.children()[0].children();
  const [, inside] = parts[2].children();
  const certificates = only(parts, 0xa0).children();
  const info = only(parts.slice(3), TAG.SET).children()[0].children();
  const [issuer, serial] = info[1].children();
  const signed = only(info, 0xa0);
  const certificate = certificates.find(({ raw }) => {
    const one = readCertificate(raw);
    return one.issuer.equals(issuer.raw) && one.serial.equals(serial.raw);
  });
  if (!certificate) throw new Error('The certificate is missing');
  return {
    inside: inside?.children()[0].content,
    certificate: certificate.raw,
    signed,
    signature: only(info, TAG.OCTETS).content,
    unsigned: info.find(({ tag }) => tag === 0xa1),
  };
}

function isRight(
  { signed, signature, certificate }: ReturnType<typeof parse>,
  digest: Buffer,
): boolean {
  const written = valueOf(signed, CMS.messageDigest)?.content;
  const list = Buffer.concat([Buffer.from([TAG.SET]), signed.raw.subarray(1)]);
  const { publicKey } = new X509Certificate(certificate);
  return (
    !!written?.equals(digest) && verify('sha256', list, publicKey, signature)
  );
}

export interface CheckedSignature {
  /** Nothing was changed since it was signed. */
  isIntact: boolean;
  signerName: string;
  /** SHA-256 of the certificate, to compare it with those the clinic knows. */
  certificate: string;
  /** What the signer says. */
  signedAt: Date | null;
  /** What the timestamp says. Null without a timestamp that is right. */
  stampedAt: Date | null;
}

export function checkSignature(
  signature: Buffer,
  digest: Buffer,
): CheckedSignature {
  const found = parse(signature);
  const time = valueOf(found.signed, CMS.signingTime);
  const { subject } = new X509Certificate(found.certificate);
  return {
    isIntact: isRight(found, digest),
    signerName: /^CN=(.*)$/m.exec(subject)?.[1] ?? subject,
    certificate: sha256(found.certificate).toString('hex'),
    signedAt: time ? readTime(time) : null,
    stampedAt: stampedAt(
      valueOf(found.unsigned, CMS.timestampToken)?.raw,
      found.signature,
    ),
  };
}

function stampedAt(token: Buffer | undefined, data: Buffer): Date | null {
  if (!token) return null;
  const stamp = parse(token);
  if (!stamp.inside || !isRight(stamp, sha256(stamp.inside))) return null;
  const info = readDer(stamp.inside).children();
  const [, about] = info[2].children();
  return about.content.equals(sha256(data))
    ? readTime(only(info, TAG.TIME))
    : null;
}
