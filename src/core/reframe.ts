/** Automatisches Zuschneiden: Gesichtsspur glätten und in wenige Positions-Keyframes umrechnen */
import type { Clip, Keyframe } from './types';

export type FacePoint = { t: number; x: number; y: number; w: number; h: number };

/** Gleitender Mittelwert über ein Zeitfenster (Sekunden), Lücken werden überbrückt */
export function smoothTrack(points: { t: number; v: number }[], window: number): { t: number; v: number }[] {
  return points.map((p) => {
    let s = 0;
    let n = 0;
    for (const q of points) {
      if (Math.abs(q.t - p.t) <= window / 2) {
        s += q.v;
        n++;
      }
    }
    return { t: p.t, v: s / n };
  });
}

/** Wenige Keyframes aus einer Kurve: nur Punkte, an denen die Abweichung die Toleranz übersteigt (Douglas-Peucker) */
export function simplify(pts: { t: number; v: number }[], tol: number): { t: number; v: number }[] {
  if (pts.length <= 2) return pts;
  const a = pts[0];
  const b = pts[pts.length - 1];
  let idx = -1;
  let max = tol;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const u = b.t === a.t ? 0 : (p.t - a.t) / (b.t - a.t);
    const d = Math.abs(p.v - (a.v + u * (b.v - a.v)));
    if (d > max) {
      max = d;
      idx = i;
    }
  }
  if (idx < 0) return [a, b];
  return [...simplify(pts.slice(0, idx + 1), tol).slice(0, -1), ...simplify(pts.slice(idx), tol)];
}

/**
 * Position, damit die Bildstelle u (0..1 der Quelle) mittig liegt, begrenzt auf den Bildrand.
 * size = angezeigte Größe der Quelle (Projektpixel), frame = Projektgröße entlang der Achse.
 */
export const centerOffset = (u: number, size: number, frame: number) => {
  const lim = Math.max(0, (size - frame) / 2);
  return Math.max(-lim, Math.min(lim, (0.5 - u) * size));
};

export function reframeKeys(points: FacePoint[], c: Clip, fps: number, dispW: number, dispH: number, W: number, H: number) {
  const rel = (tt: number) => Math.round(((tt - c.sourceIn) * fps) / c.speed);
  const axis = (get: (p: FacePoint) => number, size: number, frame: number): Keyframe[] => {
    if (size - frame < 1 || !points.length) return [];
    const raw = points.map((p) => ({ t: p.t, v: get(p) }));
    const sm = smoothTrack(raw, 1.2).map((p) => ({ t: p.t, v: centerOffset(p.v, size, frame) }));
    const simp = simplify(sm, frame * 0.02);
    const out: Keyframe[] = [];
    for (const p of simp) {
      const f = Math.max(0, Math.min(c.duration - 1, rel(p.t)));
      if (out.length && out[out.length - 1].frame === f) continue;
      out.push({ frame: f, value: Math.round(p.v), easing: 'easeInOut' });
    }
    return out;
  };
  return { x: axis((p) => p.x, dispW, W), y: axis((p) => p.y, dispH, H) };
}
