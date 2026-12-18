/** Mehrkamera-Clips erstellen (Synchronisation per Ton oder Anfang) und Winkel schneiden */
import { makeClip, makeTimeline, makeTrack, uid } from '../core/defaults';
import { correlate, findMulticamClip, onsetEnvelope } from '../core/multicam';
import { bladeAt, mainTimelineId, timelineDuration } from '../core/timelineOps';
import type { Clip, ID, MediaItem, MulticamAngle, Timeline, Track } from '../core/types';
import { t } from '../i18n';
import { mediaSources } from '../media/registry';
import { getWaveform, onWaveform, PEAKS_PER_SEC, requestWaveform, type Waveform } from '../media/waveform';
import { placeClips } from './actions';
import { playback } from './playbackStore';
import { getProject, getTimeline, useProjectStore } from './projectStore';
import { toast } from './toastStore';
import { ui } from './uiStore';

const store = () => useProjectStore.getState();

/** Wartet, bis die Ton-Hüllkurve eines Mediums vollständig ist */
export function waveformOf(m: MediaItem, timeoutMs = 120000): Promise<Waveform | null> {
  const ready = () => {
    const w = getWaveform(m.id);
    return w?.complete ? w : null;
  };
  const now = ready();
  if (now) return Promise.resolve(now);
  if (!m.hasAudio || !mediaSources.has(m.id)) return Promise.resolve(null);
  return new Promise((res) => {
    const to = setTimeout(() => (off(), res(null)), timeoutMs);
    const off = onWaveform((id) => {
      if (id !== m.id) return;
      const w = ready();
      if (w) {
        clearTimeout(to);
        off();
        res(w);
      }
    });
    requestWaveform(m);
  });
}

export type SyncMode = 'audio' | 'start';

/**
 * Versatz jedes Mediums in Sekunden relativ zum ersten (Aufnahmebeginn).
 * Liefert zusätzlich, für welche Winkel der Ton-Abgleich unsicher war.
 */
export async function syncOffsets(items: MediaItem[], mode: SyncMode): Promise<{ offsets: number[]; unsure: string[] }> {
  const offsets = items.map(() => 0);
  const unsure: string[] = [];
  if (mode === 'start' || items.length < 2) return { offsets, unsure };
  const waves = await Promise.all(items.map((m) => waveformOf(m)));
  const ref = waves.findIndex(Boolean);
  if (ref < 0) return { offsets, unsure: items.map((m) => m.name) };
  const envRef = onsetEnvelope(waves[ref]!.peaks);
  for (let i = 0; i < items.length; i++) {
    if (i === ref) continue;
    const w = waves[i];
    if (!w) {
      unsure.push(items[i].name);
      continue;
    }
    const { lag, score } = correlate(envRef, onsetEnvelope(w.peaks));
    // lag: Ereignis bei ref[k] liegt bei i[k − lag] → i begann lag Abtastwerte später
    offsets[i] = offsets[ref] + lag / PEAKS_PER_SEC;
    if (score < 0.2) unsure.push(items[i].name);
  }
  return { offsets, unsure };
}

/** Mehrkamera-Sequenz aus Medien erstellen und als Clip an der Abspielposition einfügen */
export async function createMulticam(mediaIds: ID[], mode: SyncMode): Promise<ID | null> {
  const p = getProject();
  const items = mediaIds.map((id) => p.media[id]).filter((m): m is MediaItem => !!m && m.hasVideo && m.status === 'ok');
  if (items.length < 2) {
    toast(t('mc.needTwo'), 'warn');
    return null;
  }
  const fps = p.settings.fps;
  const { offsets, unsure } = await syncOffsets(items, mode);
  const min = Math.min(...offsets);
  const count = Object.values(p.timelines).filter((x) => x.multicam).length;
  const base = makeTimeline(`${t('mc.name')} ${count + 1}`);
  const vTracks: Track[] = [],
    aTracks: Track[] = [];
  const angles: MulticamAngle[] = [];
  const clips: Record<ID, Clip> = {};
  items.forEach((m, i) => {
    const vt = { ...makeTrack('video', i + 1), name: `${i + 1}` };
    vTracks.push(vt);
    let at: Track | null = null;
    if (m.hasAudio) {
      at = { ...makeTrack('audio', aTracks.length + 1), name: `${i + 1}` };
      aTracks.push(at);
    }
    angles.push({ name: m.name.replace(/\.[^.]+$/, ''), video: vt.id, audio: at?.id ?? null });
    const start = Math.round((offsets[i] - min) * fps);
    const dur = Math.max(1, Math.floor(m.duration * fps));
    const linkId = at ? uid('l') : null;
    const v = makeClip({ trackId: vt.id, mediaId: m.id, name: m.name, start, duration: dur, linkId });
    clips[v.id] = v;
    if (at) {
      const a = makeClip({ trackId: at.id, mediaId: m.id, name: m.name, start, duration: dur, linkId });
      clips[a.id] = a;
    }
  });
  const mc: Timeline = { ...base, nested: true, tracks: [...vTracks, ...aTracks], clips, multicam: { angles } };
  const len = timelineDuration(mc);
  // Ton zunächst vom ersten Winkel mit Ton
  const audioAngle = Math.max(0, angles.findIndex((a) => a.audio));
  const at = playback().frame;
  let videoClip: ID | null = null;
  store().commit(t('undo.multicam'), (pr) => {
    const tl0 = pr.timelines[pr.activeTimelineId];
    const vt = tl0.tracks.find((x) => x.kind === 'video');
    const atr = tl0.tracks.find((x) => x.kind === 'audio');
    if (!vt) return pr;
    const linkId = atr && angles.some((a) => a.audio) ? uid('l') : null;
    const common = { start: Math.round(at), duration: len, kind: 'compound' as const, name: mc.name, timelineId: mc.id, sourceIn: 0, sourceDuration: len / fps, linkId, angle: 0, audioAngle };
    const parts: Clip[] = [makeClip({ ...common, trackId: vt.id })];
    if (linkId && atr) parts.push(makeClip({ ...common, trackId: atr.id }));
    videoClip = parts[0].id;
    const tl = placeClips(tl0, parts, false);
    return { ...pr, mainTimelineId: mainTimelineId(pr), timelines: { ...pr.timelines, [mc.id]: mc, [tl.id]: tl } };
  });
  if (unsure.length) toast(t('mc.unsure', { names: unsure.join(', ') }), 'warn');
  else toast(t('mc.created', { n: items.length }), 'info');
  if (videoClip) ui().select([videoClip]);
  return videoClip;
}

/** Mehrkamera-Clip unter der Abspielposition (bevorzugt ausgewählt, sonst oberste Videospur) */
export function multicamClipAt(frame: number, tl = getTimeline()): Clip | null {
  return findMulticamClip(getProject(), tl, frame, ui().selection);
}

/** Auf einen Winkel schneiden: an der Abspielposition teilen und den rechten Teil umstellen */
export function switchAngle(angle: number, frame = Math.round(playback().frame)) {
  const tl = getTimeline();
  const c = multicamClipAt(frame, tl);
  if (!c) return false;
  const mc = getProject().timelines[c.timelineId!]?.multicam;
  if (!mc || angle < 0 || angle >= mc.angles.length) return false;
  if ((c.angle ?? 0) === angle) return true;
  const fps = getProject().settings.fps;
  const group = Object.values(tl.clips).filter((x) => x.id === c.id || (c.linkId && x.linkId === c.linkId));
  store().commitTimeline(t('undo.angle', { n: angle + 1 }), (tl0) => {
    let next = tl0;
    let targets = group.map((g) => g.id);
    if (frame > c.start) {
      const r = bladeAt(tl0, frame, fps, targets);
      next = r.tl;
      targets = r.created;
    }
    const clips = { ...next.clips };
    for (const id of targets) if (clips[id]) clips[id] = { ...clips[id], angle };
    return { ...next, clips };
  });
  // Auswahl auf den neuen Abschnitt legen, damit weitere Schnitte denselben Clip treffen
  const after = multicamClipAt(frame, getTimeline());
  if (after) ui().select([after.id]);
  return true;
}

/** Tonwinkel eines Mehrkamera-Clips (−1 = folgt dem Bild) */
export function setAudioAngle(ids: ID[], audioAngle: number) {
  const tl = getTimeline();
  const all = new Set<ID>();
  for (const id of ids) {
    const c = tl.clips[id];
    if (!c) continue;
    all.add(id);
    if (c.linkId) Object.values(tl.clips).forEach((x) => x.linkId === c.linkId && all.add(x.id));
  }
  store().commitTimeline(t('undo.audioAngle'), (tl0) => {
    const clips = { ...tl0.clips };
    for (const id of all) if (clips[id]?.kind === 'compound') clips[id] = { ...clips[id], audioAngle };
    return { ...tl0, clips };
  });
}
