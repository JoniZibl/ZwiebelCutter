/** Automatische Schnittwerkzeuge: Pausen entfernen, Szenen erkennen */
import { create } from 'zustand';
import { DEFAULT_SILENCE, sceneCuts, silentRanges, type SilenceOpts } from '../core/silence';
import { bladeAt, deleteClips } from '../core/timelineOps';
import type { Clip, ID, MediaItem, Timeline } from '../core/types';
import { t } from '../i18n';
import { mediaSources } from '../media/registry';
import type { SceneMessage } from '../media/sceneWorker';
import type { DenoiseMessage } from '../media/denoiseWorker';
import { saveOpfsFile } from '../media/storage';
import { importFiles } from './actions';
import { PEAKS_PER_SEC } from '../media/waveform';
import { waveformOf } from './multicam';
import { getProject, getTimeline, useProjectStore } from './projectStore';
import { toast } from './toastStore';

export type BusyKind = 'scenes' | 'denoise' | 'matte' | 'reframe' | 'subs' | 'beats' | 'track';
interface AutoState {
  /** laufende Analysen je Clip */
  busy: Record<ID, { kind: BusyKind; progress: number }>;
  silence: SilenceOpts;
  sceneSensitivity: number;
  denoiseStrength: number;
  subModel: 'tiny' | 'base' | 'small';
  /** null = Sprache automatisch erkennen */
  subLang: string | null;
  /** Fortschrittsphase der Spracherkennung */
  subStage: 'download' | 'decode' | 'transcribe' | null;
  /** Karaoke-Hervorhebung für erzeugte Untertitel */
  subKaraoke: boolean;
  set: (p: Partial<AutoState>) => void;
}
export const useAutoStore = create<AutoState>((set) => ({ busy: {}, silence: DEFAULT_SILENCE, sceneSensitivity: 0.5, denoiseStrength: 1, subModel: 'base', subLang: 'de', subStage: null, subKaraoke: true, set: (p) => set(p) }));
const auto = () => useAutoStore.getState();

/** Clip und mit ihm verknüpfte Clips */
export function groupOf(tl: Timeline, c: Clip): Clip[] {
  return Object.values(tl.clips).filter((x) => x.id === c.id || (c.linkId && x.linkId === c.linkId));
}

export const usable = (c: Clip) => c.kind === 'media' && !c.reverse && !c.freeze;
export const srcEnd = (c: Clip, fps: number) => c.sourceIn + (c.duration * c.speed) / fps;
export const frameOf = (c: Clip, src: number, fps: number) => c.start + ((src - c.sourceIn) * fps) / c.speed;

/** Clip der Gruppe, dessen Medium Ton hat */
export function audioClip(tl: Timeline, c: Clip): { clip: Clip; media: MediaItem } | null {
  const media = getProject().media;
  const g = groupOf(tl, c).filter(usable);
  const withAudio = g.filter((x) => x.mediaId && media[x.mediaId]?.hasAudio);
  const pick = withAudio.find((x) => tl.tracks.find((tr) => tr.id === x.trackId)?.kind === 'audio') ?? withAudio[0];
  return pick ? { clip: pick, media: media[pick.mediaId!] } : null;
}

/** Gefundene Pausen eines Clips (Quellsekunden); null = keine Tonspur / Wellenform fehlt */
export async function findSilence(clipId: ID, o: SilenceOpts = auto().silence): Promise<[number, number][] | null> {
  const tl = getTimeline();
  const c = tl.clips[clipId];
  if (!c) return null;
  const a = audioClip(tl, c);
  if (!a) return null;
  const wf = await waveformOf(a.media);
  if (!wf) return null;
  const fps = getProject().settings.fps;
  return silentRanges(wf.peaks, a.clip.sourceIn, srcEnd(a.clip, fps), o, PEAKS_PER_SEC);
}

/** Pausen aus den Clips schneiden (Lücken werden geschlossen). Liefert entfernte Sekunden. */
export async function removeSilence(ids: ID[], o: SilenceOpts = auto().silence): Promise<number> {
  const tl0 = getTimeline();
  // je verknüpfter Gruppe nur einmal
  const seen = new Set<ID>();
  const jobs: { ids: ID[]; clip: Clip; ranges: [number, number][] }[] = [];
  for (const id of ids) {
    const c = tl0.clips[id];
    if (!c || seen.has(id)) continue;
    const g = groupOf(tl0, c);
    g.forEach((x) => seen.add(x.id));
    const a = audioClip(tl0, c);
    if (!a) continue;
    const ranges = await findSilence(a.clip.id, o);
    if (ranges?.length) jobs.push({ ids: g.filter(usable).map((x) => x.id), clip: a.clip, ranges });
  }
  if (!jobs.length) {
    toast(t('auto.noSilence'));
    return 0;
  }
  const removed = removeSourceRanges(jobs, t('undo.silence'));
  toast(t('auto.silenceDone', { s: removed.toFixed(1) }));
  return removed;
}

/** Quellbereiche (Sekunden) aus Clips schneiden und die Lücken schließen. Liefert entfernte Sekunden. */
export function removeSourceRanges(jobs: { ids: ID[]; clip: Clip; ranges: [number, number][] }[], label: string): number {
  const fps = getProject().settings.fps;
  let removed = 0;
  // von hinten nach vorn, damit frühere Positionen gültig bleiben
  jobs = [...jobs].sort((x, y) => y.clip.start - x.clip.start);
  useProjectStore.getState().commitTimeline(label, (tl) => {
    for (const j of jobs) {
      const c = j.clip;
      const end = c.start + c.duration;
      for (const [a, b] of [...j.ranges].sort((x, y) => y[0] - x[0])) {
        const fa = Math.max(c.start, Math.round(frameOf(c, a, fps)));
        const fb = Math.min(end, Math.round(frameOf(c, b, fps)));
        if (fb - fa < 1) continue;
        const live = j.ids.filter((id) => tl.clips[id]);
        if (!live.length) break;
        if (fb < end) tl = bladeAt(tl, fb, fps, live).tl;
        const r = bladeAt(tl, fa, fps, live);
        tl = r.tl;
        const middle = fa <= c.start ? live : r.created;
        tl = deleteClips(tl, middle, true);
        removed += (fb - fa) / fps;
      }
    }
    return tl;
  });
  return removed;
}

export function setBusyFor(id: ID, kind: BusyKind, p: number | null) {
  const busy = { ...auto().busy };
  if (p === null) delete busy[id];
  else busy[id] = { kind, progress: p };
  auto().set({ busy });
}

let worker: Worker | null = null;
const waiting = new Map<string, (m: SceneMessage) => void>();
function sceneWorker() {
  if (!worker) {
    worker = new Worker(new URL('../media/sceneWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<SceneMessage>) => waiting.get(e.data.id)?.(e.data);
  }
  return worker;
}

/** Szenenwechsel im Clip finden und dort teilen. Liefert die Anzahl der Schnitte. */
export async function splitAtScenes(clipId: ID, sensitivity = auto().sceneSensitivity): Promise<number> {
  const tl0 = getTimeline();
  const c = tl0.clips[clipId];
  const m = c?.mediaId ? getProject().media[c.mediaId] : undefined;
  if (!c || !usable(c) || !m?.hasVideo) return 0;
  const blob = mediaSources.getBlob(m.id);
  if (!blob || auto().busy[clipId]) return 0;
  const fps = getProject().settings.fps;
  const setBusy = (p: number | null) => setBusyFor(clipId, 'scenes', p);
  setBusy(0);
  const reqId = `${clipId}-${Date.now()}`;
  const res = await new Promise<SceneMessage>((resolve) => {
    waiting.set(reqId, (msg) => {
      if (msg.type === 'progress') setBusy(msg.progress);
      else resolve(msg);
    });
    sceneWorker().postMessage({ id: reqId, blob, t0: c.sourceIn, t1: srcEnd(c, fps) });
  });
  waiting.delete(reqId);
  setBusy(null);
  if (res.type !== 'done') {
    toast(`${t('auto.scenesFailed')} (${res.type === 'error' ? res.message : ''})`, 'error');
    return 0;
  }
  const cuts = sceneCuts(res.times, res.diffs, sensitivity)
    .map((s) => Math.round(frameOf(c, s, fps)))
    .filter((f) => f > c.start && f < c.start + c.duration);
  if (!cuts.length) {
    toast(t('auto.noScenes'));
    return 0;
  }
  useProjectStore.getState().commitTimeline(t('undo.scenes'), (tl) => {
    const ids = groupOf(tl, c).map((x) => x.id);
    for (const f of [...cuts].sort((a, b) => b - a)) tl = bladeAt(tl, f, fps, ids.filter((id) => tl.clips[id])).tl;
    return tl;
  });
  toast(t('auto.scenesDone', { n: cuts.length }));
  return cuts.length;
}

// ---------------------------------------------------------------- Rauschunterdrückung

let dnWorker: Worker | null = null;
const dnWaiting = new Map<string, (m: DenoiseMessage) => void>();

/**
 * Ton eines Clips entrauschen: erzeugt eine bereinigte WAV-Fassung (im Browser-Speicher) und tauscht die Tonquelle
 * des Clips aus. Rückgängig stellt das Original wieder her. Liefert true bei Erfolg.
 */
export async function denoiseClip(clipId: ID, strength = auto().denoiseStrength): Promise<boolean> {
  const tl0 = getTimeline();
  const c = tl0.clips[clipId];
  if (!c) return false;
  const a = audioClip(tl0, c);
  if (!a) return false;
  const blob = mediaSources.getBlob(a.media.id);
  if (!blob || auto().busy[clipId]) return false;
  const fps = getProject().settings.fps;
  const t0 = Math.max(0, a.clip.sourceIn - 0.5);
  const t1 = Math.min(a.media.duration || Infinity, srcEnd(a.clip, fps) + 0.5);
  if (!dnWorker) {
    dnWorker = new Worker(new URL('../media/denoiseWorker.ts', import.meta.url), { type: 'module' });
    dnWorker.onmessage = (e: MessageEvent<DenoiseMessage>) => dnWaiting.get(e.data.id)?.(e.data);
  }
  setBusyFor(clipId, 'denoise', 0);
  const reqId = `${clipId}-${Date.now()}`;
  const res = await new Promise<DenoiseMessage>((resolve) => {
    dnWaiting.set(reqId, (m) => (m.type === 'progress' ? setBusyFor(clipId, 'denoise', m.progress) : resolve(m)));
    dnWorker!.postMessage({ id: reqId, blob, t0, t1, strength });
  });
  dnWaiting.delete(reqId);
  setBusyFor(clipId, 'denoise', null);
  if (res.type !== 'done') {
    toast(`${t('auto.denoiseFailed')} (${res.type === 'error' ? res.message : ''})`, 'error');
    return false;
  }
  const base = a.media.name.replace(/\.[^.]+$/, '');
  const name = `${base} (${t('auto.denoisedSuffix')}).wav`;
  const { file, handle } = await saveOpfsFile('converted', `${Date.now().toString(36)}-${name}`, res.wav);
  const named = new File([file], name, { type: 'audio/wav', lastModified: file.lastModified });
  const [item] = await importFiles([{ file: named, handle }], a.media.folderId);
  if (!item || item.status !== 'ok') return false;
  const oldMedia = a.media.id;
  useProjectStore.getState().commitTimeline(t('undo.denoise'), (tl) => {
    const clips = { ...tl.clips };
    for (const x of groupOf(tl, a.clip)) {
      if (x.mediaId !== oldMedia || tl.tracks.find((tr) => tr.id === x.trackId)?.kind !== 'audio') continue;
      clips[x.id] = { ...x, mediaId: item.id, sourceIn: Math.max(0, x.sourceIn - res.t0) };
    }
    return { ...tl, clips };
  });
  toast(t('auto.denoiseDone'));
  return true;
}
