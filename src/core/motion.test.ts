import { describe, expect, it } from 'vitest';
import { decodeMotion, encodeMotion, estimateMotion, fitSimilarity, gaussSmooth, stabAt } from './motion';
import type { MotionData, Stabilization } from './types';

/** Strukturierte Szene als Funktion (Pixel → Grauwert), damit Verschiebung/Drehung exakt möglich ist */
function scene(x: number, y: number) {
  return 128 + 50 * Math.sin(x * 0.11) * Math.cos(y * 0.09) + 40 * Math.sin((x + 2 * y) * 0.047) + 30 * Math.cos(x * 0.031 - y * 0.06) + 20 * Math.sin(x * 0.23 + y * 0.19);
}
/** Bild der Szene, gesehen durch eine Kamera, die um (tx, ty) verschoben und um a gedreht ist */
function render(w: number, h: number, tx: number, ty: number, a = 0, s = 1) {
  const out = new Uint8Array(w * h);
  const c = Math.cos(a),
    sn = Math.sin(a);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      // Bildinhalt bewegt sich um +t (Szene → Bild)
      const px = x - w / 2 - tx,
        py = y - h / 2 - ty;
      const ux = (c * px + sn * py) / s,
        uy = (-sn * px + c * py) / s;
      out[y * w + x] = Math.max(0, Math.min(255, Math.round(scene(ux + w / 2, uy + h / 2))));
    }
  return out;
}

describe('Bewegungsschätzung', () => {
  const W = 320,
    H = 180;
  it('erkennt eine reine Verschiebung (Unterpixel)', () => {
    const a = render(W, H, 0, 0),
      b = render(W, H, 4.5, -2.25);
    const [dx, dy, da, ds] = estimateMotion(a, b, W, H);
    expect(dx * W).toBeCloseTo(4.5, 0);
    expect(dy * W).toBeCloseTo(-2.25, 0);
    expect(Math.abs(da)).toBeLessThan(0.003);
    expect(ds).toBeCloseTo(1, 2);
  });
  it('erkennt große Schwenks über die Grobsuche', () => {
    const [dx] = estimateMotion(render(W, H, 0, 0), render(W, H, 18, 0), W, H);
    expect(dx * W).toBeCloseTo(18, 0);
  });
  it('erkennt eine Drehung', () => {
    const [, , da] = estimateMotion(render(W, H, 0, 0), render(W, H, 0, 0, 0.02), W, H);
    expect(da).toBeCloseTo(0.02, 2);
  });
  it('Ähnlichkeitstransformation wird exakt angepasst', () => {
    const P = [
      [0, 0],
      [10, 0],
      [0, 10],
      [7, -3],
    ];
    const a = 0.99,
      b = 0.05;
    const Q = P.map(([x, y]) => [a * x - b * y + 3, b * x + a * y - 1]);
    const m = fitSimilarity(P, Q)!;
    expect(m[0]).toBeCloseTo(a);
    expect(m[1]).toBeCloseTo(b);
    expect(m[2]).toBeCloseTo(3);
    expect(m[3]).toBeCloseTo(-1);
  });
});

describe('Glättung und Korrektur', () => {
  it('Kodierung ist verlustfrei (Float32)', () => {
    const rows = [
      [0, 0, 0, 0, 1],
      [0.04, 0.01, -0.02, 0.001, 1.002],
    ];
    expect(Array.from(decodeMotion(encodeMotion(rows)))).toEqual(rows.flat().map((v) => Math.fround(v)));
  });
  it('Gauß-Glättung erhält Konstanten und dämpft Zittern', () => {
    const v = Float64Array.from({ length: 100 }, (_, i) => 5 + (i % 2 ? 1 : -1));
    const s = gaussSmooth(v, 4);
    expect(s[50]).toBeCloseTo(5, 2);
    expect(gaussSmooth(new Float64Array(10).fill(3), 2)[0]).toBeCloseTo(3);
  });
  it('Stativ-Modus hebt Zittern um einen Mittelpunkt auf', () => {
    // Kamera zittert: abwechselnd +0.01 / −0.01 Bildbreiten
    const rows: number[][] = [];
    for (let i = 0; i < 60; i++) rows.push([i / 30, i === 0 ? 0 : i % 2 ? 0.01 : -0.01, 0, 0, 1]);
    const m: MotionData = { t0: 0, t1: 59 / 30, data: encodeMotion(rows) };
    const st: Stabilization = { enabled: true, mode: 'lock', smooth: 0.5, zoom: 0 };
    // Bahn: 0, 0.01, 0, 0.01 … → Mittel 0.005 → Korrektur ±0.005
    const a = stabAt(m, st, 1 / 30, 16 / 9)!;
    const b = stabAt(m, st, 2 / 30, 16 / 9)!;
    expect(a.dx).toBeCloseTo(-0.005, 4);
    expect(b.dx).toBeCloseTo(0.005, 4);
    expect(a.zoom).toBeGreaterThan(1.009);
    expect(a.zoom).toBeLessThan(1.02);
    expect(stabAt(m, st, 5, 16 / 9)).toBeNull();
  });
});
