/** Ton eines Quellbereichs dekodieren → mono mit fester Abtastrate (Mittelwert je Zielabtastwert = einfacher Tiefpass) */
import { ALL_FORMATS, AudioSampleSink, BlobSource, Input } from 'mediabunny';

export async function decodeMono(blob: Blob, t0: number, t1: number, sr: number, onProgress?: (p: number) => void): Promise<Float32Array> {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const at = await input.getPrimaryAudioTrack();
    if (!at) throw new Error('no audio track');
    const total = Math.max(1, Math.ceil((t1 - t0) * sr));
    const sum = new Float32Array(total);
    const cnt = new Uint16Array(total);
    const span = Math.max(0.001, t1 - t0);
    let last = 0;
    for await (const s of new AudioSampleSink(at).samples(t0, t1)) {
      const n = s.numberOfFrames;
      const ch = s.numberOfChannels;
      const mono = new Float32Array(n);
      const tmp = new Float32Array(n);
      for (let c = 0; c < ch; c++) {
        s.copyTo(tmp, { planeIndex: c, format: 'f32-planar' });
        for (let i = 0; i < n; i++) mono[i] += tmp[i] / ch;
      }
      const base = (s.timestamp - t0) * sr;
      const step = sr / s.sampleRate;
      for (let i = 0; i < n; i++) {
        const k = Math.floor(base + i * step);
        if (k >= 0 && k < total) {
          sum[k] += mono[i];
          cnt[k]++;
        }
      }
      const ts = s.timestamp;
      s.close();
      const now = performance.now();
      if (onProgress && now - last > 200) {
        last = now;
        onProgress(Math.min(0.999, (ts - t0) / span));
      }
    }
    // Lücken (bei Hochrechnung aus niedrigerer Abtastrate) mit dem Vorgänger füllen
    let prev = 0;
    for (let i = 0; i < total; i++) {
      if (cnt[i]) prev = sum[i] /= cnt[i];
      else sum[i] = prev;
    }
    return sum;
  } finally {
    input.dispose();
  }
}
