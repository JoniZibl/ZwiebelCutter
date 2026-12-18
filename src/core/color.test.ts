import { describe, expect, it } from 'vitest';
import { applyLgg, curveFn, defaultGrade, encodeLutData, gradeIsNeutral, parseCube, sampleLut, wheelChannels } from './color';

function identityCube(n: number, title = 'Ident') {
  let s = `TITLE "${title}"\nLUT_3D_SIZE ${n}\n`;
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) s += `${r / (n - 1)} ${g / (n - 1)} ${b / (n - 1)}\n`;
  return s;
}

describe('Farbkorrektur', () => {
  it('neutrale Korrektur ändert nichts', () => {
    const g = defaultGrade();
    expect(gradeIsNeutral(g)).toBe(true);
    const ch = wheelChannels(g);
    for (const x of [0, 0.25, 0.5, 1]) expect(applyLgg(x, ch.lift[0], ch.gamma[0], ch.gain[0])).toBeCloseTo(x, 6);
  });
  it('Gain hellt auf, Lift hebt Schwarz an', () => {
    const g = {
      ...defaultGrade(),
      gain: [0, 0, 0, 0.5] as [number, number, number, number],
      lift: [0, 0, 0, 0.2] as [number, number, number, number],
    };
    const ch = wheelChannels(g);
    expect(applyLgg(0.5, ch.lift[0], ch.gamma[0], ch.gain[0])).toBeGreaterThan(0.5);
    expect(applyLgg(0, ch.lift[0], ch.gamma[0], ch.gain[0])).toBeGreaterThan(0);
  });
  it('Kurven: Identität, Endpunkte, Monotonie', () => {
    const id = curveFn([
      [0, 0],
      [1, 1],
    ]);
    expect(id(0.3)).toBeCloseTo(0.3, 6);
    const s = curveFn([
      [0, 0],
      [0.25, 0.15],
      [0.75, 0.85],
      [1, 1],
    ]);
    expect(s(0)).toBeCloseTo(0, 6);
    expect(s(1)).toBeCloseTo(1, 6);
    expect(s(0.25)).toBeCloseTo(0.15, 6);
    let prev = -1;
    for (let x = 0; x <= 1; x += 0.01) {
      const y = s(x);
      expect(y).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = y;
    }
  });
  it('.cube lesen und trilinear auswerten', () => {
    const c = parseCube(identityCube(5, 'Test'));
    expect(c.title).toBe('Test');
    expect(c.size).toBe(5);
    const [r, g, b] = sampleLut(c.data, c.size, 0.33, 0.6, 0.9);
    expect(r).toBeCloseTo(0.33, 5);
    expect(g).toBeCloseTo(0.6, 5);
    expect(b).toBeCloseTo(0.9, 5);
    expect(typeof encodeLutData(c.data)).toBe('string');
  });
  it('.cube-Fehler werden erkannt', () => {
    expect(() => parseCube('LUT_1D_SIZE 4\n0 0 0')).toThrow();
    expect(() => parseCube('LUT_3D_SIZE 2\n0 0 0\n1 1 1')).toThrow();
  });
});
