import { describe, expect, it } from 'vitest';
import { biquadCoefs, biquadResponseDb, compGainDb, defaultAudioFx, FxChain, stereoPan } from './audioFx';
import { LoudnessMeter, normalizeGainDb } from './loudness';

const SR = 48000;
const sine = (f: number, n: number, amp = 1) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * f * i) / SR));
const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const rmsDb = (x: Float32Array) => 20 * Math.log10(Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length));

describe('Biquad-EQ', () => {
  it('Glocke: +6 dB bei der Mittenfrequenz, neutral weit entfernt', () => {
    const c = biquadCoefs('peak', 1000, 6, 1, SR);
    expect(biquadResponseDb(c, 1000, SR)).toBeCloseTo(6, 2);
    expect(Math.abs(biquadResponseDb(c, 50, SR))).toBeLessThan(0.2);
  });
  it('Hochpass: −3 dB an der Grenzfrequenz (Q 0,707)', () => {
    const c = biquadCoefs('highpass', 200, 0, Math.SQRT1_2, SR);
    expect(biquadResponseDb(c, 200, SR)).toBeCloseTo(-3.01, 1);
    expect(biquadResponseDb(c, 20, SR)).toBeLessThan(-35);
  });
  it('FxChain-EQ verstärkt ein Sinussignal wie berechnet', () => {
    const fx = defaultAudioFx();
    fx.eq.enabled = true;
    fx.eq.bands[2] = { type: 'peak', on: true, freq: 1000, gain: 6, q: 1 };
    const ch = new FxChain(SR);
    ch.setParams(fx);
    const l = sine(1000, SR),
      r = sine(1000, SR);
    ch.process(l, r, SR);
    expect(rmsDb(l.subarray(SR / 2)) - rmsDb(sine(1000, SR / 2))).toBeCloseTo(6, 1);
  });
});

describe('Dynamik', () => {
  it('Kompressor-Kennlinie', () => {
    expect(compGainDb(-30, -20, 4, 0)).toBe(0);
    expect(compGainDb(-8, -20, 4, 0)).toBeCloseTo(-9, 6); // 12 dB über → 3 dB übrig
    expect(compGainDb(-20, -20, 4, 6)).toBeLessThan(0); // weiches Knie
  });
  it('Kompressor reduziert einen lauten Ton', () => {
    const fx = defaultAudioFx();
    fx.comp = {
      enabled: true,
      threshold: -20,
      ratio: 4,
      knee: 0,
      attack: 1,
      release: 50,
      makeup: 0,
    };
    const ch = new FxChain(SR);
    ch.setParams(fx);
    const l = sine(440, SR, 0.5),
      r = sine(440, SR, 0.5);
    ch.process(l, r, SR);
    // Spitze −6 dBFS → 14 dB über Schwelle → Ziel ≈ −16.5 dBFS (Peak-Detektor)
    expect(20 * Math.log10(peak(l.subarray(SR / 2)))).toBeLessThan(-12);
    expect(ch.meterComp).toBeGreaterThan(5);
  });
  it('Limiter: kein Sample über der Decke', () => {
    const fx = defaultAudioFx();
    fx.limiter = { enabled: true, ceiling: -1, release: 50 };
    const ch = new FxChain(SR);
    ch.setParams(fx);
    const l = sine(100, SR, 2),
      r = sine(3000, SR, 1.5);
    // in kleinen Blöcken wie im Worklet
    for (let i = 0; i < SR; i += 128) ch.process(l.subarray(i, i + 128), r.subarray(i, i + 128), Math.min(128, SR - i));
    const ceil = Math.pow(10, -1 / 20);
    expect(peak(l)).toBeLessThanOrEqual(ceil + 1e-6);
    expect(peak(r)).toBeLessThanOrEqual(ceil + 1e-6);
    expect(peak(l.subarray(SR / 2))).toBeGreaterThan(ceil * 0.9);
  });
  it('Gate schließt bei Stille-Rauschen und öffnet bei Signal', () => {
    const fx = defaultAudioFx();
    fx.gate = {
      enabled: true,
      threshold: -40,
      range: -60,
      attack: 1,
      hold: 10,
      release: 20,
    };
    const ch = new FxChain(SR);
    ch.setParams(fx);
    const quiet = sine(500, SR / 2, 0.001),
      q2 = quiet.slice();
    ch.process(quiet, q2, quiet.length);
    expect(peak(quiet.subarray(SR / 4))).toBeLessThan(0.00002);
    const loud = sine(500, SR / 2, 0.5),
      l2 = loud.slice();
    ch.process(loud, l2, loud.length);
    expect(peak(loud.subarray(SR / 4))).toBeGreaterThan(0.49);
  });
});

describe('Panorama wie StereoPannerNode', () => {
  it('Mitte unverändert, ganz links alles links', () => {
    const l = new Float32Array([0.5]),
      r = new Float32Array([0.3]);
    stereoPan(l, r, 1, 0);
    expect([l[0], r[0]]).toEqual([0.5, 0.3].map(Math.fround));
    stereoPan(l, r, 1, -1);
    expect(l[0]).toBeCloseTo(0.8, 6);
    expect(r[0]).toBeCloseTo(0, 6);
  });
});

describe('Lautheit (BS.1770)', () => {
  it('997-Hz-Sinus 0 dBFS auf beiden Kanälen ≈ 0 LUFS (Kalibrierung: ein Kanal −3,01)', () => {
    const m = new LoudnessMeter(SR);
    const l = sine(997, SR * 3),
      r = l.slice();
    m.push(l, r, l.length);
    expect(m.integrated()).toBeCloseTo(0, 0);
    const m1 = new LoudnessMeter(SR);
    m1.push(l, new Float32Array(l.length), l.length);
    expect(m1.integrated()).toBeCloseTo(-3.01, 0);
  });
  it('−20 dBFS → ≈ −20 LUFS; 44,1 kHz ebenso', () => {
    const m = new LoudnessMeter(SR);
    const l = sine(997, SR * 2, 0.1);
    m.push(l, l, l.length);
    expect(Math.abs(m.integrated() + 20)).toBeLessThan(0.15);
    const sr2 = 44100;
    const m2 = new LoudnessMeter(sr2);
    const x = Float32Array.from({ length: sr2 * 2 }, (_, i) => 0.1 * Math.sin((2 * Math.PI * 997 * i) / sr2));
    m2.push(x, x, x.length);
    expect(Math.abs(m2.integrated() + 20)).toBeLessThan(0.15);
  });
  it('Stille ergibt −∞ (Gate), Normalisierung begrenzt durch Spitze', () => {
    const m = new LoudnessMeter(SR);
    const z = new Float32Array(SR);
    m.push(z, z, SR);
    expect(m.integrated()).toBe(-Infinity);
    expect(normalizeGainDb(-Infinity, 0)).toBeNull();
    expect(normalizeGainDb(-24, 0.1, -14, -1)).toBeCloseTo(10, 6);
    expect(normalizeGainDb(-24, 0.5, -14, -1)).toBeCloseTo(-1 - 20 * Math.log10(0.5), 6);
  });
});
