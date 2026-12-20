import type { PerfProfile } from '../engine/perf';
import type { UiSize } from '../ui/scale';
export type ThemeId = 'zwiebel' | 'graphit';
/** UI-Zustand (nicht Teil des Projekts, nicht Teil von Undo) – wird in localStorage gesichert */
import { safeStorage } from '../platform/host';
import { create } from 'zustand';
import type { ID } from '../core/types';

export type Page = 'media' | 'cut' | 'edit' | 'effects' | 'color' | 'audio' | 'export';
export type Tool = 'select' | 'trim' | 'blade';
export type PreviewQuality = 1 | 0.5 | 0.25 | 0.125;
/** Handy: geöffnetes Fenster (Bottom-Sheet bzw. Seitenleiste im Querformat) */
export type MobileSheet = 'menu' | 'media' | 'titles' | 'audio' | 'effects' | 'transitions' | 'inspector' | 'color' | 'mixer' | 'export' | 'subtitles' | 'script' | 'library';
export type LayoutPref = 'auto' | 'desktop' | 'mobile';
export type LeftTab = 'media' | 'library' | 'effects' | 'transitions' | 'titles' | 'audio' | 'favorites' | 'script';

interface UiState {
  lang: 'de' | 'en';
  mode: 'easy' | 'pro';
  page: Page;
  tool: Tool;
  snapping: boolean;
  linkedSelection: boolean;
  selection: ID[];
  selectedMarker: ID | null;
  /** Pixel pro Frame in der Timeline */
  zoom: number;
  previewQuality: PreviewQuality;
  autoQuality: boolean;
  /** Vorschau nutzt Proxy-Dateien (falls vorhanden); Export immer Originale */
  useProxies: boolean;
  showSafeAreas: boolean;
  showGrid: boolean;
  /** Schichten-Ansicht in 3D (nicht gespeichert) */
  layers3d: boolean;
  /** Vorschau läuft in einem eigenen Fenster (nicht gespeichert) */
  previewWindow: boolean;
  showTransparency: boolean;
  showSourceMonitor: boolean;
  panels: { left: boolean; right: boolean; timeline: boolean };
  sizes: { left: number; right: number; timeline: number };
  /** Oberflächengröße (Skalierung aller Bedienelemente) */
  uiSize: UiSize;
  /** Farbthema */
  theme: ThemeId;
  /** Vorher/Nachher-Teilung im Viewer (0 = aus, sonst Position 0..1) */
  compare: number;
  /** Farbe: bearbeitete Node (0 = erste) */
  colorNode: number;
  /** Medien für den Mehrkamera-Dialog */
  mcMedia: string[];
  /** Viewer zeigt alle Kamerawinkel */
  multicamView: boolean;
  /** Leistungsprofil (Dekoder, Vorausdekodierung, Zwischenspeicher) */
  perfProfile: PerfProfile;
  /** Qualifier-Maske einer Node im Viewer zeigen */
  qualView: { clipId: string; node: number } | null;
  /** Pipette: Klick in den Viewer liefert die Farbe (0..1) */
  colorPick: ((r: number, g: number, b: number) => void) | null;
  leftTab: LeftTab;
  mediaView: 'grid' | 'list';
  mediaSort: 'name' | 'date' | 'duration' | 'type';
  currentFolder: ID | null;
  sourceMediaId: ID | null;
  dialog: null | 'project' | 'settings' | 'shortcuts' | 'about' | 'collab' | 'join' | 'multicam' | 'performance' | 'templates' | 'palette' | 'firstCut' | 'claude' | 'legal' | 'feedback' | 'cloud';
  legalTab: 'privacy' | 'licenses' | 'imprint';
  feedbackKind: 'bug' | 'idea';
  /** Fokus-Modus: nur Vorschau und Timeline */
  focusMode: boolean;
  /** Überfliegen: Vorschau folgt der Maus über der Timeline */
  skimming: boolean;
  /** Ton beim Scrubben (Ziehen über Lineal/Playhead) */
  scrubAudio: boolean;
  /** Leise Klänge bei Aktionen */
  uiSounds: boolean;
  /** Handy: beim Antippen Vollbild */
  autoFullscreen: boolean;
  /** Startbildschirm sichtbar */
  home: boolean;
  /** Startbildschirm beim Öffnen zeigen */
  homeOnStart: boolean;
  /** Medium, dessen Format beim ersten Einfügen angeboten wird */
  matchMediaId: ID | null;
  /** Navigationspfad in verschachtelte Sequenzen (übergeordnete Timelines) */
  timelineStack: { timelineId: ID; frame: number }[];

  /** Oberfläche: automatisch (nach Gerät), Desktop oder Handy */
  layoutPref: LayoutPref;
  mobileSheet: MobileSheet | null;
  /** Abschnitt (Titel), der beim Öffnen aufgeklappt und angezeigt wird */
  focusSection: string | null;

  set: (p: Partial<UiState>) => void;
  select: (ids: ID[]) => void;
}

const PERSIST_KEYS = ['lang', 'mode', 'snapping', 'linkedSelection', 'previewQuality', 'autoQuality', 'useProxies', 'panels', 'sizes', 'uiSize', 'theme', 'mediaView', 'mediaSort', 'showSafeAreas', 'showSourceMonitor', 'perfProfile', 'layoutPref', 'skimming', 'homeOnStart', 'scrubAudio', 'uiSounds', 'autoFullscreen'] as const;

function loadPersisted(): Partial<UiState> {
  try {
    const o = JSON.parse(safeStorage.get('zc.ui') || '{}') as Partial<UiState>;
    // Ältere Versionen ohne skalierbare Oberfläche: Panelgrößen neu setzen
    if (!o.uiSize) delete o.sizes;
    return o;
  } catch {
    return {};
  }
}

export const useUiStore = create<UiState>((set) => ({
  lang: 'de',
  mode: 'pro',
  page: 'edit',
  tool: 'select',
  snapping: true,
  linkedSelection: true,
  selection: [],
  selectedMarker: null,
  zoom: 4,
  previewQuality: 0.5,
  autoQuality: true,
  useProxies: true,
  showSafeAreas: false,
  showGrid: false,
  layers3d: false,
  previewWindow: false,
  showTransparency: false,
  showSourceMonitor: false,
  panels: { left: true, right: true, timeline: true },
  sizes: { left: 300, right: 330, timeline: 330 },
  uiSize: 'auto',
  compare: 0,
  colorNode: 0,
  mcMedia: [],
  multicamView: false,
  perfProfile: 'auto',
  qualView: null,
  colorPick: null,
  theme: 'zwiebel',
  leftTab: 'media',
  mediaView: 'grid',
  mediaSort: 'date',
  currentFolder: null,
  sourceMediaId: null,
  dialog: null,
  legalTab: 'privacy',
  feedbackKind: 'bug',
  focusMode: false,
  skimming: true,
  scrubAudio: true,
  uiSounds: true,
  autoFullscreen: true,
  home: false,
  homeOnStart: true,
  matchMediaId: null,
  timelineStack: [],
  layoutPref: 'auto',
  mobileSheet: null,
  focusSection: null,
  ...loadPersisted(),
  set: (p) => set(p),
  select: (ids) => set({ selection: ids }),
}));

let saveTimer = 0;
useUiStore.subscribe((s) => {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    const o: Record<string, unknown> = {};
    for (const k of PERSIST_KEYS) o[k] = s[k];
    safeStorage.set('zc.ui', JSON.stringify(o));
  }, 300);
});

export const ui = () => useUiStore.getState();
