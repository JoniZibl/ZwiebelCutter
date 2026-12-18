/**
 * Proxy-Worker: rechnet ein Video mit mediabunny in eine kleine, schnell
 * dekodierbare H.264-Datei um (kurze GOPs, ohne Ton). Läuft komplett lokal.
 */
import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, QUALITY_LOW } from 'mediabunny';

export type ProxyRequest = { id: string; blob: Blob; longSide: number };
export type ProxyMessage =
  | { type: 'progress'; id: string; progress: number }
  | { type: 'done'; id: string; buffer: ArrayBuffer; width: number; height: number }
  | { type: 'error'; id: string; message: string };

const running = new Map<string, Conversion>();

self.onmessage = async (e: MessageEvent<ProxyRequest | { cancel: string }>) => {
  const d = e.data;
  if ('cancel' in d) {
    await running.get(d.cancel)?.cancel().catch(() => {});
    return;
  }
  const post = (m: ProxyMessage, t?: Transferable[]) => (self as unknown as Worker).postMessage(m, t ?? []);
  const input = new Input({ source: new BlobSource(d.blob), formats: ALL_FORMATS });
  try {
    const vt = await input.getPrimaryVideoTrack();
    if (!vt) throw new Error('no video track');
    const w = vt.displayWidth,
      h = vt.displayHeight;
    const scale = Math.min(1, d.longSide / Math.max(w, h));
    // gerade Kantenlängen, Seitenverhältnis bleibt erhalten
    const even = (v: number) => Math.max(2, Math.round((v * scale) / 2) * 2);
    const landscape = w >= h;
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
    const conv = await Conversion.init({
      input,
      output,
      video: {
        ...(landscape ? { width: even(w) } : { height: even(h) }),
        codec: 'avc',
        quality: QUALITY_LOW,
        // kurze GOPs → schnelles Springen in der Vorschau
        keyFrameInterval: 1,
      },
      audio: { discard: true },
      showWarnings: false,
    });
    if (!conv.isValid) throw new Error(conv.discardedTracks.map((t) => t.reason).join(', ') || 'invalid');
    running.set(d.id, conv);
    conv.onProgress = (p) => post({ type: 'progress', id: d.id, progress: p });
    await conv.execute();
    const buf = (output.target as BufferTarget).buffer!;
    post({ type: 'done', id: d.id, buffer: buf, width: landscape ? even(w) : Math.round((w * even(h)) / h), height: landscape ? Math.round((h * even(w)) / w) : even(h) }, [buf]);
  } catch (err) {
    post({ type: 'error', id: d.id, message: err instanceof Error ? err.message : String(err) });
  } finally {
    running.delete(d.id);
    input.dispose();
  }
};
