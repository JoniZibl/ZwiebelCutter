/**
 * Sammelt die Lizenzen aller mitgelieferten Bausteine in public/licenses.txt
 * (wird in der App unter Hilfe → Lizenzen angezeigt). Läuft bei jedem Build.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages;

/** Bausteine, die nicht über npm kommen (Modelle werden zur Laufzeit geladen) */
const extra = [
  ['Whisper (Spracherkennung, ONNX-Fassung von onnx-community)', 'MIT', 'https://huggingface.co/onnx-community/whisper-base'],
  ['MediaPipe Selfie Segmenter / BlazeFace (Modelle)', 'Apache-2.0', 'https://ai.google.dev/edge/mediapipe'],
  ['RNNoise (Rauschunterdrückung)', 'BSD-3-Clause', 'https://github.com/xiph/rnnoise'],
  ['FFmpeg (in @ffmpeg/core, mit x264)', 'GPL-2.0-or-later', 'https://ffmpeg.org/legal.html'],
];

const lic = (dir) => {
  if (!existsSync(dir)) return '';
  const f = readdirSync(dir).find((x) => /^(licen[cs]e|copying|notice)(\.|$|-)/i.test(x));
  return f ? readFileSync(join(dir, f), 'utf8').trim() : '';
};

const own = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const out = [
  `ZwiebelCutter ${own.version} – von Jonathan Zibler`,
  `Lizenz: ${own.license} (siehe LICENSE im Quellcode: https://github.com/JoniZibl/ZwiebelCutter)`,
  '',
  'ZwiebelCutter enthält bzw. lädt die folgenden Bausteine Dritter. Vielen Dank an alle Autorinnen und Autoren!',
  '',
  '== Modelle und Bibliotheken außerhalb von npm ==',
  ...extra.map(([n, l, u]) => `- ${n}: ${l} – ${u}`),
  '',
];
const seen = new Set();
const entries = Object.entries(lock)
  .filter(([k, v]) => k.startsWith('node_modules/') && !v.dev && !v.devOptional)
  .map(([k, v]) => ({ name: k.slice(k.lastIndexOf('node_modules/') + 13), dir: join(root, k), v }))
  .filter((e) => !seen.has(e.name) && seen.add(e.name))
  .sort((a, b) => a.name.localeCompare(b.name));
out.push(`== npm-Pakete (${entries.length}) ==`, '');
for (const e of entries) {
  const pj = existsSync(join(e.dir, 'package.json')) ? JSON.parse(readFileSync(join(e.dir, 'package.json'), 'utf8')) : {};
  const home = pj.homepage || (typeof pj.repository === 'string' ? pj.repository : pj.repository?.url) || '';
  out.push(`--- ${e.name} ${e.v.version ?? ''} · ${e.v.license ?? pj.license ?? 'unbekannt'}${home ? ' · ' + home : ''}`);
  const text = lic(e.dir);
  if (text) out.push(text);
  out.push('');
}
writeFileSync(join(root, 'public', 'licenses.txt'), out.join('\n'));
console.log(`licenses.txt: ${entries.length} Pakete`);
