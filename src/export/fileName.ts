/**
 * Dateinamen und Dateitypen für Exporte absichern: Jede Datei bekommt garantiert
 * die richtige Endung und den passenden MIME-Typ – sonst halten manche Systeme
 * ein fertiges Video für eine Textdatei.
 */

const MIME: Record<string, string> = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  gif: 'image/gif',
  png: 'image/png',
  srt: 'application/x-subrip',
  vtt: 'text/vtt',
  json: 'application/json',
  zcproj: 'application/json',
};

export function mimeFor(ext: string): string {
  return MIME[ext.toLowerCase()] ?? 'application/octet-stream';
}

/**
 * Sicherer Dateiname „name.ext“: verbotene Zeichen raus, die Endung genau einmal,
 * nie leer. Tippt man die Endung selbst mit ein („Clip.mp4“), wird sie nicht verdoppelt.
 */
export function safeFileName(base: string, ext: string, fallback = 'ZwiebelCutter-Export'): string {
  const e = ext.replace(/^\.+/, '').toLowerCase();
  let n = (base ?? '')
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Eingetippte gleiche Endung entfernen (auch mehrfach)
  const tail = new RegExp(`(\\.${e})+$`, 'i');
  n = n.replace(tail, '');
  // Punkte/Leerzeichen am Ende verwirren Windows und Download-Dialoge
  n = n.replace(/[.\s]+$/g, '').replace(/^[.\s]+/g, '');
  // Reservierte Windows-Namen
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n)) n = `_${n}`;
  if (!n) n = fallback;
  if (n.length > 120) n = n.slice(0, 120).trimEnd();
  return `${n}.${e}`;
}

/** Endung aus einem Dateinamen */
export function extOf(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name);
  return m ? m[1].toLowerCase() : '';
}

/** Blob mit garantiert passendem Typ (verweist nur, kopiert keine Daten) */
export function typedBlob(blob: Blob, ext: string): Blob {
  const mime = mimeFor(ext);
  if (blob.type === mime) return blob;
  return new Blob([blob], { type: mime });
}

const LABEL: Record<string, string> = {
  mp4: 'MP4-Video',
  mov: 'QuickTime-Video',
  webm: 'WebM-Video',
  mkv: 'Matroska-Video',
  wav: 'WAV-Audio',
  srt: 'SubRip-Untertitel',
  zcproj: 'ZwiebelCutter-Projekt',
  json: 'JSON',
};

/**
 * Optionen für „Speichern unter“: Mit festem Dateityp hängt das System die Endung
 * selbst an, auch wenn man den Namen im Dialog ändert (Windows blendet Endungen
 * oft aus – ohne Filter entstand dann eine Datei ganz ohne Endung).
 */
export function savePickerOptions(fileName: string, ext: string) {
  const e = ext.toLowerCase();
  return {
    suggestedName: fileName,
    types: [{ description: LABEL[e] ?? e.toUpperCase(), accept: { [mimeFor(e)]: [`.${e}`] } }],
    excludeAcceptAllOption: true,
  };
}

/** Hat der Nutzer im Dialog die Endung entfernt, die Datei nachträglich umbenennen (wo der Browser das kann) */
export async function ensureHandleExt(handle: FileSystemFileHandle, ext: string): Promise<string> {
  const e = ext.toLowerCase();
  if (extOf(handle.name) === e) return handle.name;
  const target = safeFileName(handle.name, e);
  const h = handle as FileSystemFileHandle & { move?: (name: string) => Promise<void> };
  try {
    if (h.move) {
      await h.move(target);
      return handle.name;
    }
  } catch {
    /* Umbenennen nicht erlaubt – Datei bleibt, wie gewählt */
  }
  return handle.name;
}
