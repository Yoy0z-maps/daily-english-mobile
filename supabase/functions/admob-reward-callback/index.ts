// AdMob rewarded ad SSV callback (PRD 5.10, 9.4). verify_jwt = false: AdMob calls it with GET and
// proves itself with an ECDSA signature over the query string.
//
// `custom_data` carries the reward token from issue_assessment_reward_token(); the callback's
// `user_id` parameter is not used (R-40). Responses for verified requests are always 200 so AdMob
// does not keep retrying requests that can never succeed; the same transaction gives the same answer.

import { createGstaticKeyLoader, isAllowedAdUnit, parseAdUnitIds, verifySsvQuery } from '../_shared/admob/ssv.ts';
import { createServiceClient, jsonResponse } from '../_shared/http.ts';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const loadKey = createGstaticKeyLoader();

const log = (event: string, fields: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ fn: 'admob-reward-callback', event, ...fields }));

Deno.serve(async (request) => {
  if (request.method !== 'GET') {
    return jsonResponse({ error: 'method not allowed' }, 405);
  }

  const supabase = createServiceClient();
  const allowedAdUnits = parseAdUnitIds(Deno.env.get('ADMOB_ASSESSMENT_REWARDED_AD_UNIT_IDS'));

  if (!supabase || allowedAdUnits.size === 0) {
    log('config_missing', { supabase: Boolean(supabase), ad_units: allowedAdUnits.size });
    // Not 200: AdMob retries later, after the configuration is fixed.
    return jsonResponse({ error: 'not configured' }, 503);
  }

  const url = new URL(request.url);
  let verification;

  try {
    verification = await verifySsvQuery(url.search, loadKey);
  } catch (error) {
    log('verifier_keys_unavailable', { message: error instanceof Error ? error.message : 'unknown' });
    return jsonResponse({ error: 'verifier keys unavailable' }, 503);
  }

  if (!verification.ok) {
    log('signature_rejected', { reason: verification.reason });
    // Valid AdMob callbacks never fail here, so any failure is worth a look (at most hourly) [R-108].
    await supabase.rpc('send_speech_alert', {
      p_alert_key: 'admob-ssv-signature',
      p_min_interval: '1 hour',
      p_title: '⚠️ 광고 보상 콜백 서명 검증 실패',
      p_description: 'AdMob SSV 서명 검증에 실패한 요청이 있습니다. 반복되면 위조 시도를 의심해 주세요.',
      p_fields: [{ name: '사유', value: verification.reason, inline: true }]
    });
    return jsonResponse({ error: 'invalid signature' }, 403);
  }

  const params = url.searchParams;
  const adUnit = params.get('ad_unit');
  const transactionId = params.get('transaction_id') ?? '';
  const token = params.get('custom_data') ?? '';

  if (!isAllowedAdUnit(adUnit, allowedAdUnits)) {
    log('ignored_ad_unit', {});
    return jsonResponse({ credited: false, reason: 'unknown_ad_unit' });
  }

  // The AdMob console "verify URL" ping has no custom data.
  if (!UUID_PATTERN.test(token) || transactionId === '') {
    log('ignored_without_token', { has_token: token !== '', has_transaction: transactionId !== '' });
    return jsonResponse({ credited: false, reason: 'no_token' });
  }

  const { data, error } = await supabase.rpc('credit_ad_reward', {
    p_token: token.toLowerCase(),
    p_transaction_id: transactionId.slice(0, 200)
  });

  if (error) {
    log('credit_failed', { db_error: error.code ?? 'unknown' });
    // Not 200: let AdMob retry; credit_ad_reward is idempotent per transaction.
    return jsonResponse({ error: 'temporarily unavailable' }, 500);
  }

  const outcome = data as { credited: boolean; reason: string };
  log('processed', { credited: outcome.credited, reason: outcome.reason });
  return jsonResponse(outcome);
});
