/**
 * Gemeinsamer Frame-Renderer für Vorschau UND Export: löst Ebenen auf, holt die
 * passenden dekodierten Frames und übergibt alles an den Compositor.
 */
import { perf } from './perf';
import { activeNodes } from '../core/color';
import { stabAt } from '../core/motion';
import { angleView } from '../core/multicam';
import type { Project, Timeline } from '../core/types';
import type { MediaSources } from '../media/mediaSources';
import type { VideoSample } from 'mediabunny';
import { createCompositor, type Compositor, type DrawItem } from './compositor';
import { resolveLayers, type Layer } from './renderGraph';
import { renderPlaceholder, renderShape, renderSolid, renderText } from './textRenderer';
import { VideoStream } from './videoStream';

export class StreamPool {
  private streams = new Map<string, VideoStream>();
  private creating = new Map<string, Promise<VideoStream | null>>();

  /** preview = true → Proxies verwenden, sofern aktiviert */
  constructor(
    private sources: MediaSources,
    private preview = false,
  ) {}

  async get(key: string, mediaId: string): Promise<VideoStream | null> {
    const s = this.streams.get(key);
    if (s) return s;
    let p = this.creating.get(key);
    if (!p) {
      p = (this.preview ? this.sources.previewVideoTrack(mediaId) : this.sources.videoTrack(mediaId)).then((track) => {
        this.creating.delete(key);
        if (!track) return null;
        const st = new VideoStream(track);
        this.streams.set(key, st);
        return st;
      });
      this.creating.set(key, p);
    }
    return p;
  }

  /** Gibt Streams frei, die länger nicht benutzt wurden */
  gc(activeKeys: Set<string>, maxIdleMs = perf.streamIdleMs) {
    const now = performance.now();
    for (const [k, s] of this.streams) {
      if (!activeKeys.has(k) && now - s.lastUsed > maxIdleMs) {
        s.dispose();
        this.streams.delete(k);
      }
    }
    // Obergrenze: älteste ungenutzte zuerst schließen
    if (this.streams.size > perf.maxStreams) {
      const idle = [...this.streams].filter(([k]) => !activeKeys.has(k)).sort((a, b) => a[1].lastUsed - b[1].lastUsed);
      for (const [k, s] of idle.slice(0, this.streams.size - perf.maxStreams)) {
        s.dispose();
        this.streams.delete(k);
      }
    }
  }

  /** Streams einer Mediendatei verwerfen (z. B. nach Relink) */
  dropMedia(prefixMatch: (key: string) => boolean) {
    for (const [k, s] of this.streams) {
      if (prefixMatch(k)) {
        s.dispose();
        this.streams.delete(k);
      }
    }
  }

  disposeAll() {
    this.streams.forEach((s) => s.dispose());
    this.streams.clear();
  }

  get size() {
    return this.streams.size;
  }
}

export interface RenderStats {
  layers: number;
  missing: number;
}

/** Maximale Verschachtelungstiefe (Schutz vor Endlosschleifen) */
const MAX_DEPTH = 4;

type PlanItem = DrawItem & { sample?: VideoSample; nested?: Plan; matteSample?: VideoSample; matteOpts?: { threshold: number; feather: number; invert: boolean } };
interface Plan {
  items: PlanItem[];
  /** Schlüssel der Zwischenebene (verschachtelte Sequenz) */
  key: string;
}

/**
 * Zwischenebenen für verschachtelte Sequenzen: je Compound-Clip-Instanz ein
 * eigenes (transparentes) Canvas mit Compositor.
 */
export class NestedPool {
  private map = new Map<string, { comp: Compositor; used: number }>();
  constructor(private make: (w: number, h: number) => Compositor) {}
  get(key: string, w: number, h: number): Compositor {
    let e = this.map.get(key);
    if (!e) {
      e = { comp: this.make(w, h), used: 0 };
      this.map.set(key, e);
    }
    e.comp.resize(w, h);
    e.used = performance.now();
    return e.comp;
  }
  get size() {
    return this.map.size;
  }
  gc(maxIdleMs = perf.nestedIdleMs) {
    const now = performance.now();
    for (const [k, e] of this.map) {
      if (now - e.used > maxIdleMs) {
        e.comp.dispose();
        this.map.delete(k);
      }
    }
  }
}

const defaultNestedPools = new WeakMap<Compositor, NestedPool>();
export function nestedPoolFor(c: Compositor): NestedPool {
  let p = defaultNestedPools.get(c);
  if (!p) {
    p = new NestedPool((w, h) => {
      const cv = new OffscreenCanvas(w, h);
      return createCompositor(cv, {
        alpha: true,
        preserve: true,
        forceCanvas2d: c.kind === 'canvas2d',
      });
    });
    defaultNestedPools.set(c, p);
  }
  return p;
}

async function collect(project: Project, tl: Timeline, frame: number, pool: StreamPool, sources: MediaSources, active: Set<string>, stats: RenderStats, depth: number, prefix: string): Promise<Plan> {
  const { width: W, height: H } = project.settings;
  const fps = project.settings.fps;
  const layers = resolveLayers(project, tl, frame, prefix);
  const items = await Promise.all(
    layers.map(async (l: Layer): Promise<PlanItem | null> => {
      const grade = l.clip.grade ?? null;
      const base = {
        props: l.props,
        fx: l.fx,
        flipH: l.clip.flipH,
        flipV: l.clip.flipV,
        blend: l.clip.blendMode,
        grade,
        luts: activeNodes(grade).map((n) => (n.lutId ? project.luts?.[n.lutId] : undefined)),
        stab: l.clip.stab?.enabled && l.media?.motion ? stabAt(l.media.motion, l.clip.stab, l.sourceTime, (l.media.width || 16) / (l.media.height || 9)) : null,
        clipId: l.clip.id,
        chroma: l.clip.chroma ?? null,
        mask: l.clip.mask ?? null,
        seed: Math.floor(frame),
      };
      if (l.clip.kind === 'text' && l.clip.text) {
        const c = renderText(l.clip.text, W, H, l.visibleChars, l.highlightChars);
        return {
          ...base,
          source: c,
          width: W,
          height: H,
          rotation: 0,
          static: true,
          fullFrame: true,
        };
      }
      if (l.clip.kind === 'shape' && l.clip.shape) {
        const c = renderShape(l.clip.shape, W, H);
        return {
          ...base,
          source: c,
          width: W,
          height: H,
          rotation: 0,
          static: true,
          fullFrame: true,
        };
      }
      if (l.clip.kind === 'solid') {
        const c = l.clip.placeholder ? renderPlaceholder(l.clip.name, l.clip.solidColor ?? '#2a2534', W, H) : renderSolid(l.clip.solidColor ?? '#000000', W, H);
        return {
          ...base,
          source: c,
          width: W,
          height: H,
          rotation: 0,
          static: true,
          fullFrame: true,
        };
      }
      if (l.clip.kind === 'compound') {
        const src = l.clip.timelineId ? project.timelines[l.clip.timelineId] : undefined;
        if (!src || depth >= MAX_DEPTH) return null;
        // Mehrkamera: nur den gewählten Winkel; Dekoder über Schnitte hinweg weiterverwenden
        const ntl = src.multicam ? angleView(src, l.clip.angle ?? 0, l.clip.audioAngle ?? 0) : src;
        const prefix = src.multicam ? `mc:${src.id}/` : l.key + '/';
        const nested = await collect(project, ntl, l.sourceTime * fps, pool, sources, active, stats, depth + 1, prefix);
        nested.key = l.key;
        return {
          ...base,
          source: null as unknown as TexImageSource,
          nested,
          width: W,
          height: H,
          rotation: 0,
          static: false,
          fullFrame: true,
        };
      }
      const m = l.media;
      if (!m || !sources.has(m.id)) {
        stats.missing++;
        return null;
      }
      if (m.kind === 'image') {
        const bmp = await sources.image(m.id);
        if (!bmp) return null;
        return {
          ...base,
          source: bmp,
          width: bmp.width,
          height: bmp.height,
          rotation: 0,
          static: true,
        };
      }
      const key = l.key;
      active.add(key);
      const stream = await pool.get(key, m.id);
      if (!stream) return null;
      const sample = await stream.frameAt(Math.max(0, l.sourceTime));
      if (!sample) return null;
      // Hintergrund entfernen: passendes Bild des Masken-Videos
      let matteSample: VideoSample | undefined;
      const mt = l.clip.matte;
      if (mt?.enabled && sources.has(mt.mediaId)) {
        const mk = key + '#matte';
        active.add(mk);
        const ms = await pool.get(mk, mt.mediaId);
        matteSample = (await ms?.frameAt(Math.max(0, l.sourceTime - mt.offset))) ?? undefined;
      }
      return {
        ...base,
        source: null as unknown as TexImageSource,
        sample,
        matteSample,
        matteOpts: mt ? { threshold: mt.threshold, feather: mt.feather, invert: mt.invert } : undefined,
        width: sample.displayWidth,
        height: sample.displayHeight,
        rotation: sample.rotation,
        static: false,
      };
    }),
  );
  const out: PlanItem[] = [];
  items.forEach((it, i) => {
    if (!it) return;
    const l = layers[i];
    const mb = l.props.motionBlur || 0;
    if (mb > 0.001) {
      const subs = motionSamples(project, tl, frame, prefix, l, mb);
      if (subs) {
        // Mittelwert über Teilbilder: k-tes Teilbild mit Gewicht 1/(k+1) darüberlegen
        subs.forEach((props, k) =>
          out.push({
            ...it,
            props,
            fx: { ...it.fx, opacityMul: it.fx.opacityMul / (k + 1) },
            sameSource: k > 0,
          }),
        );
        return;
      }
    }
    out.push(it);
  });
  return { items: out, key: prefix };
}

const MB_SAMPLES = 8;
const MOVING: (keyof Layer['props'])[] = ['x', 'y', 'scaleX', 'scaleY', 'rotation', 'anchorX', 'anchorY'];

/** Eigenschaften zu Teilzeitpunkten innerhalb der Verschlusszeit (null = keine Bewegung) */
function motionSamples(project: Project, tl: Timeline, frame: number, prefix: string, l: Layer, shutter: number) {
  const res: Layer['props'][] = [];
  for (let k = 0; k < MB_SAMPLES; k++) {
    const t = frame + shutter * (k / (MB_SAMPLES - 1) - 0.5);
    const sub = resolveLayers(project, tl, t, prefix).find((x) => x.key === l.key);
    res.push(sub ? { ...sub.props, opacity: l.props.opacity } : l.props);
  }
  const moved = res.some((p) => MOVING.some((k) => Math.abs(p[k] - res[0][k]) > 1e-3));
  return moved ? res : null;
}

/** Synchrones Zeichnen eines Plans (Bildquellen sind nur kurz gültig) */
function draw(plan: Plan, compositor: Compositor, W: number, H: number, background: string, nestedPool: NestedPool) {
  const out: DrawItem[] = [];
  let prev: TexImageSource | null = null;
  for (const it of plan.items) {
    if (it.sameSource && prev) it.source = prev;
    else if (it.sample) it.source = it.sample.toCanvasImageSource() as TexImageSource;
    if (it.matteSample && it.matteOpts) it.matte = { source: it.matteSample.toCanvasImageSource() as TexImageSource, ...it.matteOpts };
    else if (it.nested) {
      const sub = nestedPool.get(it.nested.key, compositor.canvas.width, compositor.canvas.height);
      draw(it.nested, sub, W, H, 'transparent', nestedPool);
      it.source = sub.canvas as TexImageSource;
    }
    prev = it.source;
    out.push(it);
    stats_layers++;
  }
  compositor.render(out, W, H, background);
}
let stats_layers = 0;

/**
 * Rendert einen Frame. Rückgabe erst, wenn der Compositor gezeichnet hat.
 * Die VideoSamples gehören den Streams und bleiben bis zum nächsten Abruf gültig.
 */
export async function renderFrame(
  compositor: Compositor,
  project: Project,
  tl: Timeline,
  frame: number,
  pool: StreamPool,
  sources: MediaSources,
  nestedPool: NestedPool = nestedPoolFor(compositor),
): Promise<RenderStats> {
  const { width: W, height: H, background } = project.settings;
  const active = new Set<string>();
  const stats: RenderStats = { layers: 0, missing: 0 };
  const plan = await collect(project, tl, frame, pool, sources, active, stats, 0, '');
  // Quellen sofort verwenden (toCanvasImageSource ist nur kurz gültig) – daher
  // die Bildquellen erst jetzt synchron erzeugen und zeichnen:
  stats_layers = 0;
  draw(plan, compositor, W, H, background, nestedPool);
  stats.layers = stats_layers;
  pool.gc(active);
  nestedPool.gc();
  return stats;
}
