/** Bewegungsverfolgung eines Punktes im Video (Worker): Bilder verkleinert dekodieren, NCC-Verfolger */
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { PointTracker, toGray } from '../core/tracking';

/** u/v = Startpunkt (0..1 des Bildes), box = Kantenlänge des verfolgten Bereichs (Anteil der Breite) */
export type TrackRequest = { id: string; blob: Blob; t0: number; t1: number; u: number; v: number; box: number };
export type TrackPoint = { t: number; u: number; v: number; score: number };
export type TrackMessage =
  | { type: 'progress'; id: string; progress: number }
  | { type: 'done'; id: string; points: TrackPoint[]; lostAt: number | null }
  | { type: 'error'; id: string; message: string };

const W = 480;
const post = (m: TrackMessage) => (self as unknown as Worker).postMessage(m);

self.onmessage = async (e: MessageEvent<TrackRequest>) => {
  const d = e.data;
  const input = new Input({ source: new BlobSource(d.blob), formats: ALL_FORMATS });
  try {
    const vt = await input.getPrimaryVideoTrack();
    if (!vt) throw new Error('no video track');
    const w = Math.min(W, vt.displayWidth);
    const h = Math.max(8, Math.round((w * vt.displayHeight) / vt.displayWidth));
    const size = Math.max(11, Math.round((d.box * w) / 2) * 2 + 1);
    const radius = Math.max(8, Math.round(size * 0.8));
    const sink = new CanvasSink(vt, { width: w, height: h, fit: 'fill', poolSize: 2 });
    const points: TrackPoint[] = [];
    let tr: PointTracker | null = null;
    let bad = 0;
    let lostAt: number | null = null;
    const span = Math.max(0.001, d.t1 - d.t0);
    let last = 0;
    for await (const wc of sink.canvases(d.t0, d.t1)) {
      const ctx = (wc.canvas as OffscreenCanvas).getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;
      const g = toGray(ctx.getImageData(0, 0, w, h).data, w, h);
      if (!tr) {
        tr = new PointTracker(g, d.u * w, d.v * h, size, radius);
        points.push({ t: wc.timestamp, u: d.u, v: d.v, score: 1 });
        continue;
      }
      const r = tr.step(g);
      bad = r.score < 0.5 ? bad + 1 : 0;
      // länger als ~0,3 s nicht wiedergefunden → verloren, hier aufhören
      if (bad > 8) {
        lostAt = wc.timestamp;
        break;
      }
      points.push({ t: wc.timestamp, u: r.x / w, v: r.y / h, score: r.score });
      const now = performance.now();
      if (now - last > 150) {
        last = now;
        post({ type: 'progress', id: d.id, progress: Math.min(0.999, (wc.timestamp - d.t0) / span) });
      }
    }
    // die schlechten letzten Bilder vor dem Verlust nicht übernehmen
    if (lostAt !== null) while (points.length > 1 && points[points.length - 1].score < 0.5) points.pop();
    post({ type: 'done', id: d.id, points, lostAt });
  } catch (err) {
    post({ type: 'error', id: d.id, message: err instanceof Error ? err.message : String(err) });
  } finally {
    input.dispose();
  }
};
