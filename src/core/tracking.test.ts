import { describe, expect, it } from 'vitest';
import { PointTracker, type Gray } from './tracking';

/** strukturierter Hintergrund + heller Fleck bei (cx, cy) */
function frame(w: number, h: number, cx: number, cy: number): Gray {
  const d = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = 60 + 30 * Math.sin(x * 0.21) * Math.cos(y * 0.17);
      const dd = (x - cx) ** 2 + (y - cy) ** 2;
      if (dd < 64) v = 230 - (x - cx) * 4;
      d[y * w + x] = v;
    }
  return { w, h, d };
}

describe('PointTracker', () => {
  it('follows a moving blob with sub-pixel accuracy', () => {
    const tr = new PointTracker(frame(200, 120, 40, 60), 40, 60, 21, 12);
    let last = { x: 0, y: 0, score: 0 };
    for (let i = 1; i <= 30; i++) last = tr.step(frame(200, 120, 40 + i * 3.5, 60 + Math.sin(i / 5) * 10));
    expect(Math.abs(last.x - (40 + 30 * 3.5))).toBeLessThan(1.2);
    expect(Math.abs(last.y - (60 + Math.sin(30 / 5) * 10))).toBeLessThan(1.2);
    expect(last.score).toBeGreaterThan(0.8);
  });
});

import { canvasToSource, sourceToCanvas } from './tracking';
describe('placement mapping', () => {
  it('round-trips with scale, rotation, anchor and flip', () => {
    const p = { x: 120, y: -40, scaleX: 1.5, scaleY: 1.2, rotation: 17, anchorX: 30, anchorY: -10 };
    const [x, y] = sourceToCanvas(0.3, 0.7, p, 1280, 720, 1920, 1080, true);
    const [u, v] = canvasToSource(x, y, p, 1280, 720, 1920, 1080, true);
    expect(u).toBeCloseTo(0.3, 6);
    expect(v).toBeCloseTo(0.7, 6);
    expect(sourceToCanvas(0.5, 0.5, { ...p, rotation: 0, anchorX: 0, anchorY: 0 }, 1280, 720, 1920, 1080)).toEqual([120, -40]);
  });
});
