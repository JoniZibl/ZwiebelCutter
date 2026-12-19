/**
 * Erster Schnitt: Bewertung von Aufnahmen und Auswahl der besten Stellen.
 * Reine Funktionen (ohne Browser-APIs), damit sie testbar sind.
 */

/** Messwerte eines Stichprobenbildes (aus dem Analyse-Worker) */
export interface FrameStat {
  t: number;
  /** Schärfe: Varianz des Laplace-Filters auf der Helligkeit */
  sharp: number;
  /** mittlere Helligkeit 0..1 */
  luma: number;
  /** Kontrast: Standardabweichung der Helligkeit 0..0.5 */
  contrast: number;
  /** Bewegung: mittlere Helligkeitsänderung zum vorigen Bild 0..1 */
  motion: number;
}

export interface Scored {
  t: number;
  score: number;
}

/** p-Quantil (0..1) einer Zahlenliste */
export function quantile(xs: number[], p: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const i = Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))));
  return s[i];
}

/**
 * Bewertet Stichproben 0..1. Schärfe wird an `sharpRef` (z. B. 90-%-Quantil über alle Aufnahmen)
 * gemessen, damit unscharfe Aufnahmen gegenüber scharfen verlieren.
 */
export function scoreFrames(stats: FrameStat[], sharpRef: number): Scored[] {
  const ref = Math.max(1e-6, sharpRef);
  return stats.map((s) => {
    const sharp = Math.min(1, s.sharp / ref);
    // gut belichtet: Mitte gut, sehr dunkel/hell schlecht
    const exposure = Math.max(0, 1 - Math.pow(Math.abs(s.luma - 0.5) * 2, 2) * 1.1);
    const contrast = Math.min(1, s.contrast / 0.22);
    // etwas Bewegung ist lebendig, starkes Wackeln/Schwenken schlecht
    const m = s.motion;
    const motion = m < 0.01 ? 0.65 : m <= 0.09 ? 1 : Math.max(0, 1 - (m - 0.09) * 6);
    // Wackeln: viel Bewegung bei geringer Schärfe zusätzlich abwerten
    const shake = m > 0.06 && sharp < 0.45 ? 0.25 : 0;
    const score = 0.45 * sharp + 0.22 * exposure + 0.13 * contrast + 0.2 * motion - shake;
    return { t: s.t, score: Math.max(0, Math.min(1, score)) };
  });
}

/**
 * Beste, sich nicht überschneidende Abschnitte der Länge `len` (Sekunden) innerhalb einer Aufnahme
 * der Länge `dur`. Die ersten/letzten `edge` Sekunden (Start/Stopp-Wackler) werden gemieden.
 * Liefert Startzeiten (aufsteigend) und Durchschnittswert.
 */
export function bestSegments(scored: Scored[], dur: number, len: number, count: number, edge = 0.35, gap = 0.25): { start: number; score: number }[] {
  if (count <= 0 || dur <= 0) return [];
  const lo = Math.min(edge, Math.max(0, (dur - len) / 2));
  const hi = Math.max(lo, dur - len - lo);
  // Kandidaten im Raster der Stichproben (mind. 0,1 s)
  const step = Math.max(0.1, scored.length > 1 ? scored[1].t - scored[0].t : 0.25);
  const cands: { start: number; score: number }[] = [];
  for (let s = lo; s <= hi + 1e-9; s += step) {
    let sum = 0,
      n = 0;
    for (const x of scored) if (x.t >= s && x.t < s + len) (sum += x.score), n++;
    cands.push({ start: Math.round(s * 1000) / 1000, score: n ? sum / n : 0 });
  }
  if (!cands.length) cands.push({ start: 0, score: 0 });
  cands.sort((a, b) => b.score - a.score);
  const out: { start: number; score: number }[] = [];
  for (const c of cands) {
    if (out.length >= count) break;
    if (out.some((o) => Math.abs(o.start - c.start) < len + gap)) continue;
    out.push(c);
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Schläge je Schnitt, damit ein Schnitt etwa `target` Sekunden dauert (1, 2, 4 oder 8 Schläge) */
export function beatsPerCut(period: number, target: number): number {
  let best = 1;
  for (const n of [1, 2, 4, 8]) if (Math.abs(n * period - target) < Math.abs(best * period - target)) best = n;
  return best;
}

/**
 * Schnittraster in Sekunden: mit Schlägen alle `every` Schläge, sonst feste Länge.
 * Endet spätestens bei `total`. Liefert die Grenzen [t0, t1, …].
 */
export function cutGrid(total: number, beats: number[] | null, every: number, fixed: number): number[] {
  const g: number[] = [0];
  if (beats && beats.length > every) {
    // erster Schnitt auf dem ersten Schlag nach 0,5 s, dann alle `every` Schläge
    let k = beats.findIndex((b) => b >= 0.5);
    if (k < 0) k = 0;
    for (; k < beats.length; k += every) {
      const b = beats[k];
      if (b - g[g.length - 1] < 0.4) continue;
      if (b > total) break;
      g.push(b);
    }
    if (total - g[g.length - 1] > 0.4) g.push(total);
    else g[g.length - 1] = Math.max(g[g.length - 1], Math.min(total, g[g.length - 1]));
    return g;
  }
  for (let t = fixed; t < total - 0.4; t += fixed) g.push(Math.round(t * 1000) / 1000);
  g.push(total);
  return g;
}

/**
 * Verteilt `slots` Schnitte auf Aufnahmen: proportional zur Länge (mind. 1, wenn genug Plätze),
 * bei zu wenigen Plätzen gewinnen die Aufnahmen mit der besten Bewertung.
 */
export function allocate(items: { id: string; dur: number; best: number; image?: boolean }[], slots: number): Map<string, number> {
  const out = new Map<string, number>();
  if (slots <= 0 || !items.length) return out;
  if (slots < items.length) {
    for (const it of [...items].sort((a, b) => b.best - a.best).slice(0, slots)) out.set(it.id, 1);
    return out;
  }
  for (const it of items) out.set(it.id, 1);
  let left = slots - items.length;
  const vids = items.filter((i) => !i.image);
  const totalDur = vids.reduce((s, i) => s + i.dur, 0);
  if (!vids.length || totalDur <= 0) return out;
  // nach Länge aufteilen (Rest an die längsten), Obergrenze: Aufnahme / 2,5 s
  const want = vids.map((i) => ({ i, w: (left * i.dur) / totalDur, cap: Math.max(1, Math.floor(i.dur / 2.5)) }));
  for (const x of want) {
    const add = Math.min(Math.floor(x.w), x.cap - 1, left);
    out.set(x.i.id, out.get(x.i.id)! + add);
    left -= add;
  }
  for (const x of [...want].sort((a, b) => b.w - Math.floor(b.w) - (a.w - Math.floor(a.w)) || b.i.dur - a.i.dur)) {
    if (left <= 0) break;
    if (out.get(x.i.id)! >= x.cap) continue;
    out.set(x.i.id, out.get(x.i.id)! + 1);
    left--;
  }
  return out;
}
