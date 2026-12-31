import { execFileSync } from 'child_process';
import { generateKeyPairSync } from 'crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { makeCertificate, sha256 } from './certificate';
import { der, readDer } from './der';
import { checkSignature, makeTimestamp, signDigest } from './signed-data';

const pair = () => generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = (certificate: Buffer) =>
  `-----BEGIN CERTIFICATE-----\n${certificate.toString('base64').replace(/.{64}/g, '$&\n')}\n-----END CERTIFICATE-----\n`;

describe('signatures', () => {
  const root = pair();
  const authority = makeCertificate({
    name: 'Test authority',
    organization: 'Test',
    publicKey: root.publicKey,
    ownKey: root.privateKey,
    use: 'AUTHORITY',
    days: 10,
  });
  const issuer = { certificate: authority, key: root.privateKey };
  const signerOf = (name: string, use: 'SIGNATURE' | 'TIMESTAMP') => {
    const { publicKey, privateKey } = pair();
    return {
      key: privateKey,
      certificate: makeCertificate({
        name,
        organization: 'Test',
        publicKey,
        issuer,
        use,
        days: 5,
      }),
      chain: [authority],
    };
  };
  const doctor = signerOf('BS. Nguyễn Văn Thử', 'SIGNATURE');
  const clock = signerOf('Test clock', 'TIMESTAMP');
  const content = Buffer.from('What the doctor signed');
  const at = new Date('2027-01-02T03:04:05Z');
  const signature = signDigest({
    signer: doctor,
    digest: sha256(content),
    at,
    stamp: (bytes) => makeTimestamp(clock, bytes, at),
  });

  it('tells who signed, when, and that nothing changed', () => {
    expect(checkSignature(signature, sha256(content))).toEqual({
      isIntact: true,
      signerName: 'BS. Nguyễn Văn Thử',
      certificate: sha256(doctor.certificate).toString('hex'),
      signedAt: at,
      stampedAt: at,
    });
  });

  it('notices other content, and a signature that was changed', () => {
    const other = checkSignature(signature, sha256(Buffer.from('Other')));
    expect(other.isIntact).toBe(false);

    const time = Buffer.from('270102030405Z');
    const forged = Buffer.from(signature);
    forged.write('250102030405Z', forged.indexOf(time));
    expect(checkSignature(forged, sha256(content)).isIntact).toBe(false);
  });

  it('does not believe a timestamp over something else', () => {
    const moved = signDigest({
      signer: doctor,
      digest: sha256(content),
      stamp: () => makeTimestamp(clock, Buffer.from('Other'), at),
    });
    expect(checkSignature(moved, sha256(content))).toMatchObject({
      isIntact: true,
      stampedAt: null,
    });
  });

  it('is understood by OpenSSL', () => {
    const dir = mkdtempSync(join(tmpdir(), 'signature-'));
    const file = (name: string, data: Buffer | string) => {
      writeFileSync(join(dir, name), data);
      return join(dir, name);
    };
    const run = (...args: string[]) =>
      execFileSync('openssl', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    try {
      const ca = file('ca.pem', pem(authority));
      const data = file('data', content);
      const signed = file('signed', signature);
      run('verify', '-CAfile', ca, file('doctor.pem', pem(doctor.certificate)));
      const check = ['cms', '-verify', '-inform', 'DER', '-binary'];
      const rest = ['-CAfile', ca, '-purpose', 'any'];
      const read = run(...check, '-in', signed, '-content', data, ...rest);
      expect(read.toString()).toBe(content.toString());
      const token = file('token', makeTimestamp(clock, content, at));
      run(
        ...['ts', '-verify', '-token_in', '-in', token],
        ...['-data', data, '-CAfile', ca],
      );
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});

describe('DER', () => {
  it.each([0, 127, 128, 255, 256, 70_000])('writes and reads %i', (value) => {
    const { content } = readDer(der.integer(value));
    expect(parseInt(content.toString('hex'), 16)).toBe(value);
  });

  it('reads long content, and refuses what is cut off', () => {
    const long = der.octets(Buffer.alloc(70_000, 7));
    expect(readDer(long).content).toHaveLength(70_000);
    expect(() => readDer(long.subarray(0, 100))).toThrow('Not DER');
  });
});
