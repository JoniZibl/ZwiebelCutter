/**
 * Musik an eine Ziellänge anpassen: ganze Takte (4 Schläge) aus der Mitte herausnehmen
 * oder wiederholen, Anfang und Ende des Lieds bleiben erhalten. Ein kleiner Rest wird am Ende
 * weich ausgeblendet. Alle Zeiten in Quellsekunden.
 */
export interface MusicFit {
  /** Quellabschnitte, die nacheinander gespielt werden */
  segments: [number, number][];
  /** Ende musste gekürzt werden → ausblenden */
  trimmedEnd: boolean;
  /** Abschnitte wurden im Takt geschnitten (sonst nur Ende gekürzt / ganz wiederholt) */
  onBeat: boolean;
}

const sum = (s: [number, number][]) => s.reduce((a, [x, y]) => a + (y - x), 0);

/** Letzten Abschnitt kürzen, bis die Gesamtlänge passt */
function trimTo(seg: [number, number][], target: number): boolean {
  let over = sum(seg) - target;
  if (over <= 1e-3) return false;
  while (over > 1e-3 && seg.length) {
    const last = seg[seg.length - 1];
    const len = last[1] - last[0];
    if (len > over + 0.05) {
      last[1] -= over;
      over = 0;
    } else {
      seg.pop();
      over -= len;
    }
  }
  return true;
}

/**
 * @param beats Schlagzeiten (Quellsekunden, aufsteigend); leer = kein Takt bekannt
 * @param period Sekunden pro Schlag
 */
export function fitMusic(beats: number[], period: number, srcIn: number, srcEnd: number, target: number): MusicFit {
  const len = srcEnd - srcIn;
  const inner = beats.filter((b) => b > srcIn + 2 && b < srcEnd - 3);
  // Länge passt schon (bis auf einen halben Schlag)
  if (Math.abs(len - target) < Math.max(0.05, period / 2) || target <= 0) {
    const seg: [number, number][] = [[srcIn, srcEnd]];
    return { segments: seg, trimmedEnd: trimTo(seg, target), onBeat: false };
  }

  if (len > target) {
    // kürzen: m Schläge (möglichst ganze Takte) aus der Mitte heraus
    const excess = len - target;
    const maxBeats = Math.floor(excess / period + 1e-6);
    let m = maxBeats >= 4 ? maxBeats - (maxBeats % 4) : maxBeats;
    if (m >= 1 && inner.length > m) {
      // Schnitt möglichst in der Mitte, auf einem Taktanfang (Index durch 4 teilbar)
      const mid = (srcIn + srcEnd) / 2;
      let best = -1,
        bestD = Infinity;
      for (let i = 0; i + m < inner.length; i++) {
        const d = Math.abs((inner[i] + inner[i + m]) / 2 - mid) + (i % 4 ? period * 8 : 0);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      if (best >= 0) {
        const seg: [number, number][] = [
          [srcIn, inner[best]],
          [inner[best + m], srcEnd],
        ];
        return { segments: seg, trimmedEnd: trimTo(seg, target), onBeat: true };
      }
    }
    m = 0;
    const seg: [number, number][] = [[srcIn, srcEnd]];
    return { segments: seg, trimmedEnd: trimTo(seg, target), onBeat: false };
  }

  // verlängern: einen Abschnitt aus der Mitte (ganze Takte) wiederholen
  const deficit = target - len;
  if (inner.length >= 5) {
    // Wiederholungsbereich: zwischen 25 % und 75 % des Lieds
    const lo = inner.findIndex((b) => b >= srcIn + len * 0.25);
    let bestPlan: { a: number; b: number; k: number; waste: number } | null = null;
    for (let m = 4; lo >= 0 && lo + m < inner.length && inner[lo + m] <= srcIn + len * 0.8; m += 4) {
      const L = inner[lo + m] - inner[lo];
      const k = Math.ceil((deficit - 1e-6) / L);
      if (k > 60) continue;
      const waste = k * L - deficit + k * 0.3; // weniger Wiederholungen bevorzugen
      if (!bestPlan || waste < bestPlan.waste) bestPlan = { a: inner[lo], b: inner[lo + m], k, waste };
    }
    if (bestPlan) {
      const { a, b, k } = bestPlan;
      const seg: [number, number][] = [[srcIn, b]];
      for (let i = 1; i < k; i++) seg.push([a, b]);
      seg.push([a, srcEnd]);
      return { segments: seg, trimmedEnd: trimTo(seg, target), onBeat: true };
    }
  }
  // ohne Takt: ganzes Lied wiederholen
  const seg: [number, number][] = [];
  while (sum(seg) < target - 1e-3 && seg.length < 200) seg.push([srcIn, srcEnd]);
  return { segments: seg, trimmedEnd: trimTo(seg, target), onBeat: false };
}
