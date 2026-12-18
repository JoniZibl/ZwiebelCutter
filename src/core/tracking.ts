/**
 * Punktverfolgung per normierter Kreuzkorrelation (NCC) auf Graustufenbildern:
 * ein Bildausschnitt wird von Bild zu Bild im Suchfenster wiedergefunden, mit Subpixel-Verfeinerung
 * und vorsichtiger Vorlagen-Anpassung (gegen Lichtwechsel, ohne Wegdriften).
 */

export interface Gray {
  w: number;
  h: number;
  d: Float32Array;
}

export function toGray(rgba: Uint8ClampedArray, w: number, h: number): Gray {
  const d = new Float32Array(w * h);
  for (let i = 0, j = 0; j < d.length; i += 4, j++) d[j] = rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114;
  return { w, h, d };
}

/** Quadratischer Ausschnitt (Kantenlänge s, ungerade) um (cx, cy), außerhalb = Randwert */
export function patch(g: Gray, cx: number, cy: number, s: number): Float32Array {
  const r = s >> 1;
  const out = new Float32Array(s * s);
  const x0 = Math.round(cx) - r;
  const y0 = Math.round(cy) - r;
  for (let y = 0; y < s; y++) {
    const yy = Math.max(0, Math.min(g.h - 1, y0 + y));
    for (let x = 0; x < s; x++) out[y * s + x] = g.d[yy * g.w + Math.max(0, Math.min(g.w - 1, x0 + x))];
  }
  return out;
}

/** mittelwertfrei + Norm; liefert null bei kontrastlosem Ausschnitt */
function normalize(p: Float32Array): Float32Array | null {
  let m = 0;
  for (const v of p) m += v;
  m /= p.length;
  let n = 0;
  const out = new Float32Array(p.length);
  for (let i = 0; i < p.length; i++) {
    out[i] = p[i] - m;
    n += out[i] * out[i];
  }
  n = Math.sqrt(n);
  if (n < 1e-3 * p.length) return null;
  for (let i = 0; i < p.length; i++) out[i] /= n;
  return out;
}

export interface TrackStep {
  x: number;
  y: number;
  score: number;
}

/** Vorlage `tpl` (s×s) in `g` um (px, py) im Radius r suchen */
export function matchTemplate(g: Gray, tpl: Float32Array, s: number, px: number, py: number, r: number): TrackStep {
  const t = normalize(tpl);
  if (!t) return { x: px, y: py, score: 0 };
  const half = s >> 1;
  const cx0 = Math.round(px);
  const cy0 = Math.round(py);
  const side = 2 * r + 1;
  const scores = new Float32Array(side * side).fill(-1);
  let best = -2;
  let bx = cx0;
  let by = cy0;
  const win = new Float32Array(s * s);
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const cx = cx0 + dx;
      const cy = cy0 + dy;
      if (cx - half < 0 || cy - half < 0 || cx + half >= g.w || cy + half >= g.h) continue;
      let m = 0;
      for (let y = 0; y < s; y++) {
        const row = (cy - half + y) * g.w + cx - half;
        for (let x = 0; x < s; x++) {
          const v = g.d[row + x];
          win[y * s + x] = v;
          m += v;
        }
      }
      m /= s * s;
      let dot = 0;
      let n = 0;
      for (let i = 0; i < win.length; i++) {
        const v = win[i] - m;
        dot += v * t[i];
        n += v * v;
      }
      const sc = n > 0 ? dot / Math.sqrt(n) : 0;
      scores[(dy + r) * side + dx + r] = sc;
      if (sc > best) {
        best = sc;
        bx = cx;
        by = cy;
      }
    }
  }
  // Subpixel: Parabel durch die Nachbarn
  const at = (x: number, y: number) => {
    const i = (y - cy0 + r) * side + (x - cx0 + r);
    return x - cx0 < -r || x - cx0 > r || y - cy0 < -r || y - cy0 > r ? best : scores[i];
  };
  const sub = (a: number, b: number, c: number) => {
    const d = a - 2 * b + c;
    return d < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / d)) : 0;
  };
  return { x: bx + sub(at(bx - 1, by), best, at(bx + 1, by)), y: by + sub(at(bx, by - 1), best, at(bx, by + 1)), score: best };
}

/** Verfolger über mehrere Bilder (Vorhersage mit Geschwindigkeit, Vorlage langsam nachgeführt) */
export class PointTracker {
  private tpl: Float32Array;
  private orig: Float32Array;
  private vx = 0;
  private vy = 0;
  x: number;
  y: number;
  constructor(first: Gray, x: number, y: number, readonly size: number, readonly radius: number) {
    this.x = x;
    this.y = y;
    this.tpl = patch(first, x, y, size);
    this.orig = this.tpl.slice();
  }
  step(g: Gray): TrackStep {
    const px = this.x + this.vx;
    const py = this.y + this.vy;
    let r = matchTemplate(g, this.tpl, this.size, px, py, this.radius);
    // Notfalls mit der Originalvorlage nachsuchen (gegen Drift)
    if (r.score < 0.6) {
      const r2 = matchTemplate(g, this.orig, this.size, px, py, this.radius);
      if (r2.score > r.score) r = r2;
    }
    if (r.score >= 0.5) {
      this.vx = 0.6 * this.vx + 0.4 * (r.x - this.x);
      this.vy = 0.6 * this.vy + 0.4 * (r.y - this.y);
      this.x = r.x;
      this.y = r.y;
      if (r.score > 0.8) {
        const cur = patch(g, r.x, r.y, this.size);
        for (let i = 0; i < cur.length; i++) this.tpl[i] = 0.85 * this.tpl[i] + 0.15 * cur[i];
      }
    }
    return { x: this.x, y: this.y, score: r.score };
  }
}

/** Geometrie eines Videoclips (wie layerGeometry, ohne Zuschnitt/Stabilisierung) */
export interface PlaceGeo {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  anchorX: number;
  anchorY: number;
}

/** Bildpunkt (u, v ∈ 0..1 der Quelle) → Projektposition relativ zur Bildmitte */
export function sourceToCanvas(u: number, v: number, p: PlaceGeo, mw: number, mh: number, W: number, H: number, flipH = false, flipV = false): [number, number] {
  const s = Math.min(W / mw, H / mh);
  const lx0 = ((flipH ? 1 - u : u) - 0.5) * mw * s;
  const ly0 = ((flipV ? 1 - v : v) - 0.5) * mh * s;
  const lx = (lx0 - p.anchorX) * p.scaleX;
  const ly = (ly0 - p.anchorY) * p.scaleY;
  const rad = (p.rotation * Math.PI) / 180;
  const c = Math.cos(rad);
  const n = Math.sin(rad);
  return [lx * c - ly * n + p.anchorX + p.x, lx * n + ly * c + p.anchorY + p.y];
}

/** Umkehrung von sourceToCanvas */
export function canvasToSource(px: number, py: number, p: PlaceGeo, mw: number, mh: number, W: number, H: number, flipH = false, flipV = false): [number, number] {
  const s = Math.min(W / mw, H / mh);
  const rad = (-p.rotation * Math.PI) / 180;
  const c = Math.cos(rad);
  const n = Math.sin(rad);
  const dx = px - p.anchorX - p.x;
  const dy = py - p.anchorY - p.y;
  const lx = (dx * c - dy * n) / (p.scaleX || 1e-6) + p.anchorX;
  const ly = (dx * n + dy * c) / (p.scaleY || 1e-6) + p.anchorY;
  const u = lx / (mw * s) + 0.5;
  const v = ly / (mh * s) + 0.5;
  return [flipH ? 1 - u : u, flipV ? 1 - v : v];
}
