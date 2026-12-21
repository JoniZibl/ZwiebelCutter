/**
 * Abgleich mit dem eigenen Google Drive (freiwillig).
 *
 * In Drive liegt ein Ordner „ZwiebelCutter“ mit
 *  · je Projekt einer kleinen Datei „Name.zcproj“ (Projekt + Vorschaubild),
 *  · je Medium einer Datei (Originaldatei, einmal pro Medium, von allen Projekten geteilt),
 *  · je eigener Schrift, die ein Projekt verwendet, einer Datei.
 *
 * Projekte werden immer vollständig abgeglichen (sie sind klein); Medien
 * werden im Hintergrund hochgeladen und erst geladen, wenn man ein Projekt
 * öffnet, dem sie fehlen. Bei Änderungen auf zwei Geräten gleichzeitig geht
 * nichts verloren: die Drive-Fassung wird als Kopie behalten.
 */
import { create } from 'zustand';
import { uid } from '../core/defaults';
import type { ID, Project } from '../core/types';
import { t } from '../i18n';
import { mediaSources, persistHandles, registerFile } from '../media/registry';
import { requestThumbs } from '../media/thumbnails';
import { requestWaveform } from '../media/waveform';
import { idbDel, idbGet, idbKeys, idbPut } from '../project/idb';
import { activateProject, projectEvents, type StoredProject } from '../project/persistence';
import { inHostFrame } from '../platform/host';
import { getProject, useProjectStore } from '../state/projectStore';
import { toast } from '../state/toastStore';
import { projectFonts } from '../library/fonts';
import { addUserFont, allUserFonts, matchesRef, userFontRef } from '../library/userFonts';
import * as D from './drive';
import { decide, fingerprint, safeName } from './plan';

const SETTINGS_KEY = 'zc.cloud';
const GONE_KEY = 'zc.cloud.gone';

interface Settings {
  enabled: boolean;
  account: { name: string; email: string } | null;
  media: boolean;
  lastSync: number | null;
}

/** Was in Drive über ein Projekt bekannt ist */
export interface RemoteProject {
  pid: ID;
  fileId: string;
  hash: string;
}

/** Abgleichstand eines Projekts auf diesem Gerät */
interface Base {
  fileId: string;
  hash: string;
}

export type CloudStatus = 'off' | 'login' | 'idle' | 'syncing' | 'error' | 'offline';

export interface Transfer {
  dir: 'up' | 'down';
  name: string;
  done: number;
  total: number;
  /** weitere Dateien in der Warteschlange */
  left: number;
}

interface CloudState extends Settings {
  status: CloudStatus;
  error: string | null;
  remote: Record<ID, RemoteProject>;
  /** Medien-IDs, die schon in Drive liegen */
  remoteMedia: Record<ID, string>;
  transfer: Transfer | null;
  /** Medien, die noch hochgeladen werden müssen, aber gerade nicht greifbar sind */
  waiting: number;
  /** Projekte, deren Stand in Drive mit diesem Gerät übereinstimmt */
  synced: Record<ID, boolean>;
  /** Drive-Ordner „ZwiebelCutter“ (zum Öffnen in Drive) */
  folder: string | null;
  set: (p: Partial<CloudState>) => void;
}

function loadSettings(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    return { enabled: !!s.enabled, account: s.account ?? null, media: s.media !== false, lastSync: s.lastSync ?? null };
  } catch {
    return { enabled: false, account: null, media: true, lastSync: null };
  }
}

export const useCloud = create<CloudState>((set) => {
  const s = loadSettings();
  return {
    ...s,
    status: s.enabled ? (D.hasToken() ? 'idle' : 'login') : 'off',
    error: null,
    remote: {},
    remoteMedia: {},
    transfer: null,
    waiting: 0,
    synced: {},
    folder: null,
    set: (p) => set(p),
  };
});

const cloud = () => useCloud.getState();

useCloud.subscribe((s, prev) => {
  if (s.enabled === prev.enabled && s.account === prev.account && s.media === prev.media && s.lastSync === prev.lastSync) return;
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ enabled: s.enabled, account: s.account, media: s.media, lastSync: s.lastSync } satisfies Settings));
  } catch {
    /* ignorieren */
  }
});

/** Funktion nutzbar? (Client-ID vorhanden, nicht im Claude-Rahmen) */
export function cloudAvailable() {
  return !!D.clientId() && !inHostFrame;
}

export const cloudConfigured = () => !!D.clientId();

const gone = (): ID[] => {
  try {
    return JSON.parse(localStorage.getItem(GONE_KEY) || '[]');
  } catch {
    return [];
  }
};
const setGone = (ids: ID[]) => localStorage.setItem(GONE_KEY, JSON.stringify(ids));

const baseKey = (pid: ID) => `cloud:${pid}`;
const hashOf = (p: Project) => fingerprint(JSON.stringify(p));

let folderId: string | null = null;

// ------------------------------------------------------------ Anmeldung

/**
 * Verbinden (Nutzergeste nötig: öffnet Googles Anmeldefenster).
 * `auto`: stille Erneuerung beim Klicken – scheitert sie, bleibt es ohne Rückfrage beim Knopf „Erneut verbinden“.
 */
let connecting: Promise<boolean> | null = null;
export function connect(quiet = false, auto = false): Promise<boolean> {
  // läuft schon eine Anmeldung (z. B. stille Erneuerung beim selben Klick), auf sie warten
  connecting ??= doConnect(quiet, auto).finally(() => (connecting = null));
  return connecting;
}

async function doConnect(quiet: boolean, auto: boolean): Promise<boolean> {
  const st = cloud();
  try {
    await D.signIn({ hint: st.account?.email, quiet: quiet && !!st.account });
  } catch (e) {
    const m = (e as Error).message;
    if (auto) {
      autoFailed = true;
      if (!D.hasToken()) cloud().set({ status: 'login' });
      return false;
    }
    if (quiet && m !== 'popup-blocked') return doConnect(false, false);
    if (m === 'closed' || m === 'access_denied' || m === 'denied') return false;
    toast(m === 'popup-blocked' ? t('cloud.popupBlocked') : m === 'no-client' ? t('cloud.noClient') : t('cloud.loginFailed', { msg: m }), 'error');
    return false;
  }
  try {
    const me = await D.whoAmI();
    if (st.account && st.account.email !== me.email) {
      // anderes Konto: Abgleichstände gehören zum alten Konto
      await forgetBases();
      folderId = null;
    }
    cloud().set({ enabled: true, account: me, status: 'idle', error: null });
  } catch (e) {
    cloud().set({ status: 'error', error: (e as Error).message });
    return false;
  }
  autoFailed = false;
  void syncNow().then(() => fetchMissingMedia());
  return true;
}

// ------------------------------------------------------------ Stille Erneuerung

/** So lange vor dem Ablauf wird schon erneuert */
const RENEW_BEFORE = 5 * 60_000;
let autoFailed = false;
let renewing = false;
let lastTry = 0;

/** Muss die Anmeldung erneuert werden? (nur mit bekanntem Konto, höchstens einmal pro Minute) */
export function needsRenew(now = Date.now()) {
  const st = cloud();
  return st.enabled && !!st.account && !autoFailed && !renewing && cloudAvailable() && D.tokenLeft() < RENEW_BEFORE && now - lastTry > 60_000;
}

/**
 * Beim nächsten Klick still erneuern: Googles Fenster öffnet sich kurz und schließt sich
 * sofort (die Zustimmung besteht ja schon). Browser erlauben das Fenster nur bei einem Klick.
 */
export async function renewOnGesture(): Promise<boolean> {
  if (!needsRenew()) return false;
  renewing = true;
  lastTry = Date.now();
  try {
    return await connect(true, true);
  } finally {
    renewing = false;
  }
}

export async function disconnect() {
  await D.signOut();
  await forgetBases();
  folderId = null;
  abortTransfers();
  cloud().set({ enabled: false, account: null, status: 'off', error: null, remote: {}, remoteMedia: {}, synced: {}, folder: null, transfer: null, waiting: 0, lastSync: null });
}

async function forgetBases() {
  for (const k of await idbKeys('meta')) if (k.startsWith('cloud:')) await idbDel('meta', k);
}

// ------------------------------------------------------------ Abgleich

let running: Promise<void> | null = null;
let again = false;

/** Alles abgleichen (Projekte sofort, Medien im Hintergrund) */
export function syncNow(): Promise<void> {
  const st = cloud();
  if (!st.enabled || !cloudAvailable()) return Promise.resolve();
  if (!D.hasToken()) {
    st.set({ status: 'login' });
    return Promise.resolve();
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    st.set({ status: 'offline' });
    return Promise.resolve();
  }
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await syncOnce();
    } while (again);
  })().finally(() => (running = null));
  return running;
}

async function syncOnce() {
  const st = cloud();
  st.set({ status: 'syncing', error: null });
  try {
    folderId ??= await D.ensureFolder();
    const [files, media] = await Promise.all([D.listIn(folderId, 'project'), D.listIn(folderId, 'media')]);
    const remote: Record<ID, RemoteProject> = {};
    for (const f of files) {
      const pid = f.appProperties?.pid;
      if (!pid) continue;
      // doppelte Dateien (zwei Geräte legten gleichzeitig an): die neueste zählt
      if (remote[pid] && (files.find((x) => x.id === remote[pid].fileId)?.modifiedTime ?? '') > (f.modifiedTime ?? '')) continue;
      remote[pid] = { pid, fileId: f.id, hash: f.appProperties?.h ?? '' };
    }
    const remoteMedia: Record<ID, string> = {};
    for (const f of media) if (f.appProperties?.mid) remoteMedia[f.appProperties.mid] = f.id;

    // 1. Löschungen von diesem Gerät nachholen
    const g = gone();
    let deleted = false;
    for (const pid of g) {
      if (remote[pid]) {
        await D.trash(remote[pid].fileId).catch(() => {});
        delete remote[pid];
        deleted = true;
      }
      await idbDel('meta', baseKey(pid));
    }
    if (g.length) setGone([]);

    // 2. Projekte abgleichen
    const localIds = (await idbKeys('projects')).filter((id) => !g.includes(id));
    const all = new Set<ID>([...localIds, ...Object.keys(remote)]);
    const synced: Record<ID, boolean> = {};
    const cur = getProject().id;
    for (const pid of all) {
      const stored = await idbGet<StoredProject>('projects', pid);
      const base = await idbGet<Base>('meta', baseKey(pid));
      const r = remote[pid];
      if (stored && isEmpty(stored.project) && pid !== cur && !r) continue;
      const lh = stored ? hashOf(stored.project) : undefined;
      // War hier schon abgeglichen, fehlt aber in Drive: wurde auf einem anderen Gerät gelöscht.
      // Ohne Änderungen hier → auch hier löschen (liegt 30 Tage im Drive-Papierkorb), sonst neu hochladen.
      if (stored && !r && base) {
        await idbDel('meta', baseKey(pid));
        if (lh === base.hash && pid !== cur) {
          await idbDel('projects', pid);
          await idbDel('handles', pid);
          continue;
        }
      }
      const action = decide(lh, r?.hash, r || !base ? base?.hash : undefined);
      if (action === 'push' && stored) {
        // kurz vor dem Überschreiben nochmal nachsehen: hat ein anderes Gerät inzwischen gespeichert?
        if (r) {
          const now = await D.getMeta(r.fileId).catch(() => null);
          if (now && (now.appProperties?.h ?? '') !== r.hash) {
            const fresh = { ...r, hash: now.appProperties?.h ?? '' };
            await keepBoth(stored, fresh);
            again = true;
          }
        }
        const f = await pushProject(stored, r?.fileId);
        remote[pid] = { pid, fileId: f.id, hash: lh! };
        synced[pid] = true;
      } else if (action === 'pull' && r) {
        if (pid === cur && stored) {
          offerReload(r);
        } else {
          await pullProject(r);
          synced[pid] = true;
        }
      } else if (action === 'same' && r) {
        await idbPut('meta', baseKey(pid), { fileId: r.fileId, hash: r.hash } satisfies Base);
        synced[pid] = true;
      } else if (action === 'conflict' && stored && r) {
        await keepBoth(stored, r);
        const f = await pushProject(stored, r.fileId);
        remote[pid] = { pid, fileId: f.id, hash: lh! };
        synced[pid] = true;
        again = true; // die Kopie hochladen
      }
    }

    // 3. eigene Schriften der Projekte: fehlende hochladen, fehlende holen
    await syncFonts().catch((e) => console.warn('Schriften-Abgleich', e));

    // 4. Medien, die kein Projekt mehr braucht, aufräumen (nur nach Löschungen)
    if (deleted) await sweepMedia(remoteMedia);

    cloud().set({ remote, remoteMedia, synced, folder: folderId, status: 'idle', lastSync: Date.now() });
    projectEvents.changed.forEach((f) => f());
    void pumpUploads();
  } catch (e) {
    if (e instanceof D.AuthNeeded) return void cloud().set({ status: 'login' });
    console.warn('Drive-Abgleich fehlgeschlagen', e);
    cloud().set({ status: navigator.onLine === false ? 'offline' : 'error', error: (e as Error).message });
  }
}

/** Eigene Schriften, die Projekte verwenden, mit Drive abgleichen (klein, daher direkt) */
async function syncFonts() {
  const refs = new Set<string>();
  for (const pid of await idbKeys('projects')) {
    const s = await idbGet<StoredProject>('projects', pid);
    if (s) for (const fam of projectFonts(s.project)) {
      const r = userFontRef(fam);
      if (r) refs.add(r);
    }
  }
  if (!refs.size) return;
  const local = await allUserFonts();
  const used = (f: { id: string; famKey: string }) => [...refs].some((r) => matchesRef(f, r));
  const remote = (await D.listIn(folderId!, 'font')).filter((f) => f.appProperties?.fid);
  const remoteIds = new Set(remote.map((f) => f.appProperties!.fid));
  // hochladen: benutzte Schnitte, die in Drive fehlen (bei Familien alle Schnitte)
  for (const f of local) {
    if (!used(f) || remoteIds.has(f.id)) continue;
    await D.putSmall(
      { name: `${f.id}-${safeName(f.fileName)}`, parents: [folderId!], appProperties: { zc: 'font', fid: f.id, fam: f.famKey, label: f.label.slice(0, 60) } },
      new Blob([f.data], { type: f.mime || 'font/ttf' }),
    );
  }
  // holen: benutzte Schnitte, die hier fehlen
  const localIds = new Set(local.map((f) => f.id));
  for (const r of remote) {
    const fid = r.appProperties!.fid;
    if (localIds.has(fid) || !used({ id: fid, famKey: r.appProperties?.fam ?? '' })) continue;
    const parts: Uint8Array[] = [];
    await D.download(r.id, (c) => void parts.push(c));
    const name = (r.name ?? 'Schrift.ttf').replace(/^[0-9a-f]+-/, '');
    await addUserFont(new File(parts as BlobPart[], name), { label: r.appProperties?.label }).catch(() => {});
  }
}

function isEmpty(p: Project) {
  return !Object.keys(p.media).length && Object.values(p.timelines).every((tl) => !Object.keys(tl.clips).length);
}

async function pushProject(s: StoredProject, fileId?: string): Promise<D.DriveFile> {
  const p = s.project;
  const h = hashOf(p);
  const body = new Blob([JSON.stringify({ format: 'zwiebelcutter-cloud', version: 1, savedAt: s.savedAt, playhead: s.playhead, thumb: s.thumb, project: p })], { type: 'application/json' });
  const f = await D.putSmall(
    { name: `${safeName(p.name)}.zcproj`, parents: [folderId!], mimeType: 'application/json', appProperties: { zc: 'project', pid: p.id, h } },
    body,
    fileId,
  );
  await idbPut('meta', baseKey(p.id), { fileId: f.id, hash: h } satisfies Base);
  return f;
}

interface CloudFile {
  format: 'zwiebelcutter-cloud';
  savedAt: number;
  playhead: number;
  thumb?: string;
  project: Project;
}

async function fetchRemote(r: RemoteProject) {
  const c = await D.getJson<CloudFile>(r.fileId);
  if (c?.format !== 'zwiebelcutter-cloud' || !c.project?.timelines) throw new Error(t('cloud.badFile'));
  return c;
}

async function pullProject(r: RemoteProject) {
  const c = await fetchRemote(r);
  await idbPut('projects', r.pid, { project: c.project, savedAt: c.savedAt || Date.now(), playhead: c.playhead || 0, thumb: c.thumb } satisfies StoredProject);
  await idbPut('meta', baseKey(r.pid), { fileId: r.fileId, hash: hashOf(c.project) } satisfies Base);
  return c;
}

/** Konflikt: Drive-Fassung als eigenes Projekt behalten, die hiesige gewinnt den Platz */
async function keepBoth(local: StoredProject, r: RemoteProject) {
  const c = await fetchRemote(r);
  const id = uid('p');
  const copy: Project = { ...c.project, id, name: t('cloud.conflictName', { name: c.project.name }) };
  await idbPut('projects', id, { project: copy, savedAt: c.savedAt || Date.now(), playhead: c.playhead || 0, thumb: c.thumb } satisfies StoredProject);
  const handles = await idbGet('handles', local.project.id);
  if (handles) await idbPut('handles', id, handles);
  toast(t('cloud.conflict', { name: copy.name }), 'warn');
}

let offered = '';
function offerReload(r: RemoteProject) {
  if (offered === r.hash) return;
  offered = r.hash;
  toast(t('cloud.newer'), 'info', {
    label: t('cloud.load'),
    run: async () => {
      const c = await pullProject(r);
      await activateProject(c.project, c.playhead || 0, c.thumb);
      void fetchMissingMedia();
    },
  });
}

async function sweepMedia(remoteMedia: Record<ID, string>) {
  const used = new Set<ID>();
  for (const id of await idbKeys('projects')) {
    const s = await idbGet<StoredProject>('projects', id);
    for (const m of Object.keys(s?.project.media ?? {})) used.add(m);
  }
  for (const [mid, fid] of Object.entries(remoteMedia)) {
    if (used.has(mid)) continue;
    await D.trash(fid).catch(() => {});
    delete remoteMedia[mid];
  }
}

// ------------------------------------------------------------ Medien

let ctl: AbortController | null = null;
let pumping = false;

function abortTransfers() {
  ctl?.abort();
  ctl = null;
}

/** Datei eines Mediums greifbar? (geöffnetes Projekt, Browser-Speicher, oder Datei mit bestehender Berechtigung) */
async function mediaBlob(pid: ID, mid: ID): Promise<Blob | null> {
  if (pid === getProject().id) {
    const b = mediaSources.getBlob(mid);
    if (b) return b;
  }
  const rec = (await idbGet<Record<ID, FileSystemFileHandle>>('handles', pid)) ?? {};
  const h = rec[mid] as (FileSystemFileHandle & { queryPermission?: (o: object) => Promise<PermissionState> }) | undefined;
  if (!h) return null;
  try {
    if (h.queryPermission && (await h.queryPermission({ mode: 'read' })) !== 'granted') return null;
    return await h.getFile();
  } catch {
    return null;
  }
}

/** Fehlende Medien hochladen, das geöffnete Projekt zuerst */
let pumpAgain = false;
async function pumpUploads(): Promise<void> {
  if (!cloud().media || !folderId) return;
  if (pumping) {
    pumpAgain = true;
    return;
  }
  pumping = true;
  pumpAgain = false;
  try {
    const cur = getProject().id;
    const ids = [cur, ...(await idbKeys('projects')).filter((x) => x !== cur)];
    const todo: { pid: ID; mid: ID; name: string; mime: string }[] = [];
    const seen = new Set<ID>();
    for (const pid of ids) {
      // das geöffnete Projekt so, wie es gerade ist (frisch importierte Dateien sofort)
      const media = pid === cur ? getProject().media : (await idbGet<StoredProject>('projects', pid))?.project.media;
      for (const m of Object.values(media ?? {})) {
        if (seen.has(m.id) || cloud().remoteMedia[m.id] || m.status === 'unsupported') continue;
        seen.add(m.id);
        todo.push({ pid, mid: m.id, name: m.name, mime: m.mime });
      }
    }
    let waiting = 0;
    for (let i = 0; i < todo.length; i++) {
      if (!cloud().enabled || !cloud().media) break;
      const it = todo[i];
      const blob = await mediaBlob(it.pid, it.mid);
      if (!blob) {
        waiting++;
        continue;
      }
      ctl = new AbortController();
      cloud().set({ transfer: { dir: 'up', name: it.name, done: 0, total: blob.size, left: todo.length - i - 1 } });
      const f = await D.putLarge(
        { name: `${it.mid}-${safeName(it.name)}`, parents: [folderId!], appProperties: { zc: 'media', mid: it.mid } },
        blob.type ? blob : new Blob([blob], { type: it.mime || 'application/octet-stream' }),
        (done) => cloud().set({ transfer: { dir: 'up', name: it.name, done, total: blob.size, left: todo.length - i - 1 } }),
        ctl.signal,
      );
      cloud().set({ remoteMedia: { ...cloud().remoteMedia, [it.mid]: f.id } });
    }
    cloud().set({ waiting });
  } catch (e) {
    if (e instanceof D.AuthNeeded) cloud().set({ status: 'login' });
    else if ((e as Error).name !== 'AbortError') {
      console.warn('Hochladen fehlgeschlagen', e);
      cloud().set({ status: 'error', error: (e as Error).message });
    }
  } finally {
    pumping = false;
    ctl = null;
    cloud().set({ transfer: null });
  }
  if (pumpAgain && cloud().status !== 'login' && cloud().status !== 'error') return pumpUploads();
}

/** Medien des geöffneten Projekts, die hier fehlen, aus Drive laden */
export async function fetchMissingMedia() {
  const st = cloud();
  if (!st.enabled || !D.hasToken()) return;
  const p = getProject();
  const missing = Object.values(p.media).filter((m) => !mediaSources.has(m.id) && st.remoteMedia[m.id]);
  if (!missing.length) return;
  let root: FileSystemDirectoryHandle;
  try {
    root = await (await navigator.storage.getDirectory()).getDirectoryHandle('cloud', { create: true });
  } catch {
    return;
  }
  const rec = (await idbGet<Record<ID, FileSystemFileHandle>>('handles', p.id)) ?? {};
  for (let i = 0; i < missing.length; i++) {
    const m = missing[i];
    if (getProject().id !== p.id) return;
    const name = `${m.id}-${safeName(m.name)}`;
    try {
      let h = await root.getFileHandle(name).catch(() => null);
      let file = h ? await h.getFile() : null;
      if (!h || !file || file.size !== m.size) {
        h = await root.getFileHandle(name, { create: true });
        const w = await h.createWritable();
        cloud().set({ transfer: { dir: 'down', name: m.name, done: 0, total: m.size, left: missing.length - i - 1 } });
        ctl = new AbortController();
        try {
          await D.download(cloud().remoteMedia[m.id], (c) => w.write(c as FileSystemWriteChunkType), (done) => cloud().set({ transfer: { dir: 'down', name: m.name, done, total: m.size, left: missing.length - i - 1 } }), ctl.signal);
          await w.close();
        } catch (e) {
          await w.abort().catch(() => {});
          throw e;
        }
        file = await h.getFile();
      }
      if (getProject().id !== p.id) return;
      registerFile(m.id, file.type ? file : new File([file], m.name, { type: m.mime }), h);
      rec[m.id] = h;
      requestThumbs(p.media[m.id]);
      requestWaveform(p.media[m.id]);
    } catch (e) {
      if (e instanceof D.AuthNeeded) return void cloud().set({ status: 'login', transfer: null });
      if ((e as Error).name === 'AbortError') break;
      console.warn('Herunterladen fehlgeschlagen', m.name, e);
      toast(t('cloud.downloadFailed', { name: m.name }), 'error');
    }
  }
  ctl = null;
  cloud().set({ transfer: null });
  await idbPut('handles', p.id, rec);
  await persistHandles(p.id, Object.keys(rec)).catch(() => {});
}

// ------------------------------------------------------------ Löschen

/** Projekt wurde hier gelöscht → in Drive in den Papierkorb (beim nächsten Abgleich) */
export function forgetRemote(pid: ID) {
  if (!cloud().enabled) return;
  setGone([...new Set([...gone(), pid])]);
  void syncNow();
}

// ------------------------------------------------------------ Start

let pushTimer = 0;
let started = false;

/** Automatischer Abgleich: nach dem Speichern, beim Öffnen, wenn das Netz zurück ist */
export function startCloud() {
  if (started) return;
  started = true;
  projectEvents.saved.add(() => {
    if (!cloud().enabled) return;
    clearTimeout(pushTimer);
    pushTimer = window.setTimeout(() => void syncNow(), 4000);
  });
  projectEvents.activated.add(() => {
    if (!cloud().enabled) return;
    void (async () => {
      if (!Object.keys(cloud().remoteMedia).length) await syncNow();
      await fetchMissingMedia();
    })();
  });
  projectEvents.deleted.add((pid) => forgetRemote(pid));
  // abgelaufene Anmeldung beim nächsten Klick still erneuern
  window.addEventListener(
    'click',
    (e) => {
      // eigene Anmeldeknöpfe erledigen das selbst
      if ((e.target as Element | null)?.closest?.('[data-cloud-login],[data-testid="cloud-connect"],[data-testid="cloud-reconnect"]')) return;
      void renewOnGesture();
    },
    true,
  );
  // frisch importierte Dateien gleich hochladen (nicht erst beim nächsten Abgleich)
  let upTimer = 0;
  useProjectStore.subscribe((s, prev) => {
    if (s.project.media === prev.project.media || s.project.id !== prev.project.id || !cloud().enabled || !cloud().media) return;
    if (!Object.keys(s.project.media).some((id) => !prev.project.media[id])) return;
    clearTimeout(upTimer);
    upTimer = window.setTimeout(() => {
      if (!D.hasToken()) return void cloud().set({ status: 'login' });
      if (folderId) void pumpUploads();
      else void syncNow();
    }, 1500);
  });
  window.addEventListener('online', () => void syncNow());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && cloud().enabled && Date.now() - (cloud().lastSync ?? 0) > 60_000) void syncNow();
  });
  if (cloud().enabled) void syncNow();
}

// Hilfen für die Tests
export const __cloud = { syncNow, fetchMissingMedia, pumpUploads: () => pumpUploads(), resetRenew: () => ((autoFailed = false), (lastTry = 0)) };
