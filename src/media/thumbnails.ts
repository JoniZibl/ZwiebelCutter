/**
 * Thumbnail-Cache: Posterbild + Filmstreifen pro Medium. Erzeugt echte Frames
 * per WebCodecs (CanvasSink) im Hintergrund, nacheinander, und speichert sie
 * als JPEG in IndexedDB (über Neustarts hinweg wiederverwendbar).
 */
import { CanvasSink } from 'mediabunny';
import type { ID, MediaItem } from '../core/types';
import { idbGet, idbPut } from '../project/idb';
import { fingerprint } from './probe';
import { mediaSources } from './registry';
import { perf } from '../engine/perf';

export interface ThumbStrip {
  /** Zeitpunkte in Sekunden (aufsteigend) */
  times: number[];
  bitmaps: ImageBitmap[];
  poster: ImageBitmap | null;
  posterUrl: string | null;
  /** Seitenverhältnis */
  aspect: number;
}

const cache = new Map<ID, ThumbStrip>();
const pending = new Map<ID, Promise<ThumbStrip | null>>();
const listeners = new Set<(id: ID) => void>();
let queue: Promise<unknown> = Promise.resolve();

export function onThumbs(fn: (id: ID) => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export function getThumbs(id: ID): ThumbStrip | undefined {
  const s = cache.get(id);
  if (s && cache.size > 1) {
    // zuletzt benutzt ans Ende (LRU)
    cache.delete(id);
    cache.set(id, s);
  }
  return s;
}

/** Filmstreifen im Arbeitsspeicher */
export const thumbCount = () => cache.size;

/** Älteste Filmstreifen aus dem Arbeitsspeicher entfernen (bleiben in IndexedDB und werden bei Bedarf neu geladen) */
export function trimThumbs(keep = perf.thumbStrips) {
  if (cache.size <= keep) return 0;
  const drop = [...cache.keys()].slice(0, cache.size - keep);
  for (const id of drop) {
    const s = cache.get(id)!;
    cache.delete(id);
    // Anzeigen erst umstellen lassen, dann freigeben
    setTimeout(() => {
      s.bitmaps.forEach((b) => b.close());
      s.poster?.close();
      if (s.posterUrl) URL.revokeObjectURL(s.posterUrl);
    }, 10000);
  }
  drop.forEach((id) => listeners.forEach((l) => l(id)));
  return drop.length;
}

/** Nächstgelegenes Thumbnail für eine Quellzeit */
export function thumbAt(strip: ThumbStrip, t: number): ImageBitmap | null {
  const { times, bitmaps } = strip;
  if (!times.length) return strip.poster;
  let lo = 0,
    hi = times.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (times[mid] <= t) lo = mid;
    else hi = mid - 1;
  }
  return bitmaps[lo];
}

const STRIP_H = 72;

interface StoredThumbs {
  times: number[];
  blobs: Blob[];
  poster: Blob | null;
  aspect: number;
}

async function fromStored(s: StoredThumbs): Promise<ThumbStrip> {
  const bitmaps = await Promise.all(s.blobs.map((b) => createImageBitmap(b)));
  const poster = s.poster ? await createImageBitmap(s.poster) : null;
  return { times: s.times, bitmaps, poster, posterUrl: s.poster ? URL.createObjectURL(s.poster) : null, aspect: s.aspect };
}

async function generate(m: MediaItem): Promise<ThumbStrip | null> {
  const key = fingerprint(m);
  const stored = await idbGet<StoredThumbs>('thumbs', key).catch(() => undefined);
  if (stored) return fromStored(stored);

  if (m.kind === 'image') {
    const bmp = await mediaSources.image(m.id);
    if (!bmp) return null;
    const aspect = bmp.width / bmp.height;
    const c = new OffscreenCanvas(Math.round(STRIP_H * aspect), STRIP_H);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    const pc = new OffscreenCanvas(Math.round(180 * aspect), 180);
    pc.getContext('2d')!.drawImage(bmp, 0, 0, pc.width, pc.height);
    const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
    const pblob = await pc.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
    const s: StoredThumbs = { times: [0], blobs: [blob], poster: pblob, aspect };
    idbPut('thumbs', key, s).catch(() => {});
    return fromStored(s);
  }
  if (!m.hasVideo) return null;
  const track = await mediaSources.videoTrack(m.id);
  if (!track) return null;
  const aspect = m.width / m.height || 16 / 9;
  // Filmstreifen: max. 120 Bilder, mindestens 1 s Abstand
  const interval = Math.max(1, m.duration / 120);
  const times: number[] = [];
  for (let t = 0; t < m.duration; t += interval) times.push(t);
  if (!times.length) times.push(0);
  const sink = new CanvasSink(track, { height: STRIP_H, width: Math.round(STRIP_H * aspect), fit: 'cover', poolSize: 2 });
  const blobs: Blob[] = [];
  const outTimes: number[] = [];
  const partial: ThumbStrip = { times: [], bitmaps: [], poster: null, posterUrl: null, aspect };
  cache.set(m.id, partial);
  for await (const wrapped of sink.canvasesAtTimestamps(times)) {
    if (!wrapped) continue;
    const c = wrapped.canvas as OffscreenCanvas | HTMLCanvasElement;
    const blob =
      c instanceof OffscreenCanvas
        ? await c.convertToBlob({ type: 'image/jpeg', quality: 0.75 })
        : await new Promise<Blob>((r) => (c as HTMLCanvasElement).toBlob((b) => r(b!), 'image/jpeg', 0.75));
    blobs.push(blob);
    outTimes.push(wrapped.timestamp);
    // inkrementell anzeigen
    partial.times.push(wrapped.timestamp);
    partial.bitmaps.push(await createImageBitmap(blob));
    if (partial.bitmaps.length % 10 === 1) listeners.forEach((l) => l(m.id));
  }
  // Poster in höherer Auflösung bei 10 % der Dauer
  let poster: Blob | null = null;
  const psink = new CanvasSink(track, { height: 180, width: Math.round(180 * aspect), fit: 'cover', poolSize: 1 });
  const pc = await psink.getCanvas(Math.min(m.duration * 0.1, 2));
  if (pc) {
    const c = pc.canvas as OffscreenCanvas;
    poster = c instanceof OffscreenCanvas ? await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 }) : await new Promise<Blob>((r) => (pc.canvas as HTMLCanvasElement).toBlob((b) => r(b!), 'image/jpeg', 0.85));
  }
  const s: StoredThumbs = { times: outTimes, blobs, poster, aspect };
  idbPut('thumbs', key, s).catch(() => {});
  partial.bitmaps.forEach((b) => b.close());
  return fromStored(s);
}

/** Fordert Thumbnails an (wird nacheinander im Hintergrund erzeugt) */
export function requestThumbs(m: MediaItem): Promise<ThumbStrip | null> {
  if (m.status !== 'ok' || !mediaSources.has(m.id)) return Promise.resolve(null);
  const done = cache.get(m.id);
  if (done && done.poster) return Promise.resolve(done);
  let p = pending.get(m.id);
  if (p) return p;
  p = (queue = queue.then(() => generate(m).catch((e) => (console.warn('Thumbnail-Fehler', e), null)))) as Promise<ThumbStrip | null>;
  p.then((r) => {
    if (r) cache.set(m.id, r);
    else cache.delete(m.id);
    if (cache.size > perf.thumbStrips) setTimeout(() => trimThumbs(), 0);
    pending.delete(m.id);
    listeners.forEach((l) => l(m.id));
  });
  pending.set(m.id, p);
  return p;
}
