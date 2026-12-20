/**
 * Plattform-Export: Wohin soll der Bildausschnitt schauen, wenn das Format
 * beschnitten wird (z. B. 16:9 → 9:16)? Für jeden sichtbaren Bildclip werden
 * die Gesichter gesucht und in einen geglätteten Pfad umgerechnet.
 * Liegen Clips übereinander, zählt der oberste.
 */
import { cropPath, toFrame, type CropKey, type CropSegment } from '../core/faceFocus';
import { clipEnd } from '../core/timelineOps';
import type { Clip } from '../core/types';
import { getProject, getTimeline } from './projectStore';
import { clipFaces } from './vision';

/** Bereiche [a, b) minus bereits belegte Bereiche */
function subtract(a: number, b: number, taken: [number, number][]): [number, number][] {
  let parts: [number, number][] = [[a, b]];
  for (const [x, y] of taken) {
    const next: [number, number][] = [];
    for (const [p, q] of parts) {
      if (y <= p || x >= q) next.push([p, q]);
      else {
        if (x > p) next.push([p, x]);
        if (y < q) next.push([y, q]);
      }
    }
    parts = next;
  }
  return parts.filter(([p, q]) => q - p > 0);
}

/** Pfad für den Bildausschnitt; null, wenn kein einziges Gesicht gefunden wurde */
export async function faceCropPath(onProgress: (p: number) => void = () => {}): Promise<CropKey[] | null> {
  const p = getProject();
  const tl = getTimeline();
  const { width: W, height: H, fps } = p.settings;
  // oberste Spur zuerst
  const tracks = tl.tracks.filter((t) => t.kind === 'video' && !t.muted).reverse();
  const jobs: { c: Clip; ranges: [number, number][] }[] = [];
  const taken: [number, number][] = [];
  for (const tr of tracks) {
    const list = Object.values(tl.clips).filter((c) => c.trackId === tr.id && c.enabled && c.kind === 'media');
    for (const c of list) {
      const m = c.mediaId ? p.media[c.mediaId] : undefined;
      if (!m?.hasVideo) continue;
      // nur bildfüllende Clips (kleine Einblendungen wie Bild-im-Bild bestimmen den Ausschnitt nicht)
      if (Math.min(c.props.scaleX, c.props.scaleY) < 0.9 || c.props.opacity < 0.5) continue;
      const ranges = subtract(c.start, clipEnd(c), taken);
      if (ranges.length) jobs.push({ c, ranges });
    }
    for (const c of list) if (Math.min(c.props.scaleX, c.props.scaleY) >= 0.9) taken.push([c.start, clipEnd(c)]);
  }
  const segs: CropSegment[] = [];
  let found = false;
  for (let i = 0; i < jobs.length; i++) {
    const { c, ranges } = jobs[i];
    const faces = (await clipFaces(c, (pr) => onProgress((i + pr) / jobs.length))) ?? [];
    const m = p.media[c.mediaId!];
    const fit = m.width && m.height ? Math.min(W / m.width, H / m.height) : 1;
    const sw = (m.width || W) * fit * c.props.scaleX;
    const sh = (m.height || H) * fit * c.props.scaleY;
    const pts = faces.map((f) => ({
      f: c.start + ((f.t - c.sourceIn) * fps) / c.speed,
      u: toFrame(f.x, c.props.x, sw, W),
      v: toFrame(f.y, c.props.y, sh, H),
    }));
    if (pts.length) found = true;
    for (const [a, b] of ranges) segs.push({ f0: a, f1: b, points: pts.filter((x) => x.f >= a - fps && x.f < b + fps) });
  }
  onProgress(1);
  return found ? cropPath(segs, fps) : null;
}
