/** Phase 13: Sprung-Zooms beim Sprechen und Musik an die Videolänge anpassen */
import { uid } from '../core/defaults';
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

export interface PunchOpts {
  /** 0.08 = leicht, 0.15 = deutlich */
  strength: number;
  /** weich hineingleiten statt harter Sprung */
  smooth: boolean;
}

/** Zooms an Satzanfängen auf die Bildclips der gesprochenen Clips legen. Liefert die Anzahl der Zooms. */
export function punchZooms(o: PunchOpts): number {
  const p = getProject();
  const tl0 = getTimeline();
  const fps = p.settings.fps;
  const segs = timelineWords(tl0, p).filter((s) => s.words.length);
  if (!segs.length) {
    toast(t('pz.noWords'), 'warn');
    return 0;
  }
  const videoTracks = new Set(tl0.tracks.filter((x) => x.kind === 'video').map((x) => x.id));
  // Wörter je Bildclip sammeln (über alle verknüpften Tonclips)
  const plans: { clip: Clip; words: { text: string; f0: number; f1: number }[] }[] = [];
  for (const s of segs) {
    for (const v of groupOf(tl0, s.clip).filter((x) => videoTracks.has(x.trackId) && x.kind === 'media')) {
      let e = plans.find((x) => x.clip.id === v.id);
      if (!e) plans.push((e = { clip: v, words: [] }));
      e.words.push(...s.words);
    }
  }
  if (!plans.length) {
    toast(t('pz.noVideo'), 'warn');
    return 0;
  }
  const glide = Math.max(2, Math.round(0.22 * fps));
  let count = 0;
  useProjectStore.getState().commitTimeline(t('undo.punch'), (tl) => {
    const clips = { ...tl.clips };
    for (const { clip, words } of plans) {
      const c = clips[clip.id];
      if (!c) continue;
      words.sort((a, b) => a.f0 - b.f0);
      const plan = zoomPlan(words, fps);
      const end = clipEnd(c);
      let changes = 0;
      const keysFor = (base: number) => {
        changes = 0;
        const out: Keyframe[] = [];
        let prev = base;
        // Stufe, die am Clipanfang gilt
        const before = [...plan].reverse().find((x) => x.frame <= c.start);
        const v0 = base * zoomFactor(before?.level ?? 0, o.strength);
        out.push({ frame: 0, value: v0, easing: 'hold' });
        prev = v0;
        for (const z of plan) {
          if (z.frame <= c.start || z.frame >= end - 2) continue;
          const rel = z.frame - c.start;
          const v = base * zoomFactor(z.level, o.strength);
          if (Math.abs(v - prev) < 1e-6) continue;
          if (o.smooth) {
            const a = Math.max(out[out.length - 1].frame + 1, rel - Math.floor(glide / 2));
            out.push({ frame: a, value: prev, easing: 'easeInOut' }, { frame: a + glide, value: v, easing: 'hold' });
          } else out.push({ frame: rel, value: v, easing: 'hold' });
          prev = v;
          changes++;
        }
        return out;
      };
      const ky = keysFor(c.props.scaleY);
      const kx = keysFor(c.props.scaleX);
      if (!changes && kx[0].value === c.props.scaleX) continue;
      count += changes;
      clips[c.id] = { ...c, keyframes: { ...c.keyframes, scaleX: kx, scaleY: ky } };
    }
    return { ...tl, clips };
  });
  toast(count ? t('pz.done', { n: count }) : t('pz.none'));
  return count;
}

/** Zooms wieder entfernen (Skalierungs-Keyframes der Bildclips mit Ton) */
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
