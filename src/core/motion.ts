/**
 * Bildstabilisierung: Bewegungsschätzung zwischen zwei Graustufenbildern
 * (Blockvergleich auf einem Raster + robuste Ähnlichkeitstransformation),
 * Glättung der Kamerabahn und Korrektur je Zeitpunkt.
 *
 * Einheiten: Verschiebung in Bildbreiten (x und y), Drehung in Radiant,
 * Skalierung als Faktor. Koordinatenursprung ist die Bildmitte.
 */
import type { MotionData, Stabilization } from './types';

export type Motion = [dx: number, dy: number, da: number, ds: number];

// ---------------------------------------------------------------- Schätzung

/** Summe absoluter Differenzen eines Blocks bei Versatz (ox, oy) */
function sad(a: Uint8Array, b: Uint8Array, w: number, x0: number, y0: number, bs: number, ox: number, oy: number, limit: number) {
  let s = 0;
  for (let y = 0; y < bs; y++) {
    let ia = (y0 + y) * w + x0;
    let ib = (y0 + y + oy) * w + x0 + ox;
    for (let x = 0; x < bs; x++) s += Math.abs(a[ia++] - b[ib++]);
    if (s >= limit) return s;
  }
  return s;
}

/** Bild halbieren (Mittelwert 2×2) */
export function downsample(src: Uint8Array, w: number, h: number): { data: Uint8Array; w: number; h: number } {
  const w2 = w >> 1,
    h2 = h >> 1;
  const out = new Uint8Array(w2 * h2);
  for (let y = 0; y < h2; y++)
    for (let x = 0; x < w2; x++) {
      const i = y * 2 * w + x * 2;
      out[y * w2 + x] = (src[i] + src[i + 1] + src[i + w] + src[i + w + 1] + 2) >> 2;
    }
  return { data: out, w: w2, h: h2 };
}

/** Globale Verschiebung grob schätzen (ganzes Bild, kleiner Suchbereich) */
function globalShift(a: Uint8Array, b: Uint8Array, w: number, h: number, r: number): [number, number] {
  const m = r + 1;
  let best = Infinity,
    bx = 0,
    by = 0;
  for (let oy = -r; oy <= r; oy++)
    for (let ox = -r; ox <= r; ox++) {
      let s = 0;
      for (let y = m; y < h - m; y += 2) {
        let ia = y * w + m,
          ib = (y + oy) * w + m + ox;
        for (let x = m; x < w - m; x += 2, ia += 2, ib += 2) s += Math.abs(a[ia] - b[ib]);
        if (s >= best) break;
      }
      if (s < best) {
        best = s;
        bx = ox;
        by = oy;
      }
    }
  return [bx, by];
}

/** Parabel durch drei Kostenwerte → Unterpixel-Versatz (−0,5..0,5) */
const subpx = (l: number, c: number, r: number) => {
  const d = l - 2 * c + r;
  return d > 0 ? Math.max(-0.5, Math.min(0.5, (l - r) / (2 * d))) : 0;
};

/** Ähnlichkeitstransformation q = [a −b; b a]·p + t nach kleinsten Quadraten */
export function fitSimilarity(p: number[][], q: number[][], w?: number[]): [number, number, number, number] | null {
  const n = p.length;
  if (n < 2) return null;
  let sw = 0,
    mpx = 0,
    mpy = 0,
    mqx = 0,
    mqy = 0;
  for (let i = 0; i < n; i++) {
    const wi = w ? w[i] : 1;
    sw += wi;
    mpx += wi * p[i][0];
    mpy += wi * p[i][1];
    mqx += wi * q[i][0];
    mqy += wi * q[i][1];
  }
  if (sw <= 0) return null;
  mpx /= sw;
  mpy /= sw;
  mqx /= sw;
  mqy /= sw;
  let sxx = 0,
    sa = 0,
    sb = 0;
  for (let i = 0; i < n; i++) {
    const wi = w ? w[i] : 1;
    const px = p[i][0] - mpx,
      py = p[i][1] - mpy,
      qx = q[i][0] - mqx,
      qy = q[i][1] - mqy;
    sxx += wi * (px * px + py * py);
    sa += wi * (px * qx + py * qy);
    sb += wi * (px * qy - py * qx);
  }
  if (sxx < 1e-9) return [1, 0, mqx - mpx, mqy - mpy];
  const a = sa / sxx,
    b = sb / sxx;
  return [a, b, mqx - (a * mpx - b * mpy), mqy - (b * mpx + a * mpy)];
}

/**
 * Bewegung von Bild a nach Bild b (Graustufen, gleiche Größe).
 * Liefert die Transformation, die Bildinhalt aus a auf seine Lage in b abbildet.
 */
export function estimateMotion(a: Uint8Array, b: Uint8Array, w: number, h: number): Motion {
  // 1) grobe Verschiebung auf Viertelgröße (deckt schnelle Schwenks ab)
  const a2 = downsample(a, w, h),
    b2 = downsample(b, w, h);
  const a4 = downsample(a2.data, a2.w, a2.h),
    b4 = downsample(b2.data, b2.w, b2.h);
  const [gx4, gy4] = globalShift(a4.data, b4.data, a4.w, a4.h, 6);
  const gx = gx4 * 4,
    gy = gy4 * 4;
  // 2) Blockvergleich auf einem Raster um die grobe Verschiebung
  const bs = Math.max(8, Math.round(w / 20));
  const R = 5;
  const margin = R + Math.max(Math.abs(gx), Math.abs(gy)) + 2;
  const cols = 9,
    rows = 6;
  const P: number[][] = [],
    Q: number[][] = [],
    W: number[] = [];
  const cx = w / 2,
    cy = h / 2;
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const x0 = Math.round(margin + ((w - 2 * margin - bs) * (i + 0.5)) / cols);
      const y0 = Math.round(margin + ((h - 2 * margin - bs) * (j + 0.5)) / rows);
      if (x0 < margin || y0 < margin || x0 + bs + margin > w || y0 + bs + margin > h) continue;
      // Struktur prüfen: glatte Flächen (Himmel, Wand) liefern keinen verlässlichen Versatz
      let sum = 0,
        sq = 0;
      for (let y = 0; y < bs; y += 2)
        for (let x = 0; x < bs; x += 2) {
          const v = a[(y0 + y) * w + x0 + x];
          sum += v;
          sq += v * v;
        }
      const cnt = (bs / 2) * (bs / 2);
      const variance = sq / cnt - (sum / cnt) ** 2;
      if (variance < 40) continue;
      let best = Infinity,
        bx = 0,
        by = 0;
      const cost = new Float64Array((2 * R + 1) * (2 * R + 1));
      for (let oy = -R; oy <= R; oy++)
        for (let ox = -R; ox <= R; ox++) {
          const s = sad(a, b, w, x0, y0, bs, gx + ox, gy + oy, best === Infinity ? Infinity : best * 4);
          cost[(oy + R) * (2 * R + 1) + ox + R] = s;
          if (s < best) {
            best = s;
            bx = ox;
            by = oy;
          }
        }
      // Eindeutigkeit: das Minimum muss sich klar vom Durchschnitt abheben
      let mean = 0;
      for (let k = 0; k < cost.length; k++) mean += Math.min(cost[k], best * 4);
      mean /= cost.length;
      if (best > mean * 0.8) continue;
      const at = (ox: number, oy: number) => {
        const v = cost[(oy + R) * (2 * R + 1) + ox + R];
        return Number.isFinite(v) ? v : best * 4;
      };
      const fx = Math.abs(bx) < R ? subpx(at(bx - 1, by), best, at(bx + 1, by)) : 0;
      const fy = Math.abs(by) < R ? subpx(at(bx, by - 1), best, at(bx, by + 1)) : 0;
      const px = x0 + bs / 2 - cx,
        py = y0 + bs / 2 - cy;
      P.push([px, py]);
      Q.push([px + gx + bx + fx, py + gy + by + fy]);
      W.push(1);
    }
  if (P.length < 4) return [gx / w, gy / w, 0, 1];
  // 3) robuste Anpassung: Ausreißer (bewegte Objekte) schrittweise abwerten
  let m = fitSimilarity(P, Q, W)!;
  for (let it = 0; it < 3; it++) {
    const res = P.map((p, k) => Math.hypot(m[0] * p[0] - m[1] * p[1] + m[2] - Q[k][0], m[1] * p[0] + m[0] * p[1] + m[3] - Q[k][1]));
    const sorted = [...res].sort((x, y) => x - y);
    const med = sorted[sorted.length >> 1];
    const thr = Math.max(0.75, med * 2.5);
    for (let k = 0; k < W.length; k++) W[k] = res[k] <= thr ? 1 : 0;
    if (W.reduce((s, v) => s + v, 0) < 4) break;
    m = fitSimilarity(P, Q, W) ?? m;
  }
  const [ma, mb, tx, ty] = m;
  const ds = Math.hypot(ma, mb);
  const da = Math.atan2(mb, ma);
  // unplausible Werte begrenzen (Szenenwechsel o. Ä.)
  if (!(ds > 0.8 && ds < 1.25) || Math.abs(da) > 0.3) return [gx / w, gy / w, 0, 1];
  return [tx / w, ty / w, da, ds];
}

// ---------------------------------------------------------------- Speicherung

/** Pro Bild 5 Werte: Zeit (s), dx, dy, da, ds (Bewegung zum vorigen Bild) */
export function encodeMotion(rows: number[][]): string {
  const f = new Float32Array(rows.length * 5);
  rows.forEach((r, i) => f.set(r.slice(0, 5), i * 5));
  const bytes = new Uint8Array(f.buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function decodeMotion(data: string): Float32Array {
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}

// ---------------------------------------------------------------- Bahn, Glättung, Korrektur

interface Path {
  t: Float32Array;
  /** kumulierte Bahn: x, y, Winkel, log(Skalierung) */
  x: Float64Array;
  y: Float64Array;
  a: Float64Array;
  s: Float64Array;
}

const pathCache = new Map<string, Path>();

function pathOf(m: MotionData): Path {
  let p = pathCache.get(m.data);
  if (p) return p;
  const f = decodeMotion(m.data);
  const n = Math.floor(f.length / 5);
  p = { t: new Float32Array(n), x: new Float64Array(n), y: new Float64Array(n), a: new Float64Array(n), s: new Float64Array(n) };
  for (let i = 0; i < n; i++) {
    p.t[i] = f[i * 5];
    if (i === 0) continue;
    p.x[i] = p.x[i - 1] + f[i * 5 + 1];
    p.y[i] = p.y[i - 1] + f[i * 5 + 2];
    p.a[i] = p.a[i - 1] + f[i * 5 + 3];
    p.s[i] = p.s[i - 1] + Math.log(f[i * 5 + 4] || 1);
  }
  if (pathCache.size > 16) pathCache.delete(pathCache.keys().next().value!);
  pathCache.set(m.data, p);
  return p;
}

/** Gauß-Glättung mit Randbehandlung (Spiegelung) */
export function gaussSmooth(v: Float64Array, radius: number): Float64Array {
  const n = v.length;
  if (radius < 0.5 || n < 3) return Float64Array.from(v);
  const r = Math.ceil(radius * 2.5);
  const sigma = radius;
  const k = new Float64Array(2 * r + 1);
  let ks = 0;
  for (let i = -r; i <= r; i++) ks += k[i + r] = Math.exp(-(i * i) / (2 * sigma * sigma));
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = -r; j <= r; j++) {
      let q = i + j;
      if (q < 0) q = -q;
      if (q >= n) q = 2 * (n - 1) - q;
      q = Math.max(0, Math.min(n - 1, q));
      s += v[q] * k[j + r];
    }
    out[i] = s / ks;
  }
  return out;
}

interface Correction {
  dx: Float64Array;
  dy: Float64Array;
  da: Float64Array;
  ds: Float64Array;
  /** benötigte Vergrößerung, damit keine Ränder sichtbar werden */
  zoom: number;
}

const corrCache = new Map<string, Correction>();

/** Glättungsradius in Bildern */
const radiusFrames = (st: Stabilization, fps: number) => (0.15 + st.smooth * 2.85) * fps;

function correctionOf(m: MotionData, st: Stabilization, aspect: number): Correction {
  const key = `${m.data.length}:${m.data.slice(0, 64)}:${m.data.slice(-64)}:${st.mode}:${st.smooth}:${aspect.toFixed(3)}`;
  let c = corrCache.get(key);
  if (c) return c;
  const p = pathOf(m);
  const n = p.t.length;
  const fps = n > 1 ? (n - 1) / Math.max(1e-3, p.t[n - 1] - p.t[0]) : 30;
  let tx: Float64Array, ty: Float64Array, ta: Float64Array, ts: Float64Array;
  if (st.mode === 'lock') {
    // Stativ: auf den Mittelwert festhalten
    const mean = (v: Float64Array) => v.reduce((s, x) => s + x, 0) / Math.max(1, v.length);
    tx = new Float64Array(n).fill(mean(p.x));
    ty = new Float64Array(n).fill(mean(p.y));
    ta = new Float64Array(n).fill(mean(p.a));
    ts = new Float64Array(n).fill(mean(p.s));
  } else {
    const r = radiusFrames(st, fps);
    tx = gaussSmooth(p.x, r);
    ty = gaussSmooth(p.y, r);
    ta = gaussSmooth(p.a, r);
    ts = gaussSmooth(p.s, r);
  }
  c = { dx: new Float64Array(n), dy: new Float64Array(n), da: new Float64Array(n), ds: new Float64Array(n), zoom: 1 };
  let need = 1;
  const hw = 0.5,
    hh = 0.5 / aspect; // halbe Bildgröße in Breiten-Einheiten
  for (let i = 0; i < n; i++) {
    c.dx[i] = tx[i] - p.x[i];
    c.dy[i] = ty[i] - p.y[i];
    c.da[i] = ta[i] - p.a[i];
    c.ds[i] = Math.exp(ts[i] - p.s[i]);
    // Ecken des Ausgabebilds müssen im korrigierten Bild liegen
    const cos = Math.cos(-c.da[i]),
      sin = Math.sin(-c.da[i]);
    for (const [ex, ey] of [
      [hw, hh],
      [-hw, hh],
      [hw, -hh],
      [-hw, -hh],
    ]) {
      // Ausgabe-Ecke zurück ins Quellbild (ohne Zoom)
      const qx = (ex - c.dx[i]) / c.ds[i],
        qy = (ey - c.dy[i]) / c.ds[i];
      const sx = qx * cos - qy * sin,
        sy = qx * sin + qy * cos;
      need = Math.max(need, Math.abs(sx) / hw, Math.abs(sy) / hh);
    }
  }
  c.zoom = Math.min(1.6, need);
  if (corrCache.size > 32) corrCache.delete(corrCache.keys().next().value!);
  corrCache.set(key, c);
  return c;
}

export interface StabTransform {
  dx: number;
  dy: number;
  da: number;
  ds: number;
  zoom: number;
}

/** Korrektur zur Quellzeit t (Sekunden); null, wenn außerhalb der Analyse */
export function stabAt(m: MotionData, st: Stabilization, t: number, aspect: number): StabTransform | null {
  const p = pathOf(m);
  const n = p.t.length;
  if (n < 2 || t < p.t[0] - 0.1 || t > p.t[n - 1] + 0.1) return null;
  const c = correctionOf(m, st, aspect);
  let lo = 0,
    hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (p.t[mid] <= t) lo = mid;
    else hi = mid;
  }
  const span = p.t[hi] - p.t[lo];
  const f = span > 0 ? Math.max(0, Math.min(1, (t - p.t[lo]) / span)) : 0;
  const L = (v: Float64Array) => v[lo] + (v[hi] - v[lo]) * f;
  const zoom = st.zoom > 0 ? st.zoom : c.zoom;
  return { dx: L(c.dx), dy: L(c.dy), da: L(c.da), ds: L(c.ds), zoom };
}

/** Benötigter Auto-Zoom (für die Anzeige) */
export function stabAutoZoom(m: MotionData, st: Stabilization, aspect: number) {
  return correctionOf(m, st, aspect).zoom;
}

/** Deckt die Analyse den Bereich [t0, t1] ab? */
export function motionCovers(m: MotionData | undefined, t0: number, t1: number) {
  return !!m && m.t0 <= t0 + 0.05 && m.t1 >= t1 - 0.05;
}
