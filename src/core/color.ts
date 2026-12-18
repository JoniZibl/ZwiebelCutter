/**
 * Farbkorrektur-Bausteine ohne GPU: Kurven, Lift/Gamma/Gain (Referenz),
 * .cube-LUT-Parser. Der Shader im Compositor rechnet dieselben Formeln.
 */
import type { ColorGrade, CurvePoints, Lut, Qualifier, Wheel } from './types';

export const NEUTRAL_WHEEL: Wheel = [0, 0, 0, 0];
export const LINEAR_CURVE: CurvePoints = [
  [0, 0],
  [1, 1],
];

export function defaultGrade(): ColorGrade {
  return {
    lift: [0, 0, 0, 0],
    gamma: [0, 0, 0, 0],
    gain: [0, 0, 0, 0],
    curves: {
      m: LINEAR_CURVE,
      r: LINEAR_CURVE,
      g: LINEAR_CURVE,
      b: LINEAR_CURVE,
    },
    lutId: null,
    lutMix: 1,
  };
}

const wheelNeutral = (w: Wheel) => w.every((v) => Math.abs(v) < 1e-6);
export const curveNeutral = (c: CurvePoints) => c.length === 2 && c[0][0] === 0 && c[0][1] === 0 && c[1][0] === 1 && c[1][1] === 1;

/** Höchstzahl an Korrektur-Nodes je Clip (so viele verarbeitet der Shader) */
export const MAX_NODES = 4;

/** Alle Nodes der Korrektur in Reihenfolge (erste = die Korrektur selbst) */
export function gradeNodes(g: ColorGrade | null | undefined): ColorGrade[] {
  if (!g) return [];
  return [g, ...(g.nodes ?? [])].slice(0, MAX_NODES);
}

/** Wirkt diese einzelne Node auf das Bild? */
export function nodeIsNeutral(n: ColorGrade): boolean {
  if (n.on === false || (n.mix ?? 1) <= 0) return true;
  if (n.qual?.enabled) return false; // Maske soll sichtbar sein, auch ohne Korrektur
  return wheelNeutral(n.lift) && wheelNeutral(n.gamma) && wheelNeutral(n.gain) && curvesNeutral(n) && !n.lutId && Math.abs((n.sat ?? 1) - 1) < 1e-6;
}

/** Nodes, die tatsächlich gerechnet werden müssen */
export function activeNodes(g: ColorGrade | null | undefined): ColorGrade[] {
  return gradeNodes(g).filter((n) => !nodeIsNeutral(n));
}

export function gradeIsNeutral(g: ColorGrade | null | undefined): boolean {
  return activeNodes(g).length === 0;
}

/** Neue, neutrale Node */
export function defaultNode(): ColorGrade {
  return { ...defaultGrade(), on: true, mix: 1 };
}

export function defaultQualifier(): Qualifier {
  return { enabled: true, hue: 25, hueWidth: 25, sat: [0.12, 1], lum: [0.08, 0.95], soft: 0.4, invert: false };
}

/** Node lesen/ersetzen nach Index (0 = Basis-Node) */
export function getNode(g: ColorGrade, i: number): ColorGrade | undefined {
  return i === 0 ? g : g.nodes?.[i - 1];
}
export function setNode(g: ColorGrade, i: number, fn: (n: ColorGrade) => ColorGrade): ColorGrade {
  if (i === 0) {
    const { nodes, ...rest } = g;
    const next = fn(rest as ColorGrade);
    return nodes ? { ...next, nodes } : next;
  }
  const list = g.nodes ?? [];
  if (!list[i - 1]) return g;
  return { ...g, nodes: list.map((n, k) => (k === i - 1 ? fn(n) : n)) };
}

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** RGB (0..1) → HSV (h 0..1) wie im Shader */
export function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b),
    mn = Math.min(r, g, b),
    d = mx - mn;
  let h = 0;
  if (d > 1e-6) {
    if (mx === r) h = ((g - b) / d + 6) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return [h, mx > 1e-6 ? d / mx : 0, mx];
}

/** Maske des Qualifiers für eine Farbe (identisch zum Shader) */
export function qualifierMask(q: Qualifier, r: number, g: number, b: number): number {
  const [h, s] = rgbToHsv(Math.max(0, Math.min(1, r)), Math.max(0, Math.min(1, g)), Math.max(0, Math.min(1, b)));
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const soft = Math.max(q.soft, 0.001);
  const hc = q.hue / 360,
    hw = q.hueWidth / 360;
  const dh = Math.abs(((((h - hc + 0.5) % 1) + 1) % 1) - 0.5);
  const mh = hw >= 0.5 ? 1 : 1 - smooth(hw, hw + soft * 0.15, dh);
  const ms = (q.sat[0] <= 0 ? 1 : smooth(q.sat[0] - soft * 0.2, q.sat[0], s)) * (q.sat[1] >= 1 ? 1 : 1 - smooth(q.sat[1], q.sat[1] + soft * 0.2, s));
  const ml = (q.lum[0] <= 0 ? 1 : smooth(q.lum[0] - soft * 0.2, q.lum[0], l)) * (q.lum[1] >= 1 ? 1 : 1 - smooth(q.lum[1], q.lum[1] + soft * 0.2, l));
  const m = mh * ms * ml;
  return q.invert ? 1 - m : m;
}
export function curvesNeutral(g: ColorGrade): boolean {
  return curveNeutral(g.curves.m) && curveNeutral(g.curves.r) && curveNeutral(g.curves.g) && curveNeutral(g.curves.b);
}

/**
 * Lift/Gamma/Gain-Werte je Kanal aus den Rädern.
 * lift: Verschiebung der Schatten (−0,5..0,5), gamma: Exponent, gain: Faktor.
 */
export function wheelChannels(g: ColorGrade): {
  lift: number[];
  gamma: number[];
  gain: number[];
} {
  const ch = (w: Wheel, i: number) => w[i] + w[3];
  return {
    lift: [0, 1, 2].map((i) => ch(g.lift, i) * 0.5),
    gamma: [0, 1, 2].map((i) => Math.pow(2, -ch(g.gamma, i))),
    gain: [0, 1, 2].map((i) => Math.pow(2, ch(g.gain, i))),
  };
}

/** Referenzformel (identisch zum Shader) */
export function applyLgg(x: number, lift: number, gamma: number, gain: number): number {
  let v = x * gain + lift * (1 - x);
  v = Math.max(0, v);
  return Math.pow(v, gamma);
}

/** Farbrad-Position (Winkel, Radius 0..1) → RGB-Verschiebung mit Summe 0 */
export function wheelFromPolar(angle: number, radius: number): [number, number, number] {
  // Farbtonwinkel: 0 = Rot, 120° = Grün, 240° = Blau
  const r = Math.cos(angle) * radius;
  const g = Math.cos(angle - (2 * Math.PI) / 3) * radius;
  const b = Math.cos(angle - (4 * Math.PI) / 3) * radius;
  return [r * 0.5, g * 0.5, b * 0.5];
}

export function polarFromWheel(w: Wheel): { angle: number; radius: number } {
  // Umkehrung der Projektion (r, g, b haben Summe 0)
  const [r, g, b] = [w[0] * 2, w[1] * 2, w[2] * 2];
  const x = r - (g + b) / 2;
  const y = ((g - b) * Math.sqrt(3)) / 2;
  return {
    angle: Math.atan2(y, x),
    radius: Math.min(1, (Math.sqrt(x * x + y * y) * 2) / 3),
  };
}

/**
 * Monotone kubische Interpolation (Fritsch–Carlson) durch die Kurvenpunkte.
 * Gibt eine Funktion x → y (0..1, begrenzt) zurück.
 */
export function curveFn(points: CurvePoints): (x: number) => number {
  const p = [...points].sort((a, b) => a[0] - b[0]);
  const n = p.length;
  if (n < 2) return (x) => x;
  const xs = p.map((q) => q[0]),
    ys = p.map((q) => q[1]);
  const d: number[] = [];
  const m: number[] = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / Math.max(1e-6, xs[i + 1] - xs[i]));
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      m[i] = m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i],
      b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  return (x: number) => {
    if (x <= xs[0]) return clamp01(ys[0]);
    if (x >= xs[n - 1]) return clamp01(ys[n - 1]);
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = (x - xs[i]) / h;
    const t2 = t * t,
      t3 = t2 * t;
    const y = (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
    return clamp01(y);
  };
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Kurventabellen aller Nodes untereinander (256 × MAX_NODES, RGBA float) */
export function nodeCurveTable(nodes: ColorGrade[], size = 256): Float32Array {
  const out = new Float32Array(size * 4 * MAX_NODES);
  for (let i = 0; i < MAX_NODES; i++) {
    const row = nodes[i] ? curveTable(nodes[i], size) : null;
    for (let k = 0; k < size; k++) {
      const o = (i * size + k) * 4;
      if (row) out.set(row.subarray(k * 4, k * 4 + 4), o);
      else {
        const x = k / (size - 1);
        out[o] = out[o + 1] = out[o + 2] = x;
        out[o + 3] = 1;
      }
    }
  }
  return out;
}

/** Kurventabelle (256 × RGBA, float): Kanal-Kurve(Gesamtkurve(x)) */
export function curveTable(g: ColorGrade, size = 256): Float32Array {
  const fm = curveFn(g.curves.m),
    fr = curveFn(g.curves.r),
    fg = curveFn(g.curves.g),
    fb = curveFn(g.curves.b);
  const out = new Float32Array(size * 4);
  for (let i = 0; i < size; i++) {
    const m = fm(i / (size - 1));
    out[i * 4] = fr(m);
    out[i * 4 + 1] = fg(m);
    out[i * 4 + 2] = fb(m);
    out[i * 4 + 3] = 1;
  }
  return out;
}

// ---------------------------------------------------------------- LUTs

export interface ParsedCube {
  title: string;
  size: number;
  /** RGB float, R läuft am schnellsten (Reihenfolge wie in .cube) */
  data: Float32Array;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
}

/** Liest eine 3D-.cube-Datei (Adobe/Resolve-Format) */
export function parseCube(text: string): ParsedCube {
  let size = 0;
  let title = '';
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  const vals: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const up = line.toUpperCase();
    if (up.startsWith('TITLE')) {
      title = line.replace(/^TITLE\s+/i, '').replace(/^"|"$/g, '');
      continue;
    }
    if (up.startsWith('LUT_3D_SIZE')) {
      size = parseInt(line.split(/\s+/)[1], 10);
      continue;
    }
    if (up.startsWith('LUT_1D_SIZE')) throw new Error('1D-LUTs werden nicht unterstützt – bitte eine 3D-LUT verwenden.');
    if (up.startsWith('DOMAIN_MIN')) {
      domainMin = line.split(/\s+/).slice(1, 4).map(Number) as [number, number, number];
      continue;
    }
    if (up.startsWith('DOMAIN_MAX')) {
      domainMax = line.split(/\s+/).slice(1, 4).map(Number) as [number, number, number];
      continue;
    }
    if (/^[A-Z_]/.test(up)) continue; // unbekanntes Schlüsselwort
    const parts = line.split(/\s+/);
    if (parts.length < 3) continue;
    for (let i = 0; i < 3; i++) vals.push(parseFloat(parts[i]));
  }
  if (!size || size < 2 || size > 128) throw new Error('Keine gültige LUT_3D_SIZE gefunden.');
  if (vals.length !== size * size * size * 3) throw new Error(`Erwartet ${size ** 3} Werte, gefunden ${vals.length / 3}.`);
  if (vals.some((v) => !Number.isFinite(v))) throw new Error('Ungültige Zahlen in der LUT.');
  return { title, size, data: new Float32Array(vals), domainMin, domainMax };
}

/** Speicherformat: 16 bit je Wert (0..1 → 0..65535), base64 */
export function encodeLutData(data: Float32Array): string {
  const u = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) u[i] = Math.round(clamp01(data[i]) * 65535);
  const bytes = new Uint8Array(u.buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const decodeCache = new Map<string, Float32Array>();
export function decodeLutData(lut: Lut): Float32Array {
  const hit = decodeCache.get(lut.id);
  if (hit) return hit;
  const bin = atob(lut.data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const u = new Uint16Array(bytes.buffer);
  const f = new Float32Array(u.length);
  for (let i = 0; i < u.length; i++) f[i] = u[i] / 65535;
  decodeCache.set(lut.id, f);
  return f;
}

/** Trilineare Auswertung (Referenz für Tests) */
export function sampleLut(data: Float32Array, size: number, r: number, g: number, b: number): [number, number, number] {
  const s = size - 1;
  const fx = clamp01(r) * s,
    fy = clamp01(g) * s,
    fz = clamp01(b) * s;
  const x0 = Math.floor(fx),
    y0 = Math.floor(fy),
    z0 = Math.floor(fz);
  const x1 = Math.min(s, x0 + 1),
    y1 = Math.min(s, y0 + 1),
    z1 = Math.min(s, z0 + 1);
  const tx = fx - x0,
    ty = fy - y0,
    tz = fz - z0;
  const at = (x: number, y: number, z: number, c: number) => data[((z * size + y) * size + x) * 3 + c];
  const out: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const c00 = at(x0, y0, z0, c) * (1 - tx) + at(x1, y0, z0, c) * tx;
    const c10 = at(x0, y1, z0, c) * (1 - tx) + at(x1, y1, z0, c) * tx;
    const c01 = at(x0, y0, z1, c) * (1 - tx) + at(x1, y0, z1, c) * tx;
    const c11 = at(x0, y1, z1, c) * (1 - tx) + at(x1, y1, z1, c) * tx;
    out[c] = (c00 * (1 - ty) + c10 * ty) * (1 - tz) + (c01 * (1 - ty) + c11 * ty) * tz;
  }
  return out;
}
