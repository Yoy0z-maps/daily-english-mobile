// Azure pronunciation assessment PoC (PRD Phase 0).
// Default: synthesizes 16 kHz mono LINEAR16 speech with Google TTS and assesses it against reference texts.
// Own recording: node --env-file=.env scripts/voice-poc/azure-assess.mjs --wav my.wav --text "Let's narrow down our options."
//   (macOS conversion: afconvert -f WAVE -d LEI16@16000 -c 1 input.m4a my.wav)
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { DEFAULT_OUT_DIR, assessAzure, ensureDir, readWavInfo, synthesizeGoogle } from './lib.mjs';

const { values } = parseArgs({
  options: {
    out: { type: 'string', default: path.join(DEFAULT_OUT_DIR, 'azure') },
    voice: { type: 'string', default: 'en-US-Chirp3-HD-Aoede' },
    wav: { type: 'string' },
    text: { type: 'string' }
  }
});

const outDir = await ensureDir(values.out);

// spoken = what the audio says, reference = what Azure grades against.
const CASES = [
  { id: 'exact-sentence', spoken: "Let's narrow down our options.", reference: "Let's narrow down our options." },
  { id: 'omission', spoken: "Let's narrow our options.", reference: "Let's narrow down our options." },
  { id: 'insertion', spoken: "Let's narrow down all of our options.", reference: "Let's narrow down our options." },
  { id: 'exact-example', spoken: 'We narrowed the list down to three candidates.', reference: 'We narrowed the list down to three candidates.' },
  // Phoneme coverage for the IPA key list (PRD 6.4).
  { id: 'ipa-1', spoken: 'The quick brown fox jumps over the lazy dog.', reference: 'The quick brown fox jumps over the lazy dog.' },
  { id: 'ipa-2', spoken: 'She thought the weather was pleasant enough for a long walk.', reference: 'She thought the weather was pleasant enough for a long walk.' },
  { id: 'ipa-3', spoken: 'I usually measure the treasure with a ruler at noon.', reference: 'I usually measure the treasure with a ruler at noon.' },
  { id: 'ipa-4', spoken: 'The boy made a choice to join the tour by boat.', reference: 'The boy made a choice to join the tour by boat.' },
  { id: 'ipa-5', spoken: 'Could you put the good book on the hook near the church?', reference: 'Could you put the good book on the hook near the church?' },
  { id: 'ipa-6', spoken: 'Their father bought a hot cup of coffee and a pear.', reference: 'Their father bought a hot cup of coffee and a pear.' },
  { id: 'ipa-7', spoken: 'Vivid yellow birds sing while the thin rain falls.', reference: 'Vivid yellow birds sing while the thin rain falls.' }
];

const cases = values.wav
  ? [{ id: path.basename(values.wav, path.extname(values.wav)), wavPath: values.wav, reference: values.text }]
  : CASES;

if (values.wav && !values.text) {
  throw new Error('--text "<reference sentence>" is required with --wav');
}

const ipaSymbols = new Map();
const fmt = (score) => (typeof score === 'number' ? score.toFixed(0).padStart(3) : '  -');

for (const testCase of cases) {
  const wav = testCase.wavPath
    ? await readFile(testCase.wavPath)
    : await synthesizeGoogle({ text: testCase.spoken, voiceName: values.voice, encoding: 'LINEAR16', sampleRateHertz: 16000 });
  const info = readWavInfo(wav);
  const result = await assessAzure({ wav, referenceText: testCase.reference, sampleRate: info?.sampleRate ?? 16000 });
  await writeFile(path.join(outDir, `${testCase.id}.json`), JSON.stringify(result.json ?? result.raw, null, 2));

  console.log(`\n=== ${testCase.id}: HTTP ${result.status}, ${result.latencyMs} ms, audio ${info?.durationMs ?? '?'} ms ` +
    `(${info?.sampleRate} Hz, ${info?.channels} ch, ${info?.bitsPerSample} bit)`);
  if (!result.json) {
    console.log(result.raw);
    continue;
  }
  const best = result.json.NBest?.[0];
  console.log(`RecognitionStatus=${result.json.RecognitionStatus} Display="${best?.Display ?? result.json.DisplayText ?? ''}"`);
  if (!best) {
    continue;
  }
  const pa = best.PronunciationAssessment ?? best;
  console.log(`Pron=${fmt(pa.PronScore)} Accuracy=${fmt(pa.AccuracyScore)} Fluency=${fmt(pa.FluencyScore)} Completeness=${fmt(pa.CompletenessScore)}`);
  for (const word of best.Words ?? []) {
    const wpa = word.PronunciationAssessment ?? word;
    const phonemes = (word.Phonemes ?? [])
      .map((phoneme) => {
        const score = (phoneme.PronunciationAssessment ?? phoneme).AccuracyScore;
        const symbols = ipaSymbols.get(phoneme.Phoneme) ?? new Set();
        symbols.add(word.Word.toLowerCase());
        ipaSymbols.set(phoneme.Phoneme, symbols);
        return `${phoneme.Phoneme}:${fmt(score).trim()}`;
      })
      .join(' ');
    console.log(`  ${word.Word.padEnd(12)} ${fmt(wpa.AccuracyScore)} ${String(wpa.ErrorType ?? '').padEnd(16)} ${phonemes}`);
  }
}

const symbolList = [...ipaSymbols.entries()]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([symbol, words]) => ({ symbol, codePoints: [...symbol].map((c) => `U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`), examples: [...words].slice(0, 4) }));
await writeFile(path.join(outDir, 'ipa-symbols.json'), JSON.stringify(symbolList, null, 2));
console.log(`\nIPA symbols seen (${symbolList.length}): ${symbolList.map((item) => item.symbol).join(' ')}`);
console.log(`Raw responses: ${outDir}`);
