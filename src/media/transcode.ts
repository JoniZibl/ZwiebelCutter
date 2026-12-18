/**
 * Umwandlung von Formaten, die WebCodecs nicht dekodieren kann (z. B. ProRes, DNxHD, AC-3, DTS, MPEG-2, WMV),
 * mit FFmpeg.wasm. Der Kern (~31 MB) wird erst bei der ersten Umwandlung geladen und danach vom Browser zwischengespeichert.
 * Ergebnis: H.264/AAC-MP4 (Video) bzw. WAV (nur Ton), abgelegt im OPFS, damit es nach dem Neuladen wieder da ist.
 */
import type { FFmpeg } from '@ffmpeg/ffmpeg';
import type { ID } from '../core/types';

import { useTranscodeStore } from './transcodeStore';

const st = () => useTranscodeStore.getState();
const setJob = (id: ID, j: { progress: number; error?: string } | null) => {
  const jobs = { ...st().jobs };
  if (j) jobs[id] = j;
  else delete jobs[id];
  st().set({ jobs });
};

let ff: Promise<FFmpeg> | null = null;
/** FFmpeg einmalig laden (dynamischer Import: landet nicht im Hauptbundle) */
function load(): Promise<FFmpeg> {
  if (!ff) {
    ff = (async () => {
      st().set({ loading: true });
      try {
        const [{ FFmpeg }, core, wasm] = await Promise.all([import('@ffmpeg/ffmpeg'), import('@ffmpeg/core?url'), import('@ffmpeg/core/wasm?url')]);
        const f = new FFmpeg();
        await f.load({ coreURL: core.default, wasmURL: wasm.default });
        return f;
      } finally {
        st().set({ loading: false });
      }
    })();
    ff.catch(() => (ff = null));
  }
  return ff;
}

const ext = (name: string) => (name.match(/\.[^.]+$/)?.[0] ?? '').toLowerCase();

/** Ziel abhängig vom Inhalt: Video → MP4 (H.264 + AAC), nur Ton → WAV (verlustfrei) */
export function targetFor(hasVideoStream: boolean): { ext: string; args: string[] } {
  return hasVideoStream
    ? { ext: '.mp4', args: ['-map', '0:v:0?', '-map', '0:a:0?', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart'] }
    : { ext: '.wav', args: ['-map', '0:a:0', '-c:a', 'pcm_s16le'] };
}

/** Im OPFS ablegen (bleibt über Neuladen erhalten) */
async function storeOpfs(name: string, data: Uint8Array): Promise<{ file: File; handle: FileSystemFileHandle | null }> {
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('converted', { create: true });
    const h = await dir.getFileHandle(name, { create: true });
    const w = await h.createWritable();
    await w.write(data as unknown as FileSystemWriteChunkType);
    await w.close();
    return { file: await h.getFile(), handle: h };
  } catch {
    return { file: new File([data as BlobPart], name), handle: null };
  }
}

/** Datei umwandeln. `hasVideoStream`: ob die Quelle ein Bild hat (sonst nur Ton). */
let chain: Promise<unknown> = Promise.resolve();

/** Aufträge nacheinander (eine FFmpeg-Instanz, ein Dateisystem) */
export function transcodeFile(id: ID, file: Blob, name: string, hasVideoStream: boolean): Promise<{ file: File; handle: FileSystemFileHandle | null } | null> {
  if (st().jobs[id] && !st().jobs[id].error) return Promise.resolve(null);
  setJob(id, { progress: 0 });
  const run = chain.then(() => transcodeNow(id, file, name, hasVideoStream));
  chain = run.catch(() => {});
  return run;
}

async function transcodeNow(id: ID, file: Blob, name: string, hasVideoStream: boolean): Promise<{ file: File; handle: FileSystemFileHandle | null } | null> {
  try {
    const f = await load();
    const input = 'in' + (ext(name) || '.bin');
    const tgt = targetFor(hasVideoStream);
    const out = 'out' + tgt.ext;
    const onProg = ({ progress }: { progress: number }) => setJob(id, { progress: Math.max(0, Math.min(1, progress)) });
    f.on('progress', onProg);
    // Datei per WORKERFS einhängen statt kopieren: auch große Dateien passen
    await f.createDir('/src').catch(() => {});
    let mounted = false;
    try {
      await f.mount('WORKERFS' as never, { files: [new File([file], input)] }, '/src');
      mounted = true;
    } catch {
      await f.writeFile('/src/' + input, new Uint8Array(await file.arrayBuffer()));
    }
    const code = await f.exec(['-hide_banner', '-y', '-i', '/src/' + input, ...tgt.args, out]);
    f.off('progress', onProg);
    if (mounted) await f.unmount('/src').catch(() => {});
    else await f.deleteFile('/src/' + input).catch(() => {});
    if (code !== 0) throw new Error(`FFmpeg-Fehler (Code ${code})`);
    const data = (await f.readFile(out)) as Uint8Array;
    await f.deleteFile(out).catch(() => {});
    const base = name.replace(/\.[^.]+$/, '');
    const res = await storeOpfs(`${id}-${base}${tgt.ext}`, data);
    setJob(id, null);
    return res;
  } catch (e) {
    setJob(id, { progress: 0, error: (e as Error).message });
    throw e;
  }
}
