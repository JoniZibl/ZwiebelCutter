import { describe, expect, it } from 'vitest';
import { duckKeys, estimateTempo, mergeRanges, spectralFlux, trackBeats } from './beats';

/** Klicks bei gegebenem Tempo + leises Rauschen */
function clicks(bpm: number, seconds: number, sr: number, offset = 0.1) {
  const pcm = new Float32Array(seconds * sr);
  let seed = 1;
  for (let i = 0; i < pcm.length; i++) {
    seed = (seed * 16807) % 2147483647;
    pcm[i] = ((seed / 2147483647) - 0.5) * 0.01;
  }
  for (let t = offset; t < seconds; t += 60 / bpm) {
    const s = Math.round(t * sr);
    for (let i = 0; i < 400 && s + i < pcm.length; i++) pcm[s + i] += Math.sin(i * 0.6) * Math.exp(-i / 80);
  }
  return pcm;
}

describe('beats', () => {
  const sr = 11025;
  it('finds tempo and beats of a click track', () => {
    const pcm = clicks(128, 12, sr);
    const hop = Math.round(sr / 100);
    const env = spectralFlux(pcm, sr, hop);
    const fps = sr / hop;
    const tempo = estimateTempo(env, fps);
    expect(Math.abs(tempo.bpm - 128)).toBeLessThan(3);
    const beats = trackBeats(env, fps, tempo.period);
    expect(beats.length).toBeGreaterThan(20);
    // Schläge liegen auf den Klicks (±30 ms)
    const step = 60 / 128;
    for (const b of beats.slice(1, -1)) {
      const k = Math.round((b - 0.1) / step);
      expect(Math.abs(b - (0.1 + k * step))).toBeLessThan(0.03);
    }
  });
  it('mergeRanges joins close ranges', () => {
    expect(mergeRanges([[0, 1], [1.2, 2], [5, 6]], 0.5)).toEqual([[0, 2], [5, 6]]);
  });
  it('duckKeys lowers volume during speech', () => {
    const k = duckKeys([[2, 4]], 300, 30, 1, 0.25, 0.2, 0.5);
    expect(k.map((x) => x.frame)).toEqual([54, 60, 120, 135]);
    expect(k.map((x) => x.value)).toEqual([1, 0.25, 0.25, 1]);
    // Sprache am Anfang: erster Punkt bei Frame 0, leise
    const k2 = duckKeys([[0, 1]], 300, 30, 0.8, 0.5);
    expect(k2[0].frame).toBe(0);
    expect(k2[0].value).toBeCloseTo(0.4);
  });
});
