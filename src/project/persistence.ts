/**
 * Projektverwaltung: Autosave in IndexedDB, Wiederherstellung, zuletzt
 * geöffnete Projekte, Speichern/Öffnen als .zcproj (JSON). Mediendateien werden
 * nur referenziert (Dateihandles), nie kopiert.
 */
import { hostSave, inHostFrame } from '../platform/host';
import { makeProject } from '../core/defaults';
import type { ID, Project } from '../core/types';
import { engine } from '../engine/playbackEngine';
import { t } from '../i18n';
import { mediaSources, persistHandles, restoreFromHandles, unregisterMedia } from '../media/registry';
import { requestThumbs } from '../media/thumbnails';
import { requestWaveform } from '../media/waveform';
import { useMediaRuntime } from '../state/mediaStore';
import { playback } from '../state/playbackStore';
import { getProject, useProjectStore } from '../state/projectStore';
import { toast } from '../state/toastStore';
import { ui } from '../state/uiStore';
import { idbDel, idbGet, idbKeys, idbPut } from './idb';

export interface ProjectSummary {
  id: ID;
  name: string;
  modifiedAt: number;
  clipCount: number;
  mediaCount: number;
}

interface StoredProject {
  project: Project;
  savedAt: number;
  playhead: number;
}

const LAST_KEY = 'lastProject';
let fileHandle: FileSystemFileHandle | null = null;

export async function listProjects(): Promise<ProjectSummary[]> {
  const keys = await idbKeys('projects');
  const out: ProjectSummary[] = [];
  for (const k of keys) {
    const s = await idbGet<StoredProject>('projects', k);
    if (!s) continue;
    const tl = s.project.timelines[s.project.activeTimelineId];
    out.push({ id: s.project.id, name: s.project.name, modifiedAt: s.savedAt, clipCount: Object.keys(tl?.clips ?? {}).length, mediaCount: Object.keys(s.project.media).length });
  }
  return out.sort((a, b) => b.modifiedAt - a.modifiedAt);
}

export async function saveToIdb() {
  const st = useProjectStore.getState();
  const p = st.project;
  await idbPut('projects', p.id, { project: p, savedAt: Date.now(), playhead: playback().frame } satisfies StoredProject);
  await persistHandles(p.id, Object.keys(p.media));
  await idbPut('meta', LAST_KEY, p.id);
  st.markSaved();
}

/** Autosave: 1,5 s nach der letzten Änderung */
let timer = 0;
export function startAutosave() {
  useProjectStore.subscribe((s, prev) => {
    if (s.revision === prev.revision && s.project === prev.project) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => saveToIdb().catch((e) => console.warn('Autosave fehlgeschlagen', e)), 1500);
  });
  window.addEventListener('beforeunload', () => {
    // letzte Änderungen sichern (best effort, IDB-Transaktion läuft weiter)
    void saveToIdb();
  });
}

function resetRuntime() {
  engine.pause();
  engine.pool.disposeAll();
  for (const id of mediaSources.ids()) unregisterMedia(id);
  useMediaRuntime.getState().bump();
  ui().set({ selection: [], currentFolder: null, sourceMediaId: null, timelineStack: [] });
}

export async function activateProject(p: Project, playhead = 0) {
  resetRuntime();
  useProjectStore.getState().load(p);
  playback().set({ frame: playhead });
  fileHandle = null;
  engine.applySize();
  // Medien ohne Nutzergeste wiederverbinden (gelingt, wenn Berechtigung noch besteht)
  const restored = await restoreFromHandles(p.id, Object.keys(p.media), false);
  for (const id of restored) {
    requestThumbs(p.media[id]);
    requestWaveform(p.media[id]);
  }
  await idbPut('meta', LAST_KEY, p.id);
}

/** Beim Start: letztes Projekt wiederherstellen (Absturzsicherung über Autosave) */
export async function restoreLast(): Promise<boolean> {
  try {
    const id = await idbGet<string>('meta', LAST_KEY);
    if (!id) return false;
    const s = await idbGet<StoredProject>('projects', id);
    if (!s) return false;
    await activateProject(s.project, s.playhead);
    return true;
  } catch (e) {
    console.warn('Wiederherstellung fehlgeschlagen', e);
    return false;
  }
}

export async function openProjectById(id: ID) {
  await saveToIdb();
  const s = await idbGet<StoredProject>('projects', id);
  if (s) await activateProject(s.project, s.playhead);
}

export async function newProject(name?: string) {
  await saveToIdb();
  await activateProject(makeProject(name || t('project.untitled')));
  await saveToIdb();
}

export async function deleteProject(id: ID) {
  await idbDel('projects', id);
  await idbDel('handles', id);
  if (getProject().id === id) await newProject();
}

/** Fehlende Medien mit Nutzergeste wiederverbinden (Berechtigung anfragen) */
export async function reconnectMedia() {
  const p = getProject();
  const missing = Object.keys(p.media).filter((id) => !mediaSources.has(id) && p.media[id].status !== 'unsupported');
  const restored = await restoreFromHandles(p.id, missing, true);
  for (const id of restored) {
    requestThumbs(p.media[id]);
    requestWaveform(p.media[id]);
  }
  engine.requestRender(playback().frame, true);
  return { restored: restored.length, missing: missing.length - restored.length };
}

// ------------------------------------------------------------------ Datei

function serialize(p: Project) {
  return JSON.stringify({ format: 'zwiebelcutter-project', ...p }, null, 1);
}

export async function saveProjectFile(saveAs = false) {
  const p = getProject();
  const w = window as unknown as { showSaveFilePicker?: (o: object) => Promise<FileSystemFileHandle> };
  await saveToIdb();
  if (w.showSaveFilePicker) {
    try {
      if (!fileHandle || saveAs) {
        fileHandle = await w.showSaveFilePicker({ suggestedName: `${p.name}.zcproj`, types: [{ description: 'ZwiebelCutter-Projekt', accept: { 'application/json': ['.zcproj'] } }] });
      }
      const wr = await fileHandle.createWritable();
      await wr.write(serialize(p));
      await wr.close();
      toast(t('project.savedFile'), 'info');
      return;
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return;
    }
  }
  if (inHostFrame) {
    // claude.ai-Rahmen erlaubt nur bekannte Endungen → als .json anbieten (lässt sich wieder öffnen)
    const err = await hostSave(`${p.name}.json`, new Blob([serialize(p)], { type: 'application/json' }));
    if (err) toast(err, 'error');
    return;
  }
  const url = URL.createObjectURL(new Blob([serialize(p)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${p.name}.zcproj`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Speichern: IndexedDB (immer) + ggf. bekannte Projektdatei */
export async function saveProject() {
  await saveToIdb();
  if (fileHandle) await saveProjectFile(false);
  else toast(t('project.saved'), 'info');
}

export async function openProjectFile() {
  const w = window as unknown as { showOpenFilePicker?: (o: object) => Promise<FileSystemFileHandle[]> };
  let file: File | null = null;
  let handle: FileSystemFileHandle | null = null;
  if (w.showOpenFilePicker) {
    try {
      [handle] = await w.showOpenFilePicker({ types: [{ description: 'ZwiebelCutter-Projekt', accept: { 'application/json': ['.zcproj', '.json'] } }] });
      file = await handle.getFile();
    } catch {
      return;
    }
  } else {
    file = await new Promise<File | null>((r) => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = '.zcproj,.json';
      inp.onchange = () => r(inp.files?.[0] ?? null);
      inp.click();
    });
  }
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.format !== 'zwiebelcutter-project' || !data.timelines) throw new Error(t('project.invalidFile'));
    delete data.format;
    await saveToIdb();
    await activateProject(data as Project);
    fileHandle = handle;
    await saveToIdb();
    const missing = Object.keys(data.media).filter((id) => !mediaSources.has(id)).length;
    if (missing) toast(t('project.missingMedia', { n: missing }), 'warn');
  } catch (e) {
    toast((e as Error).message, 'error');
  }
}
