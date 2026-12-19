/**
 * Leise Klänge für Aktionen – komplett im Browser erzeugt (Web Audio), keine Dateien.
 * Sehr dezent gemischt; abschaltbar unter Ansicht → „Leise Klänge“.
 */
import { ui } from '../state/uiStore';

let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let lastAt: Record<string, number> = {};

function audio(): { ctx: AudioContext; out: GainNode } | null {
  if (!ui().uiSounds) return null;
  try {
    if (!ctx) {
      ctx = new AudioContext({ latencyHint: 'interactive' });
      out = ctx.createGain();
      out.gain.value = 0.22;
      out.connect(ctx.destination);
    }
    if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    return { ctx, out: out! };
  } catch {
    return null;
  }
}

/** Mindestabstand je Klang, damit schnelle Folgen nicht „rattern“ */
function gate(name: string, ms: number) {
  const now = performance.now();
  if (now - (lastAt[name] ?? 0) < ms) return false;
  lastAt[name] = now;
  return true;
}

function tone(a: { ctx: AudioContext; out: GainNode }, freq: number, at: number, dur: number, vol: number, type: OscillatorType = 'sine', bend = 1) {
  const o = a.ctx.createOscillator();
  const g = a.ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  if (bend !== 1) o.frequency.exponentialRampToValueAtTime(freq * bend, at + dur);
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(vol, at + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(a.out);
  o.start(at);
  o.stop(at + dur + 0.02);
}

function noise(a: { ctx: AudioContext; out: GainNode }, at: number, dur: number, vol: number, freq: number, q = 1.2) {
  const n = Math.round(a.ctx.sampleRate * dur);
  const buf = a.ctx.createBuffer(1, n, a.ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
  const src = a.ctx.createBufferSource();
  src.buffer = buf;
  const f = a.ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  const g = a.ctx.createGain();
  g.gain.value = vol;
  src.connect(f).connect(g).connect(a.out);
  src.start(at);
}

export const sound = {
  /** Schneiden: kurzes, helles „Schnipp“ */
  cut() {
    const a = audio();
    if (!a || !gate('cut', 60)) return;
    const t = a.ctx.currentTime + 0.005;
    noise(a, t, 0.05, 0.9, 5200, 2.5);
    tone(a, 1900, t, 0.05, 0.08, 'triangle', 0.6);
  },
  /** Einrasten: winziger Tick */
  snap() {
    const a = audio();
    if (!a || !gate('snap', 90)) return;
    const t = a.ctx.currentTime + 0.003;
    tone(a, 2400, t, 0.025, 0.07, 'sine', 0.8);
  },
  /** Etwas Neues kommt dazu (Clip, Text, Import): weiches „Plopp“ */
  pop() {
    const a = audio();
    if (!a || !gate('pop', 120)) return;
    const t = a.ctx.currentTime + 0.005;
    tone(a, 420, t, 0.12, 0.16, 'sine', 1.9);
  },
  /** Fertig (Export): heller Akkord, sanft gebrochen */
  done() {
    const a = audio();
    if (!a || !gate('done', 800)) return;
    const t = a.ctx.currentTime + 0.01;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(a, f, t + i * 0.07, 1.1 - i * 0.12, 0.07, 'sine'));
  },
  /** Rückgängig: kurzer, abfallender Ton */
  undo() {
    const a = audio();
    if (!a || !gate('undo', 120)) return;
    const t = a.ctx.currentTime + 0.004;
    tone(a, 700, t, 0.09, 0.07, 'sine', 0.7);
  },
};
