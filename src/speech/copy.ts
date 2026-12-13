// Strings from docs/voice/COPY.md. Keep keys in sync with that document.
import type { TtsTarget, VoiceKey } from './types';

export const voiceLabel: Record<VoiceKey, string> = {
  female: '여성',
  male: '남성'
};

export const speechCopy = {
  listen: {
    play: '원어민 발음 듣기',
    stop: '정지',
    loading: '불러오는 중',
    retry: '다시 시도',
    unavailable: '음성 준비 중',
    voiceSuffix: (label: string, voice: VoiceKey) => `${label} · ${voiceLabel[voice]}`,
    errorToast: '음성을 재생하지 못했어요. 다시 시도해 주세요.',
    fallbackToast: (voice: VoiceKey) => `선택한 음성이 준비 중이라 ${voiceLabel[voice]} 음성으로 들려드려요.`
  },
  detail: {
    kicker: 'Listen & Speak',
    title: '듣고 따라 말해보기',
    speakCta: '직접 말해보기',
    guestHint: '발음 평가는 로그인 후 이용할 수 있어요',
    unavailableHint: '지금은 발음 평가를 이용할 수 없어요'
  },
  settings: {
    voiceTitle: '원어민 음성',
    voiceDescription: '문장 듣기와 말하기 연습에 사용할 음성을 골라요.',
    preview: '미리 듣기',
    consentTitle: '음성 데이터 처리 동의',
    consentAgreed: (date: string) => `${date}에 동의함`,
    consentNotAgreed: '동의하지 않음 · 발음 평가 화면에서 동의할 수 있어요',
    consentDescription: '발음 평가에 녹음한 음성을 쓰는 것에 대한 동의예요. 마이크 권한은 기기 설정에서 따로 관리해요.',
    consentRevoke: '동의 철회',
    consentRevokeTitle: '동의를 철회할까요?',
    consentRevokeBody:
      '철회하면 발음 평가를 이용할 수 없어요. 지금까지의 평가 결과는 계정에 남고 회원탈퇴 시 삭제돼요. 다시 동의하면 언제든 이용할 수 있어요.',
    consentRevokeConfirm: '철회하기',
    consentRevokeCancel: '취소',
    consentRevoked: '동의를 철회했어요.',
    consentRevokeFailed: '동의를 철회하지 못했어요. 다시 시도해 주세요.'
  },
  a11y: {
    play: (target: TtsTarget, voice: VoiceKey) => {
      const label = target === 'keyword' ? '핵심 표현' : target === 'example' ? '예문' : '문장';
      return `${label} 원어민 발음 듣기, ${voiceLabel[voice]} 음성`;
    },
    stop: '재생 정지',
    rate: (rate: number) => `재생 속도 ${rate}배, 눌러서 변경`,
    recordStart: '녹음 시작',
    recordStop: '녹음 정지',
    remaining: (seconds: number) => `${seconds}초 남음`,
    word: (word: string, score: number | null, status: string) =>
      score === null ? `${word}, ${status}` : `${word}, ${score}점, ${status}`,
    result: (score: number | null, summary: string) =>
      score === null ? summary : `종합 점수 ${score}점. ${summary}`
  }
} as const;

export const assessCopy = {
  quota: {
    remainingShort: (n: number) => `오늘 ${n}회 평가할 수 있어요`,
    chip: (n: number) => `오늘 남은 평가 ${n}회`,
    chipReward: (n: number) => ` · 광고로 ${n}회 더`
  },
  screenTitle: '말하기 연습',
  guest: {
    title: '발음 평가는 로그인 후 이용할 수 있어요',
    body: '로그인하면 내 발음을 점수와 함께 확인하고, 학습 기록도 안전하게 보관돼요. 원어민 발음 듣기는 지금도 이용할 수 있어요.',
    cta: '로그인하기'
  },
  consent: {
    cardTitle: '발음 평가를 시작하기 전에 확인해 주세요',
    updatedTitle: '음성 데이터 처리 안내가 바뀌었어요',
    cardBody: '발음을 평가하려면 녹음한 목소리를 분석해야 해요. 음성은 평가에만 쓰고 바로 폐기돼요.',
    cardCta: '내용 확인하고 동의하기',
    sheetTitle: '음성 데이터 처리 안내',
    sheetIntro: '발음 평가를 위해 아래와 같이 음성을 처리해요. 내용을 확인하고 동의해 주세요.',
    items: [
      { label: '이용 목적', body: '영어 문장 발음 평가와 교정 피드백 제공' },
      { label: '처리 항목', body: '발음 평가를 할 때 녹음한 음성' },
      {
        label: '보유 기간',
        body: '평가를 처리하는 동안에만 이용하고, 피드백을 만든 즉시 폐기해요. 운영자 서버와 발음 평가 사업자 어디에도 저장하지 않아요.'
      },
      {
        label: '저장되는 정보',
        body: '평가 결과(점수, 인식된 문장, 단어·발음별 결과)는 내 계정에 저장되고, 회원탈퇴 시 삭제돼요.'
      },
      { label: '처리 위탁', body: 'Microsoft Corporation(Azure AI Speech). 대한민국 리전에서 처리해요.' },
      {
        label: '동의 거부',
        body: '동의하지 않아도 돼요. 이 경우 발음 평가만 이용할 수 없고, 원어민 발음 듣기 등 다른 기능은 그대로 이용할 수 있어요.'
      }
    ],
    revokeNote: "동의는 설정 > Account의 '음성 데이터 처리 동의'에서 언제든 철회할 수 있어요.",
    privacyLink: '개인정보처리방침 전문 보기',
    agree: '동의하고 시작하기',
    decline: '동의하지 않음',
    saveFailed: '동의를 저장하지 못했어요. 다시 시도해 주세요.'
  },
  permission: {
    deniedTitle: '마이크 권한이 필요해요',
    deniedBody: '발음을 녹음하려면 설정에서 마이크 접근을 허용해 주세요.',
    openSettings: '설정 열기'
  },
  record: {
    idleHint: '버튼을 누르고 문장을 소리 내어 읽어 주세요',
    idleSub: '최대 10초까지 녹음돼요',
    remaining: (n: number) => `${n}초 남음`,
    preparing: '마이크 준비 중',
    stop: '정지',
    cancel: '녹음 취소',
    playMine: '내 녹음 듣기',
    discardHint: '평가가 끝나면 녹음은 바로 삭제돼요.',
    redo: '다시 녹음',
    submit: '발음 평가 받기',
    autoStopped: '10초가 지나 녹음을 마쳤어요',
    tooShort: '녹음이 너무 짧아요. 문장 전체를 읽어 주세요.',
    silent: '목소리가 들리지 않았어요. 마이크 가까이에서 다시 녹음해 주세요.',
    micBusy: '다른 앱이 마이크를 사용 중이에요. 잠시 후 다시 시도해 주세요.',
    failed: '녹음을 시작하지 못했어요. 다시 시도해 주세요.'
  },
  analyze: {
    progress: '발음을 분석하고 있어요',
    leaveTitle: '분석이 진행 중이에요',
    leaveBody: '지금 나가면 이번 결과를 볼 수 없고 평가 횟수는 차감돼요. 나갈까요?',
    leaveConfirm: '나가기',
    leaveCancel: '계속 기다리기'
  },
  error: {
    AUTH_REQUIRED: '로그인이 만료되었어요. 다시 로그인해 주세요.',
    FEATURE_DISABLED: '지금은 발음 평가를 잠시 이용할 수 없어요. 잠시 후 다시 시도해 주세요.',
    INVALID_AUDIO: '녹음 파일에 문제가 있어요. 다시 녹음해 주세요.',
    AUDIO_TOO_SHORT: '녹음이 너무 짧아요. 문장 전체를 읽어 주세요.',
    AUDIO_TOO_LONG: '녹음이 10초를 넘었어요. 다시 녹음해 주세요.',
    SILENT_AUDIO: '목소리가 들리지 않았어요. 마이크 가까이에서 다시 녹음해 주세요.',
    CONTENT_NOT_FOUND: '이 문장은 지금 평가할 수 없어요.',
    REQUEST_IN_PROGRESS: '이전 평가를 처리하고 있어요. 잠시만 기다려 주세요.',
    NO_SPEECH_DETECTED: '말한 내용을 알아듣지 못했어요. 이번 시도는 횟수에서 빠지지 않아요. 또박또박 다시 읽어 주세요.',
    RATE_LIMITED: '요청이 많아 잠시 기다려야 해요. 조금 뒤에 다시 시도해 주세요.',
    UPSTREAM_TIMEOUT: '분석이 늦어지고 있어요. 다시 시도해 주세요.',
    UPSTREAM_ERROR: '발음을 분석하지 못했어요. 잠시 후 다시 시도해 주세요.',
    NETWORK_ERROR: '인터넷 연결을 확인하고 다시 시도해 주세요.',
    UNKNOWN: '문제가 생겼어요. 잠시 후 다시 시도해 주세요.'
  } as Record<string, string>,
  errorButton: {
    retry: '다시 시도',
    rerecord: '다시 녹음',
    login: '로그인하기'
  },
  limit: {
    dailyTitle: '오늘 평가를 모두 사용했어요',
    rewardBody: (n: number) => `광고를 보면 1회 더 평가할 수 있어요. (오늘 ${n}회 더 받을 수 있어요)`,
    rewardCta: '광고 보고 1회 더 평가하기',
    comeBack: '내일 다시 연습해요. 원어민 발음 듣기는 계속 이용할 수 있어요.',
    callsTitle: '오늘은 더 평가할 수 없어요',
    monthlyTitle: '이번 달 발음 평가가 마감되었어요',
    monthlyBody: '다음 달 1일에 다시 이용할 수 있어요. 원어민 발음 듣기는 계속 이용할 수 있어요.',
    disabledTitle: '발음 평가를 잠시 쉬어가요',
    disabledBody: '점검 중이에요. 잠시 후 다시 이용해 주세요.'
  },
  reward: {
    loading: '광고를 불러오고 있어요',
    pending: '평가 횟수를 추가하고 있어요',
    creditedToast: '평가 1회가 추가되었어요',
    noFillToast: '지금은 광고를 불러올 수 없어요. 잠시 후 다시 시도해 주세요.',
    notCompletedToast: '광고를 끝까지 시청해야 평가 횟수가 추가돼요.',
    delayedToast: '평가 횟수가 잠시 후 반영돼요. 조금 뒤에 다시 확인해 주세요.'
  },
  result: {
    overall: '종합 점수',
    accuracy: '정확도',
    fluency: '유창성',
    completeness: '완성도',
    scoreMissing: '평가 불가',
    compare: (prev: number, now: number, diff: string) => `지난 시도 ${prev}점 → 이번 ${now}점 (${diff})`,
    retry: '다시 말하기',
    listenAgain: '원어민 발음 듣기',
    wordStatus: {
      excellent: '매우 정확함',
      good: '정확함',
      fair: '추가 연습 권장',
      poor: '집중 연습 권장',
      none: '평가 불가',
      omitted: '빠뜨림'
    },
    errorType: {
      None: '오류 없음',
      Mispronunciation: '발음 오류',
      Omission: '빠뜨림',
      Insertion: '추가로 말함',
      Other: '평가 불가'
    } as Record<string, string>,
    phonemeTipTitle: (phoneme: string) => `/${phoneme}/ 발음 팁`,
    phonemeExamples: (words: string) => `예시: ${words}`,
    sheetListen: '문장 다시 듣기',
    sheetClose: '닫기',
    focusTitle: '이 단어를 연습해 보세요',
    omittedLine: (words: string) => `빠뜨린 단어: ${words}`,
    insertedLine: '추가로 말한 단어',
    focusScore: (word: string, score: number | null) => (score === null ? word : `${word} · ${score}점`)
  }
} as const;
