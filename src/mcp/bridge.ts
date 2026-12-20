/**
 * Claude-Steuerung: Verbindung vom Tab zum Helfer auf diesem Computer (WebSocket an 127.0.0.1).
 * Nur wenn eingeschaltet; sucht den Helfer auf wenigen festen Ports und verbindet sich neu, wenn er startet.
 */
import { create } from 'zustand';
import { t } from '../i18n';
import { safeStorage } from '../platform/host';
import { getProject } from '../state/projectStore';
import { toast } from '../state/toastStore';
import { TOOLS, ToolError, toolLabel, type ToolContent, type ToolCtx } from './tools';

export const BASE_PORT = 47821;
export const PORT_COUNT = 4;
const CHUNK = 1 << 20;
const KEY = 'zc.claude';

export interface ClaudeActivity {
  id: number;
  tool: string;
  label: string;
  progress: number | null;
  message?: string;
}
export interface ClaudeLogEntry {
  tool: string;
  label: string;
  ok: boolean;
  text: string;
  at: number;
}
interface ClaudeState {
  enabled: boolean;
  /** off = aus, searching = sucht den Helfer, connected = verbunden */
  status: 'off' | 'searching' | 'connected';
  client: string;
  version: string;
  activity: ClaudeActivity[];
  log: ClaudeLogEntry[];
  set: (p: Partial<ClaudeState>) => void;
}

export const useClaude = create<ClaudeState>((set) => ({
  enabled: safeStorage.get(KEY) === '1',
  status: 'off',
  client: '',
  version: '',
  activity: [],
  log: [],
  set: (p) => set(p),
}));
const st = () => useClaude.getState();

interface Conn {
  port: number;
  ws: WebSocket | null;
  retry: number;
  timer: number;
  open: boolean;
  files: Map<number, File>;
  incoming: Map<number, { name: string; mtime: number; parts: ArrayBuffer[] }>;
}
const conns: Conn[] = [];
let xferSeq = 0;
/** Änderungen nacheinander ausführen; Lesewerkzeuge dürfen dazwischen */
let chain: Promise<unknown> = Promise.resolve();

function updateStatus() {
  const open = conns.filter((c) => c.open);
  st().set({ status: !st().enabled ? 'off' : open.length ? 'connected' : 'searching' });
}

function send(c: Conn, msg: object) {
  if (c.ws?.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify(msg));
}

async function sendFile(c: Conn, name: string, blob: Blob): Promise<number> {
  const ws = c.ws;
  if (!ws || ws.readyState !== WebSocket.OPEN) throw new ToolError('Connection to the helper lost.');
  const xfer = ++xferSeq;
  send(c, { type: 'file', xfer, name, size: blob.size });
  for (let o = 0; o < blob.size; o += CHUNK) {
    // nicht zu viel auf einmal puffern
    while (ws.bufferedAmount > 8 * CHUNK) await new Promise((r) => setTimeout(r, 20));
    const part = new Uint8Array(await blob.slice(o, o + CHUNK).arrayBuffer());
    const buf = new Uint8Array(4 + part.length);
    new DataView(buf.buffer).setUint32(0, xfer);
    buf.set(part, 4);
    ws.send(buf);
  }
  send(c, { type: 'fileEnd', xfer });
  return xfer;
}

let actSeq = 0;
async function runCall(c: Conn, id: number, tool: string, args: Record<string, unknown>) {
  const def = TOOLS[tool];
  const act: ClaudeActivity = { id: ++actSeq, tool, label: toolLabel(tool), progress: null };
  const patchAct = (p: Partial<ClaudeActivity>) => st().set({ activity: st().activity.map((a) => (a.id === act.id ? { ...a, ...p } : a)) });
  const reply = (content: ToolContent[], isError: boolean) => {
    send(c, { type: 'result', id, content, isError });
    const text = content.filter((x) => x.type === 'text').map((x) => (x as { text: string }).text).join(' ');
    st().set({ log: [{ tool, label: act.label, ok: !isError, text: /^[[{]/.test(text) ? '' : text.slice(0, 300), at: Date.now() }, ...st().log].slice(0, 30) });
  };
  if (!def) return reply([{ type: 'text', text: `Unknown tool ${tool}. Update ZwiebelCutter (reload the page).` }], true);
  const job = async () => {
    st().set({ activity: [...st().activity, act] });
    let last = 0;
    const ctx: ToolCtx = {
      files: c.files,
      sendFile: (name, blob) => sendFile(c, name, blob),
      progress: (p, message) => {
        const now = performance.now();
        if (now - last < 250 && p < 1) return;
        last = now;
        patchAct({ progress: p, message });
        send(c, { type: 'progress', id, progress: Math.max(0, Math.min(1, p)), total: 1, message });
      },
    };
    try {
      const r = await def.run(args ?? {}, ctx);
      reply(typeof r === 'string' ? [{ type: 'text', text: r }] : r, false);
    } catch (e) {
      const msg = e instanceof ToolError ? e.message : `Error in ZwiebelCutter: ${(e as Error)?.message ?? e}`;
      reply([{ type: 'text', text: msg }], true);
    } finally {
      st().set({ activity: st().activity.filter((a) => a.id !== act.id) });
    }
  };
  if (def.readOnly) return job();
  chain = chain.then(job, job);
  return chain;
}

function onMessage(c: Conn, ev: MessageEvent) {
  if (typeof ev.data !== 'string') {
    const buf = ev.data as ArrayBuffer;
    const x = new DataView(buf).getUint32(0);
    c.incoming.get(x)?.parts.push(buf.slice(4));
    return;
  }
  let m: { type: string; [k: string]: unknown };
  try {
    m = JSON.parse(ev.data);
  } catch {
    return;
  }
  if (m.type === 'welcome') {
    st().set({ client: String(m.client ?? 'Claude'), version: String(m.version ?? '') });
    send(c, { type: 'hello', app: 'zwiebelcutter', project: getProject().name, version: '14' });
  } else if (m.type === 'file') {
    c.incoming.set(Number(m.xfer), { name: String(m.name), mtime: Number(m.mtime) || Date.now(), parts: [] });
  } else if (m.type === 'fileEnd') {
    const f = c.incoming.get(Number(m.xfer));
    c.incoming.delete(Number(m.xfer));
    if (f) c.files.set(Number(m.xfer), new File(f.parts, f.name, { lastModified: Math.round(f.mtime) }));
  } else if (m.type === 'call') {
    void runCall(c, Number(m.id), String(m.tool), (m.args as Record<string, unknown>) ?? {});
  }
}

function connect(c: Conn) {
  clearTimeout(c.timer);
  if (!st().enabled || c.ws) return;
  let ws: WebSocket;
  try {
    ws = new WebSocket(`ws://127.0.0.1:${c.port}/zc`);
  } catch {
    return schedule(c);
  }
  ws.binaryType = 'arraybuffer';
  c.ws = ws;
  ws.onopen = () => {
    c.open = true;
    c.retry = 0;
    const first = !conns.some((o) => o !== c && o.open);
    updateStatus();
    if (first) toast(t('claude.connected'));
  };
  ws.onmessage = (ev) => onMessage(c, ev);
  ws.onclose = () => {
    const was = c.open;
    c.ws = null;
    c.open = false;
    c.files.clear();
    c.incoming.clear();
    updateStatus();
    if (was && !conns.some((o) => o.open) && st().enabled) toast(t('claude.lost'), 'warn');
    schedule(c);
  };
  ws.onerror = () => {
    /* onclose folgt */
  };
}

function schedule(c: Conn) {
  if (!st().enabled) return;
  // erst schnell, dann seltener suchen (keine Last, wenig Meldungen in der Konsole)
  const delay = [1500, 3000, 5000, 10000, 20000][Math.min(4, c.retry++)];
  c.timer = window.setTimeout(() => connect(c), delay);
}

/** Claude-Steuerung ein-/ausschalten (gespeichert) */
export function setClaudeEnabled(on: boolean) {
  safeStorage.set(KEY, on ? '1' : '0');
  st().set({ enabled: on });
  if (on) startClaudeBridge();
  else {
    for (const c of conns) {
      clearTimeout(c.timer);
      c.ws?.close();
      c.ws = null;
      c.open = false;
    }
  }
  updateStatus();
}

/** Beim Start aufrufen: verbindet nur, wenn eingeschaltet */
export function startClaudeBridge() {
  if (!conns.length) {
    for (let i = 0; i < PORT_COUNT; i++) conns.push({ port: BASE_PORT + i, ws: null, retry: 0, timer: 0, open: false, files: new Map(), incoming: new Map() });
    // Der zuletzt benutzte Tab ist für Claude der aktive
    const focus = () => conns.forEach((c) => send(c, { type: 'focus', project: getProject().name }));
    window.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && focus());
  }
  if (!st().enabled) return updateStatus();
  for (const c of conns) {
    c.retry = 0;
    connect(c);
  }
  updateStatus();
}

/** Sofort erneut suchen (z. B. nach dem Installieren des Helfers) */
export function retryClaude() {
  for (const c of conns) {
    c.retry = 0;
    if (!c.ws) connect(c);
  }
}
