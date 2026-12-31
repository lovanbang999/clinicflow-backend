import { createHash, KeyObject, randomBytes, sign } from 'crypto';
import { der, readDer } from './der';

export const OID = {
  sha256: '2.16.840.1.101.3.4.2.1',
  sha256WithRsa: '1.2.840.113549.1.1.11',
  rsa: '1.2.840.113549.1.1.1',
  commonName: '2.5.4.3',
  organization: '2.5.4.10',
  basicConstraints: '2.5.29.19',
  keyUsage: '2.5.29.15',
  extendedKeyUsage: '2.5.29.37',
  timeStamping: '1.3.6.1.5.5.7.3.8',
} as const;

const DAY = 86_400_000;

export const sha256 = (data: Buffer) =>
  createHash('sha256').update(data).digest();

/** RSA has no parameters, but they have to be written down as nothing. */
export const algorithm = (oid: string) =>
  der.sequence(der.oid(oid), der.null());

export interface CertificateInput {
  name: string;
  organization: string;
  publicKey: KeyObject;
  /** Who vouches for it. Nobody: it vouches for itself. */
  issuer?: { certificate: Buffer; key: KeyObject };
  /** Needed when it vouches for itself. */
  ownKey?: KeyObject;
  use: 'AUTHORITY' | 'SIGNATURE' | 'TIMESTAMP';
  days: number;
}

const nameOf = (name: string, organization: string) =>
  der.sequence(
    der.set(der.sequence(der.oid(OID.organization), der.text(organization))),
    der.set(der.sequence(der.oid(OID.commonName), der.text(name))),
  );

const extension = (oid: string, value: Buffer) =>
  der.sequence(der.oid(oid), der.boolean(true), der.octets(value));

/** The fields of a certificate that a signature refers to. */
export function readCertificate(certificate: Buffer) {
  const fields = readDer(certificate).children()[0].children();
  // [0] is the version
  const [, serial, , issuer, validity, subject] = fields;
  return {
    serial: serial.raw,
    issuer: issuer.raw,
    subject: subject.raw,
    validity,
  };
}

/** An X.509 certificate (RFC 5280) made here. Only software that is told to will trust it. */
export function makeCertificate(input: CertificateInput): Buffer {
  const { issuer, use } = input;
  const key = issuer?.key ?? input.ownKey;
  if (!key) throw new Error('Somebody has to sign the certificate');
  const subject = nameOf(input.name, input.organization);
  const now = Date.now();
  const isAuthority = use === 'AUTHORITY';
  // Bits from the left: 0 signs documents, 1 cannot be denied, 5 signs certificates
  const usage = isAuthority
    ? der.bits(Buffer.from([0b0000_0100]), 2)
    : der.bits(Buffer.from([0b1100_0000]), 6);
  const serial = randomBytes(12);
  serial[0] = (serial[0] & 0x7f) | 0x40;
  const body = der.sequence(
    der.context(0, der.integer(2)),
    der.integer(serial),
    algorithm(OID.sha256WithRsa),
    issuer ? readCertificate(issuer.certificate).subject : subject,
    der.sequence(
      der.shortTime(new Date(now - DAY)),
      der.shortTime(new Date(now + input.days * DAY)),
    ),
    subject,
    input.publicKey.export({ type: 'spki', format: 'der' }),
    der.context(
      3,
      der.sequence(
        extension(
          OID.basicConstraints,
          isAuthority ? der.sequence(der.boolean(true)) : der.sequence(),
        ),
        extension(OID.keyUsage, usage),
        ...(use === 'TIMESTAMP'
          ? [
              extension(
                OID.extendedKeyUsage,
                der.sequence(der.oid(OID.timeStamping)),
              ),
            ]
          : []),
      ),
    ),
  );
  return der.sequence(
    body,
    algorithm(OID.sha256WithRsa),
    der.bits(sign('sha256', body, key)),
  );
}
