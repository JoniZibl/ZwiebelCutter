import { describe, expect, it } from 'vitest';
import { cropShare, defaultTargets, overLimits, TARGETS } from './platforms';

const T = (id: string) => TARGETS.find((x) => x.id === id)!;
describe('platforms', () => {
  it('berechnet den abgeschnittenen Anteil', () => {
    expect(cropShare(1920, 1080, T('wide'))).toBeCloseTo(0);
    expect(cropShare(1920, 1080, T('vertical'))).toBeCloseTo(1 - (9 / 16) / (16 / 9));
    expect(cropShare(1920, 1080, T('square'))).toBeCloseTo(1 - 9 / 16);
  });
  it('meldet zu lange Videos', () => {
    expect(overLimits(T('vertical'), 200).map(([n]) => n)).toEqual(['YouTube Shorts', 'Instagram Reels', 'Instagram Story']);
    expect(overLimits(T('vertical'), 30)).toEqual([]);
  });
  it('wählt passende Formate vor', () => {
    expect(defaultTargets(1920, 1080)).toEqual(['wide', 'vertical']);
    expect(defaultTargets(1080, 1920)).toEqual(['vertical', 'square']);
    expect(defaultTargets(1080, 1350)).toEqual(['portrait', 'vertical']);
  });
});
