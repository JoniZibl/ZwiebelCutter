/**
 * Handy: Beim Antippen wechselt die App in den Vollbildmodus (ohne Browserleisten).
 * Browser erlauben Vollbild nur nach einer Berührung – deshalb beim ersten Tippen.
 * Verlässt man das Vollbild (Zurück-Geste), holt das nächste Tippen es zurück.
 * Nicht im installierten Modus (dort gibt es keine Leisten) und nicht in der App-Hülle.
 * iPhone-Safari erlaubt Webseiten kein Vollbild – dort hilft „Zum Home-Bildschirm“.
 */
import { ui } from '../state/uiStore';
import { inNativeShell } from './pwa';

export function fullscreenSupported() {
  const d = document as Document & { webkitFullscreenEnabled?: boolean };
  return !!(document.fullscreenEnabled || d.webkitFullscreenEnabled);
}

function isFullscreen() {
  const d = document as Document & { webkitFullscreenElement?: Element | null };
  return !!(document.fullscreenElement || d.webkitFullscreenElement);
}

function standalone() {
  try {
    return matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
  } catch {
    return false;
  }
}

export function enterFullscreen() {
  if (isFullscreen() || !fullscreenSupported()) return;
  const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  try {
    const p = el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' }) : (el.webkitRequestFullscreen?.(), undefined);
    void p?.catch(() => {});
  } catch {
    /* nicht erlaubt */
  }
}

export function installAutoFullscreen() {
  if (inNativeShell) return;
  const onTap = () => {
    if (!ui().autoFullscreen || standalone() || isFullscreen()) return;
    if (!matchMedia('(pointer: coarse)').matches) return;
    enterFullscreen();
  };
  // click/touchend zählen als Benutzergeste
  window.addEventListener('touchend', onTap, { capture: true, passive: true });
  window.addEventListener('click', onTap, { capture: true });
}
