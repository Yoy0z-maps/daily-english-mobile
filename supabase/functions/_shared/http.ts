import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

export const jsonHeaders = {
  'Content-Type': 'application/json; charset=utf-8'
};

export const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: jsonHeaders });

export const constantTimeEqual = (left: string, right: string) => {
  const encoder = new TextEncoder();
  const leftBytes = encoder.encode(left);
  const rightBytes = encoder.encode(right);
  const length = Math.max(leftBytes.length, rightBytes.length);
  let difference = leftBytes.length ^ rightBytes.length;

  for (let index = 0; index < length; index += 1) {
    difference |= (leftBytes[index] ?? 0) ^ (rightBytes[index] ?? 0);
  }

  return difference === 0;
};

/** Admin functions are called by pg_net/pg_cron with a shared secret header (verify_jwt = false). */
export const hasValidCronSecret = (request: Request, envName: string) => {
  const configured = Deno.env.get(envName) ?? '';
  const provided = request.headers.get('x-cron-secret') ?? '';
  return configured !== '' && provided !== '' && constantTimeEqual(configured, provided);
};

export const createServiceClient = (): SupabaseClient | null => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !serviceRoleKey) {
    return null;
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
};
