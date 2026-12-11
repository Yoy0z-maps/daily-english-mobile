-- Data fix (2026-12-11): learner explanations that the weekly generator wrote in English.
-- Affects published #28-35 (tone_tip), #100-107 (tone_tip, ai_explanation, usage_situations)
-- and the reviewing release weekly:2026-11-02 (tone_tip, ai_explanation).
-- Each update applies only while the column still holds the original English, which is kept
-- here as the guard. Re-running is a no-op. Audio is not affected (only sentence, keyword and
-- example drive TTS).
-- Apply: npx supabase db query --linked --file scripts/data-fixes/20261211-korean-explanations.sql
begin;

-- 29 (#28) turn something down
update public.contents set tone_tip = '“a little”이나 “a bit”을 붙이면 부탁이 더 부드럽게 들려요.' where id = 29 and tone_tip = 'Adding “a little” or “a bit” makes the request softer.';

-- 30 (#29) make up one's mind
update public.contents set tone_tip = '친구와의 편한 대화와 일반적인 대화 모두에서 자연스러워요.' where id = 30 and tone_tip = 'It is natural in both casual and neutral conversations.';

-- 31 (#30) a good deal
update public.contents set tone_tip = '쇼핑할 때는 ''가격 대비 괜찮다''는 뜻으로 자주 써요.' where id = 31 and tone_tip = 'In shopping contexts, it often means good value for money.';

-- 32 (#31) not catch something
update public.contents set tone_tip = '“Sorry”로 시작하면 더 공손하게 들려요.' where id = 32 and tone_tip = 'Starting with “Sorry” makes it more polite.';

-- 33 (#32) narrow down
update public.contents set tone_tip = '“Let''s”를 쓰면 함께 정해 보자는 협력적인 제안으로 들려요.' where id = 33 and tone_tip = '“Let''s” makes the suggestion collaborative.';

-- 34 (#33) clarify
update public.contents set tone_tip = '“Could you clarify”는 무례하지 않으면서도 전문적이고 분명하게 들려요.' where id = 34 and tone_tip = '“Could you clarify” is professional and direct without sounding rude.';

-- 35 (#34) stay within
update public.contents set tone_tip = '중립적인 표현이라 회의나 이메일에 잘 어울려요.' where id = 35 and tone_tip = 'This is neutral and suitable for meetings and emails.';

-- 36 (#35) put together
update public.contents set tone_tip = '“compile”이나 “assemble”보다 대화체에 가깝게 자연스럽게 들려요.' where id = 36 and tone_tip = 'It sounds more conversational than “compile” or “assemble.”';

-- 109 (#100) lean toward
update public.contents set tone_tip = '편하면서도 신중한 느낌이에요. 아직 최종 결정을 내리지 않았다는 뜻이 담겨 있어요.' where id = 109 and tone_tip = 'Casual and thoughtful; it suggests you have not made a final decision.';
update public.contents set ai_explanation = '여러 선택지 중 지금은 한쪽이 더 마음에 들 때 “lean toward”를 써요.' where id = 109 and ai_explanation = 'Use “lean toward” when one option currently seems more appealing than another.';
update public.contents set usage_situations = '["옷을 고를 때", "계획을 의논할 때"]'::jsonb where id = 109 and usage_situations = '["Choosing clothes", "Discussing plans"]'::jsonb;

-- 110 (#101) come across
update public.contents set tone_tip = '일상 대화와 글 모두에서 자연스러워요.' where id = 110 and tone_tip = 'Natural in both casual conversation and writing.';
update public.contents set ai_explanation = '“come across”는 무언가를 우연히 발견하거나 마주친다는 뜻이에요.' where id = 110 and ai_explanation = '“Come across” means to find or encounter something by chance.';
update public.contents set usage_situations = '["방을 정리할 때", "인터넷을 둘러볼 때"]'::jsonb where id = 110 and usage_situations = '["Cleaning", "Browsing online"]'::jsonb;

-- 111 (#102) give it a shot
update public.contents set tone_tip = '친근하고 가벼운 표현이에요.' where id = 111 and tone_tip = 'Friendly and casual.';
update public.contents set ai_explanation = '어떤 활동이나 아이디어, 방법을 한번 시도해 볼 때 쓰는 표현이에요.' where id = 111 and ai_explanation = 'Use this expression for trying an activity, idea, or method at least once.';
update public.contents set usage_situations = '["새 취미를 시작할 때", "활동을 추천할 때"]'::jsonb where id = 111 and usage_situations = '["Trying hobbies", "Recommending activities"]'::jsonb;

-- 112 (#103) work out well
update public.contents set tone_tip = '중립적이면서 긍정적인 느낌이에요.' where id = 112 and tone_tip = 'Neutral and positive.';
update public.contents set ai_explanation = '“work out well”은 어떤 일이 좋은 결과로 이어지거나 편하게 맞아떨어질 때 써요.' where id = 112 and ai_explanation = '“Work out well” describes a situation that produces a successful or convenient result.';
update public.contents set usage_situations = '["일상 루틴을 이야기할 때", "계획이 어땠는지 평가할 때"]'::jsonb where id = 112 and usage_situations = '["Discussing routines", "Evaluating plans"]'::jsonb;

-- 113 (#104) flag
update public.contents set tone_tip = '지나치게 불안감을 주지 않으면서도 전문적이고 분명하게 들려요.' where id = 113 and tone_tip = 'Professional and direct without sounding alarmist.';
update public.contents set ai_explanation = '업무에서 “flag”는 주의가 필요한 사항을 짚어서 알린다는 뜻이에요.' where id = 113 and ai_explanation = 'In business, “flag” means to highlight something that requires attention.';
update public.contents set usage_situations = '["프로젝트 진행 상황을 공유할 때", "문서를 검토할 때"]'::jsonb where id = 113 and usage_situations = '["Project updates", "Reviewing documents"]'::jsonb;

-- 114 (#105) land on
update public.contents set tone_tip = '대화체지만 대부분의 직장에서 무리 없이 쓸 수 있어요.' where id = 114 and tone_tip = 'Conversational but appropriate in many workplaces.';
update public.contents set ai_explanation = '“land on”은 논의나 고민 끝에 하나로 결정했다는 점을 강조해요.' where id = 114 and ai_explanation = '“Land on” emphasizes arriving at a choice after discussion or thought.';
update public.contents set usage_situations = '["제품 이름을 정할 때", "제안서를 고를 때"]'::jsonb where id = 114 and usage_situations = '["Naming products", "Selecting proposals"]'::jsonb;

-- 115 (#106) take ownership of
update public.contents set tone_tip = '전문적이고 책임감을 강조하는 표현이에요.' where id = 115 and tone_tip = 'Professional and accountability-focused.';
update public.contents set ai_explanation = '과정과 결과 모두에 대한 책임을 맡는다는 뜻이에요.' where id = 115 and ai_explanation = 'This expression means accepting responsibility for both the process and outcome.';
update public.contents set usage_situations = '["업무를 맡길 때", "문제를 해결할 때"]'::jsonb where id = 115 and usage_situations = '["Delegating work", "Resolving problems"]'::jsonb;

-- 116 (#107) settle on
update public.contents set tone_tip = '중립적이고 협력적인 느낌이에요.' where id = 116 and tone_tip = 'Neutral and collaborative.';
update public.contents set ai_explanation = '“settle on”은 여러 가지를 따져 본 뒤 하나를 고를 때 써요.' where id = 116 and ai_explanation = '“Settle on” is used when choosing one option after consideration.';
update public.contents set usage_situations = '["캠페인을 기획할 때", "채용을 결정할 때"]'::jsonb where id = 116 and usage_situations = '["Campaign planning", "Hiring decisions"]'::jsonb;

-- 117 (weekly:2026-11-02) be tied up with
update public.contents set tone_tip = '편하고 자연스러운 표현이에요. “right now”를 붙이면 지금 바쁘다는 점이 강조돼요.' where id = 117 and tone_tip = 'Casual and natural; add “right now” to emphasize the current situation.';
update public.contents set ai_explanation = '“be tied up with”는 어떤 일이나 상황 때문에 다른 걸 할 틈 없이 바쁘다는 뜻이에요.' where id = 117 and ai_explanation = '“Be tied up with” means being fully occupied by a task or situation.';

-- 118 (weekly:2026-11-02) sleep on it
update public.contents set tone_tip = '친근하면서도 신중한 느낌이에요. 서둘러 결정하지 말자는 뜻이 담겨 있어요.' where id = 118 and tone_tip = 'Friendly and thoughtful; it suggests avoiding a rushed decision.';
update public.contents set ai_explanation = '결정을 내리기 전에 하룻밤 지나 다음 날까지 생각해 본다는 뜻이에요.' where id = 118 and ai_explanation = 'This expression means waiting until the next day before making a decision.';

-- 119 (weekly:2026-11-02) cut back on
update public.contents set tone_tip = '중립적이고 실용적인 표현이에요. 습관, 지출, 소비를 줄인다고 말할 때 자주 써요.' where id = 119 and tone_tip = 'Neutral and practical; commonly used for habits, spending, and consumption.';
update public.contents set ai_explanation = '“cut back on”은 무언가의 양이나 횟수를 줄인다는 뜻이에요.' where id = 119 and ai_explanation = '“Cut back on” means reducing the amount or frequency of something.';

-- 120 (weekly:2026-11-02) out of the blue
update public.contents set tone_tip = '대화체 표현으로, 놀란 감정이 살짝 묻어나요.' where id = 120 and tone_tip = 'Conversational and slightly expressive, often showing surprise.';
update public.contents set ai_explanation = '아무 예고나 예상 없이 일어난 일을 말할 때 써요.' where id = 120 and ai_explanation = 'This phrase describes an event that happens without warning or expectation.';

-- 121 (weekly:2026-11-02) move forward with
update public.contents set tone_tip = '전문적이고 긍정적인 표현이라 결정 사항이나 프로젝트 진행 상황을 알릴 때 잘 어울려요.' where id = 121 and tone_tip = 'Professional and positive; appropriate for decisions and project updates.';
update public.contents set ai_explanation = '“move forward with”는 정한 계획을 시작하거나 계속 추진한다는 뜻이에요.' where id = 121 and ai_explanation = '“Move forward with” means beginning or continuing a chosen plan.';

-- 122 (weekly:2026-11-02) keep an eye on
update public.contents set tone_tip = '자연스럽고 적당히 편한 표현이라 직장에서도 많이 써요.' where id = 122 and tone_tip = 'Natural and moderately informal, even in many workplaces.';
update public.contents set ai_explanation = '사람이나 상황을 계속 지켜보거나 살핀다는 뜻이에요.' where id = 122 and ai_explanation = 'The expression means watching or monitoring someone or something.';

-- 123 (weekly:2026-11-02) fall behind
update public.contents set tone_tip = '직접적이지만 중립적인 표현이에요. 보고할 때는 원인도 함께 설명해 주세요.' where id = 123 and tone_tip = 'Direct but neutral; explain the cause when using it in reports.';
update public.contents set ai_explanation = '“fall behind”는 예정된 속도나 위치를 따라가지 못하고 뒤처진다는 뜻이에요.' where id = 123 and ai_explanation = '“Fall behind” means failing to maintain the expected pace or position.';

-- 124 (weekly:2026-11-02) reach out to
update public.contents set tone_tip = '전문적이면서도 친근한 표현이에요. 그냥 “contact”라고 하는 것보다 부드럽게 들려요.' where id = 124 and tone_tip = 'Professional and friendly; often softer than simply saying “contact.”';
update public.contents set ai_explanation = '“reach out to”는 보통 무언가를 묻거나 제안하거나 논의하려고 연락한다는 뜻이에요.' where id = 124 and ai_explanation = '“Reach out to” means making contact, usually to ask, offer, or discuss something.';

commit;

-- Expect remaining = 0.
select count(*) as remaining
  from public.contents
 where status in ('published', 'reviewing', 'approved')
   and (tone_tip !~ '[가-힣]' or ai_explanation !~ '[가-힣]'
        or (jsonb_array_length(usage_situations) > 0 and usage_situations::text !~ '[가-힣]'));
