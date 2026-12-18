/** Zustand der FFmpeg-Umwandlungen (getrennt, damit das Hauptbundle FFmpeg nicht lädt) */
import { create } from 'zustand';
import type { ID } from '../core/types';

export interface TranscodeState {
  /** Kern wird geladen */
  loading: boolean;
  jobs: Record<ID, { progress: number; error?: string }>;
  set: (p: Partial<TranscodeState>) => void;
}
export const useTranscodeStore = create<TranscodeState>((set) => ({ loading: false, jobs: {}, set: (p) => set(p) }));
