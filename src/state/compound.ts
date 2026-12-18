/**
 * Verschachtelte Sequenzen (Compound Clips): mehrere Clips zu einem Clip
 * zusammenfassen, öffnen/bearbeiten und wieder auflösen.
 */
import { makeClip, makeTimeline, makeTrack, uid } from '../core/defaults';
import { applyTrim, clipEnd, expandSelection, mainTimelineId, timelineDuration, tracksOfKind } from '../core/timelineOps';
import type { Clip, ID, Timeline, TrackKind } from '../core/types';
import { t } from '../i18n';
import { playback } from './playbackStore';
import { getProject, getTimeline, useProjectStore } from './projectStore';
import { toast } from './toastStore';
import { ui } from './uiStore';
import { engine } from '../engine/playbackEngine';

const store = () => useProjectStore.getState();


function withTracks(tl: Timeline, kind: TrackKind, count: number): Timeline {
  let tracks = tl.tracks;
  let list = tracks.filter((x) => x.kind === kind);
  while (list.length < count) {
    const nt = makeTrack(kind, list.length + 1);
    tracks = kind === 'video' ? [...tracks.filter((x) => x.kind === 'video'), nt, ...tracks.filter((x) => x.kind === 'audio')] : [...tracks, nt];
    list = tracks.filter((x) => x.kind === kind);
  }
  return { ...tl, tracks };
}

/** Auswahl → neue Sequenz; ersetzt die Clips durch einen (verknüpften) Compound-Clip */
export function nestSelection() {
  const tl = getTimeline();
  const ids = [...expandSelection(tl, ui().selection, true)].filter((id) => tl.clips[id]);
  if (!ids.length) {
    toast(t('nest.empty'), 'warn');
    return;
  }
  const p = getProject();
  const fps = p.settings.fps;
  const clips = ids.map((id) => tl.clips[id]);
  const start0 = Math.min(...clips.map((c) => c.start));
  const end = Math.max(...clips.map(clipEnd));
  const vids = tracksOfKind(tl, 'video');
  const auds = tracksOfKind(tl, 'audio');
  const kindOf = (c: Clip) => (vids.some((x) => x.id === c.trackId) ? 'video' : 'audio');
  const idxOf = (c: Clip) => (kindOf(c) === 'video' ? vids : auds).findIndex((x) => x.id === c.trackId);

  const count = Object.values(p.timelines).filter((x) => x.nested).length;
  let nested: Timeline = { ...makeTimeline(`${t('nest.name')} ${count + 1}`), nested: true };
  // gleiche Spuranzahl wie benutzt (min. 1 je Art)
  const usedV = Math.max(1, ...clips.filter((c) => kindOf(c) === 'video').map((c) => idxOf(c) + 1));
  const usedA = Math.max(1, ...clips.filter((c) => kindOf(c) === 'audio').map((c) => idxOf(c) + 1));
  nested = withTracks(nested, 'video', usedV);
  nested = withTracks(nested, 'audio', usedA);
  const nv = tracksOfKind(nested, 'video');
  const na = tracksOfKind(nested, 'audio');
  const nclips: Record<ID, Clip> = {};
  for (const c of clips) {
    const k = kindOf(c);
    const nc = { ...c, id: uid('c'), start: c.start - start0, trackId: (k === 'video' ? nv : na)[idxOf(c)].id };
    nclips[nc.id] = nc;
  }
  nested = { ...nested, clips: nclips };

  const hasV = clips.some((c) => kindOf(c) === 'video');
  const hasA = clips.some((c) => kindOf(c) === 'audio');
  const linkId = hasV && hasA ? uid('l') : null;
  const base = { start: start0, duration: end - start0, kind: 'compound' as const, name: nested.name, timelineId: nested.id, sourceIn: 0, sourceDuration: (end - start0) / fps, linkId };
  const minIdx = (k: TrackKind) => Math.min(...clips.filter((c) => kindOf(c) === k).map(idxOf));
  const parentClips: Clip[] = [];
  if (hasV) parentClips.push(makeClip({ ...base, trackId: vids[minIdx('video')].id }));
  if (hasA) parentClips.push(makeClip({ ...base, trackId: auds[minIdx('audio')].id }));

  store().commit(t('undo.nest'), (pr) => {
    const ptl = pr.timelines[pr.activeTimelineId];
    const rest = { ...ptl.clips };
    ids.forEach((id) => delete rest[id]);
    parentClips.forEach((c) => (rest[c.id] = c));
    return { ...pr, mainTimelineId: mainTimelineId(pr), timelines: { ...pr.timelines, [nested.id]: nested, [ptl.id]: { ...ptl, clips: rest } } };
  });
  ui().select(parentClips.map((c) => c.id));
  toast(t('nest.created', { name: nested.name }), 'info');
}

/** Sequenz eines Compound-Clips öffnen (Doppelklick) */
export function openCompound(clipId: ID) {
  const p = getProject();
  const tl = getTimeline();
  const c = tl.clips[clipId];
  if (!c || c.kind !== 'compound' || !c.timelineId || !p.timelines[c.timelineId]) return;
  const fps = p.settings.fps;
  const rel = Math.min(Math.max(0, playback().frame - c.start), c.duration - 1);
  const nestedFrame = Math.max(0, Math.round(c.sourceIn * fps + rel * c.speed));
  ui().set({ timelineStack: [...ui().timelineStack, { timelineId: tl.id, frame: playback().frame }], selection: [] });
  navigate(c.timelineId, nestedFrame);
}

/** Zurück zur übergeordneten Timeline */
export function closeCompound(levels = 1) {
  const stack = ui().timelineStack;
  if (!stack.length) return;
  const target = stack[Math.max(0, stack.length - levels)];
  const leaving = getProject().activeTimelineId;
  ui().set({ timelineStack: stack.slice(0, Math.max(0, stack.length - levels)), selection: [] });
  navigate(target.timelineId, target.frame);
  refreshCompoundDurations(leaving);
}

function navigate(timelineId: ID, frame: number) {
  const s = store();
  const p = s.project;
  if (!p.timelines[timelineId]) return;
  // Navigation ist kein Undo-Schritt
  useProjectStore.setState({ project: { ...p, mainTimelineId: mainTimelineId(p), activeTimelineId: timelineId }, revision: s.revision + 1 });
  engine.seek(frame);
}

/** Nach Bearbeitung einer Sequenz: Quelllänge der Compound-Clips aktualisieren */
function refreshCompoundDurations(timelineId: ID) {
  const p = getProject();
  const ntl = p.timelines[timelineId];
  if (!ntl) return;
  const dur = timelineDuration(ntl) / p.settings.fps;
  let changed = false;
  const timelines = { ...p.timelines };
  for (const id in timelines) {
    const tl = timelines[id];
    let clips: Record<ID, Clip> | null = null;
    for (const cid in tl.clips) {
      const c = tl.clips[cid];
      if (c.kind === 'compound' && c.timelineId === timelineId && c.sourceDuration !== dur) {
        clips ??= { ...tl.clips };
        clips[cid] = { ...c, sourceDuration: dur };
      }
    }
    if (clips) {
      timelines[id] = { ...tl, clips };
      changed = true;
    }
  }
  if (changed) useProjectStore.setState({ project: { ...p, timelines } });
}

/** Compound-Clip wieder in einzelne Clips auflösen */
export function unnestClip(clipId: ID) {
  const tl = getTimeline();
  const p = getProject();
  const c = tl.clips[clipId];
  if (!c || c.kind !== 'compound' || !c.timelineId) return;
  const ntl = p.timelines[c.timelineId];
  if (!ntl) return;
  if (c.speed !== 1 || c.reverse || c.freeze) {
    toast(t('nest.unnestSpeed'), 'warn');
    return;
  }
  const fps = p.settings.fps;
  const group = [...expandSelection(tl, [clipId], true)].map((id) => tl.clips[id]).filter((x) => x.kind === 'compound' && x.timelineId === c.timelineId);
  const off = Math.round(c.sourceIn * fps);
  const winEnd = off + c.duration;
  store().commit(t('undo.unnest'), (pr) => {
    let ptl = pr.timelines[pr.activeTimelineId];
    const clips = { ...ptl.clips };
    group.forEach((g) => delete clips[g.id]);
    ptl = { ...ptl, clips };
    const pv = tracksOfKind(ptl, 'video'),
      pa = tracksOfKind(ptl, 'audio');
    const nv = tracksOfKind(ntl, 'video'),
      na = tracksOfKind(ntl, 'audio');
    const baseV = Math.max(0, pv.findIndex((x) => group.some((g) => g.trackId === x.id)));
    const baseA = Math.max(0, pa.findIndex((x) => group.some((g) => g.trackId === x.id)));
    const vKind = group.some((g) => pv.some((x) => x.id === g.trackId));
    const aKind = group.some((g) => pa.some((x) => x.id === g.trackId));
    ptl = withTracks(ptl, 'video', baseV + nv.length);
    ptl = withTracks(ptl, 'audio', baseA + na.length);
    const tv = tracksOfKind(ptl, 'video'),
      ta = tracksOfKind(ptl, 'audio');
    const out = { ...ptl.clips };
    for (const n of Object.values(ntl.clips)) {
      const iv = nv.findIndex((x) => x.id === n.trackId);
      const ia = na.findIndex((x) => x.id === n.trackId);
      if ((iv >= 0 && !vKind) || (ia >= 0 && !aKind)) continue;
      const a = Math.max(n.start, off),
        b = Math.min(clipEnd(n), winEnd);
      if (b <= a) continue;
      let nc: Clip = { ...n, id: uid('c') };
      if (a > n.start) nc = applyTrim(nc, 'left', a - n.start, fps);
      if (b < clipEnd(n)) nc = applyTrim(nc, 'right', b - clipEnd(n), fps);
      nc = { ...nc, start: c.start + (a - off), trackId: iv >= 0 ? tv[baseV + iv].id : ta[baseA + ia].id };
      out[nc.id] = nc;
    }
    return { ...pr, timelines: { ...pr.timelines, [ptl.id]: { ...ptl, clips: out } } };
  });
}
