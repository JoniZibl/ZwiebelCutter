/**
 * Gerätedaten für „Fehler melden“. Nichts davon wird automatisch verschickt:
 * Die Angaben landen nur im Meldungstext, den die Person selbst sieht und
 * selbst abschickt (GitHub) oder kopiert. Keine Dateinamen, keine Inhalte.
 */
import { getProject } from '../state/projectStore';
import { ui } from '../state/uiStore';
import { inNativeShell } from './pwa';

export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';

// ───────────────────────────────────────── letzte Fehler

const errors: { at: number; text: string }[] = [];
let installed = false;
let onFirstError: ((text: string) => void) | null = null;

/** Pfade und Abfragen aus Fehlertexten entfernen (nur Dateiname bleibt) */
export function cleanError(text: string) {
  return text
    .replace(/(?:blob:)?(?:https?|file):\/\/[^\s)]*\/([^\s/)?#]+)(?:[?#][^\s):]*)?/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

function remember(text: string) {
  const clean = cleanError(text);
  if (!clean || errors.some((e) => e.text === clean)) return;
  errors.push({ at: Date.now(), text: clean });
  if (errors.length > 8) errors.shift();
  const cb = onFirstError;
  onFirstError = null;
  cb?.(clean);
}

/** Sammelt unbehandelte Fehler; `firstError` wird beim ersten Fehler einmal aufgerufen */
export function installErrorLog(firstError?: (text: string) => void) {
  if (installed) return;
  installed = true;
  onFirstError = firstError ?? null;
  window.addEventListener('error', (e) => {
    if (!e.message) return; // Ladefehler von Bildern o. Ä.
    const where = e.filename ? ` (${e.filename}:${e.lineno})` : '';
    remember(`${e.message}${where}`);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason as { message?: string; name?: string } | string | undefined;
    if (r && typeof r === 'object' && r.name === 'AbortError') return;
    remember(typeof r === 'string' ? r : `${r?.name ?? 'Error'}: ${r?.message ?? String(r)}`);
  });
}

export function recentErrors() {
  return errors.slice();
}

// ───────────────────────────────────────── Gerät und Browser

function gpuName() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return 'kein WebGL2';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? (gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) as string) : (gl.getParameter(gl.RENDERER) as string);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name.slice(0, 120);
  } catch {
    return '?';
  }
}

async function encoders() {
  const VE = (globalThis as { VideoEncoder?: typeof VideoEncoder }).VideoEncoder;
  const AE = (globalThis as { AudioEncoder?: typeof AudioEncoder }).AudioEncoder;
  if (!VE) return 'keine WebCodecs';
  const v = async (codec: string) => (await VE.isConfigSupported({ codec, width: 1280, height: 720, bitrate: 4e6, framerate: 30 }).catch(() => ({ supported: false }))).supported;
  const a = async (codec: string) => (AE ? (await AE.isConfigSupported({ codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 }).catch(() => ({ supported: false }))).supported : false);
  const list: [string, Promise<boolean | undefined>][] = [
    ['H.264', v('avc1.42001f')],
    ['VP9', v('vp09.00.10.08')],
    ['AV1', v('av01.0.04M.08')],
    ['AAC', a('mp4a.40.2')],
    ['Opus', a('opus')],
  ];
  const res = await Promise.all(list.map(async ([n, p]) => `${n} ${(await p) ? '✓' : '✗'}`));
  return res.join(', ');
}

/** Alle Angaben als Liste „Bezeichnung: Wert“ */
export async function collectDiagnostics(): Promise<[string, string][]> {
  const nav = navigator as Navigator & { deviceMemory?: number; userAgentData?: { platform?: string; mobile?: boolean } };
  const out: [string, string][] = [
    ['Version', APP_VERSION],
    ['Browser', nav.userAgent],
  ];
  if (nav.userAgentData?.platform) out.push(['Plattform', `${nav.userAgentData.platform}${nav.userAgentData.mobile ? ' (mobil)' : ''}`]);
  out.push(
    ['Bildschirm', `${screen.width}×${screen.height} @${devicePixelRatio}x, Fenster ${innerWidth}×${innerHeight}`],
    ['Kerne / Speicher', `${nav.hardwareConcurrency ?? '?'} / ${nav.deviceMemory ? nav.deviceMemory + ' GB' : '?'}`],
    ['Grafik', gpuName()],
    ['WebGPU', 'gpu' in nav ? 'ja' : 'nein'],
    ['Codecs', await encoders()],
    ['Isoliert (SharedArrayBuffer)', globalThis.crossOriginIsolated ? 'ja' : 'nein'],
    ['Art', inNativeShell ? 'Android-App' : matchMedia('(display-mode: standalone)').matches ? 'installierte Web-App' : 'Browser-Tab'],
  );
  try {
    const est = await navigator.storage?.estimate?.();
    const persisted = await navigator.storage?.persisted?.();
    if (est?.quota) out.push(['Speicher', `${Math.round((est.usage ?? 0) / 1e6)} von ${Math.round(est.quota / 1e6)} MB${persisted ? ', dauerhaft' : ''}`]);
  } catch {
    /* nicht verfügbar */
  }
  try {
    const p = getProject();
    const tl = p.timelines[p.activeTimelineId];
    const s = p.settings;
    out.push(['Projekt', `${s.width}×${s.height}, ${s.fps} fps, ${Object.keys(tl.clips).length} Clips, ${Object.keys(p.media).length} Medien`]);
    const u = ui();
    out.push(['Ansicht', `${u.mode}, Seite ${u.page}, Sprache ${u.lang}`]);
  } catch {
    /* noch kein Projekt */
  }
  const errs = recentErrors();
  if (errs.length) out.push(['Letzte Fehler', errs.map((e) => `\n  - ${new Date(e.at).toLocaleTimeString()} ${e.text}`).join('')]);
  return out;
}

export function diagnosticsText(list: [string, string][]) {
  return list.map(([k, v]) => `- **${k}:** ${v}`).join('\n');
}
