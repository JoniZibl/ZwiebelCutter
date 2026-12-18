/**
 * Projektvorlagen (Reels, Shorts, Story, Intro): fertiger Schnitt mit nummerierten Platzhaltern,
 * Texten, Animationen und Übergängen. Texte kommen von außen (Sprache der Oberfläche).
 */
import { DEFAULT_TEXT, makeClip, makeProject, makeTimeline, makeTrack } from './defaults';
import type { Clip, ClipAnimType, Project, TextStyle, TransitionType } from './types';

export type TemplateId = 'reelFast' | 'beforeAfter' | 'story' | 'talking' | 'ytIntro';
export const TEMPLATE_IDS: TemplateId[] = ['reelFast', 'beforeAfter', 'story', 'talking', 'ytIntro'];

export interface TemplateInfo {
  id: TemplateId;
  width: number;
  height: number;
  slots: number;
  seconds: number;
}

/** Texte einer Vorlage, Schlüssel → Text (z. B. hook, cta, before, after, title, sub, headline, slot) */
export type TemplateStrings = (key: string) => string;

const FPS = 30;
const PLACEHOLDER = '#2a2534';
const ACCENT = '#d0559b';

interface Spec {
  w: number;
  h: number;
  slots: { dur: number; trans?: TransitionType; transDur?: number }[];
  intro?: { dur: number; color: string };
  texts: { key: string; from: number; dur: number; y: number; size: number; anim?: ClipAnimType; style?: Partial<TextStyle> }[];
}

/** Zeiten in Sekunden; y relativ zur Höhe (−0.5 oben … 0.5 unten); size relativ zur kürzeren Seite */
const SPECS: Record<TemplateId, Spec> = {
  reelFast: {
    w: 1080,
    h: 1920,
    slots: Array.from({ length: 7 }, () => ({ dur: 1 })),
    texts: [
      { key: 'hook', from: 0, dur: 2, y: -0.3, size: 0.09, anim: 'pop', style: { background: '#000000b0', backgroundPadding: 28, backgroundRadius: 18 } },
      { key: 'cta', from: 6, dur: 1, y: 0.3, size: 0.07, anim: 'slideUp', style: { color: '#ffd23f' } },
    ],
  },
  beforeAfter: {
    w: 1080,
    h: 1920,
    slots: [{ dur: 3 }, { dur: 3, trans: 'wipe', transDur: 0.5 }],
    texts: [
      { key: 'before', from: 0, dur: 3, y: -0.38, size: 0.08, anim: 'fade', style: { background: '#000000a0', backgroundPadding: 22, backgroundRadius: 14 } },
      { key: 'after', from: 3, dur: 3, y: -0.38, size: 0.08, anim: 'fade', style: { background: ACCENT, backgroundPadding: 22, backgroundRadius: 14 } },
    ],
  },
  story: {
    w: 1080,
    h: 1920,
    intro: { dur: 2, color: ACCENT },
    slots: Array.from({ length: 4 }, (_, i) => ({ dur: 2.5, trans: i === 0 ? 'push' : 'dissolve', transDur: 0.4 })),
    texts: [
      { key: 'title', from: 0, dur: 2, y: -0.04, size: 0.11, anim: 'words' },
      { key: 'sub', from: 0.4, dur: 1.6, y: 0.06, size: 0.05, anim: 'fade', style: { fontWeight: 500 } },
      { key: 'caption', from: 2, dur: 10, y: 0.34, size: 0.055, anim: 'slideUp', style: { background: '#000000a0', backgroundPadding: 20, backgroundRadius: 14 } },
    ],
  },
  talking: {
    w: 1080,
    h: 1920,
    slots: [{ dur: 20 }],
    texts: [{ key: 'headline', from: 0, dur: 20, y: -0.36, size: 0.075, anim: 'pop', style: { background: '#ffffff', color: '#111111', backgroundPadding: 24, backgroundRadius: 16 } }],
  },
  ytIntro: {
    w: 1920,
    h: 1080,
    slots: [{ dur: 2 }, { dur: 2, trans: 'zoom', transDur: 0.4 }, { dur: 2, trans: 'zoom', transDur: 0.4 }],
    texts: [
      { key: 'title', from: 0.3, dur: 5.4, y: 0.28, size: 0.09, anim: 'slideUp', style: { background: '#000000a8', backgroundPadding: 26, backgroundRadius: 12 } },
    ],
  },
};

export function templateInfo(id: TemplateId): TemplateInfo {
  const s = SPECS[id];
  const seconds = (s.intro?.dur ?? 0) + s.slots.reduce((a, b) => a + b.dur, 0);
  return { id, width: s.w, height: s.h, slots: s.slots.length, seconds };
}

export function buildTemplateProject(id: TemplateId, name: string, str: TemplateStrings): Project {
  const s = SPECS[id];
  const p = makeProject(name);
  const tl = makeTimeline();
  const [v1, v2] = tl.tracks;
  const clips: Clip[] = [];
  let f = 0;
  const unit = Math.min(s.w, s.h);
  if (s.intro) {
    const d = Math.round(s.intro.dur * FPS);
    clips.push({ ...makeClip({ trackId: v1.id, kind: 'solid', name: str('intro'), start: 0, duration: d }), solidColor: s.intro.color });
    f = d;
  }
  s.slots.forEach((sl, i) => {
    const d = Math.round(sl.dur * FPS);
    const c = makeClip({ trackId: v1.id, kind: 'solid', name: `${str('slot')} ${i + 1}`, start: f, duration: d });
    clips.push({
      ...c,
      solidColor: PLACEHOLDER,
      placeholder: i + 1,
      transitionIn: sl.trans ? { type: sl.trans, duration: Math.round((sl.transDur ?? 0.4) * FPS) } : null,
    });
    f += d;
  });
  for (const tx of s.texts) {
    const start = Math.round(tx.from * FPS);
    const duration = Math.max(1, Math.min(f - start, Math.round(tx.dur * FPS)));
    const c = makeClip({ trackId: v2.id, kind: 'text', name: str(tx.key), start, duration });
    clips.push({
      ...c,
      text: { ...DEFAULT_TEXT, text: str(tx.key), fontSize: Math.round(unit * tx.size), fontWeight: 800, ...tx.style },
      props: { ...c.props, y: Math.round(tx.y * s.h) },
      anim: tx.anim ? { in: tx.anim, out: 'fade', inDur: Math.min(12, Math.floor(duration / 3)), outDur: Math.min(8, Math.floor(duration / 4)) } : null,
    });
  }
  // Texte nicht überlappend auf eigene Spuren legen
  const textTracks = [v2.id];
  const tracks = [...tl.tracks];
  const placed: Clip[] = [];
  for (const c of clips) {
    if (c.kind !== 'text') {
      placed.push(c);
      continue;
    }
    let ti = 0;
    while (placed.some((o) => o.trackId === textTracks[ti] && o.start < c.start + c.duration && c.start < o.start + o.duration)) {
      ti++;
      if (!textTracks[ti]) {
        const nt = makeTrack('video', 2 + ti);
        textTracks.push(nt.id);
        tracks.splice(tracks.findIndex((x) => x.kind === 'audio'), 0, nt);
      }
    }
    placed.push({ ...c, trackId: textTracks[ti] });
  }
  const timeline = { ...tl, tracks, clips: Object.fromEntries(placed.map((c) => [c.id, c])) };
  return {
    ...p,
    settings: { ...p.settings, width: s.w, height: s.h, fps: FPS },
    timelines: { [timeline.id]: timeline },
    activeTimelineId: timeline.id,
    mainTimelineId: timeline.id,
  } as Project;
}

/** Platzhalter in Reihenfolge */
export function placeholdersOf(clips: Record<string, Clip>): Clip[] {
  return Object.values(clips)
    .filter((c) => c.placeholder)
    .sort((a, b) => a.placeholder! - b.placeholder! || a.start - b.start);
}
