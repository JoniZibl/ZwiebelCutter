/**
 * Projekt-Datenmodell von ZwiebelCutter.
 *
 * Grundsätze:
 * - Das Modell ist rein serialisierbar (JSON) und enthält niemals Mediendaten.
 *   Mediendateien werden über `MediaItem.id` im MediaRegistry referenziert.
 * - Positionen auf der Timeline werden in ganzen Frames der Projekt-Framerate
 *   gespeichert (framegenau). Quellpositionen (sourceIn) in Sekunden, da die
 *   Framerate der Quelle von der Projekt-Framerate abweichen kann.
 * - Alle Änderungen erfolgen immutabel, damit Undo/Redo über Snapshots mit
 *   Structural Sharing billig ist.
 */

export type ID = string;

export type MediaKind = 'video' | 'audio' | 'image';
export type MediaStatus = 'ok' | 'missing' | 'unsupported' | 'loading';

export interface MediaItem {
  id: ID;
  name: string;
  kind: MediaKind;
  folderId: ID | null;
  /** Dateigröße in Bytes – zusammen mit Name und lastModified als Fingerabdruck für Relinking */
  size: number;
  lastModified: number;
  mime: string;
  /** Dauer in Sekunden (Bilder: 0 = unbegrenzt) */
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasVideo: boolean;
  hasAudio: boolean;
  videoCodec: string | null;
  audioCodec: string | null;
  sampleRate: number;
  channels: number;
  status: MediaStatus;
  /** Fehlermeldung bei status = unsupported */
  error?: string;
  /** Masken-Video (Hintergrund entfernen) für dieses Medium – im Media Pool ausgeblendet */
  matteFor?: ID;
  /** erkannter Takt (Quellsekunden) */
  beats?: { bpm: number; times: number[]; confidence: number };
  /** Wortgenaue Abschrift des Tons (Quellsekunden) für das Schneiden über Text */
  transcript?: { words: [text: string, start: number, end: number][]; lang: string | null; model: string };
  /** Mit FFmpeg.wasm umgewandelt (ursprüngliche Codecs) */
  converted?: { from: string; at: number };
  addedAt: number;
  favorite?: boolean;
  /** Bewegungsanalyse für die Stabilisierung */
  motion?: MotionData;
}

/** Ergebnis der Bewegungsanalyse eines Videos */
export interface MotionData {
  /** analysierter Bereich der Quelle in Sekunden */
  t0: number;
  t1: number;
  /** base64 Float32: je Bild Zeit, dx, dy, da, ds */
  data: string;
}

/** Stabilisierung eines Clips */
export interface Matte {
  enabled: boolean;
  /** Medium mit dem Masken-Video */
  mediaId: ID;
  /** Quellzeit, bei der das Masken-Video beginnt (Sekunden) */
  offset: number;
  /** Schwelle 0..1 */
  threshold: number;
  /** weiche Kante 0..0.5 */
  feather: number;
  /** umkehren: Person entfernen, Hintergrund behalten */
  invert: boolean;
}

export interface Stabilization {
  enabled: boolean;
  /** 'smooth' = Bewegung glätten, 'lock' = wie auf dem Stativ */
  mode: 'smooth' | 'lock';
  /** Glättung 0..1 */
  smooth: number;
  /** Vergrößerung gegen Ränder (0 = automatisch) */
  zoom: number;
}

export interface Folder {
  id: ID;
  name: string;
  parentId: ID | null;
}

export type TrackKind = 'video' | 'audio';

export interface Track {
  id: ID;
  kind: TrackKind;
  name: string;
  /** Spurhöhe in CSS-Pixeln */
  height: number;
  locked: boolean;
  /** Audio: stumm / Video: ausgeblendet */
  muted: boolean;
  solo: boolean;
  /** Spur-Lautstärke (linear, 1 = 0 dB) */
  volume: number;
  /** Panorama -1..1 */
  pan: number;
  /** Videospur enthält Untertitel (SRT-Import/-Export) */
  subtitle?: boolean;
  /** Audio-Effektkette der Spur (vor dem Fader) */
  fx?: AudioFx;
  /** Spurgruppe 1–4: Sperren, Stumm/Ausblenden, Solo und Lautstärke wirken auf alle Spuren der Gruppe */
  group?: number;
}

export type EqBandType = 'highpass' | 'lowshelf' | 'peak' | 'highshelf' | 'lowpass';
export interface EqBand {
  type: EqBandType;
  on: boolean;
  /** Hz */
  freq: number;
  /** dB (Shelf/Peak) */
  gain: number;
  q: number;
}
/** Effektkette: Gate → EQ → Kompressor → Limiter */
export interface AudioFx {
  eq: { enabled: boolean; bands: EqBand[] };
  gate: {
    enabled: boolean;
    threshold: number;
    range: number;
    attack: number;
    hold: number;
    release: number;
  };
  comp: {
    enabled: boolean;
    threshold: number;
    ratio: number;
    knee: number;
    attack: number;
    release: number;
    makeup: number;
  };
  limiter: { enabled: boolean; ceiling: number; release: number };
}

/** compound = verschachtelte Sequenz (verweist auf eine eigene Timeline) */
export type ClipKind = 'media' | 'text' | 'solid' | 'compound' | 'shape';
export type BlendMode = 'normal' | 'add' | 'screen' | 'multiply';

/** Animierbare numerische Clip-Eigenschaften */
export interface ClipProps {
  x: number; // Position in Projektpixeln relativ zur Bildmitte
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number; // Grad
  anchorX: number; // Ankerpunkt relativ zur Clipmitte (Pixel)
  anchorY: number;
  opacity: number; // 0..1
  cropL: number; // 0..1 Anteil der Quelle
  cropR: number;
  cropT: number;
  cropB: number;
  volume: number; // linear, 1 = 0 dB
  pan: number;
  // Farbe (Basis-Korrektur, GPU-Shader)
  exposure: number; // Blendenstufen
  contrast: number; // 1 = neutral
  saturation: number; // 1 = neutral
  temperature: number; // -1..1
  tint: number; // -1..1
  // Effekte (Basis)
  blur: number; // Pixel
  vignette: number; // 0..1
  // Effekte (Phase 4) – fehlen bei alten Projekten, propsAt ergänzt Standardwerte
  sharpen: number; // 0..2
  glow: number; // 0..1
  grain: number; // 0..1
  pixelate: number; // Blockgröße in Projektpixeln (0 = aus)
  aberration: number; // Pixel
  lens: number; // -1..1 (Tonne/Kissen)
  shadow: number; // Deckkraft 0..1
  shadowDist: number; // Pixel
  shadowBlur: number; // Pixel
  motionBlur: number; // Verschlusswinkel als Anteil eines Frames 0..1
}

/** Farbrad: Farbverschiebung (r, g, b, je -1..1) und Hauptwert (m) */
export type Wheel = [number, number, number, number];

/** Kurvenpunkte [x, y] im Bereich 0..1, nach x sortiert */
export type CurvePoints = [number, number][];

/** Primäre Farbkorrektur (nicht animiert) */
export interface ColorGrade {
  lift: Wheel;
  gamma: Wheel;
  gain: Wheel;
  /** Kurven: Gesamt (m) und je Kanal */
  curves: { m: CurvePoints; r: CurvePoints; g: CurvePoints; b: CurvePoints };
  /** 3D-LUT (Projekt-LUT-ID) und Stärke */
  lutId: ID | null;
  lutMix: number;
  /** Node-Name (leer = Nummer) */
  name?: string;
  /** Node aktiv (Standard: an) */
  on?: boolean;
  /** Deckkraft der Node 0..1 (Standard 1) */
  mix?: number;
  /** Sättigung der Node 0..2 (Standard 1) */
  sat?: number;
  /** Farbbereich, auf den die Node wirkt */
  qual?: Qualifier | null;
  /** weitere Nodes, die nach dieser (der ersten) der Reihe nach wirken */
  nodes?: ColorGrade[];
}

/** HSL-Qualifier: begrenzt eine Korrektur auf einen Farbton-/Sättigungs-/Helligkeitsbereich */
export interface Qualifier {
  enabled: boolean;
  /** Farbton-Mitte in Grad 0..360 */
  hue: number;
  /** halbe Breite in Grad 0..180 (180 = alle Farbtöne) */
  hueWidth: number;
  sat: [number, number];
  lum: [number, number];
  /** weiche Kante 0..1 */
  soft: number;
  invert: boolean;
}

export interface ChromaKey {
  enabled: boolean;
  color: string;
  /** Toleranz 0..1 */
  similarity: number;
  /** weiche Kante 0..1 */
  smoothness: number;
  /** Farbüberstrahlung entfernen 0..1 */
  spill: number;
}

export interface Mask {
  enabled: boolean;
  shape: 'rect' | 'ellipse';
  /** Mitte und Größe relativ zur Ebene (0..1) */
  cx: number;
  cy: number;
  w: number;
  h: number;
  rotation: number;
  /** weiche Kante in Projektpixeln */
  feather: number;
  invert: boolean;
}

/** 3D-LUT aus einer .cube-Datei */
export interface Lut {
  id: ID;
  name: string;
  size: number;
  /** RGB-Werte (size³ · 3), 16 bit, base64 */
  data: string;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
}

export type AnimatableProp = keyof ClipProps;

export type Easing = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'hold' | 'bezier';

export interface Keyframe {
  /** Frame relativ zum Clipbeginn */
  frame: number;
  value: number;
  easing: Easing;
  /** Bezier-Kontrollpunkte (nur bei easing = bezier), normalisiert 0..1 */
  bezier?: [number, number, number, number];
}

export interface TextStyle {
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  italic: boolean;
  color: string;
  align: 'left' | 'center' | 'right';
  letterSpacing: number;
  lineHeight: number;
  strokeColor: string;
  strokeWidth: number;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  background: string; // '' = kein Hintergrund
  backgroundPadding: number;
  /** Eckenradius des Hintergrunds (px) */
  backgroundRadius?: number;
  /** Horizontaler Bezugspunkt des Textblocks: Mitte (Standard) oder linke/rechte Kante an der Position */
  originX?: 'center' | 'left' | 'right';
  /** Größe der Zeilen 2+ relativ zur ersten (z. B. Bauchbinde: Name groß, Funktion klein) */
  secondaryScale?: number;
  /** Farbe der Zeilen 2+ ('' = wie erste Zeile) */
  secondaryColor?: string;
  /** Karaoke: gesprochene Wörter einfärben. words[i] = [Beginn, Ende] des i-ten Wortes in Sekunden (Clip-Quellzeit) */
  karaoke?: { enabled: boolean; color: string; words: [number, number][] };
}

export type ShapeType = 'rect' | 'ellipse' | 'triangle' | 'line' | 'arrow' | 'star';

export interface ShapeStyle {
  type: ShapeType;
  /** Größe in Projektpixeln */
  width: number;
  height: number;
  fill: string; // '' = keine Füllung
  stroke: string;
  strokeWidth: number;
  /** Eckenradius (Rechteck) */
  radius: number;
}

/** Ein-/Ausblend-Animationen von Clips (Texte, Formen, Medien) */
export type ClipAnimType = 'none' | 'fade' | 'slideUp' | 'slideDown' | 'slideLeft' | 'slideRight' | 'pop' | 'zoom' | 'blur' | 'typewriter' | 'words';

export interface ClipAnim {
  in: ClipAnimType;
  out: ClipAnimType;
  /** Dauer in Frames */
  inDur: number;
  outDur: number;
}

export interface Clip {
  id: ID;
  trackId: ID;
  kind: ClipKind;
  mediaId: ID | null;
  name: string;
  /** Start auf der Timeline (Frames) */
  start: number;
  /** Länge auf der Timeline (Frames, >= 1) */
  duration: number;
  /** Quellposition in Sekunden, die bei `start` angezeigt wird */
  sourceIn: number;
  /** Wiedergabegeschwindigkeit (1 = normal) */
  speed: number;
  reverse: boolean;
  /** Tonhöhe bei Tempoänderung beibehalten (Standard: ja) */
  preservePitch?: boolean;
  /** Standbild: zeigt dauerhaft das Bild bei sourceIn */
  freeze: boolean;
  /** Verknüpfte Clips (z. B. Video + Ton derselben Datei) teilen sich eine linkId */
  linkId: ID | null;
  groupId: ID | null;
  enabled: boolean;
  flipH: boolean;
  flipV: boolean;
  blendMode: BlendMode;
  /** Audio-Blenden in Frames */
  fadeIn: number;
  fadeOut: number;
  props: ClipProps;
  keyframes: Partial<Record<AnimatableProp, Keyframe[]>>;
  text?: TextStyle;
  /** Farbe für Farbflächen (kind = solid) */
  solidColor?: string;
  /** Vorlagen-Platzhalter Nr. n (kind = solid): wird beim Einsetzen durch Material ersetzt */
  placeholder?: number;
  /** Verschachtelte Sequenz (kind = compound): Ziel-Timeline */
  timelineId?: ID;
  /** Länge des Quellmaterials in Sekunden (kind = compound: Länge der Sequenz) */
  sourceDuration?: number;
  /** Übergang am Clipanfang (Blende von darunterliegenden Ebenen bzw. Schwarz) */
  transitionIn?: { type: TransitionType; duration: number } | null;
  transitionOut?: { type: TransitionType; duration: number } | null;
  /** Ein-/Ausblend-Animation */
  anim?: ClipAnim | null;
  /** Form (kind = shape) */
  shape?: ShapeStyle;
  /** Farbkorrektur (Räder, Kurven, LUT) */
  grade?: ColorGrade | null;
  /** Chromakey (Greenscreen) */
  chroma?: ChromaKey | null;
  /** Maske */
  mask?: Mask | null;
  /** Bildstabilisierung */
  stab?: Stabilization | null;
  /** Hintergrund entfernen: Masken-Video (weiß = Person) */
  matte?: Matte;
  /** Mehrkamera-Clip: gezeigter Kamerawinkel (Index) */
  angle?: number;
  /** Mehrkamera-Clip: Ton von Winkel (Index); −1 = folgt dem Bild */
  audioAngle?: number;
}

export type TransitionType = 'dissolve' | 'fadeBlack' | 'fadeWhite' | 'wipe' | 'slide' | 'push' | 'zoom' | 'blur';

export interface Marker {
  id: ID;
  frame: number;
  name: string;
  color: string;
  note: string;
}

export interface Timeline {
  id: ID;
  name: string;
  /** Spuren: Videospuren in Compositing-Reihenfolge (V1 unten) gefolgt von Audiospuren */
  tracks: Track[];
  clips: Record<ID, Clip>;
  markers: Marker[];
  inPoint: number | null;
  outPoint: number | null;
  /** true = verschachtelte Sequenz (gehört zu einem Compound-Clip) */
  nested?: boolean;
  /** Mehrkamera-Sequenz: Kamerawinkel (je eine Video- und ggf. Tonspur) */
  multicam?: { angles: MulticamAngle[] };
}

export interface MulticamAngle {
  name: string;
  video: ID;
  audio: ID | null;
}

export interface ProjectSettings {
  width: number;
  height: number;
  fps: number;
  sampleRate: number;
  background: string;
}

export interface Project {
  version: 1;
  id: ID;
  name: string;
  settings: ProjectSettings;
  media: Record<ID, MediaItem>;
  folders: Record<ID, Folder>;
  timelines: Record<ID, Timeline>;
  activeTimelineId: ID;
  /** Importierte LUTs */
  luts?: Record<ID, Lut>;
  /** Effektkette der Summe (Master) */
  masterFx?: AudioFx;
  /** Haupt-Timeline (wird exportiert). Fehlt bei alten Projekten → activeTimelineId */
  mainTimelineId?: ID;
  createdAt: number;
  modifiedAt: number;
}
