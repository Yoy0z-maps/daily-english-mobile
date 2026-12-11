// Azure Speech "short audio" REST call with pronunciation assessment (PRD 5.7).
// The audio is sent once and never logged or kept (D-13).

import { normalizeAzureResponse, type NormalizedAssessment } from './normalize.ts';

export const AZURE_TIMEOUT_MS = 20_000;

export type AzureCallResult =
  | { kind: 'success'; assessment: NormalizedAssessment; snr: number | null; elapsedMs: number }
  // NoMatch / InitialSilenceTimeout: Azure processed the audio (billed) but heard no speech.
  | { kind: 'no_result'; recognitionStatus: string; elapsedMs: number }
  // Timeout or network failure after sending: Azure may have billed it.
  | { kind: 'timeout'; elapsedMs: number }
  | { kind: 'rate_limited'; httpStatus: number; elapsedMs: number }
  | { kind: 'auth_error'; httpStatus: number; elapsedMs: number }
  | { kind: 'upstream_error'; httpStatus: number | null; detail: string; elapsedMs: number };

const toBase64 = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
};

export const buildAssessmentHeader = (referenceText: string) =>
  toBase64(
    JSON.stringify({
      ReferenceText: referenceText,
      GradingSystem: 'HundredMark',
      Granularity: 'Phoneme',
      Dimension: 'Comprehensive',
      EnableMiscue: true,
      PhonemeAlphabet: 'IPA'
    })
  );

export const azureShortAudioUrl = (region: string) =>
  `https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=en-US&format=detailed`;

export const assessPronunciation = async ({
  apiKey,
  region,
  referenceText,
  audio,
  timeoutMs = AZURE_TIMEOUT_MS,
  fetchImpl = fetch
}: {
  apiKey: string;
  region: string;
  referenceText: string;
  audio: Uint8Array;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<AzureCallResult> => {
  const startedAt = Date.now();
  const elapsed = () => Date.now() - startedAt;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(azureShortAudioUrl(region), {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': apiKey,
        'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000',
        Accept: 'application/json',
        'Pronunciation-Assessment': buildAssessmentHeader(referenceText)
      },
      // Uint8Array is a valid body; the cast only bridges lib.dom typing differences.
      body: audio as unknown as BodyInit,
      signal: controller.signal
    });

    if (response.status === 429) {
      await response.body?.cancel();
      return { kind: 'rate_limited', httpStatus: response.status, elapsedMs: elapsed() };
    }

    if (response.status === 401 || response.status === 403) {
      await response.body?.cancel();
      return { kind: 'auth_error', httpStatus: response.status, elapsedMs: elapsed() };
    }

    if (!response.ok) {
      await response.body?.cancel();
      return { kind: 'upstream_error', httpStatus: response.status, detail: 'http_error', elapsedMs: elapsed() };
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return { kind: 'upstream_error', httpStatus: response.status, detail: 'invalid_json', elapsedMs: elapsed() };
    }

    const outcome = normalizeAzureResponse(body);

    if (outcome.kind === 'success') {
      return { kind: 'success', assessment: outcome.assessment, snr: outcome.snr, elapsedMs: elapsed() };
    }

    if (outcome.kind === 'no_result') {
      return { kind: 'no_result', recognitionStatus: outcome.recognitionStatus, elapsedMs: elapsed() };
    }

    return {
      kind: 'upstream_error',
      httpStatus: response.status,
      detail: `recognition_${outcome.recognitionStatus}`.slice(0, 60),
      elapsedMs: elapsed()
    };
  } catch {
    // AbortError (timeout) or a network failure. We cannot tell whether Azure processed it.
    return { kind: 'timeout', elapsedMs: elapsed() };
  } finally {
    clearTimeout(timer);
  }
};
