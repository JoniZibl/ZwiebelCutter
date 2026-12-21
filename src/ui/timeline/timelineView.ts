/**
 * Canvas-Timeline: Zeichnen + Interaktion, komplett außerhalb von React.
 * - Es werden nur sichtbare Clips gezeichnet (Virtualisierung per binärer Suche je Spur)
 * - Drag-Vorgänge berechnen eine Vorschau-Timeline über reine Funktionen
 *   (timelineOps) und committen beim Loslassen einen einzigen Undo-Schritt
 */
import { openCompound } from '../../state/compound';
import { feelCut, haptic, onCut } from '../feel';
import { appendTrack, clipEnd, expandSelection, findSnap, magneticMoveClips, moveClips, rollEdit, slideClip, slipClip, snapPoints, sourceTimeAt, trimClips, bladeAt } from '../../core/timelineOps';
import type { Clip, ID, Project, Timeline, Track } from '../../core/types';
import { engine } from '../../engine/playbackEngine';
import { clipsByTrack, findClipAt } from '../../engine/renderGraph';
import { t } from '../../i18n';
import { mediaSources } from '../../media/registry';
import { sound } from '../sounds';
import { getThumbs, onThumbs, requestThumbs, thumbAt } from '../../media/thumbnails';
import { getWaveform, onWaveform, PEAKS_PER_SEC, requestWaveform } from '../../media/waveform';
import { entriesFromDataTransfer, importFiles, insertMedia, mediaLookup } from '../../state/actions';
import { useMediaRuntime } from '../../state/mediaStore';
import { playback, usePlaybackStore } from '../../state/playbackStore';
import { getProject, useProjectStore } from '../../state/projectStore';
import { ui, useUiStore } from '../../state/uiStore';
import { useCollabStore } from '../../state/collabStore';
import { applyEffect, applyTransition } from '../../state/fxLibrary';
import { onUiScale, uiScale } from '../scale';

export const RULER_H = 30;
const SEP_H = 6;
const EDGE_PX = 6;
const SNAP_PX = 8;

/** Kurze Lineal-Beschriftung: 0:05, 1:30, 1:02:00 – Frames nur, wenn das Raster feiner als 1 s ist */
function rulerLabel(f: number, fps: number, major: number) {
  const fi = Math.round(fps);
  const sec = Math.floor(f / fi);
  const ff = f % fi;
  const h = Math.floor(sec / 3600),
    m = Math.floor((sec % 3600) / 60),
    s = sec % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  const base = h ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`;
  return major < fi ? `${base}:${p(ff)}` : base;
}

/** Farben kommen aus den CSS-Variablen des aktiven Themas (index.css). */
function readColors() {
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string, fb: string) => cs.getPropertyValue(n).trim() || fb;
  const accent = v('--zc-accent', '#b8468a');
  return {
    bg: v('--zc-bg1', '#18131d'),
    rowA: v('--zc-row-a', '#1b1521'),
    rowB: v('--zc-row-b', '#18131d'),
    line: v('--zc-grid', '#261f2d'),
    ruler: v('--zc-bg1', '#18131d'),
    sep: v('--zc-bg0', '#110d14'),
    tick: v('--zc-tick', '#4a3e55'),
    tickText: v('--zc-tick-text', '#92869d'),
    video: v('--zc-clip-video', '#654a89'),
    videoSel: v('--zc-clip-video-sel', '#8a66b8'),
    audio: v('--zc-clip-audio', '#3b6a55'),
    audioSel: v('--zc-clip-audio-sel', '#4f8a6e'),
    text: v('--zc-clip-text', '#8e6a2b'),
    textSel: v('--zc-clip-text-sel', '#b58b3d'),
    solid: v('--zc-clip-shape', '#684c62'),
    solidSel: v('--zc-clip-shape-sel', '#8a6882'),
    compound: v('--zc-clip-compound', '#8a4f35'),
    compoundSel: v('--zc-clip-compound-sel', '#b36848'),
    compoundA: v('--zc-clip-compound', '#8a4f35'),
    border: 'rgba(0,0,0,0.35)',
    selBorder: '#ffffff',
    playhead: v('--zc-playhead', '#ecb655'),
    snap: v('--zc-snap', '#ffd98a'),
    keyframe: v('--zc-gold', '#ecb655'),
    missing: '#7a2f3a',
    accent,
    accenthiOr: v('--zc-accenthi', '#e588be'),
    accentA: (a: number) => `color-mix(in srgb, ${accent} ${Math.round(a * 100)}%, transparent)`,
  };
}
let C = readColors();


type DragState =
  | { kind: 'scrub' }
  | { kind: 'move'; tl0: Timeline; id: ID; ids: ID[]; x0: number; y0: number; trackIdx0: number; trackKind: Track['kind']; copy: boolean; started: boolean; tlx?: Timeline | null; newId?: ID | null }
  | { kind: 'trim'; tl0: Timeline; ids: ID[]; edge: 'left' | 'right'; x0: number; ripple: boolean; edgeFrame: number }
  | { kind: 'roll'; tl0: Timeline; left: ID; right: ID; x0: number; edgeFrame: number }
  | { kind: 'slip'; tl0: Timeline; id: ID; x0: number }
  | { kind: 'slide'; tl0: Timeline; id: ID; x0: number }
  | { kind: 'marquee'; x0: number; y0: number; x1: number; y1: number; additive: boolean; base: ID[] }
  | { kind: 'pan'; x0: number; y0: number; sx: number; sy: number };

export interface RowLayout {
  track: Track;
  y: number; // Inhaltskoordinate (ohne Scroll)
  h: number;
}

/** Aktive Timeline-Ansicht (für Live-Cursor der Mitarbeiter) */
export let activeTimelineView: TimelineView | null = null;

export class TimelineView {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  w = 0;
  h = 0;
  dpr = 1;
  /** Oberflächenfaktor (Designpixel → CSS-Pixel) */
  k = 1;
  cssW = 0;
  cssH = 0;
  scrollX = 0;
  scrollY = 0;
  private trackCount = 0;
  private raf = 0;
  private preview: Timeline | null = null;
  private _drag: DragState | null = null;
  private get drag() {
    return this._drag;
  }
  private set drag(d: DragState | null) {
    const changed = !d !== !this._drag;
    this._drag = d;
    if (changed) this.onLayout();
  }
  /** Läuft gerade eine Zieh-Geste? (Minileiste ausblenden) */
  get dragging() {
    return !!this._drag && this._drag.kind !== 'scrub';
  }
  private snapLine: number | null = null;
  private hover: { x: number; y: number } | null = null;
  private altDown = false;
  private dropGhost: { frame: number; trackId: ID; len: number; newKind?: Track['kind'] } | null = null;
  private unsubs: (() => void)[] = [];
  /** Touch-Bedienung erkannt (größere Griffe) */
  touchUi = false;
  private touches = new Map<number, { x: number; y: number }>();
  private gesture:
    | { kind: 'pending'; id: number; x0: number; y0: number; cx: number; cy: number; sx: number; sy: number; timer: number; clip: ID | null }
    | { kind: 'pan'; id: number; x0: number; y0: number; sx: number; sy: number; vx: number; t: number; lx: number }
    | { kind: 'hold'; id: number; x0: number; y0: number; cx: number; cy: number; clip: ID; moved: boolean }
    | { kind: 'pinch'; d0: number; zoom0: number; frame: number; mid0: number; sy0: number; midY0: number }
    | { kind: 'native'; id: number }
    | null = null;
  private inertia = 0;
  /** Weiches Zoomen/Scrollen: Zielwerte, denen die Ansicht pro Bild nachgleitet */
  private ease: { zoom: number | null; anchorF: number; anchorX: number; sx: number | null; k: number } | null = null;
  private easeRaf = 0;
  /** Einblenden neuer Vorschaubilder/Wellenformen */
  private appear = new WeakMap<object, number>();
  private appearing = false;
  /** Neue Clips leuchten kurz auf (zeigt, wo etwas passiert ist) */
  private flash = new Map<ID, number>();
  private knownClips: { tl: string; clips: Timeline['clips'] } | null = null;
  /** Einrast-Impuls: Zeitpunkt des letzten Einrastens */
  private snapPulse = 0;
  /** Laufende Schnitt-Animationen (Lichtschnitt an der Schnittstelle) */
  private cuts: { frame: number; t0: number }[] = [];
  /** Gleiten: zuletzt gezeichnete Position je Clip + laufende Animationen */
  private glide = new Map<ID, { start: number; y: number; trackId: ID; toStart: number; toY: number; fromStart: number; fromY: number; t0: number }>();
  private glideTl = '';
  private reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** Überfliegen: Frame unter der Maus (Vorschau folgt, Playhead bleibt) */
  skimFrame: number | null = null;
  onContextMenu: (x: number, y: number, clipId: ID | null) => void = () => {};
  onLayout: () => void = () => {};
  onCursor: (c: string) => void = () => {};

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    activeTimelineView = this;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    {
      const p = getProject();
      const tl0 = p.timelines[p.activeTimelineId];
      if (tl0) this.knownClips = { tl: tl0.id, clips: tl0.clips };
    }
    const redraw = () => this.invalidate();
    this.unsubs.push(
      onUiScale(() => this.resize(this.cssW, this.cssH)),
      useUiStore.subscribe((st, prev) => {
        if (st.theme !== prev.theme) {
          C = readColors();
          this.invalidate();
        }
      }),
      useProjectStore.subscribe(() => {
        this.detectNewClips();
        // Kamen Spuren hinzu, bleibt die Hauptspur (V1) samt erster Tonspur sichtbar
        const n = this.tl.tracks.length;
        if (n > this.trackCount && this.trackCount > 0) this.keepMainVisible();
        this.trackCount = n;
        redraw();
      }),
      useUiStore.subscribe(redraw),
      usePlaybackStore.subscribe((s, p) => {
        if (s.frame !== p.frame) {
          this.followPlayhead(s.frame);
          this.invalidate();
        }
      }),
      useMediaRuntime.subscribe(redraw),
      // Auswahl und Playhead der Mitarbeiter (nur neu zeichnen, wenn sich dafür etwas ändert)
      useCollabStore.subscribe((st, prev) => {
        if (st.peers === prev.peers) return;
        const sig = (ps: typeof st.peers) => Object.values(ps).map((x) => `${x.tl}|${x.frame}|${x.color}|${x.name}|${x.sel.join(',')}`).join(';');
        if (sig(st.peers) !== sig(prev.peers)) redraw();
      }),
      onThumbs(redraw),
      onWaveform(redraw),
      onCut((f) => {
        this.cuts.push({ frame: f, t0: performance.now() });
        this.invalidate();
      }),
    );
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('pointerleave', () => {
      this.hover = null;
      this.skim(null);
      this.invalidate();
    });
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('dblclick', this.onDblClick);
    canvas.addEventListener('dragover', this.onDragOver);
    canvas.addEventListener('dragleave', () => {
      this.dropGhost = null;
      this.invalidate();
    });
    canvas.addEventListener('drop', this.onDrop);
  }

  dispose() {
    if (activeTimelineView === this) activeTimelineView = null;
    this.unsubs.forEach((u) => u());
    cancelAnimationFrame(this.raf);
  }

  // ------------------------------------------------------------------ Geometrie

  get zoom() {
    return ui().zoom;
  }
  get project(): Project {
    return getProject();
  }
  get tl(): Timeline {
    const p = this.project;
    return this.preview ?? p.timelines[p.activeTimelineId];
  }
  frameToX(f: number) {
    return f * this.zoom - this.scrollX;
  }
  xToFrame(x: number) {
    return (x + this.scrollX) / this.zoom;
  }

  /** Bildschirmpunkt → Timeline-Position (Bild, Spur, Höhe in der Spur 0..1); null außerhalb der Spuren */
  clientToTimeline(cx: number, cy: number): { frame: number; trackId: string; fy: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    const x = (cx - rect.left) / this.k,
      y = (cy - rect.top) / this.k;
    if (x < 0 || x > this.w || y < 0 || y > this.h) return null;
    const r = this.rowAt(y);
    if (!r) return null;
    return { frame: this.xToFrame(x), trackId: r.track.id, fy: (y + this.scrollY - r.y) / r.h };
  }

  /** Timeline-Position → Bildschirmpunkt (null, wenn die Spur fehlt oder nicht sichtbar ist) */
  timelineToClient(frame: number, trackId: string, fy: number): { x: number; y: number } | null {
    const r = this.layout().find((row) => row.track.id === trackId);
    if (!r) return null;
    const x = this.frameToX(frame),
      y = r.y - this.scrollY + fy * r.h;
    if (x < 0 || x > this.w || y < RULER_H || y > this.h) return null;
    const rect = this.canvas.getBoundingClientRect();
    return { x: rect.left + x * this.k, y: rect.top + y * this.k };
  }

  /** Spurlayout: Videospuren (oberste zuerst), Trenner, Audiospuren */
  layout(tl: Timeline = this.tl): RowLayout[] {
    const rows: RowLayout[] = [];
    let y = RULER_H;
    const vids = tl.tracks.filter((t) => t.kind === 'video').reverse();
    for (const tr of vids) {
      rows.push({ track: tr, y, h: tr.height });
      y += tr.height;
    }
    y += SEP_H;
    for (const tr of tl.tracks.filter((t) => t.kind === 'audio')) {
      rows.push({ track: tr, y, h: tr.height });
      y += tr.height;
    }
    return rows;
  }

  contentHeight() {
    const rows = this.layout();
    const last = rows[rows.length - 1];
    return last ? last.y + last.h + 40 : RULER_H;
  }

  contentWidth() {
    let end = 0;
    for (const id in this.tl.clips) end = Math.max(end, clipEnd(this.tl.clips[id]));
    return Math.max(end * this.zoom + this.w * 0.75, this.w * 1.5);
  }

  rowAt(y: number): RowLayout | null {
    return this.rowAtIn(y, this.tl);
  }

  rowAtIn(y: number, tl: Timeline): RowLayout | null {
    const cy = y + this.scrollY;
    if (y < RULER_H) return null;
    for (const r of this.layout(tl)) if (cy >= r.y && cy < r.y + r.h) return r;
    return null;
  }

  /** Bereich für eine neue Spur: über der obersten Videospur (Lineal) bzw. unter der untersten Audiospur */
  newTrackZone(y: number, tl: Timeline = this.tl): Track['kind'] | null {
    // oben erst, wenn ganz nach oben gescrollt ist (vorher scrollt das Ziehen dorthin)
    if (y < RULER_H) return this.scrollY <= 0 ? 'video' : null;
    const rows = this.layout(tl);
    const last = rows[rows.length - 1];
    return last && y + this.scrollY >= last.y + last.h ? 'audio' : null;
  }

  clipAtPoint(x: number, y: number): { clip: Clip; row: RowLayout } | null {
    const row = this.rowAt(y);
    if (!row) return null;
    const list = clipsByTrack(this.tl).get(row.track.id) ?? [];
    const f = this.xToFrame(x);
    const i = findClipAt(list, Math.floor(f));
    return i >= 0 ? { clip: list[i], row } : null;
  }

  /** w/h in CSS-Pixeln; intern wird in Designpixeln gerechnet (÷ Oberflächenfaktor) */
  resize(w: number, h: number) {
    this.dpr = window.devicePixelRatio || 1;
    this.k = uiScale();
    this.cssW = w;
    this.cssH = h;
    this.w = w / this.k;
    this.h = h / this.k;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.clampScroll();
    this.invalidate();
  }

  /** Scrollt so, dass V1 und die erste Tonspur unten im Bild sind */
  keepMainVisible() {
    const rows = this.layout();
    const v1 = this.tl.tracks.find((t) => t.kind === 'video' && !t.subtitle);
    const a1 = this.tl.tracks.find((t) => t.kind === 'audio');
    const r = rows.find((x) => x.track === a1) ?? rows.find((x) => x.track === v1);
    if (!r) return;
    const bottom = r.y + r.h + 4;
    if (bottom > this.scrollY + this.h) {
      this.scrollY = bottom - this.h;
      this.clampScroll();
      this.onLayout();
    }
  }

  clampScroll() {
    this.scrollX = Math.max(0, Math.min(this.scrollX, Math.max(0, this.contentWidth() - this.w)));
    this.scrollY = Math.max(0, Math.min(this.scrollY, Math.max(0, this.contentHeight() - this.h)));
  }

  /** Zielzoom (während einer Zoom-Animation der Endwert) */
  get zoomTarget() {
    return this.ease?.zoom ?? this.zoom;
  }

  /** Zoomt weich (gleitend) auf z; Anker bleibt unter dem Mauszeiger */
  zoomTo(z: number, anchorX = this.w / 2, k = 0.45) {
    const nz = Math.max(0.02, Math.min(60, z));
    if (this.reduceMotion) return this.setZoom(nz, anchorX);
    const cur = this.ease;
    const anchorF = cur?.zoom != null && Math.abs(cur.anchorX - anchorX) < 2 ? cur.anchorF : this.xToFrame(anchorX);
    this.ease = { zoom: nz, anchorF, anchorX, sx: null, k };
    this.runEase();
  }

  /** Scrollt weich um dx (Mausrad mit Rasten) */
  scrollBy(dx: number) {
    if (this.reduceMotion) {
      this.scrollX += dx;
      this.clampScroll();
      this.onLayout();
      return this.invalidate();
    }
    const base = this.ease?.sx ?? this.scrollX;
    const max = Math.max(0, this.contentWidth() - this.w);
    this.ease = { zoom: null, anchorF: 0, anchorX: 0, ...this.ease, sx: Math.max(0, Math.min(max, base + dx)), k: 0.4 };
    this.runEase();
  }

  /** Scrollt weich zu x (z. B. Seitenwechsel beim Abspielen) */
  scrollToX(x: number, k = 0.16) {
    const max = Math.max(0, this.contentWidth() - this.w);
    const sx = Math.max(0, Math.min(max, x));
    if (this.reduceMotion) {
      this.scrollX = sx;
      this.onLayout();
      return this.invalidate();
    }
    this.ease = { zoom: null, anchorF: 0, anchorX: 0, ...this.ease, sx, k };
    this.runEase();
  }

  stopEase() {
    this.ease = null;
    cancelAnimationFrame(this.easeRaf);
    this.easeRaf = 0;
  }

  private runEase() {
    if (this.easeRaf) return;
    let last = performance.now();
    const step = () => {
      this.easeRaf = 0;
      const e = this.ease;
      if (!e) return;
      const now = performance.now();
      // bildratenunabhängig: Faktor auf 60 Hz normiert
      const k = 1 - Math.pow(1 - e.k, Math.min(4, (now - last) / 16.7));
      last = now;
      let done = true;
      if (e.zoom != null) {
        const cz = this.zoom;
        const lz = Math.log(cz) + (Math.log(e.zoom) - Math.log(cz)) * k;
        let nz = Math.exp(lz);
        if (Math.abs(nz / e.zoom - 1) < 0.002) nz = e.zoom;
        else done = false;
        ui().set({ zoom: nz });
        this.scrollX = e.anchorF * nz - e.anchorX;
        if (nz === e.zoom) e.zoom = null;
      }
      if (e.sx != null) {
        const d = e.sx - this.scrollX;
        if (Math.abs(d) < 0.5) {
          this.scrollX = e.sx;
          e.sx = null;
        } else {
          this.scrollX += d * k;
          done = false;
        }
      }
      this.clampScroll();
      this.onLayout();
      this.invalidate();
      if (done) this.ease = null;
      else this.easeRaf = requestAnimationFrame(step);
    };
    this.easeRaf = requestAnimationFrame(step);
  }

  setZoom(z: number, anchorX = this.w / 2) {
    this.stopEase();
    const f = this.xToFrame(anchorX);
    const nz = Math.max(0.02, Math.min(60, z));
    ui().set({ zoom: nz });
    this.scrollX = f * nz - anchorX;
    this.clampScroll();
    this.onLayout();
    this.invalidate();
  }

  fit() {
    let end = 0;
    for (const id in this.tl.clips) end = Math.max(end, clipEnd(this.tl.clips[id]));
    if (end <= 0) end = this.project.settings.fps * 60;
    const z = Math.max(0.02, (this.w - 40) / end);
    if (this.reduceMotion || !this.w) {
      this.stopEase();
      ui().set({ zoom: z });
      this.scrollX = 0;
      this.onLayout();
      return this.invalidate();
    }
    // Anker so wählen, dass am Ende Bild 0 links steht
    this.ease = { zoom: z, anchorF: 0, anchorX: 0, sx: null, k: 0.35 };
    this.runEase();
  }

  private followPlayhead(frame: number) {
    if (!playback().playing || this.drag) return;
    if (this.ease?.zoom != null) return;
    const x = this.frameToX(frame);
    const target = this.ease?.sx;
    if (target != null) return; // Seitenwechsel läuft schon
    if (x > this.w - 40 || x < 0) this.scrollToX(frame * this.zoom - 40);
  }

  /** Rechteck eines Clips in Designpixeln relativ zur Canvas (für die Minileiste) */
  clipRect(id: ID): { x: number; y: number; w: number; h: number } | null {
    const c = this.tl.clips[id];
    if (!c) return null;
    const r = this.layout().find((row) => row.track.id === c.trackId);
    if (!r) return null;
    const x = this.frameToX(c.start);
    return { x, y: r.y - this.scrollY, w: c.duration * this.zoom, h: r.h };
  }

  /** Überfliegen: Vorschau zeigt das Bild unter der Maus, ohne den Playhead zu bewegen */
  private skim(x: number | null) {
    const on = x !== null && ui().skimming && !playback().playing && !this.drag && ui().tool !== 'blade';
    const f = on ? Math.max(0, Math.round(this.xToFrame(x!))) : null;
    if (f === this.skimFrame) return;
    const was = this.skimFrame;
    this.skimFrame = f;
    if (f !== null) engine.requestRender(f, true);
    else if (was !== null) engine.requestRender(playback().frame, true);
    this.invalidate();
  }

  invalidate() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.draw();
    });
  }

  // ------------------------------------------------------------------ Zeichnen

  private draw() {
    const { ctx, w, h, dpr } = this;
    const tl = this.tl;
    const p = this.project;
    const fps = p.settings.fps;
    const zoom = this.zoom;
    const sel = new Set(ui().selection);
    ctx.setTransform(dpr * this.k, 0, 0, dpr * this.k, 0, 0);
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, w, h);
    const rows = this.layout(tl);
    const byTrack = clipsByTrack(tl);
    const f0 = Math.max(0, Math.floor(this.xToFrame(0)));
    const f1 = Math.ceil(this.xToFrame(w));

    // Spurhintergründe
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, RULER_H, w, h - RULER_H);
    ctx.clip();
    rows.forEach((r, i) => {
      const y = r.y - this.scrollY;
      if (y > h || y + r.h < RULER_H) return;
      ctx.fillStyle = i % 2 ? C.rowB : C.rowA;
      ctx.fillRect(0, y, w, r.h);
      ctx.fillStyle = C.line;
      ctx.fillRect(0, y + r.h - 1, w, 1);
      if (r.track.locked) {
        ctx.fillStyle = 'rgba(255,255,255,0.025)';
        for (let x = -((this.scrollX) % 12); x < w; x += 12) ctx.fillRect(x, y, 6, r.h - 1);
      }
    });
    // Trenner Video/Audio
    const firstAudio = rows.find((r) => r.track.kind === 'audio');
    if (firstAudio) {
      ctx.fillStyle = C.sep;
      ctx.fillRect(0, firstAudio.y - SEP_H - this.scrollY, w, SEP_H);
    }
    // In/Out-Bereich
    if (tl.inPoint != null || tl.outPoint != null) {
      const a = this.frameToX(tl.inPoint ?? 0);
      const b = tl.outPoint != null ? this.frameToX(tl.outPoint) : w;
      ctx.fillStyle = C.accentA(0.1);
      ctx.fillRect(a, RULER_H, b - a, h);
    }

    // Clips (nur sichtbare) – Positionsänderungen gleiten statt zu springen
    const now = performance.now();
    const tlKey = p.activeTimelineId;
    if (tlKey !== this.glideTl) (this.glide.clear(), (this.glideTl = tlKey));
    // Clips, die gerade der Maus folgen (oder getrimmt werden), gleiten nicht
    const still = new Set<ID>();
    const dd = this.drag;
    if (dd && dd.kind !== 'move' && dd.kind !== 'marquee' && dd.kind !== 'pan' && dd.kind !== 'scrub') for (const id in tl.clips) still.add(id);
    else if (dd?.kind === 'move' && dd.started) {
      for (const id of expandSelection(dd.tl0, dd.ids, ui().linkedSelection)) still.add(id);
      for (const id in tl.clips) if (!dd.tl0.clips[id]) still.add(id); // Kopien / geteilte Teile
    }
    const nextGlide: typeof this.glide = new Map();
    ctx.font = '650 11.5px "Bricolage Grotesque Variable", "Figtree Variable", system-ui, sans-serif';
    ctx.textBaseline = 'top';
    for (const r of rows) {
      const y = r.y - this.scrollY;
      if (y > h || y + r.h < RULER_H) continue;
      const list = byTrack.get(r.track.id) ?? [];
      // erste sichtbare Position per binärer Suche
      let lo = 0,
        hi = list.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (clipEnd(list[mid]) < f0) lo = mid + 1;
        else hi = mid;
      }
      for (let i = lo; i < list.length; i++) {
        const c = list[i];
        if (c.start > f1) break;
        const g = this.glideClip(c, r, now, still, nextGlide);
        if (g) this.drawClip(g.c, r, g.y, sel.has(c.id), fps, zoom);
        else this.drawClip(c, r, y, sel.has(c.id), fps, zoom);
      }
      if (r.track.muted) {
        ctx.fillStyle = 'rgba(10,10,12,0.45)';
        ctx.fillRect(0, y, w, r.h - 1);
      }
    }
    this.glide = nextGlide;
    this.drawRemoteSelections(rows);
    // Drop-Vorschau
    if (this.dropGhost?.newKind) {
      // neue Spur: gestrichelter Rahmen über der obersten Video- bzw. unter der untersten Audiospur
      const g = this.dropGhost;
      const last = rows[rows.length - 1];
      const top = g.newKind === 'video' ? 2 : last.y + last.h - this.scrollY + 2;
      const h = g.newKind === 'video' ? RULER_H - 4 : 36;
      const x = this.frameToX(g.frame);
      ctx.save();
      ctx.fillStyle = C.accentA(0.3);
      ctx.strokeStyle = C.accent;
      ctx.setLineDash([5, 4]);
      ctx.fillRect(x, top, g.len * zoom, h);
      ctx.strokeRect(x + 0.5, top + 0.5, g.len * zoom - 1, h - 1);
      ctx.setLineDash([]);
      ctx.fillStyle = C.accent;
      ctx.font = '650 11.5px "Bricolage Grotesque Variable", "Figtree Variable", system-ui, sans-serif';
      ctx.fillText(t(g.newKind === 'video' ? 'track.newVideoHere' : 'track.newAudioHere'), Math.max(6, x + 6), top + h / 2 + 4);
      ctx.restore();
    } else if (this.dropGhost) {
      const r = rows.find((x) => x.track.id === this.dropGhost!.trackId);
      if (r) {
        const x = this.frameToX(this.dropGhost.frame);
        ctx.fillStyle = C.accentA(0.35);
        ctx.strokeStyle = C.accent;
        ctx.fillRect(x, r.y - this.scrollY + 1, this.dropGhost.len * zoom, r.h - 3);
        ctx.strokeRect(x + 0.5, r.y - this.scrollY + 1.5, this.dropGhost.len * zoom - 1, r.h - 4);
      }
    }
    // Marquee
    if (this.drag?.kind === 'marquee') {
      const d = this.drag;
      ctx.fillStyle = C.accentA(0.12);
      ctx.strokeStyle = C.accentA(0.8);
      const x = Math.min(d.x0, d.x1),
        yy = Math.min(d.y0, d.y1);
      ctx.fillRect(x, yy, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
      ctx.strokeRect(x + 0.5, yy + 0.5, Math.abs(d.x1 - d.x0), Math.abs(d.y1 - d.y0));
    }
    // Kante, die man gleich greift, hervorheben (an Fugen sieht man so, welcher Clip gemeint ist)
    if (!this.drag && this.hover && this.hover.y > RULER_H && ui().tool !== 'blade' && !this.touchUi) {
      const eh = this.edgeHit(this.hover.x, this.hover.y);
      const r = eh && rows.find((row) => row.track.id === eh.clip.trackId);
      if (eh && r) {
        const ex = this.frameToX(eh.edge === 'left' ? eh.clip.start : clipEnd(eh.clip));
        const roll = !!eh.neighbor && this.altDown;
        ctx.fillStyle = C.accent;
        const top = r.y - this.scrollY + 2;
        if (roll) ctx.fillRect(Math.round(ex) - 2, top, 4, r.h - 5);
        else ctx.fillRect(eh.edge === 'left' ? Math.round(ex) : Math.round(ex) - 4, top, 4, r.h - 5);
      }
    }
    // Blade-Hover
    if (ui().tool === 'blade' && this.hover && this.hover.y > RULER_H && !this.drag) {
      const f = Math.round(this.xToFrame(this.hover.x));
      const x = Math.round(this.frameToX(f)) + 0.5;
      ctx.strokeStyle = '#ffffff';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x, RULER_H);
      ctx.lineTo(x, h);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    this.drawCuts(h);
    ctx.restore();
    if (this.appearing) {
      this.appearing = false;
      this.invalidate();
    }

    this.drawRuler(tl, fps, zoom);

    // Snap-Linie
    if (this.snapLine != null) {
      const x = Math.round(this.frameToX(this.snapLine)) + 0.5;
      // Einrast-Impuls: Linie leuchtet kurz breit auf und zieht sich zusammen
      const p = this.reduceMotion ? 1 : Math.min(1, (performance.now() - this.snapPulse) / 260);
      if (p < 1) {
        const a = 1 - p;
        const gw = 3 + 9 * a;
        const g = ctx.createLinearGradient(x - gw, 0, x + gw, 0);
        g.addColorStop(0, 'rgba(255,217,138,0)');
        g.addColorStop(0.5, `rgba(255,217,138,${0.45 * a})`);
        g.addColorStop(1, 'rgba(255,217,138,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x - gw, 0, gw * 2, h);
        this.invalidate();
      }
      ctx.strokeStyle = C.snap;
      ctx.lineWidth = p < 1 ? 1 + (1 - p) : 1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
      ctx.lineWidth = 1;
    }
    this.drawRemotePlayheads();
    // Überfliegen-Linie
    if (this.skimFrame !== null && !this.drag) {
      const sx = Math.round(this.frameToX(this.skimFrame)) + 0.5;
      ctx.strokeStyle = 'rgba(255,214,234,0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sx, RULER_H - 8);
      ctx.lineTo(sx, h);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,214,234,0.85)';
      ctx.beginPath();
      ctx.arc(sx, RULER_H - 8, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    // Playhead
    const pb = playback();
    // Beim Abspielen gleitet der Playhead mit der Bildwiederholrate (nicht von Bild zu Bild)
    const phF = pb.playing && Math.abs(engine.frameF - pb.frame) < 2 ? engine.frameF : pb.frame;
    const px = (pb.playing && zoom > 1.5 ? this.frameToX(phF) : Math.round(this.frameToX(phF))) + 0.5;
    if (pb.playing) this.invalidate();
    if (px >= -10 && px <= w + 10) {
      ctx.strokeStyle = C.playhead;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px, RULER_H - 6);
      ctx.lineTo(px, h);
      ctx.stroke();
      // Kopf in Zwiebelform: Spitze oben, runde Knolle, Wurzelspitze unten
      const t0 = RULER_H - 22;
      ctx.fillStyle = C.playhead;
      ctx.beginPath();
      ctx.moveTo(px, t0);
      ctx.bezierCurveTo(px + 1.5, t0 + 4.5, px + 7.5, t0 + 6.5, px + 7.5, t0 + 12.5);
      ctx.bezierCurveTo(px + 7.5, t0 + 17.5, px + 3.5, t0 + 19.5, px, t0 + 22);
      ctx.bezierCurveTo(px - 3.5, t0 + 19.5, px - 7.5, t0 + 17.5, px - 7.5, t0 + 12.5);
      ctx.bezierCurveTo(px - 7.5, t0 + 6.5, px - 1.5, t0 + 4.5, px, t0);
      ctx.fill();
      // Schalenlinien
      ctx.strokeStyle = 'rgba(60,30,10,0.35)';
      ctx.beginPath();
      ctx.moveTo(px, t0 + 3);
      ctx.bezierCurveTo(px + 3, t0 + 8, px + 3, t0 + 16, px, t0 + 20);
      ctx.moveTo(px, t0 + 3);
      ctx.bezierCurveTo(px - 3, t0 + 8, px - 3, t0 + 16, px, t0 + 20);
      ctx.stroke();
    }
  }

  /**
   * Gleiten: Hat sich Start oder Spur eines Clips seit dem letzten Bild geändert,
   * wird er ~180 ms lang weich zur neuen Position animiert.
   */
  private glideClip(c: Clip, r: RowLayout, now: number, still: Set<ID>, next: typeof this.glide): { c: Clip; y: number } | null {
    const prev = this.glide.get(c.id);
    const DUR = 180;
    let e = prev;
    if (!prev || this.reduceMotion || still.has(c.id)) {
      next.set(c.id, { start: c.start, y: r.y, trackId: c.trackId, toStart: c.start, toY: r.y, fromStart: c.start, fromY: r.y, t0: 0 });
      return null;
    }
    if (prev.toStart !== c.start || prev.trackId !== c.trackId) {
      // neues Ziel: von der aktuell sichtbaren Position aus starten
      const far = Math.abs((c.start - prev.start) * this.zoom) > this.w * 1.5;
      e = { start: prev.start, y: prev.y, trackId: c.trackId, toStart: c.start, toY: r.y, fromStart: far ? c.start : prev.start, fromY: prev.trackId === c.trackId ? r.y : prev.y, t0: now };
    } else e = { ...prev, toY: r.y, fromY: prev.fromY === prev.toY ? r.y : prev.fromY };
    const k = e.t0 ? Math.min(1, (now - e.t0) / DUR) : 1;
    const ease = 1 - Math.pow(1 - k, 3);
    e.start = e.fromStart + (e.toStart - e.fromStart) * ease;
    e.y = e.fromY + (e.toY - e.fromY) * ease;
    if (k >= 1) {
      e.fromStart = e.toStart;
      e.fromY = e.toY;
      e.t0 = 0;
    }
    next.set(c.id, e);
    if (k >= 1) return null;
    this.invalidate();
    return { c: { ...c, start: e.start }, y: e.y - this.scrollY };
  }

  /** Erkennt neu hinzugekommene Clips (nicht durch Schneiden entstandene) und lässt sie aufleuchten */
  private detectNewClips() {
    const p = this.project;
    const tl = p.timelines[p.activeTimelineId];
    if (!tl) return;
    const prev = this.knownClips;
    this.knownClips = { tl: tl.id, clips: tl.clips };
    if (!prev || prev.tl !== tl.id || prev.clips === tl.clips || this.reduceMotion) return;
    const fresh: ID[] = [];
    for (const id in tl.clips) {
      if (prev.clips[id]) continue;
      const c = tl.clips[id];
      // Schnittprodukt? (rechter Teil eines geteilten Clips)
      let split = false;
      for (const pid in prev.clips) {
        const o = prev.clips[pid];
        if (o.trackId === c.trackId && o.mediaId === c.mediaId && o.kind === c.kind && o.start < c.start && clipEnd(o) > c.start) {
          split = true;
          break;
        }
      }
      if (!split) fresh.push(id);
      if (fresh.length > 40) return; // Projekt/Vorlage geladen: kein Feuerwerk
    }
    if (!fresh.length) return;
    const now = performance.now();
    for (const id of fresh) this.flash.set(id, now);
    sound.pop();
    this.invalidate();
  }

  /** Deckkraft fürs weiche Einblenden (240 ms ab dem ersten Zeichnen) */
  private fadeIn(o: object): number {
    if (this.reduceMotion) return 1;
    const now = performance.now();
    let t = this.appear.get(o);
    if (t === undefined) this.appear.set(o, (t = now));
    const a = Math.min(1, (now - t) / 240);
    if (a < 1) this.appearing = true;
    return a * a * (3 - 2 * a);
  }

  /** Schnitt: ein heller Lichtschnitt, der von oben durchfährt und mit einem Glühen verklingt */
  private drawCuts(h: number) {
    if (!this.cuts.length) return;
    const { ctx } = this;
    const now = performance.now();
    const DUR = 520;
    this.cuts = this.cuts.filter((c) => now - c.t0 < DUR);
    for (const c of this.cuts) {
      const p = (now - c.t0) / DUR;
      const x = Math.round(this.frameToX(c.frame)) + 0.5;
      // Messer fährt in den ersten 30 % durch, danach verglüht die Kante
      const sweep = Math.min(1, p / 0.3);
      const ease = 1 - Math.pow(1 - sweep, 3);
      const yEnd = RULER_H + (h - RULER_H) * ease;
      const fade = p < 0.3 ? 1 : 1 - (p - 0.3) / 0.7;
      const g = ctx.createLinearGradient(x - 14, 0, x + 14, 0);
      g.addColorStop(0, 'rgba(255,157,203,0)');
      g.addColorStop(0.5, `rgba(255,157,203,${0.38 * fade})`);
      g.addColorStop(1, 'rgba(255,157,203,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - 14, RULER_H, 28, yEnd - RULER_H);
      ctx.fillStyle = `rgba(255,248,252,${0.95 * fade})`;
      ctx.fillRect(x - 1, RULER_H, 2, yEnd - RULER_H);
      // Funke an der Messerspitze
      if (p < 0.34) {
        ctx.beginPath();
        ctx.arc(x, yEnd, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (this.cuts.length) this.invalidate();
  }

  /** Von Mitarbeitern ausgewählte Clips: Rahmen und Namensschild in ihrer Farbe */
  private drawRemoteSelections(rows: RowLayout[]) {
    const peers = useCollabStore.getState().peers;
    const { ctx, w } = this;
    const tl = this.tl;
    for (const id in peers) {
      const p = peers[id];
      if (p.tl !== tl.id || !p.sel.length) continue;
      let labelled = false;
      for (const cid of p.sel) {
        const c = tl.clips[cid];
        if (!c) continue;
        const r = rows.find((x) => x.track.id === c.trackId);
        if (!r) continue;
        const y = r.y - this.scrollY;
        const x0 = this.frameToX(c.start),
          x1 = this.frameToX(clipEnd(c));
        if (x1 < 0 || x0 > w) continue;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 2;
        ctx.strokeRect(x0 + 1, y + 2, Math.max(2, x1 - x0 - 2), r.h - 5);
        if (!labelled) {
          labelled = true;
          ctx.font = '600 10.5px "Figtree Variable", system-ui, sans-serif';
          const tw = ctx.measureText(p.name).width + 8;
          const lx = Math.max(0, Math.min(w - tw, x1 - tw - 1));
          ctx.fillStyle = p.color;
          ctx.fillRect(lx, y + 2, tw, 14);
          ctx.fillStyle = '#fff';
          ctx.fillText(p.name, lx + 4, y + 3.5);
          ctx.font = '600 11.5px "Figtree Variable", system-ui, sans-serif';
        }
      }
    }
    ctx.lineWidth = 1;
  }

  /** Playhead-Positionen der Mitarbeiter (dünn, in ihrer Farbe) */
  private drawRemotePlayheads() {
    const peers = useCollabStore.getState().peers;
    const { ctx, w, h } = this;
    for (const id in peers) {
      const p = peers[id];
      if (p.tl !== this.tl.id) continue;
      const x = Math.round(this.frameToX(p.frame)) + 0.5;
      if (x < 0 || x > w) continue;
      ctx.strokeStyle = p.color;
      ctx.globalAlpha = 0.85;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(x, RULER_H - 8);
      ctx.lineTo(x, h);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.moveTo(x - 4.5, RULER_H - 9);
      ctx.lineTo(x + 4.5, RULER_H - 9);
      ctx.lineTo(x, RULER_H - 3);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  private drawClip(c: Clip, r: RowLayout, y: number, selected: boolean, fps: number, zoom: number) {
    const { ctx, w } = this;
    const x0 = this.frameToX(c.start);
    const x1 = this.frameToX(clipEnd(c));
    const cx0 = Math.max(-2, x0);
    const cx1 = Math.min(w + 2, x1);
    const cw = cx1 - cx0;
    if (cw <= 0) return;
    const top = y + 2;
    const ch = r.h - 5;
    const m = c.mediaId ? this.project.media[c.mediaId] : undefined;
    const missing = c.kind === 'media' && (!m || !mediaSources.has(m.id));
    const isAudio = r.track.kind === 'audio';
    let base = c.kind === 'compound' ? (isAudio ? C.compoundA : C.compound) : isAudio ? C.audio : c.kind === 'text' ? C.text : c.kind === 'solid' || c.kind === 'shape' ? C.solid : C.video;
    if (selected) base = c.kind === 'compound' ? C.compoundSel : isAudio ? C.audioSel : c.kind === 'text' ? C.textSel : c.kind === 'solid' || c.kind === 'shape' ? C.solidSel : C.videoSel;
    if (missing) base = C.missing;
    ctx.globalAlpha = c.enabled ? 1 : 0.4;
    const rad = Math.min(8, cw / 2, ch / 2);
    // Abgerundete Ecken nur an echten Clipkanten (nicht am abgeschnittenen Rand)
    const radii = [x0 >= cx0 ? rad : 0, x1 <= cx1 ? rad : 0, x1 <= cx1 ? rad : 0, x0 >= cx0 ? rad : 0];
    ctx.fillStyle = base;
    ctx.beginPath();
    ctx.roundRect(cx0, top, cw, ch, radii);
    ctx.fill();
    // Hautglanz: oben heller, unten etwas tiefer – wie eine gewölbte Schicht
    const sheen = ctx.createLinearGradient(0, top, 0, top + ch);
    sheen.addColorStop(0, 'rgba(255,236,246,0.16)');
    sheen.addColorStop(0.45, 'rgba(255,236,246,0.02)');
    sheen.addColorStop(1, 'rgba(10,0,10,0.22)');
    ctx.fillStyle = sheen;
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(cx0, top, cw, ch, radii);
    ctx.clip();
    const labelH = 15;
    // Video-Thumbnails
    if (!isAudio && m && !missing && ch > labelH + 10) {
      const strip = getThumbs(m.id);
      if (!strip) requestThumbs(m);
      else if (strip.bitmaps.length) {
        const th = ch - labelH;
        const tw = Math.max(8, th * strip.aspect);
        // Kachelraster am Clipanfang ausrichten
        const startTile = Math.floor((cx0 - x0) / tw);
        for (let k = startTile; ; k++) {
          const tx = x0 + k * tw;
          if (tx > cx1) break;
          const frame = c.start + (k * tw) / zoom;
          const st = m.kind === 'image' ? 0 : sourceTimeAt(c, frame, fps);
          const bmp = thumbAt(strip, st);
          if (bmp) {
            ctx.globalAlpha = this.fadeIn(bmp);
            ctx.drawImage(bmp, tx, top + labelH, tw, th);
            ctx.globalAlpha = 1;
          }
        }
        ctx.fillStyle = 'rgba(0,0,0,0.15)';
        ctx.fillRect(cx0, top + labelH, cw, ch - labelH);
      }
    }
    // Audio-Waveform
    if (isAudio && m && !missing) {
      const wf = getWaveform(m.id);
      if (!wf) requestWaveform(m);
      else {
        const mid = top + labelH + (ch - labelH) / 2;
        const amp = (ch - labelH) / 2 - 1;
        ctx.fillStyle = selected ? 'rgba(236,250,240,0.9)' : 'rgba(200,232,210,0.62)';
        ctx.globalAlpha = this.fadeIn(wf);
        const vol = c.props.volume;
        for (let x = Math.floor(cx0); x < cx1; x++) {
          const fa = this.xToFrame(x),
            fb = this.xToFrame(x + 1);
          const sa = sourceTimeAt(c, fa, fps),
            sb = sourceTimeAt(c, fb, fps);
          let b0 = Math.floor(Math.min(sa, sb) * PEAKS_PER_SEC),
            b1 = Math.ceil(Math.max(sa, sb) * PEAKS_PER_SEC);
          if (b1 <= b0) b1 = b0 + 1;
          b0 = Math.max(0, b0);
          b1 = Math.min(wf.buckets, b1);
          let mn = 0,
            mx = 0;
          for (let b = b0; b < b1; b++) {
            const lo = wf.peaks[b * 2],
              hi = wf.peaks[b * 2 + 1];
            if (lo < mn) mn = lo;
            if (hi > mx) mx = hi;
          }
          const yTop = mid - (mx / 127) * amp * vol;
          const yBot = mid - (mn / 127) * amp * vol;
          ctx.fillRect(x, Math.max(top + labelH, yTop), 1, Math.max(1, Math.min(top + ch, yBot) - Math.max(top + labelH, yTop)));
        }
        ctx.globalAlpha = 1;
      }
      // Blenden
      if (c.fadeIn > 0 || c.fadeOut > 0) {
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        if (c.fadeIn > 0) {
          ctx.beginPath();
          ctx.moveTo(x0, top + labelH);
          ctx.lineTo(x0 + c.fadeIn * zoom, top + labelH);
          ctx.lineTo(x0, top + ch);
          ctx.fill();
        }
        if (c.fadeOut > 0) {
          ctx.beginPath();
          ctx.moveTo(x1, top + labelH);
          ctx.lineTo(x1 - c.fadeOut * zoom, top + labelH);
          ctx.lineTo(x1, top + ch);
          ctx.fill();
        }
      }
    }
    // Übergänge
    for (const [tr, atStart] of [
      [c.transitionIn, true],
      [c.transitionOut, false],
    ] as const) {
      if (!tr) continue;
      const tw = tr.duration * zoom;
      const tx = atStart ? x0 : x1 - tw;
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(tx, top, tw, ch);
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath();
      ctx.moveTo(tx, atStart ? top + ch : top);
      ctx.lineTo(tx + tw, atStart ? top : top + ch);
      ctx.stroke();
    }
    // Beschriftung
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(cx0, top, cw, labelH);
    ctx.fillStyle = 'rgba(255,236,246,0.18)';
    ctx.fillRect(cx0, top, cw, 1);
    ctx.fillStyle = '#fff6fa';
    let label = c.kind === 'text' ? 'T  ' + (c.text?.text.split('\n')[0] ?? '') : c.kind === 'shape' ? '◆  ' + c.name : c.kind === 'compound' ? '⧉  ' + c.name : c.name || m?.name || '';
    if (c.speed !== 1) label += `  (${Math.round(c.speed * 100)}%)`;
    if (c.reverse) label += ' ⟲';
    if (c.freeze) label += ' ❚❚';
    if (missing) label = '⚠ ' + t('media.missing') + ' – ' + label;
    if (cw > 24) ctx.fillText(label, Math.max(x0, 0) + 7, top + 2, cw - 14);
    if (c.linkId && cw > 30) {
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fillRect(Math.max(x0, 0) + 1, top + ch - 3, 3, 2);
    }
    // Keyframe-Marker
    if (selected && ch > 24) {
      const frames = new Set<number>();
      for (const k in c.keyframes) c.keyframes[k as keyof Clip['keyframes']]?.forEach((kf) => frames.add(kf.frame));
      ctx.fillStyle = C.keyframe;
      for (const f of frames) {
        const kx = x0 + (f + 0.5) * zoom;
        const ky = top + ch - 5;
        ctx.beginPath();
        ctx.moveTo(kx, ky - 3.5);
        ctx.lineTo(kx + 3.5, ky);
        ctx.lineTo(kx, ky + 3.5);
        ctx.lineTo(kx - 3.5, ky);
        ctx.fill();
      }
    }
    ctx.restore();
    // Rahmen – ausgewählt: zwei Ringe, innen Perlmutt, außen Zwiebelrot
    const bx = Math.round(x0) + 0.5,
      bw = Math.max(1, Math.round(x1 - x0) - 1);
    if (selected) {
      ctx.strokeStyle = C.accentA(0.55);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(bx - 1.5, top - 1, bw + 3, ch + 2, rad + 1.5);
      ctx.stroke();
      ctx.strokeStyle = C.selBorder;
      ctx.lineWidth = 1.5;
    } else {
      ctx.strokeStyle = C.border;
      ctx.lineWidth = 1;
    }
    ctx.beginPath();
    ctx.roundRect(bx, top + 0.5, bw, ch - 1, rad);
    ctx.stroke();
    ctx.lineWidth = 1;
    // Touch: gut greifbare Trim-Griffe an ausgewählten Clips
    if (selected && this.touchUi && x1 - x0 > 28) {
      ctx.fillStyle = C.selBorder;
      for (const gx of [x0, x1 - 7]) {
        ctx.beginPath();
        ctx.roundRect(Math.round(gx), top, 7, ch, 3);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      for (const gx of [x0 + 3, x1 - 4]) ctx.fillRect(Math.round(gx), top + ch / 2 - 6, 1, 12);
    }
    ctx.globalAlpha = 1;
    // Aufleuchten neuer Clips: heller Schein, der in ~0,8 s verklingt
    const ft = this.flash.get(c.id);
    if (ft !== undefined) {
      const p = (performance.now() - ft) / 800;
      if (p >= 1) this.flash.delete(c.id);
      else {
        const a = Math.pow(1 - p, 2);
        ctx.save();
        ctx.shadowColor = C.accentA(0.9 * a);
        ctx.shadowBlur = 16;
        ctx.strokeStyle = `rgba(255,236,246,${0.9 * a})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(bx - 1, top - 0.5, bw + 2, ch + 1, rad + 1);
        ctx.stroke();
        ctx.fillStyle = `rgba(255,236,246,${0.16 * a})`;
        ctx.fill();
        ctx.restore();
        this.appearing = true;
      }
    }
  }

  private drawRuler(tl: Timeline, fps: number, zoom: number) {
    const { ctx, w } = this;
    ctx.fillStyle = C.ruler;
    ctx.fillRect(0, 0, w, RULER_H);
    ctx.fillStyle = C.line;
    ctx.fillRect(0, RULER_H - 1, w, 1);
    // Tick-Abstand wählen (≥ 90 px zwischen Beschriftungen)
    const steps = [1, 2, 5, 10, Math.round(fps / 2), fps, 2 * fps, 5 * fps, 10 * fps, 15 * fps, 30 * fps, 60 * fps, 120 * fps, 300 * fps, 600 * fps, 1800 * fps, 3600 * fps];
    const major = steps.find((s) => s * zoom >= 90) ?? steps[steps.length - 1];
    const minor = steps.slice().reverse().find((s) => s < major && s * zoom >= 9 && major % s === 0) ?? major;
    const f0 = Math.floor(this.xToFrame(0) / minor) * minor;
    const f1 = this.xToFrame(w);
    ctx.font = '500 10px "JetBrains Mono Variable", Consolas, monospace';
    ctx.textBaseline = 'top';
    for (let f = Math.max(0, f0); f <= f1; f += minor) {
      const x = Math.round(this.frameToX(f)) + 0.5;
      const isMajor = f % major === 0;
      ctx.fillStyle = C.tick;
      ctx.fillRect(x, isMajor ? RULER_H - 12 : RULER_H - 6, 1, isMajor ? 11 : 5);
      if (isMajor) {
        ctx.fillStyle = C.tickText;
        ctx.fillText(rulerLabel(f, fps, major), x + 4, 4);
      }
    }
    // In/Out
    if (tl.inPoint != null) {
      const x = this.frameToX(tl.inPoint);
      ctx.fillStyle = C.accenthiOr;
      ctx.fillRect(x, RULER_H - 14, 2, 14);
      ctx.fillRect(x, RULER_H - 14, 6, 2);
    }
    if (tl.outPoint != null) {
      const x = this.frameToX(tl.outPoint);
      ctx.fillStyle = C.accenthiOr;
      ctx.fillRect(x - 2, RULER_H - 14, 2, 14);
      ctx.fillRect(x - 6, RULER_H - 14, 6, 2);
    }
    // Marker
    for (const m of tl.markers) {
      const x = this.frameToX(m.frame);
      if (x < -10 || x > w + 10) continue;
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.moveTo(x - 5, 14);
      ctx.lineTo(x + 5, 14);
      ctx.lineTo(x + 5, 20);
      ctx.lineTo(x, 25);
      ctx.lineTo(x - 5, 20);
      ctx.closePath();
      ctx.fill();
      if (ui().selectedMarker === m.id) {
        ctx.strokeStyle = '#fff';
        ctx.stroke();
      }
    }
  }

  // ------------------------------------------------------------------ Interaktion

  private snapThreshold() {
    return SNAP_PX / this.zoom;
  }

  private snap(tl: Timeline, exclude: Set<ID>, candidates: number[], enabled: boolean): number {
    if (!enabled || !ui().snapping) {
      this.snapLine = null;
      return 0;
    }
    const pts = snapPoints(tl, exclude, [playback().frame]);
    const s = findSnap(pts, candidates, this.snapThreshold());
    const nl = s ? s.at : null;
    if (nl !== null && nl !== this.snapLine) {
      this.snapPulse = performance.now();
      sound.snap();
      haptic(6);
    }
    this.snapLine = nl;
    return s ? s.delta : 0;
  }

  /**
   * Kante unter dem Zeiger. Stoßen zwei Clips aneinander, entscheidet die Seite der Fuge:
   * links davon das Ende des linken Clips, rechts davon der Anfang des rechten.
   * Ist nur ein Clip „greifbar“ (zu schmal, nicht in `only`), bekommt er die Kante ganz.
   */
  private edgeHit(x: number, y: number, tol = EDGE_PX, only?: Set<ID>): { clip: Clip; edge: 'left' | 'right'; neighbor: Clip | null } | null {
    const row = this.rowAt(y);
    if (!row) return null;
    const list = clipsByTrack(this.tl).get(row.track.id) ?? [];
    const ok = (c: Clip) => (!only || only.has(c.id)) && this.frameToX(clipEnd(c)) - this.frameToX(c.start) >= 14;
    let best: { clip: Clip; edge: 'left' | 'right'; neighbor: Clip | null; score: number } | null = null;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (!ok(c)) continue;
      const xa = this.frameToX(c.start),
        xb = this.frameToX(clipEnd(c));
      const prev = i > 0 && clipEnd(list[i - 1]) === c.start ? list[i - 1] : null;
      const next = i < list.length - 1 && list[i + 1].start === clipEnd(c) ? list[i + 1] : null;
      const cand: [number, 'left' | 'right', Clip | null, boolean][] = [
        // [Abstand, Kante, Nachbar, Zeiger liegt auf der Seite dieses Clips]
        [Math.abs(x - xa), 'left', prev, x >= xa],
        [Math.abs(x - xb), 'right', next, x < xb],
      ];
      for (const [dist, edge, neighbor, inside] of cand) {
        if (dist > tol) continue;
        // an einer Fuge gewinnt der Clip, auf dessen Seite der Zeiger steht
        const contested = neighbor && ok(neighbor);
        if (contested && !inside) continue;
        const score = dist - (inside ? 0.5 : 0);
        if (!best || score < best.score) best = { clip: c, edge, neighbor, score };
      }
    }
    return best && { clip: best.clip, edge: best.edge, neighbor: best.neighbor };
  }

  private cursorFor(x: number, y: number, alt: boolean): string {
    if (y < RULER_H) return 'text';
    const tool = ui().tool;
    if (tool === 'blade') return 'crosshair';
    const edge = this.edgeHit(x, y);
    if (edge) {
      // Roll (beide Seiten der Fuge zugleich) nur mit Alt – sonst trimmt man den Clip auf der Zeigerseite
      const isRoll = !!edge.neighbor && alt && tool === 'select';
      return isRoll ? 'col-resize' : 'ew-resize';
    }
    const hit = this.clipAtPoint(x, y);
    if (hit && tool === 'trim') return alt ? 'move' : 'grab';
    return 'default';
  }

  // ------------------------------------------------------------------ Touch-Gesten
  // Ein Finger: wischen = scrollen, antippen = auswählen, lange drücken = verschieben
  // (loslassen ohne Bewegung = Kontextmenü). Griffe am ausgewählten Clip = trimmen.
  // Zwei Finger: zoomen und scrollen. Lineal: Abspielposition ziehen.

  private local(e: { clientX: number; clientY: number }) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / this.k, y: (e.clientY - rect.top) / this.k };
  }

  private onPointerDown = (e: PointerEvent) => {
    this.stopEase();
    if (e.pointerType !== 'touch') return this.onDown(e);
    cancelAnimationFrame(this.inertia);
    if (!this.touchUi) {
      this.touchUi = true;
      this.invalidate();
    }
    this.canvas.setPointerCapture(e.pointerId);
    const { x, y } = this.local(e);
    this.touches.set(e.pointerId, { x, y });
    if (this.touches.size === 2) {
      // laufende Ein-Finger-Aktion verwerfen
      const g = this.gesture;
      if (g?.kind === 'pending') clearTimeout(g.timer);
      if (this.drag) {
        this.drag = null;
        this.preview = null;
        this.snapLine = null;
      }
      const [a, b] = [...this.touches.values()];
      const mid = (a.x + b.x) / 2;
      this.gesture = { kind: 'pinch', d0: Math.max(10, Math.abs(a.x - b.x)), zoom0: this.zoom, frame: this.xToFrame(mid), mid0: mid, sy0: this.scrollY, midY0: (a.y + b.y) / 2 };
      this.invalidate();
      return;
    }
    if (this.touches.size > 2) return;
    // Lineal und Klinge wie mit der Maus
    if (y < RULER_H || ui().tool === 'blade') {
      this.gesture = { kind: 'native', id: e.pointerId };
      return this.onDown(e);
    }
    // Trim-Griffe der ausgewählten Clips
    const sel = new Set(ui().selection);
    const row = this.rowAt(y);
    if (sel.size && !row?.track.locked && this.edgeHit(x, y, 16, sel)) {
      this.gesture = { kind: 'native', id: e.pointerId };
      return this.onDown(e);
    }
    const hit = this.clipAtPoint(x, y);
    const g = { kind: 'pending' as const, id: e.pointerId, x0: x, y0: y, cx: e.clientX, cy: e.clientY, sx: this.scrollX, sy: this.scrollY, clip: hit?.clip.id ?? null, timer: 0 };
    g.timer = window.setTimeout(() => this.startHold(), 380);
    this.gesture = g;
  };

  private startHold() {
    const g = this.gesture;
    if (g?.kind !== 'pending' || !g.clip) return;
    const clip = this.tl.clips[g.clip];
    if (!clip) return;
    navigator.vibrate?.(12);
    const sel = ui().selection;
    if (!sel.includes(clip.id)) ui().select([...expandSelection(this.tl, [clip.id], ui().linkedSelection)]);
    this.gesture = { kind: 'hold', id: g.id, x0: g.x0, y0: g.y0, cx: g.cx, cy: g.cy, clip: clip.id, moved: false };
    // Verschieben wie mit der Maus vorbereiten (startet erst bei Bewegung)
    this.onDown({ clientX: g.cx, clientY: g.cy, pointerId: g.id, button: 0, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false } as PointerEvent);
    this.invalidate();
  }

  private onPointerMove = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch') return this.onMove(e);
    const { x, y } = this.local(e);
    if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, { x, y });
    const g = this.gesture;
    if (!g) return;
    switch (g.kind) {
      case 'native':
        if (g.id === e.pointerId) this.onMove(e);
        return;
      case 'pinch': {
        if (this.touches.size < 2) return;
        const [a, b] = [...this.touches.values()];
        const mid = (a.x + b.x) / 2;
        const d = Math.max(10, Math.abs(a.x - b.x));
        ui().set({ zoom: Math.max(0.02, Math.min(60, (g.zoom0 * d) / g.d0)) });
        // Bild unter den Fingern bleibt unter den Fingern
        this.scrollX = g.frame * this.zoom - mid;
        this.scrollY = g.sy0 - ((a.y + b.y) / 2 - g.midY0);
        this.clampScroll();
        this.onLayout();
        this.invalidate();
        return;
      }
      case 'pending': {
        if (g.id !== e.pointerId) return;
        if (Math.hypot(x - g.x0, y - g.y0) < 8) return;
        clearTimeout(g.timer);
        this.gesture = { kind: 'pan', id: g.id, x0: g.x0, y0: g.y0, sx: g.sx, sy: g.sy, vx: 0, t: performance.now(), lx: x };
        return this.onPointerMove(e);
      }
      case 'pan': {
        if (g.id !== e.pointerId) return;
        const now = performance.now();
        const dt = Math.max(1, now - g.t);
        g.vx = 0.8 * ((x - g.lx) / dt) + 0.2 * g.vx;
        g.t = now;
        g.lx = x;
        this.scrollX = g.sx - (x - g.x0);
        this.scrollY = g.sy - (y - g.y0);
        this.clampScroll();
        this.onLayout();
        this.invalidate();
        return;
      }
      case 'hold':
        if (g.id !== e.pointerId) return;
        if (Math.hypot(x - g.x0, y - g.y0) > 6) g.moved = true;
        this.onMove(e);
        return;
    }
  };

  private onPointerUp = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return this.onUp();
    this.touches.delete(e.pointerId);
    const g = this.gesture;
    if (!g) return;
    if (g.kind === 'pinch') {
      // nach dem Zoomen erst wieder reagieren, wenn alle Finger oben sind
      if (this.touches.size === 0) this.gesture = null;
      return;
    }
    if ('id' in g && g.id !== e.pointerId) return;
    this.gesture = null;
    switch (g.kind) {
      case 'native':
        this.onUp();
        return;
      case 'pending': {
        clearTimeout(g.timer);
        // Antippen: Clip auswählen bzw. Auswahl aufheben und Abspielposition setzen
        if (g.clip) ui().select([...expandSelection(this.tl, [g.clip], ui().linkedSelection)]);
        else {
          ui().select([]);
          if (playback().playing) engine.pause();
          engine.seek(Math.max(0, Math.round(this.xToFrame(g.x0))));
        }
        this.invalidate();
        return;
      }
      case 'pan': {
        // Schwung
        let v = g.vx * 16;
        const step = () => {
          if (Math.abs(v) < 0.5) return;
          this.scrollX -= v;
          v *= 0.92;
          const before = this.scrollX;
          this.clampScroll();
          if (this.scrollX !== before) {
            this.onLayout();
            return this.invalidate();
          }
          this.onLayout();
          this.invalidate();
          this.inertia = requestAnimationFrame(step);
        };
        if (Math.abs(v) > 2) this.inertia = requestAnimationFrame(step);
        return;
      }
      case 'hold':
        this.onUp();
        if (!g.moved) this.onContextMenu(g.cx, g.cy, g.clip);
        return;
    }
  };

  private onDown = (e: PointerEvent) => {
    this.skim(null);
    const rect = this.canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) / this.k,
      y = (e.clientY - rect.top) / this.k;
    this.canvas.setPointerCapture(e.pointerId);
    const tl = this.tl;
    if (e.button === 1) {
      this.drag = { kind: 'pan', x0: x, y0: y, sx: this.scrollX, sy: this.scrollY };
      return;
    }
    if (e.button === 2) {
      const hit = this.clipAtPoint(x, y);
      if (hit && !ui().selection.includes(hit.clip.id)) ui().select([...expandSelection(tl, [hit.clip.id], ui().linkedSelection)]);
      this.onContextMenu(e.clientX, e.clientY, hit?.clip.id ?? null);
      return;
    }
    // Lineal: Marker oder Scrubbing
    if (y < RULER_H) {
      const mk = tl.markers.find((m) => Math.abs(this.frameToX(m.frame) - x) <= 6 && y >= 12);
      if (mk) {
        ui().set({ selectedMarker: mk.id });
        engine.seek(mk.frame);
        return;
      }
      if (playback().playing) engine.pause();
      this.drag = { kind: 'scrub' };
      this.scrubTo(x, e.shiftKey);
      return;
    }
    const tool = ui().tool;
    const row = this.rowAt(y);
    if (tool === 'blade') {
      const hit = this.clipAtPoint(x, y);
      let f = Math.round(this.xToFrame(x));
      if (ui().snapping && Math.abs(f - playback().frame) * this.zoom < SNAP_PX) f = playback().frame;
      if (hit && !row?.track.locked) {
        const ids = e.shiftKey ? undefined : [...expandSelection(tl, [hit.clip.id], ui().linkedSelection)];
        let cut = false;
        useProjectStore.getState().commitTimeline(t('undo.split'), (cur) => {
          const r = bladeAt(cur, f, this.project.settings.fps, ids);
          cut = r.created.length > 0;
          return r.tl;
        });
        if (cut) feelCut(f);
      }
      return;
    }
    // Kanten (Trim/Roll)
    const edge = this.edgeHit(x, y);
    if (edge && !row?.track.locked) {
      const edgeFrame = edge.edge === 'left' ? edge.clip.start : clipEnd(edge.clip);
      if (tool === 'select' && edge.neighbor && e.altKey) {
        const [left, right] = edge.edge === 'left' ? [edge.neighbor, edge.clip] : [edge.clip, edge.neighbor];
        this.drag = { kind: 'roll', tl0: tl, left: left.id, right: right.id, x0: x, edgeFrame };
      } else {
        // verknüpfte Clips mit gleicher Kante mittrimmen
        const linked = ui().linkedSelection ? [...expandSelection(tl, [edge.clip.id], true)].filter((id) => (edge.edge === 'left' ? tl.clips[id].start === edge.clip.start : clipEnd(tl.clips[id]) === clipEnd(edge.clip))) : [edge.clip.id];
        this.drag = { kind: 'trim', tl0: tl, ids: linked, edge: edge.edge, x0: x, ripple: tool === 'trim', edgeFrame };
      }
      ui().select([...expandSelection(tl, [edge.clip.id], ui().linkedSelection)]);
      return;
    }
    const hit = this.clipAtPoint(x, y);
    if (hit) {
      const id = hit.clip.id;
      const cur = ui().selection;
      let selection: ID[];
      const group = [...expandSelection(tl, [id], ui().linkedSelection)];
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        selection = cur.includes(id) ? cur.filter((s) => !group.includes(s)) : [...cur, ...group];
      } else selection = cur.includes(id) ? cur : group;
      ui().select(selection);
      if (hit.row.track.locked) return;
      if (tool === 'trim') {
        this.drag = e.altKey ? { kind: 'slide', tl0: tl, id, x0: x } : { kind: 'slip', tl0: tl, id, x0: x };
        return;
      }
      const vTracks = tl.tracks.filter((t) => t.kind === hit.row.track.kind);
      this.drag = {
        kind: 'move',
        tl0: tl,
        id,
        ids: selection.length ? selection : [id],
        x0: x,
        y0: y,
        trackIdx0: vTracks.findIndex((t) => t.id === hit.row.track.id),
        trackKind: hit.row.track.kind,
        copy: e.altKey,
        started: false,
      };
      return;
    }
    // Leerer Bereich: Auswahlrahmen
    this.drag = { kind: 'marquee', x0: x, y0: y, x1: x, y1: y, additive: e.shiftKey || e.ctrlKey, base: e.shiftKey || e.ctrlKey ? ui().selection : [] };
    if (!e.shiftKey && !e.ctrlKey) ui().select([]);
  };

  private scrubTo(x: number, noSnap: boolean) {
    let f = Math.max(0, Math.round(this.xToFrame(x)));
    if (!noSnap && ui().snapping) {
      const pts = snapPoints(this.tl, new Set(), []);
      const s = findSnap(pts, [f], this.snapThreshold());
      if (s) f = s.at;
    }
    if (f !== playback().frame) engine.scrubAudio(f);
    engine.seek(f);
  }

  private onMove = (e: PointerEvent) => {
    const rect = this.canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) / this.k,
      y = (e.clientY - rect.top) / this.k;
    this.hover = { x, y };
    const d = this.drag;
    const fps = this.project.settings.fps;
    if (!d) {
      this.onCursor(this.cursorFor(x, y, e.altKey));
      this.altDown = e.altKey;
      this.invalidate();
      if (ui().tool === 'blade') this.invalidate();
      this.skim(e.pointerType === 'mouse' ? x : null);
      return;
    }
    switch (d.kind) {
      case 'pan':
        this.scrollX = d.sx - (x - d.x0);
        this.scrollY = d.sy - (y - d.y0);
        this.clampScroll();
        this.onLayout();
        break;
      case 'scrub':
        this.scrubTo(x, e.shiftKey);
        this.autoScroll(x);
        break;
      case 'move': {
        if (!d.started && Math.abs(x - d.x0) < 3 && Math.abs(y - d.y0) < 4) return;
        d.started = true;
        let df = Math.round((x - d.x0) / this.zoom);
        const ids = [...expandSelection(d.tl0, d.ids, ui().linkedSelection)];
        const moving = ids.map((i) => d.tl0.clips[i]).filter(Boolean);
        const cands = moving.flatMap((c) => [c.start + df, clipEnd(c) + df]);
        df += this.snap(d.tl0, new Set(ids), cands, !e.shiftKey);
        // am oberen/unteren Rand senkrecht mitscrollen (sonst sind tiefe Spuren nicht erreichbar)
        this.autoScrollY(y);
        // Spurwechsel – über die oberste Videospur bzw. unter die unterste Audiospur gezogen: neue Spur
        const shown = d.tlx ?? d.tl0;
        const wantNew = this.newTrackZone(y, shown) === d.trackKind || (!!d.tlx && this.rowAtIn(y, shown)?.track.id === d.newId);
        if (wantNew && !d.tlx) [d.tlx, d.newId] = appendTrack(d.tl0, d.trackKind);
        else if (!wantNew) d.tlx = d.newId = null;
        const base = d.tlx ?? d.tl0;
        const row = wantNew ? null : this.rowAtIn(y, d.tl0);
        let dTrack = 0;
        if (wantNew) dTrack = base.tracks.filter((t) => t.kind === d.trackKind).findIndex((t) => t.id === d.newId) - d.trackIdx0;
        else if (row && row.track.kind === d.trackKind) {
          const list = d.tl0.tracks.filter((t) => t.kind === d.trackKind);
          dTrack = list.findIndex((t) => t.id === row.track.id) - d.trackIdx0;
        }
        const mp = { ids, dFrames: df, dVideoTrack: d.trackKind === 'video' ? dTrack : 0, dAudioTrack: d.trackKind === 'audio' ? dTrack : 0, copy: d.copy || e.altKey };
        const ctrl = e.ctrlKey || e.metaKey;
        // Einfach-Modus: auf der Hauptspur öffnet sich eine Lücke, Nachbarn gleiten zur Seite (Strg = überschreiben)
        const main = d.tl0.tracks.find((t) => t.kind === 'video' && !t.subtitle);
        const anchor = d.tl0.clips[d.id];
        if (ui().mode === 'easy' && !ctrl && main && anchor?.trackId === main.id && dTrack === 0) {
          this.preview = magneticMoveClips(d.tl0, { ...mp, anchorTrack: main.id }, fps);
          this.snapLine = null;
        } else this.preview = moveClips(base, { ...mp, insert: ctrl }, fps);
        this.autoScroll(x);
        break;
      }
      case 'trim': {
        let df = Math.round((x - d.x0) / this.zoom);
        df += this.snap(d.tl0, new Set(d.ids), [d.edgeFrame + df], !e.shiftKey);
        this.preview = trimClips(d.tl0, d.ids, d.edge, df, fps, mediaLookup, d.ripple);
        break;
      }
      case 'roll': {
        let df = Math.round((x - d.x0) / this.zoom);
        df += this.snap(d.tl0, new Set([d.left, d.right]), [d.edgeFrame + df], !e.shiftKey);
        this.preview = rollEdit(d.tl0, d.left, d.right, df, fps, mediaLookup);
        break;
      }
      case 'slip': {
        const df = Math.round((x - d.x0) / this.zoom);
        // Slip: Ziehen nach rechts zeigt früheres Material (wie in NLEs üblich)
        let res = slipClip(d.tl0, d.id, -df, fps, mediaLookup);
        const c = d.tl0.clips[d.id];
        if (c.linkId) for (const o of Object.values(d.tl0.clips)) if (o.linkId === c.linkId && o.id !== d.id) res = slipClip(res, o.id, -df, fps, mediaLookup);
        this.preview = res;
        break;
      }
      case 'slide': {
        const df = Math.round((x - d.x0) / this.zoom);
        this.preview = slideClip(d.tl0, d.id, df, fps, mediaLookup);
        break;
      }
      case 'marquee': {
        d.x1 = x;
        d.y1 = y;
        const fa = this.xToFrame(Math.min(d.x0, x)),
          fb = this.xToFrame(Math.max(d.x0, x));
        const ya = Math.min(d.y0, y) + this.scrollY,
          yb = Math.max(d.y0, y) + this.scrollY;
        const rows = this.layout().filter((r) => r.y + r.h > ya && r.y < yb).map((r) => r.track.id);
        const hits = Object.values(this.tl.clips)
          .filter((c) => rows.includes(c.trackId) && c.start < fb && clipEnd(c) > fa)
          .map((c) => c.id);
        ui().select([...new Set([...d.base, ...hits])]);
        break;
      }
    }
    this.invalidate();
  };

  private autoScrollY(y: number) {
    const sy = this.scrollY;
    if (y > this.h - 18) this.scrollY += 10;
    else if (y < RULER_H + 10 && sy > 0) this.scrollY -= 10;
    else return;
    this.clampScroll();
    if (this.scrollY !== sy) this.onLayout();
  }

  private autoScroll(x: number) {
    if (x > this.w - 30) this.scrollX += 12;
    else if (x < 30 && this.scrollX > 0) this.scrollX = Math.max(0, this.scrollX - 12);
    else return;
    this.onLayout();
  }

  private onUp = () => {
    const d = this.drag;
    this.drag = null;
    this.snapLine = null;
    if (d && this.preview && d.kind !== 'marquee' && d.kind !== 'scrub' && d.kind !== 'pan') {
      const res = this.preview;
      const label = { move: (d as { copy?: boolean }).copy ? t('undo.duplicate') : t('undo.move'), trim: (d as { ripple?: boolean }).ripple ? t('undo.rippleTrim') : t('undo.trim'), roll: t('undo.roll'), slip: t('undo.slip'), slide: t('undo.slide') }[d.kind];
      this.preview = null;
      if (res !== d.tl0) useProjectStore.getState().commitTimeline(label, () => res);
    }
    this.preview = null;
    this.invalidate();
  };

  private onDblClick = (e: MouseEvent) => {
    const rect = this.canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) / this.k,
      y = (e.clientY - rect.top) / this.k;
    const hit = y >= RULER_H ? this.clipAtPoint(x, y) : null;
    if (hit?.clip.kind === 'compound') {
      openCompound(hit.clip.id);
      return;
    }
    if (y < RULER_H) {
      const mk = this.tl.markers.find((m) => Math.abs(this.frameToX(m.frame) - x) <= 6);
      if (mk) {
        const name = prompt(t('marker.rename'), mk.name);
        if (name != null) useProjectStore.getState().commitTimeline(t('undo.marker'), (tl) => ({ ...tl, markers: tl.markers.map((m) => (m.id === mk.id ? { ...m, name } : m)) }));
      }
    }
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const rect = this.canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) / this.k;
    // Mausrad mit Rasten (große, glatte Sprünge) → weich gleiten; Trackpad → direkt folgen
    const lines = e.deltaMode === 1;
    const dy = lines ? e.deltaY * 16 : e.deltaY,
      dx = lines ? e.deltaX * 16 : e.deltaX;
    const notched = lines || (Math.abs(dy) >= 50 && Number.isInteger(dy) && dx === 0);
    if (e.ctrlKey || e.metaKey || e.altKey) {
      const base = this.ease?.zoom ?? this.zoom;
      this.zoomTo(base * Math.exp(-dy * 0.0025), x, notched ? 0.45 : 0.7);
      return;
    }
    if (e.shiftKey) this.scrollY += dy;
    else {
      const d = dx + (Math.abs(dx) > Math.abs(dy) ? 0 : dy);
      if (notched) return this.scrollBy(d);
      this.stopEase();
      this.scrollX += d;
    }
    this.clampScroll();
    this.onLayout();
    this.invalidate();
  };

  // ------------------------------------------------------------------ Drag & Drop aus dem Media Pool

  private dropTarget(e: DragEvent): { frame: number; row: RowLayout | null } {
    const rect = this.canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) / this.k,
      y = (e.clientY - rect.top) / this.k;
    let frame = Math.max(0, Math.round(this.xToFrame(x)));
    if (ui().snapping) {
      const s = findSnap(snapPoints(this.tl, new Set(), [playback().frame]), [frame], this.snapThreshold());
      if (s) frame = s.at;
    }
    return { frame, row: this.rowAt(y) };
  }

  private dropZone(e: DragEvent): Track['kind'] | null {
    const rect = this.canvas.getBoundingClientRect();
    return this.newTrackZone((e.clientY - rect.top) / this.k);
  }

  private onDragOver = (e: DragEvent) => {
    const types = e.dataTransfer?.types ?? [];
    if (types.includes('application/x-zc-fx')) {
      e.preventDefault();
      e.dataTransfer!.dropEffect = 'copy';
      const rect = this.canvas.getBoundingClientRect();
      const hit = this.clipAtPoint((e.clientX - rect.left) / this.k, (e.clientY - rect.top) / this.k);
      ui().select(hit ? [hit.clip.id] : ui().selection);
      return;
    }
    if (!types.includes('application/x-zc-media') && !types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = 'copy';
    const { frame, row } = this.dropTarget(e);
    const ids = (window as unknown as { __zcDragMedia?: ID[] }).__zcDragMedia ?? [];
    const fps = this.project.settings.fps;
    const len = ids.reduce((s, id) => {
      const m = this.project.media[id];
      return s + (m ? (m.kind === 'image' ? 5 * fps : Math.round(m.duration * fps)) : 0);
    }, 0) || 5 * fps;
    const tracks = this.tl.tracks;
    const newKind = this.dropZone(e);
    const target = row?.track ?? tracks.find((t) => t.kind === 'video')!;
    this.dropGhost = { frame, trackId: target.id, len, newKind: newKind ?? undefined };
    this.invalidate();
  };

  private onDrop = async (e: DragEvent) => {
    e.preventDefault();
    const { frame, row } = this.dropTarget(e);
    this.dropGhost = null;
    this.invalidate();
    const tl = this.tl;
    const newKind = this.dropZone(e);
    const kind = newKind ?? row?.track.kind ?? 'video';
    // in den Bereich für eine neue Spur gezogen → Index hinter der letzten Spur legt sie an
    const idx = newKind ? tl.tracks.filter((t) => t.kind === kind).length : row ? tl.tracks.filter((t) => t.kind === kind).findIndex((t) => t.id === row.track.id) : 0;
    const opts = kind === 'video' ? { videoIndex: idx, audioIndex: 0 } : { videoIndex: 0, audioIndex: idx };
    const fx = e.dataTransfer?.getData('application/x-zc-fx');
    if (fx) {
      const rect = this.canvas.getBoundingClientRect();
      const hit = this.clipAtPoint((e.clientX - rect.left) / this.k, (e.clientY - rect.top) / this.k);
      if (!hit) return;
      const { kind, id } = JSON.parse(fx) as { kind: 'effect' | 'transition'; id: string };
      if (kind === 'effect') applyEffect([hit.clip.id], id);
      else {
        // Nähe zum Clipende → Übergang am Ende, sonst am Anfang
        const f = this.xToFrame((e.clientX - rect.left) / this.k);
        applyTransition([hit.clip.id], id as never, f > hit.clip.start + hit.clip.duration * 0.6 ? 'out' : 'in');
      }
      ui().select([hit.clip.id]);
      return;
    }
    const data = e.dataTransfer?.getData('application/x-zc-media');
    if (data) {
      insertMedia(JSON.parse(data), frame, { ...opts, insert: e.ctrlKey || e.metaKey });
      return;
    }
    if (e.dataTransfer?.files.length) {
      const entries = entriesFromDataTransfer(e.dataTransfer);
      const items = await importFiles(await entries);
      insertMedia(items.map((m) => m.id), frame, opts);
    }
  };
}
