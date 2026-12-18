/**
 * Audio-Effektkette in reinem TypeScript (ohne Web Audio): läuft identisch im
 * AudioWorklet der Vorschau und im Export-Worker → Vorschau = Export.
 *
 * Reihenfolge: Noise Gate → Equalizer (Biquads) → Kompressor → Limiter.
 * Alle Pegel in dBFS, Zeiten in Millisekunden.
 */
import type { AudioFx, EqBand, EqBandType } from './types';

export const dbToLin = (db: number) => Math.pow(10, db / 20);
export const linToDb = (v: number) => (v <= 1e-9 ? -180 : 20 * Math.log10(v));

export function defaultEqBands(): EqBand[] {
  return [
    { type: 'highpass', on: false, freq: 80, gain: 0, q: 0.71 },
    { type: 'lowshelf', on: true, freq: 120, gain: 0, q: 0.71 },
    { type: 'peak', on: true, freq: 450, gain: 0, q: 1 },
    { type: 'peak', on: true, freq: 2500, gain: 0, q: 1 },
    { type: 'highshelf', on: true, freq: 8000, gain: 0, q: 0.71 },
    { type: 'lowpass', on: false, freq: 18000, gain: 0, q: 0.71 },
  ];
}

export function defaultAudioFx(): AudioFx {
  return {
    eq: { enabled: false, bands: defaultEqBands() },
    gate: {
      enabled: false,
      threshold: -50,
      range: -40,
      attack: 1,
      hold: 50,
      release: 120,
    },
    comp: {
      enabled: false,
      threshold: -18,
      ratio: 3,
      knee: 6,
      attack: 10,
      release: 120,
      makeup: 0,
    },
    limiter: { enabled: false, ceiling: -1, release: 80 },
  };
}

export function fxActive(fx: AudioFx | null | undefined): boolean {
  return !!fx && (fx.eq.enabled || fx.gate.enabled || fx.comp.enabled || fx.limiter.enabled);
}

// ------------------------------------------------------------------ Biquad

export type Coefs = [number, number, number, number, number];

/** RBJ-Cookbook-Koeffizienten (normiert, a0 = 1): b0 b1 b2 a1 a2 */
export function biquadCoefs(type: EqBandType, freq: number, gainDb: number, q: number, sr: number): Coefs {
  const f = Math.max(10, Math.min(freq, sr * 0.49));
  const w = (2 * Math.PI * f) / sr;
  const cw = Math.cos(w),
    sw = Math.sin(w);
  const Q = Math.max(0.1, q);
  const alpha = sw / (2 * Q);
  const A = Math.pow(10, gainDb / 40);
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  switch (type) {
    case 'highpass':
      b0 = (1 + cw) / 2;
      b1 = -(1 + cw);
      b2 = (1 + cw) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cw;
      a2 = 1 - alpha;
      break;
    case 'lowpass':
      b0 = (1 - cw) / 2;
      b1 = 1 - cw;
      b2 = (1 - cw) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cw;
      a2 = 1 - alpha;
      break;
    case 'peak':
      b0 = 1 + alpha * A;
      b1 = -2 * cw;
      b2 = 1 - alpha * A;
      a0 = 1 + alpha / A;
      a1 = -2 * cw;
      a2 = 1 - alpha / A;
      break;
    case 'lowshelf': {
      const s = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 - (A - 1) * cw + s);
      b1 = 2 * A * (A - 1 - (A + 1) * cw);
      b2 = A * (A + 1 - (A - 1) * cw - s);
      a0 = A + 1 + (A - 1) * cw + s;
      a1 = -2 * (A - 1 + (A + 1) * cw);
      a2 = A + 1 + (A - 1) * cw - s;
      break;
    }
    case 'highshelf': {
      const s = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 + (A - 1) * cw + s);
      b1 = -2 * A * (A - 1 + (A + 1) * cw);
      b2 = A * (A + 1 + (A - 1) * cw - s);
      a0 = A + 1 - (A - 1) * cw + s;
      a1 = 2 * (A - 1 - (A + 1) * cw);
      a2 = A + 1 - (A - 1) * cw - s;
      break;
    }
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}

/** Betragsfrequenzgang (dB) eines Biquads bei f */
export function biquadResponseDb(c: Coefs, f: number, sr: number): number {
  const w = (2 * Math.PI * f) / sr;
  const cr1 = Math.cos(w),
    ci1 = -Math.sin(w),
    cr2 = Math.cos(2 * w),
    ci2 = -Math.sin(2 * w);
  const nr = c[0] + c[1] * cr1 + c[2] * cr2,
    ni = c[1] * ci1 + c[2] * ci2;
  const dr = 1 + c[3] * cr1 + c[4] * cr2,
    di = c[3] * ci1 + c[4] * ci2;
  return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di));
}

/** Gesamtfrequenzgang des EQ (dB) – für die Kurvenanzeige */
export function eqResponseDb(bands: EqBand[], f: number, sr = 48000): number {
  let db = 0;
  for (const b of bands) if (bandActive(b)) db += biquadResponseDb(biquadCoefs(b.type, b.freq, b.gain, b.q, sr), f, sr);
  return db;
}

function bandActive(b: EqBand) {
  if (!b.on) return false;
  return b.type === 'highpass' || b.type === 'lowpass' || Math.abs(b.gain) > 0.01;
}

/** Stereo-Biquad (Transposed Direct Form II) */
class Biquad {
  c: Coefs = [1, 0, 0, 0, 0];
  private z1 = [0, 0];
  private z2 = [0, 0];
  process(x: Float32Array, ch: number, n: number) {
    const [b0, b1, b2, a1, a2] = this.c;
    let z1 = this.z1[ch],
      z2 = this.z2[ch];
    for (let i = 0; i < n; i++) {
      const v = x[i];
      const y = b0 * v + z1;
      z1 = b1 * v - a1 * y + z2;
      z2 = b2 * v - a2 * y;
      x[i] = y;
    }
    // Denormale vermeiden
    this.z1[ch] = Math.abs(z1) < 1e-25 ? 0 : z1;
    this.z2[ch] = Math.abs(z2) < 1e-25 ? 0 : z2;
  }
}

const timeCoef = (ms: number, sr: number) => (ms <= 0 ? 0 : Math.exp(-1 / ((ms / 1000) * sr)));

/** Statische Kompressor-Kennlinie: Pegelreduktion (dB, ≤ 0) für Eingangspegel x (dB) */
export function compGainDb(x: number, threshold: number, ratio: number, knee: number): number {
  const slope = 1 / Math.max(1, ratio) - 1;
  const d = x - threshold;
  if (knee > 0 && Math.abs(d) <= knee / 2) return (slope * (d + knee / 2) ** 2) / (2 * knee);
  return d > 0 ? slope * d : 0;
}

// ------------------------------------------------------------------ Kette

export class FxChain {
  private fx: AudioFx | null = null;
  private eq: Biquad[] = [];
  // Gate
  private gateEnv = 0;
  private gateGain = 1;
  private gateHold = 0;
  // Kompressor (geglättete Reduktion in dB)
  private compGr = 0;
  // Limiter
  private delayL = new Float32Array(1);
  private delayR = new Float32Array(1);
  private dPos = 0;
  private D = 0;
  private minQ = new Float64Array(1);
  private minI = new Int32Array(1);
  private qHead = 0;
  private qTail = 0;
  private sIdx = 0;
  private relGain = 1;
  private avgBuf = new Float64Array(1);
  private avgSum = 0;
  private avgPos = 0;

  /** Anzeige: aktuelle Reduktion (dB, positiv) */
  meterComp = 0;
  meterLimiter = 0;
  meterGateOpen = true;

  constructor(readonly sr: number) {
    this.D = Math.max(1, Math.round(sr * 0.005)); // 5 ms Lookahead
    this.delayL = new Float32Array(this.D);
    this.delayR = new Float32Array(this.D);
    this.minQ = new Float64Array(this.D + 2);
    this.minI = new Int32Array(this.D + 2);
    this.avgBuf = new Float64Array(this.D + 1).fill(1);
    this.avgSum = this.D + 1;
  }

  setParams(fx: AudioFx | null | undefined) {
    // Projektobjekte sind unveränderlich; im Worklet ist es ohnehin eine Kopie (kein structuredClone im AudioWorkletGlobalScope)
    this.fx = fx ?? null;
    const bands = fx?.eq.bands ?? [];
    while (this.eq.length < bands.length) this.eq.push(new Biquad());
    this.eq.length = bands.length;
    bands.forEach((b, i) => (this.eq[i].c = biquadCoefs(b.type, b.freq, b.gain, b.q, this.sr)));
  }

  get active() {
    return fxActive(this.fx);
  }

  /** Verarbeitet n Samples in-place */
  process(l: Float32Array, r: Float32Array, n: number) {
    const fx = this.fx;
    if (!fx || !fxActive(fx)) {
      this.meterComp = this.meterLimiter = 0;
      this.meterGateOpen = true;
      return;
    }
    if (fx.gate.enabled) this.gate(l, r, n);
    else this.meterGateOpen = true;
    if (fx.eq.enabled)
      fx.eq.bands.forEach((b, i) => {
        if (!bandActive(b)) return;
        this.eq[i].process(l, 0, n);
        this.eq[i].process(r, 1, n);
      });
    if (fx.comp.enabled) this.comp(l, r, n);
    else this.meterComp = 0;
    if (fx.limiter.enabled) this.limit(l, r, n);
    else this.meterLimiter = 0;
  }

  private gate(l: Float32Array, r: Float32Array, n: number) {
    const g = this.fx!.gate;
    const sr = this.sr;
    const thr = dbToLin(g.threshold);
    const floor = dbToLin(Math.min(0, g.range));
    const envRel = timeCoef(20, sr);
    const aOpen = timeCoef(Math.max(0.05, g.attack), sr);
    const aClose = timeCoef(Math.max(1, g.release), sr);
    const holdN = Math.round((g.hold / 1000) * sr);
    let env = this.gateEnv,
      gain = this.gateGain,
      hold = this.gateHold;
    for (let i = 0; i < n; i++) {
      const p = Math.max(Math.abs(l[i]), Math.abs(r[i]));
      env = p > env ? p : env * envRel + p * (1 - envRel);
      let target: number;
      if (env >= thr) {
        target = 1;
        hold = holdN;
      } else if (hold > 0) {
        target = 1;
        hold--;
      } else target = floor;
      const a = target > gain ? aOpen : aClose;
      gain = target + (gain - target) * a;
      l[i] *= gain;
      r[i] *= gain;
    }
    this.gateEnv = env;
    this.gateGain = gain;
    this.gateHold = hold;
    this.meterGateOpen = gain > 0.5;
  }

  private comp(l: Float32Array, r: Float32Array, n: number) {
    const c = this.fx!.comp;
    const aA = timeCoef(Math.max(0.05, c.attack), this.sr);
    const aR = timeCoef(Math.max(1, c.release), this.sr);
    const makeup = c.makeup;
    let gr = this.compGr;
    let maxGr = 0;
    for (let i = 0; i < n; i++) {
      const x = linToDb(Math.max(Math.abs(l[i]), Math.abs(r[i])));
      const target = compGainDb(x, c.threshold, c.ratio, c.knee);
      gr = target < gr ? target + (gr - target) * aA : target + (gr - target) * aR;
      const g = dbToLin(gr + makeup);
      l[i] *= g;
      r[i] *= g;
      if (-gr > maxGr) maxGr = -gr;
    }
    this.compGr = gr;
    this.meterComp = maxGr;
  }

  /**
   * Lookahead-Limiter: Gleitendes Minimum der benötigten Verstärkung über das
   * Lookahead-Fenster, Release-Glättung, dann gleitender Mittelwert über das
   * Fenster → das verzögerte Signal überschreitet die Decke nie (zusätzlich
   * harte Absicherung gegen Rundung).
   */
  private limit(l: Float32Array, r: Float32Array, n: number) {
    const lim = this.fx!.limiter;
    const ceil = dbToLin(Math.min(0, lim.ceiling));
    const D = this.D;
    const aR = timeCoef(Math.max(1, lim.release), this.sr);
    const cap = this.minQ.length;
    let minGain = 1;
    for (let i = 0; i < n; i++) {
      const xl = l[i],
        xr = r[i];
      const p = Math.max(Math.abs(xl), Math.abs(xr));
      const need = p > ceil ? ceil / p : 1;
      // Monotone Deque für das Minimum der letzten D+1 Werte
      const idx = this.sIdx++;
      while (this.qTail !== this.qHead && this.minQ[(this.qTail - 1 + cap) % cap] >= need) this.qTail = (this.qTail - 1 + cap) % cap;
      this.minQ[this.qTail] = need;
      this.minI[this.qTail] = idx;
      this.qTail = (this.qTail + 1) % cap;
      while (this.minI[this.qHead] <= idx - (D + 1)) this.qHead = (this.qHead + 1) % cap;
      const held = this.minQ[this.qHead];
      // Release: nur langsam zurück nach oben
      this.relGain = held < this.relGain ? held : held + (this.relGain - held) * aR;
      // gleitender Mittelwert über D+1 Werte
      this.avgSum += this.relGain - this.avgBuf[this.avgPos];
      this.avgBuf[this.avgPos] = this.relGain;
      this.avgPos = (this.avgPos + 1) % (D + 1);
      const g = Math.min(1, this.avgSum / (D + 1));
      // Verzögerung
      const dl = this.delayL[this.dPos],
        dr = this.delayR[this.dPos];
      this.delayL[this.dPos] = xl;
      this.delayR[this.dPos] = xr;
      this.dPos = (this.dPos + 1) % D;
      l[i] = Math.max(-ceil, Math.min(ceil, dl * g));
      r[i] = Math.max(-ceil, Math.min(ceil, dr * g));
      if (g < minGain) minGain = g;
    }
    this.meterLimiter = -linToDb(minGain);
  }
}

/**
 * Exakte Nachbildung des Web-Audio-StereoPannerNode für Stereo-Eingang
 * (Spezifikation), damit Export und Vorschau identisch pannen.
 */
export function stereoPan(l: Float32Array, r: Float32Array, n: number, pan: number) {
  if (pan === 0) return;
  const p = Math.max(-1, Math.min(1, pan));
  if (p <= 0) {
    const x = ((p + 1) * Math.PI) / 2;
    const gl = Math.cos(x),
      gr = Math.sin(x);
    for (let i = 0; i < n; i++) {
      const a = l[i],
        b = r[i];
      l[i] = a + b * gl;
      r[i] = b * gr;
    }
  } else {
    const x = (p * Math.PI) / 2;
    const gl = Math.cos(x),
      gr = Math.sin(x);
    for (let i = 0; i < n; i++) {
      const a = l[i],
        b = r[i];
      l[i] = a * gl;
      r[i] = b + a * gr;
    }
  }
}
