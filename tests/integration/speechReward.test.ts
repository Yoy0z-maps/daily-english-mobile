jest.mock('@/lib/supabase', () => ({
  supabase: { rpc: jest.fn() }
}));

import { supabase } from '@/lib/supabase';
import { claimRewardToken } from '@/speech/assessment';

const rpc = supabase.rpc as jest.Mock;

const quota = {
  learning_date: '2026-12-18',
  daily_limit: 2,
  used_today: 2,
  rewarded_today: 1,
  remaining_today: 1,
  rewarded_remaining_today: 2,
  calls_remaining_today: 8,
  monthly_budget_exhausted: false,
  assessment_available: true,
  reward_available: false,
  consent_granted: true,
  consent_version: 1,
  consent_agreed_at: '2026-12-18T00:00:00Z'
};

describe('광고 보상 claim Supabase contract (R-138)', () => {
  beforeEach(() => rpc.mockReset());

  it('광고 토큰으로 claim_assessment_reward를 호출하고 갱신된 횟수를 돌려준다', async () => {
    rpc.mockResolvedValueOnce({ data: { ok: true, quota }, error: null });

    await expect(claimRewardToken('11111111-1111-4111-8111-111111111111')).resolves.toEqual({
      ok: true,
      code: null,
      quota
    });
    expect(rpc).toHaveBeenCalledWith('claim_assessment_reward', {
      p_token: '11111111-1111-4111-8111-111111111111'
    });
  });

  it('서버가 거절하면 코드와 현재 횟수를 돌려준다', async () => {
    rpc.mockResolvedValueOnce({
      data: { ok: false, code: 'TOKEN_EXPIRED', quota: { ...quota, rewarded_today: 0, remaining_today: 0 } },
      error: null
    });

    const result = await claimRewardToken('11111111-1111-4111-8111-111111111111');
    expect(result.ok).toBe(false);
    expect(result.code).toBe('TOKEN_EXPIRED');
    expect(result.quota?.remaining_today).toBe(0);
  });

  it('호출이 실패하면(함수가 없는 이전 서버 포함) 실패로 돌려줘 AdMob 확인을 기다리게 한다', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'not found' } });

    await expect(claimRewardToken('11111111-1111-4111-8111-111111111111')).resolves.toEqual({
      ok: false,
      code: 'UNKNOWN',
      quota: null
    });
  });
});
