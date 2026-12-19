/** Sprung-Zooms beim Sprechen: Satzanfänge finden und abwechselnd näher heranzoomen */

export interface ZoomWord {
  text: string;
  /** Timeline-Bilder */
  f0: number;
  f1: number;
}
export interface ZoomPoint {
  frame: number;
  /** 0 = normal, 1 = näher, 2 = ganz nah (Ausrufe) */
  level: 0 | 1 | 2;
}

/**
 * Satzanfänge (nach . ! ? … oder nach einer Pause) als Zoom-Punkte. Sehr kurze Sätze werden mit dem
 * nächsten zusammengefasst, damit es nicht flackert.
 */
export function zoomPlan(words: ZoomWord[], fps: number, minHold = 1.6, pause = 0.55): ZoomPoint[] {
  if (!words.length) return [];
  const starts: { f: number; loud: boolean }[] = [];
  let curStart = words[0].f0;
  let loud = false;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (/!/.test(w.text)) loud = true;
    const next = words[i + 1];
    const endOfSentence = /[.!?…]["“”»]?$/.test(w.text.trim());
    const gap = next ? (next.f0 - w.f1) / fps : Infinity;
    if (!next || endOfSentence || gap >= pause) {
      starts.push({ f: curStart, loud });
      if (next) curStart = next.f0;
      loud = false;
    }
  }
  // zu kurze Abschnitte zusammenfassen
  const merged: { f: number; loud: boolean }[] = [];
  for (let i = 0; i < starts.length; i++) {
    const s = starts[i];
    const nextF = starts[i + 1]?.f ?? words[words.length - 1].f1;
    const last = merged[merged.length - 1];
    if (last && (s.f - last.f) / fps < minHold) {
      last.loud = last.loud || s.loud;
      continue;
    }
    if (!last && (nextF - s.f) / fps < minHold * 0.5 && starts[i + 1]) {
      merged.push({ f: s.f, loud: s.loud || starts[i + 1].loud });
      i++;
      continue;
    }
    merged.push({ ...s });
  }
  // abwechselnd normal / näher; Ausrufe ganz nah; der erste Satz bleibt normal
  return merged.map((s, i) => ({ frame: s.f, level: i === 0 ? 0 : s.loud ? 2 : i % 2 ? 1 : 0 }));
}

/** Zoomfaktor für eine Stufe */
export const zoomFactor = (level: 0 | 1 | 2, strength: number) => (level === 0 ? 1 : level === 1 ? 1 + strength : 1 + strength * 1.7);
