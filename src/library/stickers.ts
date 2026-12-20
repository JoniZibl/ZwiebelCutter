/**
 * Sticker als Vektorgrafiken (selbst gezeichnet, CC0). Beim Einfügen werden sie
 * scharf in ein PNG mit Transparenz gerechnet (1024 px), damit sie überall
 * gleich aussehen – in der Vorschau, beim Export und auf jedem Gerät.
 */
import { useUiStore } from '../state/uiStore';

export interface Sticker {
  id: string;
  name: { de: string; en: string };
  svg: (lang: 'de' | 'en') => string;
}

const ACC = '#e8457f';
const GOLD = '#ffc94d';
const INK = '#1b0f18';
const wrap = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${body}</svg>`;
/** weißer Rand + dunkler Schatten wie ein aufgeklebter Sticker */
const outline = (d: string, fill: string, sw = 22) =>
  `<path d="${d}" fill="none" stroke="${INK}" stroke-opacity=".35" stroke-width="${sw + 14}" stroke-linejoin="round" stroke-linecap="round" transform="translate(6 10)"/><path d="${d}" fill="${fill}" stroke="#fff" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"/>`;

const starPath = (cx: number, cy: number, n: number, r1: number, r2: number, rot = -90) => {
  const pts: string[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = ((rot + (i * 180) / n) * Math.PI) / 180;
    const r = i % 2 ? r2 : r1;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
  }
  return `M${pts.join('L')}Z`;
};

const label = (x: number, y: number, size: number, txt: string, fill = '#fff', rot = 0) =>
  `<text x="${x}" y="${y}" font-family="'Arial Black','Arial',sans-serif" font-weight="900" font-size="${size}" text-anchor="middle" dominant-baseline="central" fill="${fill}" transform="rotate(${rot} ${x} ${y})" stroke="${INK}" stroke-opacity=".25" stroke-width="3" paint-order="stroke">${txt}</text>`;

export const STICKERS: Sticker[] = [
  {
    id: 'arrow',
    name: { de: 'Pfeil (geschwungen)', en: 'Arrow (curved)' },
    svg: () => wrap(`<path d="M90 400 C 120 230 250 150 380 150" fill="none" stroke="${INK}" stroke-opacity=".3" stroke-width="64" stroke-linecap="round" transform="translate(6 10)"/><path d="M90 400 C 120 230 250 150 380 150" fill="none" stroke="#fff" stroke-width="64" stroke-linecap="round"/><path d="M90 400 C 120 230 250 150 380 150" fill="none" stroke="${ACC}" stroke-width="36" stroke-linecap="round"/>${outline('M330 80 L450 150 L330 225 Z', ACC, 18)}`),
  },
  {
    id: 'arrow-down',
    name: { de: 'Pfeil nach unten', en: 'Arrow down' },
    svg: () => wrap(outline('M206 60 H306 V290 H400 L256 460 L112 290 H206 Z', GOLD, 20)),
  },
  {
    id: 'circle',
    name: { de: 'Kringel (Markierung)', en: 'Scribble circle' },
    svg: () => wrap(`<path d="M260 96 C 400 90 470 180 440 280 C 410 380 260 420 150 380 C 60 345 50 230 120 160 C 175 105 280 90 360 120" fill="none" stroke="${ACC}" stroke-width="30" stroke-linecap="round"/>`),
  },
  {
    id: 'new',
    name: { de: '„NEU!“-Stern', en: '“NEW!” burst' },
    svg: (l) => wrap(outline(starPath(256, 256, 14, 215, 165), GOLD, 14) + label(256, 262, 112, l === 'de' ? 'NEU!' : 'NEW!', INK, -10)),
  },
  {
    id: 'wow',
    name: { de: '„WOW!“', en: '“WOW!”' },
    svg: () => wrap(outline(starPath(256, 256, 10, 230, 140, -80), ACC, 14) + label(256, 262, 118, 'WOW!', '#fff', -8)),
  },
  {
    id: 'subscribe',
    name: { de: 'Abonnieren-Knopf', en: 'Subscribe button' },
    svg: (l) =>
      wrap(
        `<rect x="36" y="186" width="440" height="140" rx="70" fill="${INK}" fill-opacity=".35" transform="translate(6 10)"/><rect x="36" y="186" width="440" height="140" rx="70" fill="#e0262f" stroke="#fff" stroke-width="14"/>` +
          `<path d="M110 290 h44 M118 284 c0-40 4-62 14-62 s14 22 14 62" fill="#fff" stroke="#fff" stroke-width="10" stroke-linejoin="round"/><circle cx="132" cy="300" r="9" fill="#fff"/>` +
          label(300, 258, l === 'de' ? 50 : 56, l === 'de' ? 'ABONNIEREN' : 'SUBSCRIBE'),
      ),
  },
  {
    id: 'heart',
    name: { de: 'Herz', en: 'Heart' },
    svg: () => wrap(outline('M256 440 C 120 340 50 270 60 180 C 70 100 170 70 256 150 C 342 70 442 100 452 180 C 462 270 392 340 256 440 Z', ACC)),
  },
  {
    id: 'fire',
    name: { de: 'Flamme', en: 'Flame' },
    svg: () =>
      wrap(
        `<defs><linearGradient id="g" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ff3d2e"/><stop offset=".6" stop-color="#ff8a1f"/><stop offset="1" stop-color="${GOLD}"/></linearGradient></defs>` +
          outline('M256 470 C 150 470 95 395 105 310 C 115 225 190 190 200 110 C 255 150 270 200 262 250 C 300 220 310 180 300 140 C 380 200 420 280 405 350 C 390 425 330 470 256 470 Z', 'url(#g)', 18) +
          `<path d="M256 450 C 205 450 180 410 190 365 C 200 320 240 300 250 260 C 290 300 320 340 315 385 C 310 425 290 450 256 450 Z" fill="${GOLD}" opacity=".85"/>`,
      ),
  },
  {
    id: 'bubble',
    name: { de: 'Sprechblase', en: 'Speech bubble' },
    svg: () => wrap(outline('M80 90 H432 Q472 90 472 130 V320 Q472 360 432 360 H230 L140 440 L160 360 H80 Q40 360 40 320 V130 Q40 90 80 90 Z', '#fff', 14)),
  },
  {
    id: 'check',
    name: { de: 'Haken', en: 'Check mark' },
    svg: () => wrap(outline('M256 40 A216 216 0 1 1 255.9 40 Z', '#2fbf71', 16) + `<path d="M150 265 L225 340 L370 185" fill="none" stroke="#fff" stroke-width="46" stroke-linecap="round" stroke-linejoin="round"/>`),
  },
  {
    id: 'cross',
    name: { de: 'Kreuz', en: 'Cross' },
    svg: () => wrap(outline('M256 40 A216 216 0 1 1 255.9 40 Z', '#e0262f', 16) + `<path d="M175 175 L337 337 M337 175 L175 337" stroke="#fff" stroke-width="46" stroke-linecap="round"/>`),
  },
  {
    id: 'sparkles',
    name: { de: 'Funkeln', en: 'Sparkles' },
    svg: () => wrap(outline(starPath(210, 280, 4, 190, 42, -90), GOLD, 12) + outline(starPath(390, 130, 4, 95, 22, -90), '#fff', 10) + outline(starPath(400, 400, 4, 70, 18, -90), GOLD, 10)),
  },
  {
    id: 'warning',
    name: { de: 'Achtung', en: 'Warning' },
    svg: () => wrap(outline('M256 50 L470 440 H42 Z', GOLD, 18) + `<path d="M256 170 V320" stroke="${INK}" stroke-width="44" stroke-linecap="round"/><circle cx="256" cy="385" r="26" fill="${INK}"/>`),
  },
  {
    id: 'pin',
    name: { de: 'Ortsmarke', en: 'Location pin' },
    svg: () => wrap(outline('M256 480 C 190 390 100 300 100 200 A156 156 0 0 1 412 200 C 412 300 322 390 256 480 Z', ACC, 16) + `<circle cx="256" cy="200" r="62" fill="#fff"/>`),
  },
  {
    id: 'crown',
    name: { de: 'Krone', en: 'Crown' },
    svg: () => wrap(outline('M70 380 L50 150 L170 250 L256 100 L342 250 L462 150 L442 380 Z', GOLD, 16) + `<rect x="70" y="390" width="372" height="50" rx="18" fill="${GOLD}" stroke="#fff" stroke-width="14"/><circle cx="256" cy="310" r="26" fill="${ACC}"/>`),
  },
  {
    id: 'underline',
    name: { de: 'Pinselstrich', en: 'Brush underline' },
    svg: () => wrap(`<path d="M40 300 C 150 260 330 250 470 280 C 340 300 190 320 70 350 Z" fill="${ACC}"/><path d="M60 330 C 180 300 320 295 440 310" stroke="${GOLD}" stroke-width="10" fill="none" stroke-linecap="round" opacity=".8"/>`),
  },
];

export function stickerSvg(s: Sticker): string {
  return s.svg(useUiStore.getState().lang);
}

/** Vektorgrafik → PNG (Transparenz bleibt erhalten) */
export async function stickerPng(s: Sticker, size = 1024): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([stickerSvg(s)], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = size;
    c.getContext('2d')!.drawImage(img, 0, 0, size, size);
    return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('PNG fehlgeschlagen'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}
