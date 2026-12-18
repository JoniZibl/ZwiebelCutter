/**
 * Pausen erkennen: aus den Wellenform-Spitzen (100 Werte/s, 8 Bit) leise Abschnitte finden.
 * Ergebnis in Quellsekunden; an den Rändern bleibt ein Polster, damit Wörter nicht abgeschnitten werden.
 */
export interface SilenceOpts {
  /** Schwelle in dBFS (Spitze); darunter gilt als still. Auflösung der Spitzen reicht bis ca. −42 dB */
  thresholdDb: number;
  /** kürzeste Pause in Sekunden, die entfernt wird */
  minSilence: number;
  /** Polster in Sekunden, das vor/nach dem Sprechen stehen bleibt */
  padding: number;
}

export const DEFAULT_SILENCE: SilenceOpts = { thresholdDb: -32, minSilence: 0.6, padding: 0.12 };

export function silentRanges(peaks: Int8Array, t0: number, t1: number, o: SilenceOpts, rate = 100): [number, number][] {
  const thr = Math.pow(10, o.thresholdDb / 20) * 127;
  const n = peaks.length >> 1;
  const b0 = Math.max(0, Math.floor(t0 * rate));
  const b1 = Math.min(n, Math.ceil(t1 * rate));
  const out: [number, number][] = [];
  let runStart = -1;
  const flush = (end: number) => {
    if (runStart < 0) return;
    const a = runStart / rate,
      b = end / rate;
    if (b - a >= o.minSilence) {
      // an den Clip-Rändern kein Polster nötig
      const s = runStart <= b0 ? t0 : a + o.padding;
      const e = end >= b1 ? t1 : b - o.padding;
      if (e - s > 0.05) out.push([Math.max(t0, s), Math.min(t1, e)]);
    }
    runStart = -1;
  };
  for (let b = b0; b < b1; b++) {
    const lvl = Math.max(Math.abs(peaks[b * 2]), Math.abs(peaks[b * 2 + 1]));
    if (lvl < thr) {
      if (runStart < 0) runStart = b;
    } else flush(b);
  }
  flush(b1);
  return out;
}

/** Szenenwechsel aus Histogramm-Abständen benachbarter Bilder (0..1) */
export function sceneCuts(times: number[], diffs: number[], sensitivity = 0.5, minScene = 0.6): number[] {
  // Schwelle: absolut (je nach Empfindlichkeit) und relativ zum lokalen Median
  const abs = 0.55 - sensitivity * 0.4; // 0.15 … 0.55
  const cuts: number[] = [];
  let last = -Infinity;
  for (let i = 1; i < diffs.length; i++) {
    const win = diffs.slice(Math.max(1, i - 8), Math.min(diffs.length, i + 9));
    const sorted = [...win].sort((a, b) => a - b);
    const med = sorted[sorted.length >> 1] ?? 0;
    if (diffs[i] > abs && diffs[i] > med * 3 + 0.05 && times[i] - last >= minScene) {
      cuts.push(times[i]);
      last = times[i];
    }
  }
  return cuts;
}
