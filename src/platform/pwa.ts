/**
 * Installierbare App (PWA): Service Worker für Offline-Betrieb, Installation
 * und „Teilen an ZwiebelCutter“ (Android: Videos aus Galerie/WhatsApp teilen).
 */
import { create } from 'zustand';
import { inHostFrame } from './host';

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const usePwa = create<{ canInstall: boolean; installed: boolean; offlineReady: boolean }>(() => ({
  canInstall: false,
  installed: matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true,
  offlineReady: false,
}));

let deferred: InstallEvent | null = null;

/** Läuft in einer nativen Hülle (Android-App) */
export const inNativeShell = !!(window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();

/** Android im Browser (nicht in der App): Hinweis auf die APK */
export const androidBrowser = /Android/i.test(navigator.userAgent) && !inNativeShell;
export const APK_URL = 'https://github.com/JoniZibl/ZwiebelCutter/releases/download/android-latest/ZwiebelCutter.apk';

/** iPhone/iPad im Browser: Installation nur über „Teilen → Zum Home-Bildschirm“ */
export const iosNeedsManualInstall = /iPhone|iPad|iPod/.test(navigator.userAgent) && !usePwa.getState().installed;

export function installPwa() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallEvent;
    usePwa.setState({ canInstall: true });
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    usePwa.setState({ canInstall: false, installed: true });
  });
  // Service Worker nur in der fertigen Version, nicht im Artefakt-Rahmen und nicht eingebettet
  if (!import.meta.env.PROD || inHostFrame || inNativeShell || window.top !== window || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker
    .register('./sw.js', { scope: './' })
    .then((reg) => {
      const ready = () => usePwa.setState({ offlineReady: true });
      if (reg.active) ready();
      else reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', (ev) => (ev.target as ServiceWorker).state === 'activated' && ready()));
    })
    .catch((e) => console.warn('Service Worker nicht verfügbar', e));
}

export async function promptInstall() {
  if (!deferred) return false;
  await deferred.prompt();
  const r = await deferred.userChoice;
  deferred = null;
  usePwa.setState({ canInstall: false });
  return r.outcome === 'accepted';
}

/** Über das Teilen-Menü empfangene Dateien abholen (einmalig) */
export async function takeSharedFiles(): Promise<File[]> {
  const u = new URL(location.href);
  if (!u.searchParams.has('shared') || !('caches' in window)) return [];
  u.searchParams.delete('shared');
  history.replaceState(null, '', u.pathname + u.search + u.hash);
  const c = await caches.open('zc-share');
  const files: File[] = [];
  for (const req of await c.keys()) {
    const r = await c.match(req);
    if (r) {
      const blob = await r.blob();
      files.push(new File([blob], decodeURIComponent(r.headers.get('x-name') || 'geteilt'), { type: blob.type }));
    }
    await c.delete(req);
  }
  return files;
}
