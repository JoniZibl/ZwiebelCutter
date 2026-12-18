/**
 * Gemeinsamer Frame-Renderer für Vorschau UND Export: löst Ebenen auf, holt die
 * passenden dekodierten Frames und übergibt alles an den Compositor.
 */
import type { Project, Timeline } from '../core/types';
import type { MediaSources } from '../media/mediaSources';
import type { VideoSample } from 'mediabunny';
import { createCompositor, type Compositor, type DrawItem } from './compositor';
import { resolveLayers, type Layer } from './renderGraph';
import { renderShape, renderSolid, renderText } from './textRenderer';
import { VideoStream } from './videoStream';

export class StreamPool {
  private streams = new Map<string, VideoStream>();
  private creating = new Map<string, Promise<VideoStream | null>>();

  /** preview = true → Proxies verwenden, sofern aktiviert */
  constructor(private sources: MediaSources, private preview = false) {}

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
  gc(activeKeys: Set<string>, maxIdleMs = 4000) {
    const now = performance.now();
    for (const [k, s] of this.streams) {
      if (!activeKeys.has(k) && now - s.lastUsed > maxIdleMs) {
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

type PlanItem = DrawItem & { sample?: VideoSample; nested?: Plan };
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
  gc(maxIdleMs = 5000) {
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
function nestedPoolFor(c: Compositor): NestedPool {
  let p = defaultNestedPools.get(c);
  if (!p) {
    p = new NestedPool((w, h) => {
      const cv = new OffscreenCanvas(w, h);
      return createCompositor(cv, { alpha: true, preserve: true, forceCanvas2d: c.kind === 'canvas2d' });
    });
    defaultNestedPools.set(c, p);
  }
  return p;
}

async function collect(
  project: Project,
  tl: Timeline,
  frame: number,
  pool: StreamPool,
  sources: MediaSources,
  active: Set<string>,
  stats: RenderStats,
  depth: number,
  prefix: string,
): Promise<Plan> {
  const { width: W, height: H } = project.settings;
  const fps = project.settings.fps;
  const layers = resolveLayers(project, tl, frame, prefix);
  const items = await Promise.all(
    layers.map(async (l: Layer): Promise<PlanItem | null> => {
      const base = {
        props: l.props,
        fx: l.fx,
        flipH: l.clip.flipH,
        flipV: l.clip.flipV,
        blend: l.clip.blendMode,
      };
      if (l.clip.kind === 'text' && l.clip.text) {
        const c = renderText(l.clip.text, W, H, l.visibleChars);
        return { ...base, source: c, width: W, height: H, rotation: 0, static: true, fullFrame: true };
      }
      if (l.clip.kind === 'shape' && l.clip.shape) {
        const c = renderShape(l.clip.shape, W, H);
        return { ...base, source: c, width: W, height: H, rotation: 0, static: true, fullFrame: true };
      }
      if (l.clip.kind === 'solid') {
        const c = renderSolid(l.clip.solidColor ?? '#000000', W, H);
        return { ...base, source: c, width: W, height: H, rotation: 0, static: true, fullFrame: true };
      }
      if (l.clip.kind === 'compound') {
        const ntl = l.clip.timelineId ? project.timelines[l.clip.timelineId] : undefined;
        if (!ntl || depth >= MAX_DEPTH) return null;
        const nested = await collect(project, ntl, l.sourceTime * fps, pool, sources, active, stats, depth + 1, l.key + '/');
        nested.key = l.key;
        return { ...base, source: null as unknown as TexImageSource, nested, width: W, height: H, rotation: 0, static: false, fullFrame: true };
      }
      const m = l.media;
      if (!m || !sources.has(m.id)) {
        stats.missing++;
        return null;
      }
      if (m.kind === 'image') {
        const bmp = await sources.image(m.id);
        if (!bmp) return null;
        return { ...base, source: bmp, width: bmp.width, height: bmp.height, rotation: 0, static: true };
      }
      const key = l.key;
      active.add(key);
      const stream = await pool.get(key, m.id);
      if (!stream) return null;
      const sample = await stream.frameAt(Math.max(0, l.sourceTime));
      if (!sample) return null;
      return {
        ...base,
        source: null as unknown as TexImageSource,
        sample,
        width: sample.displayWidth,
        height: sample.displayHeight,
        rotation: sample.rotation,
        static: false,
      };
    }),
  );
  return { items: items.filter((x): x is PlanItem => !!x), key: prefix };
}

/** Synchrones Zeichnen eines Plans (Bildquellen sind nur kurz gültig) */
function draw(plan: Plan, compositor: Compositor, W: number, H: number, background: string, nestedPool: NestedPool) {
  const out: DrawItem[] = [];
  for (const it of plan.items) {
    if (it.sample) it.source = it.sample.toCanvasImageSource() as TexImageSource;
    else if (it.nested) {
      const sub = nestedPool.get(it.nested.key, compositor.canvas.width, compositor.canvas.height);
      draw(it.nested, sub, W, H, 'transparent', nestedPool);
      it.source = sub.canvas as TexImageSource;
    }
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
