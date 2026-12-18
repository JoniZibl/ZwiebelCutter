import { describe, expect, it } from 'vitest';
import { formatSrtTime, parseSubtitles, parseTimestamp, toSrt } from './subtitles';
import { animStateAt, revealCount } from './clipAnim';

describe('Untertitel', () => {
  it('liest SRT mit CRLF, BOM und Formatierung', () => {
    const srt = '\uFEFF1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Hallo</i> Welt\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nZeile 1\r\nZeile 2\r\n';
    expect(parseSubtitles(srt)).toEqual([
      { start: 1, end: 2.5, text: 'Hallo Welt' },
      { start: 3, end: 4, text: 'Zeile 1\nZeile 2' },
    ]);
  });
  it('liest WebVTT mit Kopf, Kurzzeiten und Einstellungen', () => {
    const vtt = 'WEBVTT\n\nNOTE Kommentar\n\n00:01.000 --> 00:02.000 line:90%\nKurz\n\nid-2\n01:00:00.500 --> 01:00:01.000\n<v Anna>Hi</v>\n';
    expect(parseSubtitles(vtt)).toEqual([
      { start: 1, end: 2, text: 'Kurz' },
      { start: 3600.5, end: 3601, text: 'Hi' },
    ]);
  });
  it('überspringt kaputte Blöcke', () => {
    expect(parseSubtitles('1\nquatsch\nText\n\n2\n00:00:05,000 --> 00:00:04,000\nrückwärts')).toEqual([]);
  });
  it('Zeitformat hin und zurück', () => {
    expect(formatSrtTime(3725.0456)).toBe('01:02:05,046');
    expect(parseTimestamp('01:02:05,046')).toBeCloseTo(3725.046);
    const cues = [{ start: 0.5, end: 1.25, text: 'A' }];
    expect(parseSubtitles(toSrt(cues))).toEqual(cues);
  });
});

describe('Clip-Animationen', () => {
  const anim = { in: 'fade' as const, out: 'slideUp' as const, inDur: 10, outDur: 10 };
  it('blendet ein und aus', () => {
    expect(animStateAt(anim, 0, 100, 1920, 1080)!.opacity).toBe(0);
    expect(animStateAt(anim, 50, 100, 1920, 1080)!.opacity).toBe(1);
    const last = animStateAt(anim, 99, 100, 1920, 1080)!;
    expect(last.opacity).toBe(0);
    expect(last.dy).toBeGreaterThan(0);
  });
  it('kürzt bei kurzen Clips anteilig', () => {
    const st = animStateAt(anim, 5, 10, 1920, 1080)!;
    expect(st.opacity).toBeGreaterThan(0);
  });
  it('Schreibmaschine und Wort für Wort', () => {
    expect(revealCount('Hallo Welt', 0.5, 'chars')).toBe(5);
    // 2 von 4 Wörtern: "Eins zwei" = 9 Zeichen (Umbrüche zählen nicht)
    expect(revealCount('Eins zwei\ndrei vier', 0.5, 'words')).toBe(9);
    expect(revealCount('Eins\nzwei', 0.5, 'words')).toBe(4);
  });
});
