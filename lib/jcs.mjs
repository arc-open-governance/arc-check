import { createHash } from 'node:crypto';

/**
 * RFC 8785 JSON Canonicalization Scheme (JCS) serializer.
 * Produces deterministic canonical JSON bytes for Ed25519 signing and SHA-256 receipts.
 */
export function canonicalize(value) {
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'boolean') return value ? 'true' : 'false';
  if (t === 'number') {
    if (!Number.isFinite(value)) {
      throw new TypeError('RFC 8785 JCS forbids non-finite numbers (NaN/Infinity)');
    }
    if (Object.is(value, -0)) return '0';
    return JSON.stringify(value);
  }
  if (t === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    const items = value.map((item) => (item === undefined ? 'null' : canonicalize(item)));
    return '[' + items.join(',') + ']';
  }
  if (t === 'object') {
    // RFC 8785 §3.2.3: sort property names by UTF-16 code units (JS default string comparison).
    const keys = Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const pairs = keys.map((k) => JSON.stringify(k) + ':' + canonicalize(value[k]));
    return '{' + pairs.join(',') + '}';
  }
  throw new TypeError(`Unsupported JCS value type: ${t}`);
}

export function sha256Hex(input) {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return createHash('sha256').update(buf).digest('hex');
}

export function sha256Prefixed(input) {
  return `sha256:${sha256Hex(input)}`;
}
