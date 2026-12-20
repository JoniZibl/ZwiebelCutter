/**
 * Eigene Schriften (.ttf, .otf, .woff, .woff2): liegen im Browser-Speicher
 * (IndexedDB) – nicht beim Projekt, damit das Projekt klein bleibt. Ein Text
 * verweist über den Familiennamen „ZCU-<Fingerabdruck>“ auf die Schrift; so
 * ist sie auf jedem Gerät eindeutig und lässt sich mit Projektpaketen und
 * Google Drive mitnehmen. Funktioniert auch im Export-Worker.
 */
import { create } from 'zustand';
import { idbDel, idbGet, idbKeys, idbPut } from '../project/idb';

export interface UserFontMeta {
  id: string;
  /** Anzeigename (aus der Schriftdatei, sonst Dateiname) */
  label: string;
  fileName: string;
  mime: string;
  size: number;
  addedAt: number;
}

export interface UserFont extends UserFontMeta {
  data: ArrayBuffer;
}

export const FONT_EXT = /\.(ttf|otf|woff2?)$/i;
const PREFIX = 'ZCU-';

export const userFamily = (id: string) => `${PREFIX}${id}`;
export const userFontValue = (f: { id: string }) => `"${userFamily(f.id)}", sans-serif`;

/** ID einer eigenen Schrift in einem fontFamily-Wert (oder null) */
export function userFontOf(fontFamily: string): string | null {
  const m = /"ZCU-([0-9a-f]{8,64})"/.exec(fontFamily);
  return m ? m[1] : null;
}

// ------------------------------------------------------------ Liste (für die Oberfläche)

interface FontsState {
  list: UserFontMeta[];
  loaded: boolean;
}
export const useUserFonts = create<FontsState>(() => ({ list: [], loaded: false }));

const strip = ({ id, label, fileName, mime, size, addedAt }: UserFont): UserFontMeta => ({ id, label, fileName, mime, size, addedAt });

export async function refreshUserFonts() {
  const list: UserFontMeta[] = [];
  try {
    for (const k of await idbKeys('fonts')) {
      const f = await idbGet<UserFont>('fonts', k);
      if (f) list.push(strip(f));
    }
  } catch {
    /* kein Speicher */
  }
  list.sort((a, b) => a.label.localeCompare(b.label));
  useUserFonts.setState({ list, loaded: true });
  return list;
}

export const getUserFont = (id: string) => idbGet<UserFont>('fonts', id);

// ------------------------------------------------------------ Hinzufügen

async function fingerprint(buf: ArrayBuffer) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return [...h.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Namen aus der „name“-Tabelle einer TrueType/OpenType-Datei lesen (WOFF/WOFF2 sind gepackt → null) */
export function fontNameFromSfnt(buf: ArrayBuffer): string | null {
  try {
    const v = new DataView(buf);
    const tag = v.getUint32(0);
    // 0x00010000 (TrueType), 'OTTO' (CFF), 'true'
    if (tag !== 0x00010000 && tag !== 0x4f54544f && tag !== 0x74727565) return null;
    const n = v.getUint16(4);
    let off = -1;
    for (let i = 0; i < n; i++) {
      const r = 12 + i * 16;
      if (v.getUint32(r) === 0x6e616d65) off = v.getUint32(r + 8); // 'name'
    }
    if (off < 0) return null;
    const count = v.getUint16(off + 2);
    const strOff = off + v.getUint16(off + 4);
    const found: Record<number, string> = {};
    for (let i = 0; i < count; i++) {
      const r = off + 6 + i * 12;
      const platform = v.getUint16(r);
      const nameId = v.getUint16(r + 6);
      const len = v.getUint16(r + 8);
      const o = strOff + v.getUint16(r + 10);
      if (![1, 4, 16].includes(nameId) || found[nameId]) continue;
      if (platform === 3 || platform === 0) {
        let s = '';
        for (let j = 0; j < len; j += 2) s += String.fromCharCode(v.getUint16(o + j));
        found[nameId] = s;
      } else if (platform === 1) {
        let s = '';
        for (let j = 0; j < len; j++) s += String.fromCharCode(v.getUint8(o + j));
        found[nameId] = s;
      }
    }
    const name = (found[4] || found[16] || found[1] || '').replace(/\0/g, '').trim();
    return name || null;
  } catch {
    return null;
  }
}

function mimeOf(name: string) {
  const ext = name.toLowerCase().split('.').pop();
  return ext === 'woff2' ? 'font/woff2' : ext === 'woff' ? 'font/woff' : ext === 'otf' ? 'font/otf' : 'font/ttf';
}

/**
 * Schrift prüfen und speichern. Gleiche Datei zweimal → dieselbe Schrift.
 * Wirft einen Fehler, wenn der Browser die Datei nicht als Schrift lesen kann.
 */
export async function addUserFont(file: Blob & { name?: string }, opts: { label?: string } = {}): Promise<UserFontMeta> {
  const fileName = file.name ?? 'Schrift.ttf';
  const data = await file.arrayBuffer();
  const id = await fingerprint(data);
  const have = await getUserFont(id);
  if (have) return strip(have);
  // Probe laden: ungültige Dateien gar nicht erst speichern
  const face = new FontFace(`${userFamily(id)}-probe`, data);
  await face.load();
  const label = opts.label || fontNameFromSfnt(data) || fileName.replace(FONT_EXT, '').replace(/[-_]+/g, ' ').trim().replace(/(^|\s)\p{Ll}/gu, (m) => m.toUpperCase()) || 'Schrift';
  const f: UserFont = { id, label, fileName, mime: file.type || mimeOf(fileName), size: data.byteLength, addedAt: Date.now(), data };
  await idbPut('fonts', id, f);
  await refreshUserFonts();
  return strip(f);
}

/** Entfernen; gibt die Schrift zurück, damit „Rückgängig“ sie wieder ablegen kann */
export async function removeUserFont(id: string): Promise<UserFont | undefined> {
  const f = await getUserFont(id);
  await idbDel('fonts', id);
  await refreshUserFonts();
  return f;
}

export async function restoreUserFont(f: UserFont) {
  await idbPut('fonts', f.id, f);
  await refreshUserFonts();
}

// ------------------------------------------------------------ Laden

type FontSet = { add(f: FontFace): void };
const loaded = new Map<string, Promise<boolean>>();

/** Schrift in die FontFaceSet laden (Fenster oder Worker). false = auf diesem Gerät nicht vorhanden */
export function loadUserFont(id: string, set: FontSet = (globalThis as unknown as { document?: { fonts: FontSet } }).document?.fonts ?? (globalThis as unknown as { fonts: FontSet }).fonts): Promise<boolean> {
  let p = loaded.get(id);
  if (!p) {
    p = (async () => {
      const f = await getUserFont(id);
      if (!f) return false;
      const face = new FontFace(userFamily(id), f.data, { display: 'block' });
      await face.load();
      set.add(face);
      return true;
    })();
    p.then((ok) => !ok && loaded.delete(id), () => loaded.delete(id));
    loaded.set(id, p);
  }
  return p;
}
