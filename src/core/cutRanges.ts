/** Zeitbereiche aus der ganzen Timeline herausschneiden (alle entsperrten Spuren, Lücke schließen) */
import { bladeAt, clipEnd, deleteClips, rippleShift } from './timelineOps';
import type { Timeline } from './types';

/** Bereiche [start, end) in Bildern zusammenfassen und sortieren */
export function mergeFrameRanges(ranges: [number, number][]): [number, number][] {
  const sorted = ranges
    .map(([a, b]) => [Math.max(0, Math.round(Math.min(a, b))), Math.max(0, Math.round(Math.max(a, b)))] as [number, number])
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  const out: [number, number][] = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/**
 * Schneidet die Bereiche (Bilder) aus allen entsperrten Spuren. Mit ripple rücken
 * alle späteren Clips und Marker nach – von hinten nach vorn, damit sich die Bereiche nicht verschieben.
 */
export function cutFrameRanges(tl: Timeline, ranges: [number, number][], fps: number, ripple = true): { tl: Timeline; removed: number } {
  let out = tl;
  let removed = 0;
  const locked = new Set(tl.tracks.filter((t) => t.locked).map((t) => t.id));
  for (const [s, e] of mergeFrameRanges(ranges).reverse()) {
    out = bladeAt(out, s, fps).tl;
    out = bladeAt(out, e, fps).tl;
    const inside = Object.values(out.clips).filter((c) => !locked.has(c.trackId) && c.start >= s && clipEnd(c) <= e);
    out = deleteClips(out, inside.map((c) => c.id), false);
    if (ripple) {
      out = { ...out, clips: rippleShift(out.clips, out, e, -(e - s), new Set()) };
      out = {
        ...out,
        markers: out.markers.filter((m) => m.frame < s || m.frame >= e).map((m) => (m.frame >= e ? { ...m, frame: m.frame - (e - s) } : m)),
        inPoint: out.inPoint == null ? null : out.inPoint >= e ? out.inPoint - (e - s) : Math.min(out.inPoint, s),
        outPoint: out.outPoint == null ? null : out.outPoint >= e ? out.outPoint - (e - s) : Math.min(out.outPoint, s),
      };
    }
    removed += e - s;
  }
  return { tl: out, removed };
}
