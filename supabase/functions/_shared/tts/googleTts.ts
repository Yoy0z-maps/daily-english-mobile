// Google Cloud Text-to-Speech REST client (API key auth, D-15).

export type TtsErrorCode =
  | 'TTS_TIMEOUT'
  | 'TTS_NETWORK_ERROR'
  | 'TTS_RATE_LIMITED'
  | 'TTS_AUTH_ERROR'
  | 'TTS_INVALID_REQUEST'
  | 'TTS_UPSTREAM_ERROR'
  | 'TTS_EMPTY_AUDIO';

export class TtsError extends Error {
  constructor(
    readonly code: TtsErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'TtsError';
  }
}

const SYNTHESIZE_URL = 'https://texttospeech.googleapis.com/v1/text:synthesize';

const decodeBase64 = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));

const codeForStatus = (status: number): TtsErrorCode => {
  if (status === 429) return 'TTS_RATE_LIMITED';
  if (status === 401 || status === 403) return 'TTS_AUTH_ERROR';
  if (status === 400) return 'TTS_INVALID_REQUEST';
  return 'TTS_UPSTREAM_ERROR';
};

export const synthesizeSpeech = async ({
  apiKey,
  text,
  voiceName,
  languageCode = 'en-US',
  timeoutMs = 20000
}: {
  apiKey: string;
  text: string;
  voiceName: string;
  languageCode?: string;
  timeoutMs?: number;
}): Promise<Uint8Array> => {
  let response: Response;

  try {
    response = await fetch(SYNTHESIZE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        // Header, not ?key=, so the key never appears in URLs or request logs.
        'X-Goog-Api-Key': apiKey
      },
      body: JSON.stringify({
        input: { text },
        voice: { languageCode, name: voiceName },
        audioConfig: { audioEncoding: 'MP3' }
      }),
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (error) {
    const isTimeout = error instanceof DOMException && error.name === 'TimeoutError';
    throw new TtsError(isTimeout ? 'TTS_TIMEOUT' : 'TTS_NETWORK_ERROR', String(error));
  }

  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 300);
    throw new TtsError(codeForStatus(response.status), `Google TTS ${response.status}: ${detail}`);
  }

  const body = (await response.json().catch(() => null)) as { audioContent?: unknown } | null;

  if (typeof body?.audioContent !== 'string' || body.audioContent === '') {
    throw new TtsError('TTS_EMPTY_AUDIO', 'Google TTS returned no audio');
  }

  return decodeBase64(body.audioContent);
};
