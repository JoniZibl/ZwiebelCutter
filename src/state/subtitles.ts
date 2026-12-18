/**
 * Untertitel-Aktionen: SRT/VTT importieren (eigene Untertitelspur), als SRT
 * exportieren, neue Untertitel anlegen und einen Stil auf alle übertragen.
 * Untertitel sind normale Textclips auf einer als "Untertitel" markierten Spur.
 */
import { DEFAULT_TEXT, makeClip, makeTrack } from '../core/defaults';
import { clipEnd } from '../core/timelineOps';
import { parseSubtitles, toSrt, type Cue } from '../core/subtitles';
import type { Clip, ID, TextStyle, Timeline, Track } from '../core/types';
import { t } from '../i18n';
import { inHostFrame } from '../platform/host';
import { placeClips } from './actions';
import { playback } from './playbackStore';
import { getProject, getTimeline, useProjectStore } from './projectStore';
import { toast } from './toastStore';
import { ui } from './uiStore';

export const SUBTITLE_EXT = /\.(srt|vtt)$/i;

/** Standardstil für Untertitel, an die Projektgröße angepasst */
export function subtitleStyle(text: string): TextStyle {
  const { width: W, height: H } = getProject().settings;
  const size = Math.round(Math.min(W, H) * 0.05);
  return {
    ...DEFAULT_TEXT,
    text,
    fontSize: size,
    fontWeight: 600,
    lineHeight: 1.25,
    background: 'rgba(0,0,0,0.62)',
    backgroundPadding: Math.round(size * 0.32),
    backgroundRadius: Math.round(size * 0.18),
  };
}

/** Senkrechte Position der Untertitel (unteres Bilddrittel) */
const subtitleY = () => {
  const H = getProject().settings.height;
  return Math.round(H / 2 - H * 0.12);
};

export function subtitleTracks(tl: Timeline): Track[] {
  return tl.tracks.filter((x) => x.kind === 'video' && x.subtitle);
}

/** Legt eine neue Untertitelspur ganz oben an */
function addSubtitleTrack(tl: Timeline): [Timeline, ID] {
  const vids = tl.tracks.filter((x) => x.kind === 'video');
  const tr: Track = { ...makeTrack('video', vids.length + 1), name: t('sub.track'), subtitle: true, height: 38 };
  return [{ ...tl, tracks: [...vids, tr, ...tl.tracks.filter((x) => x.kind !== 'video')] }, tr.id];
}

function cuesToClips(cues: Cue[], trackId: ID, fps: number, style?: TextStyle, karaoke?: string | null): Clip[] {
  const out: Clip[] = [];
  const y = subtitleY();
  for (const c of cues) {
    const start = Math.round(c.start * fps);
    let end = Math.max(start + 1, Math.round(c.end * fps));
    const prev = out[out.length - 1];
    // Überlappungen: vorherigen Untertitel kürzen
    if (prev && clipEnd(prev) > start) {
      if (start <= prev.start) continue;
      prev.duration = start - prev.start;
    }
    end = Math.max(end, start + 1);
    const base = makeClip({ trackId, kind: 'text', name: c.text.split('\n')[0], start, duration: end - start });
    const txt = style ? { ...style, text: c.text } : subtitleStyle(c.text);
    if (c.words?.length) txt.karaoke = { enabled: !!karaoke, color: karaoke || '#ffd23f', words: c.words };
    out.push({ ...base, text: txt, props: { ...base.props, y } });
  }
  return out;
}

/** Untertitel (Sekunden auf der Timeline) als neue Untertitelspur anlegen */
export function addCuesAsTrack(cues: Cue[], label: string, karaoke?: string | null) {
  const fps = getProject().settings.fps;
  useProjectStore.getState().commitTimeline(label, (tl0) => {
    const [tl, id] = addSubtitleTrack(tl0);
    return placeClips(tl, cuesToClips(cues, id, fps, undefined, karaoke), false);
  });
}

/** SRT/VTT-Dateien als neue Untertitelspur(en) importieren */
export async function importSubtitleFiles(files: File[]) {
  for (const f of files) {
    let cues: Cue[] = [];
    try {
      cues = parseSubtitles(await f.text());
    } catch {
      /* unten gemeldet */
    }
    if (!cues.length) {
      toast(t('sub.none', { name: f.name }), 'error');
      continue;
    }
    const fps = getProject().settings.fps;
    useProjectStore.getState().commitTimeline(t('undo.importSub'), (tl0) => {
      const [tl, id] = addSubtitleTrack(tl0);
      return placeClips(tl, cuesToClips(cues, id, fps), false);
    });
    toast(t('sub.imported', { n: cues.length, name: f.name }), 'info');
  }
}

export function pickSubtitleFile() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.multiple = true;
  inp.accept = '.srt,.vtt';
  inp.onchange = () => void importSubtitleFiles([...(inp.files ?? [])]);
  inp.click();
}

/** Untertitel der Spur(en) als Cue-Liste */
export function cuesOf(tl: Timeline, trackIds?: ID[]): Cue[] {
  const fps = getProject().settings.fps;
  const ids = new Set(trackIds ?? subtitleTracks(tl).map((x) => x.id));
  return Object.values(tl.clips)
    .filter((c) => ids.has(c.trackId) && c.kind === 'text' && c.text)
    .sort((a, b) => a.start - b.start)
    .map((c) => ({ start: c.start / fps, end: clipEnd(c) / fps, text: c.text!.text }));
}

/** SRT herunterladen (nur in der lokalen Version – der Artefaktrahmen erlaubt keine .srt) */
export async function exportSrt() {
  const tl = getTimeline();
  const cues = cuesOf(tl);
  if (!cues.length) return toast(t('sub.nothing'), 'warn');
  if (inHostFrame) return toast(t('sub.localOnly'), 'warn');
  const name = `${getProject().name}.srt`;
  const blob = new Blob([toSrt(cues)], { type: 'application/x-subrip' });
  const w = window as unknown as { showSaveFilePicker?: (o: object) => Promise<FileSystemFileHandle> };
  if (w.showSaveFilePicker) {
    try {
      const h = await w.showSaveFilePicker({ suggestedName: name, types: [{ description: 'SubRip', accept: { 'application/x-subrip': ['.srt'] } }] });
      const wr = await h.createWritable();
      await wr.write(blob);
      await wr.close();
      return toast(t('sub.exported', { n: cues.length }), 'info');
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(t('sub.exported', { n: cues.length }), 'info');
}

/** Neuer Untertitel am Playhead (auf der ersten Untertitelspur, ggf. neu angelegt) */
export function addSubtitleAtPlayhead() {
  const fps = getProject().settings.fps;
  const frame = playback().frame;
  useProjectStore.getState().commitTimeline(t('undo.addSub'), (tl0) => {
    let tl = tl0;
    let id = subtitleTracks(tl)[0]?.id;
    if (!id) [tl, id] = addSubtitleTrack(tl);
    // Stil vom letzten vorhandenen Untertitel übernehmen
    const last = Object.values(tl.clips)
      .filter((c) => c.trackId === id && c.text)
      .sort((a, b) => b.start - a.start)[0];
    const [clip] = cuesToClips([{ start: frame / fps, end: frame / fps + 2, text: t('sub.newText') }], id, fps, last?.text);
    if (last) clip.props = { ...clip.props, y: last.props.y, x: last.props.x };
    ui().select([clip.id]);
    return placeClips(tl, [clip], false);
  });
}

/** Stil (alles außer Text) und Position eines Untertitels auf alle Clips seiner Spur übertragen */
export function applyStyleToTrack(clipId: ID) {
  const tl = getTimeline();
  const src = tl.clips[clipId];
  if (!src?.text) return;
  let n = 0;
  useProjectStore.getState().commitTimeline(t('undo.subStyle'), (tl0) => {
    const clips = { ...tl0.clips };
    for (const c of Object.values(tl0.clips)) {
      if (c.trackId !== src.trackId || c.kind !== 'text' || !c.text || c.id === src.id) continue;
      const own = c.text.karaoke;
      const karaoke = own ? (src.text!.karaoke ? { ...src.text!.karaoke, words: own.words } : own) : undefined;
      clips[c.id] = { ...c, text: { ...src.text!, text: c.text.text, karaoke }, props: { ...c.props, x: src.props.x, y: src.props.y, scaleX: src.props.scaleX, scaleY: src.props.scaleY }, anim: src.anim ?? null };
      n++;
    }
    return { ...tl0, clips };
  });
  toast(t('sub.styled', { n }), 'info');
}

/** Text eines Untertitels ändern */
export function setSubtitleText(clipId: ID, text: string) {
  useProjectStore.getState().commitTimeline(t('undo.text'), (tl) => {
    const c = tl.clips[clipId];
    if (!c?.text) return tl;
    return { ...tl, clips: { ...tl.clips, [clipId]: { ...c, name: text.split('\n')[0], text: { ...c.text, text } } } };
  });
}
