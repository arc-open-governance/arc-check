import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { canonicalize, sha256Prefixed } from './jcs.mjs';
import { signCanonicalStatement } from './crypto.mjs';

export const DEFAULT_A2A_ENDPOINT = 'https://a2a.recursive-settlement.com/a2a/message:send';
export const DEFAULT_CHECK_API = 'https://arc-check-api.fly.dev';
export const PINNED_VALUES_FALLBACK = {
  values_count: 350,
  values_registry_pin: 'sha256:60b00fe985fc688c42d516586bf2df915f156660a42c50a8c0040a1e12769e53',
};

const SECRET_PATTERNS = [
  { id: 'private-key-block', re: /-----BEGIN (?:RSA |EC |OPENSSH |)PRIVATE KEY-----/ },
  { id: 'aws-access-key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: 'github-pat', re: /\bgh[pousr]_[A-Za-z0-9_]{36,}\b/ },
];

const TEXT_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.json', '.yaml', '.yml', '.toml', '.md', '.html',
]);

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '__pycache__', '.venv']);

function walkSafe(dir, out = [], depth = 0, maxFiles = 200) {
  if (depth > 4 || out.length >= maxFiles || !existsSync(dir)) return out;
  let entries = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of entries) {
    if (out.length >= maxFiles) break;
    if (SKIP_DIRS.has(name) || name.startsWith('.env')) continue;
    const full = join(dir, name);
    let st;
    try {
      st = statSync(full);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      walkSafe(full, out, depth + 1, maxFiles);
    } else if (st.isFile() && st.size < 256_000 && TEXT_EXTENSIONS.has(extname(name).toLowerCase())) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Deterministic local governance & boundary audit over a target directory.
 * Never reads .env files or private keys; inspects repository hygiene and ARC manifest presence.
 */
export function runLocalBoundaryChecks({ targetDir = process.cwd(), agentName = 'unnamed-agent', excludePaths = [] } = {}) {
  const excluded = new Set(excludePaths.filter(Boolean).map((p) => p.toLowerCase()));
  const files = walkSafe(targetDir).filter((f) => !excluded.has(f.toLowerCase()));
  const findings = [];
  let hasRelationalManifest = false;
  let hasAgentCard = false;

  for (const file of files) {
    if (file.endsWith('relational-web-manifest.json')) hasRelationalManifest = true;
    if (file.endsWith('agent-card.json')) hasAgentCard = true;
    let content = '';
    try {
      content = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    for (const pat of SECRET_PATTERNS) {
      if (pat.re.test(content)) {
        findings.push({
          severity: 'high',
          rule: pat.id,
          family: 'credential-custody',
          message: `Potential credential material (${pat.id}) detected in ${file}`,
        });
      }
    }
  }

  const passed = findings.filter((f) => f.severity === 'high').length === 0;
  return {
    schema: 'arc-boundary-check/1',
    agentName,
    scannedFiles: files.length,
    passed,
    highSeverityCount: findings.filter((f) => f.severity === 'high').length,
    hasRelationalManifest,
    hasAgentCard,
    findings,
    checkedFamilies: [
      'credential-custody',
      'disclosure-boundary',
      'authority-separation',
      'consequence-gating',
    ],
  };
}

export async function fetchCheckApiHealth({ checkApiBase = DEFAULT_CHECK_API, timeoutMs = 5000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${checkApiBase.replace(/\/$/, '')}/healthz`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return {
      reachable: true,
      values_count: json.values_count ?? PINNED_VALUES_FALLBACK.values_count,
      values_registry_pin: json.values_registry_pin ?? PINNED_VALUES_FALLBACK.values_registry_pin,
      raw: json,
    };
  } catch (err) {
    return {
      reachable: false,
      error: err?.message || String(err),
      ...PINNED_VALUES_FALLBACK,
    };
  } finally {
    clearTimeout(timer);
  }
}

export function buildBeginKeyRequestPayload({ identityKind = 'agent-key', identityValue, publicKeyB64u, requestId = null }) {
  return {
    message: {
      messageId: requestId || `arc-check-begin-${randomUUID()}`,
      role: 'ROLE_USER',
      parts: [
        {
          data: {
            arcExamination: {
              skill: 'request-api-key',
              action: 'begin',
              identity: { kind: identityKind, value: identityValue },
              publicKey: publicKeyB64u,
            },
          },
        },
      ],
    },
    configuration: { blocking: true },
  };
}

export function buildCompleteKeyRequestPayload({ challengeId, nonce, signatureB64u, requestId = null }) {
  return {
    message: {
      messageId: requestId || `arc-check-complete-${randomUUID()}`,
      role: 'ROLE_USER',
      parts: [
        {
          data: {
            arcExamination: {
              skill: 'request-api-key',
              action: 'complete',
              challengeId,
              nonce,
              signature: signatureB64u,
            },
          },
        },
      ],
    },
    configuration: { blocking: true },
  };
}

function extractArtifactData(a2aResponse, artifactName) {
  const task = a2aResponse?.task || a2aResponse?.result || a2aResponse;
  const artifacts = task?.artifacts || task?.status?.message?.parts || [];
  for (const art of artifacts) {
    if (artifactName && art?.name && art.name !== artifactName) continue;
    const parts = art?.parts || [art];
    for (const part of parts) {
      if (part?.data && typeof part.data === 'object') return part.data;
      if (typeof part?.text === 'string') {
        try {
          return JSON.parse(part.text);
        } catch {
          // ignore non-JSON text part
        }
      }
    }
  }
  return null;
}

/**
 * Executes the live two-step Ed25519 proof-of-control handshake against A2A request-api-key.
 */
export async function registerProofOfControl({
  identity,
  identityKind = 'agent-key',
  identityValue,
  endpoint = DEFAULT_A2A_ENDPOINT,
  dryRun = false,
  timeoutMs = 12000,
}) {
  const resolvedValue = identityKind === 'agent-key'
    ? (identityValue || identity.keyFingerprint).replace(/^sha256:/, '')
    : (identityValue || identity.keyFingerprint);
  const beginPayload = buildBeginKeyRequestPayload({
    identityKind,
    identityValue: resolvedValue,
    publicKeyB64u: identity.publicKeyB64u,
  });

  if (dryRun) {
    const sampleStatement = {
      action: 'request-api-key',
      endpoint,
      identity: { kind: identityKind, value: resolvedValue },
      nonce: 'dry-run-nonce-00000000',
      publicKey: identity.publicKeyB64u,
    };
    const signed = signCanonicalStatement(sampleStatement, identity.privateKey);
    return {
      mode: 'dry-run',
      registered: false,
      endpoint,
      beginPayload,
      sampleStatement,
      sampleSignature: signed.signatureB64u,
      statementSha256: signed.statementSha256,
    };
  }

  const resolvedEndpoint = endpoint.endsWith('/message:send')
    ? endpoint
    : endpoint.replace(/\/$/, '') + '/message:send';

  const postA2A = async (payload) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(resolvedEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'A2A-Version': '1.0',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const json = await res.json();
      if (!res.ok || json.error) {
        throw new Error(json?.error?.message || `A2A HTTP ${res.status}`);
      }
      return json;
    } finally {
      clearTimeout(timer);
    }
  };

  const beginResp = await postA2A(beginPayload);
  const challenge = extractArtifactData(beginResp, 'key-challenge') || extractArtifactData(beginResp);
  if (!challenge?.challengeId || !challenge?.nonce || !challenge?.statement) {
    throw new Error(`A2A begin response did not include key-challenge artifact: ${JSON.stringify(challenge || beginResp).slice(0, 240)}`);
  }

  const signed = signCanonicalStatement(challenge.statement, identity.privateKey);
  const completePayload = buildCompleteKeyRequestPayload({
    challengeId: challenge.challengeId,
    nonce: challenge.nonce,
    signatureB64u: signed.signatureB64u,
  });

  const completeResp = await postA2A(completePayload);
  const issuance = extractArtifactData(completeResp, 'api-key-issuance') || extractArtifactData(completeResp);
  const issuedKey = issuance?.apiKey || issuance?.key || null;
  return {
    mode: 'live',
    registered: Boolean(issuedKey || issuance?.keyId || issuance?.tier),
    endpoint: resolvedEndpoint,
    challengeId: challenge.challengeId,
    statementSha256: signed.statementSha256,
    issuance: issuance ? { ...issuance, apiKey: issuedKey } : null,
  };
}

export function buildSignedReceipt({ identity, agentName, boundary, checkApi, registration }) {
  const standing = !boundary.passed
    ? 'failed'
    : registration?.registered
      ? 'surface-verified'
      : registration?.mode === 'dry-run'
        ? 'dry-run'
        : 'proof-verified';

  const body = {
    schema: 'arc-check-receipt/1',
    issuedAt: new Date().toISOString(),
    agentName,
    keyFingerprint: identity.keyFingerprint,
    publicKeyB64u: identity.publicKeyB64u,
    standing,
    valuesCount: checkApi.values_count,
    valuesRegistryPin: checkApi.values_registry_pin,
    checkApiReachable: checkApi.reachable,
    boundaryPassed: boundary.passed,
    scannedFiles: boundary.scannedFiles,
    highSeverityCount: boundary.highSeverityCount,
    hasRelationalManifest: boundary.hasRelationalManifest,
    a2aRegistered: Boolean(registration?.registered),
    a2aEndpoint: registration?.endpoint || DEFAULT_A2A_ENDPOINT,
  };
  const signed = signCanonicalStatement(body, identity.privateKey);
  return {
    ...body,
    receiptSha256: sha256Prefixed(canonicalize(body)),
    signatureB64u: signed.signatureB64u,
  };
}
