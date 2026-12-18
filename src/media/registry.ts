/**
 * Hauptthread-Registry: verbindet MediaItems im Projekt mit echten Dateien
 * (File / FileSystemFileHandle). Liegt bewusst außerhalb von React/Zustand.
 */
import type { ID } from '../core/types';
import { idbGet, idbPut } from '../project/idb';
import { MediaSources } from './mediaSources';

export const mediaSources = new MediaSources();

/** Dateihandles (File System Access API), um Medien nach Neustart erneut zu öffnen */
const handles = new Map<ID, FileSystemFileHandle>();
type Listener = (id: ID) => void;
const listeners = new Set<Listener>();

export function onMediaAvailable(fn: Listener) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export function registerFile(id: ID, file: Blob, handle?: FileSystemFileHandle | null) {
  mediaSources.setBlob(id, file);
  if (handle) handles.set(id, handle);
  else if (handle === null) handles.delete(id);
  listeners.forEach((l) => l(id));
}

export function unregisterMedia(id: ID) {
  mediaSources.dispose(id);
  handles.delete(id);
}

export function getHandle(id: ID) {
  return handles.get(id);
}

/** Speichert die Handles eines Projekts in IndexedDB (strukturierte Klone sind erlaubt) */
export async function persistHandles(projectId: ID, ids: ID[]) {
  const rec: Record<ID, FileSystemFileHandle> = {};
  for (const id of ids) {
    const h = handles.get(id);
    if (h) rec[id] = h;
  }
  await idbPut('handles', projectId, rec);
}

export async function loadHandles(projectId: ID): Promise<Record<ID, FileSystemFileHandle>> {
  return (await idbGet<Record<ID, FileSystemFileHandle>>('handles', projectId)) ?? {};
}

/**
 * Versucht, Dateien über gespeicherte Handles wieder zu verbinden.
 * `interactive` = innerhalb einer Nutzergeste, darf Berechtigung anfragen.
 */
export async function restoreFromHandles(projectId: ID, wanted: ID[], interactive: boolean): Promise<ID[]> {
  const rec = await loadHandles(projectId);
  const restored: ID[] = [];
  for (const id of wanted) {
    const h = rec[id];
    if (!h || mediaSources.has(id)) continue;
    try {
      const hh = h as FileSystemFileHandle & {
        queryPermission?: (o: object) => Promise<PermissionState>;
        requestPermission?: (o: object) => Promise<PermissionState>;
      };
      let perm: PermissionState = 'granted';
      if (hh.queryPermission) perm = await hh.queryPermission({ mode: 'read' });
      if (perm !== 'granted' && interactive && hh.requestPermission) perm = await hh.requestPermission({ mode: 'read' });
      if (perm !== 'granted') continue;
      const file = await h.getFile();
      registerFile(id, file, h);
      restored.push(id);
    } catch {
      /* Datei nicht mehr vorhanden → bleibt "fehlend" */
    }
  }
  return restored;
}
