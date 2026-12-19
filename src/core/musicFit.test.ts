import { describe, expect, it } from 'vitest';
import { fitMusic } from './musicFit';

const P = 0.5; // 120 BPM
const beats = Array.from({ length: 121 }, (_, i) => i * P); // 0 … 60 s
const total = (s: [number, number][]) => s.reduce((a, [x, y]) => a + y - x, 0);

describe('fitMusic', () => {
  it('kürzt um ganze Takte aus der Mitte und behält das Ende', () => {
    const r = fitMusic(beats, P, 0, 60, 40);
    expect(r.onBeat).toBe(true);
    expect(r.segments).toHaveLength(2);
    expect(total(r.segments)).toBeCloseTo(40, 3);
    const cut = r.segments[1][0] - r.segments[0][1];
    expect(cut / (4 * P)).toBeCloseTo(Math.round(cut / (4 * P)), 6); // ganze Takte
    expect(r.segments[1][1]).toBe(60);
  });
  it('kürzt exakt passend ohne Ausblenden, wenn der Überschuss ganze Takte sind', () => {
    const r = fitMusic(beats, P, 0, 60, 52);
    expect(r.trimmedEnd).toBe(false);
    expect(total(r.segments)).toBeCloseTo(52, 6);
  });
  it('verlängert durch Wiederholen eines Mittelteils', () => {
    const r = fitMusic(beats, P, 0, 60, 100);
    expect(r.onBeat).toBe(true);
    expect(r.segments.length).toBeGreaterThanOrEqual(3);
    expect(total(r.segments)).toBeCloseTo(100, 3);
    expect(r.segments[0][0]).toBe(0);
    // Wiederholung beginnt an einem Schlag
    expect(beats).toContain(r.segments[1][0]);
  });
  it('wiederholt ohne Takt das ganze Lied', () => {
    const r = fitMusic([], 0.5, 0, 30, 70);
    expect(r.onBeat).toBe(false);
    expect(r.segments.length).toBe(3);
    expect(total(r.segments)).toBeCloseTo(70, 3);
    expect(r.trimmedEnd).toBe(true);
  });
  it('lässt passende Länge unverändert', () => {
    const r = fitMusic(beats, P, 0, 60, 60.1);
    expect(r.segments).toEqual([[0, 60]]);
  });
});
