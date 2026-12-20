/**
 * Proxies aufräumen: Eine Proxy-Datei wird gelöscht, sobald kein gespeichertes
 * Projekt das Medium mehr enthält. Medien-IDs können in mehreren Projekten
 * vorkommen (Pakete, Drive-Kopien) – deshalb wird über alle Projekte geprüft.
 * Gelöscht wird erst nach einer Minute, damit „Rückgängig“ den Proxy behält.
 */
import type { ID } from '../core/types';
import { idbGet, idbKeys } from '../project/idb';
import { projectEvents, type StoredProject } from '../project/persistence';
import { useProjectStore } from '../state/projectStore';
import { deleteProxy, proxyDir, useProxyStore } from './proxies';

const DELAY = 60_000;
let timer = 0;

/** Ungebrauchte Proxies löschen; liefert die Anzahl */
export async function sweepProxies(): Promise<number> {
  const d = await proxyDir();
  if (!d) return 0;
  const used = new Set<ID>(Object.keys(useProjectStore.getState().project.media));
  for (const k of await idbKeys('projects')) {
    const s = await idbGet<StoredProject>('projects', k);
    if (s) for (const id of Object.keys(s.project.media)) used.add(id);
  }
  const running = useProxyStore.getState().items;
  const gone: ID[] = [];
  for await (const name of (d as unknown as { keys(): AsyncIterable<string> }).keys()) {
    const id = name.replace(/\.mp4$/, '');
    if (!used.has(id) && running[id]?.state !== 'running') gone.push(id);
  }
  for (const id of gone) await deleteProxy(id);
  return gone.length;
}

function later(ms = DELAY) {
  clearTimeout(timer);
  timer = window.setTimeout(() => void sweepProxies().catch(() => {}), ms);
}

export function startProxySweep() {
  later(20_000);
  projectEvents.deleted.add(() => later());
  useProjectStore.subscribe((s, prev) => {
    if (s.project.media === prev.project.media || s.project.id !== prev.project.id) return;
    for (const id in prev.project.media) if (!s.project.media[id]) return later();
  });
}
