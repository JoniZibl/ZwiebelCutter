/**
 * Blockweise Audio-Aufbereitung für Clips, die mehr als reines Abspielen
 * brauchen: Rückwärts-Audio und Tempoänderung mit Tonhöhenerhalt (WSOLA).
 * Wird identisch von der Vorschau (AudioEngine) und vom Export (OfflineMixer)
 * verwendet. Es wird immer nur der benötigte Quellbereich dekodiert.
 */
import { AudioSampleSink, type InputAudioTrack } from 'mediabunny';
import type { Clip } from '../core/types';
import { resampleLinear, wsolaInputRange, wsolaParams, wsolaStretch, type WsolaParams } from './audioDsp';

/** Braucht der Clip die DSP-Aufbereitung? (sonst schneller Direktpfad) */
export const needsDsp = (c: Clip) => !c.freeze && (c.reverse || (c.speed !== 1 && c.preservePitch !== false));

const PREROLL = 3;

export class ClipAudioRenderer {
  private sink: AudioSampleSink;
  private sr = 48000;
  private wp: WsolaParams = wsolaParams(48000);
  private ready: Promise<void>;

  constructor(
    track: InputAudioTrack,
    private clip: Clip,
    private fps: number,
    readonly outRate: number,
  ) {
    this.sink = new AudioSampleSink(track);
    this.ready = track.getSampleRate().then((sr) => {
      this.sr = sr;
      this.wp = wsolaParams(sr);
    });
  }

  private get pitch() {
    return this.clip.speed !== 1 && this.clip.preservePitch !== false;
  }

  /** Dekodiert den Quellbereich [a, b] (Sekunden) zu Stereo */
  private async decode(a: number, b: number) {
    const chunks: { l: Float32Array; r: Float32Array }[] = [];
    let start = NaN,
      total = 0;
    for await (const s of this.sink.samples(Math.max(0, a), Math.max(0, b))) {
      if (Number.isNaN(start)) start = s.timestamp;
      const n = s.numberOfFrames;
      const l = new Float32Array(n);
      const r = new Float32Array(n);
      s.copyTo(l, { planeIndex: 0, format: 'f32-planar' });
      if (s.numberOfChannels > 1) s.copyTo(r, { planeIndex: 1, format: 'f32-planar' });
      else r.set(l);
      s.close();
      chunks.push({ l, r });
      total += n;
    }
    const L = new Float32Array(total),
      R = new Float32Array(total);
    let o = 0;
    for (const c of chunks) {
      L.set(c.l, o);
      R.set(c.r, o);
      o += c.l.length;
    }
    return { l: L, r: R, start: Number.isNaN(start) ? a : start };
  }

  /**
   * Liefert `frames` Stereo-Samples (Rate outRate) ab Ausgabe-Sample `startSample`
   * (relativ zum Clipbeginn auf der Timeline).
   */
  async render(startSample: number, frames: number): Promise<{ l: Float32Array<ArrayBuffer>; r: Float32Array<ArrayBuffer> }> {
    await this.ready;
    const { clip, sr, wp } = this;
    const speed = clip.speed;
    const t0 = startSample / this.outRate;
    const t1 = (startSample + frames) / this.outRate;
    // Ausgabebereich bei Quellrate
    const nA = Math.floor(t0 * sr) - 2;
    const nB = Math.ceil(t1 * sr) + 2;
    // benötigter Bereich im "Richtungs-Signal" u (Quell-Samples ab Clip-Ursprung)
    let uLo: number, uHi: number;
    if (this.pitch) {
[uLo, uHi] = wsolaInputRange(nA, nB, speed, wp, PREROLL);
    } else {
      uLo = Math.floor(nA * speed) - 2;
      uHi = Math.ceil(nB * speed) + 2;
    }
    const srcIn = clip.sourceIn;
    const srcEnd = clip.sourceIn + (clip.duration * speed) / this.fps;
    const dec = clip.reverse ? await this.decode(srcEnd - uHi / sr, srcEnd - uLo / sr) : await this.decode(srcIn + uLo / sr, srcIn + uHi / sr);
    // Richtungs-Puffer D[i] = Quelle bei u = uLo + i
    const len = uHi - uLo;
    const dl = new Float32Array(len),
      dr = new Float32Array(len);
    const n = dec.l.length;
    if (clip.reverse) {
      const base = Math.round((srcEnd - dec.start) * sr) - uLo;
      for (let i = 0; i < len; i++) {
        const j = base - i;
        if (j >= 0 && j < n) {
          dl[i] = dec.l[j];
          dr[i] = dec.r[j];
        }
      }
    } else {
      const base = Math.round((srcIn - dec.start) * sr) + uLo;
      for (let i = 0; i < len; i++) {
        const j = base + i;
        if (j >= 0 && j < n) {
          dl[i] = dec.l[j];
          dr[i] = dec.r[j];
        }
      }
    }
    // Tempo anwenden (Ausgabe bei Quellrate, Positionen nA..nB)
    const st = this.pitch ? wsolaStretch(dl, dr, uLo, speed, nA, nB, wp, PREROLL) : resampleLinear(dl, dr, nA * speed - uLo, speed, nB - nA);
    // auf Ausgaberate umrechnen
    return resampleLinear(st.l, st.r, t0 * sr - nA, sr / this.outRate, frames);
  }
}
