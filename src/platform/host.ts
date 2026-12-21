/**
 * Erkennung der Laufumgebung. Läuft ZwiebelCutter als claude.ai-Artefakt in einem
 * abgesicherten Rahmen, sind Downloads, Dateidialoge und evtl. Speicher eingeschränkt.
 * Dateien werden dann über die Download-Funktion des Rahmens angeboten.
 */
import { extOf, typedBlob } from '../export/fileName';

interface DownloadsNs {
  save(r: { filename: string; data: Blob | ArrayBuffer | string }): Promise<{ status: string }>;
}
type ClaudeHost = { use(name: string): Promise<unknown> };

const host = (window as unknown as { claude?: ClaudeHost }).claude;

/** true, wenn die App im claude.ai-Artefaktrahmen läuft */
export const inHostFrame = typeof host?.use === 'function';

// Dateidialoge sind im abgesicherten Rahmen gesperrt: ausblenden, damit überall
// die normalen Fallbacks (Datei-Input, Download) greifen.
if (inHostFrame) {
  for (const k of ['showOpenFilePicker', 'showSaveFilePicker', 'showDirectoryPicker']) {
    try {
      Object.defineProperty(window, k, { value: undefined, configurable: true });
    } catch {
      /* ignorieren */
    }
  }
}

/** Dateiendungen, die der Rahmen zum Herunterladen erlaubt */
export const HOST_DOWNLOAD_EXT = new Set(['mp4', 'webm', 'json']);

let dl: Promise<DownloadsNs | null> | null = null;
export function hostDownloads(): Promise<DownloadsNs | null> {
  if (!inHostFrame) return Promise.resolve(null);
  dl ??= host!.use('downloads').then((x) => (x as DownloadsNs | null) ?? null).catch(() => null);
  return dl;
}

/** Datei über den Rahmen anbieten; liefert eine Fehlermeldung oder null */
export async function hostSave(filename: string, data: Blob): Promise<string | null> {
  const d = await hostDownloads();
  if (!d) return 'Herunterladen ist in dieser Ansicht nicht verfügbar.';
  try {
    const ext = extOf(filename);
    await d.save({ filename, data: ext ? typedBlob(data, ext) : data });
    return null;
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === 'declined') return null;
    return (e as { message?: string }).message ?? String(code ?? e);
  }
}

/** localStorage-Zugriff, der in abgesicherten Rahmen nicht abstürzt */
export const safeStorage = {
  get(k: string): string | null {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* nicht verfügbar */
    }
  },
  remove(k: string) {
    try {
      localStorage.removeItem(k);
    } catch {
      /* nicht verfügbar */
    }
  },
};
