import { describe, expect, it } from 'vitest';
import { sceneCuts, silentRanges } from './silence';

function peaksFrom(levels: number[]) {
  const p = new Int8Array(levels.length * 2);
  levels.forEach((l, i) => {
    p[i * 2] = -l;
    p[i * 2 + 1] = l;
  });
  return p;
}

describe('Pausen erkennen', () => {
  // 0–1 s Sprache, 1–2.5 s Stille, 2.5–3 s Sprache, 3–3.3 s kurze Pause, 3.3–4 s Sprache, 4–5 s Stille
  const lv: number[] = [];
  const seg = (s: number, l: number) => {
    for (let i = 0; i < s * 100; i++) lv.push(l);
  };
  seg(1, 80);
  seg(1.5, 0);
  seg(0.5, 70);
  seg(0.3, 1);
  seg(0.7, 60);
  seg(1, 0);
  const p = peaksFrom(lv);
  const o = { thresholdDb: -32, minSilence: 0.5, padding: 0.1 };

  it('findet lange Pausen mit Polster, kurze bleiben', () => {
    const r = silentRanges(p, 0, 5, o);
    expect(r.length).toBe(2);
    expect(r[0][0]).toBeCloseTo(1.1, 2);
    expect(r[0][1]).toBeCloseTo(2.4, 2);
    // Pause am Ende: bis zum Clip-Ende
    expect(r[1][0]).toBeCloseTo(4.1, 2);
    expect(r[1][1]).toBeCloseTo(5, 2);
  });
  it('arbeitet nur im Quellbereich des Clips', () => {
    const r = silentRanges(p, 1.5, 3, o);
    // Pause beginnt am Clip-Anfang → ohne Polster vorne
    expect(r).toEqual([[1.5, 2.4]]);
  });
});

describe('Szenenwechsel', () => {
  it('findet harte Schnitte, ignoriert Rauschen', () => {
    const times = Array.from({ length: 100 }, (_, i) => i / 25);
    const diffs = times.map((_, i) => (i === 30 || i === 70 ? 0.8 : 0.02 + (i % 3) * 0.01));
    expect(sceneCuts(times, diffs)).toEqual([times[30], times[70]]);
  });
});
