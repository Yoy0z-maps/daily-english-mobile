import { createClient } from 'npm:@supabase/supabase-js@2';

import {
  findAppleSubject,
  readAppleSignInConfig,
  revokeAppleAuthorization,
  type AppleRevokeStatus
} from '../_shared/auth/appleSignIn.ts';

const headers = {
  'Content-Type': 'application/json; charset=utf-8'
};

// Never log the authorization code, Apple tokens or the access token (CLAUDE.md).
const log = (event: string, fields: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ fn: 'delete-account', event, ...fields }));

// Already released apps send no body; deletion then works as before, without Apple revocation.
const readAppleAuthorizationCode = async (request: Request) => {
  try {
    const body = (await request.json()) as { apple_authorization_code?: unknown };
    const code = body?.apple_authorization_code;
    return typeof code === 'string' && code.length > 0 && code.length <= 1024 ? code : null;
  } catch {
    return null;
  }
};

type AppleRevokeOutcome = AppleRevokeStatus | 'not_apple' | 'no_code' | 'not_configured';

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }

  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const authorization = request.headers.get('Authorization');

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Supabase service configuration is missing' }), {
      status: 500,
      headers
    });
  }

  if (!authorization?.startsWith('Bearer ')) {
    return new Response(JSON.stringify({ error: 'Authentication is required' }), {
      status: 401,
      headers
    });
  }

  const accessToken = authorization.slice('Bearer '.length);
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
  const { data, error: userError } = await admin.auth.getUser(accessToken);

  if (userError || !data.user) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers
    });
  }

  // App Store 5.1.1(v): revoke Sign in with Apple before deleting the account (DEC-33). Revocation is
  // best effort: a failure is logged and the deletion still goes ahead, because the user's request to
  // delete the account must not depend on Apple's servers.
  const appleSubject = findAppleSubject(data.user.identities);
  const appleCode = await readAppleAuthorizationCode(request);
  let appleRevoke: AppleRevokeOutcome = 'not_apple';

  if (appleSubject) {
    const config = readAppleSignInConfig((name) => Deno.env.get(name));

    if (!appleCode) {
      appleRevoke = 'no_code';
    } else if (!config) {
      appleRevoke = 'not_configured';
    } else {
      try {
        const result = await revokeAppleAuthorization({
          authorizationCode: appleCode,
          expectedSubject: appleSubject,
          config,
          nowSeconds: Math.floor(Date.now() / 1000)
        });
        appleRevoke = result.status;
        if (result.httpStatus) {
          log('apple_revoke_http', { status: result.status, http_status: result.httpStatus });
        }
      } catch (error) {
        // e.g. an unreadable private key secret.
        appleRevoke = 'revoke_failed';
        log('apple_revoke_error', { message: error instanceof Error ? error.name : 'unknown' });
      }
    }

    log('apple_revoke', { outcome: appleRevoke });
  }

  const { error: deleteError } = await admin.auth.admin.deleteUser(data.user.id);

  if (deleteError) {
    console.error('Account deletion failed', deleteError);
    return new Response(JSON.stringify({ error: 'Account deletion failed' }), {
      status: 500,
      headers
    });
  }

  return new Response(JSON.stringify({ deleted: true, apple_revoke: appleRevoke }), { status: 200, headers });
});
