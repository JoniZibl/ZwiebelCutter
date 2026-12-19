/**
 * Schichten-Ansicht in 3D: jede Videospur wird einzeln (mit Transparenz) gerendert und
 * räumlich aufgefächert – so sieht man, was über was liegt. Klick auf eine Schicht wählt den Clip.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { clipAt } from '../../core/timelineOps';
import type { Project, Timeline } from '../../core/types';
import { createCompositor, type Compositor } from '../../engine/compositor';
import { renderFrame, StreamPool } from '../../engine/frameRenderer';
import { mediaSources } from '../../media/registry';
import { usePlaybackStore } from '../../state/playbackStore';
import { useProjectStore } from '../../state/projectStore';
import { ui, useUiStore } from '../../state/uiStore';
import { Icon } from '../common/Icon';

const MAX_LAYERS = 8;
const RW = 640;

interface Layer {
  trackId: string;
  name: string;
  clipId: string | null;
  clipName: string;
}

/** Spur-Timeline: nur diese eine Videospur */
const onlyTrack = (tl: Timeline, id: string): Timeline => ({
  ...tl,
  tracks: tl.tracks.filter((x) => x.id === id),
  clips: Object.fromEntries(Object.entries(tl.clips).filter(([, c]) => c.trackId === id)),
});

export function Layers3D() {
  const t = useT();
  const open = useUiStore((s) => s.layers3d);
  if (!open) return null;
  return <Stage onClose={() => ui().set({ layers3d: false })} t={t} />;
}

function Stage({ onClose, t }: { onClose: () => void; t: ReturnType<typeof useT> }) {
  const project = useProjectStore((s) => s.project);
  const tl = project.timelines[project.activeTimelineId];
  const frame = usePlaybackStore((s) => s.frame);
  const selection = useUiStore((s) => s.selection);
  const root = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 450 });
  const [spread, setSpread] = useState(0);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const canvases = useRef(new Map<string, HTMLCanvasElement>());
  const engine = useRef<{ comp: Compositor; pools: Map<string, StreamPool> } | null>(null);
  const job = useRef<{ running: boolean; again: boolean }>({ running: false, again: false });

  // Videospuren von unten (V1) nach oben; ausgeblendete Spuren bleiben weg
  const layers: Layer[] = useMemo(() => {
    const vt = tl.tracks.filter((x) => x.kind === 'video' && !x.muted);
    return vt
      .slice(0, MAX_LAYERS)
      .map((tr) => {
        const c = clipAt(tl, tr.id, frame);
        return { trackId: tr.id, name: tr.name, clipId: c?.id ?? null, clipName: c?.name ?? '' };
      });
  }, [tl, frame]);

  const aspect = project.settings.width / project.settings.height;
  // Ebenengröße passend zur Bühne
  // eigene Zeigerereignisse: nichts davon soll den Viewer darunter erreichen (Verschieben, Auswahl)
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const stop = (e: Event) => e.stopPropagation();
    const click = (e: MouseEvent) => {
      e.stopPropagation();
      const id = (e.target as HTMLElement).closest<HTMLElement>('[data-clip]')?.dataset.clip;
      if (id) ui().select([id]);
    };
    el.addEventListener('pointerdown', stop);
    el.addEventListener('click', click);
    return () => {
      el.removeEventListener('pointerdown', stop);
      el.removeEventListener('click', click);
    };
  }, []);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const lw = Math.min(size.w * 0.52, size.h * 0.62 * aspect);
  const lh = lw / aspect;
  const gap = Math.min(140, (size.h * 0.55) / Math.max(1, layers.length));

  // Auffächern beim Öffnen
  useEffect(() => {
    const r = requestAnimationFrame(() => setSpread(1));
    return () => cancelAnimationFrame(r);
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [onClose]);

  // Compositor + Decoder je Spur; beim Schließen freigeben
  useEffect(() => {
    const c = new OffscreenCanvas(RW, Math.round(RW / aspect));
    const comp = createCompositor(c, { alpha: true });
    engine.current = { comp, pools: new Map() };
    return () => {
      for (const p of engine.current?.pools.values() ?? []) p.disposeAll();
      comp.dispose();
      engine.current = null;
    };
  }, [aspect]);

  // Rendern (nur die jeweils neueste Anforderung, nie parallel)
  useEffect(() => {
    const run = async () => {
      const e = engine.current;
      if (!e) return;
      if (job.current.running) {
        job.current.again = true;
        return;
      }
      job.current.running = true;
      try {
        const p: Project = { ...project, settings: { ...project.settings, background: 'transparent' } };
        const h = Math.round(RW / aspect);
        e.comp.resize(RW, h);
        for (const L of layers) {
          const cv = canvases.current.get(L.trackId);
          if (!cv) continue;
          let pool = e.pools.get(L.trackId);
          if (!pool) e.pools.set(L.trackId, (pool = new StreamPool(mediaSources, true)));
          const ctx = cv.getContext('2d')!;
          if (!L.clipId) {
            ctx.clearRect(0, 0, cv.width, cv.height);
            continue;
          }
          await renderFrame(e.comp, p, onlyTrack(tl, L.trackId), frame, pool, mediaSources);
          if (engine.current !== e) return;
          if (cv.width !== RW || cv.height !== h) {
            cv.width = RW;
            cv.height = h;
          }
          ctx.clearRect(0, 0, RW, h);
          ctx.drawImage(e.comp.canvas, 0, 0);
        }
      } catch (err) {
        console.warn('Schichten', err);
      } finally {
        job.current.running = false;
        if (job.current.again) {
          job.current.again = false;
          setTimeout(() => void run(), 0);
        }
      }
    };
    const id = setTimeout(() => void run(), 30);
    return () => clearTimeout(id);
  }, [layers, project, tl, frame, aspect]);

  const n = layers.length;
  const sel = new Set(selection);
  return (
    <div
      ref={root}
      data-testid="layers3d"
      className="zc-fade absolute inset-0 z-30 touch-none overflow-hidden bg-[#0c050b] bg-[radial-gradient(ellipse_at_50%_40%,rgb(var(--zc-glow)/0.16),transparent_70%)]"
      onPointerMove={(e) => {
        const r = root.current!.getBoundingClientRect();
        setTilt({ x: (e.clientX - r.left) / r.width - 0.5, y: (e.clientY - r.top) / r.height - 0.5 });
      }}
      onWheel={(e) => {
        e.stopPropagation();
        setSpread((s) => Math.min(2, Math.max(0.2, s - e.deltaY * 0.002)));
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div className="absolute left-4 top-3 z-10 flex items-center gap-2">
        <span className="zc-display whitespace-nowrap text-[1.1rem] font-bold">{t('l3.title')}</span>
        <span className="text-[0.88rem] text-fg3 max-md:hidden">{t('l3.hint')}</span>
      </div>
      <button data-testid="layers3d-close" className="absolute right-3 top-3 z-10 flex h-8 items-center gap-1.5 rounded-full bg-bg3/80 px-3 text-[0.9rem] font-semibold hover:bg-bg3" onClick={onClose}>
        <Icon name="close" size={12} /> {t('l3.close')}
      </button>
      {!n && <div className="absolute inset-0 flex items-center justify-center text-fg3">{t('l3.empty')}</div>}
      <div className="absolute inset-0 flex items-center justify-center" style={{ perspective: `${Math.max(900, size.w * 1.4)}px` }}>
        <div
          className="relative"
          style={{
            width: lw,
            height: lh,
            transformStyle: 'preserve-3d',
            transition: 'transform 700ms cubic-bezier(.2,.8,.2,1)',
            transform: `translateY(${(gap * (n - 1) * spread) / 2.6}px) rotateX(${54 - tilt.y * 14}deg) rotateZ(${-32 + tilt.x * 18}deg)`,
          }}
        >
          {/* Bodenplatte: Hintergrundfarbe des Projekts */}
          <div className="absolute inset-0 rounded-[6px] border border-white/10" style={{ background: project.settings.background === 'transparent' ? 'transparent' : project.settings.background, transform: `translateZ(${-gap * 0.6 * spread}px)`, opacity: 0.9 }} />
          {layers.map((L, i) => {
            const active = L.clipId && sel.has(L.clipId);
            return (
              <div
                key={L.trackId}
                data-testid={`layer-${i}`}
                className={`group absolute inset-0 cursor-pointer rounded-[6px] transition-[transform,box-shadow] duration-700 [transition-timing-function:cubic-bezier(.2,.8,.2,1)] ${
                  active ? 'shadow-[0_0_0_2px_rgb(var(--zc-accent)),0_0_40px_rgb(var(--zc-glow)/0.5)]' : 'shadow-[0_0_0_1px_rgb(255_255_255/0.18)] hover:shadow-[0_0_0_2px_rgb(255_255_255/0.6)]'
                }`}
                style={{ transform: `translateZ(${i * gap * spread}px)`, background: 'rgb(255 255 255 / 0.03)' }}
                data-clip={L.clipId ?? ''}
              >
                <canvas
                  ref={(el) => {
                    if (el) canvases.current.set(L.trackId, el);
                    else canvases.current.delete(L.trackId);
                  }}
                  className="h-full w-full rounded-[6px]"
                />
                <div className="pointer-events-none absolute -left-1 top-0 flex flex-col items-end pr-2 text-right" style={{ transform: 'translateX(-100%) rotateZ(32deg)' }}>
                  <span className={`zc-display rounded-full px-2 py-0.5 text-[0.85rem] font-bold ${active ? 'bg-accent text-white' : 'bg-black/70 text-fg'}`}>{L.name}</span>
                  <span className="mt-0.5 max-w-[12rem] truncate text-[0.78rem] text-fg2">{L.clipName || t('l3.emptyLayer')}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
