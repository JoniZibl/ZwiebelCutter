/** Bild-im-Bild-Layouts (rein rechnerisch) */
import type { ClipProps } from './types';

export type PipId = 'tl' | 'tr' | 'bl' | 'br' | 'center' | 'full' | 'splitL' | 'splitR';
export const PIP_LAYOUTS: PipId[] = ['tl', 'tr', 'bl', 'br', 'center', 'full', 'splitL', 'splitR'];

/** Eigenschaften für eine Bild-im-Bild-Anordnung eines Clips (Projektpixel) */
export function pipProps(id: PipId, mediaW: number, mediaH: number, W: number, H: number): Partial<ClipProps> {
  const reset: Partial<ClipProps> = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, cropL: 0, cropR: 0, cropT: 0, cropB: 0, anchorX: 0, anchorY: 0 };
  // eingepasste Größe bei Skalierung 1 (wie im Compositor)
  const fit = Math.min(W / mediaW, H / mediaH);
  const fw = mediaW * fit,
    fh = mediaH * fit;
  if (id === 'full') return reset;
  if (id === 'splitL' || id === 'splitR') {
    // Bildhöhe füllen, mittleren Ausschnitt auf halbe Breite beschneiden
    const s = H / fh;
    const visW = W / 2 / (fw * s); // sichtbarer Anteil der Breite
    const crop = Math.max(0, (1 - visW) / 2);
    return { ...reset, scaleX: s, scaleY: s, cropL: crop, cropR: crop, x: id === 'splitL' ? -W / 4 : W / 4 };
  }
  const s = id === 'center' ? 0.6 : 0.34;
  const w = fw * s,
    h = fh * s;
  const m = Math.round(Math.min(W, H) * 0.04);
  const x = id === 'center' ? 0 : id === 'tl' || id === 'bl' ? -W / 2 + m + w / 2 : W / 2 - m - w / 2;
  const y = id === 'center' ? 0 : id === 'tl' || id === 'tr' ? -H / 2 + m + h / 2 : H / 2 - m - h / 2;
  return { ...reset, scaleX: s, scaleY: s, x: Math.round(x), y: Math.round(y) };
}

