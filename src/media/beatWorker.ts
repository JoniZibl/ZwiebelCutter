/** Takt-Erkennung im Worker: Ton dekodieren (11 kHz mono), Spektralfluss, Tempo, Schläge */
import { estimateTempo, spectralFlux, trackBeats } from '../core/beats';
import { decodeMono } from './audioDecode';

export type BeatRequest = { id: string; blob: Blob; t0: number; t1: number };
export type BeatMessage =
  | { type: 'progress'; id: string; progress: number }
  | { type: 'done'; id: string; bpm: number; confidence: number; times: number[] }
  | { type: 'error'; id: string; message: string };

const SR = 11025;
const post = (m: BeatMessage) => (self as unknown as Worker).postMessage(m);

self.onmessage = async (e: MessageEvent<BeatRequest>) => {
  const d = e.data;
  try {
    const pcm = await decodeMono(d.blob, d.t0, d.t1, SR, (p) => post({ type: 'progress', id: d.id, progress: p * 0.8 }));
    const hop = Math.round(SR / 100);
    const env = spectralFlux(pcm, SR, hop);
    post({ type: 'progress', id: d.id, progress: 0.9 });
    const fps = SR / hop;
    const tempo = estimateTempo(env, fps);
    const times = trackBeats(env, fps, tempo.period).map((t) => +(d.t0 + t).toFixed(4));
    post({ type: 'done', id: d.id, bpm: tempo.bpm, confidence: tempo.confidence, times });
  } catch (err) {
    post({ type: 'error', id: d.id, message: err instanceof Error ? err.message : String(err) });
  }
};
