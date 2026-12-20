/**
 * Wiedergabe-Engine der Vorschau. Komplett getrennt von React:
 * - liest Projekt/Wiedergabezustand über Store-Subscriptions
 * - rendert über den gemeinsamen FrameRenderer in ein Canvas
 * - Audio-Uhr als Zeitbasis, adaptive Vorschauqualität, FPS-Messung
 */
import { findMulticamClip, gridView } from '../core/multicam';
import { sourceTimeAt, timelineDuration } from '../core/timelineOps';
import type { Project, Timeline } from '../core/types';
import { onProxyReady } from '../media/proxies';
import { mediaSources } from '../media/registry';
import { playback, usePlaybackStore } from '../state/playbackStore';
import { getProject, useProjectStore } from '../state/projectStore';
import { ui, useUiStore } from '../state/uiStore';
import { AudioEngine } from './audioEngine';
import { createCompositor, type Compositor } from './compositor';
import { nestedPoolFor, renderFrame, StreamPool } from './frameRenderer';
import { applyProfile } from './perf';
import { clearTextCache } from './textRenderer';

const QUALITY_STEPS = [1, 0.5, 0.25, 0.125];

class PlaybackEngine {
  readonly pool = new StreamPool(mediaSources, true);
  audio: AudioEngine | null = null;
  compositor: Compositor | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private raf = 0;
  /** Fenster, dessen Bildtakt die Wiedergabe antreibt (eigenes Vorschaufenster) */
  private clockWin: Window = window;
  private rafWin: Window = window;
  private rendering = false;
  private pendingFrame: number | null = null;
  private lastRenderedFrame = -1;
  private lastRenderedRevision = -1;
  private perfStart = 0;
  private perfStartFrame = 0;
  private fpsCount = 0;
  private fpsWindowStart = 0;
  private slowWindows = 0;
  private audioResyncTimer = 0;
  masterVolume = 1;
  /** Genaue (gebrochene) Abspielposition während der Wiedergabe – für den flüssigen Playhead */
  frameF = 0;
  /** Callback nach jedem gerenderten Frame (z. B. Scopes, Overlay) */
  onRendered = new Set<() => void>();

  constructor() {
    // Projektänderungen → neu rendern, ggf. Audio neu synchronisieren
    useProjectStore.subscribe((s, prev) => {
      if (s.project === prev.project) return;
      const tl = s.project.timelines[s.project.activeTimelineId];
      const ptl = prev.project.timelines[prev.project.activeTimelineId];
      this.audio?.updateMix(s.project, tl, this.masterVolume);
      if (playback().playing && playback().rate === 1 && (tl.clips !== ptl?.clips || s.project.media !== prev.project.media)) {
        clearTimeout(this.audioResyncTimer);
        this.audioResyncTimer = window.setTimeout(() => this.restartAudio(), 120);
      }
      if (!playback().playing) this.requestRender(playback().frame, true);
    });
    usePlaybackStore.subscribe((s, prev) => {
      if (!s.playing && s.frame !== prev.frame) this.requestRender(s.frame);
    });
    useUiStore.subscribe((s, prev) => {
      if (s.previewQuality !== prev.previewQuality) {
        playback().set({ effectiveQuality: s.previewQuality });
        this.applySize();
        this.requestRender(playback().frame, true);
      }
      if (s.useProxies !== prev.useProxies) this.setProxyMode(s.useProxies);
      if (s.multicamView !== prev.multicamView) this.requestRender(playback().frame, true);
      if (s.perfProfile !== prev.perfProfile) applyProfile(s.perfProfile);
      if (s.qualView !== prev.qualView) {
        this.compositor?.setQualView(s.qualView);
        this.requestRender(playback().frame, true);
      }
      if (s.compare !== prev.compare) {
        this.compositor?.setCompare(s.compare);
        this.requestRender(playback().frame, true);
      }
    });
    mediaSources.proxyMode = ui().useProxies;
    onProxyReady(() => {
      if (mediaSources.proxyMode) this.reloadStreams();
    });
  }

  /** Proxy-Modus umschalten: Streams neu öffnen, aktuellen Frame neu rendern */
  setProxyMode(on: boolean) {
    mediaSources.proxyMode = on;
    this.reloadStreams();
  }

  /** Kennzahlen für „Leistung & Speicher“ */
  stats() {
    return { decoders: this.pool.size, nested: this.compositor ? nestedPoolFor(this.compositor).size : 0 };
  }

  /** Speicher freigeben: ungenutzte Dekoder, Zwischenbilder und Text-Caches; danach neu zeichnen */
  freeMemory() {
    this.pool.gc(new Set(), 0);
    if (this.compositor) nestedPoolFor(this.compositor).gc(0);
    clearTextCache();
    this.requestRender(playback().frame, true);
  }

  /** Alle Dekoder-Streams verwerfen (z. B. nachdem ein Proxy fertig wurde) */
  reloadStreams() {
    this.pool.disposeAll();
    this.requestRender(playback().frame, true);
  }

  private ensureAudio() {
    if (!this.audio) {
      this.audio = new AudioEngine(mediaSources);
      const p = getProject();
      this.audio.updateMix(p, p.timelines[p.activeTimelineId], this.masterVolume);
    }
    return this.audio;
  }

  private scheduleTick() {
    this.rafWin = this.clockWin.closed ? window : this.clockWin;
    this.raf = this.rafWin.requestAnimationFrame(this.tick);
  }

  private cancelTick() {
    try {
      this.rafWin.cancelAnimationFrame(this.raf);
    } catch {
      /* Fenster schon zu */
    }
  }

  /**
   * Hängt die Vorschau an ein Canvas – auch in einem anderen Fenster. Der
   * Bildtakt kommt dann von diesem Fenster, damit die Wiedergabe weiterläuft,
   * wenn das Hauptfenster verdeckt oder minimiert ist.
   */
  attach(canvas: HTMLCanvasElement) {
    const win = canvas.ownerDocument.defaultView ?? window;
    if (win !== this.clockWin) {
      const running = playback().playing;
      this.cancelTick();
      this.clockWin = win;
      if (running) this.scheduleTick();
    }
    if (this.canvas === canvas) return;
    this.compositor?.dispose();
    this.canvas = canvas;
    this.compositor = createCompositor(canvas);
    this.compositor.setCompare(ui().compare);
    this.compositor.setQualView(ui().qualView);
    playback().set({ effectiveQuality: ui().previewQuality });
    this.applySize();
    this.requestRender(playback().frame, true);
  }

  detach(canvas: HTMLCanvasElement) {
    if (this.canvas !== canvas) return;
    try {
      this.compositor?.dispose();
    } catch {
      /* Fenster samt GL-Kontext schon weg */
    }
    this.compositor = null;
    this.canvas = null;
    if (this.clockWin !== window) {
      this.cancelTick();
      this.clockWin = window;
      if (playback().playing) this.scheduleTick();
    }
  }

  applySize() {
    if (!this.compositor) return;
    const { width, height } = getProject().settings;
    const q = playback().effectiveQuality;
    this.compositor.resize(Math.max(2, Math.round(width * q)), Math.max(2, Math.round(height * q)));
  }

  private get tl(): Timeline {
    const p = getProject();
    return p.timelines[p.activeTimelineId];
  }

  /** Ende der Wiedergabe (Out-Punkt oder Timeline-Ende) */
  private endFrame(): number {
    const tl = this.tl;
    return tl.outPoint ?? Math.max(1, timelineDuration(tl));
  }

  requestRender(frame: number, force = false) {
    if (!force && frame === this.lastRenderedFrame && this.lastRenderedRevision === useProjectStore.getState().revision) return;
    this.pendingFrame = frame;
    if (!this.rendering) void this.renderLoop();
  }

  private async renderLoop() {
    this.rendering = true;
    try {
      while (this.pendingFrame !== null && this.compositor) {
        const f = this.pendingFrame;
        this.pendingFrame = null;
        const p: Project = getProject();
        const rev = useProjectStore.getState().revision;
        try {
          const tl = p.timelines[p.activeTimelineId];
          // Mehrkamera-Raster: alle Winkel des Clips unter der Abspielposition nebeneinander
          const mc = ui().multicamView ? findMulticamClip(p, tl, f, ui().selection) : null;
          const ntl = mc?.timelineId ? p.timelines[mc.timelineId] : undefined;
          if (mc && ntl) await renderFrame(this.compositor, p, gridView(ntl, p.settings.width, p.settings.height), sourceTimeAt(mc, f, p.settings.fps) * p.settings.fps, this.pool, mediaSources);
          else await renderFrame(this.compositor, p, tl, f, this.pool, mediaSources);
        } catch (e) {
          console.warn('Renderfehler', e);
        }
        this.lastRenderedFrame = f;
        this.lastRenderedRevision = rev;
        this.fpsCount++;
        this.onRendered.forEach((cb) => cb());
      }
    } finally {
      this.rendering = false;
    }
  }

  // ---------------------------------------------------------------- Transport

  async play(rate = 1) {
    const pb = playback();
    const fps = getProject().settings.fps;
    let frame = pb.frame;
    const end = this.endFrame();
    if (rate > 0 && frame >= end - 1) frame = this.tl.inPoint ?? 0;
    if (pb.playing) this.stopInternal();
    pb.set({ playing: true, rate, frame });
    this.perfStart = performance.now();
    this.perfStartFrame = frame;
    this.fpsCount = 0;
    this.fpsWindowStart = performance.now();
    this.slowWindows = 0;
    if (rate === 1) {
      const audio = this.ensureAudio();
      const p = getProject();
      await audio.start(p, p.timelines[p.activeTimelineId], frame / fps);
    }
    this.cancelTick();
    this.scheduleTick();
  }

  private restartAudio() {
    const pb = playback();
    if (!pb.playing || pb.rate !== 1 || !this.audio) return;
    const p = getProject();
    const t = this.audio.now();
    void this.audio.start(p, p.timelines[p.activeTimelineId], t);
  }

  private tick = () => {
    const pb = playback();
    if (!pb.playing) return;
    const fps = getProject().settings.fps;
    let frameF: number;
    if (pb.rate === 1 && this.audio?.playing) frameF = this.audio.now() * fps;
    else frameF = this.perfStartFrame + ((performance.now() - this.perfStart) / 1000) * fps * pb.rate;
    const end = this.endFrame();
    if (pb.rate > 0 && frameF >= end) {
      this.pause();
      pb.set({ frame: Math.max(0, end - 1) });
      return;
    }
    if (pb.rate < 0 && frameF <= 0) {
      this.pause();
      pb.set({ frame: 0 });
      return;
    }
    this.frameF = frameF;
    const frame = Math.floor(frameF);
    if (frame !== pb.frame) pb.set({ frame });
    // Render nur, wenn der vorige fertig ist (sonst Frame verwerfen = adaptive Wiedergabe)
    if (!this.rendering) this.requestRender(frame);
    else pb.set({ droppedFrames: pb.droppedFrames + 1 });
    this.measure(fps);
    this.scheduleTick();
  };

  private measure(fps: number) {
    const now = performance.now();
    const dt = now - this.fpsWindowStart;
    if (dt < 1000) return;
    const measured = (this.fpsCount * 1000) / dt;
    this.fpsCount = 0;
    this.fpsWindowStart = now;
    playback().set({ measuredFps: Math.round(measured * 10) / 10 });
    // Auto-Qualität: bei anhaltend zu niedriger FPS Auflösung reduzieren
    if (ui().autoQuality && playback().rate === 1) {
      const target = Math.min(fps, 60) * 0.85;
      if (measured < target) this.slowWindows++;
      else this.slowWindows = 0;
      if (this.slowWindows >= 2) {
        const q = playback().effectiveQuality;
        const idx = QUALITY_STEPS.indexOf(q);
        if (idx >= 0 && idx < QUALITY_STEPS.length - 1) {
          playback().set({ effectiveQuality: QUALITY_STEPS[idx + 1] });
          this.applySize();
        }
        this.slowWindows = 0;
      }
    }
  }

  private stopInternal() {
    this.cancelTick();
    this.audio?.stop();
  }

  pause() {
    this.stopInternal();
    playback().set({ playing: false, rate: 0 });
    // nach der Wiedergabe wieder in gewählter Qualität rendern
    if (playback().effectiveQuality !== ui().previewQuality) {
      playback().set({ effectiveQuality: ui().previewQuality });
      this.applySize();
    }
    this.requestRender(playback().frame, true);
  }

  togglePlay() {
    if (playback().playing) this.pause();
    else void this.play(1);
  }

  /** J/K/L-Shuttle */
  shuttle(dir: 1 | -1) {
    const pb = playback();
    let rate: number;
    if (!pb.playing || Math.sign(pb.rate) !== dir) rate = dir;
    else rate = Math.max(-8, Math.min(8, pb.rate * 2));
    void this.play(rate);
  }

  seek(frame: number) {
    const f = Math.max(0, Math.round(frame));
    const pb = playback();
    if (pb.playing) {
      pb.set({ frame: f });
      void this.play(pb.rate);
    } else pb.set({ frame: f });
  }

  step(delta: number) {
    if (playback().playing) this.pause();
    this.seek(playback().frame + delta);
  }

  setMasterVolume(v: number) {
    this.masterVolume = v;
    const p = getProject();
    this.audio?.updateMix(p, p.timelines[p.activeTimelineId], v);
  }

  /** Ton beim Scrubben: kurzer Schnipsel an der Position (nur im Stillstand) */
  scrubAudio(frame: number) {
    if (playback().playing || !ui().scrubAudio || this.masterVolume <= 0) return;
    const p = getProject();
    this.ensureAudio().scrub(p, p.timelines[p.activeTimelineId], frame / p.settings.fps);
  }

  get audioEngine() {
    return this.ensureAudio();
  }

  /** Rendert das aktuelle Bild neu und kopiert es synchron im Render-Callback (WebGL-Puffer ist danach evtl. leer) */
  grab(target: OffscreenCanvas | HTMLCanvasElement): Promise<boolean> {
    return new Promise((res) => {
      const cb = () => {
        clearTimeout(to);
        this.onRendered.delete(cb);
        res(this.snapshot(target));
      };
      const to = setTimeout(() => (this.onRendered.delete(cb), res(false)), 3000);
      this.onRendered.add(cb);
      this.requestRender(playback().frame, true);
    });
  }

  /** Liest das aktuell gerenderte Bild in ein kleines Canvas (z. B. für Scopes) */
  snapshot(target: OffscreenCanvas | HTMLCanvasElement) {
    if (!this.canvas) return false;
    const ctx = target.getContext('2d') as CanvasRenderingContext2D | null;
    if (!ctx) return false;
    ctx.drawImage(this.canvas, 0, 0, target.width, target.height);
    return true;
  }
}

export const engine = new PlaybackEngine();
