// Sign in with Apple token revocation for account deletion (App Store Review Guideline 5.1.1(v), DEC-33).
// https://developer.apple.com/documentation/sign_in_with_apple/revoke_tokens
//
// The app sends a fresh authorization code (single use, valid 5 minutes) when the user deletes the
// account, so no Apple token is ever stored. The code is exchanged for tokens, the Apple user in the
// returned id_token is checked against the account being deleted, and the refresh token is revoked.
// Pure module (no Deno APIs) so Jest can test it like _shared/admob/ssv.ts.

export const APPLE_TOKEN_URL = 'https://appleid.apple.com/auth/token';
export const APPLE_REVOKE_URL = 'https://appleid.apple.com/auth/revoke';
const APPLE_AUDIENCE = 'https://appleid.apple.com';
const CLIENT_SECRET_LIFETIME_SECONDS = 300;
const REQUEST_TIMEOUT_MS = 10_000;

export type AppleSignInConfig = {
  teamId: string;
  keyId: string;
  clientId: string;
  privateKey: string;
};

export type AppleRevokeStatus = 'revoked' | 'exchange_failed' | 'subject_mismatch' | 'revoke_failed';

/** Null when any value is missing: deletion then goes on without revocation (logged by the caller). */
export const readAppleSignInConfig = (getEnv: (name: string) => string | undefined): AppleSignInConfig | null => {
  const teamId = getEnv('APPLE_SIGN_IN_TEAM_ID')?.trim();
  const keyId = getEnv('APPLE_SIGN_IN_KEY_ID')?.trim();
  const clientId = getEnv('APPLE_SIGN_IN_CLIENT_ID')?.trim();
  const privateKey = getEnv('APPLE_SIGN_IN_PRIVATE_KEY')?.trim();

  if (!teamId || !keyId || !clientId || !privateKey) {
    return null;
  }

  return { teamId, keyId, clientId, privateKey };
};

const toBase64Url = (bytes: Uint8Array) => {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const fromBase64Url = (value: string) => {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized + '='.repeat((4 - (normalized.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
};

const encodeJsonSegment = (value: unknown) => toBase64Url(new TextEncoder().encode(JSON.stringify(value)));

// Accepts the .p8 file as is, or pasted into a secret with literal "\n" instead of line breaks.
export const pemToPkcs8 = (pem: string) =>
  fromBase64Url(
    pem
      .replace(/\\n/g, '\n')
      .replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '')
      .replace(/\s+/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
  );

/** ES256 JWT that Apple accepts as client_secret. WebCrypto ECDSA signatures are already r||s (JWS form). */
export const createAppleClientSecret = async (
  config: AppleSignInConfig,
  nowSeconds: number,
  subtle: SubtleCrypto = crypto.subtle
) => {
  const key = await subtle.importKey(
    'pkcs8',
    pemToPkcs8(config.privateKey),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );
  const signingInput = `${encodeJsonSegment({ alg: 'ES256', kid: config.keyId })}.${encodeJsonSegment({
    iss: config.teamId,
    iat: nowSeconds,
    exp: nowSeconds + CLIENT_SECRET_LIFETIME_SECONDS,
    aud: APPLE_AUDIENCE,
    sub: config.clientId
  })}`;
  const signature = new Uint8Array(
    await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(signingInput))
  );

  return `${signingInput}.${toBase64Url(signature)}`;
};

// The id_token comes straight from Apple's token endpoint over TLS in answer to our signed request,
// so only its payload is read here.
export const readJwtSubject = (token: string | undefined) => {
  const payload = token?.split('.')[1];
  if (!payload) {
    return null;
  }

  try {
    const claims = JSON.parse(new TextDecoder().decode(fromBase64Url(payload))) as { sub?: unknown };
    return typeof claims.sub === 'string' && claims.sub !== '' ? claims.sub : null;
  } catch {
    return null;
  }
};

const postForm = (fetchImpl: typeof fetch, url: string, form: Record<string, string>) =>
  fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });

export type AppleRevokeRequest = {
  authorizationCode: string;
  /** Apple user id (`sub`) of the account being deleted, from its Supabase apple identity. */
  expectedSubject: string;
  config: AppleSignInConfig;
  nowSeconds: number;
  fetchImpl?: typeof fetch;
  subtle?: SubtleCrypto;
};

export type AppleRevokeResult = { status: AppleRevokeStatus; httpStatus?: number };

// No automatic retry: the authorization code is single use (CLAUDE.md, external calls).
export const revokeAppleAuthorization = async ({
  authorizationCode,
  expectedSubject,
  config,
  nowSeconds,
  fetchImpl = fetch,
  subtle = crypto.subtle
}: AppleRevokeRequest): Promise<AppleRevokeResult> => {
  const clientSecret = await createAppleClientSecret(config, nowSeconds, subtle);
  let tokens: { refresh_token?: string; access_token?: string; id_token?: string };

  try {
    const response = await postForm(fetchImpl, APPLE_TOKEN_URL, {
      client_id: config.clientId,
      client_secret: clientSecret,
      code: authorizationCode,
      grant_type: 'authorization_code'
    });
    if (!response.ok) {
      return { status: 'exchange_failed', httpStatus: response.status };
    }
    tokens = (await response.json()) as typeof tokens;
  } catch {
    return { status: 'exchange_failed' };
  }

  // A different Apple ID on the device would otherwise revoke someone else's link to this app.
  if (readJwtSubject(tokens.id_token) !== expectedSubject) {
    return { status: 'subject_mismatch' };
  }

  const token = tokens.refresh_token ?? tokens.access_token;
  if (!token) {
    return { status: 'exchange_failed' };
  }

  try {
    const response = await postForm(fetchImpl, APPLE_REVOKE_URL, {
      client_id: config.clientId,
      client_secret: clientSecret,
      token,
      token_type_hint: tokens.refresh_token ? 'refresh_token' : 'access_token'
    });
    return response.ok ? { status: 'revoked' } : { status: 'revoke_failed', httpStatus: response.status };
  } catch {
    return { status: 'revoke_failed' };
  }
};

type IdentityLike = { provider?: string; id?: string; identity_data?: Record<string, unknown> | null };

/** Apple user id of the account, or null when it has no Apple identity. */
export const findAppleSubject = (identities: IdentityLike[] | null | undefined) => {
  const identity = identities?.find((item) => item.provider === 'apple');
  if (!identity) {
    return null;
  }

  const sub = identity.identity_data?.sub;
  if (typeof sub === 'string' && sub !== '') {
    return sub;
  }

  return identity.id ? identity.id : null;
};
