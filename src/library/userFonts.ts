/**
 * Eigene Schriften (.ttf, .otf, .woff, .woff2): liegen im Browser-Speicher
 * (IndexedDB) – nicht beim Projekt, damit das Projekt klein bleibt.
 *
 * Jede Datei ist ein Schnitt (z. B. „Roboto Bold Italic“). Schnitte derselben
 * Familie werden zusammengefasst: Ein Text verweist auf die Familie
 * „ZCF-<Schlüssel>“, und der Browser nimmt für Fett/Kursiv den passenden
 * Schnitt. Ältere Texte verweisen auf einen einzelnen Schnitt „ZCU-<Fingerabdruck>“
 * – das funktioniert weiter. Beides geht auch im Export-Worker.
 */
import { create } from 'zustand';
import { idbDel, idbGet, idbKeys, idbPut } from '../project/idb';

export interface UserFontMeta {
  id: string;
  /** Anzeigename des Schnitts (aus der Schriftdatei, sonst Dateiname) */
  label: string;
  fileName: string;
  mime: string;
  size: number;
  addedAt: number;
  /** Familienname, z. B. „Roboto“ */
  family: string;
  /** Schlüssel der Familie (aus dem Namen, auf allen Geräten gleich) */
  famKey: string;
  /** CSS-Strichstärke: „400“ oder bei variablen Schriften „100 900“ */
  weight: string;
  style: 'normal' | 'italic';
}

export interface UserFont extends UserFontMeta {
  data: ArrayBuffer;
}

export const FONT_EXT = /\.(ttf|otf|woff2?)$/i;
const PREFIX = 'ZCU-';
const FAM = 'ZCF-';

/** Ein einzelner Schnitt (ältere Projekte) */
export const userFamily = (id: string) => `${PREFIX}${id}`;
export const userFontValue = (f: { id: string }) => `"${userFamily(f.id)}", sans-serif`;
/** Ganze Familie; der echte Name steht als Ersatz dahinter (falls die Schrift auf dem Gerät installiert ist) */
export const familyName = (key: string) => `${FAM}${key}`;
export const familyValue = (f: { famKey: string; family: string }) => `"${familyName(f.famKey)}", "${f.family.replace(/["\\]/g, '')}", sans-serif`;

/** ID eines einzelnen Schnitts in einem fontFamily-Wert (oder null) */
export function userFontOf(fontFamily: string): string | null {
  const m = /"ZCU-([0-9a-f]{8,64})"/.exec(fontFamily);
  return m ? m[1] : null;
}
/** Familienschlüssel in einem fontFamily-Wert (oder null) */
export function userFamilyOf(fontFamily: string): string | null {
  const m = /"ZCF-([0-9a-f]{8})"/.exec(fontFamily);
  return m ? m[1] : null;
}
/** Kurzform für Abgleich und Übertragung: „ZCU-…“ oder „ZCF-…“ */
export function userFontRef(fontFamily: string): string | null {
  const id = userFontOf(fontFamily);
  if (id) return userFamily(id);
  const k = userFamilyOf(fontFamily);
  return k ? familyName(k) : null;
}
/** Passt ein Schnitt zu einer Kurzform? */
export const matchesRef = (f: { id: string; famKey: string }, ref: string) => ref === userFamily(f.id) || ref === familyName(f.famKey);

export function familyKey(name: string) {
  let h = 0x811c9dc5;
  for (const c of name.trim().toLowerCase()) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

// ------------------------------------------------------------ Liste (für die Oberfläche)

interface FontsState {
  list: UserFontMeta[];
  loaded: boolean;
}
export const useUserFonts = create<FontsState>(() => ({ list: [], loaded: false }));

const strip = ({ data: _d, ...meta }: UserFont): UserFontMeta => meta;

/** Alle Schriften samt Daten; ältere Einträge (ohne Familie) werden dabei ergänzt */
export async function allUserFonts(): Promise<UserFont[]> {
  const out: UserFont[] = [];
  try {
    for (const k of await idbKeys('fonts')) {
      let f = await idbGet<UserFont>('fonts', k);
      if (!f) continue;
      if (!f.famKey) {
        f = { ...f, ...(await fontInfo(f.data, f.fileName)), label: f.label };
        await idbPut('fonts', f.id, f).catch(() => {});
      }
      out.push(f);
    }
  } catch {
    /* kein Speicher */
  }
  return out;
}

export async function refreshUserFonts() {
  const list = (await allUserFonts()).map(strip);
  list.sort((a, b) => a.family.localeCompare(b.family) || weightNum(a.weight) - weightNum(b.weight) || (a.style === b.style ? 0 : a.style === 'normal' ? -1 : 1));
  useUserFonts.setState({ list, loaded: true });
  return list;
}

export const getUserFont = (id: string) => idbGet<UserFont>('fonts', id);

/** Alle Schnitte, auf die ein fontFamily-Wert verweist (leer = fehlt auf diesem Gerät) */
export async function facesFor(fontFamily: string): Promise<UserFont[]> {
  const id = userFontOf(fontFamily);
  if (id) {
    const f = await getUserFont(id);
    return f ? [f] : [];
  }
  const key = userFamilyOf(fontFamily);
  if (!key) return [];
  return (await allUserFonts()).filter((f) => f.famKey === key);
}

export interface UserFamily {
  famKey: string;
  family: string;
  faces: UserFontMeta[];
}
/** Schnitte zu Familien zusammenfassen (Reihenfolge der Liste bleibt) */
export function groupFamilies(list: UserFontMeta[]): UserFamily[] {
  const map = new Map<string, UserFamily>();
  for (const f of list) {
    let g = map.get(f.famKey);
    if (!g) map.set(f.famKey, (g = { famKey: f.famKey, family: f.family, faces: [] }));
    g.faces.push(f);
  }
  return [...map.values()];
}

export const weightNum = (w: string) => Number(w.split(' ')[0]) || 400;
export const isVariable = (f: { weight: string }) => f.weight.includes(' ');

// ------------------------------------------------------------ Schriftdatei lesen

type Tables = Map<string, DataView>;

const tagOf = (v: DataView, o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));

function sfntTables(buf: ArrayBuffer): Tables | null {
  const v = new DataView(buf);
  const tag = v.getUint32(0);
  // 0x00010000 (TrueType), 'OTTO' (CFF), 'true'
  if (tag !== 0x00010000 && tag !== 0x4f54544f && tag !== 0x74727565) return null;
  const out: Tables = new Map();
  const n = v.getUint16(4);
  for (let i = 0; i < n; i++) {
    const r = 12 + i * 16;
    const off = v.getUint32(r + 8);
    const len = v.getUint32(r + 12);
    if (off + len <= buf.byteLength) out.set(tagOf(v, r), new DataView(buf, off, len));
  }
  return out;
}

/** WOFF 1: Tabellen sind einzeln mit zlib gepackt – der Browser kann das entpacken */
async function woffTables(buf: ArrayBuffer): Promise<Tables | null> {
  const v = new DataView(buf);
  if (v.getUint32(0) !== 0x774f4646) return null; // 'wOFF'
  const out: Tables = new Map();
  const n = v.getUint16(12);
  const want = new Set(['name', 'OS/2', 'head', 'fvar']);
  for (let i = 0; i < n; i++) {
    const r = 44 + i * 20;
    const tag = tagOf(v, r);
    if (!want.has(tag)) continue;
    const off = v.getUint32(r + 4);
    const comp = v.getUint32(r + 8);
    const orig = v.getUint32(r + 12);
    const raw = buf.slice(off, off + comp);
    if (comp >= orig) out.set(tag, new DataView(raw));
    else if (typeof DecompressionStream !== 'undefined') {
      const ds = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate'));
      out.set(tag, new DataView(await new Response(ds).arrayBuffer()));
    }
  }
  return out;
}

function readNames(t: Tables): Record<number, string> {
  const found: Record<number, string> = {};
  const v = t.get('name');
  if (!v) return found;
  const count = v.getUint16(2);
  const strOff = v.getUint16(4);
  for (let i = 0; i < count; i++) {
    const r = 6 + i * 12;
    const platform = v.getUint16(r);
    const lang = v.getUint16(r + 4);
    const nameId = v.getUint16(r + 6);
    const len = v.getUint16(r + 8);
    const o = strOff + v.getUint16(r + 10);
    if (![1, 2, 4, 16, 17].includes(nameId)) continue;
    // Windows-Englisch bevorzugen, sonst den ersten Eintrag nehmen
    const preferred = platform === 3 && lang === 0x409;
    if (found[nameId] && !preferred) continue;
    let s = '';
    if (platform === 3 || platform === 0) for (let j = 0; j + 1 < len; j += 2) s += String.fromCharCode(v.getUint16(o + j));
    else if (platform === 1) for (let j = 0; j < len; j++) s += String.fromCharCode(v.getUint8(o + j));
    else continue;
    s = s.replace(/\0/g, '').trim();
    if (s) found[nameId] = s;
  }
  return found;
}

/** Namen aus der „name“-Tabelle einer TrueType/OpenType-Datei lesen (WOFF/WOFF2 sind gepackt → null) */
export function fontNameFromSfnt(buf: ArrayBuffer): string | null {
  try {
    const t = sfntTables(buf);
    if (!t) return null;
    const n = readNames(t);
    return n[4] || n[16] || n[1] || null;
  } catch {
    return null;
  }
}

const WEIGHTS: [RegExp, number][] = [
  [/\b(hairline|thin)\b/, 100],
  [/\b(extra|ultra)\s?light\b/, 200],
  [/\b(semi|demi)\s?bold\b/, 600],
  [/\b(extra|ultra)\s?bold\b/, 800],
  [/\b(black|heavy)\b/, 900],
  [/\blight\b/, 300],
  [/\bmedium\b/, 500],
  [/\bbold\b/, 700],
];
const STYLE_WORDS = /\b(hairline|thin|extra|ultra|semi|demi|light|regular|book|normal|medium|bold|black|heavy|italic|oblique|wght|variable|vf|latin|ext|cyrillic|greek|vietnamese|webfont|subset)\b/gi;

/** Schnitt aus einem Namen wie „Roboto-SemiBoldItalic“ erraten (für WOFF2, das sich nicht lesen lässt) */
export function styleFromName(name: string): { family: string; weight: string; style: 'normal' | 'italic' } {
  const spaced = name
    .replace(FONT_EXT, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[-_.[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const low = spaced.toLowerCase();
  let weight = '400';
  for (const [re, w] of WEIGHTS) if (re.test(low)) {
    weight = String(w);
    break;
  }
  if (/\b(wght|variable|vf)\b/.test(low)) weight = '100 900';
  const style = /\b(italic|oblique)\b/.test(low) ? 'italic' : 'normal';
  const family = spaced.replace(STYLE_WORDS, '').replace(/\s+/g, ' ').trim().replace(/(^|\s)\p{Ll}/gu, (m) => m.toUpperCase()) || 'Schrift';
  return { family, weight, style };
}

/** Familie, Schnitt und Anzeigename einer Schriftdatei */
export async function fontInfo(buf: ArrayBuffer, fileName: string): Promise<{ label: string; family: string; famKey: string; weight: string; style: 'normal' | 'italic' }> {
  const guess = styleFromName(fileName);
  let t: Tables | null = null;
  try {
    t = sfntTables(buf) ?? (await woffTables(buf));
  } catch {
    t = null;
  }
  if (!t) {
    const sub = [guess.weight === '400' ? '' : WEIGHT_NAME[weightNum(guess.weight)] ?? '', guess.style === 'italic' ? 'Italic' : ''].join(' ').trim();
    const label = isVariable(guess) ? guess.family : `${guess.family} ${sub || 'Regular'}`;
    return { ...guess, label, famKey: familyKey(guess.family) };
  }
  const n = readNames(t);
  const family = n[16] || n[1] || guess.family;
  const sub = n[17] || n[2] || '';
  let weight = guess.weight;
  let italic = /italic|oblique/i.test(sub) || guess.style === 'italic';
  const os2 = t.get('OS/2');
  if (os2 && os2.byteLength >= 64) {
    let w = os2.getUint16(4);
    if (w > 0 && w < 10) w *= 100;
    if (w >= 1 && w <= 1000) weight = String(w);
    const sel = os2.getUint16(62);
    italic = !!(sel & 0x1) || !!(sel & 0x200);
  } else {
    const head = t.get('head');
    if (head && head.byteLength >= 46) {
      const mac = head.getUint16(44);
      if (mac & 1) weight = '700';
      italic = !!(mac & 2);
    }
  }
  // variable Schrift: Achse „wght“ → ganzer Bereich
  const fvar = t.get('fvar');
  if (fvar && fvar.byteLength >= 16) {
    const axesOff = fvar.getUint16(4);
    const count = fvar.getUint16(8);
    const size = fvar.getUint16(10);
    for (let i = 0; i < count; i++) {
      const o = axesOff + i * size;
      if (o + 20 > fvar.byteLength) break;
      if (tagOf(fvar, o) === 'wght') weight = `${Math.round(fvar.getInt32(o + 4) / 65536)} ${Math.round(fvar.getInt32(o + 12) / 65536)}`;
    }
  }
  const label = n[4] || [family, sub].filter(Boolean).join(' ') || guess.family;
  return { label, family, famKey: familyKey(family), weight, style: italic ? 'italic' : 'normal' };
}

export const WEIGHT_NAME: Record<number, string> = { 100: 'Thin', 200: 'ExtraLight', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black' };

function mimeOf(name: string) {
  const ext = name.toLowerCase().split('.').pop();
  return ext === 'woff2' ? 'font/woff2' : ext === 'woff' ? 'font/woff' : ext === 'otf' ? 'font/otf' : 'font/ttf';
}

// ------------------------------------------------------------ Hinzufügen

async function fingerprint(buf: ArrayBuffer) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return [...h.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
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
  if (have?.famKey) return strip(have);
  // Probe laden: ungültige Dateien gar nicht erst speichern
  const face = new FontFace(`${userFamily(id)}-probe`, data.slice(0));
  await face.load();
  const info = await fontInfo(data, fileName);
  const f: UserFont = { id, ...info, label: opts.label || info.label, fileName, mime: file.type || mimeOf(fileName), size: data.byteLength, addedAt: Date.now(), data };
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

export async function restoreUserFont(f: UserFont | UserFont[]) {
  for (const x of Array.isArray(f) ? f : [f]) await idbPut('fonts', x.id, x);
  await refreshUserFonts();
}

// ------------------------------------------------------------ Laden

type FontSet = { add(f: FontFace): void };
const loaded = new Map<string, Promise<boolean>>();

/**
 * Schnitt in die FontFaceSet laden (Fenster oder Worker): einmal als einzelner
 * Schnitt „ZCU-…“ und einmal als Teil seiner Familie „ZCF-…“ mit Strichstärke
 * und Stil. false = auf diesem Gerät nicht vorhanden.
 */
export function loadUserFont(id: string, set: FontSet = (globalThis as unknown as { document?: { fonts: FontSet } }).document?.fonts ?? (globalThis as unknown as { fonts: FontSet }).fonts): Promise<boolean> {
  let p = loaded.get(id);
  if (!p) {
    p = (async () => {
      const f = await getUserFont(id);
      if (!f) return false;
      const single = new FontFace(userFamily(id), f.data.slice(0), { display: 'block' });
      await single.load();
      set.add(single);
      if (f.famKey) {
        const inFamily = new FontFace(familyName(f.famKey), f.data.slice(0), { display: 'block', weight: f.weight, style: f.style });
        await inFamily.load();
        set.add(inFamily);
      }
      return true;
    })();
    p.then((ok) => !ok && loaded.delete(id), () => loaded.delete(id));
    loaded.set(id, p);
  }
  return p;
}

/** Alle Schnitte laden, auf die ein fontFamily-Wert verweist */
export async function loadUserFontsFor(fontFamily: string, set?: FontSet): Promise<boolean> {
  const faces = await facesFor(fontFamily);
  const ok = await Promise.all(faces.map((f) => loadUserFont(f.id, set).catch(() => false)));
  return ok.some(Boolean);
}
