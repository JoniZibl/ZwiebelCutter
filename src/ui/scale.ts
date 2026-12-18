/**
 * Oberflächengröße: Alle Maße sind in "Designpixeln" bei 12,5 px Grundschrift
 * entworfen (1 rem). Die tatsächliche Grundschrift hängt von der Einstellung
 * bzw. (Auto) von der Fensterbreite ab – alles skaliert mit.
 */
export const BASE_PX = 12.5;

export type UiSize = 'auto' | 'compact' | 'normal' | 'large';

export function rootPxFor(size: UiSize, width = window.innerWidth, mobile = false): number {
  // Handy: größere Grundschrift für Fingerbedienung
  if (mobile) return size === 'compact' ? 13.5 : size === 'large' ? 16.5 : 15;
  switch (size) {
    case 'compact':
      return 12.5;
    case 'normal':
      return 14;
    case 'large':
      return 15.5;
    default:
      return width >= 1800 ? 15 : width >= 1440 ? 14 : width >= 1180 ? 13 : 12.5;
  }
}

let current = BASE_PX;
const listeners = new Set<() => void>();

/** Faktor gegenüber dem Entwurf (1 = 12,5 px) */
export const uiScale = () => current / BASE_PX;

export function onUiScale(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export function applyUiSize(size: UiSize, mobile = false) {
  const px = rootPxFor(size, window.innerWidth, mobile);
  if (px === current && document.documentElement.style.fontSize) return;
  current = px;
  document.documentElement.style.fontSize = px + 'px';
  listeners.forEach((l) => l());
}

/** Designpixel → CSS-Länge, die mitskaliert */
export const rem = (px: number) => `${px / BASE_PX}rem`;
