import { describe, expect, it } from 'vitest';
import { centerOffset, reframeKeys, simplify, smoothTrack } from './reframe';
import type { Clip } from './types';

describe('reframe', () => {
  it('centerOffset clamps to the image edge', () => {
    expect(centerOffset(0.5, 3000, 1000)).toBe(0);
    expect(centerOffset(0.3, 3000, 1000)).toBeCloseTo(600);
    expect(centerOffset(0, 3000, 1000)).toBe(1000);
    expect(centerOffset(1, 3000, 1000)).toBe(-1000);
  });
  it('simplify keeps a straight line as two points', () => {
    const pts = Array.from({ length: 20 }, (_, i) => ({ t: i, v: i * 2 }));
    expect(simplify(pts, 0.5)).toHaveLength(2);
    const bent = pts.map((p) => ({ t: p.t, v: p.t < 10 ? 0 : (p.t - 10) * 10 }));
    expect(simplify(bent, 1).length).toBeGreaterThanOrEqual(3);
  });
  it('smoothTrack averages within the window', () => {
    const s = smoothTrack([{ t: 0, v: 0 }, { t: 0.5, v: 1 }, { t: 1, v: 0 }], 1.2);
    expect(s[1].v).toBeCloseTo(1 / 3);
  });
  it('reframeKeys follows a face moving right with x decreasing', () => {
    const c = { start: 0, duration: 120, sourceIn: 0, speed: 1 } as Clip;
    const pts = Array.from({ length: 25 }, (_, i) => ({ t: i / 6, x: 0.25 + (i / 24) * 0.5, y: 0.4, w: 0.1, h: 0.2 }));
    const k = reframeKeys(pts, c, 30, 3413, 1920, 1080, 1920);
    expect(k.y).toHaveLength(0); // Höhe passt genau → keine Bewegung
    expect(k.x[0].value).toBeGreaterThan(0);
    expect(k.x[k.x.length - 1].value).toBeLessThan(0);
    expect(k.x.every((p) => Math.abs(p.value) <= (3413 - 1080) / 2)).toBe(true);
  });
});
