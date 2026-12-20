import { textBounds } from '../../engine/textRenderer';
import { useEffect, useRef, useState } from 'react';
import { propsAt } from '../../core/keyframes';
import { formatTimecode, parseTimecode } from '../../core/time';
import { clipEnd, timelineDuration } from '../../core/timelineOps';
import type { Clip } from '../../core/types';
import { layerGeometry } from '../../engine/compositor';
import { engine } from '../../engine/playbackEngine';
import { useT } from '../../i18n';
import { setClipProps } from '../../state/actions';
import { viewerView } from '../../state/commands';
import { playback, usePlaybackStore } from '../../state/playbackStore';
import { getProject, useProjectStore, useSettings, useTimeline } from '../../state/projectStore';
import { useUiStore, ui, type PreviewQuality } from '../../state/uiStore';
import { IconButton, Select } from '../common/controls';
import { Icon } from '../common/Icon';
import { Layers3D } from '../magic/Layers3D';
import { MulticamOverlay, MulticamToggle } from '../multicam/MulticamUi';
import { Aurora } from '../common/Brand';
import * as A from '../../state/actions';
import { closePreviewWindow, focusPreviewWindow, hasSecondScreen, openPreviewWindow, previewWindowSupported } from './PreviewWindow';

export function Viewer({ compact = false }: { compact?: boolean }) {
  const t = useT();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const settings = useSettings();
  const [box, setBox] = useState({ w: 0, h: 0 });
  const quality = useUiStore((s) => s.previewQuality);
  const autoQ = useUiStore((s) => s.autoQuality);
  const proxies = useUiStore((s) => s.useProxies);
  const safe = useUiStore((s) => s.showSafeAreas);
  const grid = useUiStore((s) => s.showGrid);
  const checker = useUiStore((s) => s.showTransparency);
  const layers3d = useUiStore((s) => s.layers3d);
  const compare = useUiStore((s) => s.compare);
  const easy = useUiStore((s) => s.mode === 'easy');
  const popped = useUiStore((s) => s.previewWindow);

  useEffect(() => {
    if (popped) {
      viewerView.fullscreen = () => focusPreviewWindow();
      return;
    }
    const c = canvasRef.current!;
    engine.attach(c);
    engine.requestRender(playback().frame, true);
    viewerView.fullscreen = () => {
      if (document.fullscreenElement) document.exitFullscreen();
      else rootRef.current?.requestFullscreen();
    };
    return () => engine.detach(c);
  }, [popped]);

  useViewerPinch(boxRef);

  useEffect(() => {
    const ro = new ResizeObserver(() => {
      if (!boxRef.current) return;
      const r = boxRef.current.getBoundingClientRect();
      setBox({ w: r.width, h: r.height });
    });
    ro.observe(boxRef.current!);
    return () => ro.disconnect();
  }, []);

  // Darstellungsgröße (Seitenverhältnis des Projekts)
  const aspect = settings.width / settings.height;
  let dw = box.w - 16,
    dh = dw / aspect;
  if (dh > box.h - 16) {
    dh = box.h - 16;
    dw = dh * aspect;
  }
  dw = Math.max(0, dw);
  dh = Math.max(0, dh);
  const stageEmpty = useProjectStore((s) => Object.keys(s.project.timelines[s.project.activeTimelineId].clips).length === 0);

  return (
    <div ref={rootRef} className="flex h-full min-h-0 flex-col bg-[radial-gradient(ellipse_at_50%_45%,rgb(var(--zc-glow)/0.07),transparent_70%)]">
      <div ref={boxRef} className="relative min-h-0 flex-1 touch-none overflow-hidden" onDoubleClick={() => viewerView.fullscreen()}>
        {/* Ruhige, fließende Farbverläufe – lebendig nur, solange die Bühne leer ist */}
        <Aurora still={!stageEmpty} className={stageEmpty ? '' : 'opacity-50'} />
        {popped ? (
          <PoppedOut />
        ) : (
          <div className={`absolute ${stageEmpty ? 'opacity-0' : 'shadow-[0_0_0_1px_rgb(var(--zc-skin-hi)/0.07),0_18px_50px_-10px_rgb(0_0_0/0.8)]'} ${checker ? 'checker' : 'bg-black'}`} style={{ left: (box.w - dw) / 2, top: (box.h - dh) / 2, width: dw, height: dh }}>
            <canvas ref={canvasRef} className="h-full w-full" style={{ imageRendering: quality < 0.5 ? 'pixelated' : 'auto' }} />
            <Overlay w={dw} h={dh} safe={safe} grid={grid} />
            {compare > 0 && <CompareSplit x={compare} w={dw} />}
            <ColorPicker w={dw} h={dh} />
            <MulticamOverlay />
          </div>
        )}
        {!popped && <EmptyStage compact={compact} />}
        <FpsBadge />
        <Layers3D />
      </div>
      <Transport compact={compact} easy={easy} />
      {!compact && (
        <div className="flex h-8 shrink-0 items-center gap-2 border-t border-[rgb(var(--zc-skin-hi)/0.05)] bg-black/15 px-2.5 text-fg2">
          <span>{t('viewer.quality')}</span>
          <Select<PreviewQuality>
            value={quality}
            onChange={(v) => ui().set({ previewQuality: v })}
            options={[
              { value: 1, label: '100 %' },
              { value: 0.5, label: '50 %' },
              { value: 0.25, label: '25 %' },
              { value: 0.125, label: '12,5 %' },
            ]}
          />
          <label className="flex items-center gap-1" title={t('viewer.autoQualityTip')}>
            <input type="checkbox" checked={autoQ} onChange={(e) => ui().set({ autoQuality: e.target.checked })} /> {t('viewer.auto')}
          </label>
          <label className="flex items-center gap-1" title={t('viewer.proxyTip')}>
            <input type="checkbox" checked={proxies} onChange={(e) => ui().set({ useProxies: e.target.checked })} /> {t('viewer.proxy')}
          </label>
          <div className="flex-1" />
          <MulticamToggle />
          <IconButton icon="layers" title={t('l3.title')} active={layers3d} onClick={() => ui().set({ layers3d: !layers3d })} />
          <IconButton icon="compare" title={t('viewer.compare')} active={compare > 0} onClick={() => ui().set({ compare: compare > 0 ? 0 : 0.5 })} />
          <IconButton icon="safe" title={t('viewer.safeAreas')} active={safe} onClick={() => ui().set({ showSafeAreas: !safe })} />
          <IconButton icon="grid" title={t('viewer.grid')} active={grid} onClick={() => ui().set({ showGrid: !grid })} />
          <IconButton icon="image" title={t('viewer.transparency')} active={checker} onClick={() => ui().set({ showTransparency: !checker })} />
          {previewWindowSupported() && (
            <IconButton icon={popped ? 'popin' : 'popout'} title={popped ? t('pw.back') : t('pw.openTip')} active={popped} onClick={() => (popped ? closePreviewWindow() : openPreviewWindow())} />
          )}
          <IconButton icon="fullscreen" title={`${t('cmd.fullscreen')} (F)`} onClick={() => viewerView.fullscreen()} />
        </div>
      )}
    </div>
  );
}

/** Platzhalter im Hauptfenster, solange die Vorschau im eigenen Fenster läuft */
function PoppedOut() {
  const t = useT();
  return (
    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center px-6 text-center" data-testid="pw-placeholder">
      <div className="flex h-16 w-16 items-center justify-center rounded-[20px] border border-[rgb(var(--zc-skin-hi)/0.12)] bg-[rgb(var(--zc-skin-hi)/0.05)] text-accenthi backdrop-blur-md">
        <Icon name="screen2" size={28} />
      </div>
      <div className="zc-display mt-3 text-[1.35rem] font-bold tracking-[-0.02em]">{t('pw.here')}</div>
      <div className="mt-1.5 max-w-[30rem] text-[0.95rem] leading-relaxed text-fg2">{t('pw.hereHint')}</div>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <button className="zc-raised zc-display h-9 rounded-full px-4 font-semibold" onClick={() => focusPreviewWindow()}>
          {t('pw.show')}
        </button>
        {hasSecondScreen() && (
          <button className="zc-raised zc-display h-9 rounded-full px-4 font-semibold" onClick={() => openPreviewWindow({ screen2: true })}>
            {t('pw.otherScreen')}
          </button>
        )}
        <button className="zc-primary zc-display h-9 rounded-full px-4 font-bold" data-testid="pw-placeholder-back" onClick={() => closePreviewWindow()}>
          {t('pw.back')}
        </button>
      </div>
    </div>
  );
}

/** Pipette: Klick ins Bild liefert die Farbe an ui().colorPick (Mittel aus 5×5 Pixeln) */
function ColorPicker({ w, h }: { w: number; h: number }) {
  const t = useT();
  const pick = useUiStore((s) => s.colorPick);
  useEffect(() => {
    if (!pick) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && ui().set({ colorPick: null });
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [pick]);
  if (!pick) return null;
  return (
    <div
      className="absolute inset-0 z-10 cursor-crosshair outline outline-2 outline-accent"
      data-testid="color-picker"
      onPointerDown={async (e) => {
        e.stopPropagation();
        const r = e.currentTarget.getBoundingClientRect();
        const cw = Math.max(1, Math.round(w)),
          ch = Math.max(1, Math.round(h));
        const c = document.createElement('canvas');
        c.width = cw;
        c.height = ch;
        if (!(await engine.grab(c))) return;
        const x = Math.round(((e.clientX - r.left) / r.width) * cw),
          y = Math.round(((e.clientY - r.top) / r.height) * ch);
        const d = c.getContext('2d')!.getImageData(Math.max(0, x - 2), Math.max(0, y - 2), 5, 5).data;
        let R = 0,
          G = 0,
          B = 0,
          n = 0;
        for (let i = 0; i < d.length; i += 4) {
          R += d[i];
          G += d[i + 1];
          B += d[i + 2];
          n++;
        }
        ui().set({ colorPick: null });
        if (n) pick(R / n / 255, G / n / 255, B / n / 255);
      }}
    >
      <div className="pointer-events-none absolute left-1/2 top-2 -translate-x-1/2 rounded-md bg-black/70 px-2 py-1 text-[0.88rem] text-white">{t('qual.pickHint')}</div>
    </div>
  );
}

function FpsBadge() {
  const t = useT();
  const fps = usePlaybackStore((s) => s.measuredFps);
  const playing = usePlaybackStore((s) => s.playing);
  const eq = usePlaybackStore((s) => s.effectiveQuality);
  const q = useUiStore((s) => s.previewQuality);
  const target = useSettings().fps;
  if (!playing) return null;
  const ok = fps >= Math.min(target, 60) * 0.9;
  return (
    <div className="pointer-events-none absolute right-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 font-mono text-[0.8rem]" title={t('viewer.fpsTip')}>
      <span className={ok ? 'text-ok' : 'text-warn'}>{fps.toFixed(1)} fps</span>
      {eq !== q && <span className="ml-1.5 text-warn">{Math.round(eq * 100)} %</span>}
    </div>
  );
}

function Transport({ compact, easy }: { compact: boolean; easy: boolean }) {
  const t = useT();
  const frame = usePlaybackStore((s) => s.frame);
  const playing = usePlaybackStore((s) => s.playing);
  const rate = usePlaybackStore((s) => s.rate);
  const fps = useSettings().fps;
  const tl = useTimeline();
  const dur = timelineDuration(tl);
  const [edit, setEdit] = useState<string | null>(null);
  const big = easy;
  return (
    <div className={`flex shrink-0 items-center gap-1 border-t border-[rgb(var(--zc-skin-hi)/0.05)] bg-black/10 px-2.5 ${big ? 'h-12' : 'h-10'}`}>
      {edit !== null ? (
        <input
          autoFocus
          className="zc-input tc w-[8.32rem] text-[1.04rem]"
          value={edit}
          onChange={(e) => setEdit(e.target.value)}
          onBlur={() => setEdit(null)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
              const f = parseTimecode(edit, fps);
              if (f != null) engine.seek(f);
              setEdit(null);
            }
            if (e.key === 'Escape') setEdit(null);
          }}
        />
      ) : (
        <button className="tc w-[8.32rem] text-left text-[1.04rem] text-accenthi hover:text-white" title={t('viewer.timecodeTip')} onClick={() => setEdit(formatTimecode(frame, fps))}>
          {formatTimecode(frame, fps)}
        </button>
      )}
      <div className="flex flex-1 items-center justify-center gap-0.5">
        <IconButton big={big} icon="prev" title={t('cmd.home')} onClick={() => engine.seek(0)} />
        {!compact && <IconButton big={big} icon="rewind" title={`${t('cmd.shuttleBack')} (J)`} active={playing && rate < 0} onClick={() => engine.shuttle(-1)} />}
        <IconButton big={big} icon="stepBack" title={`${t('cmd.prevFrame')} (←)`} onClick={() => engine.step(-1)} />
        <button
          title={`${t('cmd.playPause')} (Leertaste)`}
          onClick={() => engine.togglePlay()}
          className={`zc-primary mx-1.5 flex items-center justify-center rounded-full outline outline-1 outline-offset-[3px] outline-accent/35 ${big ? 'h-10 w-10' : 'h-8 w-8'}`}
        >
          {playing && rate === 1 ? (
            <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
              <rect x="2" y="1.5" width="3" height="9" />
              <rect x="7" y="1.5" width="3" height="9" />
            </svg>
          ) : (
            <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" className="translate-x-[1px]">
              <path d="M3 1.5v9l7.5-4.5z" />
            </svg>
          )}
        </button>
        <IconButton big={big} icon="stepFwd" title={`${t('cmd.nextFrame')} (→)`} onClick={() => engine.step(1)} />
        {!compact && <IconButton big={big} icon="forward" title={`${t('cmd.shuttleForward')} (L)`} active={playing && rate > 1} onClick={() => engine.shuttle(1)} />}
        <IconButton big={big} icon="next" title={t('cmd.end')} onClick={() => engine.seek(Math.max(0, dur - 1))} />
        {playing && rate !== 1 && <span className="ml-1 font-mono text-[0.88rem] text-warn">{rate}×</span>}
      </div>
      <span className="tc w-[8.32rem] text-right text-[0.88rem] text-fg3" title={t('viewer.duration')}>
        {formatTimecode(dur, fps)}
      </span>
    </div>
  );
}

/**
 * Overlay: Safe Areas, Raster und Transformationsrahmen des ausgewählten
 * Clips. Ziehen verschiebt, Eckpunkte skalieren, oberer Griff rotiert.
 */
/** Vorher/Nachher-Trennlinie (ziehbar) */
function CompareSplit({ x, w }: { x: number; w: number }) {
  const t = useT();
  return (
    <div className="pointer-events-none absolute inset-0">
      <div className="absolute left-2 top-2 rounded-md bg-black/60 px-2 py-0.5 text-[0.88rem] text-white">{t('viewer.before')}</div>
      <div className="absolute right-2 top-2 rounded-md bg-black/60 px-2 py-0.5 text-[0.88rem] text-white">{t('viewer.after')}</div>
      <div
        className="pointer-events-auto absolute inset-y-0 -ml-2 flex w-4 cursor-ew-resize justify-center"
        style={{ left: x * w }}
        onPointerDown={(e) => {
          e.stopPropagation();
          const el = e.currentTarget.parentElement!;
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          const move = (ev: PointerEvent) => {
            const r = el.getBoundingClientRect();
            ui().set({ compare: Math.max(0.01, Math.min(0.99, (ev.clientX - r.left) / r.width)) });
          };
          const up = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
          };
          window.addEventListener('pointermove', move);
          window.addEventListener('pointerup', up);
        }}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <div className="h-full w-0.5 bg-white/85 shadow-[0_0_4px_rgba(0,0,0,0.6)]" />
        <div className="absolute top-1/2 -mt-3 h-6 w-6 rounded-full border-2 border-white bg-black/50" />
      </div>
    </div>
  );
}

const COARSE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
let pinching = false;

/** ausgewählter, am Playhead sichtbarer Clip einer Videospur */
function selectedVisual(): Clip | undefined {
  const p = getProject();
  const tl = p.timelines[p.activeTimelineId];
  const frame = playback().frame;
  const vTracks = new Set(tl.tracks.filter((x) => x.kind === 'video').map((x) => x.id));
  return ui()
    .selection.map((id) => tl.clips[id])
    .find((c) => c && vTracks.has(c.trackId) && frame >= c.start && frame < clipEnd(c));
}

/** Zwei Finger im Viewer: ausgewählten Clip skalieren und drehen (rastet bei 0° ein) */
function useViewerPinch(ref: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const pts = new Map<number, { x: number; y: number }>();
    let g: { id: string; d0: number; a0: number; sx: number; sy: number; rot: number } | null = null;
    const geo = () => {
      const [a, b] = [...pts.values()];
      return { d: Math.max(8, Math.hypot(b.x - a.x, b.y - a.y)), ang: Math.atan2(b.y - a.y, b.x - a.x) };
    };
    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size !== 2) return;
      const clip = selectedVisual();
      if (!clip) return;
      const p0 = propsAt(clip, playback().frame - clip.start);
      const { d, ang } = geo();
      g = { id: clip.id, d0: d, a0: ang, sx: p0.scaleX, sy: p0.scaleY, rot: p0.rotation };
      pinching = true;
      useProjectStore.getState().beginGesture();
    };
    const move = (e: PointerEvent) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!g || pts.size < 2) return;
      const { d, ang } = geo();
      const f = d / g.d0;
      let r = g.rot + ((ang - g.a0) * 180) / Math.PI;
      if (Math.abs(r - Math.round(r / 90) * 90) < 4) r = Math.round(r / 90) * 90;
      setClipProps([g.id], { scaleX: Math.max(0.01, g.sx * f), scaleY: Math.max(0.01, g.sy * f), rotation: Math.round(r * 10) / 10 }, true);
    };
    const up = (e: PointerEvent) => {
      pts.delete(e.pointerId);
      if (g && pts.size < 2) {
        g = null;
        useProjectStore.getState().endGesture('Transformation');
      }
      if (pts.size === 0) pinching = false;
    };
    el.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      el.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [ref]);
}

function Overlay({ w, h, safe, grid }: { w: number; h: number; safe: boolean; grid: boolean }) {
  const settings = useSettings();
  const selection = useUiStore((s) => s.selection);
  const frame = usePlaybackStore((s) => s.frame);
  const tl = useTimeline();
  const page = useUiStore((s) => s.page);
  const k = w / settings.width;
  // ausgewählter, am Playhead sichtbarer Videoclip
  const vTracks = new Set(tl.tracks.filter((x) => x.kind === 'video').map((x) => x.id));
  const clip: Clip | undefined = selection.map((id) => tl.clips[id]).find((c) => c && vTracks.has(c.trackId) && frame >= c.start && frame < clipEnd(c));
  let handles = null;
  if (clip && page !== 'color') {
    const p = getProject();
    const m = clip.mediaId ? p.media[clip.mediaId] : undefined;
    const fullFrame = clip.kind !== 'media';
    const width = fullFrame ? settings.width : m?.width || settings.width;
    const height = fullFrame ? settings.height : m?.height || settings.height;
    const props = propsAt(clip, frame - clip.start);
    const geo = layerGeometry(
      { source: null as unknown as TexImageSource, width, height, rotation: 0, props, fx: { fadeAmount: 0, fadeColor: [0, 0, 0], wipe: 1, offsetX: 0, scaleMul: 1, opacityMul: 1, blurAdd: 0 }, flipH: false, flipV: false, blend: 'normal', static: true, fullFrame },
      settings.width,
      settings.height,
      clip.kind === 'text' && clip.text ? textBounds(clip.text) : clip.kind === 'shape' && clip.shape ? [-clip.shape.width / 2, -clip.shape.height / 2, clip.shape.width / 2, clip.shape.height / 2] : undefined,
    );
    const pt = (c: [number, number]) => [(c[0] + settings.width / 2) * k, (c[1] + settings.height / 2) * k] as const;
    const [a, b, c2, d] = geo.corners.map(pt);
    const poly = [a, b, d, c2].map((q) => q.join(',')).join(' ');
    const cx = (a[0] + d[0]) / 2,
      cy = (a[1] + d[1]) / 2;
    const topMid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const;
    const rad = (props.rotation * Math.PI) / 180;
    const coarse = COARSE;
    const hs = coarse ? 9 : 4;
    const rotHandle = [topMid[0] + Math.sin(rad) * (coarse ? 34 : 22), topMid[1] - Math.cos(rad) * (coarse ? 34 : 22)] as const;

    const startDrag = (e: React.PointerEvent, mode: 'move' | 'scale' | 'rotate') => {
      e.stopPropagation();
      e.preventDefault();
      const x0 = e.clientX,
        y0 = e.clientY;
      const p0 = { ...props };
      const store = useProjectStore.getState();
      store.beginGesture();
      const svg = (e.currentTarget as SVGElement).ownerSVGElement!.getBoundingClientRect();
      const centerScreen = { x: svg.left + cx, y: svg.top + cy };
      const dist0 = Math.hypot(x0 - centerScreen.x, y0 - centerScreen.y) || 1;
      const ang0 = Math.atan2(y0 - centerScreen.y, x0 - centerScreen.x);
      const move = (ev: PointerEvent) => {
        if (pinching) return;
        if (mode === 'move') {
          setClipProps([clip.id], { x: Math.round(p0.x + (ev.clientX - x0) / k), y: Math.round(p0.y + (ev.clientY - y0) / k) }, true);
        } else if (mode === 'scale') {
          const dist = Math.hypot(ev.clientX - centerScreen.x, ev.clientY - centerScreen.y);
          const f = dist / dist0;
          setClipProps([clip.id], { scaleX: Math.max(0.01, p0.scaleX * f), scaleY: Math.max(0.01, p0.scaleY * f) }, true);
        } else {
          const ang = Math.atan2(ev.clientY - centerScreen.y, ev.clientX - centerScreen.x);
          let r = p0.rotation + ((ang - ang0) * 180) / Math.PI;
          if (ev.shiftKey) r = Math.round(r / 15) * 15;
          setClipProps([clip.id], { rotation: Math.round(r * 10) / 10 }, true);
        }
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        useProjectStore.getState().endGesture('Transformation');
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    };
    handles = (
      <g>
        <polygon points={poly} fill="transparent" stroke="var(--zc-accenthi)" strokeWidth={1} style={{ cursor: 'move', pointerEvents: 'all' }} onPointerDown={(e) => startDrag(e, 'move')} />
        <line x1={topMid[0]} y1={topMid[1]} x2={rotHandle[0]} y2={rotHandle[1]} stroke="var(--zc-accenthi)" />
        <circle cx={rotHandle[0]} cy={rotHandle[1]} r={coarse ? 11 : 5} fill="var(--zc-bg0)" stroke="var(--zc-accenthi)" style={{ cursor: 'grab', pointerEvents: 'all' }} onPointerDown={(e) => startDrag(e, 'rotate')} />
        {[a, b, c2, d].map((q, i) => (
          <rect key={i} x={q[0] - hs} y={q[1] - hs} width={hs * 2} height={hs * 2} rx={coarse ? 3 : 0} fill="#fff" stroke="var(--zc-accenthi)" style={{ cursor: 'nwse-resize', pointerEvents: 'all' }} onPointerDown={(e) => startDrag(e, 'scale')} />
        ))}
        <circle cx={cx} cy={cy} r={3} fill="none" stroke="var(--zc-accenthi)" />
      </g>
    );
  }
  void playback;
  return (
    <svg className="pointer-events-none absolute inset-0" width={w} height={h} style={{ overflow: 'visible' }}>
      {safe && (
        <g fill="none" stroke="rgba(255,255,255,0.4)" strokeDasharray="4 4">
          <rect x={w * 0.05} y={h * 0.05} width={w * 0.9} height={h * 0.9} />
          <rect x={w * 0.1} y={h * 0.1} width={w * 0.8} height={h * 0.8} />
        </g>
      )}
      {grid && (
        <g stroke="rgba(255,255,255,0.25)">
          <line x1={w / 3} y1={0} x2={w / 3} y2={h} />
          <line x1={(2 * w) / 3} y1={0} x2={(2 * w) / 3} y2={h} />
          <line x1={0} y1={h / 3} x2={w} y2={h / 3} />
          <line x1={0} y1={(2 * h) / 3} x2={w} y2={(2 * h) / 3} />
          <line x1={w / 2 - 8} y1={h / 2} x2={w / 2 + 8} y2={h / 2} />
          <line x1={w / 2} y1={h / 2 - 8} x2={w / 2} y2={h / 2 + 8} />
        </g>
      )}
      {handles}
    </svg>
  );
}

/**
 * Leere Bühne: Solange die Timeline leer ist, zeigt die Vorschau statt eines
 * schwarzen Rechtecks den Zwiebel-Querschnitt und den nächsten Schritt.
 * Dateien können direkt hierher gezogen werden.
 */
function EmptyStage({ compact }: { compact?: boolean }) {
  const t = useT();
  const empty = useProjectStore((s) => Object.keys(s.project.timelines[s.project.activeTimelineId].clips).length === 0);
  const hasMedia = useProjectStore((s) => Object.keys(s.project.media).length > 0);
  const [over, setOver] = useState(false);
  if (!empty) return null;
  const drop = async (files: File[]) => {
    const items = await A.importFiles(files.map((file) => ({ file })));
    if (items.length) A.appendMedia(items.map((m) => m.id));
  };
  return (
    <div
      data-testid="empty-stage"
      className={`absolute inset-0 z-10 flex flex-col items-center justify-center text-center transition-colors ${over ? 'bg-accent/10' : ''}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        e.stopPropagation();
        void drop([...e.dataTransfer.files]);
      }}
    >
      <div
        className={`flex items-center justify-center rounded-[22px] border border-[rgb(var(--zc-skin-hi)/0.12)] bg-[rgb(var(--zc-skin-hi)/0.05)] text-accenthi shadow-[inset_0_1px_0_rgb(var(--zc-skin-hi)/0.1)] backdrop-blur-md transition-transform duration-300 ${over ? 'scale-110' : ''} ${compact ? 'h-14 w-14' : 'h-[4.5rem] w-[4.5rem]'}`}
      >
        <Icon name="import" size={compact ? 22 : 28} />
      </div>
      <div className={`zc-display mt-3 font-bold tracking-[-0.03em] text-fg ${compact ? 'text-[1.25rem]' : 'text-[2.1rem]'}`}>{t(hasMedia ? 'stage.titleMedia' : 'stage.title')}</div>
      {!compact && (
        <>
          <div className="mt-1.5 max-w-[26rem] text-[1.02rem] leading-relaxed text-fg2">{t(hasMedia ? 'stage.hintMedia' : 'stage.hint')}</div>
          <div className="mt-5 flex gap-2">
            {hasMedia ? (
              <>
                <button data-testid="stage-firstcut" className="zc-primary zc-display flex h-10 items-center gap-2 rounded-full px-5 text-[1.02rem] font-bold" onClick={() => ui().set({ dialog: 'firstCut' })}>
                  <Icon name="magic" size={15} /> {t('fc.title')}
                </button>
                <button className="zc-raised zc-display h-10 rounded-full px-5 text-[1.02rem] font-semibold" onClick={() => A.appendMedia(Object.keys(getProject().media))}>
                  {t('stage.addAll')}
                </button>
              </>
            ) : (
              <button className="zc-primary zc-display h-10 rounded-full px-5 text-[1.02rem] font-bold" onClick={() => void A.pickAndImport()}>
                {t('stage.import')}
              </button>
            )}
            <button className="zc-raised zc-display h-10 rounded-full px-5 text-[1.02rem] font-semibold" onClick={() => ui().set({ dialog: 'templates' })}>
              {t('stage.template')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
