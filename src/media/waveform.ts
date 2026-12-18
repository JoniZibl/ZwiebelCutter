/**
 * Waveform-Cache: Min/Max-Spitzen mit 100 Werten pro Sekunde (Int8), gestreamt
 * berechnet über AudioSampleSink. Für 1 h Audio ≈ 720 KB. Persistiert in IndexedDB.
 */
import { AudioSampleSink } from 'mediabunny';
import type { ID, MediaItem } from '../core/types';
import { idbGet, idbPut } from '../project/idb';
import { fingerprint } from './probe';
import { mediaSources } from './registry';

export const PEAKS_PER_SEC = 100;

export interface Waveform {
  /** interleaved [min,max] je Bucket, Wertebereich -127..127 */
  peaks: Int8Array;
  buckets: number;
  complete: boolean;
}

const cache = new Map<ID, Waveform>();
const pending = new Set<ID>();
const listeners = new Set<(id: ID) => void>();
let queue: Promise<unknown> = Promise.resolve();

export function onWaveform(fn: (id: ID) => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export function getWaveform(id: ID) {
  return cache.get(id);
}

async function compute(m: MediaItem) {
  const key = fingerprint(m);
  const stored = await idbGet<Int8Array>('waveforms', key).catch(() => undefined);
  if (stored) {
    cache.set(m.id, { peaks: stored, buckets: stored.length / 2, complete: true });
    listeners.forEach((l) => l(m.id));
    return;
  }
  const track = await mediaSources.audioTrack(m.id);
  if (!track) return;
  const buckets = Math.max(1, Math.ceil(m.duration * PEAKS_PER_SEC));
  const peaks = new Int8Array(buckets * 2);
  const wf: Waveform = { peaks, buckets, complete: false };
  cache.set(m.id, wf);
  const sink = new AudioSampleSink(track);
  let buf = new Float32Array(0);
  let lastNotify = performance.now();
  for await (const s of sink.samples()) {
    const n = s.numberOfFrames;
    if (buf.length < n) buf = new Float32Array(n);
    const chans = Math.min(2, s.numberOfChannels);
    const sr = s.sampleRate;
    const t0 = s.timestamp;
    for (let ch = 0; ch < chans; ch++) {
      s.copyTo(buf, { planeIndex: ch, format: 'f32-planar' });
      for (let i = 0; i < n; i++) {
        const b = Math.floor((t0 + i / sr) * PEAKS_PER_SEC);
        if (b < 0 || b >= buckets) continue;
        const v = Math.max(-127, Math.min(127, Math.round(buf[i] * 127)));
        if (v < peaks[b * 2]) peaks[b * 2] = v;
        if (v > peaks[b * 2 + 1]) peaks[b * 2 + 1] = v;
      }
    }
    s.close();
    if (performance.now() - lastNotify > 250) {
      lastNotify = performance.now();
      listeners.forEach((l) => l(m.id));
    }
  }
  wf.complete = true;
  idbPut('waveforms', key, peaks).catch(() => {});
  listeners.forEach((l) => l(m.id));
}

export function requestWaveform(m: MediaItem) {
  if (!m.hasAudio || m.status !== 'ok' || cache.has(m.id) || pending.has(m.id) || !mediaSources.has(m.id)) return;
  pending.add(m.id);
  queue = queue.then(() =>
    compute(m)
      .catch((e) => console.warn('Waveform-Fehler', e))
      .finally(() => pending.delete(m.id)),
  );
}
