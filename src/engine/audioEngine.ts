/**
 * Echtzeit-Audio-Engine (Web Audio API). Die AudioContext-Uhr ist die zentrale
 * Zeitreferenz der Wiedergabe – das Video folgt dem Audio.
 *
 * Audio wird gestreamt dekodiert (AudioSampleSink) und mit ~2 s Vorlauf als
 * AudioBufferSourceNodes eingeplant. Es werden nie ganze Dateien dekodiert.
 */
import { AudioSampleSink } from 'mediabunny';
import { sourceTimeAt, clipEnd } from '../core/timelineOps';
import type { Clip, ID, Project, Timeline, Track } from '../core/types';
import type { MediaSources } from '../media/mediaSources';

const LOOKAHEAD_SEC = 2;
const START_DELAY = 0.06;

interface TrackBus {
  gain: GainNode;
  pan: StereoPannerNode;
  analyser: AnalyserNode;
}

class ClipStreamer {
  private stopped = false;
  private nodes: AudioBufferSourceNode[] = [];
  private gain: GainNode;
  private pan: StereoPannerNode;

  constructor(
    private engine: AudioEngine,
    private clip: Clip,
    private fps: number,
    bus: TrackBus,
  ) {
    const ctx = engine.ctx;
    this.gain = ctx.createGain();
    this.pan = ctx.createStereoPanner();
    this.gain.connect(this.pan).connect(bus.gain);
  }

  async run(sources: MediaSources) {
    const { clip, fps, engine } = this;
    const ctx = engine.ctx;
    if (!clip.mediaId || clip.reverse || clip.freeze) return; // Rückwärts-/Standbild-Clips sind stumm
    const track = await sources.audioTrack(clip.mediaId);
    if (!track || this.stopped) return;
    const playStart = engine.playStartSec;
    const clipStartSec = clip.start / fps;
    const clipEndSec = clipEnd(clip) / fps;
    const fromSec = Math.max(playStart, clipStartSec);
    const toCtx = (tlSec: number) => engine.ctxStart + (tlSec - playStart);
    // Lautstärke + Blenden als Automation
    const vol = clip.props.volume;
    const g = this.gain.gain;
    this.pan.pan.value = clip.props.pan;
    const fi = clip.fadeIn / fps,
      fo = clip.fadeOut / fps;
    const at = (tl: number) => Math.max(ctx.currentTime, toCtx(tl));
    const volAt = (tl: number) => {
      let v = vol;
      if (fi > 0 && tl < clipStartSec + fi) v *= Math.max(0, (tl - clipStartSec) / fi);
      if (fo > 0 && tl > clipEndSec - fo) v *= Math.max(0, (clipEndSec - tl) / fo);
      return v;
    };
    g.setValueAtTime(volAt(fromSec), at(fromSec));
    if (fi > 0 && fromSec < clipStartSec + fi) g.linearRampToValueAtTime(vol, at(clipStartSec + fi));
    if (fo > 0) {
      const foStart = Math.max(fromSec, clipEndSec - fo);
      g.setValueAtTime(volAt(foStart), at(foStart));
      g.linearRampToValueAtTime(0, at(clipEndSec));
    }

    const srcFrom = sourceTimeAt(clip, fromSec * fps, fps);
    const srcTo = clip.sourceIn + (clip.duration * clip.speed) / fps;
    const sink = new AudioSampleSink(track);
    const iter = sink.samples(Math.max(0, srcFrom), srcTo);
    try {
      for await (const s of iter) {
        if (this.stopped) {
          s.close();
          break;
        }
        const buffer = s.toAudioBuffer();
        const sTime = s.timestamp;
        s.close();
        const node = ctx.createBufferSource();
        node.buffer = buffer;
        node.playbackRate.value = clip.speed;
        node.connect(this.gain);
        // Timeline-Zeit des Puffers
        const tl = clipStartSec + (sTime - clip.sourceIn) / clip.speed;
        let when = toCtx(tl);
        let offset = 0;
        const minWhen = toCtx(fromSec);
        if (when < minWhen) {
          offset = (minWhen - when) * clip.speed;
          when = minWhen;
        }
        if (offset >= buffer.duration) continue;
        const endCtx = toCtx(clipEndSec);
        if (when >= endCtx) break;
        const maxDur = (endCtx - when) * clip.speed;
        if (when < ctx.currentTime) {
          offset += (ctx.currentTime - when) * clip.speed;
          when = ctx.currentTime;
          if (offset >= buffer.duration) continue;
        }
        node.start(when, offset, Math.min(buffer.duration - offset, maxDur));
        this.nodes.push(node);
        node.onended = () => {
          const i = this.nodes.indexOf(node);
          if (i >= 0) this.nodes.splice(i, 1);
        };
        // Vorlauf begrenzen
        while (!this.stopped && when - ctx.currentTime > LOOKAHEAD_SEC) {
          await new Promise((r) => setTimeout(r, 100));
        }
      }
    } catch (e) {
      if (!this.stopped) console.warn('Audio-Dekodierfehler', e);
    } finally {
      iter.return(undefined).catch(() => {});
    }
  }

  stop() {
    this.stopped = true;
    for (const n of this.nodes) {
      try {
        n.stop();
      } catch {
        /* bereits gestoppt */
      }
      n.disconnect();
    }
    this.nodes = [];
    this.pan.disconnect();
  }
}

export class AudioEngine {
  readonly ctx: AudioContext;
  readonly master: GainNode;
  readonly masterAnalysers: [AnalyserNode, AnalyserNode];
  private buses = new Map<ID, TrackBus>();
  private streamers = new Map<ID, ClipStreamer>();
  private tickTimer = 0;
  playStartSec = 0;
  ctxStart = 0;
  playing = false;
  private project: Project | null = null;
  private tl: Timeline | null = null;

  constructor(private sources: MediaSources) {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.master = this.ctx.createGain();
    const split = this.ctx.createChannelSplitter(2);
    const a1 = this.ctx.createAnalyser();
    const a2 = this.ctx.createAnalyser();
    a1.fftSize = a2.fftSize = 1024;
    this.master.connect(this.ctx.destination);
    this.master.connect(split);
    split.connect(a1, 0);
    split.connect(a2, 1);
    this.masterAnalysers = [a1, a2];
  }

  /** Aktuelle Timeline-Zeit laut Audio-Uhr (inkl. Ausgabelatenz) */
  now(): number {
    const lat = (this.ctx.outputLatency || 0) + (this.ctx.baseLatency || 0);
    return this.playStartSec + Math.max(0, this.ctx.currentTime - lat - this.ctxStart);
  }

  bus(track: Track): TrackBus {
    let b = this.buses.get(track.id);
    if (!b) {
      const gain = this.ctx.createGain();
      const pan = this.ctx.createStereoPanner();
      const analyser = this.ctx.createAnalyser();
      analyser.fftSize = 1024;
      gain.connect(pan).connect(this.master);
      pan.connect(analyser);
      b = { gain, pan, analyser };
      this.buses.set(track.id, b);
    }
    return b;
  }

  trackAnalyser(id: ID) {
    return this.buses.get(id)?.analyser;
  }

  /** Spurpegel (Lautstärke/Mute/Solo/Pan) und Master übernehmen – ohne Neustart */
  updateMix(project: Project, tl: Timeline, masterVolume: number) {
    this.project = project;
    this.tl = tl;
    const solo = tl.tracks.some((t) => t.kind === 'audio' && t.solo);
    for (const t of tl.tracks) {
      if (t.kind !== 'audio') continue;
      const b = this.bus(t);
      const audible = !t.muted && (!solo || t.solo);
      b.gain.gain.setTargetAtTime(audible ? t.volume : 0, this.ctx.currentTime, 0.01);
      b.pan.pan.setTargetAtTime(t.pan, this.ctx.currentTime, 0.01);
    }
    this.master.gain.setTargetAtTime(masterVolume, this.ctx.currentTime, 0.01);
  }

  async start(project: Project, tl: Timeline, fromSec: number) {
    this.stop();
    this.project = project;
    this.tl = tl;
    if (this.ctx.state !== 'running') await this.ctx.resume().catch(() => {});
    this.playStartSec = fromSec;
    this.ctxStart = this.ctx.currentTime + START_DELAY;
    this.playing = true;
    this.tick();
    this.tickTimer = window.setInterval(() => this.tick(), 100);
  }

  /** Startet Streamer für Clips, die in den Vorlauf-Bereich kommen */
  private tick() {
    if (!this.playing || !this.project || !this.tl) return;
    const fps = this.project.settings.fps;
    const now = this.now();
    const horizon = now + LOOKAHEAD_SEC + 0.5;
    for (const t of this.tl.tracks) {
      if (t.kind !== 'audio') continue;
      const bus = this.bus(t);
      for (const id in this.tl.clips) {
        const c = this.tl.clips[id];
        if (c.trackId !== t.id || !c.enabled || this.streamers.has(c.id)) continue;
        const cs = c.start / fps,
          ce = clipEnd(c) / fps;
        if (ce <= this.playStartSec || ce <= now || cs > horizon) continue;
        const m = c.mediaId ? this.project.media[c.mediaId] : undefined;
        if (!m || !m.hasAudio || !this.sources.has(m.id)) continue;
        const st = new ClipStreamer(this, c, fps, bus);
        this.streamers.set(c.id, st);
        st.run(this.sources);
      }
    }
  }

  stop() {
    this.playing = false;
    clearInterval(this.tickTimer);
    this.streamers.forEach((s) => s.stop());
    this.streamers.clear();
  }

  /** Pegel (dBFS, Peak) eines Analysers */
  static peakDb(a: AnalyserNode, buf: Float32Array<ArrayBuffer>): number {
    a.getFloatTimeDomainData(buf);
    let m = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = Math.abs(buf[i]);
      if (v > m) m = v;
    }
    return m <= 1e-5 ? -100 : 20 * Math.log10(m);
  }
}
