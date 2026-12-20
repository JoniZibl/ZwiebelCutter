/**
 * Erzeugt alle Testmedien für die Browser-Tests – nichts davon liegt im Repository.
 * Braucht: ffmpeg, espeak-ng (Sprache für Untertitel-Tests), Internet für ein
 * Testfoto (MediaPipe-Testdaten, Apache-2.0). Ausgabe: e2e/.media/
 *
 *   node e2e/make-media.mjs          (nur fehlende Dateien)
 *   node e2e/make-media.mjs --force  (alles neu)
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const D = join(here, '.media');
const MC = join(D, 'mc');
mkdirSync(MC, { recursive: true });
const force = process.argv.includes('--force');

const ff = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { cwd: D, stdio: 'inherit' });
const need = (f) => force || !existsSync(join(D, f));
const step = (f, fn) => {
  if (!need(f)) return;
  process.stdout.write(`· ${f}\n`);
  fn();
};

/** 16-Bit-Mono-WAV schreiben (ersetzt numpy) */
function wav(file, sr, samples) {
  const n = samples.length;
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24);
  b.writeUInt32LE(sr * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  writeFileSync(join(D, file), b);
}
/** reproduzierbares Rauschen */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    // Box-Muller aus zwei Gleichverteilten
    const u = (s / 2 ** 32) || 1e-9;
    s = (s * 1664525 + 1013904223) >>> 0;
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * (s / 2 ** 32));
  };
}

// ── Grundclips ──
step('clip_h264.mp4', () => ff('-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '12', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '30', '-c:a', 'aac', '-b:a', '128k', 'clip_h264.mp4'));
step('clip_vp9.webm', () => ff('-f', 'lavfi', '-i', 'mandelbrot=size=1280x720:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=44100', '-t', '8', '-c:v', 'libvpx-vp9', '-b:v', '1M', '-deadline', 'realtime', '-cpu-used', '8', '-c:a', 'libopus', 'clip_vp9.webm'));
step('tone.mp3', () => ff('-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=44100', '-t', '5', '-b:a', '128k', 'tone.mp3'));
step('a.mp4', () => ff('-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', 'a.mp4'));
step('subs.srt', () => copyFileSync(join(here, '..', 'test-media', 'subs.srt'), join(D, 'subs.srt')));
// verwackeltes Standbild für die Stabilisierung
step('shaky.mp4', () => {
  ff('-f', 'lavfi', '-i', 'mandelbrot=s=1600x900:start_scale=1.2', '-frames:v', '1', 'shaky_still.png');
  ff('-loop', '1', '-framerate', '30', '-i', 'shaky_still.png', '-t', '4', '-vf', 'crop=1280:720:160+60*sin(t*1.3)+25*sin(t*17)+15*sin(t*29):90+20*sin(t*0.9)+22*cos(t*19)+12*sin(t*31),format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', 'shaky.mp4');
});

// ── mc/: Mehrkamera, Sprache, Musik, Bilder ──
for (const c of ['red', 'green', 'blue']) step(`mc/img_${c}.png`, () => ff('-f', 'lavfi', '-i', `color=c=${c}:s=640x360`, '-frames:v', '1', `mc/img_${c}.png`));
step('mc/music.wav', () => ff('-f', 'lavfi', '-i', "aevalsrc='0.8*sin(2*PI*55*t)*exp(-mod(t-0.25,0.5)*18)*gte(t,0.25)+0.15*sin(2*PI*220*t)+0.1*sin(2*PI*277*t)':s=44100:d=20", '-ac', '2', 'mc/music.wav'));
step('mc/camA.mp4', () => {
  // gemeinsamer Ton mit Klicks zu unregelmäßigen Zeiten → Kamera B startet 2,5 s später
  const sr = 48000;
  const x = new Float32Array(14 * sr);
  const r = rng(1);
  for (let i = 0; i < x.length; i++) x[i] = r() * 0.01;
  for (const t of [0.7, 1.9, 2.4, 3.8, 5.1, 5.5, 6.9, 8.2, 9.0, 10.4, 11.3, 12.6]) {
    const i0 = Math.round(t * sr);
    for (let k = 0; k < 4000; k++) x[i0 + k] += 0.8 * Math.sin((2 * Math.PI * 900 * k) / sr) * Math.exp(-k / 800);
  }
  wav('mc/ev.wav', sr, x);
  ff('-f', 'lavfi', '-i', 'color=c=0xd02020:s=640x360:r=30:d=10', '-ss', '0', '-t', '10', '-i', 'mc/ev.wav', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', 'mc/camA.mp4');
  ff('-f', 'lavfi', '-i', 'color=c=0x2040e0:s=640x360:r=30:d=10', '-ss', '2.5', '-t', '10', '-i', 'mc/ev.wav', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', 'mc/camB.mp4');
});
step('mc/talk.mp4', () => {
  // „Sprache“ mit Pausen für Stille-Erkennung und Szenen
  const sr = 48000;
  const x = new Float32Array(9 * sr);
  const r = rng(2);
  for (let i = 0; i < x.length; i++) x[i] = r() * 0.002;
  for (const [a, b] of [[0, 1.5], [2.8, 4.0], [4.3, 5.5], [7.0, 9.0]]) {
    for (let i = Math.round(a * sr); i < Math.round(b * sr) && i < x.length; i++) {
      const t = (i - Math.round(a * sr)) / sr;
      x[i] += 0.3 * Math.sin(2 * Math.PI * 220 * t) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 3 * t));
    }
  }
  wav('mc/talk.wav', sr, x);
  ff('-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=3', '-f', 'lavfi', '-i', 'color=c=0x228833:s=640x360:r=30:d=3', '-f', 'lavfi', '-i', 'mandelbrot=s=640x360:r=30', '-i', 'mc/talk.wav', '-filter_complex', '[2:v]trim=duration=3,setpts=PTS-STARTPTS[m];[0:v][1:v][m]concat=n=3:v=1[v]', '-map', '[v]', '-map', '3:a', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', 'mc/talk.mp4');
});
step('mc/speech.mp4', () => {
  const say = (f, txt) => execFileSync('espeak-ng', ['-v', 'de', '-s', '140', '-w', join(MC, f), txt]);
  say('s1.wav', 'Hallo und herzlich willkommen zu diesem kurzen Video.');
  say('s2.wav', 'Heute zeige ich euch, wie man Untertitel automatisch erstellt.');
  say('s3.wav', 'Viel Spaß beim Schneiden mit der Zwiebel.');
  ff('-i', 'mc/s1.wav', '-i', 'mc/s2.wav', '-i', 'mc/s3.wav', '-filter_complex', '[0]apad=pad_dur=1[a];[1]apad=pad_dur=1[b];[a][b][2]concat=n=3:v=0:a=1,aresample=48000[o]', '-map', '[o]', 'mc/speech.wav');
  ff('-f', 'lavfi', '-i', 'color=c=0x303050:s=640x360:r=30', '-i', 'mc/speech.wav', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', 'mc/speech.mp4');
});
step('mc/person.mp4', () => {
  // Testfoto aus den MediaPipe-Testdaten (Apache-2.0), wandert durchs Bild
  const jpg = join(MC, 'portrait.jpg');
  if (!existsSync(jpg)) execFileSync('curl', ['-sSfL', '-o', jpg, 'https://storage.googleapis.com/mediapipe-assets/portrait.jpg']);
  ff('-f', 'lavfi', '-i', 'color=c=0x2a8040:s=1280x720:d=4:r=30', '-loop', '1', '-i', 'mc/portrait.jpg', '-filter_complex', "[1]scale=-2:720,format=yuv420p[p];[0][p]overlay=x='100+t*120':y=0:shortest=1", '-t', '4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', 'mc/person.mp4');
});
console.log('Testmedien bereit:', D);
