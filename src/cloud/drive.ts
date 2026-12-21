/**
 * Google Drive ohne eigenen Server: Anmeldung über Googles OAuth-Seite im
 * Popup (Implicit Flow, nur Zugriffstoken, kein Passwort, kein Client-Secret)
 * und die Drive-REST-Schnittstelle direkt aus dem Browser.
 *
 * Berechtigung: nur `drive.file` – ZwiebelCutter sieht ausschließlich Dateien,
 * die es selbst angelegt hat, nie den Rest deines Drive.
 */

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
export const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
/** Hochladen in Stücken (Vielfaches von 256 KiB, wie Drive es verlangt) */
const CHUNK = (() => {
  // für Tests kleiner einstellbar (muss ein Vielfaches von 256 KiB sein)
  const n = Number(globalThis.localStorage?.getItem('zc.cloud.chunk'));
  return n > 0 && n % 262144 === 0 ? n : 8 * 1024 * 1024;
})();

const TOKEN_KEY = 'zc.cloud.tok';
const CLIENT_KEY = 'zc.cloud.clientId';

export class AuthNeeded extends Error {
  constructor() {
    super('auth');
  }
}

// ------------------------------------------------------------ Client-ID

/** Client-ID: beim Bauen hinterlegt (VITE_GOOGLE_CLIENT_ID) oder selbst eingetragen */
export function clientId(): string {
  try {
    const own = localStorage.getItem(CLIENT_KEY)?.trim();
    if (own) return own;
  } catch {
    /* kein Speicher */
  }
  return (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() ?? '';
}

export function setOwnClientId(id: string) {
  if (id.trim()) localStorage.setItem(CLIENT_KEY, id.trim());
  else localStorage.removeItem(CLIENT_KEY);
}

export const ownClientId = () => localStorage.getItem(CLIENT_KEY) ?? '';

/** Rücksprungadresse: kleine statische Seite neben index.html */
export function redirectUri() {
  return new URL('oauth.html', location.href.split('#')[0].split('?')[0]).href;
}

// ------------------------------------------------------------ Token

interface Tok {
  t: string;
  exp: number;
}

// Der Zugang wird im localStorage gemerkt, damit er Tabs und Neustarts übersteht
// (Google begrenzt ihn ohnehin auf etwa eine Stunde).
let token: Tok | null = null;
try {
  const s = localStorage.getItem(TOKEN_KEY) ?? sessionStorage.getItem(TOKEN_KEY);
  if (s) token = JSON.parse(s);
  sessionStorage.removeItem(TOKEN_KEY);
} catch {
  /* ignorieren */
}

function storeToken() {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, JSON.stringify(token));
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignorieren */
  }
}

/** Millisekunden, bis der Zugang abläuft (0 = keiner) */
export function tokenLeft() {
  return token ? Math.max(0, token.exp - Date.now()) : 0;
}

export function hasToken() {
  return !!token && token.exp > Date.now() + 30_000;
}

export function dropToken() {
  token = null;
  storeToken();
}

/**
 * Anmeldung im Popup. Muss aus einer Nutzergeste heraus aufgerufen werden
 * (sonst blockiert der Browser das Fenster). `quiet`: ohne erneute Rückfrage,
 * wenn die Zustimmung schon besteht – das Fenster schließt sich dann sofort.
 */
export function signIn(opts: { hint?: string; quiet?: boolean } = {}): Promise<void> {
  const cid = clientId();
  if (!cid) return Promise.reject(new Error('no-client'));
  const state = crypto.randomUUID();
  const q = new URLSearchParams({
    client_id: cid,
    redirect_uri: redirectUri(),
    response_type: 'token',
    scope: SCOPE,
    include_granted_scopes: 'true',
    state,
  });
  if (opts.hint) q.set('login_hint', opts.hint);
  if (opts.quiet) q.set('prompt', 'none');
  else q.set('prompt', 'select_account');
  const w = opts.quiet ? 360 : 500,
    h = opts.quiet ? 220 : 640;
  const left = Math.max(0, (screen.width - w) / 2),
    top = Math.max(0, (screen.height - h) / 2);
  const popup = window.open(`${AUTH_URL}?${q}`, 'zc-google', `popup,width=${w},height=${h},left=${left},top=${top}`);
  if (!popup) return Promise.reject(new Error('popup-blocked'));
  return new Promise((resolve, reject) => {
    let done = false;
    const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('zc-oauth') : null;
    const finish = (err?: Error) => {
      if (done) return;
      done = true;
      bc?.close();
      window.removeEventListener('message', onMsg);
      clearInterval(poll);
      if (err) reject(err);
      else resolve();
    };
    const handle = (d: { type?: string; state?: string; token?: string; expires?: string; error?: string }) => {
      if (d?.type !== 'zc-oauth' || d.state !== state) return;
      if (d.error || !d.token) return finish(new Error(d.error || 'denied'));
      token = { t: d.token, exp: Date.now() + Number(d.expires || 3600) * 1000 };
      storeToken();
      finish();
    };
    const onMsg = (e: MessageEvent) => e.origin === location.origin && handle(e.data);
    window.addEventListener('message', onMsg);
    if (bc) bc.onmessage = (e) => handle(e.data);
    // Fenster ohne Ergebnis geschlossen → abgebrochen. Mit Cross-Origin-Opener-Policy meldet der
    // Browser das Fenster sofort als „geschlossen“ – dann nur nach einer langen Frist aufgeben.
    let seenOpen = false;
    let closedSince = 0;
    const t0 = Date.now();
    const poll = window.setInterval(() => {
      let closed = false;
      try {
        closed = popup.closed;
      } catch {
        /* ignorieren */
      }
      if (!closed) {
        seenOpen = true;
        closedSince = 0;
        return;
      }
      if (!seenOpen) {
        if (Date.now() - t0 > 5 * 60_000) finish(new Error('closed'));
        return;
      }
      closedSince ||= Date.now();
      if (Date.now() - closedSince > 1500) finish(new Error('closed'));
    }, 400);
  });
}

export async function signOut() {
  const t = token?.t;
  dropToken();
  if (t) await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(t)}`, { method: 'POST' }).catch(() => {});
}

// ------------------------------------------------------------ REST

async function api(url: string, init: RequestInit = {}): Promise<Response> {
  if (!hasToken()) throw new AuthNeeded();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token!.t}`);
  const r = await fetch(url, { ...init, headers });
  if (r.status === 401) {
    dropToken();
    throw new AuthNeeded();
  }
  if (!r.ok && r.status !== 308) {
    let msg = `Drive ${r.status}`;
    try {
      const j = await r.clone().json();
      msg = j?.error?.message ? `Drive: ${j.error.message}` : msg;
    } catch {
      /* ignorieren */
    }
    const e = new Error(msg) as Error & { status?: number };
    e.status = r.status;
    throw e;
  }
  return r;
}

export interface DriveFile {
  id: string;
  name: string;
  size?: string;
  modifiedTime?: string;
  appProperties?: Record<string, string>;
}

const FIELDS = 'id,name,size,modifiedTime,appProperties';

export async function whoAmI(): Promise<{ name: string; email: string }> {
  const r = await api(`${API}/about?fields=user(displayName,emailAddress)`);
  const j = await r.json();
  return { name: j.user?.displayName ?? '', email: j.user?.emailAddress ?? '' };
}

export async function listFiles(q: string): Promise<DriveFile[]> {
  const out: DriveFile[] = [];
  let page = '';
  do {
    const u = new URLSearchParams({ q, fields: `nextPageToken,files(${FIELDS})`, pageSize: '1000', spaces: 'drive' });
    if (page) u.set('pageToken', page);
    const j = await (await api(`${API}/files?${u}`)).json();
    out.push(...(j.files ?? []));
    page = j.nextPageToken ?? '';
  } while (page);
  return out;
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

/** Ordner „ZwiebelCutter“ im eigenen Drive (wird bei Bedarf angelegt) */
export async function ensureFolder(): Promise<string> {
  const found = await listFiles(`mimeType='${FOLDER_MIME}' and trashed=false and appProperties has { key='zc' and value='root' }`);
  if (found[0]) return found[0].id;
  const r = await api(`${API}/files?fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'ZwiebelCutter', mimeType: FOLDER_MIME, appProperties: { zc: 'root' } }),
  });
  return (await r.json()).id;
}

export async function listIn(folder: string, kind: 'project' | 'media' | 'font'): Promise<DriveFile[]> {
  return listFiles(`'${esc(folder)}' in parents and trashed=false and appProperties has { key='zc' and value='${kind}' }`);
}

function multipart(meta: object, body: Blob) {
  const b = `zc${crypto.randomUUID().replace(/-/g, '')}`;
  const blob = new Blob(
    [`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${body.type || 'application/octet-stream'}\r\n\r\n`, body, `\r\n--${b}--`],
  );
  return { blob, type: `multipart/related; boundary=${b}` };
}

/** Kleine Datei (Projekt) anlegen oder ersetzen */
export async function putSmall(meta: { name: string; parents?: string[]; appProperties: Record<string, string>; mimeType?: string }, body: Blob, id?: string): Promise<DriveFile> {
  const m = id ? { name: meta.name, appProperties: meta.appProperties } : meta;
  const { blob, type } = multipart(m, body);
  const url = id ? `${UPLOAD}/files/${id}?uploadType=multipart&fields=${FIELDS}` : `${UPLOAD}/files?uploadType=multipart&fields=${FIELDS}`;
  const r = await api(url, { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': type }, body: blob });
  return r.json();
}

/** Große Datei (Medium) fortsetzbar hochladen, mit Fortschritt */
export async function putLarge(
  meta: { name: string; parents: string[]; appProperties: Record<string, string> },
  body: Blob,
  onProgress?: (sent: number) => void,
  signal?: AbortSignal,
): Promise<DriveFile> {
  const type = body.type || 'application/octet-stream';
  const start = await api(`${UPLOAD}/files?uploadType=resumable&fields=${FIELDS}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': type, 'X-Upload-Content-Length': String(body.size) },
    body: JSON.stringify({ ...meta, mimeType: type }),
    signal,
  });
  const session = start.headers.get('Location');
  if (!session) throw new Error('Drive: keine Upload-Adresse');
  let off = 0;
  if (body.size === 0) {
    const r = await api(session, { method: 'PUT', headers: { 'Content-Range': 'bytes */0' }, signal });
    return r.json();
  }
  for (;;) {
    const end = Math.min(body.size, off + CHUNK);
    const r = await api(session, {
      method: 'PUT',
      headers: { 'Content-Range': `bytes ${off}-${end - 1}/${body.size}` },
      body: body.slice(off, end),
      signal,
    });
    if (r.status === 308) {
      const range = r.headers.get('Range');
      off = range ? Number(range.split('-')[1]) + 1 : end;
      onProgress?.(off);
      continue;
    }
    onProgress?.(body.size);
    return r.json();
  }
}

export async function getMeta(id: string): Promise<DriveFile> {
  return (await api(`${API}/files/${id}?fields=${FIELDS}`)).json();
}

export async function getJson<T>(id: string): Promise<T> {
  return (await api(`${API}/files/${id}?alt=media`)).json();
}

/** Datei herunterladen und dabei direkt wegschreiben (große Videos nicht im Speicher halten) */
export async function download(id: string, write: (chunk: Uint8Array) => Promise<void> | void, onProgress?: (got: number) => void, signal?: AbortSignal) {
  const r = await api(`${API}/files/${id}?alt=media`, { signal });
  if (!r.body) {
    const b = new Uint8Array(await r.arrayBuffer());
    await write(b);
    onProgress?.(b.length);
    return;
  }
  const rd = r.body.getReader();
  let got = 0;
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    await write(value);
    got += value.length;
    onProgress?.(got);
  }
}

/** In den Drive-Papierkorb (dort 30 Tage wiederherstellbar) */
export async function trash(id: string) {
  await api(`${API}/files/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
}
