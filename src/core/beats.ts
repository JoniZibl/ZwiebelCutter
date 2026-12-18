/**
 * Takt-Erkennung (Spektralfluss → Tempo per Autokorrelation → Schläge per dynamischer Programmierung nach Ellis 2007)
 * und automatisches Absenken der Musik unter Sprache („Ducking“). Alles rein, ohne DOM.
 */
import { fft } from './multicam';
import type { Keyframe } from './types';

/** Einsatzstärke je Analyse-Bild (fps = sr / hop), mittelwertbereinigt, ≥ 0, auf 1 normiert */
export function spectralFlux(pcm: Float32Array, sr: number, hop = Math.round(sr / 100), win = 1024): Float32Array {
  // Bild f „sieht“ das Fenster, das kurz nach f·hop endet: ein Einsatz wird erkannt, sobald er im Fenster
  // spürbar wird (Hann-Rand ≈ 80 % des Fensters) – so stimmt die Zeit f/fps mit dem Einsatz überein
  const lead = Math.round(win * 0.8);
  const frames = Math.max(0, Math.floor(pcm.length / hop));
  const env = new Float32Array(frames);
  const bins = Math.min(win / 2, Math.round((8000 / sr) * win));
  const re = new Float64Array(win);
  const im = new Float64Array(win);
  const hann = new Float64Array(win).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / win));
  let prev = new Float64Array(bins);
  let cur = new Float64Array(bins);
  for (let f = 0; f < frames; f++) {
    const o = f * hop - lead;
    for (let i = 0; i < win; i++) {
      const j = o + i;
      re[i] = j >= 0 && j < pcm.length ? pcm[j] * hann[i] : 0;
      im[i] = 0;
    }
    fft(re, im);
    let flux = 0;
    for (let k = 1; k < bins; k++) {
      cur[k] = Math.log1p(100 * Math.hypot(re[k], im[k]));
      const d = cur[k] - prev[k];
      if (d > 0 && f > 0) flux += d;
    }
    env[f] = flux;
    [prev, cur] = [cur, prev];
  }
  // lokalen Mittelwert (±0,25 s) abziehen → nur echte Einsätze bleiben
  const fps = sr / hop;
  const w = Math.max(1, Math.round(fps * 0.25));
  const out = new Float32Array(frames);
  let acc = 0;
  for (let i = 0; i < Math.min(frames, w); i++) acc += env[i];
  for (let i = 0; i < frames; i++) {
    if (i + w < frames) acc += env[i + w];
    if (i - w - 1 >= 0) acc -= env[i - w - 1];
    const n = Math.min(frames - 1, i + w) - Math.max(0, i - w) + 1;
    out[i] = Math.max(0, env[i] - acc / n);
  }
  let max = 0;
  for (const v of out) max = Math.max(max, v);
  if (max > 0) for (let i = 0; i < frames; i++) out[i] /= max;
  return out;
}

/** Tempo in BPM aus der Einsatzkurve; bevorzugt Werte um 120 BPM (Halbe/Doppelte sind sonst gleich gut) */
export function estimateTempo(env: Float32Array, fps: number, minBpm = 60, maxBpm = 200): { bpm: number; period: number; confidence: number } {
  const minLag = Math.max(1, Math.floor((60 * fps) / maxBpm));
  const maxLag = Math.min(env.length - 1, Math.ceil((60 * fps) / minBpm));
  if (maxLag <= minLag) return { bpm: 120, period: (60 * fps) / 120, confidence: 0 };
  const ac = new Float64Array(maxLag + 2);
  let zero = 0;
  for (let i = 0; i < env.length; i++) zero += env[i] * env[i];
  for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
    let s = 0;
    for (let i = lag; i < env.length; i++) s += env[i] * env[i - lag];
    ac[lag] = s / (env.length - lag);
  }
  let best = minLag;
  let bestV = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = (60 * fps) / lag;
    const wgt = Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.9) ** 2);
    const v = ac[lag] * wgt;
    if (v > bestV) {
      bestV = v;
      best = lag;
    }
  }
  // parabolische Verfeinerung
  const a = ac[best - 1] ?? 0;
  const b = ac[best];
  const c = ac[best + 1] ?? 0;
  const den = a - 2 * b + c;
  const period = best + (den !== 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den)) : 0);
  const confidence = zero > 0 ? Math.max(0, Math.min(1, b / (zero / env.length))) : 0;
  return { bpm: (60 * fps) / period, period, confidence };
}

/** Schlagzeitpunkte (Sekunden ab Kurvenbeginn) */
export function trackBeats(env: Float32Array, fps: number, period: number, tightness = 100): number[] {
  const n = env.length;
  if (!n || period <= 1) return [];
  const score = new Float64Array(n);
  const back = new Int32Array(n).fill(-1);
  const lo = Math.round(period / 2);
  const hi = Math.round(period * 2);
  for (let t = 0; t < n; t++) {
    let best = 0;
    let arg = -1;
    for (let p = t - hi; p <= t - lo; p++) {
      if (p < 0) continue;
      const v = score[p] - tightness * Math.log((t - p) / period) ** 2;
      if (arg < 0 || v > best) {
        best = v;
        arg = p;
      }
    }
    score[t] = env[t] + (arg >= 0 ? best : 0);
    back[t] = arg;
  }
  // bestes Ende im letzten Takt
  let end = n - 1;
  for (let t = Math.max(0, n - Math.round(period)); t < n; t++) if (score[t] > score[end]) end = t;
  const beats: number[] = [];
  for (let t = end; t >= 0; t = back[t]) beats.push(t / fps);
  return beats.reverse();
}

/** Zusammenhängende Bereiche verschmelzen, wenn die Lücke kleiner als `gap` ist */
export function mergeRanges(r: [number, number][], gap: number): [number, number][] {
  const s = [...r].sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const [a, b] of s) {
    const last = out[out.length - 1];
    if (last && a - last[1] <= gap) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/**
 * Lautstärke-Keyframes (clip-relative Frames), die die Musik während `speech` (Sekunden relativ zum Clipbeginn)
 * auf `base * duck` absenken. attack/release in Sekunden.
 */
export function duckKeys(speech: [number, number][], durFrames: number, fps: number, base: number, duck: number, attack = 0.2, release = 0.5): Keyframe[] {
  const ranges = mergeRanges(speech, attack + release);
  const pts: { f: number; v: number }[] = [];
  const low = base * duck;
  for (const [a, b] of ranges) {
    const fa = Math.round(a * fps);
    const fb = Math.round(b * fps);
    if (fb <= 0 || fa >= durFrames) continue;
    pts.push({ f: Math.round((a - attack) * fps), v: base }, { f: fa, v: low }, { f: fb, v: low }, { f: Math.round((b + release) * fps), v: base });
  }
  const out: Keyframe[] = [];
  for (const p of pts) {
    const f = Math.max(0, Math.min(durFrames - 1, p.f));
    const last = out[out.length - 1];
    if (last && f <= last.frame) {
      last.value = Math.min(last.value, p.v); // überlappend: leiser gewinnt
      continue;
    }
    out.push({ frame: f, value: p.v, easing: 'easeInOut' });
  }
  return out;
}
