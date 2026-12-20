/** Musik-Werkzeuge: Takt erkennen, Takt-Marker, Clips im Takt anordnen, Musik unter Sprache absenken */
import { duckKeys } from '../core/beats';
import { MARKER_COLORS, uid } from '../core/defaults';
import { silentRanges } from '../core/silence';
import type { Clip, ID, MediaItem, Timeline } from '../core/types';
import { t } from '../i18n';
import type { BeatMessage } from '../media/beatWorker';
import { mediaSources } from '../media/registry';
import { PEAKS_PER_SEC } from '../media/waveform';
import { placeClips } from './actions';
import { groupOf, setBusyFor, srcEnd, useAutoStore } from './autoEdit';
import { waveformOf } from './multicam';
import { getProject, getTimeline, useProjectStore } from './projectStore';
import { toast } from './toastStore';

const trackOf = (tl: Timeline, c: Clip) => tl.tracks.find((x) => x.id === c.trackId);

/** Musik-Clip in einer Auswahl: Clip auf einer Tonspur, dessen Medium Ton hat */
export function musicClipIn(tl: Timeline, ids: ID[]): Clip | null {
  const media = getProject().media;
  for (const id of ids) {
    const c = tl.clips[id];
    if (c?.kind === 'media' && !c.reverse && !c.freeze && c.mediaId && media[c.mediaId]?.hasAudio && trackOf(tl, c)?.kind === 'audio') return c;
  }
  return null;
}

/**
 * Die Musik der Timeline: zuerst eine gewählte, sonst die längste reine Tondatei auf einer Tonspur
 * (nicht der Ton einer Kamera-Aufnahme).
 */
export function findMusicClip(tl: Timeline, selection: ID[]): Clip | null {
  const media = getProject().media;
  const isMusic = (c: Clip) => !!c.mediaId && media[c.mediaId]?.kind === 'audio';
  const sel = musicClipIn(tl, selection.filter((id) => tl.clips[id] && isMusic(tl.clips[id])));
  if (sel) return sel;
  const all = Object.values(tl.clips).filter(isMusic).sort((a, b) => b.duration - a.duration);
  return musicClipIn(tl, all.map((c) => c.id));
}

/** Schläge des Clips als Timeline-Frames (nur im sichtbaren Bereich des Clips) */
export function beatFrames(c: Clip, fps: number): number[] {
  const b = c.mediaId ? getProject().media[c.mediaId]?.beats : undefined;
  if (!b) return [];
  const a = c.sourceIn;
  const e = srcEnd(c, fps);
  return b.times.filter((x) => x >= a && x < e).map((x) => Math.round(c.start + ((x - a) * fps) / c.speed));
}

let worker: Worker | null = null;
const waiting = new Map<string, (m: BeatMessage) => void>();

/** Takt eines Mediums erkennen und am Medium speichern (ohne Meldung). Liefert die Schläge oder null. */
export async function detectMediaBeats(mediaId: ID, onProgress?: (p: number) => void): Promise<MediaItem['beats'] | null> {
  const m = getProject().media[mediaId];
  if (!m) return null;
  if (m.beats) return m.beats;
  const blob = mediaSources.getBlob(m.id);
  if (!blob) return null;
  if (!worker) {
    worker = new Worker(new URL('../media/beatWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<BeatMessage>) => waiting.get(e.data.id)?.(e.data);
  }
  const id = `${mediaId}-${Date.now()}`;
  const res = await new Promise<BeatMessage>((resolve) => {
    waiting.set(id, (msg) => (msg.type === 'progress' ? onProgress?.(msg.progress) : resolve(msg)));
    worker!.postMessage({ id, blob, t0: 0, t1: m.duration || 36000 });
  });
  waiting.delete(id);
  if (res.type !== 'done' || res.times.length < 4) {
    if (res.type === 'error') console.warn('Takterkennung', res.message);
    return null;
  }
  const beats = { bpm: Math.round(res.bpm * 10) / 10, times: res.times, confidence: res.confidence };
  useProjectStore.getState().commit(t('undo.beats'), (p) => (p.media[m.id] ? { ...p, media: { ...p.media, [m.id]: { ...p.media[m.id], beats } } } : p));
  return beats;
}

/** Takt des ganzen Mediums erkennen und am Medium speichern */
export async function detectBeats(clipId: ID): Promise<boolean> {
  const c = getTimeline().clips[clipId];
  const m = c?.mediaId ? getProject().media[c.mediaId] : undefined;
  if (!c || !m) return false;
  if (!mediaSources.getBlob(m.id) || useAutoStore.getState().busy[clipId]) return false;
  setBusyFor(clipId, 'beats', 0);
  const b = m.beats ? null : await detectMediaBeats(m.id, (p) => setBusyFor(clipId, 'beats', p));
  setBusyFor(clipId, 'beats', null);
  const got = b ?? getProject().media[m.id]?.beats;
  if (!got) {
    toast(t('beat.failed'), 'error');
    return false;
  }
  toast(t('beat.done', { bpm: Math.round(got.bpm) }));
  return true;
}

/** Marker auf jeden n-ten Schlag setzen (vorhandene Takt-Marker werden ersetzt) */
export function beatMarkers(clipId: ID, every: number): number {
  const tl0 = getTimeline();
  const c = tl0.clips[clipId];
  if (!c) return 0;
  const frames = beatFrames(c, getProject().settings.fps).filter((_, i) => i % every === 0);
  if (!frames.length) return 0;
  const color = MARKER_COLORS[3];
  useProjectStore.getState().commitTimeline(t('undo.beatMarkers'), (tl) => {
    const keep = tl.markers.filter((mk) => !(mk.color === color && mk.name.startsWith('♪')));
    const used = new Set(keep.map((mk) => mk.frame));
    const add = frames.filter((f) => !used.has(f)).map((f, i) => ({ id: uid('mk'), frame: f, name: `♪ ${i + 1}`, color, note: '' }));
    return { ...tl, markers: [...keep, ...add].sort((a, b) => a.frame - b.frame) };
  });
  return frames.length;
}

/**
 * Ausgewählte Bild-/Videoclips nacheinander im Takt der Musik anordnen: jeder Clip dauert `every` Schläge.
 * Videos, die dafür zu kurz sind, bekommen so viele Schläge, wie hineinpassen. Liefert die Anzahl angeordneter Clips.
 */
export function syncToBeats(musicId: ID, ids: ID[], every: number): number {
  const tl0 = getTimeline();
  const music = tl0.clips[musicId];
  if (!music) return 0;
  const { fps } = getProject().settings;
  const media = getProject().media;
  const beats = beatFrames(music, fps);
  const musicGroup = new Set(groupOf(tl0, music).map((x) => x.id));
  const visual = ids
    .map((id) => tl0.clips[id])
    .filter((c): c is Clip => !!c && !musicGroup.has(c.id) && trackOf(tl0, c)?.kind === 'video')
    .sort((a, b) => a.start - b.start || a.trackId.localeCompare(b.trackId));
  if (!beats.length || !visual.length) return 0;
  let k = 0;
  const plan: { c: Clip; start: number; duration: number }[] = [];
  for (const c of visual) {
    if (k + 1 >= beats.length) break;
    const m = c.mediaId ? media[c.mediaId] : undefined;
    // höchstens so lang wie das Material (Bilder/Texte unbegrenzt)
    const maxLen = m && m.kind !== 'image' && !c.freeze ? Math.floor(((m.duration - c.sourceIn) * fps) / c.speed) : Infinity;
    let n = Math.min(every, beats.length - 1 - k);
    while (n > 1 && beats[k + n] - beats[k] > maxLen) n--;
    const duration = Math.min(beats[k + n] - beats[k], maxLen);
    if (duration < 1) continue;
    plan.push({ c, start: beats[k], duration });
    k += n;
  }
  if (!plan.length) return 0;
  useProjectStore.getState().commitTimeline(t('undo.beatSync'), (tl) => {
    const moved: Clip[] = [];
    const clips = { ...tl.clips };
    for (const p of plan) {
      for (const g of groupOf(tl, p.c)) {
        delete clips[g.id];
        moved.push({ ...g, start: p.start + (g.start - p.c.start), duration: p.duration, transitionIn: undefined, transitionOut: undefined } as Clip);
      }
    }
    return placeClips({ ...tl, clips }, moved, false);
  });
  return plan.length;
}

/** Musik unter Sprache absenken: Lautstärke-Keyframes aus der Sprache auf den anderen Tonspuren */
export async function autoDuck(musicId: ID, duckDb: number): Promise<number> {
  const tl = getTimeline();
  const music = tl.clips[musicId];
  if (!music) return 0;
  const { fps } = getProject().settings;
  const media = getProject().media;
  const musicGroup = new Set(groupOf(tl, music).map((x) => x.id));
  const m0 = music.start / fps;
  const m1 = (music.start + music.duration) / fps;
  const speech: [number, number][] = [];
  for (const c of Object.values(tl.clips)) {
    const tr = trackOf(tl, c);
    if (musicGroup.has(c.id) || tr?.kind !== 'audio' || tr.muted || c.kind !== 'media' || !c.mediaId || c.reverse || c.freeze) continue;
    const s0 = c.start / fps;
    const s1 = (c.start + c.duration) / fps;
    if (s1 <= m0 || s0 >= m1) continue;
    const m = media[c.mediaId];
    if (!m?.hasAudio) continue;
    const wf = await waveformOf(m);
    if (!wf) continue;
    const a = c.sourceIn;
    const b = srcEnd(c, fps);
    const silent = silentRanges(wf.peaks, a, b, { thresholdDb: -38, minSilence: 0.35, padding: 0 }, PEAKS_PER_SEC);
    // Sprache = alles zwischen den Pausen
    let cur = a;
    const toTl = (x: number) => s0 + (x - a) / c.speed;
    for (const [x, y] of [...silent, [b, b] as [number, number]]) {
      if (x - cur > 0.15) speech.push([toTl(cur) - m0, toTl(x) - m0]);
      cur = Math.max(cur, y);
    }
  }
  if (!speech.length) {
    toast(t('duck.none'), 'warn');
    return 0;
  }
  const base = music.props.volume;
  const keys = duckKeys(speech, music.duration, fps, base, Math.pow(10, duckDb / 20));
  useProjectStore.getState().commitTimeline(t('undo.duck'), (tl2) => {
    const c = tl2.clips[musicId];
    if (!c) return tl2;
    return { ...tl2, clips: { ...tl2.clips, [musicId]: { ...c, keyframes: { ...c.keyframes, volume: keys } } } };
  });
  toast(t('duck.done', { n: Math.round(keys.length / 4) || 1 }));
  return keys.length;
}
