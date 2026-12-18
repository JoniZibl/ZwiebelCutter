/**
 * Rendert Textclips in eine OffscreenCanvas in Projektgröße. Ergebnis wird pro
 * Stil+Größe gecacht, damit statischer Text nicht jedes Frame neu gezeichnet wird.
 * Funktioniert im Hauptthread und im Worker.
 */
import type { ShapeStyle, TextStyle } from '../core/types';

interface Entry {
  key: string;
  canvas: OffscreenCanvas;
  used: number;
}
const cache = new Map<string, Entry>();
const MAX = 24;

/**
 * Zeichnet einen Textclip. `visible` = Anzahl sichtbarer Zeichen (ohne
 * Zeilenumbrüche) für Schreibmaschinen-Animationen; das Layout bleibt dabei stabil.
 */
export function renderText(style: TextStyle, width: number, height: number, visible?: number, highlight?: number): OffscreenCanvas {
  const key = JSON.stringify(style) + width + 'x' + height + (visible == null ? '' : '#' + visible) + (highlight == null ? '' : '~' + highlight);
  const hit = cache.get(key);
  if (hit) {
    hit.used = performance.now();
    return hit.canvas;
  }
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  ctx.textBaseline = 'middle';
  (ctx as unknown as { letterSpacing: string }).letterSpacing = `${style.letterSpacing}px`;
  const lines = style.text.split('\n');
  const sec = style.secondaryScale ?? 1;
  const sizeOf = (i: number) => (i === 0 ? style.fontSize : style.fontSize * sec);
  const fontOf = (i: number) => `${style.italic ? 'italic ' : ''}${i === 0 ? style.fontWeight : Math.min(style.fontWeight, sec < 1 ? 500 : style.fontWeight)} ${sizeOf(i)}px ${style.fontFamily}`;
  const widths = lines.map((l, i) => {
    ctx.font = fontOf(i);
    return ctx.measureText(l).width;
  });
  const lhs = lines.map((_, i) => sizeOf(i) * style.lineHeight);
  const blockW = Math.max(1, ...widths);
  const blockH = lhs.reduce((a, b) => a + b, 0);
  const origin = style.originX ?? 'center';
  const cx = width / 2;
  const cy = height / 2;
  const left = origin === 'left' ? cx : origin === 'right' ? cx - blockW : cx - blockW / 2;
  if (style.background) {
    const p = style.backgroundPadding;
    ctx.fillStyle = style.background;
    const r = style.backgroundRadius ?? 0;
    const bx = left - p,
      by = cy - blockH / 2 - p,
      bw = blockW + 2 * p,
      bh = blockH + 2 * p;
    if (r > 0) {
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, Math.min(r, bw / 2, bh / 2));
      ctx.fill();
    } else ctx.fillRect(bx, by, bw, bh);
  }
  // Zeichen links ausgerichtet zeichnen (stabil bei teilweiser Anzeige)
  ctx.textAlign = 'left';
  let remaining = visible ?? Infinity;
  let hiLeft = highlight ?? 0;
  let y = cy - blockH / 2;
  lines.forEach((full, i) => {
    const lh = lhs[i];
    const yMid = y + lh / 2;
    y += lh;
    if (remaining <= 0) return;
    const chars = Array.from(full);
    const line = remaining >= chars.length ? full : chars.slice(0, remaining).join('');
    remaining -= chars.length;
    ctx.font = fontOf(i);
    const x = style.align === 'left' ? left : style.align === 'right' ? left + blockW - widths[i] : left + (blockW - widths[i]) / 2;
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
      ctx.strokeText(line, x, yMid);
      ctx.shadowColor = 'transparent';
    }
    ctx.fillStyle = i > 0 && style.secondaryColor ? style.secondaryColor : style.color;
    ctx.fillText(line, x, yMid);
    ctx.shadowColor = 'transparent';
    // Karaoke: schon gesprochene Zeichen in der Hervorhebungsfarbe darüber (gleiche Startposition → deckungsgleich)
    if (hiLeft > 0 && style.karaoke) {
      const lc = Array.from(line);
      const n = Math.min(hiLeft, lc.length);
      ctx.fillStyle = style.karaoke.color;
      ctx.fillText(lc.slice(0, n).join(''), x, yMid);
    }
    hiLeft -= chars.length;
  });
  remember(key, canvas);
  return canvas;
}

function remember(key: string, canvas: OffscreenCanvas) {
  cache.set(key, { key, canvas, used: performance.now() });
  if (cache.size > MAX) {
    let oldest: Entry | null = null;
    for (const e of cache.values()) if (!oldest || e.used < oldest.used) oldest = e;
    if (oldest) cache.delete(oldest.key);
  }
}

let measureCtx: OffscreenCanvasRenderingContext2D | null = null;
/** Umriss des Textblocks relativ zur Clipmitte [x0, y0, x1, y1] (inkl. Hintergrund) */
export function textBounds(style: TextStyle): [number, number, number, number] {
  measureCtx ??= new OffscreenCanvas(4, 4).getContext('2d')!;
  const ctx = measureCtx;
  (ctx as unknown as { letterSpacing: string }).letterSpacing = `${style.letterSpacing}px`;
  const sec = style.secondaryScale ?? 1;
  let w = 1,
    h = 0;
  style.text.split('\n').forEach((l, i) => {
    const size = i === 0 ? style.fontSize : style.fontSize * sec;
    ctx.font = `${style.italic ? 'italic ' : ''}${style.fontWeight} ${size}px ${style.fontFamily}`;
    w = Math.max(w, ctx.measureText(l).width);
    h += size * style.lineHeight;
  });
  const o = style.originX ?? 'center';
  const left = o === 'left' ? 0 : o === 'right' ? -w : -w / 2;
  const p = style.background ? style.backgroundPadding : 0;
  return [left - p, -h / 2 - p, left + w + p, h / 2 + p];
}

/** Zeichnet eine Form mittig in eine Fläche in Projektgröße */
export function renderShape(sh: ShapeStyle, width: number, height: number): OffscreenCanvas {
  const key = 'shape:' + JSON.stringify(sh) + width + 'x' + height;
  const hit = cache.get(key);
  if (hit) {
    hit.used = performance.now();
    return hit.canvas;
  }
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  const w = Math.max(1, sh.width),
    h = Math.max(1, sh.height);
  const x = (width - w) / 2,
    y = (height - h) / 2;
  const sw = Math.max(0, sh.strokeWidth);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  switch (sh.type) {
    case 'rect':
      ctx.roundRect(x, y, w, h, Math.max(0, Math.min(sh.radius, w / 2, h / 2)));
      break;
    case 'ellipse':
      ctx.ellipse(width / 2, height / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      break;
    case 'triangle':
      ctx.moveTo(width / 2, y);
      ctx.lineTo(x + w, y + h);
      ctx.lineTo(x, y + h);
      ctx.closePath();
      break;
    case 'star': {
      const cx = width / 2,
        cy = height / 2;
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 ? 0.45 : 1;
        const px = cx + Math.cos(a) * (w / 2) * r,
          py = cy + Math.sin(a) * (h / 2) * r;
        if (i) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      }
      ctx.closePath();
      break;
    }
    case 'line':
    case 'arrow': {
      // horizontale Linie über die Breite; Höhe = Linienstärke (bzw. Pfeilspitze)
      const cy = height / 2;
      const thick = Math.max(1, sw || h);
      const head = sh.type === 'arrow' ? Math.min(w * 0.4, Math.max(h, thick * 3)) : 0;
      ctx.strokeStyle = sh.stroke || sh.fill || '#ffffff';
      ctx.lineWidth = thick;
      ctx.moveTo(x, cy);
      ctx.lineTo(x + w - head * 0.6, cy);
      ctx.stroke();
      if (head) {
        ctx.beginPath();
        ctx.fillStyle = sh.stroke || sh.fill || '#ffffff';
        ctx.moveTo(x + w, cy);
        ctx.lineTo(x + w - head, cy - head * 0.55);
        ctx.lineTo(x + w - head, cy + head * 0.55);
        ctx.closePath();
        ctx.fill();
      }
      remember(key, canvas);
      return canvas;
    }
  }
  if (sh.fill) {
    ctx.fillStyle = sh.fill;
    ctx.fill();
  }
  if (sw > 0 && sh.stroke) {
    ctx.strokeStyle = sh.stroke;
    ctx.lineWidth = sw;
    ctx.stroke();
  }
  remember(key, canvas);
  return canvas;
}

/** Vorlagen-Platzhalter: dunkle Fläche, gestrichelter Rahmen, „＋“ und Beschriftung */
export function renderPlaceholder(label: string, color: string, width: number, height: number): OffscreenCanvas {
  const key = 'ph:' + label + color + width + 'x' + height;
  const hit = cache.get(key);
  if (hit) return hit.canvas;
  const c = new OffscreenCanvas(width, height);
  const ctx = c.getContext('2d')!;
  const u = Math.min(width, height);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#ffffff55';
  ctx.lineWidth = Math.max(2, u * 0.006);
  ctx.setLineDash([u * 0.03, u * 0.02]);
  const m = u * 0.06;
  ctx.beginPath();
  ctx.roundRect(m, m, width - 2 * m, height - 2 * m, u * 0.04);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#ffffffaa';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `300 ${Math.round(u * 0.16)}px Inter, system-ui, sans-serif`;
  ctx.fillText('+', width / 2, height / 2 - u * 0.06);
  ctx.font = `600 ${Math.round(u * 0.05)}px Inter, system-ui, sans-serif`;
  ctx.fillText(label, width / 2, height / 2 + u * 0.07);
  remember(key, c);
  return c;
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

/** Zwischengespeicherte Textbilder freigeben */
export function clearTextCache() {
  const n = cache.size;
  cache.clear();
  return n;
}
