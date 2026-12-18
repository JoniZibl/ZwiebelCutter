/**
 * Bildanalyse mit MediaPipe (läuft komplett lokal im Worker):
 *  - matte: Personen-Freistellung → Graustufen-Maskenvideo (WebM/VP9)
 *  - faces: Gesichtspositionen für automatisches Zuschneiden
 */
import { FaceDetector, ImageSegmenter, type WasmFileset } from '@mediapipe/tasks-vision';
import { ALL_FORMATS, BlobSource, BufferTarget, CanvasSink, CanvasSource, Input, Output, WebMOutputFormat } from 'mediabunny';
import wasmLoaderPath from '../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_module_internal.js?url';
import wasmBinaryPath from '../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_module_internal.wasm?url';
import segModel from '../assets/models/selfie_segmenter.tflite?url';
import faceModel from '../assets/models/blaze_face_short_range.tflite?url';

export type VisionRequest =
  | { id: string; kind: 'matte'; blob: Blob; t0: number; t1: number }
  | { id: string; kind: 'faces'; blob: Blob; t0: number; t1: number };
import type { FacePoint } from '../core/reframe';
export type { FacePoint };
export type VisionMessage =
  | { type: 'progress'; id: string; progress: number }
  | { type: 'matte'; id: string; webm: ArrayBuffer; t0: number; width: number; height: number; coverage: number }
  | { type: 'faces'; id: string; points: FacePoint[]; width: number; height: number }
  | { type: 'error'; id: string; message: string };

const fileset: WasmFileset = { wasmLoaderPath, wasmBinaryPath };
const abs = (u: string) => new URL(u, self.location.href).href;
fileset.wasmLoaderPath = abs(wasmLoaderPath);
fileset.wasmBinaryPath = abs(wasmBinaryPath);

// MediaPipe lädt den Wasm-Loader als ES-Modul und löscht danach self.ModuleFactory. Ein zweites Modell fände den
// (zwischengespeicherten) Loader nicht mehr – daher die Fabrik einmal selbst laden und vor jedem Erzeugen setzen.
let factory: Promise<unknown> | null = null;
async function prepare() {
  factory ??= import(/* @vite-ignore */ fileset.wasmLoaderPath).then((m: { default?: unknown }) => m.default ?? (self as unknown as { ModuleFactory: unknown }).ModuleFactory);
  (self as unknown as { ModuleFactory: unknown }).ModuleFactory = await factory;
}

const OFFICIAL = {
  seg: 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite',
  face: 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/latest/blaze_face_short_range.tflite',
};
/** Mitgeliefertes Modell laden; fehlt es (z. B. auf Hosts ohne .tflite), von der offiziellen MediaPipe-Adresse */
async function model(local: string, official: string): Promise<Uint8Array> {
  for (const url of [abs(local), official]) {
    try {
      const r = await fetch(url);
      if (r.ok) return new Uint8Array(await r.arrayBuffer());
    } catch {
      /* nächste Quelle */
    }
  }
  throw new Error('model download failed');
}

let segmenter: Promise<ImageSegmenter> | null = null;
let faces: Promise<FaceDetector> | null = null;
const getSegmenter = () =>
  (segmenter ??= prepare().then(async () => ImageSegmenter.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer: await model(segModel, OFFICIAL.seg), delegate: 'CPU' },
    runningMode: 'VIDEO',
    outputConfidenceMasks: true,
    outputCategoryMask: false,
  })));
const getFaces = () =>
  (faces ??= prepare().then(async () => FaceDetector.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer: await model(faceModel, OFFICIAL.face), delegate: 'CPU' },
    runningMode: 'VIDEO',
    minDetectionConfidence: 0.5,
  })));

const post = (m: VisionMessage, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);
let tsMs = 0; // MediaPipe verlangt streng steigende Zeitstempel über alle Aufrufe
const nextTs = () => (tsMs += 1);

async function matte(d: Extract<VisionRequest, { kind: 'matte' }>) {
  const input = new Input({ source: new BlobSource(d.blob), formats: ALL_FORMATS });
  try {
    const vt = await input.getPrimaryVideoTrack();
    if (!vt) throw new Error('no video track');
    const seg = await getSegmenter();
    const scale = Math.min(1, 512 / Math.max(vt.displayWidth, vt.displayHeight));
    const w = Math.max(16, Math.round((vt.displayWidth * scale) / 2) * 2);
    const h = Math.max(16, Math.round((vt.displayHeight * scale) / 2) * 2);
    const sink = new CanvasSink(vt, { width: w, height: h, fit: 'fill', poolSize: 2 });
    const out = new OffscreenCanvas(w, h);
    const octx = out.getContext('2d')!;
    const img = octx.createImageData(w, h);
    const target = new BufferTarget();
    const output = new Output({ format: new WebMOutputFormat(), target });
    const src = new CanvasSource(out, { codec: 'vp9', bitrate: 1_500_000, keyFrameInterval: 1 });
    output.addVideoTrack(src);
    await output.start();
    const span = Math.max(0.001, d.t1 - d.t0);
    let last = 0;
    let prevT = -1;
    let cov = 0;
    let n = 0;
    for await (const wc of sink.canvases(d.t0, d.t1)) {
      const res = seg.segmentForVideo(wc.canvas as OffscreenCanvas, nextTs());
      const mask = res.confidenceMasks?.[0];
      const px = img.data;
      if (mask) {
        const f = mask.getAsFloat32Array();
        const mw = mask.width;
        const mh = mask.height;
        let sum = 0;
        for (let y = 0; y < h; y++) {
          const my = Math.min(mh - 1, Math.floor((y * mh) / h));
          for (let x = 0; x < w; x++) {
            const v = f[my * mw + Math.min(mw - 1, Math.floor((x * mw) / w))];
            sum += v;
            const g = Math.round(Math.max(0, Math.min(1, v)) * 255);
            const i = (y * w + x) * 4;
            px[i] = px[i + 1] = px[i + 2] = g;
            px[i + 3] = 255;
          }
        }
        cov += sum / (w * h);
        n++;
      } else px.fill(0);
      res.close();
      octx.putImageData(img, 0, 0);
      const t = Math.max(0, wc.timestamp - d.t0);
      if (t <= prevT) continue;
      prevT = t;
      await src.add(t, wc.duration || 1 / 30);
      const now = performance.now();
      if (now - last > 150) {
        last = now;
        post({ type: 'progress', id: d.id, progress: Math.min(0.999, (wc.timestamp - d.t0) / span) });
      }
    }
    await output.finalize();
    const webm = target.buffer!;
    post({ type: 'matte', id: d.id, webm, t0: d.t0, width: w, height: h, coverage: n ? cov / n : 0 }, [webm]);
  } finally {
    input.dispose();
  }
}

async function detectFaces(d: Extract<VisionRequest, { kind: 'faces' }>) {
  const input = new Input({ source: new BlobSource(d.blob), formats: ALL_FORMATS });
  try {
    const vt = await input.getPrimaryVideoTrack();
    if (!vt) throw new Error('no video track');
    const det = await getFaces();
    const scale = Math.min(1, 640 / Math.max(vt.displayWidth, vt.displayHeight));
    const w = Math.round(vt.displayWidth * scale);
    const h = Math.round(vt.displayHeight * scale);
    const sink = new CanvasSink(vt, { width: w, height: h, fit: 'fill', poolSize: 2 });
    const step = 1 / 6;
    const times: number[] = [];
    for (let t = d.t0; t < d.t1; t += step) times.push(t);
    if (!times.length) times.push(d.t0);
    const points: FacePoint[] = [];
    let i = 0;
    for await (const wc of sink.canvasesAtTimestamps(times)) {
      i++;
      if (!wc) continue;
      const r = det.detectForVideo(wc.canvas as OffscreenCanvas, nextTs());
      // größtes Gesicht = Hauptperson
      let best: (typeof r.detections)[number]['boundingBox'] | undefined;
      for (const x of r.detections) {
        const b = x.boundingBox;
        if (b && (!best || b.width * b.height > best.width * best.height)) best = b;
      }
      if (best)
        points.push({ t: wc.timestamp, x: (best.originX + best.width / 2) / w, y: (best.originY + best.height / 2) / h, w: best.width / w, h: best.height / h });
      if (i % 4 === 0) post({ type: 'progress', id: d.id, progress: Math.min(0.999, i / times.length) });
    }
    post({ type: 'faces', id: d.id, points, width: vt.displayWidth, height: vt.displayHeight });
  } finally {
    input.dispose();
  }
}

let chain: Promise<void> = Promise.resolve();
self.onmessage = (e: MessageEvent<VisionRequest>) => {
  const d = e.data;
  chain = chain.then(async () => {
    try {
      if (d.kind === 'matte') await matte(d);
      else await detectFaces(d);
    } catch (err) {
      post({ type: 'error', id: d.id, message: err instanceof Error ? err.message : String(err) });
    }
  });
};
