#!/usr/bin/env node
/**
 * ZwiebelCutter – Claude-Steuerung (MCP-Server)
 *
 * Ein kleiner Helfer ohne Abhängigkeiten (Node ≥ 18):
 *  - spricht MCP über stdio mit Claude (Claude Desktop, Claude Code …)
 *  - wartet auf 127.0.0.1 auf den offenen ZwiebelCutter-Tab (WebSocket)
 *  - leitet jeden Werkzeugaufruf an den Tab weiter und gibt das Ergebnis zurück
 *  - liest Dateien zum Importieren von der Festplatte und speichert Exporte dorthin
 *
 * Es gibt keinen Server im Internet: Claude ↔ Helfer ↔ Tab laufen alle auf deinem Computer.
 * Von https://jonizibl.github.io/ZwiebelCutter/ – von Jonathan Zibler.
 */
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, promises as fsp, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, extname, isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const VERSION = '1.0.0';
export const BASE_PORT = 47821;
export const PORT_COUNT = 4;
const APP_URL = 'https://jonizibl.github.io/ZwiebelCutter/';
const WAIT_MS = Number(process.env.ZWIEBEL_WAIT_MS) || 50_000;
const CHUNK = 1 << 20;

// ---------------------------------------------------------------- Werkzeuge

const num = (description, extra = {}) => ({ type: 'number', description, ...extra });
const str = (description, extra = {}) => ({ type: 'string', description, ...extra });
const bool = (description) => ({ type: 'boolean', description });
const obj = (properties = {}, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const ids = (description) => ({ type: 'array', items: { type: 'string' }, description });

/**
 * Alle Werkzeuge. Zeiten sind immer Sekunden auf der Timeline (nicht Bilder).
 * `readOnly` → annotations.readOnlyHint, `destructive` → destructiveHint.
 */
export const TOOLS = [
  {
    name: 'get_project',
    description:
      'Overview of the project open in ZwiebelCutter: format, fps, duration, tracks, every clip (id, track, start/end in seconds, source, text, volume, speed), media pool (id, name, kind, duration, transcribed?), markers, playhead and selection. Call this first; clip and media ids come from here. All times in every tool are timeline seconds.',
    inputSchema: obj(),
    readOnly: true,
  },
  {
    name: 'get_transcript',
    description:
      'Spoken words of the timeline, sentence by sentence, with timeline times and word keys (e.g. "c12:40"). Needs a transcription; pass transcribe=true to create it first (runs Whisper locally in the browser, may take a while the first time).',
    inputSchema: obj({ transcribe: bool('Transcribe audio that has no transcript yet first') }),
    readOnly: true,
  },
  {
    name: 'transcribe',
    description: 'Transcribe all spoken audio on the timeline (local Whisper in the browser). Needed for get_transcript, delete_words, remove_fillers, shorten_pauses and punch_zooms.',
    inputSchema: obj(),
  },
  {
    name: 'delete_words',
    description: 'Cut spoken words out of the video (text-based editing). Each range removes the words from `from` to `to` (inclusive, word keys from get_transcript, same clip) including video, closing the gap.',
    inputSchema: obj({ ranges: { type: 'array', items: obj({ from: str('first word key'), to: str('last word key') }, ['from', 'to']) } }, ['ranges']),
    destructive: true,
  },
  { name: 'remove_fillers', description: 'Cut filler words (äh, ähm, uh, um …) out of the transcribed speech.', inputSchema: obj(), destructive: true },
  {
    name: 'shorten_pauses',
    description: 'Shorten speaking pauses in the transcribed speech to at most max_pause seconds.',
    inputSchema: obj({ max_pause: num('Longest pause to keep, seconds (default 1)') }),
    destructive: true,
  },
  {
    name: 'remove_silence',
    description: 'Detect silent passages by audio level and cut them out (works without a transcript). Uses the given clips or, if none, all clips with sound.',
    inputSchema: obj({ clip_ids: ids('Clips to process (optional)') }),
    destructive: true,
  },
  {
    name: 'cut_ranges',
    description: 'Remove time ranges from the timeline on all unlocked tracks (like ripple delete over the whole timeline). Ranges are timeline seconds.',
    inputSchema: obj(
      {
        ranges: { type: 'array', items: obj({ start: num('seconds'), end: num('seconds') }, ['start', 'end']) },
        ripple: bool('Close the gaps (default true)'),
      },
      ['ranges'],
    ),
    destructive: true,
  },
  {
    name: 'split',
    description: 'Split clips at a time. Without clip_ids every clip under that time is split.',
    inputSchema: obj({ at: num('seconds'), clip_ids: ids('Only these clips (optional)') }, ['at']),
  },
  {
    name: 'delete_clips',
    description: 'Delete clips (linked video/audio parts go with them). ripple=true closes the gap.',
    inputSchema: obj({ clip_ids: ids('Clip ids'), ripple: bool('Close the gap (default false)') }, ['clip_ids']),
    destructive: true,
  },
  {
    name: 'update_clip',
    description:
      'Change a clip. Only given fields change. Moving (start/track) and trimming (duration, source_in) also apply to its linked audio/video part. Transform values: x/y in project pixels from the center, scale 1 = 100 %. Colour: exposure in stops, contrast/saturation 1 = neutral, temperature -1..1.',
    inputSchema: obj(
      {
        clip_id: str('Clip id'),
        start: num('New start, seconds'),
        duration: num('New length, seconds (trims the end)'),
        source_in: num('Source position shown at the clip start, seconds'),
        track: num('Track number of the same kind, 1 = V1/A1'),
        speed: num('Playback speed, 1 = normal'),
        volume_db: num('Volume in dB, 0 = unchanged'),
        opacity: num('0..1'),
        scale: num('1 = 100 %'),
        x: num('px from center'),
        y: num('px from center'),
        rotation: num('degrees'),
        exposure: num('stops'),
        contrast: num('1 = neutral'),
        saturation: num('1 = neutral, 0 = black and white'),
        temperature: num('-1 cold .. 1 warm'),
        fade_in: num('Audio fade in, seconds'),
        fade_out: num('Audio fade out, seconds'),
        transition_in: str('Transition at the start', { enum: ['none', 'dissolve', 'fadeBlack', 'fadeWhite', 'wipe', 'slide', 'push', 'zoom', 'blur'] }),
        transition_out: str('Transition at the end', { enum: ['none', 'dissolve', 'fadeBlack', 'fadeWhite', 'wipe', 'slide', 'push', 'zoom', 'blur'] }),
        transition_duration: num('Transition length, seconds (default 0.5)'),
        text: str('New text (text clips only)'),
        enabled: bool('false = clip hidden/muted'),
      },
      ['clip_id'],
    ),
  },
  {
    name: 'add_media',
    description: 'Put media from the media pool on the timeline (video with its sound). Without `at`, videos and images are appended at the end; audio files (music) start at 0 on the first free audio track, under the picture.',
    inputSchema: obj({ media_ids: ids('Media ids from get_project'), at: num('Start, seconds (optional)'), track: num('Track number, 1 = V1 (videos) or A1 (audio files); default: V1 / first free audio track'), insert: bool('Push following clips back instead of overwriting') }, ['media_ids']),
  },
  {
    name: 'add_text',
    description: 'Add a text/title clip on its own track above the footage.',
    inputSchema: obj(
      {
        text: str('Text, \\n for a new line'),
        start: num('seconds (default: playhead)'),
        duration: num('seconds (default 3)'),
        position: str('Vertical position', { enum: ['top', 'center', 'bottom'] }),
        size: num('Font size in project pixels (default depends on format)'),
        color: str('CSS colour, e.g. #ffffff'),
        background: str('Box colour behind the text, e.g. #000000aa (optional)'),
        animation: str('In/out animation', { enum: ['none', 'fade', 'pop', 'slideUp', 'typewriter', 'words', 'zoom', 'blur'] }),
      },
      ['text'],
    ),
  },
  {
    name: 'add_lower_third',
    description: 'Add a lower third (name + role) at a time.',
    inputSchema: obj({ name: str('Name'), role: str('Role / subtitle line'), start: num('seconds (default: playhead)'), style: str('Look', { enum: ['classic', 'modern', 'band', 'pill'] }) }, ['name']),
  },
  {
    name: 'auto_subtitles',
    description: 'Create subtitles from the speech (local Whisper) as a subtitle track. karaoke=true highlights each spoken word.',
    inputSchema: obj({ karaoke: bool('Highlight spoken words (default true)'), clip_id: str('Speech clip (default: the longest clip with sound)') }),
  },
  {
    name: 'punch_zooms',
    description: 'Talking-head jump zooms: zoom in and out on new sentences of the transcribed speech (replaces scale keyframes of those clips).',
    inputSchema: obj({ strength: num('0.08 light, 0.12 medium, 0.18 strong (default 0.12)'), smooth: bool('Glide instead of hard cut'), faces: bool('Zoom onto the face instead of the centre (default true)') }),
  },
  { name: 'clear_punch_zooms', description: 'Remove the jump zooms again.', inputSchema: obj() },
  {
    name: 'fit_music',
    description: 'Make a music clip end exactly with the video: cuts out or repeats a middle part on the beat, with short crossfades.',
    inputSchema: obj({ clip_id: str('Music clip (default: the music on the timeline)') }),
  },
  {
    name: 'sync_to_beats',
    description: 'Arrange the picture clips one after another on the beat of the music (each clip lasts `every` beats).',
    inputSchema: obj({ every: num('Beats per clip, e.g. 1, 2, 4 (default 2)'), music_clip_id: str('Music clip (optional)'), clip_ids: ids('Clips to arrange (default: all picture clips)') }),
  },
  {
    name: 'auto_duck',
    description: 'Lower the music automatically while someone speaks.',
    inputSchema: obj({ duck_db: num('How much quieter, dB (default -12)'), music_clip_id: str('Music clip (optional)') }),
  },
  {
    name: 'first_cut',
    description: 'Automatic first cut: picks the best moments from the footage and cuts them to the beat of the music.',
    inputSchema: obj({
      length: str('Target length', { enum: ['music', '15', '30', '60'] }),
      pace: str('Cutting pace', { enum: ['calm', 'lively'] }),
      media_ids: ids('Footage (default: all videos/images in the pool)'),
      music_id: str('Music media id (default: the first audio file, or none)'),
      append: bool('Append instead of replacing the timeline'),
    }),
    destructive: true,
  },
  { name: 'add_marker', description: 'Set a marker on the timeline.', inputSchema: obj({ at: num('seconds (default: playhead)'), name: str('Label') }) },
  {
    name: 'set_project',
    description: 'Change project name or format (e.g. 1080x1920 for vertical).',
    inputSchema: obj({ name: str('Project name'), width: num('px'), height: num('px'), fps: num('frames per second') }),
  },
  {
    name: 'new_project',
    description: 'Start a new empty project (the current one stays saved in the browser).',
    inputSchema: obj({ name: str('Name'), format: str('Format', { enum: ['wide', 'vertical', 'square'] }) }),
  },
  { name: 'seek', description: 'Move the playhead.', inputSchema: obj({ at: num('seconds') }, ['at']) },
  {
    name: 'screenshot',
    description: 'Look at the video: returns the frame at a time (default: playhead) as an image.',
    inputSchema: obj({ at: num('seconds (optional)') }),
    readOnly: true,
  },
  { name: 'undo', description: 'Undo the last change(s).', inputSchema: obj({ steps: num('How many (default 1)') }) },
  { name: 'redo', description: 'Redo undone change(s).', inputSchema: obj({ steps: num('How many (default 1)') }) },
  {
    name: 'import_files',
    description: "Import video, audio, image or subtitle files from this computer into the media pool. Paths are absolute or start with ~. Returns the new media ids. Files are copied into the browser's memory, so very large files take a moment.",
    inputSchema: obj({ paths: ids('File paths'), add_to_timeline: bool('Also append them to the timeline') }, ['paths']),
  },
  {
    name: 'export_video',
    description:
      'Render the timeline to an MP4 file on this computer. format: project = project format, wide 16:9 (YouTube), vertical 9:16 (Reels/Shorts/TikTok), portrait 4:5, square 1:1 – other aspect ratios are center-cropped. Saved to `path` or to the Videos/ZwiebelCutter folder. Rendering long videos takes a while.',
    inputSchema: obj({ format: str('Target format (default project)', { enum: ['project', 'wide', 'vertical', 'portrait', 'square'] }), path: str('Target file or folder (optional)'), range: str('all or inout (between in/out points)', { enum: ['all', 'inout'] }) }),
  },
  {
    name: 'wait',
    description: 'Wait for a long task (transcription, subtitles, export …) that returned a task_id because it was still running.',
    inputSchema: obj({ task_id: str('task id') }, ['task_id']),
    readOnly: true,
    local: true,
  },
];

export function toolList() {
  return TOOLS.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: t.inputSchema,
    annotations: { readOnlyHint: !!t.readOnly, destructiveHint: !!t.destructive, openWorldHint: false },
  }));
}

// ---------------------------------------------------------------- Herkunft prüfen

const EXTRA = (process.env.ZWIEBEL_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
/** Nur die ZwiebelCutter-Webseite und lokale Entwicklungsserver dürfen sich verbinden */
export function originAllowed(origin) {
  if (!origin) return false;
  if (origin === 'https://jonizibl.github.io' || EXTRA.includes(origin)) return true;
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin);
}

// ---------------------------------------------------------------- WebSocket (RFC 6455, minimal)

class Socket {
  constructor(sock) {
    this.sock = sock;
    this.buf = Buffer.alloc(0);
    this.frag = null;
    this.onmessage = () => {};
    this.onclose = () => {};
    this.closed = false;
    sock.on('data', (d) => this.#data(d));
    const end = () => {
      if (this.closed) return;
      this.closed = true;
      this.onclose();
    };
    sock.on('close', end);
    sock.on('error', end);
  }
  #data(d) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    for (;;) {
      const b = this.buf;
      if (b.length < 2) return;
      const fin = (b[0] & 0x80) !== 0;
      const op = b[0] & 0x0f;
      const masked = (b[1] & 0x80) !== 0;
      let len = b[1] & 0x7f;
      let o = 2;
      if (len === 126) {
        if (b.length < 4) return;
        len = b.readUInt16BE(2);
        o = 4;
      } else if (len === 127) {
        if (b.length < 10) return;
        len = Number(b.readBigUInt64BE(2));
        o = 10;
      }
      const mo = o;
      if (masked) o += 4;
      if (b.length < o + len) return;
      let payload = b.subarray(o, o + len);
      if (masked) {
        const mask = b.subarray(mo, mo + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }
      this.buf = b.subarray(o + len);
      if (op === 8) return this.close();
      if (op === 9) {
        this.#send(10, payload);
        continue;
      }
      if (op === 10) continue;
      if (op === 0 && this.frag) {
        this.frag.parts.push(payload);
        if (fin) {
          const { op: fop, parts } = this.frag;
          this.frag = null;
          this.#emit(fop, Buffer.concat(parts));
        }
        continue;
      }
      if (!fin) {
        this.frag = { op, parts: [payload] };
        continue;
      }
      this.#emit(op, payload);
    }
  }
  #emit(op, payload) {
    if (op === 1) this.onmessage(payload.toString('utf8'), false);
    else if (op === 2) this.onmessage(payload, true);
  }
  #send(op, payload) {
    if (this.closed) return;
    const len = payload.length;
    const head = len < 126 ? Buffer.alloc(2) : len < 65536 ? Buffer.alloc(4) : Buffer.alloc(10);
    head[0] = 0x80 | op;
    if (len < 126) head[1] = len;
    else if (len < 65536) {
      head[1] = 126;
      head.writeUInt16BE(len, 2);
    } else {
      head[1] = 127;
      head.writeBigUInt64BE(BigInt(len), 2);
    }
    this.sock.write(Buffer.concat([head, payload]));
  }
  sendText(s) {
    this.#send(1, Buffer.from(s, 'utf8'));
  }
  sendBinary(b) {
    this.#send(2, b);
  }
  close() {
    if (this.closed) return;
    try {
      this.#send(8, Buffer.alloc(0));
    } catch {
      /* egal */
    }
    this.sock.end();
  }
}

// ---------------------------------------------------------------- Brücke zum Tab

const log = (...a) => process.stderr.write('[zwiebelcutter-mcp] ' + a.join(' ') + '\n');

/** Verbundene Tabs; aktiv ist der zuletzt benutzte */
const tabs = new Set();
let active = null;
let callSeq = 0;
let xferSeq = 0;
/** laufende Aufrufe im Tab: id → {resolve, progressToken, task} */
const calls = new Map();
/** eingehende Dateien vom Tab: xfer → {name, parts, size} */
const incoming = new Map();
/** fertige Dateien vom Tab, auf die ein Aufruf wartet: xfer → Buffer */
const received = new Map();
/** lange Aufgaben, die über `wait` abgeholt werden: task → {promise, done, result, progress} */
const tasks = new Map();
let taskSeq = 0;

function tab() {
  if (active && !active.closed) return active;
  active = [...tabs].pop() ?? null;
  return active;
}

function onTabMessage(ws, data, binary) {
  if (binary) {
    const x = data.readUInt32BE(0);
    const f = incoming.get(x);
    if (f) f.parts.push(Buffer.from(data.subarray(4)));
    return;
  }
  let m;
  try {
    m = JSON.parse(data);
  } catch {
    return;
  }
  if (m.type === 'hello') {
    ws.info = { project: m.project, version: m.version };
    active = ws;
    log(`Tab verbunden (${m.project ?? 'ohne Projekt'})`);
  } else if (m.type === 'focus') {
    active = ws;
    if (m.project) ws.info = { ...ws.info, project: m.project };
  } else if (m.type === 'file') {
    incoming.set(m.xfer, { name: m.name, parts: [] });
  } else if (m.type === 'fileEnd') {
    const f = incoming.get(m.xfer);
    incoming.delete(m.xfer);
    if (f) received.set(m.xfer, { name: f.name, data: Buffer.concat(f.parts) });
  } else if (m.type === 'progress') {
    const c = calls.get(m.id);
    if (!c) return;
    c.progress = { progress: m.progress, total: m.total ?? 1, message: m.message };
    if (c.progressToken != null) notify('notifications/progress', { progressToken: c.progressToken, progress: m.progress, total: m.total ?? 1, message: m.message });
  } else if (m.type === 'result') {
    const c = calls.get(m.id);
    if (!c) return;
    calls.delete(m.id);
    c.resolve({ content: m.content ?? [], isError: !!m.isError });
  }
}

function sendFileToTab(ws, name, data, mtime) {
  const xfer = ++xferSeq;
  ws.sendText(JSON.stringify({ type: 'file', xfer, name, size: data.length, mtime }));
  for (let o = 0; o < data.length; o += CHUNK) {
    const part = data.subarray(o, o + CHUNK);
    const b = Buffer.allocUnsafe(4 + part.length);
    b.writeUInt32BE(xfer, 0);
    part.copy(b, 4);
    ws.sendBinary(b);
  }
  ws.sendText(JSON.stringify({ type: 'fileEnd', xfer }));
  return xfer;
}

const text = (t, isError = false) => ({ content: [{ type: 'text', text: t }], isError });

function noTab() {
  return text(
    `ZwiebelCutter is not connected. Ask the user to open ${APP_URL} in Chrome or Edge on this computer and switch on "Claude-Steuerung" in the menu (☰). ` +
      `If the browser asks whether the page may access devices on the local network, they should allow it. Then try again.`,
    true,
  );
}

function expandPath(p) {
  if (!p) return p;
  if (p === '~' || p.startsWith('~/') || p.startsWith('~\\')) return join(homedir(), p.slice(1));
  return p;
}

function videosDir() {
  const base = process.platform === 'darwin' ? 'Movies' : 'Videos';
  return join(homedir(), base, 'ZwiebelCutter');
}

function freeName(dir, name) {
  const ext = extname(name);
  const stem = name.slice(0, name.length - ext.length).replace(/[\\/:*?"<>|]+/g, '-').trim() || 'ZwiebelCutter';
  let out = join(dir, stem + ext);
  for (let i = 2; existsSync(out); i++) out = join(dir, `${stem} (${i})${ext}`);
  return out;
}

/** Ziel für einen Export: Ordner oder Datei; nie eine vorhandene Datei überschreiben */
function exportTarget(path, name) {
  let p = expandPath(path);
  if (!p) {
    mkdirSync(videosDir(), { recursive: true });
    return freeName(videosDir(), name);
  }
  p = resolve(p);
  if (existsSync(p) && statSync(p).isDirectory()) return freeName(p, name);
  if (!extname(p)) {
    mkdirSync(p, { recursive: true });
    return freeName(p, name);
  }
  mkdirSync(resolve(p, '..'), { recursive: true });
  return existsSync(p) ? freeName(resolve(p, '..'), basename(p)) : p;
}

/** Werkzeugaufruf an den Tab schicken; vorbereitet/abgeschlossen werden Dateien hier */
async function callTab(name, args, progressToken, task) {
  const ws = tab();
  if (!ws) return noTab();
  args = { ...(args ?? {}) };
  let exportPath;
  if (name === 'import_files') {
    const files = [];
    const errors = [];
    for (const raw of args.paths ?? []) {
      const p = resolve(expandPath(String(raw)));
      try {
        if (!isAbsolute(p)) throw new Error('not an absolute path');
        const st = await fsp.stat(p);
        if (!st.isFile()) throw new Error('not a file');
        const data = await fsp.readFile(p);
        files.push({ xfer: sendFileToTab(ws, basename(p), data, st.mtimeMs), name: basename(p), path: p });
      } catch (e) {
        errors.push(`${raw}: ${e.message}`);
      }
    }
    if (!files.length) return text(`Nothing imported. ${errors.join('; ')}`, true);
    args = { files, errors, add_to_timeline: !!args.add_to_timeline };
  }
  if (name === 'export_video') {
    exportPath = args.path;
    delete args.path;
  }
  const id = ++callSeq;
  if (task) task.callId = id;
  const res = await new Promise((resolveCall) => {
    calls.set(id, { resolve: resolveCall, progressToken, ws });
    ws.sendText(JSON.stringify({ type: 'call', id, tool: name, args }));
  });
  // Datei vom Tab (Export) speichern
  const out = [];
  for (const c of res.content) {
    if (c.type === 'file') {
      const f = received.get(c.xfer);
      received.delete(c.xfer);
      if (!f) {
        out.push({ type: 'text', text: 'The file did not arrive.' });
        res.isError = true;
        continue;
      }
      try {
        const target = exportTarget(exportPath, f.name);
        await fsp.writeFile(target, f.data);
        out.push({ type: 'text', text: `Saved: ${target} (${(f.data.length / 1e6).toFixed(1)} MB)` });
      } catch (e) {
        out.push({ type: 'text', text: `Could not save the file: ${e.message}` });
        res.isError = true;
      }
    } else out.push(c);
  }
  return { content: out, isError: res.isError };
}

/** Lange Aufgaben nach WAIT_MS als task zurückgeben, damit Clients nicht abbrechen */
async function runTool(name, args, progressToken) {
  const def = TOOLS.find((t) => t.name === name);
  if (!def) return text(`Unknown tool: ${name}`, true);
  if (name === 'wait') return waitTask(args?.task_id);
  const task = { done: false, result: null, started: Date.now(), name, callId: 0 };
  task.promise = callTab(name, args, progressToken, task).then(
    (r) => ((task.done = true), (task.result = r), r),
    (e) => ((task.done = true), (task.result = text(String(e?.message ?? e), true)), task.result),
  );
  return race(task, () => {
    const tid = `t${++taskSeq}`;
    tasks.set(tid, task);
    return tid;
  });
}

async function race(task, makeId) {
  let timer;
  const timeout = new Promise((r) => (timer = setTimeout(() => r(null), WAIT_MS)));
  const r = await Promise.race([task.promise, timeout]);
  clearTimeout(timer);
  if (r) return r;
  const tid = task.id ?? (task.id = makeId());
  const p = calls.get(task.callId)?.progress;
  const pct = p ? ` (${Math.round((p.progress / (p.total || 1)) * 100)} %${p.message ? ', ' + p.message : ''})` : '';
  return text(`${task.name} is still running${pct}. Call the tool "wait" with task_id "${tid}" to get the result.`);
}

async function waitTask(tid) {
  const task = tasks.get(tid);
  if (!task) return text(`Unknown task_id ${tid}.`, true);
  if (task.done) {
    tasks.delete(tid);
    return task.result;
  }
  const r = await race(task, () => tid);
  if (task.done) tasks.delete(tid);
  return r;
}

// ---------------------------------------------------------------- MCP über stdio

const SUPPORTED = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}
function notify(method, params) {
  send({ jsonrpc: '2.0', method, params });
}

async function handle(msg) {
  const { id, method, params } = msg;
  const reply = (result) => id != null && send({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => id != null && send({ jsonrpc: '2.0', id, error: { code, message } });
  switch (method) {
    case 'initialize': {
      const want = params?.protocolVersion;
      return reply({
        protocolVersion: SUPPORTED.includes(want) ? want : SUPPORTED[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'zwiebelcutter', title: 'ZwiebelCutter', version: VERSION },
        instructions:
          'Controls the ZwiebelCutter video editor open in the browser on this computer. Start with get_project. Times are timeline seconds. ' +
          'For text-based edits call get_transcript (transcribe=true if needed), then delete_words. Use screenshot to look at the result. Every edit can be undone with undo. ' +
          'Long tasks return a task_id: call wait with it.',
      });
    }
    case 'notifications/initialized':
    case 'notifications/cancelled':
      return;
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: toolList() });
    case 'tools/call': {
      const r = await runTool(params?.name, params?.arguments ?? {}, params?._meta?.progressToken);
      return reply(r);
    }
    case 'prompts/list':
      return reply({ prompts: [] });
    case 'resources/list':
      return reply({ resources: [] });
    case 'resources/templates/list':
      return reply({ resourceTemplates: [] });
    default:
      if (id != null) return fail(-32601, `Method not found: ${method}`);
  }
}

function startStdio() {
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
        continue;
      }
      for (const m of Array.isArray(msg) ? msg : [msg]) {
        handle(m).catch((e) => m.id != null && send({ jsonrpc: '2.0', id: m.id, error: { code: -32603, message: String(e?.message ?? e) } }));
      }
    }
  });
  process.stdin.on('end', () => process.exit(0));
}

// ---------------------------------------------------------------- HTTP/WebSocket-Server

function startBridge(port = Number(process.env.ZWIEBEL_PORT) || BASE_PORT, tries = PORT_COUNT) {
  const srv = createServer((req, res) => {
    // kleine Statusseite, z. B. zum Ausprobieren im Browser
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ app: 'zwiebelcutter-mcp', version: VERSION, tabs: tabs.size }));
  });
  srv.on('upgrade', (req, sock) => {
    const origin = req.headers.origin;
    if (req.url !== '/zc' || !originAllowed(origin) || req.headers.upgrade?.toLowerCase() !== 'websocket') {
      sock.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    sock.setNoDelay(true);
    const ws = new Socket(sock);
    tabs.add(ws);
    ws.sendText(JSON.stringify({ type: 'welcome', version: VERSION, client: clientName }));
    ws.onmessage = (d, bin) => onTabMessage(ws, d, bin);
    ws.onclose = () => {
      tabs.delete(ws);
      if (active === ws) active = null;
      // offene Aufrufe dieses Tabs beenden
      for (const [id, c] of calls) {
        if (c.ws !== ws) continue;
        calls.delete(id);
        c.resolve(text('The ZwiebelCutter tab was closed or reloaded before the task finished.', true));
      }
      log('Tab getrennt');
    };
  });
  srv.on('error', (e) => {
    if (e.code === 'EADDRINUSE' && tries > 1) startBridge(port + 1, tries - 1);
    else log(`Kein freier Port (${e.message}) – die Verbindung zum Tab ist nicht möglich.`);
  });
  srv.listen(port, '127.0.0.1', () => log(`wartet auf ZwiebelCutter auf 127.0.0.1:${port}`));
}

let clientName = 'Claude';
const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  if (process.argv.includes('--version')) {
    console.log(VERSION);
    process.exit(0);
  }
  clientName = process.env.ZWIEBEL_CLIENT || 'Claude';
  startStdio();
  startBridge();
}
