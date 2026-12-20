import { describe, expect, it } from 'vitest';
import { cropAt, cropEdge, cropPath, faceAt, toFrame, zoomOffset } from './faceFocus';

const pt = (t: number, x: number, y = 0.4) => ({ t, x, y, w: 0.1, h: 0.1 });

describe('faceAt', () => {
  it('takes the median near t and falls back to all points', () => {
    const pts = [pt(0, 0.2), pt(0.2, 0.25), pt(0.4, 0.9), pt(5, 0.7)];
    expect(faceAt(pts, 0.2)!.u).toBeCloseTo(0.25);
    expect(faceAt(pts, 3)!.u).toBeCloseTo(0.475); // keine Punkte im Fenster → alle
    expect(faceAt([], 1)).toBeNull();
  });
});

describe('zoomOffset', () => {
  it('keeps the face in place while zooming', () => {
    // Quelle 1920 breit auf 1920er Bild, Gesicht bei 75 %: Bildpunkt bei +480 px
    const x = zoomOffset(0.75, 0, 1920, 1.2, 1920);
    expect(x).toBeCloseTo(-96);
    const before = 0 + (0.75 - 0.5) * 1920;
    const after = x + (0.75 - 0.5) * 1920 * 1.2;
    expect(after).toBeCloseTo(before);
  });
  it('never shows the edge of a picture that filled the frame', () => {
    expect(zoomOffset(1, 0, 1920, 1.2, 1920)).toBeCloseTo(-192); // Grenze (1920·1,2 − 1920)/2
    expect(zoomOffset(0.5, 0, 1920, 1.2, 1920)).toBe(0);
  });
});

describe('crop path', () => {
  it('maps source points into the frame', () => {
    expect(toFrame(0.5, 0, 1000, 1000)).toBe(0.5);
    expect(toFrame(1, 100, 1000, 1000)).toBeCloseTo(1.1);
  });
  it('holds each clip, jumps at cuts and stays centred without faces', () => {
    const fps = 30;
    const path = cropPath(
      [
        { f0: 0, f1: 90, points: Array.from({ length: 15 }, (_, i) => ({ f: i * 6, u: 0.8, v: 0.3 })) },
        { f0: 90, f1: 150, points: [] },
      ],
      fps,
    );
    expect(cropAt(path, 45).u).toBeCloseTo(0.8);
    expect(cropAt(path, 45).v).toBeCloseTo(0.3);
    expect(cropAt(path, 89).u).toBeCloseTo(0.8);
    expect(cropAt(path, 90)).toEqual({ u: 0.5, v: 0.5 });
  });
  it('glides smoothly inside a clip', () => {
    const path = [
      { f: 0, u: 0.2, v: 0.5, cut: true },
      { f: 100, u: 0.8, v: 0.5, cut: false },
    ];
    expect(cropAt(path, 50).u).toBeCloseTo(0.5);
    expect(cropAt(path, 10).u).toBeGreaterThan(0.2);
    expect(cropAt(path, 10).u).toBeLessThan(0.26);
  });
  it('keeps the crop inside the picture', () => {
    // 3413 px breites Bild, 1080er Ausschnitt
    expect(cropEdge(0.5, 3413, 1080)).toBe(Math.round(540 - 1706.5));
    expect(cropEdge(0, 3413, 1080)).toBe(0);
    expect(cropEdge(1, 3413, 1080)).toBe(1080 - 3413);
  });
});
