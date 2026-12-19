/**
 * Erster Schnitt per Knopfdruck: bewertet alle Aufnahmen (Schärfe, Belichtung, Kontrast, Ruhe),
 * nimmt die besten Stellen und legt sie – mit Musik im Takt – als Rohschnitt in die Timeline.
 */
import { create } from 'zustand';
import { makeClip } from '../core/defaults';
import { allocate, beatsPerCut, bestSegments, cutGrid, quantile, scoreFrames, type FrameStat, type Scored } from '../core/highlights';
import { clipEnd } from '../core/timelineOps';
import type { Clip, ID, MediaItem } from '../core/types';
import { t } from '../i18n';
import type { HighlightMessage } from '../media/highlightWorker';
import { mediaSources } from '../media/registry';
import { clipsForMedia, ensureTrack, placeClips } from './actions';
import { detectMediaBeats } from './beats';
import { getProject, useProjectStore } from './projectStore';
import { toast } from './toastStore';
import { ui } from './uiStore';

export type CutLength = 'music' | 15 | 30 | 60;
export interface FirstCutOpts {
  mediaIds: ID[];
  musicId: ID | null;
  length: CutLength;
  pace: 'calm' | 'lively';
  mode: 'replace' | 'append';
}

interface FirstCutState {
  stage: null | 'beats' | 'analyze' | 'build';
  progress: number;
  /** Name der gerade analysierten Aufnahme */
  current: string;
  set: (p: Partial<FirstCutState>) => void;
}
export const useFirstCut = create<FirstCutState>((set) => ({ stage: null, progress: 0, current: '', set: (p) => set(p) }));
const st = () => useFirstCut.getState();

/** Aufnahmen, die für den ersten Schnitt in Frage kommen (Reihenfolge: Import) */
export function visualMedia(ids?: ID[]): MediaItem[] {
  const media = getProject().media;
  const list = (ids?.length ? ids.map((id) => media[id]) : Object.values(media)).filter(
    (m): m is MediaItem => !!m && m.status === 'ok' && !m.matteFor && (m.kind === 'image' || (m.kind === 'video' && m.hasVideo)) && mediaSources.has(m.id),
  );
  return list.sort((a, b) => a.addedAt - b.addedAt || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** Mögliche Musik: Audio-Medien (oder Videos ohne Bild) */
export function musicMedia(): MediaItem[] {
  return Object.values(getProject().media)
    .filter((m) => m.status === 'ok' && m.hasAudio && !m.hasVideo && m.kind !== 'image' && mediaSources.has(m.id))
    .sort((a, b) => b.addedAt - a.addedAt);
}

// ---------------------------------------------------------------- Analyse (Worker, Ergebnisse je Medium gemerkt)

const cache = new Map<ID, { stats: FrameStat[]; duration: number }>();
let worker: Worker | null = null;
const waiting = new Map<string, (m: HighlightMessage) => void>();

async function analyze(m: MediaItem, onProgress: (p: number) => void): Promise<{ stats: FrameStat[]; duration: number } | null> {
  const hit = cache.get(m.id);
  if (hit) return hit;
  const blob = mediaSources.getBlob(m.id);
  if (!blob) return null;
  if (!worker) {
    worker = new Worker(new URL('../media/highlightWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<HighlightMessage>) => waiting.get(e.data.id)?.(e.data);
  }
  const id = `${m.id}-${Date.now()}`;
  const res = await new Promise<HighlightMessage>((resolve) => {
    waiting.set(id, (msg) => (msg.type === 'progress' ? onProgress(msg.progress) : resolve(msg)));
    worker!.postMessage({ id, blob, image: m.kind === 'image' });
  });
  waiting.delete(id);
  if (res.type !== 'done' || !res.stats.length) {
    if (res.type === 'error') console.warn('Analyse', m.name, res.message);
    return null;
  }
  const r = { stats: res.stats, duration: res.duration || m.duration };
  cache.set(m.id, r);
  return r;
}

/** Baut den Rohschnitt. Liefert die Anzahl der Schnitte (0 = nichts gemacht). */
export async function firstCut(o: FirstCutOpts): Promise<number> {
  if (st().stage) return 0;
  const fps = getProject().settings.fps;
  const items = visualMedia(o.mediaIds);
  if (!items.length) {
    toast(t('fc.noMedia'), 'warn');
    return 0;
  }
  try {
    // 1) Takt der Musik
    let music = o.musicId ? getProject().media[o.musicId] : undefined;
    let beats: number[] | null = null;
    let period = 0.5;
    if (music) {
      st().set({ stage: 'beats', progress: 0, current: music.name });
      const b = await detectMediaBeats(music.id, (p) => st().set({ progress: p }));
      if (b && b.times.length > 4) {
        beats = b.times;
        period = 60 / b.bpm;
      } else toast(t('fc.noBeats'), 'warn');
      music = getProject().media[music.id];
    }
    // 2) Aufnahmen bewerten
    const analyzed: { m: MediaItem; stats: FrameStat[]; dur: number }[] = [];
    for (let i = 0; i < items.length; i++) {
      const m = items[i];
      st().set({ stage: 'analyze', current: m.name, progress: i / items.length });
      const r = await analyze(m, (p) => st().set({ progress: (i + p) / items.length }));
      if (r) analyzed.push({ m, stats: r.stats, dur: m.kind === 'image' ? 0 : r.duration });
    }
    if (!analyzed.length) {
      toast(t('fc.failed'), 'error');
      return 0;
    }
    st().set({ stage: 'build', progress: 1, current: '' });
    const sharpRef = quantile(
      analyzed.flatMap((a) => a.stats.map((s) => s.sharp)),
      0.9,
    );
    const scored = new Map<ID, Scored[]>(analyzed.map((a) => [a.m.id, scoreFrames(a.stats, sharpRef)]));

    // 3) Schnittraster
    const target = o.pace === 'calm' ? 3.2 : 1.9;
    const every = beats ? beatsPerCut(period, target) : 1;
    const fixed = target + (o.pace === 'calm' ? 0.3 : 0.4);
    const musicDur = music?.duration ?? 0;
    let total = o.length === 'music' ? (music ? Math.min(musicDur, 180) : 30) : music ? Math.min(o.length, musicDur || o.length) : o.length;
    const slotLen = beats ? every * period : fixed;
    // nicht mehr Schnitte als Material: je Video höchstens Länge / (Schnittlänge + 0,25 s)
    const capacity = analyzed.reduce((s, a) => s + (a.m.kind === 'image' ? 1 : Math.max(1, Math.floor((a.dur - 0.7) / (slotLen + 0.25)))), 0);
    let grid = cutGrid(total, beats, every, fixed);
    if (grid.length - 1 > capacity) {
      grid = grid.slice(0, capacity + 1);
      total = grid[grid.length - 1];
      toast(t('fc.capped', { s: total.toFixed(0) }), 'warn');
    }
    // zu kurzer Rest am Ende wirkt wie ein Versehen: weglassen (außer bei Musik bis zum Liedende)
    if (grid.length > 2 && grid[grid.length - 1] - grid[grid.length - 2] < slotLen * 0.6 && !(music && o.length === 'music')) {
      grid = grid.slice(0, -1);
      total = grid[grid.length - 1];
    }
    const slots = grid.length - 1;
    const maxSlot = Math.max(...grid.slice(1).map((g, i) => g - grid[i]));

    // 4) beste Stellen je Aufnahme
    const best = analyzed.map((a) => {
      const segs = a.m.kind === 'image' ? [{ start: 0, score: scored.get(a.m.id)![0]?.score ?? 0.5 }] : bestSegments(scored.get(a.m.id)!, a.dur, maxSlot, 1);
      return { id: a.m.id, dur: a.dur, best: segs[0]?.score ?? 0, image: a.m.kind === 'image' };
    });
    const alloc = allocate(best, slots);
    const seq: { m: MediaItem; start: number }[] = [];
    for (const a of analyzed) {
      const n = alloc.get(a.m.id) ?? 0;
      if (!n) continue;
      if (a.m.kind === 'image') seq.push({ m: a.m, start: 0 });
      else for (const s of bestSegments(scored.get(a.m.id)!, a.dur, maxSlot, n)) seq.push({ m: a.m, start: s.start });
    }
    const usedSlots = Math.min(slots, seq.length);
    if (!usedSlots) {
      toast(t('fc.failed'), 'error');
      return 0;
    }
    const frames = grid.slice(0, usedSlots + 1).map((g) => Math.round(g * fps));

    // 5) Clips bauen
    useProjectStore.getState().commitTimeline(t('undo.firstCut'), (tl0) => {
      let tl = o.mode === 'replace' ? { ...tl0, clips: {}, markers: tl0.markers } : tl0;
      let vId: ID, aId: ID;
      [tl, vId] = ensureTrack(tl, 'video', 0);
      [tl, aId] = ensureTrack(tl, 'audio', 0);
      let base = 0;
      if (o.mode === 'append') for (const id in tl.clips) base = Math.max(base, clipEnd(tl.clips[id]));
      const all: Clip[] = [];
      for (let i = 0; i < usedSlots; i++) {
        const { m, start } = seq[i];
        const dur = frames[i + 1] - frames[i];
        const at = base + frames[i];
        if (m.kind === 'image') {
          all.push(makeClip({ trackId: vId, mediaId: m.id, name: m.name, start: at, duration: dur, sourceIn: 0 }));
          continue;
        }
        const sIn = Math.max(0, Math.min(start, m.duration - dur / fps - 0.02));
        // mit Musik nur das Bild, ohne Musik auch den Originalton
        const cs = clipsForMedia(m, at, vId, music ? null : aId, sIn, sIn + dur / fps);
        for (const c of cs) all.push({ ...c, start: at, duration: dur });
      }
      if (music) {
        const len = frames[usedSlots];
        const fade = Math.min(Math.round(1.5 * fps), Math.floor(len / 3));
        all.push(makeClip({ trackId: aId, mediaId: music.id, name: music.name, start: base, duration: len, sourceIn: 0, fadeIn: Math.min(Math.round(0.15 * fps), fade), fadeOut: fade }));
      }
      return placeClips(tl, all, false);
    });
    ui().select([]);
    return usedSlots;
  } finally {
    st().set({ stage: null, progress: 0, current: '' });
  }
}
