import { describe, expect, it } from 'vitest';
import { chunksToCues, splitWindows, wrapLines } from './transcript';

describe('transcript', () => {
  it('splitWindows cuts at the quietest point', () => {
    const sr = 100;
    const pcm = new Float32Array(sr * 60).fill(0.5);
    pcm.fill(0, 25 * sr, 25 * sr + 20); // Pause bei 25 s
    const w = splitWindows(pcm, sr, 28, 8);
    expect(w[0][0]).toBe(0);
    expect(Math.abs(w[0][1] / sr - 25)).toBeLessThan(0.2);
    expect(w[w.length - 1][1]).toBe(pcm.length);
    for (const [a, b] of w) expect(b - a).toBeLessThanOrEqual(28 * sr);
  });
  it('short signal = one window', () => {
    expect(splitWindows(new Float32Array(500), 100)).toEqual([[0, 500]]);
  });
  it('wrapLines keeps words intact', () => {
    expect(wrapLines('eins zwei drei vier', 9)).toEqual(['eins zwei', 'drei vier']);
  });
  it('chunksToCues splits long chunks and drops noise tags', () => {
    const long = 'Das ist ein ziemlich langer Satz, der auf mehrere Untertitel verteilt werden muss, weil er nicht passt.';
    const cues = chunksToCues(
      [
        { text: ' [Musik]', timestamp: [0, 2] },
        { text: long, timestamp: [2, 8] },
        { text: 'Ende.', timestamp: [8, null] },
      ],
      10,
      20,
      30,
      2,
    );
    expect(cues[0].start).toBeCloseTo(12);
    const parts = cues.filter((c) => c.start < 18);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts[parts.length - 1].end).toBeCloseTo(18);
    expect(cues.every((c) => c.text.split('\n').every((l) => l.length <= 30))).toBe(true);
    const last = cues[cues.length - 1];
    expect(last.text).toBe('Ende.');
    expect(last.end).toBeCloseTo(20);
  });
});
