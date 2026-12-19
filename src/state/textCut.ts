/** Schneiden über Text: Abschrift je Medium, Wörter in Timeline-Reihenfolge, Wörter/Füllwörter/Pausen entfernen */
import { create } from 'zustand';
import { chunksToWords, cutRangesForWords, isFiller, mergeRanges, pauseRanges, type Word } from '../core/textCut';
import type { Clip, ID, MediaItem, Project, Timeline } from '../core/types';
import { t } from '../i18n';
import { mediaSources } from '../media/registry';
import { audioClip, groupOf, removeSourceRanges, srcEnd, usable, useAutoStore } from './autoEdit';
import { getProject, getTimeline, useProjectStore } from './projectStore';
import { toast } from './toastStore';
import { runWhisper } from './transcribe';

export interface TlWord {
  /** eindeutig: Audio-Clip + Wortindex im Medium */
  key: string;
  clipId: ID;
  idx: number;
  text: string;
  /** Timeline-Bilder */
  f0: number;
  f1: number;
  filler: boolean;
}
export interface TlSegment {
  clip: Clip;
  media: MediaItem;
  words: TlWord[];
}

interface TextCutState {
  /** Medium, das gerade abgeschrieben wird */
  busy: ID | null;
  stage: 'download' | 'decode' | 'transcribe' | null;
  progress: number;
  set: (p: Partial<TextCutState>) => void;
}
export const useTextCut = create<TextCutState>((set) => ({ busy: null, stage: null, progress: 0, set: (p) => set(p) }));

/** Ton-Clips der Timeline (je verknüpfter Gruppe einer) in Timeline-Reihenfolge */
export function audioSegments(tl: Timeline, p: Project): { clip: Clip; media: MediaItem }[] {
  const seen = new Set<ID>();
  const out: { clip: Clip; media: MediaItem }[] = [];
  const clips = Object.values(tl.clips).sort((a, b) => a.start - b.start);
  for (const c of clips) {
    if (seen.has(c.id) || !usable(c) || !c.mediaId || !p.media[c.mediaId]?.hasAudio) continue;
    groupOf(tl, c).forEach((x) => seen.add(x.id));
    const a = audioClip(tl, c);
    if (a && !out.some((o) => o.clip.id === a.clip.id)) out.push(a);
  }
  return out.sort((a, b) => a.clip.start - b.clip.start);
}

/** Wörter der Timeline (nur der Teil der Abschrift, der im Clip zu hören ist) */
export function timelineWords(tl: Timeline, p: Project): TlSegment[] {
  const fps = p.settings.fps;
  return audioSegments(tl, p).map(({ clip, media }) => {
    const words: TlWord[] = [];
    const se = srcEnd(clip, fps);
    media.transcript?.words.forEach(([text, s, e], idx) => {
      const mid = (s + e) / 2;
      if (mid < clip.sourceIn || mid > se) return;
      const f = (x: number) => Math.round(clip.start + ((Math.min(se, Math.max(clip.sourceIn, x)) - clip.sourceIn) * fps) / clip.speed);
      words.push({ key: `${clip.id}:${idx}`, clipId: clip.id, idx, text, f0: f(s), f1: f(e), filler: isFiller(text) });
    });
    return { clip, media, words };
  });
}

/** Abschrift eines Mediums erstellen (ganze Datei, einmalig; danach gespeichert) */
export async function transcribeMedia(mediaId: ID): Promise<boolean> {
  const m = getProject().media[mediaId];
  const blob = mediaSources.getBlob(mediaId);
  if (!m || !blob || useTextCut.getState().busy) return false;
  useTextCut.getState().set({ busy: mediaId, stage: 'decode', progress: 0 });
  try {
    const res = await runWhisper(blob, 0, m.duration, (stage, progress) => useTextCut.getState().set({ stage, progress }));
    if (res.type !== 'done') {
      const offline = res.type === 'error' && /fetch|network|Failed to load|NetworkError/i.test(res.message);
      toast(`${t('subs.failed')} (${res.type === 'error' ? res.message : ''})${offline ? ' – ' + t('subs.offline') : ''}`, 'error');
      return false;
    }
    const words = chunksToWords(res.windows, 0);
    if (!words.length) {
      toast(t('subs.none'), 'warn');
      return false;
    }
    const st = useAutoStore.getState();
    const transcript = { words, lang: st.subLang, model: st.subModel };
    useProjectStore.getState().commit(t('undo.transcript'), (p) => (p.media[mediaId] ? { ...p, media: { ...p.media, [mediaId]: { ...p.media[mediaId], transcript } } } : p));
    return true;
  } finally {
    useTextCut.getState().set({ busy: null, stage: null, progress: 0 });
  }
}

/** Alle noch fehlenden Abschriften der Timeline nacheinander erstellen */
export async function transcribeTimeline(): Promise<void> {
  const p = getProject();
  const ids = [...new Set(audioSegments(getTimeline(), p).map((s) => s.media.id))].filter((id) => !p.media[id].transcript);
  for (const id of ids) if (!(await transcribeMedia(id))) break;
}

/** Wortbereiche (je Audio-Clip) herausschneiden; Bild und Ton bleiben synchron */
function cutJobs(perClip: Map<ID, [number, number][]>, label: string): number {
  const tl = getTimeline();
  const jobs: { ids: ID[]; clip: Clip; ranges: [number, number][] }[] = [];
  for (const [clipId, ranges] of perClip) {
    const c = tl.clips[clipId];
    if (!c || !ranges.length) continue;
    jobs.push({ ids: groupOf(tl, c).filter(usable).map((x) => x.id), clip: c, ranges: mergeRanges(ranges) });
  }
  if (!jobs.length) return 0;
  return removeSourceRanges(jobs, label);
}

const wordsOf = (clipId: ID): Word[] => {
  const c = getTimeline().clips[clipId];
  return (c?.mediaId && getProject().media[c.mediaId]?.transcript?.words) || [];
};

/** Gewählte Wörter löschen. Liefert entfernte Sekunden. */
export function deleteWords(keys: string[]): number {
  const byClip = new Map<ID, Set<number>>();
  for (const k of keys) {
    const [clipId, i] = k.split(':');
    if (!byClip.has(clipId)) byClip.set(clipId, new Set());
    byClip.get(clipId)!.add(+i);
  }
  const ranges = new Map<ID, [number, number][]>();
  for (const [clipId, sel] of byClip) ranges.set(clipId, cutRangesForWords(wordsOf(clipId), sel));
  const s = cutJobs(ranges, t('undo.textCut'));
  if (s > 0) toast(t('tc.cutDone', { s: s.toFixed(1) }));
  return s;
}

/** Alle Füllwörter (äh, ähm, hm …) der Timeline entfernen */
export function removeFillers(): number {
  const keys = timelineWords(getTimeline(), getProject()).flatMap((s) => s.words.filter((w) => w.filler).map((w) => w.key));
  if (!keys.length) {
    toast(t('tc.noFillers'));
    return 0;
  }
  const s = deleteWords(keys);
  return s;
}

/** Pausen zwischen Wörtern auf eine kurze Atempause kürzen */
export function shortenPauses(min = 1): number {
  const ranges = new Map<ID, [number, number][]>();
  for (const seg of timelineWords(getTimeline(), getProject())) {
    const words: Word[] = seg.words.map((w) => seg.media.transcript!.words[w.idx]);
    const r = pauseRanges(words, min);
    if (r.length) ranges.set(seg.clip.id, r);
  }
  const s = cutJobs(ranges, t('undo.pauses'));
  toast(s > 0 ? t('tc.pausesDone', { s: s.toFixed(1) }) : t('tc.noPauses'));
  return s;
}
