/** Phase 13: Sprung-Zooms beim Sprechen und Musik an die Videolänge anpassen */
import { create } from 'zustand';
import { uid } from '../core/defaults';
import { faceAt, zoomOffset } from '../core/faceFocus';
import type { FacePoint } from '../core/reframe';
import { fitMusic } from '../core/musicFit';
import { zoomFactor, zoomPlan } from '../core/punchZoom';
import { clipEnd } from '../core/timelineOps';
import type { Clip, ID, Keyframe } from '../core/types';
import { t } from '../i18n';
import { placeClips } from './actions';
import { groupOf } from './autoEdit';
import { detectMediaBeats } from './beats';
import { getProject, getTimeline, useProjectStore } from './projectStore';
import { timelineWords } from './textCut';
import { toast } from './toastStore';
import { clipFaces } from './vision';

export interface PunchOpts {
  /** 0.08 = leicht, 0.15 = deutlich */
  strength: number;
  /** weich hineingleiten statt harter Sprung */
  smooth: boolean;
  /** auf das Gesicht zoomen statt zur Bildmitte (Standard: ja) */
  faces?: boolean;
}

/** Fortschritt der Gesichtssuche für die Oberfläche (null = nichts läuft) */
export const punchBusy = create<{ progress: number | null }>(() => ({ progress: null }));

/**
 * Zooms an Satzanfängen auf die Bildclips der gesprochenen Clips legen. Mit faces wird auf das Gesicht
 * gezoomt (es bleibt an seiner Stelle im Bild); Clips, die schon Positions-Keyframes haben, und Clips
 * ohne erkanntes Gesicht zoomen zur Mitte. Liefert die Anzahl der Zooms.
 */
export async function punchZooms(o: PunchOpts): Promise<number> {
  const p = getProject();
  const tl0 = getTimeline();
  const fps = p.settings.fps;
  const { width: W, height: H } = p.settings;
  const segs = timelineWords(tl0, p).filter((s) => s.words.length);
  if (!segs.length) {
    toast(t('pz.noWords'), 'warn');
    return 0;
  }
  const videoTracks = new Set(tl0.tracks.filter((x) => x.kind === 'video').map((x) => x.id));
  // Wörter je Bildclip sammeln (über alle verknüpften Tonclips)
  const plans: { clip: Clip; words: { text: string; f0: number; f1: number }[]; faces: FacePoint[] | null }[] = [];
  for (const s of segs) {
    for (const v of groupOf(tl0, s.clip).filter((x) => videoTracks.has(x.trackId) && x.kind === 'media')) {
      let e = plans.find((x) => x.clip.id === v.id);
      if (!e) plans.push((e = { clip: v, words: [], faces: null }));
      e.words.push(...s.words);
    }
  }
  if (!plans.length) {
    toast(t('pz.noVideo'), 'warn');
    return 0;
  }
  // Gesichter suchen (nur Clips ohne eigene Positions-Keyframes)
  let faceClips = 0;
  if (o.faces !== false) {
    const todo = plans.filter((x) => !x.clip.keyframes.x?.length && !x.clip.keyframes.y?.length);
    punchBusy.setState({ progress: 0 });
    try {
      for (let i = 0; i < todo.length; i++) {
        todo[i].faces = await clipFaces(todo[i].clip, (pr) => punchBusy.setState({ progress: (i + pr) / todo.length }));
        if (todo[i].faces?.length) faceClips++;
      }
    } finally {
      punchBusy.setState({ progress: null });
    }
  }
  const glide = Math.max(2, Math.round(0.22 * fps));
  let count = 0;
  useProjectStore.getState().commitTimeline(t('undo.punch'), (tl) => {
    const clips = { ...tl.clips };
    for (const { clip, words, faces } of plans) {
      const c = clips[clip.id];
      if (!c) continue;
      words.sort((a, b) => a.f0 - b.f0);
      const plan = zoomPlan(words, fps);
      const end = clipEnd(c);
      // Stufenwechsel innerhalb des Clips: [Bild relativ, Zoomfaktor]
      const before = [...plan].reverse().find((x) => x.frame <= c.start);
      const steps: { rel: number; z: number }[] = [{ rel: 0, z: zoomFactor(before?.level ?? 0, o.strength) }];
      for (const z of plan) {
        if (z.frame <= c.start || z.frame >= end - 2) continue;
        const f = zoomFactor(z.level, o.strength);
        if (Math.abs(f - steps[steps.length - 1].z) < 1e-6) continue;
        steps.push({ rel: z.frame - c.start, z: f });
      }
      const changes = steps.length - 1;
      const build = (valueAt: (st: { rel: number; z: number }) => number): Keyframe[] => {
        const out: Keyframe[] = [{ frame: 0, value: valueAt(steps[0]), easing: 'hold' }];
        for (let i = 1; i < steps.length; i++) {
          const v = valueAt(steps[i]);
          const prev = out[out.length - 1].value;
          if (o.smooth) {
            const a = Math.max(out[out.length - 1].frame + 1, steps[i].rel - Math.floor(glide / 2));
            out.push({ frame: a, value: prev, easing: 'easeInOut' }, { frame: a + glide, value: v, easing: 'hold' });
          } else out.push({ frame: steps[i].rel, value: v, easing: 'hold' });
        }
        return out;
      };
      const kx = build((st) => c.props.scaleX * st.z);
      const ky = build((st) => c.props.scaleY * st.z);
      if (!changes && kx[0].value === c.props.scaleX) continue;
      count += changes;
      const kf: Clip['keyframes'] = { ...c.keyframes, scaleX: kx, scaleY: ky };
      const m = c.mediaId ? p.media[c.mediaId] : undefined;
      if (faces?.length && m?.width && m.height) {
        const fit = Math.min(W / m.width, H / m.height);
        const sw = m.width * fit * c.props.scaleX;
        const sh = m.height * fit * c.props.scaleY;
        const face = (rel: number) => faceAt(faces, c.sourceIn + (rel * c.speed) / fps) ?? { u: 0.5, v: 0.5 };
        kf.x = build((st) => Math.round(zoomOffset(face(st.rel).u, c.props.x, sw, st.z, W)));
        kf.y = build((st) => Math.round(zoomOffset(face(st.rel).v, c.props.y, sh, st.z, H)));
      }
      clips[c.id] = { ...c, keyframes: kf };
    }
    return { ...tl, clips };
  });
  toast(count ? t(faceClips ? 'pz.doneFaces' : 'pz.done', { n: count }) : t('pz.none'));
  return count;
}

/** Zooms wieder entfernen (Skalierungs-Keyframes der Bildclips mit Ton, dazu die Positionen der Gesichts-Zooms) */
export function clearPunchZooms(): number {
  const p = getProject();
  const tl0 = getTimeline();
  const videoTracks = new Set(tl0.tracks.filter((x) => x.kind === 'video').map((x) => x.id));
  const ids = new Set<ID>();
  for (const s of timelineWords(tl0, p)) for (const v of groupOf(tl0, s.clip)) if (videoTracks.has(v.trackId) && (v.keyframes.scaleX || v.keyframes.scaleY)) ids.add(v.id);
  if (!ids.size) return 0;
  useProjectStore.getState().commitTimeline(t('undo.punchClear'), (tl) => {
    const clips = { ...tl.clips };
    for (const id of ids) {
      const c = clips[id];
      if (!c) continue;
      const kf = { ...c.keyframes };
      // Positionen gehören zum Zoom, wenn sie genau auf den Zoom-Bildern liegen
      const zf = new Set((kf.scaleX ?? []).map((k) => k.frame));
      for (const a of ['x', 'y'] as const) if (kf[a]?.length && kf[a]!.every((k) => zf.has(k.frame))) delete kf[a];
      delete kf.scaleX;
      delete kf.scaleY;
      clips[id] = { ...c, keyframes: kf };
    }
    return { ...tl, clips };
  });
  return ids.size;
}

/** Ende des Bildes (letzter Bildclip) in Frames */
export function videoEnd(): number {
  const tl = getTimeline();
  const vt = new Set(tl.tracks.filter((x) => x.kind === 'video').map((x) => x.id));
  let e = 0;
  for (const c of Object.values(tl.clips)) if (vt.has(c.trackId)) e = Math.max(e, clipEnd(c));
  return e;
}

/** Musikclip so kürzen oder verlängern, dass er mit dem Bild endet (im Takt) */
export async function fitMusicToVideo(clipId: ID): Promise<boolean> {
  const p0 = getProject();
  const fps = p0.settings.fps;
  const c = getTimeline().clips[clipId];
  const m = c?.mediaId ? p0.media[c.mediaId] : undefined;
  if (!c || !m) return false;
  if (c.speed !== 1 || c.reverse || c.freeze) {
    toast(t('mf.speed'), 'warn');
    return false;
  }
  const end = videoEnd();
  const target = end - c.start;
  if (target <= fps) {
    toast(t('mf.noVideo'), 'warn');
    return false;
  }
  const beats = m.beats ?? (await detectMediaBeats(m.id));
  const period = beats ? 60 / beats.bpm : 0.5;
  const fit = fitMusic(beats && beats.confidence >= 0.05 ? beats.times : [], period, c.sourceIn, m.duration, target / fps);
  const cur = getTimeline().clips[clipId];
  if (!cur) return false;
  const fadeEnd = fit.trimmedEnd ? Math.min(Math.round(1.5 * fps), Math.floor(target / 3)) : cur.fadeOut;
  const out: Clip[] = [];
  let cum = 0;
  fit.segments.forEach(([a, b], i) => {
    const f0 = Math.round(cum * fps);
    cum += b - a;
    const f1 = i === fit.segments.length - 1 ? target : Math.round(cum * fps);
    if (f1 - f0 < 1) return;
    const last = i === fit.segments.length - 1;
    out.push({
      ...cur,
      id: i === 0 ? cur.id : uid('c'),
      linkId: null,
      start: cur.start + f0,
      duration: f1 - f0,
      sourceIn: a,
      // Übergänge im Takt: ganz kurz weich, damit nichts knackt
      fadeIn: i === 0 ? cur.fadeIn : 1,
      fadeOut: last ? fadeEnd : 2,
      keyframes: {},
    });
  });
  useProjectStore.getState().commitTimeline(t('undo.musicFit'), (tl) => {
    const clips = { ...tl.clips };
    delete clips[clipId];
    return placeClips({ ...tl, clips }, out, false);
  });
  const how = target / fps < m.duration - c.sourceIn - 0.3 ? 'short' : 'long';
  toast(t(fit.onBeat ? (how === 'short' ? 'mf.doneShort' : 'mf.doneLong') : 'mf.doneSimple', { s: (target / fps).toFixed(1) }));
  return true;
}
