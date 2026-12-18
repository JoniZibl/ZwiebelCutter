/**
 * Spracherkennung mit Whisper (transformers.js + ONNX Runtime, läuft komplett im Browser).
 * Das Modell wird beim ersten Mal von huggingface.co geladen und danach im Browser-Cache behalten.
 */
import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import { decodeMono } from './audioDecode';
import ortWasm from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm?url';
import ortMjs from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs?url';
import { splitWindows, type AsrChunk } from '../core/transcript';

export type WhisperModel = 'tiny' | 'base' | 'small';
export type TranscribeRequest = { id: string; blob: Blob; t0: number; t1: number; model: WhisperModel; language: string | null };
export type TranscribeMessage =
  | { type: 'progress'; id: string; stage: 'download' | 'decode' | 'transcribe'; progress: number; device?: string }
  | { type: 'done'; id: string; windows: { start: number; end: number; chunks: AsrChunk[] }[]; device: string }
  | { type: 'error'; id: string; message: string };

const MODELS: Record<WhisperModel, string> = {
  // *_timestamped: mit Ausrichtungsköpfen für Wortzeiten (Karaoke)
  tiny: 'onnx-community/whisper-tiny_timestamped',
  base: 'onnx-community/whisper-base_timestamped',
  small: 'onnx-community/whisper-small_timestamped',
};
const SR = 16000;

// ONNX-Runtime-Dateien aus dem eigenen Paket statt von einem CDN
const onnx = env.backends.onnx as { wasm?: { wasmPaths?: unknown; numThreads?: number } };
if (onnx.wasm) {
  onnx.wasm.wasmPaths = { wasm: new URL(ortWasm, self.location.href).href, mjs: new URL(ortMjs, self.location.href).href };
  // ohne Cross-Origin-Isolation gibt es keine Threads
  if (!(self as unknown as { crossOriginIsolated?: boolean }).crossOriginIsolated) onnx.wasm.numThreads = 1;
}
env.allowLocalModels = false;

const post = (m: TranscribeMessage) => (self as unknown as Worker).postMessage(m);

let loaded: { key: string; pipe: AutomaticSpeechRecognitionPipeline; device: string } | null = null;

async function hasWebGpu(): Promise<boolean> {
  const gpu = (navigator as unknown as { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
  if (!gpu) return false;
  try {
    return !!(await gpu.requestAdapter());
  } catch {
    return false;
  }
}

async function getPipe(model: WhisperModel, id: string) {
  if (loaded?.key === model) return loaded;
  loaded = null;
  const create = (device: 'webgpu' | 'wasm') =>
    pipeline('automatic-speech-recognition', MODELS[model], {
      device,
      // 8-Bit-Gewichte halten den Download klein; auf der GPU läuft der Encoder mit 4-Bit-Matrizen
      dtype: device === 'webgpu' ? { encoder_model: 'q4', decoder_model_merged: 'q8' } : 'q8',
      progress_callback: (p) => {
        if (p.status === 'progress_total') post({ type: 'progress', id, stage: 'download', progress: Math.min(0.999, p.progress / 100), device });
      },
    }) as Promise<AutomaticSpeechRecognitionPipeline>;
  let device: 'webgpu' | 'wasm' = (await hasWebGpu()) ? 'webgpu' : 'wasm';
  let pipe: AutomaticSpeechRecognitionPipeline;
  try {
    pipe = await create(device);
  } catch (err) {
    if (device !== 'webgpu') throw err;
    device = 'wasm'; // WebGPU vorhanden, aber Modell lässt sich dort nicht starten → CPU
    pipe = await create(device);
  }
  loaded = { key: model, pipe, device };
  return loaded;
}

async function run(d: TranscribeRequest) {
  const pcm = await decodeMono(d.blob, d.t0, d.t1, SR, (p) => post({ type: 'progress', id: d.id, stage: 'decode', progress: p }));
  const { pipe, device } = await getPipe(d.model, d.id);
  const wins = splitWindows(pcm, SR);
  const out: { start: number; end: number; chunks: AsrChunk[] }[] = [];
  for (let i = 0; i < wins.length; i++) {
    post({ type: 'progress', id: d.id, stage: 'transcribe', progress: i / wins.length, device });
    const [a, b] = wins[i];
    const r = (await pipe(pcm.subarray(a, b), {
      return_timestamps: 'word',
      ...(d.language ? { language: d.language } : {}),
      task: 'transcribe',
    })) as { text: string; chunks?: AsrChunk[] };
    const chunks = r.chunks?.length ? r.chunks : r.text.trim() ? [{ text: r.text, timestamp: [0, (b - a) / SR] as [number, number] }] : [];
    out.push({ start: a / SR, end: b / SR, chunks });
  }
  post({ type: 'done', id: d.id, windows: out, device });
}

let chain: Promise<void> = Promise.resolve();
self.onmessage = (e: MessageEvent<TranscribeRequest>) => {
  const d = e.data;
  chain = chain.then(() =>
    run(d).catch((err) => post({ type: 'error', id: d.id, message: err instanceof Error ? err.message : String(err) })),
  );
};
