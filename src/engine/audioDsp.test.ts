import { describe, expect, it } from 'vitest';
import { resampleLinear, wsolaParams, wsolaStretch } from './audioDsp';

const SR = 48000;
function sine(freq: number, n: number) {
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = Math.sin((2 * Math.PI * freq * i) / SR);
  return a;
}
/** Dominante Frequenz über Nulldurchgänge */
function zcFreq(x: Float32Array) {
  let z = 0;
  for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) z++;
  return (z * SR) / x.length;
}
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);

describe('WSOLA', () => {
  const p = wsolaParams(SR);
  const src = sine(440, SR * 4);

  for (const tempo of [0.5, 1.5, 2]) {
    it(`erhält die Tonhöhe bei Tempo ${tempo}`, () => {
      const out = wsolaStretch(src, src, 0, tempo, SR * 0.2, SR * 1.2, p);
      expect(Math.abs(zcFreq(out.l) - 440)).toBeLessThan(8);
      // Pegel bleibt erhalten (Hann-OLA summiert zu 1)
      expect(rms(out.l)).toBeGreaterThan(0.6);
      expect(rms(out.l)).toBeLessThan(0.8);
    });
  }

  it('Blöcke passen nahtlos aneinander', () => {
    const whole = wsolaStretch(src, src, 0, 1.7, 24000, 72000, p);
    const a = wsolaStretch(src, src, 0, 1.7, 24000, 48000, p);
    const b = wsolaStretch(src, src, 0, 1.7, 48000, 72000, p);
    // Sprung an der Blockgrenze darf nicht größer sein als normale Sample-Differenzen
    const jump = Math.abs(b.l[0] - a.l[a.l.length - 1]);
    const maxStep = (2 * Math.PI * 440) / SR + 0.02;
    expect(jump).toBeLessThan(maxStep * 2);
    // identisch mit der Gesamtberechnung
    let diff = 0;
    for (let i = 0; i < 24000; i++) diff = Math.max(diff, Math.abs(whole.l[24000 + i] - b.l[i]));
    expect(diff).toBeLessThan(1e-5);
  });
});

describe('resampleLinear', () => {
  it('halbiert die Länge bei Schritt 2', () => {
    const x = new Float32Array([0, 1, 2, 3, 4, 5, 6, 7]);
    const o = resampleLinear(x, x, 0, 2, 4);
    expect(Array.from(o.l)).toEqual([0, 2, 4, 6]);
  });
  it('interpoliert Zwischenwerte', () => {
    const x = new Float32Array([0, 1, 2]);
    const o = resampleLinear(x, x, 0.5, 0.5, 3);
    expect(Array.from(o.l)).toEqual([0.5, 1, 1.5]);
  });
});
