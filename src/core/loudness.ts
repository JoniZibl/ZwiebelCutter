/**
 * Lautheitsmessung nach ITU-R BS.1770 / EBU R128 (LUFS):
 * K-Filter (Shelf + Hochpass), 100-ms-Teilblöcke, Momentary (400 ms),
 * Short-term (3 s) und Integrated (Absolut-Gate −70 LUFS, Relativ-Gate −10 LU).
 */
import type { Coefs } from './audioFx';

const LOG_OFFSET = -0.691;

/**
 * K-Filter-Koeffizienten für beliebige Abtastraten (Stufe 1: Shelf, Stufe 2: Hochpass).
 * Bilineare Transformation der analogen Prototypen (wie libebur128) – ergibt bei
 * 48 kHz exakt die Koeffizienten aus ITU-R BS.1770.
 */
export function kWeighting(sr: number): [Coefs, Coefs] {
  let f0 = 1681.974450955533;
  const G = 3.999843853973347;
  let Q = 0.7071752369554196;
  let K = Math.tan((Math.PI * f0) / sr);
  const Vh = Math.pow(10, G / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K;
  const shelf: Coefs = [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0];
  f0 = 38.13547087602444;
  Q = 0.5003270373238773;
  K = Math.tan((Math.PI * f0) / sr);
  a0 = 1 + K / Q + K * K;
  const hp: Coefs = [1, -2, 1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0];
  return [shelf, hp];
}

const energyToLufs = (e: number) => (e <= 0 ? -Infinity : LOG_OFFSET + 10 * Math.log10(e));

export class LoudnessMeter {
  private k: [Coefs, Coefs];
  /** Filterzustände [kanal][stufe][z1,z2] */
  private z = [
    [
      [0, 0],
      [0, 0],
    ],
    [
      [0, 0],
      [0, 0],
    ],
  ];
  private sub: number;
  private acc = 0;
  private accN = 0;
  /** Energie der letzten 30 Teilblöcke (Ringpuffer) */
  private ring = new Float64Array(30);
  private ringPos = 0;
  private ringN = 0;
  /** Energien aller 400-ms-Blöcke (alle 100 ms) für die integrierte Lautheit */
  private blocks: number[] = [];
  peak = 0;

  constructor(readonly sr: number) {
    this.k = kWeighting(sr);
    this.sub = Math.round(sr * 0.1);
  }

  reset() {
    this.z.forEach((c) => c.forEach((s) => (s[0] = s[1] = 0)));
    this.acc = this.accN = 0;
    this.ring.fill(0);
    this.ringPos = this.ringN = 0;
    this.blocks = [];
    this.peak = 0;
  }

  private filt(x: number, ch: number): number {
    for (let s = 0; s < 2; s++) {
      const [b0, b1, b2, a1, a2] = this.k[s];
      const st = this.z[ch][s];
      const y = b0 * x + st[0];
      st[0] = b1 * x - a1 * y + st[1];
      st[1] = b2 * x - a2 * y;
      x = y;
    }
    return x;
  }

  push(l: Float32Array, r: Float32Array, n: number) {
    for (let i = 0; i < n; i++) {
      const a = l[i],
        b = r[i];
      const pa = Math.abs(a),
        pb = Math.abs(b);
      if (pa > this.peak) this.peak = pa;
      if (pb > this.peak) this.peak = pb;
      const fa = this.filt(a, 0),
        fb = this.filt(b, 1);
      this.acc += fa * fa + fb * fb;
      if (++this.accN >= this.sub) {
        this.ring[this.ringPos] = this.acc / this.accN;
        this.ringPos = (this.ringPos + 1) % 30;
        this.ringN = Math.min(30, this.ringN + 1);
        this.acc = this.accN = 0;
        if (this.ringN >= 4) this.blocks.push(this.mean(4));
      }
    }
  }

  private mean(k: number): number {
    const m = Math.min(k, this.ringN);
    if (!m) return 0;
    let s = 0;
    for (let i = 1; i <= m; i++) s += this.ring[(this.ringPos - i + 30) % 30];
    return s / k;
  }

  momentary() {
    return this.ringN >= 4 ? energyToLufs(this.mean(4)) : -Infinity;
  }
  shortTerm() {
    return this.ringN >= 30 ? energyToLufs(this.mean(30)) : this.ringN >= 4 ? energyToLufs(this.mean(this.ringN)) : -Infinity;
  }
  integrated() {
    return integratedFromBlocks(this.blocks);
  }
}

export function integratedFromBlocks(blocks: number[]): number {
  const absT = Math.pow(10, (-70 - LOG_OFFSET) / 10);
  const g1 = blocks.filter((e) => e > absT);
  if (!g1.length) return -Infinity;
  const m1 = g1.reduce((s, e) => s + e, 0) / g1.length;
  const relT = m1 * Math.pow(10, -10 / 10);
  const g2 = g1.filter((e) => e > relT);
  if (!g2.length) return -Infinity;
  return energyToLufs(g2.reduce((s, e) => s + e, 0) / g2.length);
}

/** Lautstärke (dB), die nötig ist, um auf `target` LUFS zu kommen, ohne `peakCeil` dBFS zu überschreiten */
export function normalizeGainDb(integrated: number, peak: number, target = -14, peakCeil = -1): number | null {
  if (!isFinite(integrated)) return null;
  let g = target - integrated;
  if (peak > 0) g = Math.min(g, peakCeil - 20 * Math.log10(peak));
  return g;
}
