/**
 * Bewegungsanalyse für die Stabilisierung: dekodiert das Video verkleinert
 * (mediabunny) und schätzt die Bewegung von Bild zu Bild. Läuft im Worker.
 */
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { encodeMotion, estimateMotion } from '../core/motion';

export type MotionRequest = { id: string; blob: Blob; t0: number; t1: number };
export type MotionMessage =
  | { type: 'progress'; id: string; progress: number }
  | { type: 'done'; id: string; t0: number; t1: number; data: string; frames: number }
  | { type: 'error'; id: string; message: string };

const cancelled = new Set<string>();
const AW = 320; // Analysebreite

self.onmessage = async (e: MessageEvent<MotionRequest | { cancel: string }>) => {
  const d = e.data;
  if ('cancel' in d) {
    cancelled.add(d.cancel);
    return;
  }
  const post = (m: MotionMessage) => (self as unknown as Worker).postMessage(m);
  const input = new Input({ source: new BlobSource(d.blob), formats: ALL_FORMATS });
  try {
    const vt = await input.getPrimaryVideoTrack();
    if (!vt) throw new Error('no video track');
    const w = AW;
    const h = Math.max(16, Math.round((AW * vt.displayHeight) / vt.displayWidth / 2) * 2);
    const sink = new CanvasSink(vt, { width: w, height: h, fit: 'fill', poolSize: 2 });
    const rows: number[][] = [];
    let prev: Uint8Array | null = null;
    let first = -1,
      last = d.t0;
    const span = Math.max(0.001, d.t1 - d.t0);
    let lastPost = 0;
    for await (const wc of sink.canvases(d.t0, d.t1)) {
      if (cancelled.has(d.id)) throw new Error('cancelled');
      const ctx = (wc.canvas as OffscreenCanvas).getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;
      const px = ctx.getImageData(0, 0, w, h).data;
      const g = new Uint8Array(w * h);
      for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8;
      const m = prev ? estimateMotion(prev, g, w, h) : [0, 0, 0, 1];
      rows.push([wc.timestamp, ...m]);
      if (first < 0) first = wc.timestamp;
      last = wc.timestamp;
      prev = g;
      const now = performance.now();
      if (now - lastPost > 150) {
        lastPost = now;
        post({ type: 'progress', id: d.id, progress: Math.min(0.999, (wc.timestamp - d.t0) / span) });
      }
    }
    if (rows.length < 2) throw new Error('too few frames');
    post({ type: 'done', id: d.id, t0: first, t1: last, data: encodeMotion(rows), frames: rows.length });
  } catch (err) {
    post({ type: 'error', id: d.id, message: err instanceof Error ? err.message : String(err) });
  } finally {
    cancelled.delete(d.id);
    input.dispose();
  }
};
