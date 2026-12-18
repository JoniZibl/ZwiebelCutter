/** Automatische Untertitel: Ton eines Clips mit Whisper erkennen und als Untertitelspur anlegen */
import { wordsToCues } from '../core/transcript';
import type { Cue } from '../core/subtitles';
import type { ID } from '../core/types';
import { t } from '../i18n';
import { mediaSources } from '../media/registry';
import type { TranscribeMessage, TranscribeRequest } from '../media/transcribeWorker';
import { audioClip, setBusyFor, srcEnd, useAutoStore } from './autoEdit';
import { getProject, getTimeline } from './projectStore';
import { addCuesAsTrack } from './subtitles';
import { toast } from './toastStore';

let worker: Worker | null = null;
const waiting = new Map<string, (m: TranscribeMessage) => void>();

export const KARAOKE_COLOR = '#ffd23f';
export const WHISPER_SIZES: Record<'tiny' | 'base' | 'small', number> = { tiny: 41, base: 77, small: 249 };

/** Liefert die Anzahl erzeugter Untertitel (0 = nichts erkannt / Fehler) */
export async function autoSubtitles(clipId: ID): Promise<number> {
  const tl = getTimeline();
  const c = tl.clips[clipId];
  if (!c || c.reverse || c.freeze) return 0;
  const a = audioClip(tl, c);
  if (!a) return 0;
  const blob = mediaSources.getBlob(a.media.id);
  const st = useAutoStore.getState();
  if (!blob || st.busy[clipId]) return 0;
  const fps = getProject().settings.fps;
  const ac = a.clip;
  const t0 = ac.sourceIn;
  const t1 = srcEnd(ac, fps);
  if (!worker) {
    worker = new Worker(new URL('../media/transcribeWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<TranscribeMessage>) => waiting.get(e.data.id)?.(e.data);
    worker.onerror = (e) => {
      for (const [id, cb] of waiting) cb({ type: 'error', id, message: e.message || 'worker error' });
    };
  }
  setBusyFor(clipId, 'subs', 0);
  st.set({ subStage: 'decode' });
  const req: TranscribeRequest = { id: `${clipId}-${Date.now()}`, blob, t0, t1, model: st.subModel, language: st.subLang };
  const res = await new Promise<TranscribeMessage>((resolve) => {
    waiting.set(req.id, (m) => {
      if (m.type === 'progress') {
        useAutoStore.getState().set({ subStage: m.stage });
        setBusyFor(clipId, 'subs', m.progress);
      } else resolve(m);
    });
    worker!.postMessage(req);
  });
  waiting.delete(req.id);
  setBusyFor(clipId, 'subs', null);
  useAutoStore.getState().set({ subStage: null });
  if (res.type !== 'done') {
    const offline = res.type === 'error' && /fetch|network|Failed to load|NetworkError/i.test(res.message);
    toast(`${t('subs.failed')} (${res.type === 'error' ? res.message : ''})${offline ? ' – ' + t('subs.offline') : ''}`, 'error');
    return 0;
  }
  // Quellsekunden → Timeline-Sekunden
  const toTl = (s: number) => (ac.start + ((s - ac.sourceIn) * fps) / ac.speed) / fps;
  const clipA = ac.start / fps;
  const clipB = (ac.start + ac.duration) / fps;
  const cues: Cue[] = [];
  for (const w of res.windows) {
    for (const q of wordsToCues(w.chunks, t0 + w.start)) {
      const start = Math.max(clipA, toTl(q.start));
      const end = Math.min(clipB, toTl(Math.min(q.end, t0 + w.end)));
      if (end - start <= 0.05) continue;
      // Wortzeiten auf die Timeline umrechnen (Tempo, ggf. abgeschnittener Anfang)
      const r3 = (x: number) => Math.round(Math.max(0, x) * 1000) / 1000;
      const words = q.words?.map(([a, b]) => [r3(toTl(q.start + a) - start), r3(toTl(q.start + b) - start)] as [number, number]);
      cues.push({ start, end, text: q.text, words });
    }
  }
  if (!cues.length) {
    toast(t('subs.none'), 'warn');
    return 0;
  }
  addCuesAsTrack(cues, t('undo.autoSubs'), st.subKaraoke ? KARAOKE_COLOR : null);
  toast(t('subs.done', { n: cues.length, device: res.device === 'webgpu' ? 'WebGPU' : 'CPU' }));
  return cues.length;
}
