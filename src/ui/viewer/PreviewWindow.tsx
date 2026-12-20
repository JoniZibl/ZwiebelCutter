/**
 * Vorschau als eigenes Fenster (Desktop): Das Vorschaubild wird in ein
 * separates Browserfenster ausgelagert, das man frei verschieben, z. B. auf
 * einen zweiten Bildschirm ziehen, groß ziehen oder als Vollbild zeigen kann.
 *
 * Technik: Das Fenster gehört zur selben Seite (gleicher Ursprung). React
 * rendert über eine zweite Wurzel direkt in dessen Dokument, die Stores sind
 * geteilt – Abspielkopf, Schnitt und Wiedergabe bleiben also automatisch
 * synchron. Die Engine zeichnet in das Canvas des neuen Fensters und nimmt
 * dessen Bildtakt, damit die Wiedergabe weiterläuft, wenn das Hauptfenster
 * hinten liegt.
 */
import { useEffect, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { formatTimecode } from '../../core/time';
import { timelineDuration } from '../../core/timelineOps';
import { engine } from '../../engine/playbackEngine';
import { t as tr, useT } from '../../i18n';
import { playback, usePlaybackStore } from '../../state/playbackStore';
import { useProjectStore, useSettings, useTimeline } from '../../state/projectStore';
import { toast } from '../../state/toastStore';
import { ui, useUiStore } from '../../state/uiStore';
import { Icon, type IconName } from '../common/Icon';

let win: Window | null = null;
let root: Root | null = null;
let poll = 0;
let syncObs: MutationObserver | null = null;

/** Gibt es diese Möglichkeit hier? (Desktop mit Maus, kein eingebetteter Rahmen) */
export function previewWindowSupported() {
  if (typeof window === 'undefined' || typeof window.open !== 'function') return false;
  if (matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches) return false;
  return true;
}

export function previewWindowOpen() {
  return !!win && !win.closed;
}

/** Hat der Rechner mehrere Bildschirme? (nur Chrome/Edge wissen das) */
export function hasSecondScreen(w: Window = window) {
  return (w.screen as Screen & { isExtended?: boolean }).isExtended === true;
}

type ScreenInfo = { availLeft: number; availTop: number; availWidth: number; availHeight: number; left: number; top: number; isPrimary?: boolean };
type ScreenDetails = { screens: ScreenInfo[]; currentScreen: ScreenInfo };

/**
 * Schiebt das Fenster auf einen anderen Bildschirm als den, auf dem `from`
 * gerade liegt, und macht es dort so groß wie möglich. Braucht in Chrome/Edge
 * einmal die Erlaubnis „Fenster verwalten“.
 */
export async function moveToOtherScreen(target: Window, from: Window = window): Promise<boolean> {
  const getDetails = (from as Window & { getScreenDetails?: () => Promise<ScreenDetails> }).getScreenDetails;
  if (!getDetails) return false;
  try {
    const det = await getDetails.call(from);
    const cur = det.currentScreen;
    const other = det.screens.find((s) => s.left !== cur.left || s.top !== cur.top);
    if (!other) return false;
    target.moveTo(other.availLeft, other.availTop);
    target.resizeTo(other.availWidth, other.availHeight);
    return true;
  } catch {
    return false;
  }
}

/** Übernimmt Stylesheets, Farbschema und Oberflächengröße ins neue Fenster */
function mirrorDocument(d: Document) {
  for (const node of document.head.querySelectorAll('style, link[rel="stylesheet"]')) d.head.appendChild(d.importNode(node, true));
  const copyAttrs = () => {
    const src = document.documentElement;
    const dst = d.documentElement;
    for (const a of [...dst.attributes]) if (!src.hasAttribute(a.name)) dst.removeAttribute(a.name);
    for (const a of [...src.attributes]) dst.setAttribute(a.name, a.value);
    d.body.className = document.body.className;
  };
  copyAttrs();
  syncObs?.disconnect();
  syncObs = new MutationObserver(copyAttrs);
  syncObs.observe(document.documentElement, { attributes: true });
  syncObs.observe(document.body, { attributes: true, attributeFilter: ['class'] });
}

/** Tasten im Vorschaufenster wirken wie im Hauptfenster (Leertaste, J/K/L, Pfeile …) */
function forwardKeys(w: Window) {
  w.addEventListener('keydown', (e) => {
    const el = e.target as HTMLElement | null;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return;
    if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      toggleFullscreen(w);
      return;
    }
    if (e.key === 'Escape' && w.document.fullscreenElement) return;
    const copy = new KeyboardEvent('keydown', { key: e.key, code: e.code, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey, repeat: e.repeat, bubbles: true, cancelable: true });
    window.dispatchEvent(copy);
    if (copy.defaultPrevented) e.preventDefault();
  });
}

function toggleFullscreen(w: Window) {
  const d = w.document;
  if (d.fullscreenElement) void d.exitFullscreen();
  else void d.documentElement.requestFullscreen().catch(() => undefined);
}

/**
 * Öffnet die Vorschau in einem eigenen Fenster (muss aus einem Klick heraus
 * aufgerufen werden, sonst blockiert der Browser das Fenster).
 * `screen2`: gleich auf den zweiten Bildschirm schieben.
 */
export function openPreviewWindow(opts: { screen2?: boolean } = {}) {
  if (previewWindowOpen()) {
    win!.focus();
    if (opts.screen2) void moveToOtherScreen(win!);
    return true;
  }
  const s = useProjectStore.getState().project.settings;
  const aspect = s.width / s.height;
  const maxW = Math.round(screen.availWidth * 0.55);
  const maxH = Math.round(screen.availHeight * 0.7);
  let w = maxW,
    h = Math.round(w / aspect) + 56;
  if (h > maxH) {
    h = maxH;
    w = Math.round((h - 56) * aspect);
  }
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - w) / 2 + 60));
  const top = Math.max(0, Math.round(window.screenY + 80));
  const popup = window.open('', 'zc-preview', `popup=yes,width=${w},height=${h},left=${left},top=${top}`);
  if (!popup) {
    toast(tr('pw.blocked'), 'error');
    return false;
  }
  win = popup;
  const d = popup.document;
  d.open();
  d.write(`<!doctype html><html><head><meta charset="utf-8"><base href="${location.href.replace(/"/g, '&quot;')}"><title>${tr('pw.windowTitle')}</title></head><body><div id="zc-pw-root" style="height:100vh"></div></body></html>`);
  d.close();
  mirrorDocument(d);
  forwardKeys(popup);
  root = createRoot(d.getElementById('zc-pw-root')!);
  root.render(<PreviewWindowApp w={popup} />);
  ui().set({ previewWindow: true });
  popup.addEventListener('pagehide', () => setTimeout(cleanup, 0));
  clearInterval(poll);
  poll = window.setInterval(() => {
    if (!win || win.closed) cleanup();
  }, 800);
  if (opts.screen2) void moveToOtherScreen(popup);
  return true;
}

/** Holt die Vorschau ins Hauptfenster zurück */
export function closePreviewWindow() {
  const w = win;
  cleanup();
  try {
    w?.close();
  } catch {
    /* schon zu */
  }
}

export function togglePreviewWindow() {
  if (previewWindowOpen()) closePreviewWindow();
  else openPreviewWindow();
}

export function focusPreviewWindow() {
  win?.focus();
}

function cleanup() {
  if (!win && !root) return;
  clearInterval(poll);
  syncObs?.disconnect();
  syncObs = null;
  try {
    root?.unmount();
  } catch {
    /* Dokument schon weg */
  }
  root = null;
  win = null;
  ui().set({ previewWindow: false });
}

if (typeof window !== 'undefined') window.addEventListener('pagehide', () => closePreviewWindow());

// ───────────────────────────────────────── Inhalt des Fensters

function PreviewWindowApp({ w }: { w: Window }) {
  const t = useT();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: w.innerWidth, h: w.innerHeight });
  const [full, setFull] = useState(false);
  const [bar, setBar] = useState(true);
  const settings = useSettings();
  const checker = useUiStore((s) => s.showTransparency);

  useEffect(() => {
    const c = canvasRef.current!;
    engine.attach(c);
    engine.requestRender(playback().frame, true);
    return () => engine.detach(c);
  }, []);

  useEffect(() => {
    const onResize = () => setSize({ w: w.innerWidth, h: w.innerHeight });
    const onFs = () => setFull(!!w.document.fullscreenElement);
    w.addEventListener('resize', onResize);
    w.document.addEventListener('fullscreenchange', onFs);
    return () => {
      w.removeEventListener('resize', onResize);
      w.document.removeEventListener('fullscreenchange', onFs);
    };
  }, [w]);

  // Leiste im Vollbild nach kurzer Zeit ausblenden, bei Mausbewegung zeigen
  useEffect(() => {
    if (!full) {
      setBar(true);
      return;
    }
    let timer = 0;
    const show = () => {
      setBar(true);
      w.clearTimeout(timer);
      timer = w.setTimeout(() => setBar(false), 2200);
    };
    show();
    w.addEventListener('pointermove', show);
    return () => {
      w.clearTimeout(timer);
      w.removeEventListener('pointermove', show);
    };
  }, [full, w]);

  const barH = full ? 0 : 52;
  const aspect = settings.width / settings.height;
  let dw = size.w,
    dh = dw / aspect;
  if (dh > size.h - barH) {
    dh = size.h - barH;
    dw = dh * aspect;
  }

  useEffect(() => {
    w.document.title = `${useProjectStore.getState().project.name} – ${t('pw.windowTitle')}`;
  });

  return (
    <div className="relative h-full overflow-hidden bg-black text-fg" data-testid="pw-app" style={{ cursor: full && !bar ? 'none' : undefined }}>
      <div className="absolute inset-x-0 top-0 flex items-center justify-center" style={{ height: size.h - barH }} onDoubleClick={() => toggleFullscreen(w)}>
        <div className={checker ? 'checker' : 'bg-black'} style={{ width: Math.max(0, dw), height: Math.max(0, dh) }}>
          <canvas ref={canvasRef} data-testid="pw-canvas" className="h-full w-full" />
        </div>
      </div>
      <div className={`absolute inset-x-0 bottom-0 transition-opacity duration-300 ${bar ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
        <PwBar w={w} full={full} />
      </div>
    </div>
  );
}

function PwButton({ icon, title, onClick, testid, active }: { icon: IconName; title: string; onClick: () => void; testid?: string; active?: boolean }) {
  return (
    <button
      data-testid={testid}
      title={title}
      onClick={onClick}
      className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-white/10 ${active ? 'text-accenthi' : 'text-fg2 hover:text-fg'}`}
    >
      <Icon name={icon} size={16} />
    </button>
  );
}

function PwBar({ w, full }: { w: Window; full: boolean }) {
  const t = useT();
  const frame = usePlaybackStore((s) => s.frame);
  const playing = usePlaybackStore((s) => s.playing);
  const rate = usePlaybackStore((s) => s.rate);
  const fps = useSettings().fps;
  const dur = timelineDuration(useTimeline());
  const multi = hasSecondScreen(w);
  return (
    <div className={`flex h-[52px] items-center gap-1 px-3 ${full ? 'bg-gradient-to-t from-black/85 to-transparent' : 'border-t border-white/5 bg-bg1'}`}>
      <span className="tc w-[8.5rem] text-[1rem] text-accenthi">{formatTimecode(frame, fps)}</span>
      <div className="flex flex-1 items-center justify-center gap-0.5">
        <PwButton icon="prev" title={t('cmd.home')} onClick={() => engine.seek(0)} />
        <PwButton icon="stepBack" title={`${t('cmd.prevFrame')} (←)`} onClick={() => engine.step(-1)} />
        <button
          data-testid="pw-play"
          title={`${t('cmd.playPause')} (Leertaste)`}
          onClick={() => engine.togglePlay()}
          className="zc-primary mx-1.5 flex h-9 w-9 items-center justify-center rounded-full"
        >
          <Icon name={playing && rate === 1 ? 'pause' : 'play'} size={14} />
        </button>
        <PwButton icon="stepFwd" title={`${t('cmd.nextFrame')} (→)`} onClick={() => engine.step(1)} />
        <PwButton icon="next" title={t('cmd.end')} onClick={() => engine.seek(Math.max(0, dur - 1))} />
      </div>
      <span className="tc mr-2 hidden w-[8.5rem] text-right text-[0.88rem] text-fg3 sm:inline">{formatTimecode(dur, fps)}</span>
      {multi && !full && <PwButton icon="screen2" testid="pw-screen2" title={t('pw.otherScreen')} onClick={() => void moveToOtherScreen(w, w)} />}
      <PwButton icon="fullscreen" testid="pw-fullscreen" title={`${t(full ? 'pw.exitFullscreen' : 'cmd.fullscreen')} (F)`} active={full} onClick={() => toggleFullscreen(w)} />
      <PwButton icon="popin" testid="pw-back" title={t('pw.back')} onClick={() => closePreviewWindow()} />
    </div>
  );
}
