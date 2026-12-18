import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { expandSelection } from '../../core/timelineOps';
import type { ID, Track, TransitionType } from '../../core/types';
import { useT } from '../../i18n';
import * as A from '../../state/actions';
import { timelineView } from '../../state/commands';
import { getTimeline, useProjectStore, useTimeline } from '../../state/projectStore';
import { ui, useUiStore } from '../../state/uiStore';
import { IconButton } from '../common/controls';
import { Icon } from '../common/Icon';
import { RULER_H, TimelineView, type RowLayout } from './timelineView';
import { closeCompound, nestSelection, openCompound, unnestClip } from '../../state/compound';

export function TimelinePanel() {
  const t = useT();
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<TimelineView | null>(null);
  const [, setTick] = useState(0);
  const [cursor, setCursor] = useState('default');
  const [menu, setMenu] = useState<{ x: number; y: number; clip: ID | null } | null>(null);
  const tl = useTimeline();
  const tool = useUiStore((s) => s.tool);
  const snapping = useUiStore((s) => s.snapping);
  const linked = useUiStore((s) => s.linkedSelection);
  const zoom = useUiStore((s) => s.zoom);
  const easy = useUiStore((s) => s.mode === 'easy');

  useEffect(() => {
    const v = new TimelineView(canvasRef.current!);
    viewRef.current = v;
    v.onLayout = () => setTick((x) => x + 1);
    v.onCursor = setCursor;
    v.onContextMenu = (x, y, clip) => setMenu({ x, y, clip });
    timelineView.zoomBy = (f) => v.setZoom(ui().zoom * f);
    timelineView.fit = () => v.fit();
    const ro = new ResizeObserver(() => {
      const r = wrapRef.current!.getBoundingClientRect();
      v.resize(r.width, r.height);
      setTick((x) => x + 1);
    });
    ro.observe(wrapRef.current!);
    return () => {
      ro.disconnect();
      v.dispose();
    };
  }, []);

  // Projektwechsel/Änderung → Layout neu berechnen (Header-Spalte)
  useLayoutEffect(() => {
    viewRef.current?.clampScroll();
  }, [tl]);

  const v = viewRef.current;
  const rows: RowLayout[] = v ? v.layout(tl) : [];
  const contentW = v ? v.contentWidth() : 1;

  return (
    <div className="flex h-full min-h-0 flex-col bg-bg1">
      <NestBar />
      {/* Werkzeugleiste */}
      <div className="flex h-8 shrink-0 items-center gap-0.5 border-b border-line/70 px-1.5">
        <IconButton big={easy} icon="cursor" title={`${t('tool.select')} (A)`} active={tool === 'select'} onClick={() => ui().set({ tool: 'select' })} />
        {!easy && <IconButton icon="trim" title={`${t('tool.trim')} (T)`} active={tool === 'trim'} onClick={() => ui().set({ tool: 'trim' })} />}
        <IconButton big={easy} icon="blade" title={`${t('tool.blade')} (B)`} active={tool === 'blade'} onClick={() => ui().set({ tool: 'blade' })} />
        <div className="mx-1 h-4 w-px bg-line2" />
        <IconButton big={easy} icon="magnet" title={`${t('tool.snapping')} (N)`} active={snapping} onClick={() => ui().set({ snapping: !snapping })} />
        {!easy && <IconButton icon="link" title={`${t('tool.linkedSelection')} (Ctrl+Shift+L)`} active={linked} onClick={() => ui().set({ linkedSelection: !linked })} />}
        <div className="mx-1 h-4 w-px bg-line2" />
        <IconButton big={easy} icon="cut" title={`${t('cmd.split')} (Ctrl+B)`} onClick={A.splitAtPlayhead} />
        <IconButton big={easy} icon="trash" title={`${t('cmd.delete')} (Entf)`} onClick={() => A.deleteSelection(false)} />
        {!easy && <IconButton icon="marker" title={`${t('cmd.marker')} (M)`} onClick={A.addMarker} />}
        {!easy && (
          <>
            <button className="h-6 rounded-md px-1.5 text-[11px] font-semibold text-fg2 hover:bg-bg4" title={`${t('cmd.inPoint')} (I)`} onClick={() => A.setInPoint()}>
              I
            </button>
            <button className="h-6 rounded-md px-1.5 text-[11px] font-semibold text-fg2 hover:bg-bg4" title={`${t('cmd.outPoint')} (O)`} onClick={() => A.setOutPoint()}>
              O
            </button>
          </>
        )}
        <IconButton big={easy} icon="text" title={`${t('cmd.addText')} (Ctrl+T)`} onClick={() => A.addTextClip()} />
        <div className="flex-1" />
        <span className="mr-2 text-[11px] text-fg3">{Object.keys(tl.clips).length} Clips</span>
        <IconButton icon="zoomOut" title={t('cmd.zoomOut')} onClick={() => v?.setZoom(zoom / 1.4)} />
        <input
          type="range"
          className="zc-range w-28"
          min={Math.log(0.02)}
          max={Math.log(60)}
          step={0.01}
          value={Math.log(zoom)}
          onChange={(e) => v?.setZoom(Math.exp(parseFloat(e.target.value)))}
          title={t('timeline.zoom')}
        />
        <IconButton icon="zoomIn" title={t('cmd.zoomIn')} onClick={() => v?.setZoom(zoom * 1.4)} />
        <IconButton icon="fit" title={`${t('cmd.zoomFit')} (Shift+Z)`} onClick={() => v?.fit()} />
      </div>

      <div className="flex min-h-0 flex-1">
        {/* Spurköpfe */}
        <div className="relative w-[150px] shrink-0 overflow-hidden border-r border-line bg-bg2">
          <div className="absolute inset-x-0 top-0 z-10 flex items-center gap-1 border-b border-line/70 px-1.5" style={{ height: RULER_H }}>
            <button className="flex items-center gap-0.5 rounded-md px-1 text-[11px] text-fg2 hover:bg-bg4 hover:text-fg" onClick={() => A.addTrack('video')} title={t('track.addVideo')}>
              <Icon name="plus" size={11} /> V
            </button>
            <button className="flex items-center gap-0.5 rounded-md px-1 text-[11px] text-fg2 hover:bg-bg4 hover:text-fg" onClick={() => A.addTrack('audio')} title={t('track.addAudio')}>
              <Icon name="plus" size={11} /> A
            </button>
          </div>
          <div style={{ transform: `translateY(${-(v?.scrollY ?? 0)}px)` }}>
            {rows.map((r) => (
              <TrackHeader key={r.track.id} row={r} />
            ))}
          </div>
        </div>
        {/* Canvas */}
        <div className="relative min-w-0 flex-1">
          <div ref={wrapRef} className="absolute inset-0 bottom-2.5" style={{ cursor }}>
            <canvas ref={canvasRef} className="block" />
          </div>
          {Object.keys(tl.clips).length === 0 && <EmptyGuide easy={easy} />}
          <HScroll
            contentW={contentW}
            viewW={v?.w ?? 1}
            scroll={v?.scrollX ?? 0}
            onScroll={(sx) => {
              if (!v) return;
              v.scrollX = sx;
              v.clampScroll();
              v.invalidate();
              setTick((x) => x + 1);
            }}
          />
        </div>
      </div>
      {menu && <ClipMenu {...menu} onClose={() => setMenu(null)} />}
    </div>
  );
}

function HScroll({ contentW, viewW, scroll, onScroll }: { contentW: number; viewW: number; scroll: number; onScroll: (x: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const ratio = Math.min(1, viewW / contentW);
  const thumbW = Math.max(30, ratio * viewW);
  const maxScroll = Math.max(1, contentW - viewW);
  const left = (scroll / maxScroll) * (viewW - thumbW);
  return (
    <div ref={ref} className="absolute inset-x-0 bottom-0 h-2.5 bg-bg1">
      <div
        className="absolute top-0.5 h-1.5 rounded-full bg-bg4 hover:bg-fg3"
        style={{ left: Math.max(0, left), width: thumbW }}
        onPointerDown={(e) => {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          const x0 = e.clientX,
            s0 = scroll;
          const move = (ev: PointerEvent) => onScroll(s0 + ((ev.clientX - x0) / Math.max(1, viewW - thumbW)) * maxScroll);
          const up = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
          };
          window.addEventListener('pointermove', move);
          window.addEventListener('pointerup', up);
        }}
      />
    </div>
  );
}

function TrackHeader({ row }: { row: RowLayout }) {
  const t = useT();
  const tr: Track = row.track;
  const isAudio = tr.kind === 'audio';
  return (
    <div className="group relative flex flex-col justify-center border-b border-line px-1.5" style={{ position: 'absolute', top: row.y, height: row.h, left: 0, right: 0 }}>
      <div className="flex items-center gap-0.5">
        <span className={`w-6 truncate text-[11px] font-semibold ${isAudio ? 'text-ok' : tr.subtitle ? 'text-warn' : 'text-accent'}`} title={tr.name}>
          {tr.subtitle ? t('sub.short') : tr.name}
        </span>
        <IconButton size={12} icon={tr.locked ? 'lock' : 'unlock'} title={t('track.lock')} active={tr.locked} onClick={() => A.updateTrack(tr.id, { locked: !tr.locked })} />
        {isAudio ? (
          <>
            <IconButton size={12} icon={tr.muted ? 'mute' : 'speaker'} title={t('track.mute')} active={tr.muted} onClick={() => A.updateTrack(tr.id, { muted: !tr.muted })} />
            <button
              title={t('track.solo')}
              onClick={() => A.updateTrack(tr.id, { solo: !tr.solo })}
              className={`h-5 w-5 rounded-md text-[10px] font-bold ${tr.solo ? 'bg-warn/25 text-warn' : 'text-fg3 hover:bg-bg4'}`}
            >
              S
            </button>
          </>
        ) : (
          <IconButton size={12} icon={tr.muted ? 'eyeOff' : 'eye'} title={t('track.hide')} active={tr.muted} onClick={() => A.updateTrack(tr.id, { muted: !tr.muted })} />
        )}
        <div className="flex-1" />
        <button className="hidden h-5 w-5 items-center justify-center rounded-md text-fg3 hover:bg-bg4 hover:text-danger group-hover:flex" title={t('track.remove')} onClick={() => A.removeTrack(tr.id)}>
          <Icon name="close" size={10} />
        </button>
      </div>
      {/* Höhe ändern */}
      <div
        className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize hover:bg-accent/40"
        title={t('track.height')}
        onPointerDown={(e) => {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          const y0 = e.clientY,
            h0 = tr.height;
          useProjectStore.getState().beginGesture();
          const move = (ev: PointerEvent) => A.updateTrack(tr.id, { height: Math.max(26, Math.min(200, h0 + ev.clientY - y0)) }, true);
          const up = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            useProjectStore.getState().endGesture(t('undo.track'));
          };
          window.addEventListener('pointermove', move);
          window.addEventListener('pointerup', up);
        }}
      />
    </div>
  );
}

function ClipMenu({ x, y, clip, onClose }: { x: number; y: number; clip: ID | null; onClose: () => void }) {
  const t = useT();
  useEffect(() => {
    const h = () => onClose();
    window.addEventListener('pointerdown', h);
    return () => window.removeEventListener('pointerdown', h);
  }, [onClose]);
  const tl = getTimeline();
  const c = clip ? tl.clips[clip] : null;
  const sel = ui().selection;
  const track = c ? tl.tracks.find((tr) => tr.id === c.trackId) : null;
  const isVideo = track?.kind === 'video';
  const item = (label: string, fn: () => void, disabled = false) => (
    <button
      disabled={disabled}
      className="flex h-6 w-full items-center px-3 text-left hover:bg-accent hover:text-white disabled:opacity-40"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => {
        fn();
        onClose();
      }}
    >
      {label}
    </button>
  );
  const setTr = (type: TransitionType | null, where: 'in' | 'out') =>
    A.updateClips(sel, t('undo.transition'), (cl) => {
      const fps = useProjectStore.getState().project.settings.fps;
      const dur = Math.min(Math.round(fps), Math.floor(cl.duration / 2));
      const v = type ? { type, duration: dur } : null;
      return where === 'in' ? { ...cl, transitionIn: v } : { ...cl, transitionOut: v };
    });
  return (
    <div className="fixed z-50 min-w-52 rounded-lg border border-line2 bg-bg2 py-1 shadow-2xl shadow-black/60" style={{ left: x, top: Math.min(y, window.innerHeight - 380) }} onPointerDown={(e) => e.stopPropagation()}>
      {c ? (
        <>
          {item(t('cmd.split'), A.splitAtPlayhead)}
          {item(t('cmd.copy'), A.copySelection)}
          {item(t('cmd.cut'), A.cutSelection)}
          {item(t('cmd.duplicate'), A.duplicateSelection)}
          {item(t('cmd.delete'), () => A.deleteSelection(false))}
          {item(t('cmd.rippleDelete'), () => A.deleteSelection(true))}
          <div className="my-1 h-px bg-line" />
          {item(c.enabled ? t('clip.disable') : t('clip.enable'), () => A.updateClips(sel, t('undo.property'), (cl) => ({ ...cl, enabled: !c.enabled })))}
          {item(c.linkId ? t('clip.unlink') : t('clip.link'), () => A.linkSelection(!c.linkId), !c.linkId && sel.length < 2)}
          {item(c.groupId ? t('clip.ungroup') : t('clip.group'), () => A.groupSelection(!c.groupId), !c.groupId && sel.length < 2)}
          <div className="my-1 h-px bg-line" />
          {c.kind === 'compound' ? (
            <>
              {item(t('nest.open'), () => openCompound(c.id))}
              {item(t('nest.unnest'), () => unnestClip(c.id))}
            </>
          ) : (
            item(t('nest.create') + '  (Ctrl+Alt+G)', nestSelection)
          )}
          {c.kind === 'media' && item(c.freeze ? t('clip.unfreeze') : t('clip.freeze'), () => A.updateClips([c.id], t('undo.property'), (cl) => ({ ...cl, freeze: !cl.freeze })))}
          {c.kind === 'media' && item(c.reverse ? t('clip.forward') : t('clip.reverse'), () => A.updateClips([...expandSelection(tl, [c.id], true)], t('undo.property'), (cl) => ({ ...cl, reverse: !cl.reverse })))}
          {isVideo && (
            <>
              <div className="my-1 h-px bg-line" />
              {item(t('transition.addDissolve'), () => setTr('dissolve', 'in'))}
              {item(t('transition.addFadeBlack'), () => setTr('fadeBlack', 'in'))}
              {item(t('transition.addFadeOut'), () => setTr('fadeBlack', 'out'))}
              {(c.transitionIn || c.transitionOut) && item(t('transition.remove'), () => (setTr(null, 'in'), setTr(null, 'out')))}
            </>
          )}
          {track?.kind === 'audio' && (
            <>
              <div className="my-1 h-px bg-line" />
              {item(t('audio.fadeInOut'), () => A.updateClips(sel, t('undo.property'), (cl) => ({ ...cl, fadeIn: Math.min(cl.duration >> 2, 15), fadeOut: Math.min(cl.duration >> 2, 15) })))}
            </>
          )}
        </>
      ) : (
        <>
          {item(t('cmd.paste'), A.paste)}
          {item(t('cmd.rippleDelete') + ' (' + t('timeline.gap') + ')', () => A.deleteSelection(true))}
          {item(t('track.addVideo'), () => A.addTrack('video'))}
          {item(t('track.addAudio'), () => A.addTrack('audio'))}
        </>
      )}
    </div>
  );
}

/** Pfad in verschachtelte Sequenzen: Haupt-Timeline › Sequenz 1 › … */
function NestBar() {
  const t = useT();
  const stack = useUiStore((s) => s.timelineStack);
  const timelines = useProjectStore((s) => s.project.timelines);
  const active = useProjectStore((s) => s.project.activeTimelineId);
  if (!stack.length) return null;
  const crumbs = [...stack.map((x) => x.timelineId), active];
  return (
    <div className="flex h-8 shrink-0 items-center gap-1 border-b border-line/70 bg-[#9a5b2a]/15 px-2 text-[12px]">
      <button className="flex h-6 items-center gap-1 rounded-md px-2 text-fg hover:bg-bg3" onClick={() => closeCompound()} title={`${t('nest.back')} (Ctrl+Shift+↑)`}>
        <Icon name="chevronLeft" size={12} />
        {t('nest.back')}
      </button>
      <div className="mx-1 h-4 w-px bg-line2" />
      {crumbs.map((id, i) => (
        <span key={id + i} className="flex items-center gap-1">
          {i > 0 && <Icon name="chevronRight" size={11} className="text-fg3" />}
          {i < crumbs.length - 1 ? (
            <button className="rounded-md px-1.5 text-fg2 hover:bg-bg3 hover:text-fg" onClick={() => closeCompound(crumbs.length - 1 - i)}>
              {i === 0 ? t('nest.main') : timelines[id]?.name}
            </button>
          ) : (
            <span className="px-1.5 font-semibold text-[#e0a56b]">⧉ {timelines[id]?.name}</span>
          )}
        </span>
      ))}
    </div>
  );
}

/** Schritt-für-Schritt-Hilfe, solange die Timeline leer ist (Drop bleibt möglich) */
function EmptyGuide({ easy }: { easy: boolean }) {
  const t = useT();
  const hasMedia = useProjectStore((s) => Object.keys(s.project.media).length > 0);
  const steps = [
    { n: 1, title: t('guide.import'), text: t('guide.importText'), done: hasMedia, action: () => A.pickAndImport(), button: t('media.import') },
    { n: 2, title: t('guide.place'), text: t('guide.placeText'), done: false, active: hasMedia },
    { n: 3, title: t('guide.export'), text: t('guide.exportText'), done: false },
  ];
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-3">
      <div className={`flex gap-2 ${easy ? 'scale-105' : ''}`}>
        {steps.map((st) => {
          const current = st.n === 1 ? !st.done : st.n === 2 ? hasMedia : false;
          return (
            <div
              key={st.n}
              className={`w-56 rounded-xl border p-3 backdrop-blur-sm transition-colors ${current ? 'border-accent/60 bg-accent/10' : 'border-line2 bg-bg2/70'} ${st.done ? 'opacity-60' : ''}`}
            >
              <div className="mb-1 flex items-center gap-2">
                <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${st.done ? 'bg-ok text-black' : current ? 'bg-accent text-white' : 'bg-bg4 text-fg2'}`}>
                  {st.done ? <Icon name="check" size={11} /> : st.n}
                </span>
                <span className="font-medium text-fg">{st.title}</span>
              </div>
              <p className="text-[11px] leading-4 text-fg2">{st.text}</p>
              {st.action && !st.done && (
                <button className="pointer-events-auto mt-2 flex h-6 items-center gap-1 rounded-md bg-accent px-2 text-[11px] font-medium text-white hover:bg-accent2" onClick={st.action}>
                  <Icon name="import" size={11} /> {st.button}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
