/** Hauptthread-Steuerung des Exports (Worker starten, Fortschritt, Abbruch, Download) */
import { deliverFile } from '../platform/save';
import { sound } from '../ui/sounds';
import { collectMediaIds, mainTimelineId } from '../core/timelineOps';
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
  /** Export-Moment: nach einem direkten Export (nicht Warteschlange) feiern */
  celebrate: boolean;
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
  celebrate: false,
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
import { ensureHandleExt, safeFileName, savePickerOptions, typedBlob } from './fileName';

let lastBlob: Blob | null = null;
/** Letzten Export im claude.ai-Rahmen erneut anbieten */
export async function saveLastExportAgain() {
  const r = useExportStore.getState().result;
  if (!lastBlob || !r) return;
  const err = await hostSave(r.name, lastBlob);
  if (err) useExportStore.getState().set({ error: err });
}

/** Die zuletzt exportierte Datei (für Teilen / erneut speichern) */
export function lastExportBlob() {
  return lastBlob;
}

/** Letzten Export erneut speichern – im Browser als Download, in der App im Speicher, im claude.ai-Rahmen über dessen Dialog */
export async function downloadLastExport() {
  const r = useExportStore.getState().result;
  if (!lastBlob || !r) return;
  if (inHostFrame) return saveLastExportAgain();
  await deliverFile(r.name, lastBlob, r.url || undefined);
}

/**
 * Export starten. Liefert die fertige Datei (oder null bei Abbruch/Fehler/eigenem Speicherort), sobald der Worker fertig ist.
 * `autoSave` = false: kein automatischer Download (die Warteschlange bietet die Datei selbst an).
 */
export async function startExport(project: Project, settings: ExportSettings, useSavePicker: boolean, autoSave = true): Promise<Blob | null> {
  const st = useExportStore.getState();
  if (st.running) return null;
  let finish: (b: Blob | null) => void = () => {};
  const finished = new Promise<Blob | null>((r) => (finish = r));
  if (st.result) URL.revokeObjectURL(st.result.url);
  let fileHandle: FileSystemFileHandle | null = null;
  let dir: FileSystemDirectoryHandle | null = null;
  const ext = settings.format;
  let fileName = safeFileName(settings.fileName, ext);
  const w = window as unknown as {
    showSaveFilePicker?: (o: object) => Promise<FileSystemFileHandle>;
    showDirectoryPicker?: (o?: object) => Promise<FileSystemDirectoryHandle>;
  };
  try {
    if (settings.format === 'png') {
      if (!w.showDirectoryPicker || inHostFrame) throw new Error('PNG-Sequenzen benötigen die File System Access API (Chrome/Edge).');
      dir = await w.showDirectoryPicker({ mode: 'readwrite' });
    } else if (useSavePicker && w.showSaveFilePicker && !inHostFrame) {
      fileHandle = await w.showSaveFilePicker(savePickerOptions(fileName, ext));
      fileName = await ensureHandleExt(fileHandle, ext);
    }
  } catch (e) {
    if ((e as DOMException).name === 'AbortError') return null;
    useExportStore.getState().set({ error: (e as Error).message });
    return null;
  }
  // Nur die benötigten Medien übergeben (Blobs werden referenziert, nicht kopiert)
  const files: Record<string, Blob> = {};
  for (const mid of collectMediaIds(project, mainTimelineId(project))) {
    const b = mediaSources.getBlob(mid);
    if (b) files[mid] = b;
  }
  worker?.terminate();
  worker = new Worker(new URL('./exportWorker.ts', import.meta.url), { type: 'module' });
  const startedAt = performance.now();
  useExportStore.getState().set({ running: true, phase: 'video', done: 0, total: 0, startedAt, etaSec: null, result: null, error: null, speed: 0, celebrate: false });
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
      // Dateien aus dem temporären Speicher haben keinen Typ: richtigen Typ setzen
      if (blob) blob = typedBlob(blob, ext);
      if (blob) {
        url = URL.createObjectURL(blob);
        lastBlob = blob;
        // Warteschlange: Datei behalten, bis der Auftrag entfernt wird
        if (!autoSave && m.opfsName) {
          retained.add(m.opfsName);
          opfsOf.set(blob, m.opfsName);
        }
      }
      const seconds = (performance.now() - startedAt) / 1000;
      set({ running: false, result: { url, name: fileName, bytes: m.bytes, seconds }, celebrate: autoSave });
      sound.done();
      if (!autoSave) {
        /* Warteschlange übernimmt */
      } else if (url && !fileHandle && inHostFrame) {
        // Im claude.ai-Rahmen: Datei über dessen Download-Dialog anbieten
        const err = await hostSave(fileName, blob!);
        if (err) set({ error: err });
      } else if (url && !fileHandle) {
        await deliverFile(fileName, blob!, url);
      }
      worker?.terminate();
      worker = null;
      cleanupOpfs(m.opfsName);
      finish(fileHandle ? null : blob);
    } else if (m.type === 'error') {
      set({ running: false, error: m.message });
      worker?.terminate();
      worker = null;
      finish(null);
    } else if (m.type === 'canceled') {
      set({ running: false, phase: 'canceled' });
      worker?.terminate();
      worker = null;
      finish(null);
    }
  };
  worker.onerror = (e) => {
    useExportStore.getState().set({ running: false, error: e.message || 'Worker-Fehler' });
    finish(null);
  };
  const msg: WorkerIn = { type: 'start', project, settings, files, fileHandle, dir };
  worker.postMessage(msg);
  return finished;
}

export function cancelExport() {
  worker?.postMessage({ type: 'cancel' } satisfies WorkerIn);
}

/** Exportdateien der Warteschlange: werden beim Aufräumen nicht gelöscht */
const retained = new Set<string>();
const opfsOf = new WeakMap<Blob, string>();

/** Temporäre Datei eines Warteschlangen-Ergebnisses freigeben */
export async function releaseExportBlob(blob: Blob) {
  const name = opfsOf.get(blob);
  if (!name) return;
  retained.delete(name);
  try {
    await (await navigator.storage.getDirectory()).removeEntry(name);
  } catch {
    /* schon weg */
  }
}

/** Alte temporäre Exportdateien im OPFS entfernen (die aktuelle und die der Warteschlange bleiben) */
async function cleanupOpfs(keep: string | null) {
  try {
    const root = await navigator.storage.getDirectory();
    for await (const [name] of (root as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
      if (name.startsWith('export-') && name !== keep && !retained.has(name)) await root.removeEntry(name).catch(() => {});
    }
  } catch {
    /* OPFS nicht verfügbar */
  }
}
