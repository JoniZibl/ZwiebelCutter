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

/**
 * Wörter mit Zeitstempeln (Sekunden ab `offset`) zu Untertiteln bündeln: neuer Untertitel bei Satzende,
 * bei einer Sprechpause > maxGap oder wenn der Text nicht mehr in maxLines Zeilen passt. Jeder Untertitel
 * behält die Wortzeiten (relativ zu seinem Beginn) für Karaoke.
 */
export function wordsToCues(words: AsrChunk[], offset: number, maxChars = 42, maxLines = 2, maxGap = 0.8): Cue[] {
  const out: Cue[] = [];
  let cur: { s: number; e: number; text: string }[] = [];
  const flush = () => {
    if (!cur.length) return;
    const start = cur[0].s;
    out.push({
      start,
      end: cur[cur.length - 1].e,
      text: wrapLines(cur.map((w) => w.text).join(' '), maxChars).join('\n'),
      words: cur.map((w) => [+(w.s - start).toFixed(3), +(w.e - start).toFixed(3)] as [number, number]),
    });
    cur = [];
  };
  words.forEach((w, i) => {
    const text = w.text.trim();
    if (!text || /^\[.*\]$|^\(.*\)$/.test(text)) return;
    const s = offset + w.timestamp[0];
    const next = words[i + 1]?.timestamp[0];
    const e = offset + Math.max(w.timestamp[0], w.timestamp[1] ?? (next ?? w.timestamp[0] + 0.3));
    const last = cur[cur.length - 1];
    const candidate = [...cur.map((x) => x.text), text].join(' ');
    if (last && (s - last.e > maxGap || wrapLines(candidate, maxChars).length > maxLines)) flush();
    cur.push({ s, e, text });
    // Satzende: abschließen, wenn der Untertitel nicht winzig ist
    if (/[.!?…]$/.test(text) && cur.map((x) => x.text).join(' ').length >= 12) flush();
  });
  flush();
  // kurze Nachlaufzeit, ohne in den nächsten hineinzuragen
  for (let i = 0; i < out.length; i++) {
    const lim = i + 1 < out.length ? out[i + 1].start : Infinity;
    out[i].end = Math.min(lim, Math.max(out[i].end + 0.25, out[i].start + 0.6));
  }
  return out;
}
