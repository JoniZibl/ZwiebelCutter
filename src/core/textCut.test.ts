import { describe, expect, it } from 'vitest';
import { chunksToWords, cutRangesForWords, isFiller, mergeRanges, pauseRanges, type Word } from './textCut';

const W: Word[] = [
  ['Hallo', 0, 0.4],
  ['äh,', 0.5, 0.8],
  ['wir', 0.85, 1.0],
  ['starten', 1.05, 1.5],
  ['jetzt.', 3.2, 3.6],
];

describe('textCut', () => {
  it('erkennt Füllwörter', () => {
    expect(['äh,', 'Ähm', 'hmm', 'Mhm.', 'uh', 'um', 'erm', 'öhm'].every(isFiller)).toBe(true);
    expect(['Hallo', 'um zu', 'hier', 'Uhr', 'eh da', 'mehr'].some(isFiller)).toBe(false);
  });
  it('schneidet ein Wort samt kurzer Pause danach', () => {
    const r = cutRangesForWords(W, new Set([1]));
    expect(r).toHaveLength(1);
    expect(r[0][0]).toBeCloseTo(0.47, 2);
    expect(r[0][1]).toBeCloseTo(0.82, 2);
  });
  it('fasst Wortfolgen zusammen und lässt lange Pausen stehen', () => {
    const r = cutRangesForWords(W, new Set([2, 3]));
    expect(r).toHaveLength(1);
    expect(r[0][0]).toBeCloseTo(0.82, 2);
    expect(r[0][1]).toBeCloseTo(1.8, 2);
  });
  it('findet lange Pausen', () => {
    const p = pauseRanges(W, 1, 0.4);
    expect(p).toEqual([[1.7, 3.0]]);
  });
  it('verbindet Bereiche', () => {
    expect(mergeRanges([[2, 3], [0, 1], [1.02, 1.5]])).toEqual([[0, 1.5], [2, 3]]);
  });
  it('wandelt Whisper-Fenster um', () => {
    const w = chunksToWords([{ start: 10, end: 12, chunks: [{ text: ' Hi', timestamp: [0, 0.5] }, { text: '[Musik]', timestamp: [0.5, 1] }, { text: ' du', timestamp: [1.2, null] }] }], 5);
    expect(w).toEqual([['Hi', 15, 15.5], ['du', 16.2, 16.5]]);
  });
});
