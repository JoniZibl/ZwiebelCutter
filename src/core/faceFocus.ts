/**
 * Gesichter statt Bildmitte: Rechenhilfen für Sprung-Zooms (auf das Gesicht
 * zoomen) und den Plattform-Export (Bildausschnitt folgt dem Gesicht).
 * Alle Positionen sind Anteile 0..1; Versätze in Projektpixeln wie bei
 * Clip-Position x/y (positiv = nach rechts/unten).
 */
import { simplify, smoothTrack, type FacePoint } from './reframe';

const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Gesichtsmitte um Zeitpunkt t (Sekunden der Quelle): Median im Fenster, sonst über alles; null ohne Gesicht */
export function faceAt(points: FacePoint[], t: number, window = 1.2): { u: number; v: number } | null {
  if (!points.length) return null;
  let near = points.filter((p) => Math.abs(p.t - t) <= window / 2);
  if (!near.length) near = points;
  return { u: median(near.map((p) => p.x)), v: median(near.map((p) => p.y)) };
}

/**
 * Position eines Clips, wenn er um zoom vergrößert wird und die Bildstelle u dabei an ihrem Platz bleiben soll
 * („auf das Gesicht zoomen“). size = angezeigte Größe bei Zoom 1 (Projektpixel), frame = Projektgröße.
 * Der Bildrand bleibt außerhalb, sofern das Bild das Format vorher schon gefüllt hat.
 */
export function zoomOffset(u: number, x0: number, size: number, zoom: number, frame: number): number {
  const x = x0 - (u - 0.5) * size * (zoom - 1);
  const lim = Math.max(Math.abs(x0), (size * zoom - frame) / 2);
  return Math.max(-lim, Math.min(lim, x));
}

/** Wo ein Punkt der Quelle (u, 0..1) im Projektbild landet (0..1), bei Clip-Versatz x und angezeigter Größe size */
export const toFrame = (u: number, x: number, size: number, frame: number) => 0.5 + (x + (u - 0.5) * size) / frame;

export interface CropSegment {
  /** Timeline-Bilder des Clips */
  f0: number;
  f1: number;
  /** Gesichter in Projektanteilen (u, v) über Timeline-Bildern */
  points: { f: number; u: number; v: number }[];
}
export interface CropKey {
  f: number;
  u: number;
  v: number;
  /** true = Sprung (Schnitt), sonst gleitend */
  cut: boolean;
}

/**
 * Pfad für den Bildausschnitt beim Export in ein anderes Format: je Clip geglättet und vereinfacht,
 * an Schnitten springt er. Ohne Gesicht bleibt der Ausschnitt mittig.
 */
export function cropPath(segs: CropSegment[], fps: number): CropKey[] {
  const out: CropKey[] = [];
  for (const s of [...segs].sort((a, b) => a.f0 - b.f0)) {
    if (!s.points.length) {
      out.push({ f: s.f0, u: 0.5, v: 0.5, cut: true });
      continue;
    }
    const axis = (get: (p: CropSegment['points'][number]) => number) => {
      const raw = s.points.map((p) => ({ t: p.f / fps, v: get(p) }));
      return simplify(smoothTrack(raw, 1.2), 0.02);
    };
    const us = axis((p) => p.u);
    const vs = axis((p) => p.v);
    const frames = [...new Set([...us, ...vs].map((p) => Math.round(p.t * fps)))].sort((a, b) => a - b);
    const at = (pts: { t: number; v: number }[], f: number) => {
      const t = f / fps;
      if (t <= pts[0].t) return pts[0].v;
      for (let i = 1; i < pts.length; i++) if (t <= pts[i].t) {
        const a = pts[i - 1], b = pts[i];
        return a.v + ((t - a.t) / (b.t - a.t || 1)) * (b.v - a.v);
      }
      return pts[pts.length - 1].v;
    };
    out.push({ f: s.f0, u: at(us, s.f0), v: at(vs, s.f0), cut: true });
    for (const f of frames) if (f > s.f0 && f < s.f1) out.push({ f, u: at(us, f), v: at(vs, f), cut: false });
  }
  return out;
}

/** Ausschnittsmitte (0..1) zum Bild f */
export function cropAt(path: CropKey[], f: number): { u: number; v: number } {
  if (!path.length) return { u: 0.5, v: 0.5 };
  let i = path.length - 1;
  while (i > 0 && path[i].f > f) i--;
  const a = path[i];
  const b = path[i + 1];
  if (!b || b.cut || f <= a.f) return { u: a.u, v: a.v };
  const k = (f - a.f) / (b.f - a.f);
  const e = k * k * (3 - 2 * k);
  return { u: a.u + (b.u - a.u) * e, v: a.v + (b.v - a.v) * e };
}

/** Linke/obere Kante des Ausschnitts: Mitte u im Quellbild (src Pixel) für einen Ausschnitt der Größe out, innerhalb des Bildes */
export const cropEdge = (u: number, src: number, out: number) => Math.round(Math.max(Math.min(0, out - src), Math.min(0, out / 2 - u * src)));
