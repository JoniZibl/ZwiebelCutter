/**
 * Projekt-Store mit Undo/Redo über unveränderliche Snapshots.
 * Große Mediendaten liegen NIE hier, sondern im MediaRegistry.
 */
import { create } from 'zustand';
import { makeProject } from '../core/defaults';
import type { Project, Timeline } from '../core/types';

const MAX_HISTORY = 300;

/**
 * Während einer Live-Sitzung übernimmt die Zusammenarbeit Rückgängig/Wiederholen
 * (es werden nur eigene Änderungen zurückgenommen, nicht die der anderen).
 */
export interface UndoProvider {
  undo: () => void;
  redo: () => void;
}
let undoProvider: UndoProvider | null = null;
export function setUndoProvider(p: UndoProvider | null) {
  undoProvider = p;
}

interface HistoryEntry {
  project: Project;
  label: string;
}

interface ProjectState {
  project: Project;
  past: HistoryEntry[];
  future: HistoryEntry[];
  /** Zähler, der bei jeder Änderung steigt (für Autosave/Dirty-Erkennung) */
  revision: number;
  savedRevision: number;
  lastLabel: string;
  /** Snapshot zu Beginn einer Geste (z. B. Slider-Drag) */
  gestureBase: Project | null;

  /** Änderung mit Undo-Eintrag */
  commit: (label: string, fn: (p: Project) => Project) => void;
  /** Änderung der aktiven Timeline mit Undo-Eintrag */
  commitTimeline: (label: string, fn: (tl: Timeline) => Timeline) => void;
  /** Beginnt eine Geste: folgende `live`-Änderungen werden zu einem Undo-Schritt zusammengefasst */
  beginGesture: () => void;
  live: (fn: (p: Project) => Project) => void;
  liveTimeline: (fn: (tl: Timeline) => Timeline) => void;
  endGesture: (label: string) => void;
  undo: () => void;
  redo: () => void;
  /** Projekt ersetzen (Laden/Neu) – löscht History */
  load: (p: Project) => void;
  markSaved: () => void;
}

/** Beim Undo/Redo in der aktuell geöffneten Timeline bleiben (Navigation ist kein Undo-Schritt) */
function keepNav(restored: Project, current: Project): Project {
  if (restored.activeTimelineId === current.activeTimelineId || !restored.timelines[current.activeTimelineId]) return restored;
  return { ...restored, activeTimelineId: current.activeTimelineId, mainTimelineId: current.mainTimelineId ?? restored.mainTimelineId };
}

function withTimeline(p: Project, fn: (tl: Timeline) => Timeline): Project {
  const tl = p.timelines[p.activeTimelineId];
  const ntl = fn(tl);
  if (ntl === tl) return p;
  return { ...p, timelines: { ...p.timelines, [tl.id]: ntl } };
}

export const useProjectStore = create<ProjectState>((set, get) => ({
  project: makeProject(),
  past: [],
  future: [],
  revision: 0,
  savedRevision: 0,
  lastLabel: '',
  gestureBase: null,

  commit: (label, fn) => {
    const { project, past } = get();
    const next = fn(project);
    if (next === project) return;
    set({
      project: { ...next, modifiedAt: Date.now() },
      past: [...past.slice(-MAX_HISTORY + 1), { project, label }],
      future: [],
      revision: get().revision + 1,
      lastLabel: label,
    });
  },
  commitTimeline: (label, fn) => get().commit(label, (p) => withTimeline(p, fn)),

  beginGesture: () => set({ gestureBase: get().project }),
  live: (fn) => {
    const p = get().project;
    const next = fn(p);
    if (next !== p) set({ project: next, revision: get().revision + 1 });
  },
  liveTimeline: (fn) => get().live((p) => withTimeline(p, fn)),
  endGesture: (label) => {
    const { gestureBase, project, past } = get();
    if (gestureBase && gestureBase !== project) {
      set({
        past: [...past.slice(-MAX_HISTORY + 1), { project: gestureBase, label }],
        future: [],
        gestureBase: null,
        lastLabel: label,
        project: { ...project, modifiedAt: Date.now() },
      });
    } else set({ gestureBase: null });
  },

  undo: () => {
    if (undoProvider) return undoProvider.undo();
    const { past, future, project } = get();
    const prev = past[past.length - 1];
    if (!prev) return;
    set({
      project: keepNav(prev.project, project),
      past: past.slice(0, -1),
      future: [{ project, label: prev.label }, ...future],
      revision: get().revision + 1,
      lastLabel: prev.label,
    });
  },
  redo: () => {
    if (undoProvider) return undoProvider.redo();
    const { past, future, project } = get();
    const next = future[0];
    if (!next) return;
    set({
      project: keepNav(next.project, project),
      past: [...past, { project, label: next.label }],
      future: future.slice(1),
      revision: get().revision + 1,
      lastLabel: next.label,
    });
  },
  // Beim Laden immer in der Haupt-Timeline starten (nicht in einer verschachtelten Sequenz)
  load: (p) => set({ project: p.mainTimelineId && p.timelines[p.mainTimelineId] ? { ...p, activeTimelineId: p.mainTimelineId } : p, past: [], future: [], revision: 0, savedRevision: 0, gestureBase: null }),
  markSaved: () => set({ savedRevision: get().revision }),
}));

export const getProject = () => useProjectStore.getState().project;
export const getTimeline = () => {
  const p = getProject();
  return p.timelines[p.activeTimelineId];
};
export const useTimeline = () => useProjectStore((s) => s.project.timelines[s.project.activeTimelineId]);
export const useSettings = () => useProjectStore((s) => s.project.settings);
