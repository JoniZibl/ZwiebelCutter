/** Szenenerkennung: Farb-Histogramme verkleinerter Bilder vergleichen (Worker) */
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';

export type SceneRequest = { id: string; blob: Blob; t0: number; t1: number };
export type SceneMessage =
  | { type: 'progress'; id: string; progress: number }
  | { type: 'done'; id: string; times: number[]; diffs: number[] }
  | { type: 'error'; id: string; message: string };

const W = 160;

self.onmessage = async (e: MessageEvent<SceneRequest>) => {
  const d = e.data;
  const post = (m: SceneMessage) => (self as unknown as Worker).postMessage(m);
  const input = new Input({ source: new BlobSource(d.blob), formats: ALL_FORMATS });
  try {
    const vt = await input.getPrimaryVideoTrack();
    if (!vt) throw new Error('no video track');
    const h = Math.max(8, Math.round((W * vt.displayHeight) / vt.displayWidth));
    const sink = new CanvasSink(vt, { width: W, height: h, fit: 'fill', poolSize: 2 });
    const times: number[] = [];
    const diffs: number[] = [];
    let prev: Float32Array | null = null;
    const span = Math.max(0.001, d.t1 - d.t0);
    let lastPost = 0;
    for await (const wc of sink.canvases(d.t0, d.t1)) {
      const ctx = (wc.canvas as OffscreenCanvas).getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;
      const px = ctx.getImageData(0, 0, W, h).data;
      // 4×4×4-Farbhistogramm + 16 Helligkeitsstufen
      const hist = new Float32Array(80);
      for (let i = 0; i < px.length; i += 4) {
        hist[((px[i] >> 6) << 4) | ((px[i + 1] >> 6) << 2) | (px[i + 2] >> 6)]++;
        hist[64 + ((px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 12)]++;
      }
      const n = W * h;
      for (let i = 0; i < 80; i++) hist[i] /= n;
      let diff = 0;
      if (prev) for (let i = 0; i < 80; i++) diff += Math.abs(hist[i] - prev[i]);
      times.push(wc.timestamp);
      diffs.push(diff / 4); // 0..1
      prev = hist;
      const now = performance.now();
      if (now - lastPost > 150) {
        lastPost = now;
        post({ type: 'progress', id: d.id, progress: Math.min(0.999, (wc.timestamp - d.t0) / span) });
      }
    }
    post({ type: 'done', id: d.id, times, diffs });
  } catch (err) {
    post({ type: 'error', id: d.id, message: err instanceof Error ? err.message : String(err) });
  } finally {
    input.dispose();
  }
};
