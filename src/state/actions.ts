/**
 * Editor-Befehle. Bündeln Store-Änderungen (mit Undo) und Seiteneffekte
 * (Import, Engine). UI-Komponenten und Tastaturkürzel rufen nur diese Funktionen auf.
 */
import { applyTrackPatch } from '../core/trackGroups';
import { feelCut } from '../ui/feel';
import { DEFAULT_PROPS, DEFAULT_TEXT, makeClip, makeTrack, MARKER_COLORS, uid } from '../core/defaults';
import { upsertKeyframe } from '../core/keyframes';
import {
  bladeAt,
  clipEnd,
  closeGapAt,
  deleteClips,
  expandSelection,
  groupClips,
  linkClips,
  moveClips,
  nextEditPoint,
  placeWithoutOverwrite,
  setClipSpeed,
  timelineDuration,
  tracksOfKind,
  unlinkClips,
  type MediaLookup,
} from '../core/timelineOps';
import type { AnimatableProp, Clip, ClipAnim, ClipProps, Folder, ID, MediaItem, Project, ShapeStyle, TextStyle, Timeline, Track, TrackKind } from '../core/types';
import { engine } from '../engine/playbackEngine';
import { t } from '../i18n';
import { guessKind, probeFile } from '../media/probe';
import { mediaSources, registerFile, unregisterMedia } from '../media/registry';
import { requestThumbs } from '../media/thumbnails';
import { requestWaveform } from '../media/waveform';
import { useMediaRuntime } from './mediaStore';
import { playback } from './playbackStore';
import { getProject, getTimeline, useProjectStore } from './projectStore';
import { toast } from './toastStore';
import { ui } from './uiStore';

const store = () => useProjectStore.getState();
export const mediaLookup: MediaLookup = (id) => (id ? getProject().media[id] : undefined);
const fps = () => getProject().settings.fps;

// ------------------------------------------------------------------ Import

export interface ImportEntry {
  file: File;
  handle?: FileSystemFileHandle | null;
}

/** Importiert Dateien parallel (begrenzt), prüft Codecs, erzeugt Thumbnails/Waveforms */
export async function importFiles(entries: ImportEntry[], folderId: ID | null = ui().currentFolder): Promise<MediaItem[]> {
  // Untertiteldateien landen als Untertitelspur in der Timeline, nicht im Media Pool
  // Schriftdateien werden eigene Schriften, keine Medien
  const fonts = entries.filter((e) => /\.(ttf|otf|woff2?)$/i.test(e.file.name));
  if (fonts.length) {
    entries = entries.filter((e) => !fonts.includes(e));
    void import('./fontImport').then((m) => m.addFontFiles(fonts.map((e) => e.file)));
    if (!entries.length) return [];
  }
  const subs = entries.filter((e) => /\.(srt|vtt)$/i.test(e.file.name));
  if (subs.length) {
    entries = entries.filter((e) => !subs.includes(e));
    void import('./subtitles').then((m) => m.importSubtitleFiles(subs.map((e) => e.file)));
    if (!entries.length) return [];
  }
  const rt = useMediaRuntime.getState();
  rt.set({ importing: rt.importing + entries.length });
  const results: MediaItem[] = [];
  const queue = [...entries];
  const workers = Array.from({ length: Math.min(3, queue.length) }, async () => {
    for (;;) {
      const e = queue.shift();
      if (!e) return;
      try {
        // bereits importiert? (gleicher Fingerabdruck)
        // Fehlt die Datei hier (z. B. Projekt eines Mitarbeiters), reichen Name + Größe – das Änderungsdatum ist auf jedem Rechner anders
        const all = Object.values(getProject().media);
        const existing =
          all.find((m) => m.name === e.file.name && m.size === e.file.size && m.lastModified === e.file.lastModified) ??
          all.find((m) => m.name === e.file.name && m.size === e.file.size && !mediaSources.has(m.id));
        if (existing) {
          // umgewandelte Medien behalten ihre umgewandelte Quelle
          if (!existing.converted) registerFile(existing.id, e.file, e.handle);
          results.push(existing);
          continue;
        }
        const info = await probeFile(e.file);
        const { renderBlob, ...meta } = info;
        const item: MediaItem = { ...meta, id: uid('m'), folderId, addedAt: Date.now() };
        // auch nicht unterstützte Dateien merken: sie lassen sich später mit FFmpeg umwandeln
        registerFile(item.id, renderBlob ?? e.file, e.handle);
        store().commit(t('undo.import'), (p) => ({ ...p, media: { ...p.media, [item.id]: item } }));
        results.push(item);
        if (item.status === 'unsupported') toast(`${item.name}: ${item.error ?? t('media.unsupported')}${item.kind !== 'image' ? ' – ' + t('conv.hint') : ''}`, 'error');
        else {
          requestThumbs(item);
          requestWaveform(item);
          if (item.error) toast(`${item.name}: ${item.error} – ${t('conv.hint')}`, 'warn');
        }
      } catch (err) {
        toast(`${e.file.name}: ${(err as Error).message}`, 'error');
      } finally {
        useMediaRuntime.getState().set({ importing: useMediaRuntime.getState().importing - 1 });
      }
    }
  });
  await Promise.all(workers);
  return results;
}

/** Dateiauswahl-Dialog (mit Handles, falls File System Access API verfügbar) */
export async function pickAndImport() {
  const w = window as unknown as { showOpenFilePicker?: (o: object) => Promise<FileSystemFileHandle[]> };
  if (w.showOpenFilePicker) {
    try {
      const handles = await w.showOpenFilePicker({
        multiple: true,
        types: [{ description: 'Medien', accept: { 'video/*': ['.mp4', '.mov', '.webm', '.mkv', '.m4v', '.avi', '.mxf', '.mts', '.m2ts', '.ts', '.mpg', '.mpeg', '.wmv', '.flv', '.3gp', '.vob', '.dv'], 'audio/*': ['.mp3', '.wav', '.aac', '.m4a', '.ogg', '.opus', '.flac', '.ac3', '.eac3', '.dts', '.wma', '.aif', '.aiff', '.amr'], 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.svg', '.gif'], 'text/plain': ['.srt', '.vtt'], 'font/ttf': ['.ttf', '.otf', '.woff', '.woff2'] } }],
      });
      const entries = await Promise.all(handles.map(async (h) => ({ file: await h.getFile(), handle: h })));
      return importFiles(entries);
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return [];
    }
  }
  return new Promise<MediaItem[]>((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.multiple = true;
    inp.accept = 'video/*,audio/*,image/*,.mkv,.mov,.mxf,.mts,.m2ts,.avi,.ac3,.dts,.srt,.vtt,.ttf,.otf,.woff,.woff2';
    inp.onchange = () => resolve(importFiles([...(inp.files ?? [])].map((file) => ({ file }))));
    inp.click();
  });
}

/** Dateien aus einem DataTransfer (Drag & Drop) inkl. Handles extrahieren */
export async function entriesFromDataTransfer(dt: DataTransfer): Promise<ImportEntry[]> {
  const items = [...dt.items].filter((i) => i.kind === 'file');
  // Alles Synchrone zuerst abholen – DataTransfer ist nach dem Event-Tick ungültig
  const pending = items.map((it) => {
    const anyIt = it as DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> };
    return {
      file: it.getAsFile(),
      handle: anyIt.getAsFileSystemHandle ? anyIt.getAsFileSystemHandle().catch(() => null) : Promise.resolve(null),
      entry: it.webkitGetAsEntry?.() ?? null,
    };
  });
  const out: ImportEntry[] = [];
  for (const p of pending) {
    const h = await p.handle;
    if (h?.kind === 'directory') {
      await collectDirectoryHandle(h as FileSystemDirectoryHandle, out);
    } else if (!h && p.entry?.isDirectory) {
      await collectDirectoryEntry(p.entry as FileSystemDirectoryEntry, out);
    } else if (p.file) {
      out.push({ file: p.file, handle: h?.kind === 'file' ? (h as FileSystemFileHandle) : null });
    }
  }
  return out;
}

/** Ordner (inkl. Unterordner) rekursiv einsammeln – nur Mediendateien */
async function collectDirectoryHandle(dir: FileSystemDirectoryHandle, out: ImportEntry[], depth = 0) {
  if (depth > 8) return;
  const it = (dir as unknown as { values(): AsyncIterable<FileSystemHandle> }).values();
  for await (const h of it) {
    if (h.kind === 'directory') await collectDirectoryHandle(h as FileSystemDirectoryHandle, out, depth + 1);
    else if (guessKind({ name: h.name, type: "" } as File) || /\.(ttf|otf|woff2?)$/i.test(h.name)) {
      const fh = h as FileSystemFileHandle;
      out.push({ file: await fh.getFile(), handle: fh });
    }
  }
}

async function collectDirectoryEntry(dir: FileSystemDirectoryEntry, out: ImportEntry[], depth = 0) {
  if (depth > 8) return;
  const reader = dir.createReader();
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
    if (!batch.length) break;
    for (const e of batch) {
      if (e.isDirectory) await collectDirectoryEntry(e as FileSystemDirectoryEntry, out, depth + 1);
      else if (guessKind({ name: e.name, type: "" } as File) || /\.(ttf|otf|woff2?)$/i.test(e.name)) out.push({ file: await new Promise<File>((res, rej) => (e as FileSystemFileEntry).file(res, rej)), handle: null });
    }
  }
}

/** Fehlende Datei neu verknüpfen */
export async function relinkMedia(mediaId: ID) {
  const w = window as unknown as { showOpenFilePicker?: (o: object) => Promise<FileSystemFileHandle[]> };
  let file: File | null = null;
  let handle: FileSystemFileHandle | null = null;
  if (w.showOpenFilePicker) {
    try {
      [handle] = await w.showOpenFilePicker({ multiple: false });
      file = await handle.getFile();
    } catch {
      return;
    }
  } else {
    file = await new Promise<File | null>((r) => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.onchange = () => r(inp.files?.[0] ?? null);
      inp.click();
    });
  }
  if (!file) return;
  const m = getProject().media[mediaId];
  const info = await probeFile(file);
  if (info.status === 'unsupported') return toast(t('media.relinkFailed'), 'error');
  if (m && Math.abs(info.duration - m.duration) > 0.5 && m.kind !== 'image') toast(t('media.relinkDurationWarn'), 'warn');
  engine.pool.dropMedia(() => true);
  unregisterMedia(mediaId);
  registerFile(mediaId, info.renderBlob ?? file, handle);
  store().commit(t('undo.relink'), (p) => ({
    ...p,
    media: { ...p.media, [mediaId]: { ...p.media[mediaId], name: file!.name, size: file!.size, lastModified: file!.lastModified, status: 'ok', duration: info.duration || p.media[mediaId].duration } },
  }));
  const nm = getProject().media[mediaId];
  requestThumbs(nm);
  requestWaveform(nm);
  toast(t('media.relinked'), 'info');
}

/** Relink mehrerer fehlender Dateien über Ordner- bzw. Mehrfachauswahl (Abgleich per Dateiname) */
export async function relinkByName(files: ImportEntry[]) {
  const p = getProject();
  let count = 0;
  for (const e of files) {
    const m = Object.values(p.media).find((x) => x.name === e.file.name);
    if (!m) continue;
    const info = await probeFile(e.file);
    if (info.status === 'unsupported') continue;
    registerFile(m.id, info.renderBlob ?? e.file, e.handle);
    requestThumbs(m);
    requestWaveform(m);
    count++;
  }
  toast(t('media.relinkedCount', { n: count }), 'info');
}

export function removeMedia(ids: ID[]) {
  const used = Object.values(getTimeline().clips).some((c) => c.mediaId && ids.includes(c.mediaId));
  if (used && !confirm(t('media.removeUsedConfirm'))) return;
  store().commit(t('undo.removeMedia'), (p) => {
    const media = { ...p.media };
    ids.forEach((id) => delete media[id]);
    const timelines = { ...p.timelines };
    for (const k in timelines) {
      const tl = timelines[k];
      const clips = { ...tl.clips };
      for (const cid in clips) if (clips[cid].mediaId && ids.includes(clips[cid].mediaId!)) delete clips[cid];
      timelines[k] = { ...tl, clips };
    }
    return { ...p, media, timelines };
  });
  undoToast(t(ids.length === 1 ? 'flow.mediaRemovedOne' : 'flow.mediaRemovedMany', { n: ids.length }));
}

export function toggleFavorite(id: ID) {
  store().commit(t('undo.favorite'), (p) => ({ ...p, media: { ...p.media, [id]: { ...p.media[id], favorite: !p.media[id].favorite } } }));
}

export function createFolder(name: string, parentId: ID | null) {
  const f: Folder = { id: uid('f'), name, parentId };
  store().commit(t('undo.folder'), (p) => ({ ...p, folders: { ...p.folders, [f.id]: f } }));
  return f.id;
}

export function renameFolder(id: ID, name: string) {
  store().commit(t('undo.folder'), (p) => ({ ...p, folders: { ...p.folders, [id]: { ...p.folders[id], name } } }));
}

export function deleteFolder(id: ID) {
  store().commit(t('undo.folder'), (p) => {
    const folders = { ...p.folders };
    const media = { ...p.media };
    const parent = folders[id]?.parentId ?? null;
    delete folders[id];
    for (const k in folders) if (folders[k].parentId === id) folders[k] = { ...folders[k], parentId: parent };
    for (const k in media) if (media[k].folderId === id) media[k] = { ...media[k], folderId: parent };
    return { ...p, folders, media };
  });
}

export function moveMediaToFolder(ids: ID[], folderId: ID | null) {
  store().commit(t('undo.move'), (p) => {
    const media = { ...p.media };
    ids.forEach((id) => media[id] && (media[id] = { ...media[id], folderId }));
    return { ...p, media };
  });
}

// ------------------------------------------------------------------ Timeline: Clips einfügen

export function ensureTrack(tl: Timeline, kind: TrackKind, index: number): [Timeline, ID] {
  let list = tracksOfKind(tl, kind);
  let tracks = tl.tracks;
  while (list.length <= index) {
    const nt = makeTrack(kind, list.length + 1);
    tracks = kind === 'video' ? [...tracks.filter((x) => x.kind === 'video'), nt, ...tracks.filter((x) => x.kind === 'audio')] : [...tracks, nt];
    list = tracks.filter((x) => x.kind === kind);
  }
  return [{ ...tl, tracks }, list[index].id];
}

/** Erzeugt Clips (Video + verknüpftes Audio) für ein Medium */
export function clipsForMedia(m: MediaItem, start: number, vTrack: ID | null, aTrack: ID | null, sourceIn = 0, sourceOut?: number): Clip[] {
  const f = fps();
  const dur =
    m.kind === 'image' ? 5 * f : Math.max(1, Math.floor(((sourceOut ?? m.duration) - sourceIn) * f + 1e-6));
  const linkId = m.hasVideo && m.hasAudio ? uid('l') : null;
  const out: Clip[] = [];
  if (m.hasVideo && vTrack) out.push(makeClip({ trackId: vTrack, mediaId: m.id, name: m.name, start, duration: dur, sourceIn, linkId }));
  if (m.hasAudio && aTrack) out.push(makeClip({ trackId: aTrack, mediaId: m.id, name: m.name, start, duration: dur, sourceIn, linkId }));
  return out;
}

/**
 * Fügt Medien an einer Position ein. trackIndex bezieht sich auf die Spurart
 * des Ziels; das verknüpfte Audio landet auf der entsprechenden A-Spur.
 */
export function insertMedia(mediaIds: ID[], start: number, opts: { videoIndex?: number; audioIndex?: number; insert?: boolean } = {}) {
  const p = getProject();
  const items = mediaIds.map((id) => p.media[id]).filter((m) => m && m.status !== 'unsupported');
  if (!items.length) return;
  const wasEmpty = Object.keys(getTimeline().clips).length === 0;
  store().commitTimeline(t('undo.addClip'), (tl0) => {
    let tl = tl0;
    let vId: ID, aId: ID;
    [tl, vId] = ensureTrack(tl, 'video', opts.videoIndex ?? 0);
    [tl, aId] = ensureTrack(tl, 'audio', opts.audioIndex ?? 0);
    let pos = start;
    const all: Clip[] = [];
    for (const m of items) {
      const cs = clipsForMedia(m, pos, vId, aId);
      all.push(...cs);
      pos += cs[0]?.duration ?? 0;
    }
    return placeClips(tl, all, !!opts.insert);
  });
  // Erstes Video in leerer Timeline mit anderem Format → Projekt anpassen anbieten
  if (wasEmpty) {
    const v = items.find((m) => m.kind === 'video' && m.width && m.height);
    if (v && projectFormatDiffers(v) && formatChoice.projectId !== getProject().id) ui().set({ matchMediaId: v.id });
  }
}

/** Wurde das Format beim Anlegen bewusst gewählt (Startbildschirm)? Dann nicht erneut fragen. */
export const formatChoice = { projectId: '' };

const STANDARD_FPS = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 120];

/** Projektformat, das zu einem Medium passt (gerade Maße für Encoder, Standard-FPS) */
export function formatForMedia(m: MediaItem) {
  const even = (x: number) => Math.max(2, Math.round(x / 2) * 2);
  // nächstliegende Standard-Bildrate (gemessene Werte schwanken leicht, z. B. 29,99 → 30)
  const best = m.fps ? STANDARD_FPS.reduce((x, y) => (Math.abs(y - m.fps!) < Math.abs(x - m.fps!) ? y : x)) : undefined;
  const near = best != null && Math.abs(best - m.fps!) < 0.06 ? best : undefined;
  return { width: even(m.width ?? 1920), height: even(m.height ?? 1080), fps: near ?? (m.fps ? Math.round(m.fps * 100) / 100 : getProject().settings.fps) };
}

export function projectFormatDiffers(m: MediaItem) {
  const s = getProject().settings;
  const f = formatForMedia(m);
  return f.width !== s.width || f.height !== s.height || f.fps !== s.fps;
}

/** Platziert neue Clips mit Overwrite- (Standard) oder Insert-Semantik */
export function placeClips(tl: Timeline, newClips: Clip[], insert: boolean): Timeline {
  const clips = { ...tl.clips };
  newClips.forEach((c) => (clips[c.id] = c));
  const withNew = { ...tl, clips };
  const ids = newClips.map((c) => c.id);
  // moveClips mit Delta 0 räumt die Zielbereiche frei (Overwrite) bzw. schiebt (Insert)
  return moveClips(withNew, { ids, dFrames: 0, dVideoTrack: 0, dAudioTrack: 0, copy: false, insert }, fps());
}

export function appendMedia(mediaIds: ID[]) {
  insertMedia(mediaIds, timelineDuration(getTimeline()));
}

/** Ebene einer Vorlage (unten → oben) */
export interface LayerSpec {
  kind: 'text' | 'shape';
  name: string;
  text?: Partial<TextStyle>;
  shape?: ShapeStyle;
  props: Partial<ClipProps>;
  anim?: Partial<ClipAnim>;
}

/**
 * Fügt Ebenen (Texte/Formen) auf freien Spuren oberhalb des Materials am Playhead ein
 * (eine Spur pro Ebene) und gruppiert sie.
 */
export function insertLayers(label: string, layers: LayerSpec[], seconds: number) {
  const f = getProject().settings.fps;
  const start = playback().frame;
  const dur = Math.round(seconds * f);
  const groupId = layers.length > 1 ? uid('g') : null;
  useProjectStore.getState().commitTimeline(label, (tl0) => {
    let tl: Timeline = tl0;
    const busy = (tr: Track) => Object.values(tl.clips).some((c) => c.trackId === tr.id && c.start < start + dur && clipEnd(c) > start);
    const vids = tracksOfKind(tl, 'video');
    // höchste belegte (Nicht-Untertitel-)Spur im Zielbereich
    let top = -1;
    vids.forEach((tr, i) => {
      if (!tr.subtitle && busy(tr)) top = i;
    });
    // freie Spuren darüber nutzen – aber unterhalb der ersten Untertitelspur bleiben
    const made: Clip[] = [];
    let cursor = top + 1;
    for (const L of layers) {
      const list = tracksOfKind(tl, 'video');
      let id: ID | null = null;
      for (let i = cursor; i < list.length; i++) {
        if (list[i].subtitle) break;
        if (!busy(list[i])) {
          id = list[i].id;
          cursor = i + 1;
          break;
        }
      }
      if (!id) {
        // neue Spur direkt unter der ersten Untertitelspur oberhalb (bzw. ganz oben)
        const subIdx = list.findIndex((x, i) => i >= cursor && x.subtitle);
        const at = subIdx >= 0 ? subIdx : list.length;
        const nt = { ...makeTrack('video', list.filter((x) => !x.subtitle).length + 1), height: 40 };
        const others = tl.tracks.filter((x) => x.kind !== 'video');
        tl = { ...tl, tracks: [...list.slice(0, at), nt, ...list.slice(at), ...others] };
        id = nt.id;
        cursor = at + 1;
      }
      made.push(
        makeClip({
          trackId: id,
          kind: L.kind,
          name: L.name,
          start,
          duration: dur,
          groupId,
          text: L.kind === 'text' ? { ...DEFAULT_TEXT, ...L.text } : undefined,
          shape: L.shape,
          props: { ...DEFAULT_PROPS, ...L.props },
          anim: L.anim ? { in: 'none', out: 'none', inDur: Math.round(f * 0.5), outDur: Math.round(f * 0.4), ...L.anim } : null,
        }),
      );
      // für die nächste Ebene als belegt betrachten
      tl = { ...tl, clips: { ...tl.clips, [made[made.length - 1].id]: made[made.length - 1] } };
    }
    ui().select(made.map((c) => c.id));
    return placeClips(tl, made, false);
  });
}

export function addTextClip(text = t('text.default')) {
  insertLayers(t('undo.addText'), [{ kind: 'text', name: text.split('\n')[0], text: { text }, props: {} }], 3);
}

export function addSolidClip(color = '#1d4ed8') {
  const f = fps();
  const frame = playback().frame;
  store().commitTimeline(t('undo.addClip'), (tl0) => {
    let tl = tl0;
    const vids = tracksOfKind(tl, 'video');
    let id: ID;
    [tl, id] = ensureTrack(tl, 'video', vids.length);
    const c = makeClip({ trackId: id, kind: 'solid', name: t('clip.solid'), start: frame, duration: 5 * f, solidColor: color });
    return placeClips(tl, [c], false);
  });
}

// ------------------------------------------------------------------ Timeline-Bearbeitung

export function selectedOrAll(): ID[] {
  return ui().selection.filter((id) => getTimeline().clips[id]);
}

export function splitAtPlayhead() {
  const frame = playback().frame;
  const sel = selectedOrAll();
  let cut = false;
  store().commitTimeline(t('undo.split'), (tl) => {
    const ids = sel.length ? [...expandSelection(tl, sel, ui().linkedSelection)] : undefined;
    const r = bladeAt(tl, frame, fps(), ids);
    cut = r.created.length > 0;
    return r.tl;
  });
  if (cut) feelCut(frame);
}

export function deleteSelection(ripple: boolean) {
  const sel = selectedOrAll();
  if (!sel.length) {
    // Lücke am Playhead auf der ersten Videospur schließen
    if (ripple) {
      const tl = getTimeline();
      for (const tr of tl.tracks) {
        const res = closeGapAt(tl, tr.id, playback().frame);
        if (res !== tl) {
          store().commitTimeline(t('undo.closeGap'), () => res);
          return;
        }
      }
    }
    return;
  }
  const n = expandSelection(getTimeline(), sel, ui().linkedSelection).size;
  store().commitTimeline(ripple ? t('undo.rippleDelete') : t('undo.delete'), (tl) => deleteClips(tl, [...expandSelection(tl, sel, ui().linkedSelection)], ripple));
  ui().select([]);
  undoToast(t(n === 1 ? 'flow.deletedOne' : 'flow.deletedMany', { n }));
}

/** Meldung mit „Rückgängig“-Knopf nach Änderungen, die man leicht bereut */
export function undoToast(text: string) {
  toast(text, 'info', { label: t('cmd.undo'), run: () => store().undo() });
}

export function toggleFocusMode() {
  const on = !ui().focusMode;
  ui().set({ focusMode: on });
  if (on) toast(t('flow.focusOn'));
}

export function toggleSkimming() {
  const on = !ui().skimming;
  ui().set({ skimming: on });
  toast(t(on ? 'flow.skimOn' : 'flow.skimOff'));
}

let clipboard: { clips: Clip[]; base: number } | null = null;

export function copySelection() {
  const tl = getTimeline();
  const ids = [...expandSelection(tl, selectedOrAll(), ui().linkedSelection)];
  const clips = ids.map((id) => tl.clips[id]).filter(Boolean);
  if (!clips.length) return;
  clipboard = { clips: structuredClone(clips), base: Math.min(...clips.map((c) => c.start)) };
  toast(t('edit.copied', { n: clips.length }), 'info');
}

export function cutSelection() {
  copySelection();
  deleteSelection(false);
}

export function paste() {
  if (!clipboard) return;
  const frame = playback().frame;
  const cb = clipboard;
  store().commitTimeline(t('undo.paste'), (tl) => {
    const linkMap = new Map<ID, ID>();
    const trackIds = new Set(tl.tracks.map((x) => x.id));
    const clips = cb.clips
      .filter((c) => trackIds.has(c.trackId))
      .map((c) => {
        const linkId = c.linkId ? linkMap.get(c.linkId) ?? (linkMap.set(c.linkId, uid('l')), linkMap.get(c.linkId)!) : null;
        return { ...c, id: uid('c'), start: frame + (c.start - cb.base), linkId, groupId: null };
      });
    // nie überschreiben: freie Spuren suchen, notfalls neue anlegen
    const r = placeWithoutOverwrite(tl, clips);
    ui().select(r.clips.map((c) => c.id));
    return placeClips(r.tl, r.clips, false);
  });
}

export function duplicateSelection() {
  const tl = getTimeline();
  const ids = [...expandSelection(tl, selectedOrAll(), ui().linkedSelection)];
  if (!ids.length) return;
  const clips = ids.map((i) => tl.clips[i]);
  const end = Math.max(...clips.map(clipEnd));
  const start = Math.min(...clips.map((c) => c.start));
  store().commitTimeline(t('undo.duplicate'), (tl) => moveClips(tl, { ids, dFrames: end - start, dVideoTrack: 0, dAudioTrack: 0, copy: true }, fps()));
}

export function linkSelection(link: boolean) {
  const sel = selectedOrAll();
  if (!sel.length) return;
  store().commitTimeline(link ? t('undo.link') : t('undo.unlink'), (tl) => (link ? linkClips(tl, sel) : unlinkClips(tl, [...expandSelection(tl, sel, true)])));
}

export function groupSelection(group: boolean) {
  const sel = selectedOrAll();
  if (!sel.length) return;
  store().commitTimeline(group ? t('undo.group') : t('undo.ungroup'), (tl) => groupClips(tl, group ? sel : [...expandSelection(tl, sel, false)], group));
}

export function setSpeed(id: ID, speed: number) {
  store().commitTimeline(t('undo.speed'), (tl) => {
    let r = setClipSpeed(tl, id, speed, fps(), mediaLookup, false);
    // verknüpfte Clips mitziehen
    const c = tl.clips[id];
    if (c?.linkId) for (const o of Object.values(tl.clips)) if (o.linkId === c.linkId && o.id !== id) r = setClipSpeed(r, o.id, speed, fps(), mediaLookup, false);
    return r;
  });
}

export function updateClips(ids: ID[], label: string, fn: (c: Clip) => Clip, live = false) {
  const apply = (tl: Timeline) => {
    const clips = { ...tl.clips };
    let changed = false;
    for (const id of ids) {
      if (!clips[id]) continue;
      const n = fn(clips[id]);
      if (n !== clips[id]) {
        clips[id] = n;
        changed = true;
      }
    }
    return changed ? { ...tl, clips } : tl;
  };
  if (live) store().liveTimeline(apply);
  else store().commitTimeline(label, apply);
}

/**
 * Setzt eine animierbare Eigenschaft. Hat die Eigenschaft Keyframes, wird am
 * Playhead ein Keyframe gesetzt/aktualisiert (wie in professionellen NLEs).
 */
export function setClipProp(ids: ID[], prop: AnimatableProp, value: number, live = false) {
  const frame = playback().frame;
  updateClips(
    ids,
    t('undo.property'),
    (c) => {
      const keys = c.keyframes[prop];
      if (keys && keys.length) {
        const rel = Math.max(0, Math.min(c.duration - 1, frame - c.start));
        return { ...c, keyframes: { ...c.keyframes, [prop]: upsertKeyframe(keys, rel, value) } };
      }
      if (c.props[prop] === value) return c;
      return { ...c, props: { ...c.props, [prop]: value } };
    },
    live,
  );
}

export function setClipProps(ids: ID[], patch: Partial<ClipProps>, live = false) {
  for (const k in patch) setClipProp(ids, k as AnimatableProp, patch[k as AnimatableProp]!, live);
}

export function toggleKeyframe(id: ID, prop: AnimatableProp, currentValue: number) {
  const frame = playback().frame;
  updateClips([id], t('undo.keyframe'), (c) => {
    const rel = Math.max(0, Math.min(c.duration - 1, frame - c.start));
    const keys = c.keyframes[prop] ?? [];
    const exists = keys.some((k) => k.frame === rel);
    const next = exists ? keys.filter((k) => k.frame !== rel) : upsertKeyframe(keys, rel, currentValue);
    const kf = { ...c.keyframes, [prop]: next };
    // ohne Keyframes: letzten Wert als statischen Wert übernehmen
    const props = next.length === 0 ? { ...c.props, [prop]: currentValue } : c.props;
    return { ...c, keyframes: kf, props };
  });
}

export function resetProps(ids: ID[], props: AnimatableProp[], defaults: ClipProps) {
  updateClips(ids, t('undo.reset'), (c) => {
    const np = { ...c.props };
    const kf = { ...c.keyframes };
    props.forEach((p) => {
      np[p] = defaults[p];
      delete kf[p];
    });
    return { ...c, props: np, keyframes: kf };
  });
}

// ------------------------------------------------------------------ Marker, In/Out

export function addMarker() {
  const frame = playback().frame;
  const tl = getTimeline();
  if (tl.markers.some((m) => m.frame === frame)) return;
  store().commitTimeline(t('undo.marker'), (tl) => ({
    ...tl,
    markers: [...tl.markers, { id: uid('mk'), frame, name: `${t('marker.name')} ${tl.markers.length + 1}`, color: MARKER_COLORS[0], note: '' }].sort((a, b) => a.frame - b.frame),
  }));
}

export function removeMarker(id: ID) {
  store().commitTimeline(t('undo.marker'), (tl) => ({ ...tl, markers: tl.markers.filter((m) => m.id !== id) }));
}

export function setInPoint(frame: number | null = playback().frame) {
  store().commitTimeline(t('undo.inout'), (tl) => ({ ...tl, inPoint: frame, outPoint: tl.outPoint != null && frame != null && tl.outPoint <= frame ? null : tl.outPoint }));
}

export function setOutPoint(frame: number | null = playback().frame) {
  store().commitTimeline(t('undo.inout'), (tl) => ({ ...tl, outPoint: frame != null ? frame + 1 : null, inPoint: tl.inPoint != null && frame != null && tl.inPoint > frame ? null : tl.inPoint }));
}

export function clearInOut() {
  store().commitTimeline(t('undo.inout'), (tl) => ({ ...tl, inPoint: null, outPoint: null }));
}

export function jumpEdit(dir: 1 | -1) {
  const f = nextEditPoint(getTimeline(), playback().frame, dir);
  if (f != null) engine.seek(f);
}

export function jumpMarker(dir: 1 | -1) {
  const frame = playback().frame;
  const ms = getTimeline().markers.map((m) => m.frame);
  const target = dir > 0 ? ms.filter((m) => m > frame).sort((a, b) => a - b)[0] : ms.filter((m) => m < frame).sort((a, b) => b - a)[0];
  if (target != null) engine.seek(target);
}

// ------------------------------------------------------------------ Spuren

export function addTrack(kind: TrackKind) {
  store().commitTimeline(t('undo.addTrack'), (tl) => {
    const n = tracksOfKind(tl, kind).length + 1;
    const nt = makeTrack(kind, n);
    const tracks = kind === 'video' ? [...tl.tracks.filter((x) => x.kind === 'video'), nt, ...tl.tracks.filter((x) => x.kind === 'audio')] : [...tl.tracks, nt];
    return { ...tl, tracks };
  });
}

export function removeTrack(id: ID) {
  const tl = getTimeline();
  const tr = tl.tracks.find((x) => x.id === id);
  if (!tr || tracksOfKind(tl, tr.kind).length <= 1) return;
  const has = Object.values(tl.clips).some((c) => c.trackId === id);
  if (has && !confirm(t('track.removeConfirm'))) return;
  store().commitTimeline(t('undo.removeTrack'), (tl) => {
    const clips = { ...tl.clips };
    for (const k in clips) if (clips[k].trackId === id) delete clips[k];
    return { ...tl, tracks: tl.tracks.filter((x) => x.id !== id), clips };
  });  undoToast(t('flow.trackRemoved', { name: tr.name }));
}

export function updateTrack(id: ID, patch: Partial<Timeline['tracks'][number]>, live = false) {
  const fn = (tl: Timeline) => ({ ...tl, tracks: applyTrackPatch(tl.tracks, id, patch) });
  if (live) store().liveTimeline(fn);
  else store().commitTimeline(t('undo.track'), fn);
}

/** Spurgruppe setzen (0 = keine) */
export function setTrackGroup(id: ID, group: number) {
  store().commitTimeline(t('undo.trackGroup'), (tl) => ({ ...tl, tracks: tl.tracks.map((x) => (x.id === id ? { ...x, group: group || undefined } : x)) }));
}

// ------------------------------------------------------------------ Projekt

export function updateSettings(patch: Partial<Project['settings']>) {
  store().commit(t('undo.settings'), (p) => {
    const ns = { ...p.settings, ...patch };
    let timelines = p.timelines;
    if (patch.fps && patch.fps !== p.settings.fps) {
      // Positionen auf neue Framerate umrechnen
      const k = patch.fps / p.settings.fps;
      timelines = Object.fromEntries(
        Object.entries(p.timelines).map(([id, tl]) => [
          id,
          {
            ...tl,
            clips: Object.fromEntries(
              Object.entries(tl.clips).map(([cid, c]) => [
                cid,
                {
                  ...c,
                  start: Math.round(c.start * k),
                  duration: Math.max(1, Math.round(c.duration * k)),
                  fadeIn: Math.round(c.fadeIn * k),
                  fadeOut: Math.round(c.fadeOut * k),
                  keyframes: Object.fromEntries(Object.entries(c.keyframes).map(([pk, ks]) => [pk, ks!.map((kf) => ({ ...kf, frame: Math.round(kf.frame * k) }))])),
                },
              ]),
            ),
            markers: tl.markers.map((m) => ({ ...m, frame: Math.round(m.frame * k) })),
            inPoint: tl.inPoint != null ? Math.round(tl.inPoint * k) : null,
            outPoint: tl.outPoint != null ? Math.round(tl.outPoint * k) : null,
          },
        ]),
      );
    }
    return { ...p, settings: ns, timelines };
  });
  engine.applySize();
}

export function renameProject(name: string) {
  store().commit(t('undo.rename'), (p) => ({ ...p, name }));
}
