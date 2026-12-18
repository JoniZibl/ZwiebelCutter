/**
 * Mehrkamera-Schnitt: Synchronisation per Ton (Kreuzkorrelation über FFT),
 * Sicht auf einen Kamerawinkel und Rasteransicht aller Winkel.
 */
import type { Clip, Project, Timeline } from './types';

// ---------------------------------------------------------------- FFT

/** In-place-FFT (Radix 2); re/im haben Länge 2^k */
export function fft(re: Float64Array, im: Float64Array, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang),
      wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1,
        ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k,
          b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci,
          xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
  if (inverse)
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
}

/** Ton-Hüllkurve → Einsatzstärke (positive Änderungen der Log-Lautstärke), mittelwertfrei */
export function onsetEnvelope(peaks: Int8Array): Float64Array {
  const n = peaks.length >> 1;
  const env = new Float64Array(n);
  for (let i = 0; i < n; i++) env[i] = Math.log1p(Math.max(Math.abs(peaks[i * 2]), Math.abs(peaks[i * 2 + 1])));
  const out = new Float64Array(n);
  for (let i = 1; i < n; i++) out[i] = Math.max(0, env[i] - env[i - 1]);
  let mean = 0;
  for (let i = 0; i < n; i++) mean += out[i];
  mean /= Math.max(1, n);
  for (let i = 0; i < n; i++) out[i] -= mean;
  return out;
}

/**
 * Versatz von b gegenüber a in Abtastwerten: Ereignis bei a[i] liegt bei b[i − lag].
 * Positiver Wert = b hat später angefangen aufzunehmen. Liefert auch die Güte (0..1).
 */
export function correlate(a: Float64Array, b: Float64Array, maxLag = Infinity): { lag: number; score: number } {
  let n = 1;
  while (n < a.length + b.length) n <<= 1;
  const ar = new Float64Array(n),
    ai = new Float64Array(n),
    br = new Float64Array(n),
    bi = new Float64Array(n);
  ar.set(a);
  br.set(b);
  fft(ar, ai);
  fft(br, bi);
  // a ⋆ b: A · conj(B)
  for (let i = 0; i < n; i++) {
    const r = ar[i] * br[i] + ai[i] * bi[i];
    const im = ai[i] * br[i] - ar[i] * bi[i];
    ar[i] = r;
    ai[i] = im;
  }
  fft(ar, ai, true);
  let best = -Infinity,
    lag = 0;
  for (let i = 0; i < n; i++) {
    const l = i < n / 2 ? i : i - n;
    if (Math.abs(l) > maxLag) continue;
    if (ar[i] > best) {
      best = ar[i];
      lag = l;
    }
  }
  let ea = 0,
    eb = 0;
  for (const v of a) ea += v * v;
  for (const v of b) eb += v * v;
  return { lag, score: best / Math.max(1e-9, Math.sqrt(ea * eb)) };
}

// ---------------------------------------------------------------- Ansichten

const viewCache = new WeakMap<Timeline, Map<string, Timeline>>();

/** Sicht auf einen Kamerawinkel: alle anderen Spuren stumm (gecacht, damit nachgelagerte Caches greifen) */
export function angleView(tl: Timeline, angle: number, audioAngle: number): Timeline {
  const mc = tl.multicam;
  if (!mc) return tl;
  const a = mc.angles[Math.max(0, Math.min(mc.angles.length - 1, angle))];
  const au = audioAngle < 0 ? a : mc.angles[Math.max(0, Math.min(mc.angles.length - 1, audioAngle))];
  const key = `${a?.video}|${au?.audio}`;
  let m = viewCache.get(tl);
  if (!m) viewCache.set(tl, (m = new Map()));
  let v = m.get(key);
  if (!v) {
    v = { ...tl, tracks: tl.tracks.map((t) => ({ ...t, muted: t.kind === 'video' ? t.id !== a?.video : t.id !== au?.audio, solo: false })) };
    m.set(key, v);
  }
  return v;
}

/** Rasteraufteilung für n Winkel */
export function gridOf(n: number): { cols: number; rows: number } {
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4;
  return { cols, rows: Math.ceil(n / cols) };
}

const gridCache = new WeakMap<Timeline, Timeline>();

/** Alle Winkel verkleinert nebeneinander (für die Mehrkamera-Ansicht im Viewer) */
export function gridView(tl: Timeline, W: number, H: number): Timeline {
  const mc = tl.multicam;
  if (!mc) return tl;
  const hit = gridCache.get(tl);
  if (hit) return hit;
  const { cols, rows } = gridOf(mc.angles.length);
  const s = 1 / Math.max(cols, rows);
  const clips: Record<string, Clip> = {};
  for (const c of Object.values(tl.clips)) {
    const i = mc.angles.findIndex((a) => a.video === c.trackId);
    if (i < 0) {
      clips[c.id] = c;
      continue;
    }
    const col = i % cols,
      row = Math.floor(i / cols);
    clips[c.id] = {
      ...c,
      transitionIn: null,
      transitionOut: null,
      anim: null,
      keyframes: {},
      props: { ...c.props, scaleX: c.props.scaleX * s, scaleY: c.props.scaleY * s, x: ((col + 0.5) / cols - 0.5) * W, y: ((row + 0.5) / rows - 0.5) * H, opacity: 1 },
    };
  }
  const v: Timeline = { ...tl, clips, tracks: tl.tracks.map((t) => ({ ...t, muted: t.kind === 'video' ? !mc.angles.some((a) => a.video === t.id) : true })) };
  gridCache.set(tl, v);
  return v;
}

/** Mehrkamera-Clip an einer Position (ausgewählter zuerst, sonst oberste Videospur) */
export function findMulticamClip(p: Project, tl: Timeline, frame: number, selection: string[] = []): Clip | null {
  const isMc = (c: Clip | undefined): c is Clip => !!c && c.kind === 'compound' && !!c.timelineId && !!p.timelines[c.timelineId]?.multicam && c.start <= frame && frame < c.start + c.duration;
  const isVid = (c: Clip) => tl.tracks.find((x) => x.id === c.trackId)?.kind === 'video';
  const sel = selection.map((id) => tl.clips[id]).find((c) => isMc(c) && isVid(c));
  if (sel) return sel;
  const vids = tl.tracks.filter((x) => x.kind === 'video');
  for (let i = vids.length - 1; i >= 0; i--) {
    const c = Object.values(tl.clips).find((x) => x.trackId === vids[i].id && isMc(x));
    if (c) return c;
  }
  return null;
}
