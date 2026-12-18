/** Laufzeit-Verfügbarkeit von Mediendateien (nicht Teil des Projekts/Undo) */
import { create } from 'zustand';
import type { ID } from '../core/types';
import { onMediaAvailable, mediaSources } from '../media/registry';

interface MediaRuntime {
  version: number;
  importing: number;
  bump: () => void;
  set: (p: Partial<MediaRuntime>) => void;
}

export const useMediaRuntime = create<MediaRuntime>((set, get) => ({
  version: 0,
  importing: 0,
  bump: () => set({ version: get().version + 1 }),
  set: (p) => set(p),
}));

onMediaAvailable(() => useMediaRuntime.getState().bump());

export const isAvailable = (id: ID) => mediaSources.has(id);
export const useAvailable = (id: ID) => {
  useMediaRuntime((s) => s.version);
  return mediaSources.has(id);
};
