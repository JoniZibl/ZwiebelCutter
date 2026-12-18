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
  addedAt: number;
  favorite?: boolean;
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
}

export type TransitionType = 'dissolve' | 'fadeBlack' | 'fadeWhite' | 'wipe' | 'slide' | 'push' | 'zoom';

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
  /** Haupt-Timeline (wird exportiert). Fehlt bei alten Projekten → activeTimelineId */
  mainTimelineId?: ID;
  createdAt: number;
  modifiedAt: number;
}
