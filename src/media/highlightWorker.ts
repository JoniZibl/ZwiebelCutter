/** Erster Schnitt: Stichprobenbilder einer Aufnahme messen (Schärfe, Helligkeit, Kontrast, Bewegung) */
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import type { FrameStat } from '../core/highlights';

export type HighlightRequest = { id: string; blob: Blob; image?: boolean };
export type HighlightMessage =
  | { type: 'progress'; id: string; progress: number }
  | { type: 'done'; id: string; stats: FrameStat[]; duration: number }
  | { type: 'error'; id: string; message: string };

const W = 128;

function measure(px: Uint8ClampedArray, w: number, h: number, prev: Float32Array | null): { stat: Omit<FrameStat, 't'>; luma: Float32Array } {
  const n = w * h;
  const L = new Float32Array(n);
  let sum = 0;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const y = (px[j] * 0.299 + px[j + 1] * 0.587 + px[j + 2] * 0.114) / 255;
    L[i] = y;
    sum += y;
  }
  const mean = sum / n;
  let v = 0;
  for (let i = 0; i < n; i++) v += (L[i] - mean) * (L[i] - mean);
  // Laplace-Varianz (Schärfe)
  let ls = 0,
    ls2 = 0,
    ln = 0;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = (4 * L[i] - L[i - 1] - L[i + 1] - L[i - w] - L[i + w]) * 255;
      ls += lap;
      ls2 += lap * lap;
      ln++;
    }
  const lm = ls / ln;
  let motion = 0;
  if (prev) {
    for (let i = 0; i < n; i++) motion += Math.abs(L[i] - prev[i]);
    motion /= n;
  }
  return { stat: { sharp: ls2 / ln - lm * lm, luma: mean, contrast: Math.sqrt(v / n), motion }, luma: L };
}

async function measureImage(blob: Blob): Promise<FrameStat[]> {
  const bmp = await createImageBitmap(blob);
  const h = Math.max(8, Math.round((W * bmp.height) / bmp.width));
  const c = new OffscreenCanvas(W, h);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, W, h);
  bmp.close();
  const { stat } = measure(ctx.getImageData(0, 0, W, h).data, W, h, null);
  return [{ t: 0, ...stat, motion: 0.03 }];
}

self.onmessage = async (e: MessageEvent<HighlightRequest>) => {
  const d = e.data;
  const post = (m: HighlightMessage) => (self as unknown as Worker).postMessage(m);
  if (d.image) {
    try {
      post({ type: 'done', id: d.id, stats: await measureImage(d.blob), duration: 0 });
    } catch (err) {
      post({ type: 'error', id: d.id, message: err instanceof Error ? err.message : String(err) });
    }
    return;
  }
  const input = new Input({ source: new BlobSource(d.blob), formats: ALL_FORMATS });
  try {
    const vt = await input.getPrimaryVideoTrack();
    if (!vt) throw new Error('no video track');
    const dur = await input.computeDuration();
    const h = Math.max(8, Math.round((W * vt.displayHeight) / vt.displayWidth));
    const sink = new CanvasSink(vt, { width: W, height: h, fit: 'fill', poolSize: 2 });
    // ca. 4 Bilder je Sekunde, höchstens 480 Stichproben
    const step = Math.max(0.25, dur / 480);
    const ts: number[] = [];
    for (let t = 0; t < dur - 0.05; t += step) ts.push(Math.round(t * 1000) / 1000);
    const stats: FrameStat[] = [];
    let prev: Float32Array | null = null;
    let k = 0,
      lastPost = 0;
    for await (const wc of sink.canvasesAtTimestamps(ts)) {
      const t = ts[k++];
      if (!wc) continue;
      const ctx = (wc.canvas as OffscreenCanvas).getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;
      const r = measure(ctx.getImageData(0, 0, W, h).data, W, h, prev);
      prev = r.luma;
      stats.push({ t, ...r.stat });
      const now = performance.now();
      if (now - lastPost > 150) {
        lastPost = now;
        post({ type: 'progress', id: d.id, progress: Math.min(0.999, k / ts.length) });
      }
    }
    post({ type: 'done', id: d.id, stats, duration: dur });
  } catch (err) {
    post({ type: 'error', id: d.id, message: err instanceof Error ? err.message : String(err) });
  } finally {
    input.dispose();
  }
};
