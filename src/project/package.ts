/**
 * Projektpaket (.zwiebel): ein Projekt samt aller Mediendateien in einer Datei –
 * zum Weitergeben ohne Server (Teilen-Menü, Messenger, USB-Stick, Cloud-Ordner).
 *
 * Aufbau: "ZWIEBEL1" (8 Byte) · Länge des Kopfes (uint32 LE) · Kopf (JSON) · Dateidaten hintereinander.
 * Das Erstellen kopiert nichts in den Speicher: der Blob verweist nur auf die Originaldateien.
 */
import { uid } from '../core/defaults';
import type { ID, Project } from '../core/types';
import { t } from '../i18n';
import { mediaSources, persistHandles, registerFile } from '../media/registry';
import { saveOpfsFile } from '../media/storage';
import { requestThumbs } from '../media/thumbnails';
import { requestWaveform } from '../media/waveform';
import { getProject } from '../state/projectStore';
import { toast } from '../state/toastStore';
import { activateProject, getStoredProject, saveToIdb, type StoredProject } from './persistence';
import { idbGet, idbPut } from './idb';
import { inHostFrame } from '../platform/host';
import { inNativeShell } from '../platform/pwa';
import { deliverFile } from '../platform/save';
import { markBackedUp } from './backup';
import { projectFonts } from '../library/fonts';
import { addUserFont, getUserFont, userFontOf } from '../library/userFonts';

const MAGIC = 'ZWIEBEL1';
export const PACKAGE_EXT = 'zwiebel';

interface PackageHead {
  format: 'zwiebelcutter-package';
  version: 1;
  project: Project;
  thumb?: string;
  files: { id: ID; name: string; type: string; size: number; offset: number }[];
  /** eigene Schriften, die das Projekt verwendet (seit 2026-12, älteren Paketen fehlt das Feld) */
  fonts?: { id: string; label: string; fileName: string; type: string; size: number; offset: number }[];
}

/** Datei eines Mediums holen: geladen, oder über das gespeicherte Handle (mit Berechtigungsabfrage) */
async function mediaBlob(projectId: ID, id: ID): Promise<Blob | null> {
  if (projectId === getProject().id) {
    const b = mediaSources.getBlob(id);
    if (b) return b;
  }
  const rec = (await idbGet<Record<ID, FileSystemFileHandle>>('handles', projectId)) ?? {};
  const h = rec[id] as (FileSystemFileHandle & { requestPermission?: (o: object) => Promise<PermissionState> }) | undefined;
  if (!h) return null;
  try {
    if (h.requestPermission && (await h.requestPermission({ mode: 'read' })) !== 'granted') return null;
    return await h.getFile();
  } catch {
    return null;
  }
}

/** Paket bauen. `missing` = Medien, die nicht verfügbar waren (nicht enthalten). */
export async function buildPackage(projectId: ID): Promise<{ file: File; missing: number } | null> {
  let stored: StoredProject | undefined;
  if (projectId === getProject().id) {
    await saveToIdb({ thumb: true });
  }
  stored = await getStoredProject(projectId);
  if (!stored) return null;
  const p = stored.project;
  const files: PackageHead['files'] = [];
  const blobs: Blob[] = [];
  let offset = 0;
  let missing = 0;
  for (const id of Object.keys(p.media)) {
    const m = p.media[id];
    const b = await mediaBlob(projectId, id);
    if (!b) {
      missing++;
      continue;
    }
    files.push({ id, name: m.name, type: b.type || m.mime || '', size: b.size, offset });
    blobs.push(b);
    offset += b.size;
  }
  // eigene Schriften mitnehmen, damit Texte auf dem anderen Gerät gleich aussehen
  const fonts: NonNullable<PackageHead['fonts']> = [];
  for (const fam of projectFonts(p)) {
    const fid = userFontOf(fam);
    if (!fid || fonts.some((f) => f.id === fid)) continue;
    const uf = await getUserFont(fid);
    if (!uf) continue;
    fonts.push({ id: fid, label: uf.label, fileName: uf.fileName, type: uf.mime, size: uf.size, offset });
    blobs.push(new Blob([uf.data], { type: uf.mime }));
    offset += uf.size;
  }
  const head: PackageHead = { format: 'zwiebelcutter-package', version: 1, project: p, thumb: stored.thumb, files, fonts };
  const json = new TextEncoder().encode(JSON.stringify(head));
  const len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0, json.length, true);
  const safe = p.name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'Projekt';
  const file = new File([MAGIC, len, json, ...blobs], `${safe}.${PACKAGE_EXT}`, { type: 'application/octet-stream' });
  return { file, missing };
}

export async function isPackage(f: Blob): Promise<boolean> {
  if (f.size < 12) return false;
  return (await f.slice(0, 8).text()) === MAGIC;
}

/** Paket öffnen: Medien landen im Browser-Speicher (OPFS), das Projekt wird zum eigenen Projekt */
export async function openPackage(f: Blob): Promise<boolean> {
  try {
    if (!(await isPackage(f))) throw new Error(t('pkg.invalid'));
    const n = new DataView(await f.slice(8, 12).arrayBuffer()).getUint32(0, true);
    const head = JSON.parse(await f.slice(12, 12 + n).text()) as PackageHead;
    if (head.format !== 'zwiebelcutter-package' || !head.project?.timelines) throw new Error(t('pkg.invalid'));
    const base = 12 + n;
    let p = head.project;
    // Schon vorhanden? Dann als Kopie öffnen, nichts überschreiben
    if (await getStoredProject(p.id)) p = { ...p, id: uid('p'), name: t('pkg.copyName', { name: p.name }) };
    toast(t('pkg.opening', { name: p.name }), 'info');
    await saveToIdb({ thumb: true });
    for (const e of head.fonts ?? []) {
      const part = f.slice(base + e.offset, base + e.offset + e.size, e.type);
      await addUserFont(new File([part], e.fileName, { type: e.type }), { label: e.label }).catch(() => {});
    }
    const handles: Record<ID, FileSystemFileHandle> = {};
    const files: { id: ID; file: File }[] = [];
    for (const e of head.files) {
      const part = f.slice(base + e.offset, base + e.offset + e.size, e.type);
      const { file, handle } = await saveOpfsFile('shared', `${p.id}-${e.id}-${e.name}`, part);
      if (handle) handles[e.id] = handle;
      files.push({ id: e.id, file });
    }
    await idbPut('handles', p.id, handles);
    await idbPut('projects', p.id, { project: p, savedAt: Date.now(), playhead: 0, thumb: head.thumb } satisfies StoredProject);
    await activateProject(p, 0, head.thumb);
    for (const { id, file } of files) {
      if (mediaSources.has(id)) continue;
      registerFile(id, file, handles[id] ?? null);
      if (p.media[id]) {
        requestThumbs(p.media[id]);
        requestWaveform(p.media[id]);
      }
    }
    await persistHandles(p.id, Object.keys(handles));
    await saveToIdb();
    const missing = Object.keys(p.media).length - head.files.length;
    toast(missing > 0 ? t('pkg.openedMissing', { name: p.name, n: missing }) : t('pkg.opened', { name: p.name }), missing > 0 ? 'warn' : 'info');
    return true;
  } catch (e) {
    toast((e as Error).message, 'error');
    return false;
  }
}

/** Projekt als Paket weitergeben: Teilen-Menü des Systems, sonst als Datei speichern */
export async function shareProject(projectId: ID) {
  if (inHostFrame) return void toast(t('pkg.noHost'), 'warn');
  toast(t('pkg.building'), 'info');
  const res = await buildPackage(projectId);
  if (!res) return;
  if (res.missing) toast(t('pkg.missing', { n: res.missing }), 'warn');
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (!inNativeShell && nav.canShare?.({ files: [res.file] })) {
    try {
      await navigator.share({ files: [res.file], title: res.file.name });
      markBackedUp(projectId);
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  await deliverFile(res.file.name, res.file);
  markBackedUp(projectId);
  if (!inNativeShell) toast(t('pkg.saved'), 'info');
}

/**
 * Sicherung: das komplette Projekt samt Medien als .zwiebel-Datei. Am Rechner
 * direkt speichern, auf dem Handy über das Teilen-Menü (z. B. in Dateien/Drive).
 */
export async function backupProject(projectId: ID) {
  if (inHostFrame) return void toast(t('pkg.noHost'), 'warn');
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  if (coarse) return shareProject(projectId);
  if (projectId === getProject().id) await saveToIdb();
  toast(t('pkg.building'), 'info');
  const res = await buildPackage(projectId);
  if (!res) return;
  if (res.missing) toast(t('pkg.missing', { n: res.missing }), 'warn');
  await deliverFile(res.file.name, res.file);
  markBackedUp(projectId);
  toast(t('backup.done'), 'info');
}
