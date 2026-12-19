import { describe, expect, it } from 'vitest';
import { allocate, beatsPerCut, bestSegments, cutGrid, scoreFrames, type FrameStat } from './highlights';

const st = (t: number, sharp: number, motion = 0.03, luma = 0.5): FrameStat => ({ t, sharp, luma, contrast: 0.2, motion });

describe('highlights', () => {
  it('prefers sharp, well exposed frames and punishes shake', () => {
    const [a, b, c, d] = scoreFrames([st(0, 100), st(1, 20), st(2, 100, 0.03, 0.05), st(3, 30, 0.3)], 100);
    expect(a.score).toBeGreaterThan(b.score);
    expect(a.score).toBeGreaterThan(c.score);
    expect(b.score).toBeGreaterThan(d.score);
  });

  it('finds the best window and avoids the edges', () => {
    const stats = Array.from({ length: 40 }, (_, i) => st(i * 0.25, i >= 20 && i < 30 ? 100 : 10));
    const seg = bestSegments(scoreFrames(stats, 100), 10, 2, 1);
    expect(seg).toHaveLength(1);
    expect(seg[0].start).toBeGreaterThanOrEqual(4.7);
    expect(seg[0].start).toBeLessThanOrEqual(5.6);
    const two = bestSegments(scoreFrames(stats, 100), 10, 2, 2);
    expect(two).toHaveLength(2);
    expect(Math.abs(two[0].start - two[1].start)).toBeGreaterThanOrEqual(2.25);
    expect(two[0].start).toBeGreaterThanOrEqual(0.35);
  });

  it('chooses beats per cut near the target length', () => {
    expect(beatsPerCut(0.5, 2)).toBe(4); // 120 bpm
    expect(beatsPerCut(0.4, 2)).toBe(4);
    expect(beatsPerCut(1, 2)).toBe(2);
    expect(beatsPerCut(0.25, 2)).toBe(8);
  });

  it('builds a cut grid on beats or with fixed length', () => {
    const beats = Array.from({ length: 40 }, (_, i) => i * 0.5);
    const g = cutGrid(10, beats, 4, 2.5);
    expect(g[0]).toBe(0);
    expect(g[1]).toBe(0.5);
    expect(g[2]).toBe(2.5);
    expect(g[g.length - 1]).toBeLessThanOrEqual(10);
    expect(cutGrid(10, null, 1, 2.5)).toEqual([0, 2.5, 5, 7.5, 10]);
  });

  it('allocates slots proportionally, at least one each', () => {
    const m = allocate(
      [
        { id: 'a', dur: 30, best: 0.5 },
        { id: 'b', dur: 10, best: 0.9 },
        { id: 'img', dur: 0, best: 0.6, image: true },
      ],
      8,
    );
    expect([...m.values()].reduce((s, x) => s + x, 0)).toBe(8);
    expect(m.get('a')!).toBeGreaterThan(m.get('b')!);
    expect(m.get('img')).toBe(1);
    const few = allocate(
      [
        { id: 'a', dur: 30, best: 0.5 },
        { id: 'b', dur: 10, best: 0.9 },
      ],
      1,
    );
    expect([...few.keys()]).toEqual(['b']);
  });
});
