import { describe, expect, it } from 'vitest';
import { karaokeChars } from './karaoke';

describe('karaokeChars', () => {
  const words: [number, number][] = [[0, 0.4], [0.5, 0.9], [1.0, 1.5]];
  it('counts characters of spoken words (newlines excluded)', () => {
    expect(karaokeChars('Hallo du\nda', words, -1)).toBe(0);
    expect(karaokeChars('Hallo du\nda', words, 0.1)).toBe(5);
    expect(karaokeChars('Hallo du\nda', words, 0.6)).toBe(8);
    expect(karaokeChars('Hallo du\nda', words, 2)).toBe(10);
  });
});
