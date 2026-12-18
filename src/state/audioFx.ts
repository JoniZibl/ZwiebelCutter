/** Aktionen für Audio-Effekte (Spur/Master) und Lautheits-Normalisierung */
import { AudioSampleSink } from 'mediabunny';
import { defaultAudioFx } from '../core/audioFx';
import { dbToGain } from '../core/time';
import { LoudnessMeter, normalizeGainDb } from '../core/loudness';
import type { AudioFx, ID, Project } from '../core/types';
import { t } from '../i18n';
import { mediaSources } from '../media/registry';
import { updateClips } from './actions';
import { useProjectStore } from './projectStore';
import { toast } from './toastStore';

/** Effektkette einer Spur oder des Masters ('master') ändern */
export function updateAudioFx(target: ID | 'master', fn: (fx: AudioFx) => AudioFx, live = false) {
  const st = useProjectStore.getState();
  const apply = (p: Project): Project => {
    if (target === 'master') return { ...p, masterFx: fn(p.masterFx ?? defaultAudioFx()) };
    const tl = p.timelines[p.activeTimelineId];
    return {
      ...p,
      timelines: {
        ...p.timelines,
        [tl.id]: {
          ...tl,
          tracks: tl.tracks.map((x) => (x.id === target ? { ...x, fx: fn(x.fx ?? defaultAudioFx()) } : x)),
        },
      },
    };
  };
  if (live) st.live(apply);
  else st.commit(t('undo.audioFx'), apply);
}

/** Effekte einer Spur auf andere Spuren übertragen */
export function copyAudioFx(src: AudioFx | undefined, targets: ID[]) {
  useProjectStore.getState().commitTimeline(t('undo.audioFx'), (tl) => ({
    ...tl,
    tracks: tl.tracks.map((x) => (targets.includes(x.id) ? { ...x, fx: src ? structuredClone(src) : undefined } : x)),
  }));
}

export const LOUDNESS_TARGETS = [
  { value: -14, label: '−14 LUFS · YouTube / Spotify' },
  { value: -16, label: '−16 LUFS · Podcast / Apple' },
  { value: -23, label: '−23 LUFS · EBU R128 (TV)' },
];

/** Misst die integrierte Lautheit und den Spitzenpegel des Quellbereichs eines Clips */
async function measureClip(project: Project, clipId: ID): Promise<{ lufs: number; peak: number } | null> {
  const tl = project.timelines[project.activeTimelineId];
  const c = tl.clips[clipId];
  if (!c?.mediaId || !project.media[c.mediaId]?.hasAudio) return null;
  const track = await mediaSources.audioTrack(c.mediaId);
  if (!track) return null;
  const sr = await track.getSampleRate();
  const meter = new LoudnessMeter(sr);
  const fps = project.settings.fps;
  const a = c.sourceIn,
    b = c.sourceIn + (c.duration * c.speed) / fps;
  const sink = new AudioSampleSink(track);
  let l = new Float32Array(0),
    r = new Float32Array(0);
  for await (const s of sink.samples(a, b)) {
    const n = s.numberOfFrames;
    if (l.length < n) {
      l = new Float32Array(n);
      r = new Float32Array(n);
    }
    // Ränder auf den Clipbereich begrenzen
    const skip = Math.max(0, Math.round((a - s.timestamp) * sr));
    const end = Math.min(n, Math.round((b - s.timestamp) * sr));
    s.copyTo(l, { planeIndex: 0, format: 'f32-planar' });
    if (s.numberOfChannels > 1) s.copyTo(r, { planeIndex: 1, format: 'f32-planar' });
    else r.set(l.subarray(0, n));
    s.close();
    if (end > skip) meter.push(l.subarray(skip, end), r.subarray(skip, end), end - skip);
  }
  return { lufs: meter.integrated(), peak: meter.peak };
}

/**
 * Normalisiert die Lautstärke der Clips auf `target` LUFS (integriert),
 * begrenzt so, dass der Spitzenpegel −1 dBFS nicht übersteigt.
 */
export async function normalizeClips(ids: ID[], target = -14) {
  const project = useProjectStore.getState().project;
  toast(t('norm.analyzing'));
  const gains = new Map<ID, number>();
  let skipped = 0;
  for (const id of ids) {
    try {
      const m = await measureClip(project, id);
      const g = m ? normalizeGainDb(m.lufs, m.peak, target, -1) : null;
      if (g == null) skipped++;
      else gains.set(id, Math.max(-60, Math.min(24, g)));
    } catch (e) {
      console.warn('Lautheitsmessung fehlgeschlagen', e);
      skipped++;
    }
  }
  if (gains.size) {
    updateClips([...gains.keys()], t('undo.normalize'), (c) => (gains.has(c.id) ? { ...c, props: { ...c.props, volume: dbToGain(gains.get(c.id)!) } } : c));
    const first = [...gains.values()][0];
    toast(
      t('norm.done', {
        n: gains.size,
        target,
        gain: (first >= 0 ? '+' : '') + first.toFixed(1),
      }),
    );
  }
  if (skipped) toast(t('norm.skipped', { n: skipped }), 'warn');
}
