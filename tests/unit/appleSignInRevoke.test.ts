/**
 * @jest-environment node
 */
import {
  APPLE_REVOKE_URL,
  APPLE_TOKEN_URL,
  createAppleClientSecret,
  findAppleSubject,
  readAppleSignInConfig,
  readJwtSubject,
  revokeAppleAuthorization,
  type AppleSignInConfig
} from '../../supabase/functions/_shared/auth/appleSignIn';

const subtle = globalThis.crypto.subtle;
const NOW = 1_766_000_000;

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64Url = (value: string) =>
  Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4)), (c) =>
    c.charCodeAt(0)
  );
const decodeSegment = (segment: string) => JSON.parse(new TextDecoder().decode(fromBase64Url(segment)));
const fakeIdToken = (claims: Record<string, unknown>) =>
  `e30.${toBase64(new TextEncoder().encode(JSON.stringify(claims))).replace(/=+$/, '')}.sig`;

const setup = async (pemStyle: 'lines' | 'escaped' = 'lines') => {
  const pair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pkcs8 = toBase64(new Uint8Array(await subtle.exportKey('pkcs8', pair.privateKey)));
  const body = pkcs8.match(/.{1,64}/g)!.join(pemStyle === 'lines' ? '\n' : '\\n');
  const newline = pemStyle === 'lines' ? '\n' : '\\n';
  const config: AppleSignInConfig = {
    teamId: 'TEAM123456',
    keyId: 'KEY1234567',
    clientId: 'com.dailyenglish.sentences',
    privateKey: `-----BEGIN PRIVATE KEY-----${newline}${body}${newline}-----END PRIVATE KEY-----`
  };
  return { config, publicKey: pair.publicKey };
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const formOf = (init: RequestInit | undefined) => Object.fromEntries(new URLSearchParams(String(init?.body)));

describe('Apple client secret', () => {
  it.each(['lines', 'escaped'] as const)('signs an ES256 JWT Apple can verify (%s PEM)', async (pemStyle) => {
    const { config, publicKey } = await setup(pemStyle);
    const secret = await createAppleClientSecret(config, NOW);
    const [header, payload, signature] = secret.split('.');

    expect(decodeSegment(header)).toEqual({ alg: 'ES256', kid: 'KEY1234567' });
    expect(decodeSegment(payload)).toEqual({
      iss: 'TEAM123456',
      iat: NOW,
      exp: NOW + 300,
      aud: 'https://appleid.apple.com',
      sub: 'com.dailyenglish.sentences'
    });
    await expect(
      subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        publicKey,
        fromBase64Url(signature),
        new TextEncoder().encode(`${header}.${payload}`)
      )
    ).resolves.toBe(true);
  });
});

describe('Apple token revocation', () => {
  it('exchanges the code, checks the Apple user and revokes the refresh token', async () => {
    const { config } = await setup();
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ refresh_token: 'refresh', access_token: 'access', id_token: fakeIdToken({ sub: 'apple-user' }) })
      )
      .mockResolvedValueOnce(new Response(null, { status: 200 }));

    await expect(
      revokeAppleAuthorization({
        authorizationCode: 'code',
        expectedSubject: 'apple-user',
        config,
        nowSeconds: NOW,
        fetchImpl
      })
    ).resolves.toEqual({ status: 'revoked' });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls[0][0]).toBe(APPLE_TOKEN_URL);
    expect(formOf(fetchImpl.mock.calls[0][1])).toMatchObject({
      client_id: 'com.dailyenglish.sentences',
      code: 'code',
      grant_type: 'authorization_code'
    });
    expect(fetchImpl.mock.calls[1][0]).toBe(APPLE_REVOKE_URL);
    expect(formOf(fetchImpl.mock.calls[1][1])).toMatchObject({
      client_id: 'com.dailyenglish.sentences',
      token: 'refresh',
      token_type_hint: 'refresh_token'
    });
    expect(formOf(fetchImpl.mock.calls[1][1]).client_secret).toBe(formOf(fetchImpl.mock.calls[0][1]).client_secret);
  });

  it('does not revoke when the device Apple ID is a different user', async () => {
    const { config } = await setup();
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse({ refresh_token: 'refresh', id_token: fakeIdToken({ sub: 'someone-else' }) }));

    await expect(
      revokeAppleAuthorization({ authorizationCode: 'code', expectedSubject: 'apple-user', config, nowSeconds: NOW, fetchImpl })
    ).resolves.toEqual({ status: 'subject_mismatch' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('reports a rejected or unreachable token exchange without retrying', async () => {
    const { config } = await setup();
    const rejected = jest.fn().mockResolvedValueOnce(jsonResponse({ error: 'invalid_grant' }, 400));
    const offline = jest.fn().mockRejectedValueOnce(new TypeError('network'));

    await expect(
      revokeAppleAuthorization({ authorizationCode: 'used', expectedSubject: 'apple-user', config, nowSeconds: NOW, fetchImpl: rejected })
    ).resolves.toEqual({ status: 'exchange_failed', httpStatus: 400 });
    await expect(
      revokeAppleAuthorization({ authorizationCode: 'code', expectedSubject: 'apple-user', config, nowSeconds: NOW, fetchImpl: offline })
    ).resolves.toEqual({ status: 'exchange_failed' });
    expect(rejected).toHaveBeenCalledTimes(1);
    expect(offline).toHaveBeenCalledTimes(1);
  });

  it('reports a failed revoke call', async () => {
    const { config } = await setup();
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: 'access', id_token: fakeIdToken({ sub: 'apple-user' }) }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));

    await expect(
      revokeAppleAuthorization({ authorizationCode: 'code', expectedSubject: 'apple-user', config, nowSeconds: NOW, fetchImpl })
    ).resolves.toEqual({ status: 'revoke_failed', httpStatus: 503 });
    expect(formOf(fetchImpl.mock.calls[1][1])).toMatchObject({ token: 'access', token_type_hint: 'access_token' });
  });
});

describe('Apple configuration and identities', () => {
  it('needs every secret before revoking', () => {
    const env: Record<string, string> = {
      APPLE_SIGN_IN_TEAM_ID: 'TEAM123456',
      APPLE_SIGN_IN_KEY_ID: 'KEY1234567',
      APPLE_SIGN_IN_CLIENT_ID: 'com.dailyenglish.sentences',
      APPLE_SIGN_IN_PRIVATE_KEY: 'pem'
    };
    expect(readAppleSignInConfig((name) => env[name])).toEqual({
      teamId: 'TEAM123456',
      keyId: 'KEY1234567',
      clientId: 'com.dailyenglish.sentences',
      privateKey: 'pem'
    });
    expect(readAppleSignInConfig((name) => (name === 'APPLE_SIGN_IN_KEY_ID' ? ' ' : env[name]))).toBeNull();
  });

  it('finds the Apple user id of the account', () => {
    expect(
      findAppleSubject([
        { provider: 'kakao', id: '42', identity_data: { sub: '42' } },
        { provider: 'apple', id: 'fallback', identity_data: { sub: 'apple-user' } }
      ])
    ).toBe('apple-user');
    expect(findAppleSubject([{ provider: 'apple', id: 'apple-user', identity_data: null }])).toBe('apple-user');
    expect(findAppleSubject([{ provider: 'google', id: 'g' }])).toBeNull();
    expect(findAppleSubject(undefined)).toBeNull();
  });

  it('reads the subject of a token and ignores malformed ones', () => {
    expect(readJwtSubject(fakeIdToken({ sub: 'apple-user' }))).toBe('apple-user');
    expect(readJwtSubject('not-a-jwt')).toBeNull();
    expect(readJwtSubject(fakeIdToken({ sub: '' }))).toBeNull();
    expect(readJwtSubject(undefined)).toBeNull();
  });
});
