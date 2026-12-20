/**
 * Mitgelieferte Schriften (alle SIL Open Font License, über @fontsource).
 * Sie werden erst geladen, wenn ein Text sie verwendet – im Hauptfenster für
 * die Vorschau und im Export-Worker (Worker sehen die Schriften der Seite nicht).
 */
import anton from '@fontsource/anton/files/anton-latin-400-normal.woff2?url';
import bebas from '@fontsource/bebas-neue/files/bebas-neue-latin-400-normal.woff2?url';
import pacifico from '@fontsource/pacifico/files/pacifico-latin-400-normal.woff2?url';
import marker from '@fontsource/permanent-marker/files/permanent-marker-latin-400-normal.woff2?url';
import caveat400 from '@fontsource/caveat/files/caveat-latin-400-normal.woff2?url';
import caveat700 from '@fontsource/caveat/files/caveat-latin-700-normal.woff2?url';
import playfair400 from '@fontsource/playfair-display/files/playfair-display-latin-400-normal.woff2?url';
import playfair700 from '@fontsource/playfair-display/files/playfair-display-latin-700-normal.woff2?url';
import playfair800 from '@fontsource/playfair-display/files/playfair-display-latin-800-normal.woff2?url';
import montserrat400 from '@fontsource/montserrat/files/montserrat-latin-400-normal.woff2?url';
import montserrat700 from '@fontsource/montserrat/files/montserrat-latin-700-normal.woff2?url';
import montserrat800 from '@fontsource/montserrat/files/montserrat-latin-800-normal.woff2?url';
import oswald400 from '@fontsource/oswald/files/oswald-latin-400-normal.woff2?url';
import oswald700 from '@fontsource/oswald/files/oswald-latin-700-normal.woff2?url';
import lobster from '@fontsource/lobster/files/lobster-latin-400-normal.woff2?url';
import bangers from '@fontsource/bangers/files/bangers-latin-400-normal.woff2?url';

import { loadUserFont, userFontOf } from './userFonts';

export interface LibFont {
  /** CSS-Familienname (eindeutig, mit Präfix gegen Verwechslung mit Systemschriften) */
  family: string;
  label: string;
  /** Gewicht → Datei */
  files: Record<number, string>;
  /** CSS-Fallback-Kette */
  fallback: string;
}

export const LIB_FONTS: LibFont[] = [
  { family: 'ZC Montserrat', label: 'Montserrat', files: { 400: montserrat400, 700: montserrat700, 800: montserrat800 }, fallback: 'sans-serif' },
  { family: 'ZC Anton', label: 'Anton', files: { 400: anton }, fallback: 'Impact, sans-serif' },
  { family: 'ZC Bebas Neue', label: 'Bebas Neue', files: { 400: bebas }, fallback: 'Impact, sans-serif' },
  { family: 'ZC Oswald', label: 'Oswald', files: { 400: oswald400, 700: oswald700 }, fallback: 'sans-serif' },
  { family: 'ZC Bangers', label: 'Bangers (Comic)', files: { 400: bangers }, fallback: 'Impact, sans-serif' },
  { family: 'ZC Playfair Display', label: 'Playfair Display', files: { 400: playfair400, 700: playfair700, 800: playfair800 }, fallback: 'Georgia, serif' },
  { family: 'ZC Lobster', label: 'Lobster', files: { 400: lobster }, fallback: 'cursive' },
  { family: 'ZC Pacifico', label: 'Pacifico', files: { 400: pacifico }, fallback: 'cursive' },
  { family: 'ZC Caveat', label: 'Caveat (Handschrift)', files: { 400: caveat400, 700: caveat700 }, fallback: 'cursive' },
  { family: 'ZC Permanent Marker', label: 'Permanent Marker', files: { 400: marker }, fallback: 'cursive' },
];

/** CSS-Wert für style.fontFamily */
export const fontValue = (f: LibFont) => `"${f.family}", ${f.fallback}`;

/** Welche Bibliotheksschrift steckt in einem fontFamily-Wert? */
export function libFontOf(fontFamily: string): LibFont | undefined {
  return LIB_FONTS.find((f) => fontFamily.includes(`"${f.family}"`));
}

type FontSet = { add(f: FontFace): void };
const loaded = new Map<string, Promise<void>>();

/** Lädt eine Bibliotheksschrift (alle Gewichte) in die gegebene FontFaceSet */
export function loadLibFont(f: LibFont, set: FontSet = (globalThis as unknown as { fonts?: FontSet; document?: { fonts: FontSet } }).document?.fonts ?? (globalThis as unknown as { fonts: FontSet }).fonts): Promise<void> {
  let p = loaded.get(f.family);
  if (!p) {
    p = Promise.all(
      Object.entries(f.files).map(async ([w, url]) => {
        const face = new FontFace(f.family, `url(${url})`, { weight: w, display: 'block' });
        await face.load();
        set.add(face);
      }),
    ).then(() => undefined);
    p.catch(() => loaded.delete(f.family));
    loaded.set(f.family, p);
  }
  return p;
}

/** Alle Schriftwerte, die in Textclips eines Projekts vorkommen */
export function projectFonts(p: { timelines: Record<string, { clips: Record<string, { text?: { fontFamily: string } }> }> }): Set<string> {
  const out = new Set<string>();
  for (const tl of Object.values(p.timelines)) for (const c of Object.values(tl.clips)) if (c.text?.fontFamily) out.add(c.text.fontFamily);
  return out;
}

/** Alle Bibliotheks- und eigenen Schriften laden, die in den gegebenen fontFamily-Werten vorkommen */
export async function loadFontsFor(families: Iterable<string>, set?: FontSet): Promise<boolean> {
  const need = new Set<LibFont>();
  const own = new Set<string>();
  for (const fam of families) {
    const f = libFontOf(fam);
    if (f) need.add(f);
    const u = userFontOf(fam);
    if (u) own.add(u);
  }
  await Promise.all([
    ...[...need].map((f) => loadLibFont(f, set).catch(() => undefined)),
    ...[...own].map((id) => loadUserFont(id, set).catch(() => false)),
  ]);
  return need.size + own.size > 0;
}

/** Ist das ein Schriftwert, den ZwiebelCutter selbst nachladen muss? */
export const managedFont = (fontFamily: string) => !!libFontOf(fontFamily) || !!userFontOf(fontFamily);
