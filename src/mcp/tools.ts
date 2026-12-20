/**
 * Claude-Steuerung: die Werkzeuge im Tab. Der Helfer (mcp/server/index.mjs) beschreibt sie für Claude
 * und schickt jeden Aufruf hierher. Zeiten kommen immer als Timeline-Sekunden.
 */
import { cutFrameRanges } from '../core/cutRanges';
import { MARKER_COLORS, uid } from '../core/defaults';
import { TARGETS } from '../core/platforms';
import { bladeAt, clipEnd, deleteClips, expandSelection, moveClips, setClipSpeed, slipClip, timelineDuration, trimClips, tracksOfKind } from '../core/timelineOps';
import type { Clip, ClipAnimType, ID, Timeline, TransitionType } from '../core/types';
import { engine } from '../engine/playbackEngine';
import { releaseExportBlob, startExport, useExportStore } from '../export/exporter';
import { pickMp4Codecs } from '../export/pickCodecs';
import type { ExportSettings } from '../export/types';
import { t } from '../i18n';
import { newProject } from '../project/persistence';
import * as A from '../state/actions';
import { groupOf, removeSilence, useAutoStore } from '../state/autoEdit';
import { autoDuck, detectBeats, findMusicClip, syncToBeats } from '../state/beats';
import { firstCut, musicMedia, visualMedia, type CutLength } from '../state/firstCut';
import { clearPunchZooms, fitMusicToVideo, punchZooms } from '../state/magic13';
import { playback } from '../state/playbackStore';
import { getProject, getTimeline, useProjectStore } from '../state/projectStore';
import { addLowerThird, type LowerThirdId } from '../state/templates';
import { audioSegments, deleteWords, removeFillers, shortenPauses, timelineWords, transcribeTimeline, useTextCut } from '../state/textCut';
import { autoSubtitles } from '../state/transcribe';
import { ui } from '../state/uiStore';

export type ToolContent = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string } | { type: 'file'; xfer: number; name: string };
export interface ToolCtx {
  /** Fortschritt melden (0..1) */
  progress: (p: number, message?: string) => void;
  /** vom Helper geschickte Dateien (xfer → Datei) */
  files: Map<number, File>;
  /** Datei an den Helper schicken; liefert die Übertragungsnummer */
  sendFile: (name: string, blob: Blob) => Promise<number>;
}
type Args = Record<string, unknown>;
type Result = string | ToolContent[];
export interface ToolDef {
  /** liest nur – darf neben laufenden Aufgaben ausgeführt werden */
  readOnly?: boolean;
  run: (a: Args, ctx: ToolCtx) => Promise<Result> | Result;
}

export class ToolError extends Error {}
const fail = (msg: string): never => {
  throw new ToolError(msg);
};

// ---------------------------------------------------------------- Hilfen

const fps = () => getProject().settings.fps;
const r2 = (x: number) => Math.round(x * 100) / 100;
const sec = (f: number) => r2(f / fps());
const frame = (s: unknown, name = 'time') => {
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) fail(`${name} must be a number of seconds ≥ 0`);
  return Math.round(n * fps());
};
const optFrame = (s: unknown, name?: string) => (s == null ? null : frame(s, name));
const str = (x: unknown) => (x == null ? undefined : String(x));
const arr = (x: unknown): string[] => (Array.isArray(x) ? x.map(String) : []);
const db = (v: number) => (v <= 0 ? -Infinity : 20 * Math.log10(v));

function trackLabel(tl: Timeline, trackId: ID) {
  const tr = tl.tracks.find((x) => x.id === trackId);
  if (!tr) return '?';
  const list = tracksOfKind(tl, tr.kind);
  return `${tr.kind === 'video' ? 'V' : 'A'}${list.indexOf(tr) + 1}`;
}

function clipOrFail(id: unknown): Clip {
  const c = getTimeline().clips[String(id)];
  if (!c) fail(`No clip with id ${id}. Call get_project for the current ids.`);
  return c!;
}

/** Clip-IDs vor und nach einer Änderung vergleichen */
function newClipIds(before: Set<ID>) {
  return Object.keys(getTimeline().clips).filter((id) => !before.has(id));
}

async function seekTo(f: number) {
  engine.seek(f);
  await new Promise((r) => requestAnimationFrame(() => r(null)));
}

/** Längster Clip mit Ton (für Sprache, Untertitel) */
function speechClip(): Clip | null {
  const segs = audioSegments(getTimeline(), getProject());
  return segs.sort((a, b) => b.clip.duration - a.clip.duration)[0]?.clip ?? null;
}

function musicClip(id?: unknown): Clip {
  const tl = getTimeline();
  if (id) return clipOrFail(id);
  const c = findMusicClip(tl, ui().selection);
  if (!c) fail('No music on the timeline (an audio file on an audio track). Import music and add it with add_media first.');
  return c!;
}

/** Fortschritt eines Zustands-Stores an Claude weiterreichen, solange fn läuft */
async function withProgress<T>(ctx: ToolCtx, sub: (report: (p: number, m?: string) => void) => () => void, fn: () => Promise<T>): Promise<T> {
  const off = sub(ctx.progress);
  try {
    return await fn();
  } finally {
    off();
  }
}
const textCutProgress = (report: (p: number, m?: string) => void) =>
  useTextCut.subscribe((s) => s.busy && report(s.progress, `${getProject().media[s.busy]?.name ?? ''} ${s.stage ?? ''}`.trim()));

// ---------------------------------------------------------------- Projekt lesen

function projectSummary() {
  const p = getProject();
  const tl = getTimeline();
  const f = p.settings.fps;
  const onTl = new Set(Object.values(tl.clips).map((c) => c.mediaId));
  const clips = Object.values(tl.clips)
    .sort((a, b) => a.start - b.start || a.trackId.localeCompare(b.trackId))
    .map((c) => {
      const linked = c.linkId ? Object.values(tl.clips).find((o) => o.linkId === c.linkId && o.id !== c.id)?.id : undefined;
      const tr = tl.tracks.find((x) => x.id === c.trackId);
      return {
        id: c.id,
        track: trackLabel(tl, c.trackId),
        kind: c.kind,
        name: c.name,
        start: r2(c.start / f),
        end: r2(clipEnd(c) / f),
        ...(c.mediaId ? { media_id: c.mediaId, source_in: r2(c.sourceIn) } : {}),
        ...(c.speed !== 1 ? { speed: c.speed } : {}),
        ...(tr?.kind === 'audio' && c.props.volume !== 1 ? { volume_db: r2(db(c.props.volume)) } : {}),
        ...(c.text ? { text: c.text.text } : {}),
        ...(linked ? { linked_to: linked } : {}),
        ...(tr?.subtitle ? { subtitle: true } : {}),
        ...(!c.enabled ? { enabled: false } : {}),
        ...(Object.keys(c.keyframes).length ? { animated: Object.keys(c.keyframes) } : {}),
      };
    });
  return {
    project: { name: p.name, width: p.settings.width, height: p.settings.height, fps: f, duration: r2(timelineDuration(tl) / f) },
    ...(p.activeTimelineId !== (p.mainTimelineId ?? p.activeTimelineId) ? { note: 'A nested sequence is open; edits apply to it.' } : {}),
    playhead: r2(playback().frame / f),
    selection: ui().selection,
    tracks: tl.tracks.map((tr) => ({ track: trackLabel(tl, tr.id), name: tr.name, ...(tr.muted ? { muted: true } : {}), ...(tr.locked ? { locked: true } : {}), ...(tr.subtitle ? { subtitles: true } : {}) })),
    clips,
    media: Object.values(p.media)
      .filter((m) => !m.matteFor)
      .map((m) => ({
        id: m.id,
        name: m.name,
        kind: m.kind,
        ...(m.duration ? { duration: r2(m.duration) } : {}),
        ...(m.width ? { size: `${m.width}x${m.height}` } : {}),
        ...(m.hasAudio ? { audio: true } : {}),
        ...(m.transcript ? { transcribed: true } : {}),
        ...(m.beats ? { bpm: Math.round(m.beats.bpm) } : {}),
        ...(m.status !== 'ok' ? { status: m.status } : {}),
        on_timeline: onTl.has(m.id),
      })),
    markers: tl.markers.map((m) => ({ at: r2(m.frame / f), name: m.name })),
    ...(tl.inPoint != null || tl.outPoint != null ? { in_out: [tl.inPoint != null ? sec(tl.inPoint) : null, tl.outPoint != null ? sec(tl.outPoint) : null] } : {}),
  };
}

/** Wörter → Sätze mit Zeiten und Wortschlüsseln */
function transcriptText(): string {
  const segs = timelineWords(getTimeline(), getProject());
  const lines: string[] = [];
  const missing = segs.filter((s) => !s.media.transcript).map((s) => s.media.name);
  for (const s of segs) {
    let cur: typeof s.words = [];
    const flush = () => {
      if (!cur.length) return;
      const a = cur[0],
        b = cur[cur.length - 1];
      lines.push(`[${sec(a.f0).toFixed(2)}–${sec(b.f1).toFixed(2)}] ${a.key}…${b.key}  ${cur.map((w) => (w.filler ? `(${w.text.trim()})` : w.text.trim())).join(' ')}`);
      cur = [];
    };
    s.words.forEach((w, i) => {
      const prev = s.words[i - 1];
      if (prev && (w.f0 - prev.f1) / fps() > 0.8) flush();
      cur.push(w);
      if (/[.!?…]["»“)]*$/.test(w.text.trim()) || cur.length >= 30) flush();
    });
    flush();
  }
  if (!lines.length) return missing.length ? `No transcript yet for: ${missing.join(', ')}. Call transcribe (or get_transcript with transcribe=true).` : 'There is no spoken audio on the timeline.';
  return (
    'Format: [start–end seconds] firstWordKey…lastWordKey  text. Filler words are in parentheses. Use word keys with delete_words.\n' +
    lines.join('\n') +
    (missing.length ? `\n(Not transcribed yet: ${missing.join(', ')})` : '')
  );
}

// ---------------------------------------------------------------- Clip ändern

const TRANSITIONS: TransitionType[] = ['dissolve', 'fadeBlack', 'fadeWhite', 'wipe', 'slide', 'push', 'zoom', 'blur'];

function updateClip(a: Args): string {
  const c0 = clipOrFail(a.clip_id);
  const f = fps();
  const changes: string[] = [];
  useProjectStore.getState().commitTimeline(t('claude.undo'), (tl0) => {
    let tl = tl0;
    const group = () => groupOf(tl, tl.clips[c0.id] ?? c0).map((x) => x.id);
    const cur = () => tl.clips[c0.id];
    if (a.speed != null) {
      const sp = Math.max(0.1, Math.min(16, Number(a.speed)));
      for (const id of group()) tl = setClipSpeed(tl, id, sp, f, A.mediaLookup, false);
      changes.push(`speed ${sp}`);
    }
    if (a.source_in != null && cur()) {
      const delta = Math.round(((Number(a.source_in) - cur().sourceIn) * f) / cur().speed);
      for (const id of group()) tl = slipClip(tl, id, delta, f, A.mediaLookup);
      changes.push('source_in');
    }
    if (a.duration != null && cur()) {
      const d = Math.max(1, Math.round(Number(a.duration) * f)) - cur().duration;
      tl = trimClips(tl, group(), 'right', d, f, A.mediaLookup, false);
      changes.push(`duration ${r2(cur().duration / f)} s`);
    }
    if ((a.start != null || a.track != null) && cur()) {
      const c = cur();
      const tr = tl.tracks.find((x) => x.id === c.trackId)!;
      let dTrack = 0;
      if (a.track != null) {
        const want = Math.max(1, Math.round(Number(a.track))) - 1;
        [tl] = A.ensureTrack(tl, tr.kind, want);
        dTrack = want - tracksOfKind(tl, tr.kind).findIndex((x) => x.id === tr.id);
      }
      const dFrames = a.start != null ? frame(a.start, 'start') - c.start : 0;
      tl = moveClips(tl, { ids: group(), dFrames, dVideoTrack: tr.kind === 'video' ? dTrack : 0, dAudioTrack: tr.kind === 'audio' ? dTrack : 0, copy: false }, f);
      changes.push('position');
    }
    const clips = { ...tl.clips };
    const set = (id: ID, fn: (c: Clip) => Clip) => clips[id] && (clips[id] = fn(clips[id]));
    const isAudio = (c: Clip) => tl.tracks.find((x) => x.id === c.trackId)?.kind === 'audio';
    const visual = group().map((id) => clips[id]).filter((c) => c && !isAudio(c));
    const sound = group().map((id) => clips[id]).filter((c) => c && (isAudio(c) || !visual.length));
    const prop = (targets: Clip[], key: keyof Clip['props'], v: number, extra: (keyof Clip['props'])[] = []) => {
      for (const c of targets)
        set(c.id, (x) => {
          const kf = { ...x.keyframes };
          [key, ...extra].forEach((k) => delete kf[k]);
          const props = { ...x.props, [key]: v };
          extra.forEach((k) => (props[k] = v));
          return { ...x, props, keyframes: kf };
        });
    };
    if (a.volume_db != null) {
      prop(sound, 'volume', Math.pow(10, Number(a.volume_db) / 20));
      changes.push(`volume ${a.volume_db} dB`);
    }
    const vis: [string, keyof Clip['props'], ((v: number) => number)?, (keyof Clip['props'])[]?][] = [
      ['opacity', 'opacity', (v) => Math.max(0, Math.min(1, v))],
      ['scale', 'scaleX', (v) => Math.max(0.01, v), ['scaleY']],
      ['x', 'x'],
      ['y', 'y'],
      ['rotation', 'rotation'],
      ['exposure', 'exposure'],
      ['contrast', 'contrast'],
      ['saturation', 'saturation'],
      ['temperature', 'temperature', (v) => Math.max(-1, Math.min(1, v))],
    ];
    for (const [arg, key, map, extra] of vis) {
      if (a[arg] == null) continue;
      const v = Number(a[arg]);
      if (!Number.isFinite(v)) continue;
      prop(visual.length ? visual : [clips[c0.id]], key, map ? map(v) : v, extra);
      changes.push(arg);
    }
    if (a.fade_in != null) for (const c of sound) set(c.id, (x) => ({ ...x, fadeIn: Math.min(x.duration, Math.round(Number(a.fade_in) * f)) }));
    if (a.fade_out != null) for (const c of sound) set(c.id, (x) => ({ ...x, fadeOut: Math.min(x.duration, Math.round(Number(a.fade_out) * f)) }));
    if (a.fade_in != null || a.fade_out != null) changes.push('audio fades');
    const dur = Math.max(1, Math.round((Number(a.transition_duration) || 0.5) * f));
    for (const side of ['in', 'out'] as const) {
      const v = str(a[`transition_${side}`]);
      if (!v) continue;
      const tr = v === 'none' ? null : TRANSITIONS.includes(v as TransitionType) ? { type: v as TransitionType, duration: dur } : null;
      for (const c of visual.length ? visual : [clips[c0.id]]) set(c.id, (x) => ({ ...x, [side === 'in' ? 'transitionIn' : 'transitionOut']: tr }));
      changes.push(`transition ${side}`);
    }
    if (a.text != null) {
      set(c0.id, (x) => (x.text ? { ...x, name: String(a.text).split('\n')[0], text: { ...x.text, text: String(a.text) } } : x));
      changes.push('text');
    }
    if (a.enabled != null) {
      for (const id of group()) set(id, (x) => ({ ...x, enabled: !!a.enabled }));
      changes.push(a.enabled ? 'enabled' : 'disabled');
    }
    return { ...tl, clips };
  });
  return changes.length ? `Updated ${c0.id}: ${changes.join(', ')}.` : 'Nothing to change.';
}

// ---------------------------------------------------------------- Export

async function exportVideo(a: Args, ctx: ToolCtx): Promise<Result> {
  const project = getProject();
  const tl = project.timelines[project.mainTimelineId ?? project.activeTimelineId];
  if (!tl || timelineDuration(tl) <= 0) fail('The timeline is empty.');
  const fmt = str(a.format) ?? 'project';
  const tg = TARGETS.find((x) => x.id === fmt);
  const even = (x: number) => Math.max(2, Math.round(x / 2) * 2);
  const width = tg ? tg.width : even(project.settings.width);
  const height = tg ? tg.height : even(project.settings.height);
  const fpsOut = Math.min(60, project.settings.fps);
  const bitrate = tg ? tg.bitrate : Math.round(Math.min(40e6, Math.max(4e6, ((width * height) / (1920 * 1080)) * 12e6)));
  const codecs = await pickMp4Codecs(width, height, fpsOut, bitrate);
  const suffix = tg ? ' ' + tg.ratio.replace(':', 'x') : '';
  const st: ExportSettings = {
    format: 'mp4',
    ...codecs,
    width,
    height,
    fps: fpsOut,
    bitrate,
    quality: 'high',
    audioBitrate: 192_000,
    includeAudio: true,
    range: a.range === 'inout' ? 'inout' : 'all',
    hardware: 'no-preference',
    fit: 'cover',
    fileName: project.name + suffix,
  };
  while (useExportStore.getState().running) await new Promise((r) => setTimeout(r, 300));
  const off = useExportStore.subscribe((s) => s.total > 0 && ctx.progress(s.done / s.total, `rendering ${s.phase}`));
  let blob: Blob | null;
  try {
    blob = await startExport(project, st, false, false);
  } finally {
    off();
  }
  if (!blob) fail(`Export failed: ${useExportStore.getState().error ?? useExportStore.getState().phase}`);
  const name = `${st.fileName}.mp4`;
  ctx.progress(1, 'sending file');
  const xfer = await ctx.sendFile(name, blob!);
  void releaseExportBlob(blob!);
  return [
    { type: 'file', xfer, name },
    { type: 'text', text: `Rendered ${width}x${height} ${st.videoCodec.toUpperCase()}/${st.audioCodec.toUpperCase()}, ${(timelineDuration(tl) / project.settings.fps).toFixed(1)} s.` },
  ];
}

// ---------------------------------------------------------------- Werkzeuge

export const TOOLS: Record<string, ToolDef> = {
  get_project: { readOnly: true, run: () => JSON.stringify(projectSummary()) },

  get_transcript: {
    readOnly: true,
    run: async (a, ctx) => {
      if (a.transcribe) await withProgress(ctx, textCutProgress, transcribeTimeline);
      return transcriptText();
    },
  },

  transcribe: {
    run: async (_a, ctx) => {
      if (!audioSegments(getTimeline(), getProject()).length) fail('There is no clip with sound on the timeline.');
      await withProgress(ctx, textCutProgress, transcribeTimeline);
      const missing = audioSegments(getTimeline(), getProject()).filter((s) => !getProject().media[s.media.id].transcript);
      if (missing.length) fail(`Transcription failed for ${missing.map((s) => s.media.name).join(', ')} (the speech model needs internet the first time).`);
      const n = timelineWords(getTimeline(), getProject()).reduce((s, x) => s + x.words.length, 0);
      return `Transcribed: ${n} words on the timeline. Call get_transcript to read them.`;
    },
  },

  delete_words: {
    run: (a) => {
      const ranges = Array.isArray(a.ranges) ? (a.ranges as { from: string; to: string }[]) : [];
      const segs = timelineWords(getTimeline(), getProject());
      const keys: string[] = [];
      for (const r of ranges) {
        const seg = segs.find((s) => s.words.some((w) => w.key === r.from));
        const i0 = seg?.words.findIndex((w) => w.key === r.from) ?? -1;
        const i1 = seg?.words.findIndex((w) => w.key === r.to) ?? -1;
        if (!seg || i0 < 0 || i1 < 0) fail(`Unknown word keys ${r.from}…${r.to} (both must be in the same clip; call get_transcript again after each edit, keys change).`);
        keys.push(...seg!.words.slice(Math.min(i0, i1), Math.max(i0, i1) + 1).map((w) => w.key));
      }
      if (!keys.length) fail('No ranges given.');
      const s = deleteWords(keys);
      return `Removed ${keys.length} words (${s.toFixed(1)} s). Word keys have changed; call get_transcript again before the next delete_words.`;
    },
  },

  remove_fillers: { run: () => `Removed ${removeFillers().toFixed(1)} s of filler words.` },

  shorten_pauses: { run: (a) => `Removed ${shortenPauses(Number(a.max_pause) || 1).toFixed(1)} s of pauses.` },

  remove_silence: {
    run: async (a) => {
      const ids = arr(a.clip_ids).length ? arr(a.clip_ids) : audioSegments(getTimeline(), getProject()).map((s) => s.clip.id);
      if (!ids.length) fail('There is no clip with sound on the timeline.');
      return `Removed ${(await removeSilence(ids)).toFixed(1)} s of silence.`;
    },
  },

  cut_ranges: {
    run: (a) => {
      const ranges = (Array.isArray(a.ranges) ? (a.ranges as { start: number; end: number }[]) : []).map((r) => [frame(r.start, 'start'), frame(r.end, 'end')] as [number, number]);
      if (!ranges.length) fail('No ranges given.');
      let removed = 0;
      useProjectStore.getState().commitTimeline(t('claude.undoCut'), (tl) => {
        const r = cutFrameRanges(tl, ranges, fps(), a.ripple !== false);
        removed = r.removed;
        return r.tl;
      });
      return `Cut ${sec(removed)} s out of the timeline.`;
    },
  },

  split: {
    run: (a) => {
      const f = frame(a.at, 'at');
      const ids = arr(a.clip_ids);
      let created: ID[] = [];
      useProjectStore.getState().commitTimeline(t('undo.split'), (tl) => {
        const r = bladeAt(tl, f, fps(), ids.length ? [...expandSelection(tl, ids, true)] : undefined);
        created = r.created;
        return r.tl;
      });
      return created.length ? `Split ${created.length} clip(s) at ${sec(f)} s. New right parts: ${created.join(', ')}.` : `No clip at ${sec(f)} s to split.`;
    },
  },

  delete_clips: {
    run: (a) => {
      const ids = arr(a.clip_ids).filter((id) => getTimeline().clips[id]);
      if (!ids.length) fail('None of these clip ids exist.');
      const all = [...expandSelection(getTimeline(), ids, true)];
      useProjectStore.getState().commitTimeline(a.ripple ? t('undo.rippleDelete') : t('undo.delete'), (tl) => deleteClips(tl, all, !!a.ripple));
      ui().select([]);
      return `Deleted ${all.length} clip(s)${a.ripple ? ' and closed the gap' : ''}.`;
    },
  },

  update_clip: { run: (a) => updateClip(a) },

  add_media: {
    run: (a) => {
      const ids = arr(a.media_ids).filter((id) => getProject().media[id]);
      if (!ids.length) fail('Unknown media ids. Call get_project.');
      const before = new Set(Object.keys(getTimeline().clips));
      const p = getProject();
      const at = optFrame(a.at, 'at');
      const audioOnly = ids.every((id) => !p.media[id].hasVideo);
      if (audioOnly) {
        // Musik/Ton: standardmäßig unter das Bild ab 0, auf die erste freie Tonspur
        const start = at ?? 0;
        const len = Math.round(ids.reduce((s, id) => s + p.media[id].duration, 0) * fps());
        const tl = getTimeline();
        const tracks = tracksOfKind(tl, 'audio');
        let idx = a.track != null ? Math.max(0, Number(a.track) - 1) : tracks.findIndex((tr) => !Object.values(tl.clips).some((c) => c.trackId === tr.id && c.start < start + len && clipEnd(c) > start));
        if (idx < 0) idx = tracks.length;
        A.insertMedia(ids, start, { audioIndex: idx, insert: !!a.insert });
      } else A.insertMedia(ids, at ?? timelineDuration(getTimeline()), { videoIndex: Math.max(0, (Number(a.track) || 1) - 1), insert: !!a.insert });
      const made = newClipIds(before);
      return made.length ? `Added clips: ${made.join(', ')}.` : 'Nothing was added (unsupported media?).';
    },
  },

  add_text: {
    run: async (a) => {
      const text = String(a.text ?? '').trim();
      if (!text) fail('text is empty');
      const { width: W, height: H } = getProject().settings;
      await seekTo(optFrame(a.start, 'start') ?? playback().frame);
      const size = Number(a.size) || Math.round(Math.min(W, H) * 0.075);
      const y = a.position === 'top' ? -Math.round(H * 0.32) : a.position === 'bottom' ? Math.round(H * 0.3) : 0;
      const anim = (str(a.animation) ?? 'fade') as ClipAnimType;
      const before = new Set(Object.keys(getTimeline().clips));
      A.insertLayers(
        t('undo.addText'),
        [
          {
            kind: 'text',
            name: text.split('\n')[0],
            text: { text, fontSize: size, fontWeight: 700, ...(a.color ? { color: String(a.color) } : {}), ...(a.background ? { background: String(a.background), backgroundPadding: Math.round(size * 0.3), backgroundRadius: Math.round(size * 0.2) } : {}) },
            props: { y },
            anim: anim === 'none' ? undefined : { in: anim, out: anim === 'typewriter' || anim === 'words' ? 'fade' : anim },
          },
        ],
        Number(a.duration) || 3,
      );
      return `Added text clip ${newClipIds(before).join(', ')}.`;
    },
  },

  add_lower_third: {
    run: async (a) => {
      await seekTo(optFrame(a.start, 'start') ?? playback().frame);
      const before = new Set(Object.keys(getTimeline().clips));
      addLowerThird((str(a.style) as LowerThirdId) ?? 'modern', String(a.name ?? ''), String(a.role ?? ''));
      return `Added lower third: ${newClipIds(before).join(', ')}.`;
    },
  },

  auto_subtitles: {
    run: async (a, ctx) => {
      const c = a.clip_id ? clipOrFail(a.clip_id) : speechClip();
      if (!c) fail('There is no clip with sound on the timeline.');
      useAutoStore.getState().set({ subKaraoke: a.karaoke !== false });
      const n = await withProgress(
        ctx,
        (report) => useAutoStore.subscribe((s) => s.busy[c!.id] && report(s.busy[c!.id].progress, s.subStage ?? 'subtitles')),
        () => autoSubtitles(c!.id),
      );
      if (!n) fail('No subtitles were created (no speech recognised, or the speech model could not be loaded).');
      return `Created ${n} subtitles on a subtitle track.`;
    },
  },

  punch_zooms: {
    run: async (a) => {
      const n = await punchZooms({ strength: Number(a.strength) || 0.12, smooth: !!a.smooth, faces: a.faces !== false });
      if (!n) fail('No zooms set. The speech needs a transcript (call transcribe) and a picture.');
      return `Set ${n} zooms.`;
    },
  },

  clear_punch_zooms: { run: () => `Removed zooms from ${clearPunchZooms()} clip(s).` },

  fit_music: {
    run: async (a) => {
      const c = musicClip(a.clip_id);
      if (!(await fitMusicToVideo(c.id))) fail('The music could not be fitted (speed changed, reversed, or no picture after the music start).');
      return 'The music now ends exactly with the video.';
    },
  },

  sync_to_beats: {
    run: async (a) => {
      const m = musicClip(a.music_clip_id);
      const media = m.mediaId ? getProject().media[m.mediaId] : null;
      if (!media?.beats) await detectBeats(m.id);
      const tl = getTimeline();
      const mg = new Set(groupOf(tl, m).map((x) => x.id));
      const ids = arr(a.clip_ids).length ? arr(a.clip_ids) : Object.values(tl.clips).filter((c) => !mg.has(c.id) && tl.tracks.find((x) => x.id === c.trackId)?.kind === 'video').map((c) => c.id);
      const n = syncToBeats(m.id, ids, Math.max(1, Math.round(Number(a.every) || 2)));
      if (!n) fail('Nothing arranged (no beat found or no picture clips).');
      return `Arranged ${n} clip(s) on the beat.`;
    },
  },

  auto_duck: {
    run: async (a) => {
      const m = musicClip(a.music_clip_id);
      const n = await autoDuck(m.id, Number(a.duck_db) || -12);
      return n ? `The music is lowered in ${n} speech passage(s).` : 'No speech found to duck under.';
    },
  },

  first_cut: {
    run: async (a) => {
      const vis = arr(a.media_ids).length ? arr(a.media_ids) : visualMedia().map((m) => m.id);
      if (!vis.length) fail('Import some videos or images first.');
      const musicId = a.music_id != null ? String(a.music_id) : (musicMedia()[0]?.id ?? null);
      const length = (a.length ? (a.length === 'music' ? 'music' : Number(a.length)) : musicId ? 'music' : 30) as CutLength;
      const n = await firstCut({ mediaIds: vis, musicId: musicId || null, length: length === 'music' && !musicId ? 30 : length, pace: a.pace === 'calm' ? 'calm' : 'lively', mode: a.append ? 'append' : 'replace' });
      if (!n) fail('No first cut was made.');
      return `First cut with ${n} clips. Duration now ${sec(timelineDuration(getTimeline()))} s.`;
    },
  },

  add_marker: {
    run: (a) => {
      const f = optFrame(a.at, 'at') ?? playback().frame;
      const name = String(a.name ?? '');
      useProjectStore.getState().commitTimeline(t('undo.marker'), (tl) => ({ ...tl, markers: [...tl.markers, { id: uid('mk'), frame: f, name, color: MARKER_COLORS[0], note: '' }].sort((x, y) => x.frame - y.frame) }));
      return `Marker at ${sec(f)} s.`;
    },
  },

  set_project: {
    run: (a) => {
      if (a.name) A.renameProject(String(a.name));
      const patch: { width?: number; height?: number; fps?: number } = {};
      const even = (x: number) => Math.max(2, Math.round(x / 2) * 2);
      if (a.width) patch.width = even(Number(a.width));
      if (a.height) patch.height = even(Number(a.height));
      if (a.fps) patch.fps = Number(a.fps);
      if (Object.keys(patch).length) A.updateSettings(patch);
      const s = getProject().settings;
      return `Project "${getProject().name}": ${s.width}x${s.height}, ${s.fps} fps.`;
    },
  },

  new_project: {
    run: async (a) => {
      const f = a.format === 'vertical' ? { width: 1080, height: 1920 } : a.format === 'square' ? { width: 1080, height: 1080 } : a.format === 'wide' ? { width: 1920, height: 1080 } : undefined;
      await newProject(str(a.name), f);
      ui().set({ home: false });
      return `New project "${getProject().name}" (${getProject().settings.width}x${getProject().settings.height}).`;
    },
  },

  seek: {
    run: async (a) => {
      await seekTo(frame(a.at, 'at'));
      return `Playhead at ${sec(playback().frame)} s.`;
    },
  },

  screenshot: {
    readOnly: true,
    run: async (a) => {
      if (a.at != null) await seekTo(frame(a.at, 'at'));
      const { width: W, height: H } = getProject().settings;
      const k = Math.min(1, 1024 / Math.max(W, H));
      const c = document.createElement('canvas');
      c.width = Math.max(2, Math.round(W * k));
      c.height = Math.max(2, Math.round(H * k));
      if (!(await engine.grab(c))) fail('The preview could not be captured (is the editor visible?).');
      const data = c.toDataURL('image/jpeg', 0.82).split(',')[1];
      return [
        { type: 'image', data, mimeType: 'image/jpeg' },
        { type: 'text', text: `Frame at ${sec(playback().frame)} s (${W}x${H}).` },
      ];
    },
  },

  undo: {
    run: (a) => {
      const st = useProjectStore.getState();
      const n = Math.max(1, Math.round(Number(a.steps) || 1));
      const done: string[] = [];
      for (let i = 0; i < n && useProjectStore.getState().past.length; i++) {
        done.push(useProjectStore.getState().past[useProjectStore.getState().past.length - 1].label);
        st.undo();
      }
      return done.length ? `Undone: ${done.join(', ')}.` : 'Nothing to undo.';
    },
  },

  redo: {
    run: (a) => {
      const st = useProjectStore.getState();
      const n = Math.max(1, Math.round(Number(a.steps) || 1));
      const done: string[] = [];
      for (let i = 0; i < n && useProjectStore.getState().future.length; i++) {
        done.push(useProjectStore.getState().future[0].label);
        st.redo();
      }
      return done.length ? `Redone: ${done.join(', ')}.` : 'Nothing to redo.';
    },
  },

  import_files: {
    run: async (a, ctx) => {
      const list = Array.isArray(a.files) ? (a.files as { xfer: number; name: string }[]) : [];
      const files = list.map((f) => ctx.files.get(f.xfer)).filter((f): f is File => !!f);
      list.forEach((f) => ctx.files.delete(f.xfer));
      if (!files.length) fail('No file arrived.');
      const items = await A.importFiles(files.map((file) => ({ file })));
      const ok = items.filter((m) => m.status !== 'unsupported');
      if (a.add_to_timeline && ok.length) A.appendMedia(ok.map((m) => m.id));
      const errs = arr(a.errors);
      return (
        (items.length ? `Imported: ${items.map((m) => `${m.name} → ${m.id}${m.status === 'unsupported' ? ' (unsupported format)' : ''}`).join(', ')}.` : 'Nothing imported.') +
        (errs.length ? ` Failed: ${errs.join('; ')}.` : '') +
        (a.add_to_timeline && ok.length ? ' Appended to the timeline.' : '')
      );
    },
  },

  export_video: { run: exportVideo },
};

/** Für die Anzeige: verständlicher Name des laufenden Werkzeugs */
export function toolLabel(name: string): string {
  const key = `claude.tool.${name}`;
  const s = t(key as Parameters<typeof t>[0]);
  return s === key ? name : s;
}

