/**
 * Gemeinsamer Frame-Renderer für Vorschau UND Export: löst Ebenen auf, holt die
 * passenden dekodierten Frames und übergibt alles an den Compositor.
 */
import type { Project, Timeline } from '../core/types';
import type { MediaSources } from '../media/mediaSources';
import type { VideoSample } from 'mediabunny';
import type { Compositor, DrawItem } from './compositor';
import { resolveLayers, type Layer } from './renderGraph';
import { renderSolid, renderText } from './textRenderer';
import { VideoStream } from './videoStream';

export class StreamPool {
  private streams = new Map<string, VideoStream>();
  private creating = new Map<string, Promise<VideoStream | null>>();

  constructor(private sources: MediaSources) {}

  async get(key: string, mediaId: string): Promise<VideoStream | null> {
    const s = this.streams.get(key);
    if (s) return s;
    let p = this.creating.get(key);
    if (!p) {
      p = this.sources.videoTrack(mediaId).then((track) => {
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
): Promise<RenderStats> {
  const { width: W, height: H, background } = project.settings;
  const layers = resolveLayers(project, tl, frame);
  const active = new Set<string>();
  let missing = 0;
  const items = await Promise.all(
    layers.map(async (l: Layer): Promise<(DrawItem & { sample?: VideoSample }) | null> => {
      const base = {
        props: l.props,
        fx: l.fx,
        flipH: l.clip.flipH,
        flipV: l.clip.flipV,
        blend: l.clip.blendMode,
      };
      if (l.clip.kind === 'text' && l.clip.text) {
        const c = renderText(l.clip.text, W, H);
        return { ...base, source: c, width: W, height: H, rotation: 0, static: true, fullFrame: true };
      }
      if (l.clip.kind === 'solid') {
        const c = renderSolid(l.clip.solidColor ?? '#000000', W, H);
        return { ...base, source: c, width: W, height: H, rotation: 0, static: true, fullFrame: true };
      }
      const m = l.media;
      if (!m || !sources.has(m.id)) {
        missing++;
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
  // Quellen sofort verwenden (toCanvasImageSource ist nur kurz gültig) – daher
  // die Bildquellen erst jetzt synchron erzeugen:
  const drawItems: DrawItem[] = [];
  for (const it of items) {
    if (!it) continue;
    if (it.sample) it.source = it.sample.toCanvasImageSource() as TexImageSource;
    drawItems.push(it);
  }
  compositor.render(drawItems, W, H, background);
  pool.gc(active);
  return { layers: drawItems.length, missing };
}
