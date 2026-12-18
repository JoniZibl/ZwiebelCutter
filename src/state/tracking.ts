/** Bewegung verfolgen: ein Text/Bild/Sticker folgt einem Objekt im Video darunter */
import { propsAt } from '../core/keyframes';
import { simplify } from '../core/reframe';
import { sourceTimeAt } from '../core/timelineOps';
import { canvasToSource, sourceToCanvas } from '../core/tracking';
import type { Clip, ID, Keyframe, Timeline } from '../core/types';
import { t } from '../i18n';
import { mediaSources } from '../media/registry';
import type { TrackMessage } from '../media/trackWorker';
import { setBusyFor, useAutoStore } from './autoEdit';
import { getProject, getTimeline, useProjectStore } from './projectStore';
import { toast } from './toastStore';

/** Oberstes Video unterhalb des Clips, das ihn am Anfang überlappt */
export function trackTarget(tl: Timeline, c: Clip): Clip | null {
  const media = getProject().media;
  const vids = tl.tracks.filter((x) => x.kind === 'video');
  const level = vids.findIndex((x) => x.id === c.trackId);
  if (level < 0) return null;
  let best: Clip | null = null;
  let bestLevel = -1;
  for (const v of Object.values(tl.clips)) {
    const l = vids.findIndex((x) => x.id === v.trackId);
    if (l < 0 || l >= level || v.kind !== 'media' || !v.mediaId || v.reverse || v.freeze) continue;
    const m = media[v.mediaId];
    if (m?.kind !== 'video' || !m.hasVideo) continue;
    if (v.start > c.start + c.duration - 2 || v.start + v.duration <= c.start) continue;
    if (l > bestLevel) {
      best = v;
      bestLevel = l;
    }
  }
  return best;
}

let worker: Worker | null = null;
const waiting = new Map<string, (m: TrackMessage) => void>();

/** Liefert die verfolgte Dauer in Sekunden (0 = nichts verfolgt) */
export async function trackMotion(overlayId: ID, box = 0.08): Promise<number> {
  const tl = getTimeline();
  const o = tl.clips[overlayId];
  if (!o || useAutoStore.getState().busy[overlayId]) return 0;
  const v = trackTarget(tl, o);
  const m = v?.mediaId ? getProject().media[v.mediaId] : undefined;
  const blob = m ? mediaSources.getBlob(m.id) : undefined;
  if (!v || !m || !blob) {
    toast(t('track.noVideo'), 'warn');
    return 0;
  }
  const { fps, width: W, height: H } = getProject().settings;
  const F = Math.max(o.start, v.start);
  const end = Math.min(o.start + o.duration, v.start + v.duration);
  const op = propsAt(o, F - o.start);
  const vp = propsAt(v, F - v.start);
  const [u, vv] = canvasToSource(op.x, op.y, vp, m.width, m.height, W, H, v.flipH, v.flipV);
  if (u < 0 || u > 1 || vv < 0 || vv > 1) {
    toast(t('track.outside'), 'warn');
    return 0;
  }
  if (!worker) {
    worker = new Worker(new URL('../media/trackWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<TrackMessage>) => waiting.get(e.data.id)?.(e.data);
  }
  setBusyFor(overlayId, 'track', 0);
  const id = `${overlayId}-${Date.now()}`;
  const t0 = sourceTimeAt(v, F, fps);
  const t1 = sourceTimeAt(v, end - 1, fps) + 0.5 / fps;
  const res = await new Promise<TrackMessage>((resolve) => {
    waiting.set(id, (msg) => (msg.type === 'progress' ? setBusyFor(overlayId, 'track', msg.progress) : resolve(msg)));
    worker!.postMessage({ id, blob, t0, t1, u, v: vv, box });
  });
  waiting.delete(id);
  setBusyFor(overlayId, 'track', null);
  if (res.type !== 'done' || res.points.length < 2) {
    toast(t('track.failed') + (res.type === 'error' ? ` (${res.message})` : ''), 'error');
    return 0;
  }
  // Quellzeit → Timeline-Frame → Projektposition; Versatz so, dass der Clip dort bleibt, wo er hingelegt wurde
  const pos = res.points.map((p) => {
    const f = v.start + ((p.t - v.sourceIn) * fps) / v.speed;
    const [x, y] = sourceToCanvas(p.u, p.v, propsAt(v, Math.round(f) - v.start), m.width, m.height, W, H, v.flipH, v.flipV);
    return { f: f - o.start, x, y };
  });
  const dx = op.x - pos[0].x;
  const dy = op.y - pos[0].y;
  const keys = (sel: (p: (typeof pos)[number]) => number, off: number): Keyframe[] => {
    const pts = simplify(pos.map((p) => ({ t: p.f, v: sel(p) + off })), 1.5);
    const out: Keyframe[] = [];
    for (const p of pts) {
      const frame = Math.max(0, Math.min(o.duration - 1, Math.round(p.t)));
      if (out.length && out[out.length - 1].frame === frame) continue;
      out.push({ frame, value: Math.round(p.v * 10) / 10, easing: 'linear' });
    }
    return out;
  };
  const kx = keys((p) => p.x, dx);
  const ky = keys((p) => p.y, dy);
  useProjectStore.getState().commitTimeline(t('undo.motionTrack'), (tl2) => {
    const c = tl2.clips[overlayId];
    if (!c) return tl2;
    return { ...tl2, clips: { ...tl2.clips, [overlayId]: { ...c, keyframes: { ...c.keyframes, x: kx, y: ky } } } };
  });
  const secs = (pos[pos.length - 1].f - pos[0].f) / fps;
  toast(res.lostAt !== null ? t('track.lost', { s: secs.toFixed(1) }) : t('track.done', { s: secs.toFixed(1), n: kx.length + ky.length }), res.lostAt !== null ? 'warn' : 'info');
  return secs;
}

export function clearTracking(id: ID) {
  useProjectStore.getState().commitTimeline(t('undo.motionTrack'), (tl) => {
    const c = tl.clips[id];
    if (!c) return tl;
    const kf = { ...c.keyframes };
    const p = propsAt(c, 0);
    delete kf.x;
    delete kf.y;
    return { ...tl, clips: { ...tl.clips, [id]: { ...c, keyframes: kf, props: { ...c.props, x: p.x, y: p.y } } } };
  });
}
