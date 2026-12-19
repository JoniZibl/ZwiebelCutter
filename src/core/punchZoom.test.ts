import { describe, expect, it } from 'vitest';
import { zoomFactor, zoomPlan, type ZoomWord } from './punchZoom';

const fps = 30;
const seq = (texts: string[], start = 0, wordF = 9, gapF = 2): ZoomWord[] => {
  let f = start;
  return texts.map((text) => {
    const w = { text, f0: f, f1: f + wordF };
    f += wordF + gapF;
    return w;
  });
};

describe('zoomPlan', () => {
  it('setzt an Satzanfängen abwechselnde Stufen', () => {
    const w = [...seq(['Das', 'ist', 'der', 'erste', 'Satz.']), ...seq(['Und', 'hier', 'kommt', 'der', 'zweite.'], 60), ...seq(['Und', 'noch', 'ein', 'dritter', 'Satz.'], 120)];
    const p = zoomPlan(w, fps);
    expect(p.map((x) => x.frame)).toEqual([0, 60, 120]);
    expect(p.map((x) => x.level)).toEqual([0, 1, 0]);
  });
  it('Ausrufe werden ganz nah', () => {
    const w = [...seq(['Hallo', 'zusammen', 'und', 'willkommen.']), ...seq(['Das', 'ist', 'ja', 'unglaublich!'], 60)];
    expect(zoomPlan(w, fps)[1].level).toBe(2);
  });
  it('fasst kurze Sätze zusammen', () => {
    const w = [...seq(['Ja.']), ...seq(['Genau.'], 12), ...seq(['Das', 'ist', 'jetzt', 'ein', 'langer', 'Satz.'], 24)];
    const p = zoomPlan(w, fps);
    for (let i = 1; i < p.length; i++) expect((p[i].frame - p[i - 1].frame) / fps).toBeGreaterThanOrEqual(1.6 * 0.5);
    expect(p.length).toBeLessThanOrEqual(2);
  });
  it('Pausen beginnen einen neuen Abschnitt', () => {
    const w = [...seq(['ohne', 'satzzeichen', 'einfach', 'weiter']), ...seq(['nach', 'der', 'pause', 'geht', 'es', 'weiter'], 90)];
    expect(zoomPlan(w, fps).map((x) => x.frame)).toEqual([0, 90]);
  });
  it('Zoomfaktor', () => {
    expect(zoomFactor(0, 0.12)).toBe(1);
    expect(zoomFactor(1, 0.12)).toBeCloseTo(1.12);
    expect(zoomFactor(2, 0.12)).toBeCloseTo(1.204);
  });
});
