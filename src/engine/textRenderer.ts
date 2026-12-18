/**
 * Rendert Textclips in eine OffscreenCanvas in Projektgröße. Ergebnis wird pro
 * Stil+Größe gecacht, damit statischer Text nicht jedes Frame neu gezeichnet wird.
 * Funktioniert im Hauptthread und im Worker.
 */
import type { TextStyle } from '../core/types';

interface Entry {
  key: string;
  canvas: OffscreenCanvas;
  used: number;
}
const cache = new Map<string, Entry>();
const MAX = 24;

export function renderText(style: TextStyle, width: number, height: number): OffscreenCanvas {
  const key = JSON.stringify(style) + width + 'x' + height;
  const hit = cache.get(key);
  if (hit) {
    hit.used = performance.now();
    return hit.canvas;
  }
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  const font = `${style.italic ? 'italic ' : ''}${style.fontWeight} ${style.fontSize}px ${style.fontFamily}`;
  ctx.font = font;
  ctx.textBaseline = 'middle';
  (ctx as unknown as { letterSpacing: string }).letterSpacing = `${style.letterSpacing}px`;
  const lines = style.text.split('\n');
  const lh = style.fontSize * style.lineHeight;
  const widths = lines.map((l) => ctx.measureText(l).width);
  const blockW = Math.max(1, ...widths);
  const blockH = lh * lines.length;
  const cx = width / 2;
  const cy = height / 2;
  const left = cx - blockW / 2;
  if (style.background) {
    const p = style.backgroundPadding;
    ctx.fillStyle = style.background;
    ctx.fillRect(left - p, cy - blockH / 2 - p, blockW + 2 * p, blockH + 2 * p);
  }
  ctx.textAlign = style.align;
  const x = style.align === 'left' ? left : style.align === 'right' ? left + blockW : cx;
  lines.forEach((line, i) => {
    const y = cy - blockH / 2 + lh * (i + 0.5);
    if (style.shadowBlur > 0 || style.shadowOffsetX || style.shadowOffsetY) {
      ctx.shadowColor = style.shadowColor;
      ctx.shadowBlur = style.shadowBlur;
      ctx.shadowOffsetX = style.shadowOffsetX;
      ctx.shadowOffsetY = style.shadowOffsetY;
    }
    if (style.strokeWidth > 0) {
      ctx.lineJoin = 'round';
      ctx.lineWidth = style.strokeWidth * 2;
      ctx.strokeStyle = style.strokeColor;
      ctx.strokeText(line, x, y);
      ctx.shadowColor = 'transparent';
    }
    ctx.fillStyle = style.color;
    ctx.fillText(line, x, y);
    ctx.shadowColor = 'transparent';
  });
  cache.set(key, { key, canvas, used: performance.now() });
  if (cache.size > MAX) {
    let oldest: Entry | null = null;
    for (const e of cache.values()) if (!oldest || e.used < oldest.used) oldest = e;
    if (oldest) cache.delete(oldest.key);
  }
  return canvas;
}

export function renderSolid(color: string, width: number, height: number): OffscreenCanvas {
  const key = 'solid:' + color + width + 'x' + height;
  const hit = cache.get(key);
  if (hit) return hit.canvas;
  const c = new OffscreenCanvas(Math.max(1, Math.round(width / 8)), Math.max(1, Math.round(height / 8)));
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, c.width, c.height);
  cache.set(key, { key, canvas: c, used: performance.now() });
  return c;
}
