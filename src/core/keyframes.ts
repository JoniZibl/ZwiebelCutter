import { DEFAULT_PROPS } from './defaults';
import type { AnimatableProp, Clip, ClipProps, Easing, Keyframe } from './types';

/** Kubische Bezier-Kurve (CSS-Stil, P0=(0,0), P3=(1,1)) – löst x nach t per Newton/Bisektion */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number, x: number): number {
  const cx = 3 * x1,
    bx = 3 * (x2 - x1) - cx,
    ax = 1 - cx - bx;
  const cy = 3 * y1,
    by = 3 * (y2 - y1) - cy,
    ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  let t = x;
  for (let i = 0; i < 8; i++) {
    const err = sx(t) - x;
    if (Math.abs(err) < 1e-6) return sy(t);
    const d = dx(t);
    if (Math.abs(d) < 1e-6) break;
    t -= err / d;
  }
  let lo = 0,
    hi = 1;
  t = x;
  for (let i = 0; i < 30; i++) {
    const v = sx(t);
    if (Math.abs(v - x) < 1e-6) break;
    if (v < x) lo = t;
    else hi = t;
    t = (lo + hi) / 2;
  }
  return sy(t);
}

export const EASING_CURVES: Record<Exclude<Easing, 'hold' | 'bezier'>, [number, number, number, number]> = {
  linear: [0, 0, 1, 1],
  easeIn: [0.42, 0, 1, 1],
  easeOut: [0, 0, 0.58, 1],
  easeInOut: [0.42, 0, 0.58, 1],
};

export function ease(k: Keyframe, x: number): number {
  if (k.easing === 'hold') return 0;
  if (k.easing === 'linear') return x;
  const c = k.easing === 'bezier' ? (k.bezier ?? EASING_CURVES.easeInOut) : EASING_CURVES[k.easing];
  return cubicBezier(c[0], c[1], c[2], c[3], x);
}

/** Wertet eine Keyframe-Liste (sortiert nach frame) an einem clip-relativen Frame aus */
export function evalKeyframes(keys: Keyframe[], frame: number): number {
  if (keys.length === 0) return 0;
  if (frame <= keys[0].frame) return keys[0].value;
  const last = keys[keys.length - 1];
  if (frame >= last.frame) return last.value;
  // binäre Suche
  let lo = 0,
    hi = keys.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (keys[mid].frame <= frame) lo = mid;
    else hi = mid;
  }
  const a = keys[lo],
    b = keys[hi];
  const x = (frame - a.frame) / (b.frame - a.frame);
  return a.value + (b.value - a.value) * ease(a, x);
}

/** Liefert den Wert einer Eigenschaft am clip-relativen Frame (berücksichtigt Keyframes) */
export function propAt(clip: Clip, prop: AnimatableProp, relFrame: number): number {
  const keys = clip.keyframes[prop];
  if (keys && keys.length) return evalKeyframes(keys, relFrame);
  return clip.props[prop] ?? DEFAULT_PROPS[prop];
}

/** Alle Eigenschaften eines Clips an einem clip-relativen Frame (fraktional erlaubt) */
export function propsAt(clip: Clip, relFrame: number): ClipProps {
  const out = { ...DEFAULT_PROPS, ...clip.props };
  for (const k in clip.keyframes) {
    const keys = clip.keyframes[k as AnimatableProp];
    if (keys && keys.length) out[k as AnimatableProp] = evalKeyframes(keys, relFrame);
  }
  return out;
}

/** Setzt/ersetzt einen Keyframe (immutabel) */
export function upsertKeyframe(keys: Keyframe[] | undefined, frame: number, value: number, easing: Easing = 'easeInOut'): Keyframe[] {
  const list = (keys ?? []).filter((k) => k.frame !== frame);
  const existing = keys?.find((k) => k.frame === frame);
  list.push({
    frame,
    value,
    easing: existing?.easing ?? easing,
    bezier: existing?.bezier,
  });
  list.sort((a, b) => a.frame - b.frame);
  return list;
}
