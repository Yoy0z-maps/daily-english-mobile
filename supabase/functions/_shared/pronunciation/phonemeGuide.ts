// Phoneme tips shown on the result screen. Source of truth: docs/voice/PHONEME_GUIDE.md.
// Keys are the IPA symbols Azure returns with PhonemeAlphabet "IPA" (checked in Phase 0).

export type PhonemeGuide = {
  ipa: string;
  aliases: string[];
  sapi: string;
  tip: string;
  examples: string[];
};

export const PHONEME_GUIDES: readonly PhonemeGuide[] = [
  // Vowels
  { ipa: 'i', aliases: ['iː'], sapi: 'iy', tip: "입꼬리를 양옆으로 당기고 '이'를 길고 팽팽하게 내보세요. 짧은 /ɪ/와 구분해야 sheep과 ship이 달라져요.", examples: ['see', 'eat', 'need'] },
  { ipa: 'ɪ', aliases: [], sapi: 'ih', tip: "혀와 입에 힘을 빼고 '이'와 '에' 사이 소리를 짧게 내보세요. '이'처럼 길게 끌면 ship이 sheep처럼 들려요.", examples: ['sit', 'big', 'this'] },
  { ipa: 'eɪ', aliases: ['e'], sapi: 'ey', tip: "'에'에서 시작해 '이'로 미끄러지듯 이어서 내보세요. '에'에서 멈추지 않는 것이 포인트예요.", examples: ['say', 'day', 'make'] },
  { ipa: 'ɛ', aliases: [], sapi: 'eh', tip: "한국어 '에'보다 입을 조금 더 벌리고 짧게 내보세요.", examples: ['bed', 'get', 'said'] },
  { ipa: 'æ', aliases: [], sapi: 'ae', tip: "입을 위아래로 크게 벌리고 혀를 낮게 둔 채 '애'와 '아' 사이 소리를 내보세요. '에'처럼 내면 bad가 bed처럼 들려요.", examples: ['cat', 'bad', 'apple'] },
  { ipa: 'ɑ', aliases: ['ɑː', 'a'], sapi: 'aa', tip: "입을 크게 벌리고 목 안쪽에서 편안하게 '아'를 내보세요.", examples: ['hot', 'stop', 'father'] },
  { ipa: 'ɔ', aliases: ['ɔː'], sapi: 'ao', tip: "입술을 살짝 둥글게 모으고 '오'와 '아' 사이 소리를 내보세요.", examples: ['law', 'saw', 'talk'] },
  { ipa: 'oʊ', aliases: ['o', 'əʊ'], sapi: 'ow', tip: "'오'에서 시작해 '우'로 이어서 내보세요. '오'로 짧게 끝내지 않는 것이 포인트예요.", examples: ['go', 'home', 'know'] },
  { ipa: 'ʊ', aliases: [], sapi: 'uh', tip: "입술을 살짝만 둥글게 하고 힘을 뺀 채 짧게 '우'를 내보세요.", examples: ['book', 'good', 'put'] },
  { ipa: 'u', aliases: ['uː'], sapi: 'uw', tip: "입술을 앞으로 동그랗게 내밀고 '우'를 길게 내보세요.", examples: ['food', 'blue', 'too'] },
  { ipa: 'ʌ', aliases: [], sapi: 'ah', tip: "입을 살짝만 벌리고 짧고 힘 있게 '어'를 내보세요.", examples: ['cup', 'but', 'love'] },
  { ipa: 'ə', aliases: [], sapi: 'ax', tip: "힘을 완전히 빼고 아주 짧고 약하게 '어'를 내보세요. 강세 없는 음절의 소리라 또렷하게 내지 않아도 돼요.", examples: ['about', 'sofa', 'the'] },
  { ipa: 'ɝ', aliases: ['ɚ', 'ɜː', 'ɜr', 'ər'], sapi: 'er', tip: "혀끝을 살짝 말아 올리거나 뒤로 당긴 채 '어'를 내보세요. 한국어 '어'로 끝내면 r 소리가 사라져요.", examples: ['bird', 'her', 'work'] },
  { ipa: 'aɪ', aliases: [], sapi: 'ay', tip: "'아'에서 시작해 '이'로 이어서 내보세요.", examples: ['my', 'time', 'like'] },
  { ipa: 'aʊ', aliases: [], sapi: 'aw', tip: "'아'에서 시작해 '우'로 이어서 내보세요.", examples: ['now', 'out', 'house'] },
  { ipa: 'ɔɪ', aliases: [], sapi: 'oy', tip: "'오'에서 시작해 '이'로 이어서 내보세요.", examples: ['boy', 'voice', 'enjoy'] },
  // Consonants
  { ipa: 'p', aliases: [], sapi: 'p', tip: '입술을 닫았다가 바람을 세게 터뜨려 보세요. 강세 음절 앞에서는 입 앞에 손을 대면 바람이 느껴질 정도예요.', examples: ['pen', 'happy', 'stop'] },
  { ipa: 'b', aliases: [], sapi: 'b', tip: '입술을 닫았다가 성대를 울리면서 터뜨려 보세요. 힘없이 내면 p처럼 들릴 수 있어요.', examples: ['big', 'job', 'about'] },
  { ipa: 't', aliases: [], sapi: 't', tip: '혀끝을 윗잇몸에 댔다가 바람과 함께 떼어 보세요. 미국식에서는 water처럼 모음 사이의 t가 부드럽게 굴러가기도 해요.', examples: ['top', 'time', 'eat'] },
  { ipa: 'd', aliases: [], sapi: 'd', tip: '혀끝을 윗잇몸에 대고 성대를 울리며 떼어 보세요.', examples: ['day', 'good', 'idea'] },
  { ipa: 'k', aliases: [], sapi: 'k', tip: '혀 뒤쪽을 입천장 뒤에 댔다가 바람과 함께 떼어 보세요.', examples: ['cat', 'book', 'quick'] },
  { ipa: 'g', aliases: ['ɡ'], sapi: 'g', tip: '혀 뒤쪽을 입천장 뒤에 대고 성대를 울리며 떼어 보세요.', examples: ['go', 'big', 'again'] },
  { ipa: 'f', aliases: [], sapi: 'f', tip: "윗니를 아랫입술 안쪽에 가볍게 대고 바람을 내보내세요. 'ㅍ'처럼 입술을 붙였다 떼면 p가 돼요.", examples: ['fish', 'coffee', 'life'] },
  { ipa: 'v', aliases: [], sapi: 'v', tip: "f와 같은 입 모양에서 성대를 울려 보세요. 'ㅂ'처럼 입술을 붙이면 b가 돼요.", examples: ['very', 'love', 'have'] },
  { ipa: 'θ', aliases: [], sapi: 'th', tip: "혀끝을 윗니 아래에 가볍게 대고 바람만 내보내세요. 'ㅆ'나 'ㄸ'처럼 내지 않는 것이 포인트예요.", examples: ['think', 'three', 'thank'] },
  { ipa: 'ð', aliases: [], sapi: 'dh', tip: "/θ/와 같은 혀 위치에서 성대를 울려 보세요. 'ㄷ'처럼 내면 this가 dis처럼 들려요.", examples: ['this', 'that', 'mother'] },
  { ipa: 's', aliases: [], sapi: 's', tip: "혀끝을 윗잇몸 가까이 두고 좁은 틈으로 바람을 내보내세요. '이' 앞에서 '쉬'가 되지 않게 해야 see와 she가 구분돼요.", examples: ['see', 'bus', 'sorry'] },
  { ipa: 'z', aliases: [], sapi: 'z', tip: "s와 같은 위치에서 성대를 울려 '즈' 소리를 떨리게 이어가 보세요. 'ㅈ'처럼 끊어 내지 않는 것이 포인트예요.", examples: ['zoo', 'easy', 'is'] },
  { ipa: 'ʃ', aliases: [], sapi: 'sh', tip: "입술을 앞으로 둥글게 내밀고 '쉬' 하고 바람을 내보내세요.", examples: ['she', 'wish', 'sure'] },
  { ipa: 'ʒ', aliases: [], sapi: 'zh', tip: '/ʃ/와 같은 입 모양에서 성대를 울려 보세요.', examples: ['usually', 'measure', 'vision'] },
  { ipa: 'tʃ', aliases: [], sapi: 'ch', tip: "입술을 둥글게 내밀고 혀를 윗잇몸 뒤에 댔다 떼며 'ㅊ'처럼 내보세요.", examples: ['chair', 'watch', 'teacher'] },
  { ipa: 'dʒ', aliases: [], sapi: 'jh', tip: "입술을 둥글게 내밀고 성대를 울리며 'ㅈ'처럼 내보세요.", examples: ['job', 'just', 'age'] },
  { ipa: 'h', aliases: [], sapi: 'h', tip: '목에서 가볍게 숨을 내쉬듯 내보세요.', examples: ['he', 'house', 'how'] },
  { ipa: 'm', aliases: [], sapi: 'm', tip: '입술을 닫고 코로 소리를 내보세요.', examples: ['man', 'time', 'from'] },
  { ipa: 'n', aliases: [], sapi: 'n', tip: '혀끝을 윗잇몸에 대고 코로 소리를 내보세요.', examples: ['no', 'run', 'know'] },
  { ipa: 'ŋ', aliases: [], sapi: 'ng', tip: "혀 뒤쪽을 입천장 뒤에 붙인 채 코로 소리를 내보세요. 끝에 'ㄱ' 소리를 붙이지 않는 것이 포인트예요.", examples: ['sing', 'thinking', 'long'] },
  { ipa: 'l', aliases: [], sapi: 'l', tip: '혀끝을 윗잇몸에 확실히 붙인 채 소리를 내보세요. feel처럼 단어 끝의 l은 혀 뒤쪽도 함께 올려 어둡게 내요.', examples: ['light', 'feel', 'really'] },
  { ipa: 'ɹ', aliases: ['r', 'ɻ'], sapi: 'r', tip: "혀끝이 어디에도 닿지 않게 살짝 뒤로 말고 입술을 조금 둥글게 해보세요. 'ㄹ'처럼 혀를 튕기면 light처럼 들릴 수 있어요.", examples: ['red', 'right', 'very'] },
  { ipa: 'w', aliases: [], sapi: 'w', tip: '입술을 동그랗게 오므렸다가 펴면서 다음 모음으로 넘어가 보세요. would, woman은 입술을 더 확실히 오므려요.', examples: ['we', 'one', 'would'] },
  { ipa: 'j', aliases: ['y'], sapi: 'y', tip: "'이' 위치에서 시작해 빠르게 다음 모음으로 넘어가 보세요. year와 ear가 구분되도록 처음 소리를 살려 주세요.", examples: ['yes', 'you', 'year'] },
  // Units Azure returns as one phoneme
  { ipa: 'ɑɹ', aliases: [], sapi: 'aa r', tip: "입을 크게 벌린 '아' 다음에 혀끝을 살짝 뒤로 말아 r 소리로 끝내 보세요. '카'처럼 '아'로 끝내면 r이 사라져요.", examples: ['car', 'start', 'heart'] },
  { ipa: 'ɛɹ', aliases: [], sapi: 'eh r', tip: "'에'에서 시작해 혀를 뒤로 말며 r 소리로 이어 보세요. '에어'처럼 두 음절로 나누지 않는 것이 포인트예요.", examples: ['air', 'there', 'care'] },
  { ipa: 'ɪɹ', aliases: [], sapi: 'ih r', tip: "짧은 '이'에서 혀를 뒤로 말며 r 소리로 이어 보세요. '이어'처럼 끊지 말고 한 번에 내요.", examples: ['near', 'here', 'year'] },
  { ipa: 'ɔɹ', aliases: [], sapi: 'ao r', tip: "입술을 둥글게 한 '오'에서 혀를 뒤로 말며 r 소리로 끝내 보세요. '모어'가 아니라 한 음절이에요.", examples: ['more', 'four', 'door'] },
  { ipa: 'ʊɹ', aliases: [], sapi: 'uh r', tip: "힘을 뺀 짧은 '우'에서 혀를 뒤로 말며 r 소리로 이어 보세요.", examples: ['tour', 'sure', 'poor'] },
  { ipa: 'ju', aliases: [], sapi: 'y uw', tip: "'이' 위치에서 출발해 바로 길게 '우'로 넘어가 보세요. '유'보다 입술을 더 앞으로 내밀어요.", examples: ['you', 'use', 'music'] }
];

// Length marks dropped, r → ɹ, IPA ɡ (U+0261) → ASCII g.
export const normalizePhonemeSymbol = (symbol: string) =>
  symbol.normalize('NFC').trim().replace(/ː/g, '').replace(/r/g, 'ɹ').replace(/ɡ/g, 'g');

const GUIDE_INDEX = (() => {
  const index = new Map<string, PhonemeGuide>();

  for (const guide of PHONEME_GUIDES) {
    for (const key of [guide.ipa, ...guide.aliases]) {
      const normalized = normalizePhonemeSymbol(key);
      if (normalized && !index.has(normalized)) {
        index.set(normalized, guide);
      }
    }
  }

  return index;
})();

// Lookup with the R-87 fallback: exact (normalized) key, then a unit ending in ɹ uses the ɹ tip,
// then the longest key matching from the start. Returns null when nothing fits (no tip shown).
export const findPhonemeGuide = (symbol: string | null | undefined): PhonemeGuide | null => {
  if (!symbol) {
    return null;
  }

  const normalized = normalizePhonemeSymbol(symbol);
  if (!normalized) {
    return null;
  }

  const exact = GUIDE_INDEX.get(normalized);
  if (exact) {
    return exact;
  }

  if (normalized.endsWith('ɹ')) {
    return GUIDE_INDEX.get('ɹ') ?? null;
  }

  for (let length = normalized.length - 1; length > 0; length -= 1) {
    const prefix = GUIDE_INDEX.get(normalized.slice(0, length));
    if (prefix) {
      return prefix;
    }
  }

  return null;
};
