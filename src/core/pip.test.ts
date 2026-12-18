import { describe, expect, it } from 'vitest';
import { pipProps } from './pip';

describe('Bild im Bild', () => {
  const W = 1920,
    H = 1080;
  it('Ecke oben rechts liegt mit Rand im Bild', () => {
    const p = pipProps('tr', 1920, 1080, W, H);
    const w = 1920 * p.scaleX!,
      h = 1080 * p.scaleY!;
    expect(p.x! + w / 2).toBeLessThanOrEqual(W / 2);
    expect(p.y! - h / 2).toBeGreaterThanOrEqual(-H / 2);
    expect(p.x).toBeGreaterThan(0);
    expect(p.y).toBeLessThan(0);
  });
  it('geteilter Bildschirm füllt genau eine Hälfte', () => {
    const p = pipProps('splitL', 1920, 1080, W, H);
    // sichtbare Breite = Bildbreite × Skalierung × (1 − Beschnitt)
    const vis = 1920 * p.scaleX! * (1 - p.cropL! - p.cropR!);
    expect(vis).toBeCloseTo(W / 2);
    expect(p.x).toBe(-W / 4);
    expect(1080 * p.scaleY!).toBeCloseTo(H);
  });
  it('Hochformat-Quelle im Querformat-Projekt: Split füllt die Höhe', () => {
    const p = pipProps('splitR', 1080, 1920, W, H);
    const fit = Math.min(W / 1080, H / 1920);
    expect(1920 * fit * p.scaleY!).toBeCloseTo(H);
    expect(p.cropL).toBe(0); // schmaler als eine Hälfte → nichts beschneiden
  });
});
