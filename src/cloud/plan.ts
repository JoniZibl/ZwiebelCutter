/**
 * Entscheidung je Projekt: hochladen, herunterladen, nichts tun oder Konflikt.
 * Verglichen wird ein Fingerabdruck des Projektinhalts – nicht die Uhrzeit,
 * denn die Uhren zweier Geräte gehen selten gleich, und bloßes Öffnen
 * eines Projekts soll nichts auslösen.
 */
export type SyncAction = 'none' | 'push' | 'pull' | 'same' | 'conflict';

/**
 * @param local  Fingerabdruck des Projekts auf diesem Gerät (fehlt: nicht vorhanden)
 * @param remote Fingerabdruck in Google Drive (fehlt: nicht vorhanden)
 * @param base   Fingerabdruck beim letzten Abgleich auf diesem Gerät
 */
export function decide(local?: string, remote?: string, base?: string): SyncAction {
  if (!local && !remote) return 'none';
  if (!remote) return 'push';
  if (!local) return 'pull';
  if (local === remote) return 'same';
  if (!base) return 'conflict';
  const lc = local !== base;
  const rc = remote !== base;
  if (lc && !rc) return 'push';
  if (rc && !lc) return 'pull';
  return 'conflict';
}

/** FNV-1a (32 bit) über den Text, plus Länge – reicht, um Änderungen zu erkennen */
export function fingerprint(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${(h >>> 0).toString(16).padStart(8, '0')}-${text.length.toString(36)}`;
}

/** Dateiname in Drive: lesbar, ohne Zeichen, die Systeme stören */
export function safeName(name: string) {
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim().slice(0, 120) || 'Projekt';
}
