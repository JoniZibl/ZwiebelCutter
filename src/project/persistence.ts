/**
 * Projektverwaltung: Autosave in IndexedDB, Wiederherstellung, zuletzt
 * geöffnete Projekte, Speichern/Öffnen als .zcproj (JSON). Mediendateien werden
 * nur referenziert (Dateihandles), nie kopiert.
 */
import { ensureHandleExt, safeFileName, savePickerOptions } from '../export/fileName';
import { forgetBackup } from './backup';
import { deliverFile } from '../platform/save';
import { hostSave, inHostFrame } from '../platform/host';
import { makeProject } from '../core/defaults';
import { mainTimelineId, timelineDuration } from '../core/timelineOps';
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
  /** Länge der Haupt-Timeline in Sekunden */
  duration: number;
  width: number;
  height: number;
  /** kleines Vorschaubild (JPEG als Data-URL), falls vorhanden */
  thumb?: string;
}

export interface StoredProject {
  project: Project;
  savedAt: number;
  playhead: number;
  thumb?: string;
}

const LAST_KEY = 'lastProject';

/** Ereignisse für Zusatzdienste (z. B. Google-Drive-Abgleich), ohne Abhängigkeit in Gegenrichtung */
export const projectEvents = {
  saved: new Set<(id: ID) => void>(),
  activated: new Set<(id: ID) => void>(),
  deleted: new Set<(id: ID) => void>(),
  /** Projektliste hat sich von außen geändert (z. B. aus Drive geladen) */
  changed: new Set<() => void>(),
};
let fileHandle: FileSystemFileHandle | null = null;

export async function listProjects(): Promise<ProjectSummary[]> {
  const keys = await idbKeys('projects');
  const out: ProjectSummary[] = [];
  for (const k of keys) {
    const s = await idbGet<StoredProject>('projects', k);
    if (!s) continue;
    const p = s.project;
    const tl = p.timelines[mainTimelineId(p)] ?? p.timelines[p.activeTimelineId];
    out.push({
      id: p.id,
      name: p.name,
      modifiedAt: s.savedAt,
      clipCount: Object.keys(tl?.clips ?? {}).length,
      mediaCount: Object.keys(p.media).length,
      duration: tl ? timelineDuration(tl) / p.settings.fps : 0,
      width: p.settings.width,
      height: p.settings.height,
      thumb: s.thumb,
    });
  }
  return out.sort((a, b) => b.modifiedAt - a.modifiedAt);
}

/** Vorschaubilder je Projekt (zuletzt erfasst) */
const thumbs = new Map<ID, { url: string; at: number }>();

/** Aktuelles Vorschaubild als kleines JPEG erfassen (nicht während der Wiedergabe) */
export async function captureThumb(force = false): Promise<string | undefined> {
  const p = getProject();
  const prev = thumbs.get(p.id);
  if (!force && prev && Date.now() - prev.at < 30000) return prev.url;
  const tl = p.timelines[p.activeTimelineId];
  if (playback().playing || !tl || !Object.keys(tl.clips).length) return prev?.url;
  try {
    const w = 360;
    const h = Math.max(1, Math.round((w * p.settings.height) / p.settings.width));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    if (!(await engine.grab(c))) return prev?.url;
    const url = c.toDataURL('image/jpeg', 0.72);
    thumbs.set(p.id, { url, at: Date.now() });
    return url;
  } catch {
    return prev?.url;
  }
}

export async function saveToIdb(opts: { thumb?: boolean } = {}) {
  const st = useProjectStore.getState();
  const p = st.project;
  const thumb = await captureThumb(!!opts.thumb);
  await idbPut('projects', p.id, { project: p, savedAt: Date.now(), playhead: playback().frame, thumb } satisfies StoredProject);
  await persistHandles(p.id, Object.keys(p.media));
  await idbPut('meta', LAST_KEY, p.id);
  st.markSaved();
  projectEvents.saved.forEach((f) => f(p.id));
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

export async function activateProject(p: Project, playhead = 0, thumb?: string) {
  if (thumb) thumbs.set(p.id, { url: thumb, at: Date.now() });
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
  projectEvents.activated.forEach((f) => f(p.id));
}

/** Beim Start: letztes Projekt wiederherstellen (Absturzsicherung über Autosave) */
export async function restoreLast(): Promise<boolean> {
  try {
    const id = await idbGet<string>('meta', LAST_KEY);
    if (!id) return false;
    const s = await idbGet<StoredProject>('projects', id);
    if (!s) return false;
    await activateProject(s.project, s.playhead, s.thumb);
    return true;
  } catch (e) {
    console.warn('Wiederherstellung fehlgeschlagen', e);
    return false;
  }
}

export async function openProjectById(id: ID) {
  if (id === getProject().id) return;
  await saveToIdb({ thumb: true });
  const s = await idbGet<StoredProject>('projects', id);
  if (s) await activateProject(s.project, s.playhead, s.thumb);
}

export async function newProject(name?: string, format?: { width: number; height: number }) {
  await saveToIdb({ thumb: true });
  const p = makeProject(name || t('project.untitled'));
  if (format) p.settings = { ...p.settings, width: format.width, height: format.height };
  await activateProject(p);
  await saveToIdb();
}

export async function getStoredProject(id: ID) {
  return idbGet<StoredProject>('projects', id);
}

export async function renameStoredProject(id: ID, name: string) {
  if (id === getProject().id) {
    useProjectStore.getState().commit(t('undo.rename'), (p) => ({ ...p, name }));
    return saveToIdb();
  }
  const s = await idbGet<StoredProject>('projects', id);
  if (s) await idbPut('projects', id, { ...s, project: { ...s.project, name } });
}

export async function deleteProject(id: ID) {
  await idbDel('projects', id);
  await idbDel('handles', id);
  forgetBackup(id);
  projectEvents.deleted.forEach((f) => f(id));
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
        fileHandle = await w.showSaveFilePicker({ ...savePickerOptions(safeFileName(p.name, 'zcproj', 'Projekt'), 'zcproj'), types: [{ description: 'ZwiebelCutter-Projekt', accept: { 'application/json': ['.zcproj'] } }] });
        await ensureHandleExt(fileHandle, 'zcproj');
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
    const err = await hostSave(safeFileName(p.name, 'json', 'Projekt'), new Blob([serialize(p)], { type: 'application/json' }));
    if (err) toast(err, 'error');
    return;
  }
  await deliverFile(safeFileName(p.name, 'zcproj', 'Projekt'), new Blob([serialize(p)], { type: 'application/json' }));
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
      [handle] = await w.showOpenFilePicker({ types: [{ description: 'ZwiebelCutter-Projekt', accept: { 'application/json': ['.zcproj', '.json'], 'application/octet-stream': ['.zwiebel'] } }] });
      file = await handle.getFile();
    } catch {
      return;
    }
  } else {
    file = await new Promise<File | null>((r) => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = '.zcproj,.json,.zwiebel';
      inp.onchange = () => r(inp.files?.[0] ?? null);
      inp.click();
    });
  }
  if (!file) return;
  if (file.name.toLowerCase().endsWith('.zwiebel')) {
    const { openPackage } = await import('./package');
    await openPackage(file);
    return;
  }
  await openProjectFromFile(file, handle);
}

/** Projektdatei (.zcproj/.json) aus einer Datei öffnen, z. B. per Drag & Drop */
export async function openProjectFromFile(file: File, handle: FileSystemFileHandle | null = null) {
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
