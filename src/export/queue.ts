/** Render-Warteschlange: mehrere Exporte nacheinander im Hintergrund (Worker), mit Projektstand zum Zeitpunkt des Hinzufügens */
import { deliverFile } from '../platform/save';
import { create } from 'zustand';
import type { Project } from '../core/types';
import { hostSave, inHostFrame } from '../platform/host';
import { safeFileName } from './fileName';
import { releaseExportBlob, startExport, useExportStore } from './exporter';
import type { ExportSettings } from './types';

export type JobStatus = 'waiting' | 'running' | 'done' | 'error' | 'canceled';
export interface RenderJob {
  id: string;
  label: string;
  project: Project;
  settings: ExportSettings;
  status: JobStatus;
  progress: number;
  result: { url: string; name: string; bytes: number; blob: Blob } | null;
  error: string | null;
}

interface QueueState {
  jobs: RenderJob[];
  running: boolean;
  /** nach dem laufenden Auftrag anhalten */
  stopping: boolean;
  set: (p: Partial<QueueState>) => void;
}

export const useQueueStore = create<QueueState>((set) => ({ jobs: [], running: false, stopping: false, set: (p) => set(p) }));
const q = () => useQueueStore.getState();
const patch = (id: string, p: Partial<RenderJob>) => q().set({ jobs: q().jobs.map((j) => (j.id === id ? { ...j, ...p } : j)) });

let n = 0;
/** Auftrag hinzufügen – der Projektstand wird eingefroren, Weiterarbeiten ändert ihn nicht */
export function addJob(project: Project, settings: ExportSettings, label: string): string {
  const id = `job${++n}-${Date.now().toString(36)}`;
  q().set({ jobs: [...q().jobs, { id, label, project, settings: { ...settings }, status: 'waiting', progress: 0, result: null, error: null }] });
  return id;
}

export function removeJob(id: string) {
  const j = q().jobs.find((x) => x.id === id);
  if (!j || j.status === 'running') return;
  if (j.result) {
    URL.revokeObjectURL(j.result.url);
    void releaseExportBlob(j.result.blob);
  }
  q().set({ jobs: q().jobs.filter((x) => x.id !== id) });
}

export function clearFinished() {
  for (const j of q().jobs) if (j.status !== 'waiting' && j.status !== 'running') removeJob(j.id);
}

export async function saveJob(id: string) {
  const j = q().jobs.find((x) => x.id === id);
  if (!j?.result) return;
  if (inHostFrame) {
    const err = await hostSave(j.result.name, j.result.blob);
    if (err) patch(id, { error: err });
    return;
  }
  await deliverFile(j.result.name, j.result.blob, j.result.url);
}

/** Warteschlange abarbeiten (ein Export zur Zeit; der Editor bleibt bedienbar) */
export async function runQueue() {
  if (q().running) {
    q().set({ stopping: false });
    return;
  }
  q().set({ running: true, stopping: false });
  const unsub = useExportStore.subscribe((s) => {
    const cur = q().jobs.find((j) => j.status === 'running');
    if (cur && s.total > 0) patch(cur.id, { progress: Math.min(1, s.done / s.total) });
  });
  try {
    for (;;) {
      if (q().stopping) break;
      const job = q().jobs.find((j) => j.status === 'waiting');
      if (!job) break;
      // Auf einen laufenden Einzelexport warten
      while (useExportStore.getState().running) await new Promise((r) => setTimeout(r, 300));
      patch(job.id, { status: 'running', progress: 0, error: null });
      const blob = await startExport(job.project, job.settings, false, false);
      const ex = useExportStore.getState();
      if (blob) {
        const name = safeFileName(job.settings.fileName, job.settings.format);
        patch(job.id, { status: 'done', progress: 1, result: { url: URL.createObjectURL(blob), name, bytes: blob.size, blob } });
        if (!inHostFrame) void saveJob(job.id);
      } else if (ex.phase === 'canceled') patch(job.id, { status: 'canceled' });
      else patch(job.id, { status: 'error', error: ex.error ?? 'Fehler' });
    }
  } finally {
    unsub();
    q().set({ running: false, stopping: false });
  }
}

/** Nach dem laufenden Auftrag anhalten */
export function pauseQueue() {
  if (q().running) q().set({ stopping: true });
}
