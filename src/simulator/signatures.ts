import { createPrivateKey, generateKeyPairSync } from 'crypto';
import { makeCertificate } from '../common/crypto/certificate';
import {
  makeTimestamp,
  signDigest,
  type Signer,
} from '../common/crypto/signed-data';
import { KeyPair, refuse, State } from './state';

/** Everybody who opens the certificate reads what it is worth. */
const ORGANIZATION = 'Seedwell simulator, no legal value';
const YEARS = 365;

function newPair(
  name: string,
  organization: string,
  use: 'AUTHORITY' | 'SIGNATURE' | 'TIMESTAMP',
  authority?: Signer,
): KeyPair {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
    certificate: makeCertificate({
      name,
      organization,
      publicKey,
      use,
      days: use === 'SIGNATURE' ? 3 * YEARS : 10 * YEARS,
      ...(authority ? { issuer: authority } : { ownKey: privateKey }),
    }).toString('base64'),
  };
}

const signerOf = ({ key, certificate }: KeyPair, chain?: Buffer[]): Signer => ({
  key: createPrivateKey(key),
  certificate: Buffer.from(certificate, 'base64'),
  chain,
});

/** Stands for a company that keeps the keys of the doctors and signs for them. */
export function sign(
  state: State,
  body: {
    signer?: { id?: string; name?: string; organization?: string };
    digest?: string;
  },
): object {
  const { signer, digest } = body;
  if (!signer?.id || !signer.name || !/^[0-9a-f]{64}$/.test(digest ?? '')) {
    return refuse('Signer or digest is missing');
  }
  state.authority ??= newPair(
    'Simulated certificate authority',
    ORGANIZATION,
    'AUTHORITY',
  );
  const authority = signerOf(state.authority);
  const chain = [authority.certificate];
  state.clock ??= newPair(
    'Simulated timestamp',
    ORGANIZATION,
    'TIMESTAMP',
    authority,
  );
  // A new name needs a new certificate
  const owner = `${signer.id}:${signer.name}`;
  state.signers[owner] ??= newPair(
    signer.name,
    ORGANIZATION,
    'SIGNATURE',
    authority,
  );
  const clock = signerOf(state.clock, chain);
  const at = new Date();
  const signature = signDigest({
    signer: signerOf(state.signers[owner], chain),
    digest: Buffer.from(digest!, 'hex'),
    at,
    stamp: (bytes) => makeTimestamp(clock, bytes, at),
  });
  return { signature: signature.toString('base64') };
}
