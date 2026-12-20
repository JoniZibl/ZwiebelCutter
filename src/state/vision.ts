/** KI-Bildwerkzeuge: Hintergrund entfernen (Personen-Maske) und automatisches Zuschneiden auf Gesichter */
import type { Clip, ID, Matte } from '../core/types';
import { reframeKeys, type FacePoint } from '../core/reframe';
import { t } from '../i18n';
import { mediaSources } from '../media/registry';
import { saveOpfsFile } from '../media/storage';
import type { VisionMessage, VisionRequest } from '../media/visionWorker';
import { importFiles } from './actions';
import { groupOf, setBusyFor, srcEnd, usable, useAutoStore } from './autoEdit';
import { getProject, getTimeline, useProjectStore } from './projectStore';
import { toast } from './toastStore';

let worker: Worker | null = null;
const waiting = new Map<string, (m: VisionMessage) => void>();

function run(req: VisionRequest, onProgress: (p: number) => void): Promise<VisionMessage> {
  if (!worker) {
    worker = new Worker(new URL('../media/visionWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<VisionMessage>) => waiting.get(e.data.id)?.(e.data);
    worker.onerror = (e) => {
      for (const [id, cb] of waiting) cb({ type: 'error', id, message: e.message || 'worker error' });
    };
  }
  return new Promise((resolve) => {
    waiting.set(req.id, (m) => {
      if (m.type === 'progress') onProgress(m.progress);
      else {
        waiting.delete(req.id);
        resolve(m);
      }
    });
    worker!.postMessage(req);
  });
}

function videoClip(clipId: ID) {
  const c = getTimeline().clips[clipId];
  const m = c?.mediaId ? getProject().media[c.mediaId] : undefined;
  if (!c || !usable(c) || !m?.hasVideo || m.kind === 'image') return null;
  const blob = mediaSources.getBlob(m.id);
  if (!blob) return null;
  return { c, m, blob };
}

export const DEFAULT_MATTE: Omit<Matte, 'mediaId' | 'offset'> = { enabled: true, threshold: 0.5, feather: 0.2, invert: false };

/** Person freistellen: berechnet ein Maskenvideo und hängt es an den Clip. */
export async function removeBackground(clipId: ID): Promise<boolean> {
  const v = videoClip(clipId);
  if (!v || useAutoStore.getState().busy[clipId]) return false;
  const { c, m, blob } = v;
  const fps = getProject().settings.fps;
  const t0 = Math.max(0, c.sourceIn - 0.25);
  const t1 = Math.min(m.duration || Infinity, srcEnd(c, fps) + 0.25);
  setBusyFor(clipId, 'matte', 0);
  const res = await run({ id: `${clipId}-${Date.now()}`, kind: 'matte', blob, t0, t1 }, (p) => setBusyFor(clipId, 'matte', p));
  setBusyFor(clipId, 'matte', null);
  if (res.type !== 'matte') {
    toast(`${t('vision.matteFailed')} (${res.type === 'error' ? res.message : ''})`, 'error');
    return false;
  }
  if (res.coverage < 0.01) toast(t('vision.noPerson'), 'warn');
  const name = `${m.name.replace(/\.[^.]+$/, '')} (${t('vision.matteSuffix')}).webm`;
  const { file, handle } = await saveOpfsFile('converted', `${Date.now().toString(36)}-${name}`, new Blob([res.webm], { type: 'video/webm' }));
  const named = new File([file], name, { type: 'video/webm', lastModified: file.lastModified });
  const [item] = await importFiles([{ file: named, handle }], m.folderId);
  if (!item || item.status !== 'ok') {
    toast(t('vision.matteFailed'), 'error');
    return false;
  }
  const store = useProjectStore.getState();
  store.commit(t('undo.matte'), (p) => {
    const media = { ...p.media, [item.id]: { ...p.media[item.id], matteFor: m.id } };
    const tl = p.timelines[p.activeTimelineId];
    const clips = { ...tl.clips };
    for (const x of groupOf(tl, c)) {
      if (x.mediaId !== m.id) continue;
      if (tl.tracks.find((tr) => tr.id === x.trackId)?.kind !== 'video') continue;
      clips[x.id] = { ...x, matte: { ...DEFAULT_MATTE, mediaId: item.id, offset: res.t0 } };
    }
    return { ...p, media, timelines: { ...p.timelines, [tl.id]: { ...tl, clips } } };
  });
  toast(t('vision.matteDone'));
  return true;
}

export function updateMatte(clipId: ID, patch: Partial<Matte>, live = false) {
  const store = useProjectStore.getState();
  const fn = (tl: ReturnType<typeof getTimeline>) => {
    const c = tl.clips[clipId];
    if (!c?.matte) return tl;
    return { ...tl, clips: { ...tl.clips, [clipId]: { ...c, matte: { ...c.matte, ...patch } } } };
  };
  if (live) store.liveTimeline(fn);
  else store.commitTimeline(t('undo.matte'), fn);
}

export function removeMatte(clipId: ID) {
  useProjectStore.getState().commitTimeline(t('undo.matte'), (tl) => {
    const c = tl.clips[clipId];
    if (!c?.matte) return tl;
    const { matte: _m, ...rest } = c;
    return { ...tl, clips: { ...tl.clips, [clipId]: rest as Clip } };
  });
}

// ---------------------------------------------------------------- Gesichter (gemeinsam für Zooms und Plattform-Export)

export type FaceProvider = (mediaId: ID, blob: Blob, t0: number, t1: number, onProgress: (p: number) => void) => Promise<FacePoint[] | null>;

const defaultFaces: FaceProvider = async (mediaId, blob, t0, t1, onProgress) => {
  const res = await run({ id: `${mediaId}-faces-${Date.now()}`, kind: 'faces', blob, t0, t1 }, onProgress);
  return res.type === 'faces' ? res.points : null;
};
let faceProvider: FaceProvider = defaultFaces;
/** Für Tests: eigene Gesichtsquelle (null = wieder MediaPipe) */
export function setFaceProvider(f: FaceProvider | null) {
  faceProvider = f ?? defaultFaces;
  faceCache.clear();
}
const faceCache = new Map<string, Promise<FacePoint[] | null>>();

/**
 * Gesichter eines Bildclips (Quellzeiten in Sekunden, Positionen 0..1 der Quelle).
 * null = Analyse nicht möglich (kein Video, Modell nicht ladbar). Ergebnisse werden je Medium und Bereich behalten.
 */
export function clipFaces(c: Clip, onProgress: (p: number) => void = () => {}): Promise<FacePoint[] | null> {
  const m = c.mediaId ? getProject().media[c.mediaId] : undefined;
  const blob = m ? mediaSources.getBlob(m.id) : undefined;
  if (!m || !blob || !usable(c) || !m.hasVideo || m.kind === 'image') return Promise.resolve(null);
  const fps = getProject().settings.fps;
  const t0 = Math.round(c.sourceIn * 10) / 10;
  const t1 = Math.round(srcEnd(c, fps) * 10) / 10;
  const key = `${m.id}:${t0}:${t1}`;
  let p = faceCache.get(key);
  if (!p) {
    p = faceProvider(m.id, blob, t0, Math.max(t1, t0 + 0.1), onProgress).catch(() => null);
    p.then((r) => r === null && faceCache.delete(key));
    faceCache.set(key, p);
  }
  return p;
}

// ---------------------------------------------------------------- Auto-Reframe

/** Clip formatfüllend zuschneiden und dem Hauptgesicht folgen (z. B. 16:9 → 9:16). */
export async function autoReframe(clipId: ID): Promise<boolean> {
  const v = videoClip(clipId);
  if (!v || useAutoStore.getState().busy[clipId]) return false;
  const { c, m, blob } = v;
  const { fps, width: W, height: H } = getProject().settings;
  const t0 = c.sourceIn;
  const t1 = srcEnd(c, fps);
  setBusyFor(clipId, 'reframe', 0);
  const res = await run({ id: `${clipId}-${Date.now()}`, kind: 'faces', blob, t0, t1 }, (p) => setBusyFor(clipId, 'reframe', p));
  setBusyFor(clipId, 'reframe', null);
  if (res.type !== 'faces') {
    toast(`${t('vision.reframeFailed')} (${res.type === 'error' ? res.message : ''})`, 'error');
    return false;
  }
  const mw = m.width || res.width;
  const mh = m.height || res.height;
  const fit = Math.min(W / mw, H / mh);
  const cover = Math.max(W / mw, H / mh) / fit; // Faktor von „einpassen" auf „füllen"
  const dispW = mw * fit * cover;
  const dispH = mh * fit * cover;
  const keys = reframeKeys(res.points, c, fps, dispW, dispH, W, H);
  useProjectStore.getState().commitTimeline(t('undo.reframe'), (tl) => {
    const x = tl.clips[clipId];
    if (!x) return tl;
    const kf = { ...x.keyframes };
    delete kf.x;
    delete kf.y;
    if (keys.x.length > 1) kf.x = keys.x;
    if (keys.y.length > 1) kf.y = keys.y;
    const props = { ...x.props, scaleX: cover, scaleY: cover, x: keys.x[0]?.value ?? 0, y: keys.y[0]?.value ?? 0 };
    return { ...tl, clips: { ...tl.clips, [clipId]: { ...x, props, keyframes: kf } } };
  });
  toast(res.points.length ? t('vision.reframeDone', { n: keys.x.length + keys.y.length }) : t('vision.noFace'), res.points.length ? 'info' : 'warn');
  return true;
}
