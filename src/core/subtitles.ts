/**
 * Untertitel: SRT- und WebVTT-Parser sowie SRT-Ausgabe (rein, ohne DOM).
 */
export interface Cue {
  /** Sekunden */
  start: number;
  end: number;
  text: string;
  /** Wortzeiten [Beginn, Ende] in Sekunden relativ zum Untertitelbeginn (Karaoke) */
  words?: [number, number][];
}

/** "00:01:02,345" / "01:02.345" / "1:02:03.4" → Sekunden */
export function parseTimestamp(s: string): number | null {
  const m = s.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/);
  if (!m) return null;
  const h = m[1] ? parseInt(m[1]) : 0;
  const ms = m[4] ? parseInt(m[4].padEnd(3, '0')) : 0;
  return h * 3600 + parseInt(m[2]) * 60 + parseInt(m[3]) + ms / 1000;
}

/** Entfernt einfache Formatierung (<i>, <b>, {\an8}, VTT-Tags) */
function cleanText(t: string): string {
  return t
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/<\/?[a-zA-Z][^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

/** Liest SRT oder WebVTT (automatisch erkannt). Ungültige Blöcke werden übersprungen. */
export function parseSubtitles(src: string): Cue[] {
  const text = src.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const blocks = text.split(/\n{2,}/);
  const cues: Cue[] = [];
  for (const b of blocks) {
    const lines = b.split('\n').filter((l, i) => i > 0 || l.trim() !== '');
    const ti = lines.findIndex((l) => l.includes('-->'));
    if (ti < 0) continue; // WEBVTT-Kopf, NOTE, STYLE, Nummern ohne Zeit …
    const [a, rest] = lines[ti].split('-->');
    const start = parseTimestamp(a);
    // VTT: nach der Endzeit können Einstellungen folgen ("line:90%")
    const end = parseTimestamp((rest ?? '').trim().split(/\s+/)[0] ?? '');
    if (start == null || end == null || end <= start) continue;
    const body = cleanText(lines.slice(ti + 1).join('\n'));
    if (!body) continue;
    cues.push({ start, end, text: body });
  }
  return cues.sort((x, y) => x.start - y.start);
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

export function formatSrtTime(sec: number): string {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3600000),
    m = Math.floor((ms % 3600000) / 60000),
    s = Math.floor((ms % 60000) / 1000);
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms % 1000, 3)}`;
}

export function toSrt(cues: Cue[]): string {
  return (
    cues
      .slice()
      .sort((a, b) => a.start - b.start)
      .map((c, i) => `${i + 1}\n${formatSrtTime(c.start)} --> ${formatSrtTime(c.end)}\n${c.text.trim()}`)
      .join('\n\n') + '\n'
  );
}
