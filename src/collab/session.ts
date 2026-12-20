/**
 * Live-Zusammenarbeit: Browser verbinden sich direkt (WebRTC, Ende-zu-Ende
 * verschlüsselt). Zum gegenseitigen Finden dienen öffentliche Nostr-Relays –
 * dort landen nur verschlüsselte Verbindungsangebote, nie Projektdaten.
 *
 * Projekt: Yjs-Dokument (CRDT), jede Änderung geht als kleines Update an alle.
 * Anwesenheit: Name, Farbe, Mauszeiger, Auswahl, Playhead (Trystero-UserState).
 * Medien: auf Wunsch Datei-Übertragung von Browser zu Browser.
 */
import { getRelaySockets, joinRoom } from 'trystero';
import * as Y from 'yjs';
import type { ID, Project } from '../core/types';
import { engine } from '../engine/playbackEngine';
import { t } from '../i18n';
import { mediaSources, onMediaAvailable, registerFile } from '../media/registry';
import { requestThumbs } from '../media/thumbnails';
import { requestWaveform } from '../media/waveform';
import { projectFonts } from '../library/fonts';
import { addUserFont, facesFor, familyName, userFamily, userFontRef, useUserFonts } from '../library/userFonts';
import { activateProject } from '../project/persistence';
import { collab, myColor, myName, type CursorPos, type Presence, useCollabStore } from '../state/collabStore';
import { useMediaRuntime } from '../state/mediaStore';
import { playback, usePlaybackStore } from '../state/playbackStore';
import { getProject, setUndoProvider, useProjectStore } from '../state/projectStore';
import { toast } from '../state/toastStore';
import { ui, useUiStore } from '../state/uiStore';
import { activeTimelineView } from '../ui/timeline/timelineView';
import { applyChanges, collectChanges, readProject, writeDiff, yTypes } from './ydoc';

const APP_ID = 'zwiebelcutter.jonizibl/live-v1';
const SESSION_KEY = 'zc.collab.session';
/** Wartezeit auf den Projektstand anderer, bevor ein zurückkehrender Gastgeber seinen eigenen nimmt */
const REJOIN_WAIT_MS = 5000;
const RELAY_REDUNDANCY = 12;

/** Verbindungsstand zu den Vermittlungs-Servern (für die Anzeige) */
export function relayStatus(): { open: number; total: number } {
  try {
    const all = Object.values(getRelaySockets());
    return { open: all.filter((w) => w.readyState === WebSocket.OPEN).length, total: all.length };
  } catch {
    return { open: 0, total: 0 };
  }
}

type Room = ReturnType<typeof joinRoom>;
interface PresenceState {
  getAll: () => Readonly<Record<string, Presence>>;
  set: (v: Presence) => Promise<void>;
  onChange: (h: () => unknown) => () => void;
}

interface Session {
  room: Room;
  roomId: string;
  pw: string;
  doc: Y.Doc;
  um: Y.UndoManager | null;
  projectId: ID | null;
  selfId: string;
  presence: PresenceState;
  cleanups: (() => void)[];
  attached: boolean;
}

let s: Session | null = null;

// ------------------------------------------------------------------ Einladungslink

export function parseInvite(hash = location.hash): { roomId: string; pw: string } | null {
  const m = /[#&]live=([A-Za-z0-9_-]{6,64})\.([A-Za-z0-9_-]{8,128})/.exec(hash);
  return m ? { roomId: m[1], pw: m[2] } : null;
}

function inviteLink(roomId: string, pw: string) {
  return `${location.origin}${location.pathname}#live=${roomId}.${pw}`;
}

function randomId(bytes: number) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** Eigene Relay-Liste (z. B. für Tests): localStorage 'zc.collab.relays' = kommagetrennte wss-URLs */
function relayUrls(): string[] | undefined {
  const v = localStorage.getItem('zc.collab.relays');
  return v
    ? v
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean)
    : undefined;
}

export const inSession = () => !!s;

// ------------------------------------------------------------------ Start / Beitritt

/** Startet eine neue Sitzung für das geöffnete Projekt und liefert den Einladungslink */
export function startSession(): string {
  if (s) return collab().link;
  const roomId = randomId(9);
  const pw = randomId(18);
  const p = getProject();
  sessionStorage.setItem(SESSION_KEY, JSON.stringify({ roomId, pw, projectId: p.id }));
  connect(roomId, pw, p.id);
  attach(p);
  writeDiff(s!.doc, null, p, 'init');
  const link = inviteLink(roomId, pw);
  useCollabStore.setState({ status: 'waiting', link, host: true });
  return link;
}

/**
 * Tritt über einen Einladungslink bei. Das eigene geöffnete Projekt bleibt im
 * Browser gespeichert; geöffnet wird der Stand der anderen.
 */
export function joinFromInvite(inv: { roomId: string; pw: string }) {
  if (s) {
    if (s.roomId === inv.roomId) return;
    leaveSession();
  }
  const stored = sessionStorage.getItem(SESSION_KEY);
  const prev = stored ? (JSON.parse(stored) as { roomId: string; projectId?: string }) : null;
  // Nach Neuladen: gleiches Projekt ist schon offen → nach kurzer Wartezeit eigenen Stand nehmen
  const ownProjectId = prev?.roomId === inv.roomId && prev.projectId === getProject().id ? prev.projectId : null;
  sessionStorage.setItem(SESSION_KEY, JSON.stringify({ roomId: inv.roomId, pw: inv.pw, projectId: ownProjectId }));
  connect(inv.roomId, inv.pw, ownProjectId);
  useCollabStore.setState({ status: 'connecting', link: inviteLink(inv.roomId, inv.pw), host: false });
  if (ownProjectId) {
    const sess = s!;
    window.setTimeout(() => {
      if (s !== sess || sess.attached) return;
      const p = getProject();
      attach(p);
      writeDiff(sess.doc, null, p, 'init');
      useCollabStore.setState({ status: 'waiting' });
    }, REJOIN_WAIT_MS);
  }
}

export function leaveSession(silent = false) {
  if (!s) return;
  const sess = s;
  s = null;
  sess.cleanups.forEach((c) => c());
  sess.um?.destroy();
  setUndoProvider(null);
  void sess.room.leave();
  sess.doc.destroy();
  sessionStorage.removeItem(SESSION_KEY);
  if (parseInvite()) history.replaceState(null, '', location.pathname + location.search);
  useCollabStore.setState({ status: 'off', link: '', host: false, peers: {}, transfers: {}, undo: { canUndo: false, canRedo: false } });
  if (!silent) toast(t('collab.left'));
}

// ------------------------------------------------------------------ Verbindung

function connect(roomId: string, pw: string, projectId: ID | null) {
  const urls = relayUrls();
  const room = joinRoom(
    {
      appId: APP_ID,
      password: pw,
      identity: 'none',
      maxReceiveBytes: 2 ** 32,
      // Mehr Relays gleichzeitig: fallen einzelne aus, finden sich die Browser trotzdem
      relayConfig: urls ? { urls, redundancy: urls.length } : { redundancy: RELAY_REDUNDANCY },
    },
    roomId,
  );
  const doc = new Y.Doc();
  const presence = room.makeUserState('presence', makePresence()) as unknown as PresenceState;
  const sess: Session = { room, roomId, pw, doc, um: null, projectId, selfId: '', presence, cleanups: [], attached: false };
  s = sess;
  void room.getSelf().then((me) => (sess.selfId = me.userId));

  // Projekt-Updates (binär)
  const yAct = room.makeAction<Uint8Array>('y');
  yAct.onMessage((data) => {
    if (s !== sess) return;
    Y.applyUpdate(doc, data instanceof Uint8Array ? data : new Uint8Array(data as ArrayBuffer), 'remote');
    if (!sess.attached) void adoptRemote(sess);
  });
  doc.on('update', (u: Uint8Array, origin: unknown) => {
    if (origin === 'remote' || origin === 'init') return;
    void yAct.send(u).catch(() => {});
  });
  // Neuer Teilnehmer bekommt den ganzen Stand
  sess.cleanups.push(
    room.onPeerJoin(({ peerId }) => {
      if (sess.attached) void yAct.send(Y.encodeStateAsUpdate(doc), { target: peerId }).catch(() => {});
      // Der Startwert der Anwesenheit wird nicht verschickt – erst set() tut das.
      // Ohne das sähe ein neuer Teilnehmer die anderen erst, wenn sie die Maus bewegen.
      void presence.set({ ...makePresence(), cur: cursorNow }).catch(() => {});
      updatePeers(sess);
    }),
    room.onPeerLeave(() => updatePeers(sess)),
    presence.onChange(() => updatePeers(sess)),
    room.onError((e) => {
      if (e.code === 'decrypt-failed') toast(t('collab.wrongLink'), 'error');
      else if (e.code === 'relay-failed') console.warn('Relay nicht erreichbar', e.message);
    }),
  );
  setupMedia(sess);
  setupFonts(sess);
  setupPresence(sess);
}

/** Gast: ersten vollständigen Stand der anderen übernehmen */
async function adoptRemote(sess: Session) {
  const p = readProject(sess.doc);
  if (!p || sess.attached) return;
  sess.attached = true; // gegen doppeltes Übernehmen
  sess.projectId = p.id;
  sessionStorage.setItem(SESSION_KEY, JSON.stringify({ roomId: sess.roomId, pw: sess.pw, projectId: p.id }));
  const keepFrame = playback().frame;
  await activateProject(p, keepFrame);
  sess.attached = false;
  attach(useProjectStore.getState().project);
  useCollabStore.setState({ status: 'live' });
  toast(t('collab.joined', { name: p.name }));
  updatePeers(sess);
}

/** Verbindet Store und Dokument in beide Richtungen und übernimmt Rückgängig/Wiederholen */
function attach(p: Project) {
  const sess = s!;
  sess.attached = true;
  sess.projectId = p.id;
  const y = yTypes(sess.doc);
  const um = new Y.UndoManager([y.root, y.media, y.folders, y.luts, y.timelines], { trackedOrigins: new Set(['local']), captureTimeout: 1e9 });
  sess.um = um;
  let last = p;
  let applying = false;
  let gesture = false;

  const syncUndo = () => {
    const u = um.undoStack[um.undoStack.length - 1],
      r = um.redoStack[um.redoStack.length - 1];
    collab().set({ undo: { canUndo: !!u, canRedo: !!r, undoLabel: u?.meta.get('label') as string | undefined, redoLabel: r?.meta.get('label') as string | undefined } });
  };
  um.on('stack-item-added', (e: { stackItem: { meta: Map<string, unknown> }; type: string }) => {
    if (!e.stackItem.meta.has('label')) e.stackItem.meta.set('label', useProjectStore.getState().lastLabel || t('collab.change'));
    syncUndo();
  });
  um.on('stack-item-popped', syncUndo);
  setUndoProvider({ undo: () => um.undo(), redo: () => um.redo() });

  // Lokal → Dokument
  const unsub = useProjectStore.subscribe((st) => {
    if (applying || st.project === last) return;
    if (st.project.id !== sess.projectId) {
      // anderes Projekt geöffnet → Sitzung beenden
      last = st.project;
      leaveSession();
      return;
    }
    writeDiff(sess.doc, last, st.project, 'local');
    last = st.project;
    if (st.gestureBase) gesture = true;
    else {
      if (gesture) {
        // Geste beendet: Beschriftung des Undo-Schritts nachtragen
        const top = um.undoStack[um.undoStack.length - 1];
        top?.meta.set('label', st.lastLabel);
        gesture = false;
      }
      um.stopCapturing();
      syncUndo();
    }
  });

  // Dokument → lokal (Änderungen anderer und eigenes Rückgängig)
  const onTr = (tr: Y.Transaction) => {
    if (tr.origin === 'local' || tr.origin === 'init') return;
    const st = useProjectStore.getState();
    const next = applyChanges(st.project, sess.doc, collectChanges(tr, sess.doc));
    if (next === st.project) return;
    applying = true;
    last = next;
    useProjectStore.setState({ project: next, revision: st.revision + 1 });
    applying = false;
    if (tr.origin === um) syncUndo();
    if (useCollabStore.getState().status !== 'live' && Object.keys(collab().peers).length) collab().set({ status: 'live' });
  };
  sess.doc.on('afterTransaction', onTr);
  sess.cleanups.push(unsub, () => sess.doc.off('afterTransaction', onTr));
  syncUndo();
}

function updatePeers(sess: Session) {
  if (s !== sess) return;
  const online = sess.room.getUsers();
  const all = sess.presence.getAll();
  const peers: Record<string, Presence> = {};
  for (const id in all) if (id !== sess.selfId && id in online && all[id]) peers[id] = all[id];
  const n = Object.keys(peers).length;
  const prev = collab();
  const status = prev.status === 'connecting' ? 'connecting' : n ? 'live' : sess.attached ? 'waiting' : prev.status;
  // Hinweise beim Kommen und Gehen
  for (const id in peers) if (!prev.peers[id] && peers[id].name) toast(t('collab.peerJoined', { name: peers[id].name }));
  for (const id in prev.peers) if (!peers[id]) toast(t('collab.peerLeft', { name: prev.peers[id].name }));
  collab().set({ peers, status });
}

// ------------------------------------------------------------------ Anwesenheit

function makePresence(): Presence {
  const p = getProject();
  return {
    name: myName() || t('collab.anon'),
    color: myColor(),
    ws: ui().page,
    tl: p.activeTimelineId,
    sel: ui().selection.slice(0, 200),
    frame: Math.round(playback().frame),
    cur: null,
    have: mediaSources.ids().slice(0, 500),
    fonts: myFontRefs(),
  };
}

function myFontRefs() {
  const out = new Set<string>();
  for (const f of useUserFonts.getState().list) {
    out.add(userFamily(f.id));
    out.add(familyName(f.famKey));
  }
  return [...out].slice(0, 400);
}

let cursorNow: CursorPos | null = null;

/** Mausposition → bereichsbezogene Koordinaten */
function cursorFromEvent(e: PointerEvent): CursorPos | null {
  const tv = activeTimelineView;
  if (tv && e.target === tv.canvas) {
    const r = tv.clientToTimeline(e.clientX, e.clientY);
    if (r) return { a: 'tl', x: r.frame, y: r.fy, t: r.trackId };
  }
  const el = (e.target as Element | null)?.closest?.('[data-collab]') as HTMLElement | null;
  if (el) {
    const rc = el.getBoundingClientRect();
    return { a: el.dataset.collab!, x: (e.clientX - rc.left) / rc.width, y: (e.clientY - rc.top) / rc.height };
  }
  return { a: 'win', x: e.clientX / window.innerWidth, y: e.clientY / window.innerHeight };
}

let pushPresenceFn: (() => void) | null = null;
/** Name/Farbe geändert → sofort an alle */
export function refreshPresence() {
  pushPresenceFn?.();
}

function setupPresence(sess: Session) {
  let timer = 0;
  let pending = false;
  const push = () => {
    if (pending) return;
    pending = true;
    timer = window.setTimeout(() => {
      pending = false;
      if (s !== sess) return;
      void sess.presence.set({ ...makePresence(), cur: cursorNow }).catch(() => {});
    }, 60);
  };
  pushPresenceFn = push;
  sess.cleanups.push(() => (pushPresenceFn = null));
  const onMove = (e: PointerEvent) => {
    cursorNow = cursorFromEvent(e);
    push();
  };
  const onLeave = () => {
    cursorNow = null;
    push();
  };
  window.addEventListener('pointermove', onMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', onLeave);
  const u1 = useUiStore.subscribe((st, prev) => {
    if (st.selection !== prev.selection || st.page !== prev.page) push();
  });
  let lastFrame = -1;
  const u2 = usePlaybackStore.subscribe((st) => {
    if (Math.abs(st.frame - lastFrame) >= 1) {
      lastFrame = st.frame;
      push();
    }
  });
  const u3 = useProjectStore.subscribe((st, prev) => {
    if (st.project.activeTimelineId !== prev.project.activeTimelineId) push();
  });
  const u4 = onMediaAvailable(() => push());
  const u5 = useUserFonts.subscribe((st, prev) => st.list !== prev.list && push());
  sess.cleanups.push(u1, u2, u3, u4, u5, () => {
    clearTimeout(timer);
    window.removeEventListener('pointermove', onMove);
    document.documentElement.removeEventListener('pointerleave', onLeave);
  });
}

// ------------------------------------------------------------------ Medien übertragen

let requestMediaFn: ((mediaId: ID, peerId?: string) => Promise<void>) | null = null;

/** Datei eines fehlenden Mediums von einem Teilnehmer laden, der sie hat */
export function requestMedia(mediaId: ID) {
  return requestMediaFn?.(mediaId);
}

/** Alle fehlenden Medien laden, die ein Teilnehmer hat */
export async function requestAllMissing() {
  const p = getProject();
  const ids = Object.keys(p.media).filter((id) => !mediaSources.has(id) && p.media[id].status !== 'unsupported' && peerWith(id));
  for (const id of ids) await requestMedia(id);
}

/** Erster Teilnehmer, der die Datei hat */
export function peerWith(mediaId: ID): string | null {
  const peers = collab().peers;
  for (const id in peers) if (peers[id].have?.includes(mediaId)) return id;
  return null;
}

async function persistReceived(mediaId: ID, name: string, blob: Blob): Promise<{ file: Blob; handle: FileSystemFileHandle | null }> {
  // In den Browser-Speicher (OPFS) schreiben, damit die Datei ein Neuladen übersteht
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('collab-media', { create: true });
    const fh = await dir.getFileHandle(`${mediaId}-${name.replace(/[^\w.-]+/g, '_')}`, { create: true });
    const w = await fh.createWritable();
    await w.write(blob);
    await w.close();
    return { file: await fh.getFile(), handle: fh };
  } catch {
    return { file: new File([blob], name), handle: null };
  }
}

function setupMedia(sess: Session) {
  const req = sess.room.makeAction<{ id: string }>('media-req');
  const file = sess.room.makeAction<Blob>('media-file');
  const setTransfer = (id: ID, tr: { name: string; pct: number; dir: 'in' | 'out'; peer: string } | null) => {
    const all = { ...collab().transfers };
    if (tr) all[id + tr.dir] = tr;
    else {
      delete all[id + 'in'];
      delete all[id + 'out'];
    }
    collab().set({ transfers: all });
  };
  const nameOf = (peerId: string) => {
    const users = sess.room.getPeers();
    const uid = users[peerId]?.userId;
    return (uid && collab().peers[uid]?.name) || t('collab.anon');
  };

  // Anfrage beantworten: Datei senden
  sess.cleanups.push(
    req.onMessage(async ({ id }, { peerId }) => {
      const blob = mediaSources.getBlob(id);
      const m = getProject().media[id];
      if (!blob || !m) return;
      const to = nameOf(peerId);
      setTransfer(id, { name: m.name, pct: 0, dir: 'out', peer: to });
      try {
        await file.send(blob, { target: peerId, metadata: { id, name: m.name, type: blob.type }, onProgress: (pct) => setTransfer(id, { name: m.name, pct, dir: 'out', peer: to }) });
      } catch (e) {
        console.warn('Senden fehlgeschlagen', e);
      } finally {
        setTransfer(id, null);
      }
    }),
    file.onReceiveProgress((pct, { metadata, peerId }) => {
      const md = metadata as { id: string; name: string } | undefined;
      if (md) setTransfer(md.id, { name: md.name, pct, dir: 'in', peer: nameOf(peerId) });
    }),
    file.onMessage(async (data, { metadata }) => {
      const md = metadata as { id: string; name: string; type?: string } | undefined;
      if (!md || s !== sess) return;
      const m = getProject().media[md.id];
      setTransfer(md.id, null);
      if (!m || mediaSources.has(md.id)) return;
      const blob = data instanceof Blob ? data : new Blob([data as unknown as ArrayBuffer], { type: md.type });
      const { file: f, handle } = await persistReceived(md.id, md.name, blob);
      registerFile(md.id, f, handle);
      useMediaRuntime.getState().bump();
      requestThumbs(m);
      requestWaveform(m);
      engine.requestRender(playback().frame, true);
      toast(t('collab.mediaReceived', { name: m.name }));
    }),
  );

  requestMediaFn = async (mediaId, peerId) => {
    if (s !== sess) return;
    const target = peerId ?? peerWith(mediaId);
    if (!target) return void toast(t('collab.noPeerHasMedia'), 'warn');
    // userId → peerId
    const peers = sess.room.getPeers();
    const pid = Object.keys(peers).find((k) => peers[k].userId === target) ?? target;
    const m = getProject().media[mediaId];
    setTransfer(mediaId, { name: m?.name ?? '', pct: 0, dir: 'in', peer: collab().peers[target]?.name ?? '' });
    await req.send({ id: mediaId }, { target: pid }).catch(() => setTransfer(mediaId, null));
  };
  sess.cleanups.push(() => (requestMediaFn = null));
}

// ------------------------------------------------------------------ Eigene Schriften übertragen

/**
 * Verwendet ein Text eine eigene Schrift, die hier fehlt, wird sie automatisch
 * von einem Teilnehmer geholt, der sie hat (Schriften sind klein).
 */
function setupFonts(sess: Session) {
  const req = sess.room.makeAction<{ ref: string }>('font-req');
  const file = sess.room.makeAction<Blob>('font-file');
  const asked = new Map<string, number>();

  sess.cleanups.push(
    req.onMessage(async ({ ref }, { peerId }) => {
      if (typeof ref !== 'string' || !/^ZC[UF]-[0-9a-f]{8,64}$/.test(ref)) return;
      for (const f of await facesFor(`"${ref}"`)) {
        await file.send(new Blob([f.data], { type: f.mime }), { target: peerId, metadata: { label: f.label, fileName: f.fileName, type: f.mime } }).catch(() => {});
      }
    }),
    file.onMessage(async (data, { metadata }) => {
      const md = metadata as { label?: string; fileName?: string; type?: string } | undefined;
      if (!md || s !== sess) return;
      const blob = data instanceof Blob ? data : new Blob([data as unknown as ArrayBuffer], { type: md.type });
      try {
        const f = await addUserFont(new File([blob], String(md.fileName || 'Schrift.ttf'), { type: md.type ?? '' }), { label: md.label ? String(md.label).slice(0, 80) : undefined });
        toast(t('collab.fontReceived', { name: f.label }));
      } catch {
        /* keine lesbare Schrift */
      }
    }),
  );

  let timer = 0;
  const check = () => {
    clearTimeout(timer);
    timer = window.setTimeout(async () => {
      if (s !== sess) return;
      const peers = collab().peers;
      for (const fam of projectFonts(getProject())) {
        const ref = userFontRef(fam);
        if (!ref || (await facesFor(fam)).length) continue;
        if (Date.now() - (asked.get(ref) ?? 0) < 20000) continue;
        const who = Object.keys(peers).find((id) => peers[id].fonts?.includes(ref));
        if (!who) continue;
        asked.set(ref, Date.now());
        const all = sess.room.getPeers();
        const pid = Object.keys(all).find((k) => all[k].userId === who) ?? who;
        await req.send({ ref }, { target: pid }).catch(() => {});
      }
    }, 300);
  };
  const u1 = useCollabStore.subscribe((st, prev) => st.peers !== prev.peers && check());
  const u2 = useProjectStore.subscribe((st, prev) => st.project !== prev.project && check());
  sess.cleanups.push(u1, u2, () => clearTimeout(timer));
  check();
}

/** Beim Start: Einladungslink in der Adresse? Dann beitreten. */
export function initCollabFromUrl() {
  const offer = () => {
    const inv = parseInvite();
    if (!inv || s?.roomId === inv.roomId) return;
    // Nach Neuladen in derselben Sitzung direkt wieder verbinden, sonst erst fragen
    const stored = sessionStorage.getItem(SESSION_KEY);
    const prev = stored ? (JSON.parse(stored) as { roomId: string }) : null;
    if (prev?.roomId === inv.roomId) joinFromInvite(inv);
    else ui().set({ dialog: 'join' });
  };
  offer();
  window.addEventListener('hashchange', offer);
  window.addEventListener('beforeunload', () => {
    if (s) void s.room.leave();
  });
}
