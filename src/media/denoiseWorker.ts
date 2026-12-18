/**
 * Rauschunterdrückung mit RNNoise (neuronales Netz, WebAssembly, läuft komplett lokal).
 * Dekodiert den Ton des Quellbereichs, rechnet auf 48 kHz um, entrauscht jeden Kanal und liefert 16-Bit-WAV.
 */
import { ALL_FORMATS, AudioSampleSink, BlobSource, Input } from 'mediabunny';
import { Rnnoise } from '@shiguredo/rnnoise-wasm';

export type DenoiseRequest = { id: string; blob: Blob; t0: number; t1: number; strength: number };
export type DenoiseMessage =
  | { type: 'progress'; id: string; progress: number }
  | { type: 'done'; id: string; wav: ArrayBuffer; t0: number; seconds: number }
  | { type: 'error'; id: string; message: string };

const SR = 48000;

function wavHeader(frames: number, ch: number): ArrayBuffer {
  const b = new ArrayBuffer(44);
  const v = new DataView(b);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  const data = frames * ch * 2;
  str(0, 'RIFF');
  v.setUint32(4, 36 + data, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, ch, true);
  v.setUint32(24, SR, true);
  v.setUint32(28, SR * ch * 2, true);
  v.setUint16(32, ch * 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, data, true);
  return b;
}

self.onmessage = async (e: MessageEvent<DenoiseRequest>) => {
  const d = e.data;
  const post = (m: DenoiseMessage, tr?: Transferable[]) => (self as unknown as Worker).postMessage(m, tr ?? []);
  const input = new Input({ source: new BlobSource(d.blob), formats: ALL_FORMATS });
  try {
    const at = await input.getPrimaryAudioTrack();
    if (!at) throw new Error('no audio track');
    const rn = await Rnnoise.load();
    const FS = rn.frameSize; // 480 = 10 ms bei 48 kHz
    const chans = Math.min(2, at.numberOfChannels);
    const states = Array.from({ length: chans }, () => rn.createDenoiseState());
    const total = Math.ceil((d.t1 - d.t0) * SR);
    const out = new Int16Array(total * chans);
    // Eingangspuffer je Kanal (48 kHz), wird in 480er-Blöcken verarbeitet
    const pend: number[][] = Array.from({ length: chans }, () => []);
    let written = 0;
    let srcPos = 0; // Position im 48-kHz-Raster (Ausgangsseite)
    let resPhase = 0; // Bruchteil für lineares Umrechnen
    let last: number[] = new Array(chans).fill(0);
    const frame = new Float32Array(FS);
    const flush = (final: boolean) => {
      while (pend[0].length >= FS || (final && pend[0].length > 0)) {
        const n = Math.min(FS, pend[0].length);
        for (let c = 0; c < chans; c++) {
          const blk = pend[c].splice(0, n);
          frame.fill(0);
          for (let i = 0; i < n; i++) frame[i] = blk[i] * 32768;
          const orig = Float32Array.from(frame);
          states[c].processFrame(frame);
          for (let i = 0; i < n && written + i < total; i++) {
            const v = (frame[i] * d.strength + orig[i] * (1 - d.strength)) / 32768;
            out[(written + i) * chans + c] = Math.max(-32768, Math.min(32767, Math.round(v * 32767)));
          }
        }
        written += n;
      }
    };
    const sink = new AudioSampleSink(at);
    let lastPost = 0;
    for await (const s of sink.samples(d.t0, d.t1)) {
      const sr = s.sampleRate;
      const n = s.numberOfFrames;
      const bufs: Float32Array[] = [];
      for (let c = 0; c < chans; c++) {
        const b = new Float32Array(n);
        s.copyTo(b, { planeIndex: Math.min(c, s.numberOfChannels - 1), format: 'f32-planar' });
        bufs.push(b);
      }
      // Lücke/Anfang: Stille bis zum Zeitstempel einfügen
      const want = Math.round((Math.max(d.t0, s.timestamp) - d.t0) * SR);
      while (srcPos < want) {
        for (let c = 0; c < chans; c++) pend[c].push(0);
        srcPos++;
      }
      const skip = s.timestamp < d.t0 ? Math.round((d.t0 - s.timestamp) * sr) : 0;
      if (sr === SR) {
        for (let i = skip; i < n; i++) {
          for (let c = 0; c < chans; c++) pend[c].push(bufs[c][i]);
          srcPos++;
        }
      } else {
        // lineare Umrechnung auf 48 kHz
        const step = sr / SR;
        let p = resPhase + skip;
        while (p < n) {
          const i = Math.floor(p),
            f = p - i;
          for (let c = 0; c < chans; c++) {
            const a = i === 0 ? last[c] : bufs[c][i - 1];
            const b = bufs[c][i];
            pend[c].push(a + (b - a) * f);
          }
          srcPos++;
          p += step;
        }
        resPhase = p - n;
        last = bufs.map((b) => b[n - 1]);
      }
      s.close();
      flush(false);
      const now = performance.now();
      if (now - lastPost > 150) {
        lastPost = now;
        post({ type: 'progress', id: d.id, progress: Math.min(0.999, written / total) });
      }
      if (written >= total) break;
    }
    flush(true);
    states.forEach((s) => s.destroy());
    const frames = Math.min(written, total);
    const body = out.subarray(0, frames * chans);
    const wav = new Uint8Array(44 + body.byteLength);
    wav.set(new Uint8Array(wavHeader(frames, chans)), 0);
    wav.set(new Uint8Array(body.buffer, body.byteOffset, body.byteLength), 44);
    post({ type: 'done', id: d.id, wav: wav.buffer, t0: d.t0, seconds: frames / SR }, [wav.buffer]);
  } catch (err) {
    post({ type: 'error', id: d.id, message: err instanceof Error ? err.message : String(err) });
  } finally {
    input.dispose();
  }
};
