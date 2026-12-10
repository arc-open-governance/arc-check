import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { canonicalize, sha256Hex } from './jcs.mjs';

// DER SPKI prefix for Ed25519 raw 32-byte public key (RFC 8410)
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

export function toBase64Url(buf) {
  return Buffer.from(buf).toString('base64url');
}

export function fromBase64Url(str) {
  return Buffer.from(str, 'base64url');
}

export function extractRawPublicKey(publicKeyObject) {
  const spki = publicKeyObject.export({ type: 'spki', format: 'der' });
  if (spki.length !== 44 || !spki.subarray(0, 12).equals(ED25519_SPKI_PREFIX)) {
    throw new Error('Unexpected Ed25519 SPKI DER envelope');
  }
  return spki.subarray(12);
}

export function publicKeyFromRawBase64Url(rawB64u) {
  const raw = fromBase64Url(rawB64u);
  if (raw.length !== 32) {
    throw new Error(`Expected 32-byte Ed25519 public key, got ${raw.length}`);
  }
  const der = Buffer.concat([ED25519_SPKI_PREFIX, raw]);
  return createPublicKey({ key: der, format: 'der', type: 'spki' });
}

export function generateIdentity() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const rawPub = extractRawPublicKey(publicKey);
  const publicKeyB64u = toBase64Url(rawPub);
  const keyFingerprint = `sha256:${sha256Hex(rawPub)}`;
  const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString('utf8');
  return {
    schema: 'arc-agent-identity/1',
    algorithm: 'Ed25519',
    publicKeyB64u,
    keyFingerprint,
    createdAt: new Date().toISOString(),
    privateKey,
    publicKey,
    privatePem,
  };
}

export function loadOrCreateIdentity(identityPath) {
  if (identityPath && existsSync(identityPath)) {
    const raw = JSON.parse(readFileSync(identityPath, 'utf8'));
    const privateKey = createPrivateKey(raw.privatePem);
    const publicKey = createPublicKey(privateKey);
    const rawPub = extractRawPublicKey(publicKey);
    const publicKeyB64u = toBase64Url(rawPub);
    return {
      ...raw,
      publicKeyB64u,
      keyFingerprint: `sha256:${sha256Hex(rawPub)}`,
      privateKey,
      publicKey,
      reused: true,
    };
  }
  const identity = generateIdentity();
  if (identityPath) {
    mkdirSync(dirname(identityPath), { recursive: true });
    writeFileSync(
      identityPath,
      JSON.stringify(
        {
          schema: identity.schema,
          algorithm: identity.algorithm,
          publicKeyB64u: identity.publicKeyB64u,
          keyFingerprint: identity.keyFingerprint,
          createdAt: identity.createdAt,
          privatePem: identity.privatePem,
        },
        null,
        2
      ) + '\n',
      { mode: 0o600 }
    );
  }
  return { ...identity, reused: false };
}

export function signCanonicalStatement(statement, privateKey) {
  const canonicalBytes = Buffer.from(canonicalize(statement), 'utf8');
  const sig = sign(null, canonicalBytes, privateKey);
  return {
    canonicalJson: canonicalBytes.toString('utf8'),
    statementSha256: `sha256:${sha256Hex(canonicalBytes)}`,
    signatureB64u: toBase64Url(sig),
  };
}

export function verifyCanonicalStatement(statement, signatureB64u, publicKeyB64u) {
  const canonicalBytes = Buffer.from(canonicalize(statement), 'utf8');
  const pub = publicKeyFromRawBase64Url(publicKeyB64u);
  const sig = fromBase64Url(signatureB64u);
  return verify(null, canonicalBytes, pub, sig);
}
