// Strings from docs/voice/COPY.md (sections 2, 3, 9, 10). Keep keys in sync with that document.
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
    title: '듣고 따라 말해보기'
  },
  settings: {
    voiceTitle: '원어민 음성',
    voiceDescription: '문장 듣기와 말하기 연습에 사용할 음성을 골라요.',
    preview: '미리 듣기'
  },
  a11y: {
    play: (target: TtsTarget, voice: VoiceKey) => {
      const label = target === 'keyword' ? '핵심 표현' : target === 'example' ? '예문' : '문장';
      return `${label} 원어민 발음 듣기, ${voiceLabel[voice]} 음성`;
    },
    stop: '재생 정지',
    rate: (rate: number) => `재생 속도 ${rate}배, 눌러서 변경`
  }
} as const;
