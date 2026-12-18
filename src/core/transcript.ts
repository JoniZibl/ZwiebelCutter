/** Spracherkennung → Untertitel: Audio in Fenster teilen und Erkennungsabschnitte in lesbare Untertitel zerlegen */
import type { Cue } from './subtitles';

/**
 * Teilt ein Signal in Fenster von höchstens `maxLen` Sekunden. Geschnitten wird an der leisesten Stelle
 * (100-ms-Blöcke) in den letzten `search` Sekunden eines Fensters, damit möglichst kein Wort zerteilt wird.
 */
export function splitWindows(pcm: Float32Array, sr: number, maxLen = 28, search = 8): [number, number][] {
  const n = pcm.length;
  const max = Math.floor(maxLen * sr);
  const blk = Math.max(1, Math.floor(sr / 10));
  const out: [number, number][] = [];
  let a = 0;
  while (n - a > max) {
    let best = a + max;
    let bestE = Infinity;
    for (let s = a + max - Math.floor(search * sr); s + blk <= a + max; s += blk) {
      let e = 0;
      for (let i = s; i < s + blk; i++) e += pcm[i] * pcm[i];
      if (e < bestE) {
        bestE = e;
        best = s + (blk >> 1);
      }
    }
    out.push([a, best]);
    a = best;
  }
  if (n - a > sr * 0.2 || !out.length) out.push([a, n]);
  return out;
}

export interface AsrChunk {
  text: string;
  /** Sekunden relativ zum Fensteranfang; Ende kann fehlen (letzter Abschnitt) */
  timestamp: [number, number | null];
}

/** Zeilen umbrechen (max. `maxChars` je Zeile), ohne Wörter zu trennen */
export function wrapLines(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const w of text.split(/\s+/).filter(Boolean)) {
    if (cur && cur.length + 1 + w.length > maxChars) {
      lines.push(cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) lines.push(cur);
  return lines;
}

/**
 * Erkennungsabschnitte in Untertitel umwandeln: lange Abschnitte werden in Blöcke zu höchstens
 * `maxLines` Zeilen geteilt; die Zeit wird nach Zeichenanzahl verteilt (Schätzung, keine Wortzeiten).
 */
export function chunksToCues(chunks: AsrChunk[], offset: number, windowEnd: number, maxChars = 42, maxLines = 2, minDur = 0.6): Cue[] {
  const out: Cue[] = [];
  chunks.forEach((c, i) => {
    const text = c.text.replace(/\s+/g, ' ').trim();
    if (!text || /^\[.*\]$|^\(.*\)$/.test(text)) return; // [Musik], (Applaus) …
    const s = offset + c.timestamp[0];
    const next = chunks[i + 1]?.timestamp[0];
    const e = offset + (c.timestamp[1] ?? (next !== undefined ? next : windowEnd - offset));
    const lines = wrapLines(text, maxChars);
    const blocks: string[][] = [];
    for (let k = 0; k < lines.length; k += maxLines) blocks.push(lines.slice(k, k + maxLines));
    const total = blocks.reduce((sum, b) => sum + b.join(' ').length, 0) || 1;
    let t = s;
    const span = Math.max(minDur, e - s);
    for (const b of blocks) {
      const d = (span * b.join(' ').length) / total;
      out.push({ start: t, end: t + d, text: b.join('\n') });
      t += d;
    }
  });
  return out;
}
