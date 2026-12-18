/**
 * Wiedergabezustand. `frame` wird von der Engine während der Wiedergabe pro
 * gerendertem Bild aktualisiert. React-Komponenten sollten nur selektiv
 * abonnieren (z. B. Timecode-Anzeige); Canvas-Renderer nutzen `subscribe`.
 */
import { create } from 'zustand';

interface PlaybackState {
  frame: number;
  playing: boolean;
  /** Wiedergaberate (J/K/L): negativ = rückwärts */
  rate: number;
  /** gemessene Wiedergabe-FPS */
  measuredFps: number;
  droppedFrames: number;
  /** effektive Vorschauqualität (bei Auto-Qualität ggf. reduziert) */
  effectiveQuality: number;
  set: (p: Partial<PlaybackState>) => void;
}

export const usePlaybackStore = create<PlaybackState>((set) => ({
  frame: 0,
  playing: false,
  rate: 0,
  measuredFps: 0,
  droppedFrames: 0,
  effectiveQuality: 0.5,
  set: (p) => set(p),
}));

export const playback = () => usePlaybackStore.getState();
