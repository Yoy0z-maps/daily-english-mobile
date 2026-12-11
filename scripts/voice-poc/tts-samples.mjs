// Generates Google TTS samples for voice selection (PRD Q-01).
// Usage: node --env-file=.env scripts/voice-poc/tts-samples.mjs [--out <dir>] [--per-gender 4]
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { DEFAULT_OUT_DIR, SAMPLE_TEXTS, ensureDir, listGoogleVoices, synthesizeGoogle } from './lib.mjs';

const { values } = parseArgs({
  options: {
    out: { type: 'string', default: path.join(DEFAULT_OUT_DIR, 'tts-samples') },
    'per-gender': { type: 'string', default: '4' }
  }
});

const perGender = Number(values['per-gender']);
const outDir = await ensureDir(values.out);

// Families compared for Q-01. Order inside each list is a preference, not a requirement.
const FAMILIES = [
  {
    key: 'chirp3-hd',
    match: (name) => name.includes('Chirp3-HD'),
    preferred: {
      FEMALE: ['Aoede', 'Kore', 'Leda', 'Zephyr', 'Autonoe', 'Callirrhoe'],
      MALE: ['Puck', 'Charon', 'Fenrir', 'Orus', 'Iapetus', 'Achird']
    }
  },
  {
    key: 'neural2',
    match: (name) => name.includes('Neural2'),
    preferred: { FEMALE: ['F', 'C', 'H', 'E', 'G'], MALE: ['D', 'J', 'A', 'I'] }
  }
];

const voices = (await listGoogleVoices('en-US')).filter((voice) => voice.languageCodes?.includes('en-US'));
console.log(`en-US voices available: ${voices.length}`);

const picks = [];
for (const family of FAMILIES) {
  const familyVoices = voices.filter((voice) => family.match(voice.name));
  console.log(`  ${family.key}: ${familyVoices.length}`);
  for (const gender of ['FEMALE', 'MALE']) {
    const ofGender = familyVoices.filter((voice) => voice.ssmlGender === gender);
    const suffix = (voice) => voice.name.split('-').pop();
    const ordered = [
      ...family.preferred[gender]
        .map((want) => ofGender.find((voice) => suffix(voice) === want))
        .filter(Boolean),
      ...ofGender.filter((voice) => !family.preferred[gender].includes(suffix(voice)))
    ];
    for (const voice of ordered.slice(0, perGender)) {
      picks.push({ family: family.key, gender, name: voice.name });
    }
  }
}

let characters = 0;
const rows = [];
for (const pick of picks) {
  const files = {};
  for (const [target, text] of Object.entries(SAMPLE_TEXTS)) {
    const mp3 = await synthesizeGoogle({ text, voiceName: pick.name });
    characters += text.length;
    const fileName = `${pick.name}_${target}.mp3`;
    await writeFile(path.join(outDir, fileName), mp3);
    files[target] = fileName;
  }
  rows.push({ ...pick, files });
  console.log(`  generated ${pick.name} (${pick.gender.toLowerCase()})`);
}

const escapeHtml = (value) =>
  value.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]);

const tableFor = (gender) => `
  <h2>${gender === 'FEMALE' ? '여성' : '남성'}</h2>
  <table>
    <tr><th>음성</th>${Object.entries(SAMPLE_TEXTS)
      .map(([target, text]) => `<th>${target}<br><small>${escapeHtml(text)}</small></th>`)
      .join('')}</tr>
    ${rows
      .filter((row) => row.gender === gender)
      .map(
        (row) => `<tr><td><b>${row.name}</b><br><small>${row.family}</small></td>${Object.keys(SAMPLE_TEXTS)
          .map((target) => `<td><audio controls preload="none" src="${row.files[target]}"></audio></td>`)
          .join('')}</tr>`
      )
      .join('\n')}
  </table>`;

await writeFile(
  path.join(outDir, 'index.html'),
  `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>TTS 음성 후보</title>
<style>body{font-family:-apple-system,sans-serif;margin:24px;color:#1f2937}table{border-collapse:collapse;margin-bottom:32px}
th,td{border:1px solid #e5e7eb;padding:8px 10px;text-align:left;vertical-align:top}th{background:#f9fafb}audio{width:220px}</style>
</head><body><h1>Google TTS 음성 후보 (Q-01)</h1>
<p>여성·남성 각 1개를 골라 주세요. 두 음성은 같은 계열(Chirp 3: HD 또는 Neural2)이 좋습니다.</p>
${tableFor('FEMALE')}${tableFor('MALE')}</body></html>`
);

console.log(`\n${rows.length} voices × ${Object.keys(SAMPLE_TEXTS).length} targets, ${characters} characters`);
console.log(`Open: ${path.join(outDir, 'index.html')}`);
