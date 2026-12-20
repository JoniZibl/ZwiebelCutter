/// <reference lib="webworker" />
/**
 * Export-Worker: rendert die Timeline Frame für Frame mit DERSELBEN Engine wie
 * die Vorschau (renderFrame + Compositor auf OffscreenCanvas), kodiert per
 * WebCodecs (Hardwarebeschleunigung wenn verfügbar) und muxt streamend in die
 * Zieldatei. Die Oberfläche bleibt währenddessen vollständig bedienbar.
 */
import {
  AudioSample,
  AudioSampleSource,
  BufferTarget,
  CanvasSource,
  MkvOutputFormat,
  MovOutputFormat,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  QUALITY_LOW,
  QUALITY_MEDIUM,
  QUALITY_VERY_HIGH,
  QUALITY_VERY_LOW,
  StreamTarget,
  WebMOutputFormat,
  type StreamTargetChunk,
  type Target,
} from 'mediabunny';
import { timelineDuration, mainTimelineId } from '../core/timelineOps';
import type { Project } from '../core/types';
import { createCompositor } from '../engine/compositor';
import { cropAt, cropEdge } from '../core/faceFocus';
import { loadFontsFor, projectFonts } from '../library/fonts';
import { renderFrame, StreamPool } from '../engine/frameRenderer';
import { MediaSources } from '../media/mediaSources';
import { OfflineMixer, wavHeader } from './audioMix';
import type { ExportSettings, WorkerIn, WorkerOut } from './types';

let canceled = false;
const post = (m: WorkerOut, transfer: Transferable[] = []) => (self as DedicatedWorkerGlobalScope).postMessage(m, transfer);

const QUALITIES = { very_low: QUALITY_VERY_LOW, low: QUALITY_LOW, medium: QUALITY_MEDIUM, high: QUALITY_HIGH, very_high: QUALITY_VERY_HIGH };

/** Ziel: gewählte Datei (WritableStream) oder temporäre OPFS-Datei (streamend, kein RAM-Puffer) */
async function makeTarget(writable: WritableStream | null, name: string): Promise<{ target: Target; opfs: string | null; close: () => Promise<number>; buffer: () => ArrayBuffer | null }> {
  if (writable) {
    // FileSystemWritableFileStream versteht {type:'write', position, data} direkt
    let bytes = 0;
    const inner = writable.getWriter();
    const ws = new WritableStream<StreamTargetChunk>({
      async write(chunk) {
        await inner.write(chunk as unknown as BufferSource);
        bytes = Math.max(bytes, chunk.position + chunk.data.byteLength);
      },
    });
    return { target: new StreamTarget(ws, { chunked: true }), opfs: null, close: async () => (await inner.close(), bytes), buffer: () => null };
  }
  try {
    const root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle(name, { create: true });
    const access = await (fh as FileSystemFileHandle & { createSyncAccessHandle(): Promise<FileSystemSyncAccessHandle> }).createSyncAccessHandle();
    access.truncate(0);
    let bytes = 0;
    const ws = new WritableStream<StreamTargetChunk>({
      write(chunk) {
        access.write(chunk.data, { at: chunk.position });
        bytes = Math.max(bytes, chunk.position + chunk.data.byteLength);
      },
    });
    return {
      target: new StreamTarget(ws, { chunked: true }),
      opfs: name,
      close: async () => {
        access.flush();
        access.close();
        return bytes;
      },
      buffer: () => null,
    };
  } catch {
    const t = new BufferTarget();
    return { target: t, opfs: null, close: async () => t.buffer?.byteLength ?? 0, buffer: () => t.buffer };
  }
}

async function run(msg: Extract<WorkerIn, { type: 'start' }>) {
  const { project, settings: s } = msg;
  const tl = project.timelines[mainTimelineId(project)];
  const sources = new MediaSources();
  for (const id in msg.files) sources.setBlob(id, msg.files[id]);
  const pfps = project.settings.fps;
  const startF = s.range === 'inout' && tl.inPoint != null ? tl.inPoint : 0;
  const endF = s.range === 'inout' && tl.outPoint != null ? tl.outPoint : timelineDuration(tl);
  const startSec = startF / pfps;
  const durSec = Math.max(0, (endF - startF) / pfps);
  if (durSec <= 0) throw new Error('Leerer Exportbereich');
  const totalFrames = Math.max(1, Math.round(durSec * s.fps));

  // ---- WAV: nur Audio
  if (s.format === 'wav') {
    const sr = project.settings.sampleRate;
    const mixer = new OfflineMixer(project, tl, sources, sr);
    const totalSamples = Math.round(durSec * sr);
    const out = await rawWriter(msg.fileHandle ? await msg.fileHandle.createWritable() : null, `export-${Date.now()}.wav`);
    await out.write(0, wavHeader(totalSamples * 4, sr, 2));
    const block = sr; // 1 s
    let pos = 44;
    for (let i = 0; i < totalSamples && !canceled; i += block) {
      const n = Math.min(block, totalSamples - i);
      const mix = await mixer.mix(startSec + i / sr, n);
      const pcm = new Int16Array(n * 2);
      for (let k = 0; k < n; k++) {
        pcm[k * 2] = Math.max(-1, Math.min(1, mix[k])) * 32767;
        pcm[k * 2 + 1] = Math.max(-1, Math.min(1, mix[n + k])) * 32767;
      }
      await out.write(pos, new Uint8Array(pcm.buffer));
      pos += pcm.byteLength;
      post({ type: 'progress', done: i + n, total: totalSamples, phase: 'audio' });
    }
    mixer.dispose();
    const res = await out.close();
    if (canceled) return post({ type: 'canceled' });
    return post({ type: 'done', opfsName: res.opfs, buffer: res.buffer, bytes: pos, mime: 'audio/wav' }, res.buffer ? [res.buffer] : []);
  }

  // ---- Video
  const projW = project.settings.width,
    projH = project.settings.height;
  const sameAspect = Math.abs(projW / projH - s.width / s.height) < 0.001;
  // Rendercanvas in Projektseitenverhältnis (bei abweichendem Format wird eingepasst)
  let rw = s.width,
    rh = s.height;
  if (!sameAspect) {
    const k = s.fit === 'contain' ? Math.min(s.width / projW, s.height / projH) : Math.max(s.width / projW, s.height / projH);
    rw = Math.round(projW * k);
    rh = Math.round(projH * k);
  }
  // Bibliotheksschriften im Worker laden (er sieht die Schriften der Seite nicht)
  await loadFontsFor(projectFonts(project));
  const renderCanvas = new OffscreenCanvas(rw, rh);
  const compositor = createCompositor(renderCanvas, { preserve: true });
  let outCanvas = renderCanvas;
  let outCtx: OffscreenCanvasRenderingContext2D | null = null;
  if (!sameAspect) {
    outCanvas = new OffscreenCanvas(s.width, s.height);
    outCtx = outCanvas.getContext('2d')!;
  }
  const pool = new StreamPool(sources);

  // PNG-Einzelbilder
  if (s.format === 'png') {
    if (!msg.dir) throw new Error('Kein Zielordner gewählt');
    for (let i = 0; i < totalFrames && !canceled; i++) {
      const f = startF + (i * pfps) / s.fps;
      await renderFrame(compositor, project, tl, f, pool, sources);
      if (outCtx) blit(outCtx, renderCanvas, s, f);
      const blob = await outCanvas.convertToBlob({ type: 'image/png' });
      const fh = await msg.dir.getFileHandle(`${s.fileName}_${String(i).padStart(6, '0')}.png`, { create: true });
      const w = await fh.createWritable();
      await w.write(blob);
      await w.close();
      post({ type: 'progress', done: i + 1, total: totalFrames, phase: 'video' });
    }
    pool.disposeAll();
    if (canceled) return post({ type: 'canceled' });
    return post({ type: 'done', opfsName: null, buffer: null, bytes: 0, mime: 'image/png' });
  }

  const format =
    s.format === 'webm' ? new WebMOutputFormat() : s.format === 'mov' ? new MovOutputFormat({ fastStart: false }) : s.format === 'mkv' ? new MkvOutputFormat() : new Mp4OutputFormat({ fastStart: false });
  const tgt = await makeTarget(msg.fileHandle ? await msg.fileHandle.createWritable() : null, `export-${Date.now()}.${s.format}`);
  const output = new Output({ format, target: tgt.target });
  const videoSource = new CanvasSource(outCanvas, {
    codec: s.videoCodec,
    bitrate: s.bitrate ?? QUALITIES[s.quality],
    keyFrameInterval: 2,
    hardwareAcceleration: s.hardware,
    latencyMode: 'quality',
  });
  output.addVideoTrack(videoSource, { frameRate: s.fps });
  let audioSource: AudioSampleSource | null = null;
  const hasAudio = s.includeAudio && Object.values(tl.clips).some((c) => c.mediaId && project.media[c.mediaId]?.hasAudio && tl.tracks.find((t) => t.id === c.trackId)?.kind === 'audio');
  if (hasAudio) {
    audioSource = new AudioSampleSource({ codec: s.audioCodec, bitrate: s.audioBitrate });
    output.addAudioTrack(audioSource);
  }
  await output.start();

  const sr = s.audioCodec === 'opus' ? 48000 : project.settings.sampleRate;
  const mixer = hasAudio ? new OfflineMixer(project, tl, sources, sr) : null;
  let audioDoneSec = 0;
  const totalSamples = Math.round(durSec * sr);
  let audioSamplesDone = 0;

  for (let i = 0; i < totalFrames; i++) {
    if (canceled) break;
    const f = startF + (i * pfps) / s.fps;
    await renderFrame(compositor, project, tl, f, pool, sources);
    if (outCtx) blit(outCtx, renderCanvas, s, f);
    await videoSource.add(i / s.fps, 1 / s.fps);
    // Audio blockweise mitlaufen lassen (Interleaving für den Muxer)
    if (mixer && audioSource) {
      const target = Math.min(durSec, (i + 1) / s.fps + 0.5);
      while (audioDoneSec < target && audioSamplesDone < totalSamples) {
        const n = Math.min(Math.round(sr * 0.5), totalSamples - audioSamplesDone);
        const data = await mixer.mix(startSec + audioSamplesDone / sr, n);
        const sample = new AudioSample({ data, format: 'f32-planar', numberOfChannels: 2, sampleRate: sr, timestamp: audioSamplesDone / sr });
        await audioSource.add(sample);
        sample.close();
        audioSamplesDone += n;
        audioDoneSec = audioSamplesDone / sr;
      }
    }
    if (i % 2 === 0 || i === totalFrames - 1) post({ type: 'progress', done: i + 1, total: totalFrames, phase: 'video' });
  }
  pool.disposeAll();
  compositor.dispose();
  if (canceled) {
    mixer?.dispose();
    await output.cancel();
    await tgt.close().catch(() => 0);
    return post({ type: 'canceled' });
  }
  // Restliches Audio
  while (mixer && audioSource && audioSamplesDone < totalSamples) {
    const n = Math.min(Math.round(sr * 0.5), totalSamples - audioSamplesDone);
    const data = await mixer.mix(startSec + audioSamplesDone / sr, n);
    const sample = new AudioSample({ data, format: 'f32-planar', numberOfChannels: 2, sampleRate: sr, timestamp: audioSamplesDone / sr });
    await audioSource.add(sample);
    sample.close();
    audioSamplesDone += n;
  }
  mixer?.dispose();
  post({ type: 'progress', done: totalFrames, total: totalFrames, phase: 'finalize' });
  await output.finalize();
  const bytes = await tgt.close();
  const buf = tgt.buffer();
  post({ type: 'done', opfsName: tgt.opfs, buffer: buf, bytes, mime: format.mimeType }, buf ? [buf] : []);
}

function blit(ctx: OffscreenCanvasRenderingContext2D, src: OffscreenCanvas, s: ExportSettings, frame: number) {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, s.width, s.height);
  let dx = Math.round((s.width - src.width) / 2);
  let dy = Math.round((s.height - src.height) / 2);
  // Ausschnitt folgt dem Gesicht (nur wenn beschnitten wird)
  if (s.cropPath?.length) {
    const { u, v } = cropAt(s.cropPath, frame);
    if (src.width > s.width) dx = cropEdge(u, src.width, s.width);
    if (src.height > s.height) dy = cropEdge(v, src.height, s.height);
  }
  ctx.drawImage(src, dx, dy);
}

/** Einfacher Positions-Writer für WAV (Datei oder OPFS oder Speicher) */
async function rawWriter(writable: WritableStream | null, name: string) {
  if (writable) {
    const w = writable.getWriter();
    return {
      write: (pos: number, data: Uint8Array) => w.write({ type: 'write', position: pos, data } as unknown as BufferSource),
      close: async () => (await w.close(), { opfs: null as string | null, buffer: null as ArrayBuffer | null }),
    };
  }
  try {
    const root = await navigator.storage.getDirectory();
    const fh = await root.getFileHandle(name, { create: true });
    const access = await (fh as FileSystemFileHandle & { createSyncAccessHandle(): Promise<FileSystemSyncAccessHandle> }).createSyncAccessHandle();
    access.truncate(0);
    return {
      write: async (pos: number, data: Uint8Array) => void access.write(data as Uint8Array<ArrayBuffer>, { at: pos }),
      close: async () => (access.flush(), access.close(), { opfs: name as string | null, buffer: null as ArrayBuffer | null }),
    };
  } catch {
    const parts: { pos: number; data: Uint8Array }[] = [];
    return {
      write: async (pos: number, data: Uint8Array) => void parts.push({ pos, data: data.slice() }),
      close: async () => {
        const len = parts.reduce((m, p) => Math.max(m, p.pos + p.data.byteLength), 0);
        const buf = new Uint8Array(len);
        parts.forEach((p) => buf.set(p.data, p.pos));
        return { opfs: null as string | null, buffer: buf.buffer as ArrayBuffer | null };
      },
    };
  }
}

self.onmessage = (e: MessageEvent<WorkerIn>) => {
  const msg = e.data;
  if (msg.type === 'cancel') {
    canceled = true;
    return;
  }
  canceled = false;
  run(msg).catch((err) => {
    console.error(err);
    post({ type: 'error', message: (err as Error)?.message || String(err) });
  });
};

export type { Project };
