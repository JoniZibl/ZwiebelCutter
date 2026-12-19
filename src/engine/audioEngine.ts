/**
 * Echtzeit-Audio-Engine (Web Audio API). Die AudioContext-Uhr ist die zentrale
 * Zeitreferenz der Wiedergabe – das Video folgt dem Audio.
 *
 * Audio wird gestreamt dekodiert (AudioSampleSink) und mit ~2 s Vorlauf als
 * AudioBufferSourceNodes eingeplant. Es werden nie ganze Dateien dekodiert.
 */
import { AudioSampleSink, type InputAudioTrack } from 'mediabunny';
import { sourceTimeAt, clipEnd } from '../core/timelineOps';
import type { AudioFx, Clip, ID, Project, Timeline, Track } from '../core/types';
import fxWorkletUrl from './fxWorklet.ts?worker&url';
import type { MediaSources } from '../media/mediaSources';
import { ClipAudioRenderer, needsDsp } from './clipAudio';
import { flattenAudioClips } from './renderGraph';

const LOOKAHEAD_SEC = 2;
const START_DELAY = 0.06;
/** Blockgröße der DSP-Aufbereitung (Rückwärts/Tonhöhe) */
export const DSP_BLOCK_SEC = 0.5;

/** Anzeigewerte der Effektkette (aus dem AudioWorklet) */
export interface FxStats {
  comp: number;
  limiter: number;
  gateOpen: boolean;
  lufs: { m: number; s: number; i: number; peak: number } | null;
}

/** Eingang → [Effekt-Worklet] → Ausgang; ohne Worklet-Unterstützung direkt verbunden */
interface FxSlot {
  input: GainNode;
  output: AudioNode;
  node: AudioWorkletNode | null;
  fx: AudioFx | null | undefined;
  stats: FxStats | null;
}

interface TrackBus {
  slot: FxSlot;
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
    // Mono-Quellen vor dem Panner auf Stereo hochmischen (L = R) – wie im Export
    this.gain.channelCount = 2;
    this.gain.channelCountMode = 'explicit';
    this.gain.channelInterpretation = 'speakers';
    this.pan = ctx.createStereoPanner();
    this.gain.connect(this.pan).connect(bus.slot.input);
  }

  async run(sources: MediaSources) {
    const { clip, fps, engine } = this;
    const ctx = engine.ctx;
    if (!clip.mediaId || clip.freeze) return; // Standbild-Clips sind stumm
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

    if (needsDsp(clip)) return this.runDsp(track, fromSec, clipStartSec, clipEndSec, toCtx);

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

  /**
   * Rückwärts / Tonhöhenerhalt: blockweise (0,5 s) aufbereiten und lückenlos
   * hintereinander einplanen. Gleiche Blockeinteilung wie im Export.
   */
  private async runDsp(track: InputAudioTrack, fromSec: number, clipStartSec: number, clipEndSec: number, toCtx: (tl: number) => number) {
    const ctx = this.engine.ctx;
    const sr = ctx.sampleRate;
    const r = new ClipAudioRenderer(track, this.clip, this.fps, sr);
    const block = Math.round(sr * DSP_BLOCK_SEC);
    const total = Math.round((clipEndSec - clipStartSec) * sr);
    let s0 = Math.max(0, Math.floor(((fromSec - clipStartSec) * sr) / block) * block);
    try {
      while (!this.stopped && s0 < total) {
        const frames = Math.min(block, total - s0);
        const out = await r.render(s0, frames);
        if (this.stopped) break;
        const buffer = ctx.createBuffer(2, frames, sr);
        buffer.copyToChannel(out.l, 0);
        buffer.copyToChannel(out.r, 1);
        let when = toCtx(clipStartSec + s0 / sr);
        let offset = 0;
        const minWhen = Math.max(toCtx(fromSec), ctx.currentTime);
        if (when < minWhen) {
          offset = minWhen - when;
          when = minWhen;
        }
        s0 += frames;
        if (offset >= buffer.duration) continue;
        const node = ctx.createBufferSource();
        node.buffer = buffer;
        node.connect(this.gain);
        node.start(when, offset);
        this.nodes.push(node);
        node.onended = () => {
          const i = this.nodes.indexOf(node);
          if (i >= 0) this.nodes.splice(i, 1);
        };
        while (!this.stopped && when - ctx.currentTime > LOOKAHEAD_SEC) {
          await new Promise((res) => setTimeout(res, 100));
        }
      }
    } catch (e) {
      if (!this.stopped) console.warn('Audio-Aufbereitung fehlgeschlagen', e);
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
  /** Summe vor Master-Effekten */
  readonly masterSlot: FxSlot;
  private fxLoaded = false;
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
    this.masterSlot = this.slot(this.master);
    this.master.connect(this.ctx.destination);
    this.master.connect(split);
    split.connect(a1, 0);
    split.connect(a2, 1);
    this.masterAnalysers = [a1, a2];
    this.ctx.audioWorklet
      ?.addModule(fxWorkletUrl)
      .then(() => {
        this.fxLoaded = true;
        this.attachFx(this.masterSlot, true);
        for (const b of this.buses.values()) this.attachFx(b.slot, false);
      })
      .catch((e) => console.warn('Audio-Effekte nicht verfügbar', e));
  }

  private slot(output: AudioNode): FxSlot {
    const input = this.ctx.createGain();
    input.channelCount = 2;
    input.channelCountMode = 'explicit';
    input.connect(output);
    const s: FxSlot = { input, output, node: null, fx: undefined, stats: null };
    return s;
  }

  private attachFx(s: FxSlot, meter: boolean) {
    if (!this.fxLoaded || s.node) return;
    try {
      const node = new AudioWorkletNode(this.ctx, 'zc-fx', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        channelCount: 2,
        channelCountMode: 'explicit',
        channelInterpretation: 'speakers',
      });
      node.port.onmessage = (e: MessageEvent<FxStats>) => (s.stats = e.data);
      s.input.disconnect();
      s.input.connect(node).connect(s.output);
      s.node = node;
      node.port.postMessage({ type: 'params', fx: s.fx ?? null });
      if (meter) node.port.postMessage({ type: 'meter', on: true });
    } catch (e) {
      console.warn('AudioWorklet konnte nicht erstellt werden', e);
    }
  }

  private setFx(s: FxSlot, fx: AudioFx | null | undefined) {
    if (s.fx === fx) return;
    s.fx = fx;
    s.node?.port.postMessage({ type: 'params', fx: fx ?? null });
  }

  /** Anzeigewerte der Effektkette einer Spur bzw. des Masters ('master') */
  fxStats(id: ID | 'master'): FxStats | null {
    return id === 'master' ? this.masterSlot.stats : (this.buses.get(id)?.slot.stats ?? null);
  }

  /** Integrierte Lautheitsmessung des Masters neu starten */
  resetLoudness() {
    this.masterSlot.node?.port.postMessage({ type: 'resetLufs' });
  }

  /** Effekte laufen in der Vorschau (AudioWorklet geladen) */
  get fxAvailable() {
    return this.fxLoaded;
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
      gain.connect(pan).connect(this.masterSlot.input);
      pan.connect(analyser);
      b = { slot: this.slot(gain), gain, pan, analyser };
      this.buses.set(track.id, b);
      this.attachFx(b.slot, false);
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
      this.setFx(b.slot, t.fx);
    }
    this.setFx(this.masterSlot, project.masterFx);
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
    const clips = flattenAudioClips(this.project, this.tl);
    for (const t of this.tl.tracks) {
      if (t.kind !== 'audio') continue;
      const bus = this.bus(t);
      for (const c of clips) {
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

  // ---------------------------------------------------------------- Ton beim Scrubben

  private scrubBusy = false;
  private scrubNext: number | null = null;
  private scrubLast = 0;
  private scrubSinks = new WeakMap<InputAudioTrack, AudioSampleSink>();

  /**
   * Spielt beim Ziehen über die Timeline einen kurzen Tonschnipsel (~90 ms) an der
   * Position ab – wie an einem Schnittplatz. Neue Anfragen während einer laufenden
   * Dekodierung ersetzen sich (nur die letzte zählt).
   */
  scrub(project: Project, tl: Timeline, sec: number) {
    if (this.playing) return;
    this.scrubNext = sec;
    if (this.scrubBusy) return;
    void this.scrubLoop(project, tl);
  }

  private async scrubLoop(project: Project, tl: Timeline) {
    this.scrubBusy = true;
    try {
      while (this.scrubNext !== null) {
        const sec = this.scrubNext;
        this.scrubNext = null;
        const wait = 55 - (performance.now() - this.scrubLast);
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        this.scrubLast = performance.now();
        await this.scrubGrain(project, tl, sec);
      }
    } finally {
      this.scrubBusy = false;
    }
  }

  private async scrubGrain(project: Project, tl: Timeline, sec: number) {
    const ctx = this.ctx;
    if (ctx.state !== 'running') await ctx.resume().catch(() => {});
    const fps = project.settings.fps;
    const f = sec * fps;
    const solo = tl.tracks.some((t) => t.kind === 'audio' && t.solo);
    const GRAIN = 0.09;
    const jobs: Promise<void>[] = [];
    for (const c of flattenAudioClips(project, tl)) {
      if (jobs.length >= 3) break;
      if (!c.enabled || c.freeze || c.reverse || f < c.start || f >= clipEnd(c) || !c.mediaId) continue;
      const tr = tl.tracks.find((t) => t.id === c.trackId);
      if (!tr || tr.kind !== 'audio' || tr.muted || (solo && !tr.solo)) continue;
      const m = project.media[c.mediaId];
      if (!m?.hasAudio || !this.sources.has(m.id)) continue;
      jobs.push(
        (async () => {
          const track = await this.sources.audioTrack(m.id);
          if (!track) return;
          let sink = this.scrubSinks.get(track);
          if (!sink) this.scrubSinks.set(track, (sink = new AudioSampleSink(track)));
          const src = Math.max(0, sourceTimeAt(c, f, fps));
          const len = GRAIN * c.speed;
          const sr = track.sampleRate || ctx.sampleRate;
          const n = Math.max(1, Math.round(len * sr));
          const out = ctx.createBuffer(2, n, sr);
          const L = out.getChannelData(0),
            R = out.getChannelData(1);
          let got = false;
          for await (const s of sink.samples(src, src + len)) {
            const b = s.toAudioBuffer();
            const off = Math.round((s.timestamp - src) * sr);
            s.close();
            const l = b.getChannelData(0),
              r = b.numberOfChannels > 1 ? b.getChannelData(1) : l;
            for (let i = Math.max(0, -off); i < b.length && off + i < n; i++) {
              L[off + i] = l[i];
              R[off + i] = r[i];
            }
            got = true;
          }
          if (!got) return;
          const node = ctx.createBufferSource();
          node.buffer = out;
          node.playbackRate.value = c.speed;
          const g = ctx.createGain();
          const now = ctx.currentTime + 0.005;
          const v = c.props.volume;
          const dur = GRAIN;
          g.gain.setValueAtTime(0, now);
          g.gain.linearRampToValueAtTime(v, now + 0.008);
          g.gain.setValueAtTime(v, now + dur - 0.025);
          g.gain.linearRampToValueAtTime(0, now + dur);
          node.connect(g).connect(this.bus(tr).slot.input);
          node.start(now);
          node.stop(now + dur + 0.01);
        })().catch(() => {}),
      );
    }
    await Promise.all(jobs);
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
