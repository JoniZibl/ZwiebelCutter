/** Hauptthread-Steuerung des Exports (Worker starten, Fortschritt, Abbruch, Download) */
import { canEncodeAudio, canEncodeVideo, QUALITY_HIGH } from 'mediabunny';
import { create } from 'zustand';
import type { Project } from '../core/types';
import { mediaSources } from '../media/registry';
import type { ACodec, ExportSettings, VCodec, WorkerIn, WorkerOut } from './types';

interface ExportState {
  running: boolean;
  phase: string;
  done: number;
  total: number;
  startedAt: number;
  etaSec: number | null;
  /** gemessene Exportgeschwindigkeit (Frames/s) */
  speed: number;
  result: { url: string; name: string; bytes: number; seconds: number } | null;
  error: string | null;
  set: (p: Partial<ExportState>) => void;
}

export const useExportStore = create<ExportState>((set) => ({
  running: false,
  phase: '',
  done: 0,
  total: 0,
  startedAt: 0,
  etaSec: null,
  speed: 0,
  result: null,
  error: null,
  set: (p) => set(p),
}));

let worker: Worker | null = null;

export async function codecSupport(width: number, height: number, fps: number) {
  const vc: VCodec[] = ['avc', 'hevc', 'vp9', 'av1', 'vp8'];
  const ac: ACodec[] = ['aac', 'opus'];
  const video: Record<string, boolean> = {};
  const audio: Record<string, boolean> = {};
  await Promise.all([
    ...vc.map(async (c) => {
      video[c] = await canEncodeVideo(c, { width, height, bitrate: QUALITY_HIGH, frameRate: fps }).catch(() => false);
    }),
    ...ac.map(async (c) => {
      audio[c] = await canEncodeAudio(c).catch(() => false);
    }),
  ]);
  return { video, audio };
}

import { hostSave, inHostFrame } from '../platform/host';

let lastBlob: Blob | null = null;
/** Letzten Export im claude.ai-Rahmen erneut anbieten */
export async function saveLastExportAgain() {
  const r = useExportStore.getState().result;
  if (!lastBlob || !r) return;
  const err = await hostSave(r.name, lastBlob);
  if (err) useExportStore.getState().set({ error: err });
}

export async function startExport(project: Project, settings: ExportSettings, useSavePicker: boolean) {
  const st = useExportStore.getState();
  if (st.running) return;
  if (st.result) URL.revokeObjectURL(st.result.url);
  let fileHandle: FileSystemFileHandle | null = null;
  let dir: FileSystemDirectoryHandle | null = null;
  const ext = settings.format;
  const w = window as unknown as {
    showSaveFilePicker?: (o: object) => Promise<FileSystemFileHandle>;
    showDirectoryPicker?: (o?: object) => Promise<FileSystemDirectoryHandle>;
  };
  try {
    if (settings.format === 'png') {
      if (!w.showDirectoryPicker || inHostFrame) throw new Error('PNG-Sequenzen benötigen die File System Access API (Chrome/Edge).');
      dir = await w.showDirectoryPicker({ mode: 'readwrite' });
    } else if (useSavePicker && w.showSaveFilePicker && !inHostFrame) {
      fileHandle = await w.showSaveFilePicker({ suggestedName: `${settings.fileName}.${ext}` });
    }
  } catch (e) {
    if ((e as DOMException).name === 'AbortError') return;
    useExportStore.getState().set({ error: (e as Error).message });
    return;
  }
  // Nur die benötigten Medien übergeben (Blobs werden referenziert, nicht kopiert)
  const tl = project.timelines[project.activeTimelineId];
  const files: Record<string, Blob> = {};
  for (const id in tl.clips) {
    const mid = tl.clips[id].mediaId;
    if (mid && !files[mid]) {
      const b = mediaSources.getBlob(mid);
      if (b) files[mid] = b;
    }
  }
  worker?.terminate();
  worker = new Worker(new URL('./exportWorker.ts', import.meta.url), { type: 'module' });
  const startedAt = performance.now();
  useExportStore.getState().set({ running: true, phase: 'video', done: 0, total: 0, startedAt, etaSec: null, result: null, error: null, speed: 0 });
  worker.onmessage = async (e: MessageEvent<WorkerOut>) => {
    const m = e.data;
    const set = useExportStore.getState().set;
    if (m.type === 'progress') {
      const el = (performance.now() - startedAt) / 1000;
      const rate = m.done / Math.max(0.001, el);
      set({ phase: m.phase, done: m.done, total: m.total, speed: rate, etaSec: m.done > 3 ? (m.total - m.done) / rate : null });
    } else if (m.type === 'done') {
      let url = '';
      let blob: Blob | null = null;
      if (m.opfsName) {
        const root = await navigator.storage.getDirectory();
        blob = await (await root.getFileHandle(m.opfsName)).getFile();
      } else if (m.buffer) blob = new Blob([m.buffer], { type: m.mime });
      if (blob) {
        url = URL.createObjectURL(blob);
        lastBlob = blob;
      }
      const seconds = (performance.now() - startedAt) / 1000;
      set({ running: false, result: { url, name: `${settings.fileName}.${ext}`, bytes: m.bytes, seconds } });
      if (url && !fileHandle && inHostFrame) {
        // Im claude.ai-Rahmen: Datei über dessen Download-Dialog anbieten
        const err = await hostSave(`${settings.fileName}.${ext}`, blob!);
        if (err) set({ error: err });
      } else if (url && !fileHandle) {
        const a = document.createElement('a');
        a.href = url;
        a.download = `${settings.fileName}.${ext}`;
        a.click();
      }
      worker?.terminate();
      worker = null;
      cleanupOpfs(m.opfsName);
    } else if (m.type === 'error') {
      set({ running: false, error: m.message });
      worker?.terminate();
      worker = null;
    } else if (m.type === 'canceled') {
      set({ running: false, phase: 'canceled' });
      worker?.terminate();
      worker = null;
    }
  };
  worker.onerror = (e) => {
    useExportStore.getState().set({ running: false, error: e.message || 'Worker-Fehler' });
  };
  const msg: WorkerIn = { type: 'start', project, settings, files, fileHandle, dir };
  worker.postMessage(msg);
}

export function cancelExport() {
  worker?.postMessage({ type: 'cancel' } satisfies WorkerIn);
}

/** Alte temporäre Exportdateien im OPFS entfernen (die aktuelle bleibt bis zum nächsten Export) */
async function cleanupOpfs(keep: string | null) {
  try {
    const root = await navigator.storage.getDirectory();
    for await (const [name] of (root as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
      if (name.startsWith('export-') && name !== keep) await root.removeEntry(name).catch(() => {});
    }
  } catch {
    /* OPFS nicht verfügbar */
  }
}
