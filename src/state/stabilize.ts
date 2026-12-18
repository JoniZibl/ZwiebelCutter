/** Stabilisierung: Analyse starten (Worker), Ergebnis speichern, Clips einstellen */
import { create } from 'zustand';
import { motionCovers } from '../core/motion';
import type { Clip, ID, MediaItem, Stabilization } from '../core/types';
import { t } from '../i18n';
import { mediaSources } from '../media/registry';
import type { MotionMessage } from '../media/motionWorker';
import { updateClips } from './actions';
import { getProject, useProjectStore } from './projectStore';
import { toast } from './toastStore';

export const DEFAULT_STAB: Stabilization = { enabled: true, mode: 'smooth', smooth: 0.5, zoom: 0 };

interface Job {
  mediaId: ID;
  t0: number;
  t1: number;
  progress: number;
  /** Clips, die nach der Analyse eingeschaltet werden */
  clips: ID[];
}

export const useStabStore = create<{ jobs: Record<ID, Job> }>(() => ({ jobs: {} }));

let worker: Worker | null = null;
let running: ID | null = null;
const queue: ID[] = [];

/** Quellbereich eines Clips (Sekunden) plus Rand für die Glättung */
function clipRange(c: Clip, m: MediaItem, fps: number): [number, number] {
  const len = (c.duration * c.speed) / fps;
  const margin = 1.5;
  return [Math.max(0, c.sourceIn - margin), Math.min(m.duration || c.sourceIn + len, c.sourceIn + len + margin)];
}

function ensureWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('../media/motionWorker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<MotionMessage>) => {
    const m = e.data;
    const jobs = useStabStore.getState().jobs;
    const job = jobs[m.id];
    if (m.type === 'progress') {
      if (job) useStabStore.setState({ jobs: { ...jobs, [m.id]: { ...job, progress: m.progress } } });
      return;
    }
    const rest = { ...jobs };
    delete rest[m.id];
    useStabStore.setState({ jobs: rest });
    running = null;
    if (m.type === 'done' && job) {
      const st = useProjectStore.getState();
      st.commit(t('undo.stab'), (p) => {
        const media = p.media[m.id];
        if (!media) return p;
        return { ...p, media: { ...p.media, [m.id]: { ...media, motion: { t0: m.t0, t1: m.t1, data: m.data } } } };
      });
      if (job.clips.length) updateClips(job.clips, t('undo.stab'), (c) => ({ ...c, stab: { ...(c.stab ?? DEFAULT_STAB), enabled: true } }));
      toast(t('stab.done', { name: getProject().media[m.id]?.name ?? '' }));
    } else if (m.type === 'error' && m.message !== 'cancelled') toast(t('stab.error', { msg: m.message }), 'error');
    next();
  };
  return worker;
}

function next() {
  if (running) return;
  const id = queue.shift();
  if (!id) return;
  const job = useStabStore.getState().jobs[id];
  const blob = mediaSources.getBlob(id);
  if (!job || !blob) return next();
  running = id;
  // immer das Original analysieren (Proxies haben weniger Details)
  ensureWorker().postMessage({ id, blob, t0: job.t0, t1: job.t1 });
}

/** Stabilisierung für Clips einschalten; analysiert die Bewegung, wenn nötig */
export function stabilizeClips(ids: ID[]) {
  const p = getProject();
  const tl = p.timelines[p.activeTimelineId];
  const fps = p.settings.fps;
  const ready: ID[] = [];
  for (const id of ids) {
    const c = tl.clips[id];
    const m = c?.mediaId ? p.media[c.mediaId] : undefined;
    if (!c || c.kind !== 'media' || !m || m.kind !== 'video') continue;
    if (!mediaSources.has(m.id)) {
      toast(t('stab.missing', { name: m.name }), 'warn');
      continue;
    }
    const [a, b] = clipRange(c, m, fps);
    if (motionCovers(m.motion, a + 1.4, b - 1.4)) {
      ready.push(id);
      continue;
    }
    // vorhandenen Bereich einschließen, damit andere Clips ihn behalten
    const lo = Math.min(a, m.motion?.t0 ?? a),
      hi = Math.max(b, m.motion?.t1 ?? b);
    const jobs = useStabStore.getState().jobs;
    const cur = jobs[m.id];
    useStabStore.setState({
      jobs: { ...jobs, [m.id]: cur ? { ...cur, t0: Math.min(cur.t0, lo), t1: Math.max(cur.t1, hi), clips: [...cur.clips, id] } : { mediaId: m.id, t0: lo, t1: hi, progress: 0, clips: [id] } },
    });
    if (!cur) queue.push(m.id);
  }
  if (ready.length) updateClips(ready, t('undo.stab'), (c) => ({ ...c, stab: { ...(c.stab ?? DEFAULT_STAB), enabled: true } }));
  next();
}

export function cancelStab(mediaId: ID) {
  const qi = queue.indexOf(mediaId);
  if (qi >= 0) queue.splice(qi, 1);
  if (running === mediaId) worker?.postMessage({ cancel: mediaId });
  const rest = { ...useStabStore.getState().jobs };
  delete rest[mediaId];
  useStabStore.setState({ jobs: rest });
}

export function updateStab(ids: ID[], patch: Partial<Stabilization> | null, live = false) {
  updateClips(ids, t('undo.stab'), (c) => ({ ...c, stab: patch === null ? null : { ...(c.stab ?? DEFAULT_STAB), ...patch } }), live);
}
