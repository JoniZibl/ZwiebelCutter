/**
 * Ermittelt für einen Timeline-Frame die zu zeichnenden Ebenen inkl. Übergängen.
 * Wird identisch von Vorschau und Export verwendet (gleiches Ergebnis).
 */
import { karaokeChars } from '../core/karaoke';
import { angleView } from '../core/multicam';
import { animStateAt, applyAnim, revealCount } from '../core/clipAnim';
import { propsAt } from '../core/keyframes';
import { clipEnd, sourceTimeAt } from '../core/timelineOps';
import type { Clip, ClipProps, MediaItem, Project, Timeline, TransitionType } from '../core/types';

export interface LayerFx {
  /** Mischung zur Blendfarbe (0 = keine) */
  fadeAmount: number;
  fadeColor: [number, number, number];
  /** Wipe: sichtbarer Anteil von links (1 = voll, <1 = Wipe aktiv) */
  wipe: number;
  /** zusätzliche Verschiebung in Projektpixeln */
  offsetX: number;
  scaleMul: number;
  opacityMul: number;
  /** zusätzliche Unschärfe (Übergang „Weichzeichnen“) in Projektpixeln */
  blurAdd: number;
}

export interface Layer {
  clip: Clip;
  media: MediaItem | undefined;
  /** Quellzeit in Sekunden (für Video) */
  sourceTime: number;
  props: ClipProps;
  fx: LayerFx;
  /** stabiler Schlüssel für Dekoder-Wiederverwendung */
  key: string;
  /** Text: Anzahl sichtbarer Zeichen (Schreibmaschine / Wort für Wort) */
  visibleChars?: number;
  /** Karaoke: Anzahl gesprochener (hervorgehobener) Zeichen */
  highlightChars?: number;
}

const noFx = (): LayerFx => ({
  fadeAmount: 0,
  fadeColor: [0, 0, 0],
  wipe: 1,
  offsetX: 0,
  scaleMul: 1,
  opacityMul: 1,
  blurAdd: 0,
});

const smooth = (p: number) => p * p * (3 - 2 * p);

/** Sortierte Clips je Spur (gecacht pro Clips-Objekt) */
const trackCache = new WeakMap<Record<string, Clip>, Map<string, Clip[]>>();
export function clipsByTrack(tl: Timeline): Map<string, Clip[]> {
  let m = trackCache.get(tl.clips);
  if (m) return m;
  m = new Map();
  for (const t of tl.tracks) m.set(t.id, []);
  for (const id in tl.clips) {
    const c = tl.clips[id];
    m.get(c.trackId)?.push(c);
  }
  for (const list of m.values()) list.sort((a, b) => a.start - b.start);
  trackCache.set(tl.clips, m);
  return m;
}

/** Binäre Suche: Clip, der den Frame enthält */
export function findClipAt(list: Clip[], frame: number): number {
  let lo = 0,
    hi = list.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const c = list[mid];
    if (frame < c.start) hi = mid - 1;
    else if (frame >= clipEnd(c)) lo = mid + 1;
    else return mid;
  }
  return -1;
}

function applyTransition(type: TransitionType, p: number, isIncoming: boolean, fx: LayerFx, width: number) {
  const e = smooth(p);
  switch (type) {
    case 'dissolve':
      if (isIncoming) fx.opacityMul *= e;
      break;
    case 'fadeBlack':
    case 'fadeWhite': {
      const col: [number, number, number] = type === 'fadeBlack' ? [0, 0, 0] : [1, 1, 1];
      fx.fadeColor = col;
      if (isIncoming) {
        if (p < 0.5) fx.opacityMul = 0;
        else fx.fadeAmount = 1 - smooth((p - 0.5) * 2);
      } else {
        fx.fadeAmount = p < 0.5 ? smooth(p * 2) : 1;
      }
      break;
    }
    case 'wipe':
      if (isIncoming) fx.wipe = e;
      break;
    case 'slide':
      if (isIncoming) fx.offsetX = (1 - e) * width;
      break;
    case 'push':
      fx.offsetX = isIncoming ? (1 - e) * width : -e * width;
      break;
    case 'blur': {
      // beide Clips weichzeichnen, in der Mitte überblenden
      const b = (1 - Math.abs(p * 2 - 1)) * 40;
      fx.blurAdd += b;
      if (isIncoming) fx.opacityMul *= e;
      break;
    }
    case 'zoom':
      if (isIncoming) {
        fx.scaleMul = 0.6 + 0.4 * e;
        fx.opacityMul *= e;
      }
      break;
  }
}

/**
 * Ebenen für einen Frame in Compositing-Reihenfolge (unten → oben).
 * `frame` darf fraktional sein (z. B. bei Wiedergabe zwischen Frames).
 */
export function resolveLayers(project: Project, tl: Timeline, frame: number, keyPrefix = ''): Layer[] {
  const fps = project.settings.fps;
  const W = project.settings.width;
  const byTrack = clipsByTrack(tl);
  const layers: Layer[] = [];
  const f = Math.floor(frame);
  for (const track of tl.tracks) {
    if (track.kind !== 'video' || track.muted) continue;
    const list = byTrack.get(track.id)!;
    const idx = findClipAt(list, f);
    if (idx < 0) continue;
    const clip = list[idx];
    if (!clip.enabled) continue;
    const media = clip.mediaId ? project.media[clip.mediaId] : undefined;
    if (clip.kind === 'media' && (!media || !media.hasVideo)) continue;
    if (clip.kind === 'compound' && !clip.timelineId) continue;
    const rel = frame - clip.start;
    const fx = noFx();
    const tr = clip.transitionIn;
    if (tr && rel < tr.duration) {
      const p = rel / tr.duration;
      const prev = idx > 0 ? list[idx - 1] : null;
      const adjacent = !!prev && clipEnd(prev) === clip.start && prev.enabled;
      if (prev && adjacent) {
        // vorheriger Clip wird über seinen Out-Punkt hinaus verlängert (Handles)
        const pfx = noFx();
        applyTransition(tr.type, p, false, pfx, W);
        const pm = prev.mediaId ? project.media[prev.mediaId] : undefined;
        let st = sourceTimeAt(prev, frame, fps);
        if (pm && pm.kind === 'video') st = Math.min(st, Math.max(0, pm.duration - 1 / Math.max(1, pm.fps)));
        layers.push({
          clip: prev,
          media: pm,
          sourceTime: st,
          props: propsAt(prev, prev.duration - 1),
          fx: pfx,
          key: keyPrefix + prev.id + ':tail',
        });
        applyTransition(tr.type, p, true, fx, W);
      } else if (tr.type === 'fadeBlack' || tr.type === 'fadeWhite') {
        // ohne Vorgänger: aus Schwarz/Weiß einblenden
        fx.fadeColor = tr.type === 'fadeBlack' ? [0, 0, 0] : [1, 1, 1];
        fx.fadeAmount = 1 - smooth(p);
      } else {
        applyTransition(tr.type, p, true, fx, W);
      }
    }
    const to = clip.transitionOut;
    if (to && clip.duration - rel <= to.duration) {
      const p = 1 - (clip.duration - rel) / to.duration;
      if (to.type === 'fadeBlack' || to.type === 'fadeWhite') {
        fx.fadeColor = to.type === 'fadeBlack' ? [0, 0, 0] : [1, 1, 1];
        fx.fadeAmount = Math.max(fx.fadeAmount, smooth(p));
      } else fx.opacityMul *= 1 - smooth(p);
    }
    let props = propsAt(clip, rel);
    let visibleChars: number | undefined;
    const st = animStateAt(clip.anim, rel, clip.duration, W, project.settings.height);
    if (st) {
      props = applyAnim(props, st);
      if (st.revealMode && st.reveal < 1 && clip.kind === 'text' && clip.text) visibleChars = revealCount(clip.text.text, st.reveal, st.revealMode);
    }
    const k = clip.kind === 'text' ? clip.text?.karaoke : undefined;
    const highlightChars = k?.enabled && k.words.length ? karaokeChars(clip.text!.text, k.words, clip.sourceIn + (rel * clip.speed) / fps) : undefined;
    layers.push({
      clip,
      media,
      sourceTime: sourceTimeAt(clip, frame, fps),
      props,
      fx,
      key: keyPrefix + clip.id,
      visibleChars,
      highlightChars,
    });
  }
  return layers;
}

/** Aktive Audio-Clips einer Timeline (ohne Verschachtelung aufzulösen) */
export function audioClips(tl: Timeline): Clip[] {
  const solo = tl.tracks.some((t) => t.kind === 'audio' && t.solo);
  const ok = new Set(tl.tracks.filter((t) => t.kind === 'audio' && !t.muted && (!solo || t.solo)).map((t) => t.id));
  return Object.values(tl.clips).filter((c) => ok.has(c.trackId) && c.enabled && (c.kind === 'media' || c.kind === 'compound'));
}

/**
 * Hörbare Medien-Audioclips inkl. aufgelöster verschachtelter Sequenzen.
 * Clips aus Sequenzen werden auf die Spur des Compound-Clips abgebildet
 * (zeitlich beschnitten, Lautstärke multipliziert). Gleiche Liste für Vorschau und Export.
 */
const flatCache = new WeakMap<Timeline, WeakMap<Record<string, Timeline>, Clip[]>>();
export function flattenAudioClips(project: Project, tl: Timeline, depth = 0): Clip[] {
  let byTls = flatCache.get(tl);
  const hit = byTls?.get(project.timelines);
  if (hit) return hit;
  const fps = project.settings.fps;
  const out: Clip[] = [];
  for (const c of audioClips(tl)) {
    if (c.kind === 'media') {
      out.push(c);
      continue;
    }
    const src = c.timelineId ? project.timelines[c.timelineId] : undefined;
    const ntl = src?.multicam ? angleView(src, c.angle ?? 0, c.audioAngle ?? 0) : src;
    // Verschachtelte Sequenzen mit Tempo/Rückwärts/Standbild bleiben (noch) stumm
    if (!ntl || depth >= 4 || c.speed !== 1 || c.reverse || c.freeze) continue;
    const off = Math.round(c.sourceIn * fps);
    const winEnd = off + c.duration;
    for (const n of flattenAudioClips(project, ntl, depth + 1)) {
      const nEnd = clipEnd(n);
      const a = Math.max(n.start, off);
      const b = Math.min(nEnd, winEnd);
      if (b <= a) continue;
      const trimFront = a - n.start;
      const nTrack = ntl.tracks.find((t) => t.id === n.trackId);
      out.push({
        ...n,
        id: c.id + '/' + n.id,
        trackId: c.trackId,
        start: c.start + (a - off),
        duration: b - a,
        // rückwärts: hinten gekürzt → Quellbeginn verschiebt sich
        sourceIn: n.reverse ? n.sourceIn + ((nEnd - b) * n.speed) / fps : n.sourceIn + (trimFront * n.speed) / fps,
        fadeIn: trimFront > 0 ? 0 : n.fadeIn,
        fadeOut: b < nEnd ? 0 : n.fadeOut,
        props: {
          ...n.props,
          volume: n.props.volume * c.props.volume * (nTrack?.volume ?? 1),
        },
        keyframes: {},
      });
    }
  }
  if (!byTls) flatCache.set(tl, (byTls = new WeakMap()));
  byTls.set(project.timelines, out);
  return out;
}
