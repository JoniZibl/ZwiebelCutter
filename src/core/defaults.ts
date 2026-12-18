import type { Clip, ClipProps, Project, TextStyle, Timeline, Track, TrackKind } from './types';

let counter = 0;
/** Kurze, kollisionsarme IDs (Zeit + Zufall + Zähler) */
export function uid(prefix = ''): string {
  counter = (counter + 1) % 1679616;
  return prefix + Date.now().toString(36) + Math.floor(Math.random() * 1e9).toString(36) + counter.toString(36);
}

export const DEFAULT_PROPS: ClipProps = {
  x: 0,
  y: 0,
  scaleX: 1,
  scaleY: 1,
  rotation: 0,
  anchorX: 0,
  anchorY: 0,
  opacity: 1,
  cropL: 0,
  cropR: 0,
  cropT: 0,
  cropB: 0,
  volume: 1,
  pan: 0,
  exposure: 0,
  contrast: 1,
  saturation: 1,
  temperature: 0,
  tint: 0,
  blur: 0,
  vignette: 0,
  sharpen: 0,
  glow: 0,
  grain: 0,
  pixelate: 0,
  aberration: 0,
  lens: 0,
  shadow: 0,
  shadowDist: 14,
  shadowBlur: 16,
  motionBlur: 0,
};

export const DEFAULT_TEXT: TextStyle = {
  text: 'Titel',
  fontFamily: 'Inter, system-ui, sans-serif',
  fontSize: 96,
  fontWeight: 700,
  italic: false,
  color: '#ffffff',
  align: 'center',
  letterSpacing: 0,
  lineHeight: 1.2,
  strokeColor: '#000000',
  strokeWidth: 0,
  shadowColor: 'rgba(0,0,0,0.6)',
  shadowBlur: 0,
  shadowOffsetX: 0,
  shadowOffsetY: 0,
  background: '',
  backgroundPadding: 24,
};

export function makeTrack(kind: TrackKind, index: number): Track {
  return {
    id: uid('t'),
    kind,
    name: (kind === 'video' ? 'V' : 'A') + index,
    height: kind === 'video' ? 56 : 48,
    locked: false,
    muted: false,
    solo: false,
    volume: 1,
    pan: 0,
  };
}

export function makeClip(partial: Partial<Clip> & Pick<Clip, 'trackId' | 'start' | 'duration'>): Clip {
  return {
    id: uid('c'),
    kind: 'media',
    mediaId: null,
    name: '',
    sourceIn: 0,
    speed: 1,
    reverse: false,
    freeze: false,
    linkId: null,
    groupId: null,
    enabled: true,
    flipH: false,
    flipV: false,
    blendMode: 'normal',
    fadeIn: 0,
    fadeOut: 0,
    props: { ...DEFAULT_PROPS },
    keyframes: {},
    transitionIn: null,
    transitionOut: null,
    ...partial,
  };
}

export function makeTimeline(name = 'Timeline 1'): Timeline {
  return {
    id: uid('tl'),
    name,
    tracks: [makeTrack('video', 1), makeTrack('video', 2), makeTrack('audio', 1), makeTrack('audio', 2)],
    clips: {},
    markers: [],
    inPoint: null,
    outPoint: null,
  };
}

export function makeProject(name = 'Unbenanntes Projekt'): Project {
  const tl = makeTimeline();
  const now = Date.now();
  return {
    version: 1,
    id: uid('p'),
    name,
    settings: {
      width: 1920,
      height: 1080,
      fps: 30,
      sampleRate: 48000,
      background: '#000000',
    },
    media: {},
    folders: {},
    timelines: { [tl.id]: tl },
    activeTimelineId: tl.id,
    createdAt: now,
    modifiedAt: now,
  };
}

export const MARKER_COLORS = ['#ecb655', '#e5484d', '#8cc29a', '#d0559b', '#8a66b8', '#4fb3a9'];
