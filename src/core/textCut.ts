/** Schneiden über Text: reine Hilfsfunktionen (Wörter, Füllwörter, Pausen → Quellbereiche) */
import type { AsrChunk } from './transcript';

/** Wort mit Quellzeiten in Sekunden */
export type Word = [text: string, start: number, end: number];

/** Whisper-Fenster (Zeiten relativ zum Fensteranfang) → Wortliste in Quellsekunden */
export function chunksToWords(windows: { start: number; end: number; chunks: AsrChunk[] }[], t0 = 0): Word[] {
  const out: Word[] = [];
  for (const w of windows) {
    const off = t0 + w.start;
    w.chunks.forEach((c, i) => {
      const text = c.text.trim();
      if (!text || /^\[.*\]$|^\(.*\)$/.test(text)) return;
      const s = off + c.timestamp[0];
      const next = w.chunks[i + 1]?.timestamp[0];
      let e = off + Math.max(c.timestamp[0], c.timestamp[1] ?? next ?? c.timestamp[0] + 0.3);
      e = Math.min(e, t0 + w.end);
      const r = (x: number) => Math.round(x * 1000) / 1000;
      out.push([text, r(s), r(Math.max(s + 0.05, e))]);
    });
  }
  return out.sort((a, b) => a[1] - b[1]);
}

const norm = (s: string) => s.toLowerCase().replace(/[.,!?;:…"'„“»«()-]/g, '').trim();
/** Typische Füllwörter (Deutsch/Englisch) */
const FILLER = /^(ä+h*m*|ö+h*m*|e+h*m+|h+m+|m+h*m+|u+h+m*|u+m+|e+r+m+|e+h+)$/;
export const isFiller = (text: string) => FILLER.test(norm(text));

/** Bereiche zusammenfassen, die sich überlappen oder fast berühren */
export function mergeRanges(r: [number, number][], join = 0.04): [number, number][] {
  const s = r.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const out: [number, number][] = [];
  for (const [a, b] of s) {
    const l = out[out.length - 1];
    if (l && a <= l[1] + join) l[1] = Math.max(l[1], b);
    else out.push([a, b]);
  }
  return out;
}

/**
 * Zu entfernende Quellbereiche für gewählte Wörter. Ein gelöschtes Wort nimmt die natürliche
 * kurze Pause danach mit; eine lange Pause bleibt stehen (dafür gibt es „Pausen kürzen“).
 */
export function cutRangesForWords(words: Word[], sel: Set<number>, tail = 0.3, lead = 0.03): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < words.length; i++) {
    if (!sel.has(i)) continue;
    let j = i;
    while (sel.has(j + 1) && j + 1 < words.length) j++;
    const prev = words[i - 1];
    const next = words[j + 1];
    const a = Math.max(prev ? prev[2] : -Infinity, words[i][1] - lead);
    const b = next ? Math.max(words[j][2], Math.min(next[1] - lead, words[j][2] + tail)) : words[j][2] + 0.1;
    out.push([Math.max(0, a), b]);
    i = j;
  }
  return mergeRanges(out);
}

/** Pausen zwischen Wörtern, die länger als `min` sind; `keep` Sekunden Luft bleiben stehen */
export function pauseRanges(words: Word[], min = 1, keep = 0.35): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < words.length; i++) {
    const gap = words[i + 1][1] - words[i][2];
    if (gap > min) out.push([words[i][2] + keep / 2, words[i + 1][1] - keep / 2]);
  }
  return out;
}
