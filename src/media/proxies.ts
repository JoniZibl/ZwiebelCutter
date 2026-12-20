/**
 * Proxy-Verwaltung: erzeugt verkleinerte Vorschau-Dateien im Worker, speichert
 * sie im Origin Private File System (OPFS) und lädt sie beim Öffnen wieder.
 * Die Vorschau nutzt Proxies (umschaltbar), der Export liest immer die Originale.
 */
import { create } from 'zustand';
import type { ID, MediaItem } from '../core/types';
import { mediaSources, onMediaAvailable } from './registry';
import type { ProxyMessage } from './proxyWorker';

export type ProxyState = { state: 'running'; progress: number } | { state: 'ready'; size: number } | { state: 'error'; message: string };

interface ProxyStore {
  items: Record<ID, ProxyState>;
  set: (id: ID, s: ProxyState | null) => void;
}

export const useProxyStore = create<ProxyStore>((set) => ({
  items: {},
  set: (id, s) =>
    set((st) => {
      const items = { ...st.items };
      if (s) items[id] = s;
      else delete items[id];
      return { items };
    }),
}));

/** Längste Kante der Proxy-Datei in Pixeln */
export const PROXY_LONG_SIDE = 960;
const DIR = 'zc-proxies';
const listeners = new Set<(id: ID) => void>();

/** Benachrichtigung, sobald ein Proxy bereitsteht (Engine lädt Streams neu) */
export function onProxyReady(fn: (id: ID) => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export async function proxyDir(): Promise<FileSystemDirectoryHandle | null> {
  try {
    if (!navigator.storage?.getDirectory) return null;
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle(DIR, { create: true });
  } catch {
    return null;
  }
}

const fileName = (id: ID) => `${id}.mp4`;

async function storeProxy(id: ID, buf: ArrayBuffer) {
  const d = await proxyDir();
  if (!d) return false;
  try {
    const fh = await d.getFileHandle(fileName(id), { create: true });
    const w = await (fh as FileSystemFileHandle & { createWritable: () => Promise<FileSystemWritableFileStream> }).createWritable();
    await w.write(buf);
    await w.close();
    return true;
  } catch {
    return false;
  }
}

/** Lädt einen gespeicherten Proxy aus dem OPFS (falls vorhanden) */
async function loadProxy(id: ID) {
  if (mediaSources.hasProxy(id) || useProxyStore.getState().items[id]?.state === 'running') return;
  const d = await proxyDir();
  if (!d) return;
  try {
    const fh = await d.getFileHandle(fileName(id));
    const file = await fh.getFile();
    if (!file.size) return;
    mediaSources.setProxy(id, file);
    useProxyStore.getState().set(id, { state: 'ready', size: file.size });
    listeners.forEach((l) => l(id));
  } catch {
    /* kein Proxy gespeichert */
  }
}

// Sobald eine Mediendatei verfügbar wird, nach einem gespeicherten Proxy suchen
onMediaAvailable((id) => void loadProxy(id));

let worker: Worker | null = null;
const queue: { id: ID; blob: Blob }[] = [];
let busy: ID | null = null;

function ensureWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./proxyWorker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = async (e: MessageEvent<ProxyMessage>) => {
    const m = e.data;
    const st = useProxyStore.getState();
    if (m.type === 'progress') {
      st.set(m.id, { state: 'running', progress: m.progress });
      return;
    }
    if (m.type === 'done') {
      const blob = new Blob([m.buffer], { type: 'video/mp4' });
      // im OPFS ablegen; falls nicht möglich (z. B. eingebettet), nur im Speicher behalten
      const stored = await storeProxy(m.id, m.buffer);
      let src: Blob = blob;
      if (stored) {
        try {
          src = await (await (await proxyDir())!.getFileHandle(fileName(m.id))).getFile();
        } catch {
          /* Blob im Speicher verwenden */
        }
      }
      if (mediaSources.has(m.id)) {
        mediaSources.setProxy(m.id, src);
        st.set(m.id, { state: 'ready', size: src.size });
        listeners.forEach((l) => l(m.id));
      } else st.set(m.id, null);
    } else if (st.items[m.id]) {
      // abgebrochene Jobs wurden bereits entfernt
      st.set(m.id, { state: 'error', message: m.message });
    }
    busy = null;
    next();
  };
  return worker;
}

function next() {
  if (busy) return;
  const job = queue.shift();
  if (!job) return;
  busy = job.id;
  useProxyStore.getState().set(job.id, { state: 'running', progress: 0 });
  ensureWorker().postMessage({ id: job.id, blob: job.blob, longSide: PROXY_LONG_SIDE });
}

/** Proxies für Videos erzeugen (überspringt vorhandene und laufende) */
export function createProxies(items: MediaItem[]): number {
  let n = 0;
  for (const m of items) {
    if (m.kind !== 'video' || m.status !== 'ok') continue;
    const blob = mediaSources.getBlob(m.id);
    const cur = useProxyStore.getState().items[m.id];
    if (!blob || cur?.state === 'running' || mediaSources.hasProxy(m.id) || queue.some((q) => q.id === m.id)) continue;
    queue.push({ id: m.id, blob });
    useProxyStore.getState().set(m.id, { state: 'running', progress: 0 });
    n++;
  }
  next();
  return n;
}

/** Proxy entfernen (Speicher und OPFS) bzw. laufende Erzeugung abbrechen */
export async function deleteProxy(id: ID) {
  const qi = queue.findIndex((q) => q.id === id);
  if (qi >= 0) queue.splice(qi, 1);
  if (busy === id) worker?.postMessage({ cancel: id });
  mediaSources.setProxy(id, null);
  useProxyStore.getState().set(id, null);
  listeners.forEach((l) => l(id));
  const d = await proxyDir();
  await d?.removeEntry(fileName(id)).catch(() => {});
}
