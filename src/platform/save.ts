/**
 * Dateien an den Nutzer geben: im Browser als Download, in der Android-App
 * in „Dokumente/ZwiebelCutter“ speichern und das Teilen-Menü anbieten.
 */
import { inNativeShell } from './pwa';
import { t } from '../i18n';
import { toast } from '../state/toastStore';
import { extOf, typedBlob } from '../export/fileName';

export async function deliverFile(name: string, blob: Blob, url?: string) {
  // Passenden Dateityp erzwingen: Ein Blob ohne Typ landet sonst je nach System als Text
  const ext = extOf(name);
  const typed = ext ? typedBlob(blob, ext) : blob;
  if (inNativeShell) return nativeSave(name, typed);
  const own = typed !== blob || !url;
  const u = own ? URL.createObjectURL(typed) : url!;
  const a = document.createElement('a');
  a.href = u;
  a.download = name;
  a.rel = 'noopener';
  a.style.display = 'none';
  // Firefox lädt nur Links herunter, die im Dokument hängen
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Großzügig warten: Wird die Adresse zu früh freigegeben, bricht der Download großer Dateien ab
  if (own) setTimeout(() => URL.revokeObjectURL(u), 120_000);
}

const CHUNK = 3 * 1024 * 1024; // durch 3 teilbar → Base64-Stücke lassen sich aneinanderhängen

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function nativeSave(name: string, blob: Blob) {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const path = `ZwiebelCutter/${name}`;
  try {
    for (let off = 0; off < Math.max(1, blob.size); off += CHUNK) {
      const data = toBase64(await blob.slice(off, off + CHUNK).arrayBuffer());
      if (off === 0) await Filesystem.writeFile({ path, data, directory: Directory.Documents, recursive: true });
      else await Filesystem.appendFile({ path, data, directory: Directory.Documents });
    }
    toast(t('native.saved', { path: `Dokumente/${path}` }), 'info');
    const { uri } = await Filesystem.getUri({ path, directory: Directory.Documents });
    const { Share } = await import('@capacitor/share');
    if ((await Share.canShare()).value) await Share.share({ title: name, files: [uri] }).catch(() => {});
  } catch (e) {
    toast(t('native.saveFailed', { msg: (e as Error).message ?? String(e) }), 'error');
  }
}

/** Android-Zurück-Taste: offene Fenster/Dialoge schließen, sonst App in den Hintergrund */
export async function installNativeBack(handlers: { close: () => boolean }) {
  if (!inNativeShell) return;
  const { App } = await import('@capacitor/app');
  App.addListener('backButton', () => {
    if (!handlers.close()) void App.minimizeApp();
  });
}
