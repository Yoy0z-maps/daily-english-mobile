// AdMob rewarded ad server-side verification (SSV) signature check.
// https://developers.google.com/admob/android/ssv : the signed message is the raw query string up to
// (not including) "&signature="; `signature` (web-safe base64, DER ECDSA P-256/SHA-256) and `key_id`
// are always the last two parameters.

export const ADMOB_VERIFIER_KEYS_URL = 'https://www.gstatic.com/admob/reward/verifier-keys.json';

export type SsvQueryParts = {
  message: string;
  signature: Uint8Array;
  keyId: string;
};

const decodeWebSafeBase64 = (value: string) => {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
};

export const splitSsvQuery = (rawQuery: string): SsvQueryParts | null => {
  const query = rawQuery.startsWith('?') ? rawQuery.slice(1) : rawQuery;
  const signatureIndex = query.indexOf('&signature=');
  if (signatureIndex <= 0) {
    return null;
  }

  const tail = new URLSearchParams(query.slice(signatureIndex + 1));
  const signature = tail.get('signature');
  const keyId = tail.get('key_id');
  if (!signature || !keyId || !/^\d{1,20}$/.test(keyId)) {
    return null;
  }

  try {
    return { message: query.slice(0, signatureIndex), signature: decodeWebSafeBase64(signature), keyId };
  } catch {
    return null;
  }
};

// DER SEQUENCE { INTEGER r, INTEGER s } → 64-byte r||s, the format WebCrypto expects.
// Return type inferred on purpose: Deno's TS and the app's newer TS type Uint8Array differently.
export const derToP1363 = (der: Uint8Array, size = 32) => {
  let offset = 0;
  const readLength = () => {
    let length = der[offset++];
    if (length & 0x80) {
      const count = length & 0x7f;
      if (count < 1 || count > 2) return -1;
      length = 0;
      for (let index = 0; index < count; index += 1) {
        length = (length << 8) | der[offset++];
      }
    }
    return length;
  };

  if (der[offset++] !== 0x30) return null;
  const sequenceLength = readLength();
  if (sequenceLength < 0 || offset + sequenceLength !== der.length) return null;

  const output = new Uint8Array(size * 2);
  for (let part = 0; part < 2; part += 1) {
    if (der[offset++] !== 0x02) return null;
    const length = readLength();
    if (length <= 0 || offset + length > der.length) return null;
    let integer = der.subarray(offset, offset + length);
    offset += length;
    while (integer.length > size && integer[0] === 0) {
      integer = integer.subarray(1);
    }
    if (integer.length > size) return null;
    output.set(integer, part * size + (size - integer.length));
  }

  return offset === der.length ? output : null;
};

export type VerifierKeyLoader = (keyId: string, forceRefresh: boolean) => Promise<CryptoKey | null>;

export const importVerifierKey = (base64Spki: string, subtle: SubtleCrypto = crypto.subtle) =>
  subtle.importKey('spki', decodeWebSafeBase64(base64Spki), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);

// Module-level cache: AdMob rotates keys rarely; an unknown key_id forces one refetch.
let cachedKeys: { fetchedAt: number; keys: Map<string, CryptoKey> } | null = null;
const KEY_CACHE_MS = 12 * 60 * 60 * 1000;

export const createGstaticKeyLoader =
  (fetchImpl: typeof fetch = fetch): VerifierKeyLoader =>
  async (keyId, forceRefresh) => {
    if (!cachedKeys || forceRefresh || Date.now() - cachedKeys.fetchedAt > KEY_CACHE_MS) {
      const response = await fetchImpl(ADMOB_VERIFIER_KEYS_URL);
      if (!response.ok) {
        throw new Error(`verifier keys HTTP ${response.status}`);
      }
      const body = (await response.json()) as { keys?: Array<{ keyId?: number | string; base64?: string }> };
      const keys = new Map<string, CryptoKey>();
      for (const entry of body.keys ?? []) {
        if (entry.keyId != null && typeof entry.base64 === 'string') {
          keys.set(String(entry.keyId), await importVerifierKey(entry.base64));
        }
      }
      cachedKeys = { fetchedAt: Date.now(), keys };
    }
    return cachedKeys.keys.get(keyId) ?? null;
  };

export type SsvVerification = { ok: true } | { ok: false; reason: 'malformed' | 'unknown_key' | 'bad_signature' };

export const verifySsvQuery = async (
  rawQuery: string,
  loadKey: VerifierKeyLoader,
  subtle: SubtleCrypto = crypto.subtle
): Promise<SsvVerification> => {
  const parts = splitSsvQuery(rawQuery);
  if (!parts) {
    return { ok: false, reason: 'malformed' };
  }

  const signature = derToP1363(parts.signature);
  if (!signature) {
    return { ok: false, reason: 'malformed' };
  }

  const key = (await loadKey(parts.keyId, false)) ?? (await loadKey(parts.keyId, true));
  if (!key) {
    return { ok: false, reason: 'unknown_key' };
  }

  const valid = await subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    signature,
    new TextEncoder().encode(parts.message)
  );

  return valid ? { ok: true } : { ok: false, reason: 'bad_signature' };
};

// Ad unit IDs may be configured in full ("ca-app-pub-…/2468840418") or as the numeric part that
// SSV sends in `ad_unit`.
export const parseAdUnitIds = (value: string | null | undefined) =>
  new Set(
    (value ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => item.slice(item.lastIndexOf('/') + 1))
  );

export const isAllowedAdUnit = (adUnit: string | null, allowed: Set<string>) =>
  adUnit !== null && allowed.has(adUnit.slice(adUnit.lastIndexOf('/') + 1));
