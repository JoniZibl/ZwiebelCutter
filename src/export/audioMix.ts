/**
 * Offline-Audio-Mixer für den Export (läuft im Worker, ohne Web Audio API).
 * Gleiche Signalkette wie die Vorschau:
 *   Clip (Lautstärke, Blenden, Panorama) → Spur-Effekte → Spur-Fader → Spur-Panorama
 *   → Summe → Master-Effekte.
 * Panorama bildet den StereoPannerNode exakt nach.
 */
import { AudioSampleSink, type AudioSample } from 'mediabunny';
import { clipEnd } from '../core/timelineOps';
import type { Clip, Project, Timeline } from '../core/types';
import type { MediaSources } from '../media/mediaSources';
import { flattenAudioClips } from '../engine/renderGraph';
import { ClipAudioRenderer, needsDsp } from '../engine/clipAudio';
import { FxChain, stereoPan } from '../core/audioFx';

/** Blockgröße wie in der Vorschau (AudioEngine.DSP_BLOCK_SEC) */
const DSP_BLOCK_SEC = 0.5;

interface DspReader {
  r: ClipAudioRenderer;
  /** zwischengespeicherte Blöcke (Blockindex → Stereo) */
  blocks: Map<number, { l: Float32Array; r: Float32Array }>;
}

interface ClipReader {
  clip: Clip;
  iter: AsyncGenerator<AudioSample, void, unknown>;
  /** Puffer der dekodierten Quelldaten (Stereo, Quellrate) */
  l: Float32Array;
  r: Float32Array;
  /** Quellzeit des ersten Samples im Puffer */
  bufStart: number;
  bufLen: number;
  sr: number;
  done: boolean;
}

export class OfflineMixer {
  private readers = new Map<string, ClipReader>();
  private dsp = new Map<string, DspReader>();
  private clips: Clip[];
  private tracks: { id: string; vol: number; pan: number; fx: FxChain }[] = [];
  private master: FxChain;
  /** Pro-Spur-Puffer (planar L|R) */
  private bufs = new Map<string, Float32Array>();
  private tmpL = new Float32Array(0);
  private tmpR = new Float32Array(0);

  constructor(
    private project: Project,
    tl: Timeline,
    private sources: MediaSources,
    readonly sampleRate: number,
  ) {
    this.clips = flattenAudioClips(project, tl).filter((c) => !c.freeze);
    for (const t of tl.tracks) {
      if (t.kind !== 'audio') continue;
      const fx = new FxChain(sampleRate);
      fx.setParams(t.fx);
      this.tracks.push({ id: t.id, vol: t.volume, pan: t.pan, fx });
    }
    this.master = new FxChain(sampleRate);
    this.master.setParams(project.masterFx);
  }

  private trackBuf(id: string, frames: number) {
    let b = this.bufs.get(id);
    if (!b || b.length !== frames * 2) {
      b = new Float32Array(frames * 2);
      this.bufs.set(id, b);
    } else b.fill(0);
    return b;
  }

  /** Clip-Signal (Stereo, mit Lautstärke/Blende) inkl. Clip-Panorama in den Spurpuffer addieren */
  private addPanned(dst: Float32Array, frames: number, i0: number, l: Float32Array, r: Float32Array, n: number, pan: number) {
    stereoPan(l, r, n, pan);
    for (let k = 0; k < n; k++) {
      dst[i0 + k] += l[k];
      dst[frames + i0 + k] += r[k];
    }
  }

  private scratch(n: number) {
    if (this.tmpL.length < n) {
      this.tmpL = new Float32Array(n);
      this.tmpR = new Float32Array(n);
    }
    return [this.tmpL, this.tmpR] as const;
  }

  private async reader(c: Clip, fromSrc: number): Promise<ClipReader | null> {
    let r = this.readers.get(c.id);
    if (r) return r;
    const track = await this.sources.audioTrack(c.mediaId!);
    if (!track) return null;
    const sink = new AudioSampleSink(track);
    r = {
      clip: c,
      iter: sink.samples(Math.max(0, fromSrc)),
      l: new Float32Array(0),
      r: new Float32Array(0),
      bufStart: fromSrc,
      bufLen: 0,
      sr: await track.getSampleRate(),
      done: false,
    };
    this.readers.set(c.id, r);
    return r;
  }

  /** Sorgt dafür, dass der Puffer die Quellzeit `until` abdeckt; verwirft Daten vor `keepFrom` */
  private async fill(rd: ClipReader, keepFrom: number, until: number) {
    // alte Daten verwerfen
    const drop = Math.floor((keepFrom - rd.bufStart) * rd.sr) - 4;
    if (drop > 0 && drop < rd.bufLen) {
      rd.l.copyWithin(0, drop, rd.bufLen);
      rd.r.copyWithin(0, drop, rd.bufLen);
      rd.bufLen -= drop;
      rd.bufStart += drop / rd.sr;
    }
    let tmp = new Float32Array(0);
    while (!rd.done && rd.bufStart + rd.bufLen / rd.sr < until) {
      const n = await rd.iter.next();
      if (n.done) {
        rd.done = true;
        break;
      }
      const s = n.value;
      const frames = s.numberOfFrames;
      if (rd.bufLen === 0) rd.bufStart = s.timestamp;
      const need = rd.bufLen + frames;
      if (rd.l.length < need) {
        const nl = new Float32Array(Math.max(need, rd.l.length * 2));
        const nr = new Float32Array(nl.length);
        nl.set(rd.l.subarray(0, rd.bufLen));
        nr.set(rd.r.subarray(0, rd.bufLen));
        rd.l = nl;
        rd.r = nr;
      }
      if (tmp.length < frames) tmp = new Float32Array(frames);
      s.copyTo(tmp, { planeIndex: 0, format: 'f32-planar' });
      rd.l.set(tmp.subarray(0, frames), rd.bufLen);
      if (s.numberOfChannels > 1) s.copyTo(tmp, { planeIndex: 1, format: 'f32-planar' });
      rd.r.set(tmp.subarray(0, frames), rd.bufLen);
      rd.bufLen += frames;
      s.close();
    }
  }

  /**
   * Mischt den Bereich [t0, t0 + frames/sampleRate) (Timeline-Sekunden).
   * Rückgabe: planar Stereo [L..., R...].
   */
  async mix(t0: number, frames: number): Promise<Float32Array> {
    const fps = this.project.settings.fps;
    const out = new Float32Array(frames * 2);
    for (const t of this.tracks) this.trackBuf(t.id, frames);
    const t1 = t0 + frames / this.sampleRate;
    for (const c of this.clips) {
      const cs = c.start / fps,
        ce = clipEnd(c) / fps;
      if (ce <= t0 || cs >= t1) {
        if (ce <= t0 && this.readers.has(c.id)) {
          this.readers
            .get(c.id)!
            .iter.return(undefined)
            .catch(() => {});
          this.readers.delete(c.id);
        }
        if (ce <= t0) this.dsp.delete(c.id);
        continue;
      }
      const m = this.project.media[c.mediaId!];
      if (!m || !m.hasAudio || !this.sources.has(m.id)) continue;
      const dst = this.bufs.get(c.trackId);
      if (!dst) continue;
      if (needsDsp(c)) {
        await this.mixDsp(c, dst, t0, frames);
        continue;
      }
      const srcAt = (tl: number) => c.sourceIn + (tl - cs) * c.speed;
      const a = Math.max(t0, cs),
        b = Math.min(t1, ce);
      const rd = await this.reader(c, srcAt(a));
      if (!rd) continue;
      await this.fill(rd, srcAt(a), srcAt(b) + 0.05);
      const fi = c.fadeIn / fps,
        fo = c.fadeOut / fps;
      const i0 = Math.max(0, Math.floor((a - t0) * this.sampleRate));
      const i1 = Math.min(frames, Math.ceil((b - t0) * this.sampleRate));
      if (i1 <= i0) continue;
      const [L, R] = this.scratch(i1 - i0);
      for (let i = i0; i < i1; i++) {
        const k = i - i0;
        L[k] = R[k] = 0;
        const tl = t0 + i / this.sampleRate;
        if (tl < cs || tl >= ce) continue;
        const pos = (srcAt(tl) - rd.bufStart) * rd.sr;
        const p0 = Math.floor(pos);
        if (p0 < 0 || p0 + 1 >= rd.bufLen) continue;
        const fr = pos - p0;
        let g = c.props.volume;
        if (fi > 0 && tl < cs + fi) g *= (tl - cs) / fi;
        if (fo > 0 && tl > ce - fo) g *= (ce - tl) / fo;
        L[k] = (rd.l[p0] + (rd.l[p0 + 1] - rd.l[p0]) * fr) * g;
        R[k] = (rd.r[p0] + (rd.r[p0 + 1] - rd.r[p0]) * fr) * g;
      }
      this.addPanned(dst, frames, i0, L, R, i1 - i0, c.props.pan);
    }
    // Spuren: Effekte → Fader → Panorama → Summe
    for (const t of this.tracks) {
      const b = this.bufs.get(t.id)!;
      const l = b.subarray(0, frames),
        r = b.subarray(frames);
      t.fx.process(l, r, frames);
      stereoPan(l, r, frames, t.pan);
      for (let i = 0; i < frames; i++) {
        out[i] += l[i] * t.vol;
        out[frames + i] += r[i] * t.vol;
      }
    }
    this.master.process(out.subarray(0, frames), out.subarray(frames), frames);
    return out;
  }

  /** Rückwärts / Tonhöhenerhalt: gleiche Blockeinteilung wie die Vorschau */
  private async mixDsp(c: Clip, out: Float32Array, t0: number, frames: number) {
    const fps = this.project.settings.fps;
    const sr = this.sampleRate;
    let d = this.dsp.get(c.id);
    if (!d) {
      const track = await this.sources.audioTrack(c.mediaId!);
      if (!track) return;
      d = { r: new ClipAudioRenderer(track, c, fps, sr), blocks: new Map() };
      this.dsp.set(c.id, d);
    }
    const cs = c.start / fps,
      ce = clipEnd(c) / fps;
    const block = Math.round(sr * DSP_BLOCK_SEC);
    const total = Math.round((ce - cs) * sr);
    const csS = Math.round(cs * sr);
    const t0S = Math.round(t0 * sr);
    const fi = c.fadeIn / fps,
      fo = c.fadeOut / fps;
    const [L, R] = this.scratch(frames);
    for (let i = 0; i < frames; i++) {
      L[i] = R[i] = 0;
      const rel = t0S + i - csS; // Sample relativ zum Clipbeginn
      if (rel < 0 || rel >= total) continue;
      const bi = Math.floor(rel / block);
      let b = d.blocks.get(bi);
      if (!b) {
        b = await d.r.render(bi * block, Math.min(block, total - bi * block));
        d.blocks.set(bi, b);
        for (const k of d.blocks.keys()) if (k < bi - 1) d.blocks.delete(k);
      }
      const j = rel - bi * block;
      const tl = rel / sr;
      let g = c.props.volume;
      if (fi > 0 && tl < fi) g *= tl / fi;
      if (fo > 0 && tl > ce - cs - fo) g *= (ce - cs - tl) / fo;
      L[i] = b.l[j] * g;
      R[i] = b.r[j] * g;
    }
    this.addPanned(out, frames, 0, L, R, frames, c.props.pan);
  }

  dispose() {
    this.dsp.clear();
    for (const r of this.readers.values()) r.iter.return(undefined).catch(() => {});
    this.readers.clear();
  }
}

/** Track-Solo/Mute berücksichtigen die Clip-Auswahl in audioClips(); Master-Lautstärke separat */
export function applyGain(buf: Float32Array, gain: number) {
  if (gain === 1) return;
  for (let i = 0; i < buf.length; i++) buf[i] *= gain;
}

/** Schreibt einen WAV-Header (PCM 16 bit) */
export function wavHeader(dataBytes: number, sampleRate: number, channels: number): Uint8Array {
  const h = new DataView(new ArrayBuffer(44));
  const w = (o: number, s: string) => [...s].forEach((ch, i) => h.setUint8(o + i, ch.charCodeAt(0)));
  w(0, 'RIFF');
  h.setUint32(4, 36 + dataBytes, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  h.setUint32(16, 16, true);
  h.setUint16(20, 1, true);
  h.setUint16(22, channels, true);
  h.setUint32(24, sampleRate, true);
  h.setUint32(28, sampleRate * channels * 2, true);
  h.setUint16(32, channels * 2, true);
  h.setUint16(34, 16, true);
  w(36, 'data');
  h.setUint32(40, dataBytes, true);
  return new Uint8Array(h.buffer);
}
