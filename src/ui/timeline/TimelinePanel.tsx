import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { expandSelection } from '../../core/timelineOps';
import { GROUP_COLORS } from '../../core/trackGroups';
import type { ID, Track, TransitionType } from '../../core/types';
import { useT } from '../../i18n';
import * as A from '../../state/actions';
import { timelineView } from '../../state/commands';
import { getTimeline, useProjectStore, useTimeline } from '../../state/projectStore';
import { ui, useUiStore } from '../../state/uiStore';
import { IconButton } from '../common/controls';
import { rem, uiScale } from '../scale';
import { Icon, type IconName } from '../common/Icon';
import { RULER_H, TimelineView, type RowLayout } from './timelineView';
import { usePlaybackStore } from '../../state/playbackStore';
import { gainToDb } from '../../core/time';
import { closeCompound, nestSelection, openCompound, unnestClip } from '../../state/compound';

export function TimelinePanel({ mobile = false }: { mobile?: boolean }) {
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
    timelineView.zoomBy = (f) => v.zoomTo(v.zoomTarget * f);
    timelineView.fit = () => v.fit();
    const ro = new ResizeObserver(() => {
      if (!wrapRef.current) return;
      const r = wrapRef.current.getBoundingClientRect();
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
    <div className="flex h-full min-h-0 flex-col">
      <NestBar />
      {/* Werkzeugleiste (auf dem Handy in der unteren Leiste) */}
      {!mobile && <div className="flex h-[3.6rem] shrink-0 items-center gap-2 border-b border-[rgb(var(--zc-skin-hi)/0.05)] px-2.5">
        <ToolGroup>
          <TB icon="cursor" title={`${t('tool.select')} (A)`} active={tool === 'select'} onClick={() => ui().set({ tool: 'select' })} />
          {!easy && <TB icon="trim" title={`${t('tool.trim')} (T)`} active={tool === 'trim'} onClick={() => ui().set({ tool: 'trim' })} />}
          <TB icon="blade" title={`${t('tool.blade')} (B)`} active={tool === 'blade'} onClick={() => ui().set({ tool: 'blade' })} />
        </ToolGroup>
        <ToolGroup>
          <TB toggle icon="magnet" title={`${t('tool.snapping')} (N)`} active={snapping} onClick={() => ui().set({ snapping: !snapping })} />
          {!easy && <TB toggle icon="link" title={`${t('tool.linkedSelection')} (Ctrl+Shift+L)`} active={linked} onClick={() => ui().set({ linkedSelection: !linked })} />}
        </ToolGroup>
        <ToolGroup>
          <TB icon="cut" title={`${t('cmd.split')} (Ctrl+B)`} onClick={A.splitAtPlayhead} label={easy ? t('cmd.split') : undefined} />
          <TB icon="trash" title={`${t('cmd.delete')} (Entf)`} onClick={() => A.deleteSelection(false)} label={easy ? t('cmd.delete') : undefined} />
          {!easy && <TB icon="marker" title={`${t('cmd.marker')} (M)`} onClick={A.addMarker} />}
          <TB icon="text" title={`${t('cmd.addText')} (Ctrl+T)`} onClick={() => A.addTextClip()} label={easy ? t('titles.text') : undefined} />
        </ToolGroup>
        {!easy && (
          <ToolGroup>
            <button className="flex h-9 items-center gap-1 rounded-md px-2.5 text-[0.96rem] font-semibold text-fg2 hover:bg-bg4 hover:text-fg" title={`${t('cmd.inPoint')} (I)`} onClick={() => A.setInPoint()}>
              <span className="text-accenthi">[</span> In
            </button>
            <button className="flex h-9 items-center gap-1 rounded-md px-2.5 text-[0.96rem] font-semibold text-fg2 hover:bg-bg4 hover:text-fg" title={`${t('cmd.outPoint')} (O)`} onClick={() => A.setOutPoint()}>
              Out <span className="text-accenthi">]</span>
            </button>
          </ToolGroup>
        )}
        <div className="flex-1" />
        <span className="zc-display mr-2 text-[0.9rem] font-medium text-fg3">{Object.keys(tl.clips).length} Clips</span>
        <IconButton icon="zoomOut" title={t('cmd.zoomOut')} onClick={() => v?.zoomTo(v.zoomTarget / 1.4)} />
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
        <IconButton icon="zoomIn" title={t('cmd.zoomIn')} onClick={() => v?.zoomTo(v.zoomTarget * 1.4)} />
        <IconButton icon="fit" title={`${t('cmd.zoomFit')} (Shift+Z)`} onClick={() => v?.fit()} />
      </div>}

      <div className="flex min-h-0 flex-1">
        {/* Spurköpfe */}
        <div className={`relative ${mobile ? 'w-[4.6rem]' : 'w-[12rem]'} shrink-0 overflow-hidden border-r border-[rgb(var(--zc-skin-hi)/0.05)] bg-black/10`}>
          <div className="absolute inset-x-0 top-0 z-10 flex items-center gap-1 border-b border-[rgb(var(--zc-skin-hi)/0.05)] px-1.5" style={{ height: rem(RULER_H) }}>
            <button className="flex items-center gap-0.5 rounded-md px-1 text-[0.88rem] text-fg2 hover:bg-bg4 hover:text-fg" onClick={() => A.addTrack('video')} title={t('track.addVideo')}>
              <Icon name="plus" size={11} /> V
            </button>
            <button className="flex items-center gap-0.5 rounded-md px-1 text-[0.88rem] text-fg2 hover:bg-bg4 hover:text-fg" onClick={() => A.addTrack('audio')} title={t('track.addAudio')}>
              <Icon name="plus" size={11} /> A
            </button>
          </div>
          <div style={{ transform: `translateY(${rem(-(v?.scrollY ?? 0))})` }}>
            {rows.map((r) => (
              <TrackHeader key={r.track.id} row={r} compact={mobile} />
            ))}
          </div>
        </div>
        {/* Canvas */}
        <div className="relative min-w-0 flex-1">
          <div ref={wrapRef} className="absolute inset-0 bottom-2.5" style={{ cursor }}>
            <canvas ref={canvasRef} className="block touch-none" />
          </div>
          {!mobile && v && <MiniBar view={v} />}
          {Object.keys(tl.clips).length === 0 && (mobile ? <MobileEmpty /> : <EmptyGuide easy={easy} />)}
          <VScroll
            contentH={v ? v.contentHeight() - RULER_H : 1}
            viewH={v ? v.h - RULER_H : 1}
            scroll={v?.scrollY ?? 0}
            onScroll={(sy) => {
              if (!v) return;
              v.scrollY = sy;
              v.clampScroll();
              v.invalidate();
              setTick((x) => x + 1);
            }}
          />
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

function MiniBtn({ icon, label, onClick, disabled, active, testid }: { icon: IconName; label: string; onClick: () => void; disabled?: boolean; active?: boolean; testid: string }) {
  return (
    <button
      data-testid={testid}
      title={label}
      disabled={disabled}
      className={`flex h-[1.9rem] w-[2.1rem] items-center justify-center rounded-[10px] transition-colors disabled:opacity-30 ${active ? 'bg-accent/30 text-fg' : 'text-fg2 hover:bg-bg4 hover:text-fg'}`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={onClick}
    >
      <Icon name={icon} size={15} style={icon === 'more' ? { strokeWidth: 2.6 } : undefined} />
    </button>
  );
}

/**
 * Minileiste am ausgewählten Clip: die fünf häufigsten Handgriffe direkt dort,
 * wo man hinschaut. „Mehr“ öffnet den Inspector.
 */
function MiniBar({ view }: { view: TimelineView }) {
  const t = useT();
  const sel = useUiStore((s) => s.selection);
  const tl = useTimeline();
  useUiStore((s) => s.zoom);
  const [pop, setPop] = useState<null | 'speed' | 'volume'>(null);
  // Primärer Clip: bevorzugt Bild/Text vor verknüpftem Ton
  const ids = sel.filter((id) => tl.clips[id]);
  const primary = ids.find((id) => tl.tracks.find((tr) => tr.id === tl.clips[id].trackId)?.kind === 'video') ?? ids[0];
  const clip = primary ? tl.clips[primary] : undefined;
  const inside = usePlaybackStore((s) => !!clip && s.frame > clip.start && s.frame < clip.start + clip.duration);
  useEffect(() => setPop(null), [primary]);
  if (!clip || view.dragging) return null;
  const r = view.clipRect(clip.id);
  if (!r) return null;
  const hasMedia0 = clip.kind === 'media' || clip.kind === 'compound';
  const BAR_W = (hasMedia0 ? 6 : 4) * 34 + 16,
    BAR_H = 38;
  const cx = Math.max(r.x, 0) + Math.min(r.w, view.w - Math.max(r.x, 0)) / 2;
  if (r.x + r.w < 0 || r.x > view.w) return null;
  const left = Math.max(6, Math.min(view.w - BAR_W - 6, cx - BAR_W / 2));
  const above = r.y - BAR_H - 6 >= RULER_H;
  const top = above ? r.y - BAR_H - 6 : r.y + r.h + 4;
  if (top + BAR_H > view.h || top < 0) return null;
  const all = [...expandSelection(tl, ids, ui().linkedSelection)];
  const audioIds = all.filter((id) => tl.tracks.find((tr) => tr.id === tl.clips[id]?.trackId)?.kind === 'audio');
  const volTargets = audioIds.length ? audioIds : all;
  const vol = tl.clips[volTargets[0]]?.props.volume ?? 1;
  const hasMedia = clip.kind === 'media' || clip.kind === 'compound';
  return (
    <div
      data-testid="minibar"
      key={clip.id}
      className="zc-pop absolute z-20 flex items-center gap-0.5 rounded-[14px] border border-[rgb(var(--zc-skin-hi)/0.1)] bg-bg2/95 p-[3px] shadow-[0_10px_30px_-8px_rgb(0_0_0/0.8)] backdrop-blur-md"
      style={{ left: rem(left), top: rem(top) }}
    >
      <MiniBtn testid="mini-split" icon="cut" label={`${t('mini.split')} (Ctrl+B)`} disabled={!inside} onClick={() => A.splitAtPlayhead()} />
      {hasMedia && <MiniBtn testid="mini-speed" icon="forward" label={t('mini.speed')} active={pop === 'speed'} onClick={() => setPop(pop === 'speed' ? null : 'speed')} />}
      {hasMedia && <MiniBtn testid="mini-volume" icon={vol === 0 ? 'mute' : 'speaker'} label={t('mini.volume')} active={pop === 'volume'} onClick={() => setPop(pop === 'volume' ? null : 'volume')} />}
      <MiniBtn testid="mini-duplicate" icon="copy" label={`${t('mini.duplicate')} (Ctrl+D)`} onClick={() => A.duplicateSelection()} />
      <MiniBtn testid="mini-delete" icon="trash" label={`${t('mini.delete')} (Entf)`} onClick={() => A.deleteSelection(false)} />
      <div className="mx-0.5 h-5 w-px bg-line2" />
      <MiniBtn
        testid="mini-more"
        icon="more"
        label={t('mini.more')}
        onClick={() =>
          ui().set({
            panels: { ...ui().panels, right: true },
            focusMode: false,
          })
        }
      />
      {pop && (
        <div
          className="zc-pop absolute left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-[14px] border border-[rgb(var(--zc-skin-hi)/0.1)] bg-bg2 p-1.5 shadow-[0_10px_30px_-8px_rgb(0_0_0/0.8)]"
          style={above ? { bottom: 'calc(100% + 6px)' } : { top: 'calc(100% + 6px)' }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {pop === 'speed' &&
            [0.25, 0.5, 1, 1.5, 2, 3].map((sp) => (
              <button
                key={sp}
                data-testid={`mini-speed-${sp}`}
                className={`zc-display h-8 rounded-[10px] px-2.5 text-[0.95rem] font-semibold ${Math.abs(clip.speed - sp) < 1e-3 ? 'zc-primary' : 'text-fg2 hover:bg-bg4 hover:text-fg'}`}
                onClick={() => A.setSpeed(clip.id, sp)}
              >
                {ui().lang === 'de' ? String(sp).replace('.', ',') : sp}×
              </button>
            ))}
          {pop === 'volume' && (
            <div className="flex w-60 items-center gap-2 px-1">
              <button
                data-testid="mini-mute"
                className={`zc-display h-8 rounded-[10px] px-2 text-[0.9rem] font-semibold ${vol === 0 ? 'zc-primary' : 'text-fg2 hover:bg-bg4'}`}
                onClick={() => A.setClipProp(volTargets, 'volume', vol === 0 ? 1 : 0)}
              >
                {t('mini.mute')}
              </button>
              <input
                type="range"
                className="zc-range min-w-0 flex-1"
                min={0}
                max={2}
                step={0.01}
                value={vol}
                onPointerDown={() => useProjectStore.getState().beginGesture()}
                onPointerUp={() => useProjectStore.getState().endGesture(t('prop.volume'))}
                onChange={(e) => A.setClipProp(volTargets, 'volume', parseFloat(e.target.value), true)}
              />
              <span className="tc w-12 text-right text-[0.82rem] text-fg2">{vol === 0 ? '−∞' : `${gainToDb(vol) >= 0 ? '+' : ''}${gainToDb(vol).toFixed(1)}`}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ToolGroup({ children }: { children: ReactNode }) {
  return <div className="zc-well flex items-center gap-0.5 rounded-[13px] p-1">{children}</div>;
}

/** Werkzeugleisten-Knopf: groß, optional mit Beschriftung (Einfach-Modus) */
function TB({ icon, title, active, toggle, onClick, label }: { icon: IconName; title: string; active?: boolean; toggle?: boolean; onClick?: () => void; label?: string }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={`inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-[10px] px-2 ${
        active ? (toggle ? 'zc-raised !text-accenthi' : 'zc-primary') : 'text-fg2 hover:bg-bg4/70 hover:text-fg'
      }`}
    >
      <Icon name={icon} size={18} />
      {label && <span className="zc-display text-[0.98rem] font-semibold">{label}</span>}
    </button>
  );
}

function VScroll({ contentH, viewH, scroll, onScroll }: { contentH: number; viewH: number; scroll: number; onScroll: (y: number) => void }) {
  if (contentH - 40 <= viewH + 1) return null;
  const thumbH = Math.max(24, (viewH / contentH) * viewH);
  const maxScroll = Math.max(1, contentH - viewH);
  const top = (scroll / maxScroll) * (viewH - thumbH);
  return (
    <div className="absolute right-0 w-2" style={{ top: rem(RULER_H), bottom: rem(10) }}>
      <div
        className="absolute right-0.5 w-1.5 rounded-full bg-bg4 hover:bg-fg3"
        style={{ top: rem(Math.max(0, top)), height: rem(thumbH) }}
        onPointerDown={(e) => {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          const y0 = e.clientY,
            s0 = scroll;
          const move = (ev: PointerEvent) => onScroll(s0 + ((ev.clientY - y0) / uiScale() / Math.max(1, viewH - thumbH)) * maxScroll);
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
        style={{ left: rem(Math.max(0, left)), width: rem(thumbW) }}
        onPointerDown={(e) => {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          const x0 = e.clientX,
            s0 = scroll;
          const move = (ev: PointerEvent) => onScroll(s0 + ((ev.clientX - x0) / uiScale() / Math.max(1, viewW - thumbW)) * maxScroll);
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

function TrackHeader({ row, compact = false }: { row: RowLayout; compact?: boolean }) {
  const t = useT();
  const tr: Track = row.track;
  const isAudio = tr.kind === 'audio';
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!menu) return;
    const h = () => setMenu(null);
    window.addEventListener('pointerdown', h);
    return () => window.removeEventListener('pointerdown', h);
  }, [menu]);
  return (
    <div
      className="group relative flex flex-col justify-center border-b border-[rgb(var(--zc-skin-hi)/0.04)] pl-3 pr-1.5"
      style={{ position: 'absolute', top: rem(row.y), height: rem(row.h), left: 0, right: 0 }}
      data-testid={`track-${tr.id}`}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      {/* Schichtfarbe der Spur */}
      <div className={`absolute inset-y-[18%] left-1 w-[3px] rounded-full ${isAudio ? 'bg-ok/70' : tr.subtitle ? 'bg-warn/70' : 'bg-accent/80'}`} />
      {tr.group ? <div className="absolute inset-y-0 left-0 w-[3px]" style={{ background: GROUP_COLORS[(tr.group - 1) % GROUP_COLORS.length] }} title={t('track.groupTip', { n: tr.group })} /> : null}
      {menu && (
        <div className="zc-pop fixed z-50 min-w-40 rounded-xl border border-[rgb(var(--zc-skin-hi)/0.08)] bg-bg2/95 p-1 shadow-2xl shadow-black/60 backdrop-blur-xl" style={{ left: menu.x, top: Math.min(menu.y, window.innerHeight - 200) }} onPointerDown={(e) => e.stopPropagation()}>
          <div className="px-3 pb-1 text-[0.85rem] text-fg3">{t('track.group')}</div>
          {[0, 1, 2, 3, 4].map((g) => (
            <button
              key={g}
              className={`flex h-6 w-full items-center gap-2 px-3 text-left hover:bg-accent hover:text-white ${(tr.group ?? 0) === g ? 'font-semibold' : ''}`}
              onClick={() => {
                A.setTrackGroup(tr.id, g);
                setMenu(null);
              }}
            >
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: g ? GROUP_COLORS[g - 1] : 'transparent', border: g ? 'none' : '1px solid currentColor' }} />
              {g ? t('track.groupN', { n: g }) : t('track.groupNone')}
            </button>
          ))}
        </div>
      )}
      <div className="flex items-center gap-0.5">
        <span className={`zc-display truncate font-bold ${compact ? 'w-8 text-[0.86rem]' : 'w-7 text-[0.98rem]'} ${isAudio ? 'text-ok' : tr.subtitle ? 'text-warn' : 'text-accenthi'}`} title={tr.name}>
          {tr.subtitle ? t('sub.short') : tr.name}
        </span>
        {!compact && <IconButton size={12} icon={tr.locked ? 'lock' : 'unlock'} title={t('track.lock')} active={tr.locked} onClick={() => A.updateTrack(tr.id, { locked: !tr.locked })} />}
        {isAudio ? (
          <>
            <IconButton size={12} icon={tr.muted ? 'mute' : 'speaker'} title={t('track.mute')} active={tr.muted} onClick={() => A.updateTrack(tr.id, { muted: !tr.muted })} />
            {!compact && <button
              title={t('track.solo')}
              onClick={() => A.updateTrack(tr.id, { solo: !tr.solo })}
              className={`h-5 w-5 rounded-md text-[0.8rem] font-bold ${tr.solo ? 'bg-warn/25 text-warn' : 'text-fg3 hover:bg-bg4'}`}
            >
              S
            </button>}
          </>
        ) : (
          <IconButton size={12} icon={tr.muted ? 'eyeOff' : 'eye'} title={t('track.hide')} active={tr.muted} onClick={() => A.updateTrack(tr.id, { muted: !tr.muted })} />
        )}
        <div className="flex-1" />
        {!compact && <button className="hidden h-5 w-5 items-center justify-center rounded-md text-fg3 hover:bg-bg4 hover:text-danger group-hover:flex" title={t('track.remove')} onClick={() => A.removeTrack(tr.id)}>
          <Icon name="close" size={10} />
        </button>}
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
          const move = (ev: PointerEvent) => A.updateTrack(tr.id, { height: Math.max(26, Math.min(200, h0 + (ev.clientY - y0) / uiScale())) }, true);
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
    <div className="flex h-8 shrink-0 items-center gap-1 border-b border-line/70 bg-clipc/20 px-2 text-[0.96rem]">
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
            <span className="px-1.5 font-semibold text-gold">⧉ {timelines[id]?.name}</span>
          )}
        </span>
      ))}
    </div>
  );
}

/** Schritt-für-Schritt-Hilfe, solange die Timeline leer ist (Drop bleibt möglich) */
/** Handy: leere Timeline – ein klarer nächster Schritt */
function MobileEmpty() {
  const t = useT();
  const hasMedia = useProjectStore((s) => Object.keys(s.project.media).length > 0);
  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 p-3 text-center">
      <button
        data-testid="m-empty-add"
        className="zc-primary zc-display pointer-events-auto flex h-12 items-center gap-2 rounded-full px-6 text-[1.05rem] font-bold"
        onClick={() => (hasMedia ? ui().set({ mobileSheet: 'media' }) : A.pickAndImport())}
      >
        <Icon name="plus" size={16} /> {hasMedia ? t('m.addToTimeline') : t('media.import')}
      </button>
      <span className="max-w-64 text-[0.9rem] text-fg3">{hasMedia ? t('m.emptyHasMedia') : t('m.emptyHint')}</span>
    </div>
  );
}

function EmptyGuide({ easy }: { easy: boolean }) {
  const t = useT();
  const hasMedia = useProjectStore((s) => Object.keys(s.project.media).length > 0);
  const steps = [
    { n: 1, title: t('guide.import'), text: t('guide.importText'), done: hasMedia, action: () => A.pickAndImport(), button: t('media.import') },
    { n: 2, title: t('guide.place'), text: t('guide.placeText'), done: false, active: hasMedia },
    { n: 3, title: t('guide.export'), text: t('guide.exportText'), done: false },
  ];
  // Schlanker Wegweiser: die Vorschau darüber zeigt bereits den großen Startknopf
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-3">
      <div className={`flex items-center gap-1.5 ${easy ? 'scale-105' : ''}`}>
        {steps.map((st, i) => {
          const current = st.n === 1 ? !st.done : st.n === 2 ? hasMedia : false;
          return (
            <div key={st.n} className="flex items-center gap-1.5" title={st.text}>
              {i > 0 && <span className="h-px w-8 bg-gradient-to-r from-line2 to-transparent" />}
              <div
                className={`flex h-9 items-center gap-2 rounded-full border pl-1.5 pr-3.5 transition-colors ${current ? 'border-accent/55 bg-accent/12 text-fg' : 'border-[rgb(var(--zc-skin-hi)/0.07)] bg-bg2/70 text-fg2'} ${st.done ? 'opacity-60' : ''}`}
              >
                <span className={`zc-display flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[0.9rem] font-bold ${st.done ? 'bg-ok text-black' : current ? 'zc-primary' : 'bg-bg4 text-fg2'}`}>
                  {st.done ? <Icon name="check" size={11} /> : st.n}
                </span>
                <span className="zc-display text-[0.98rem] font-semibold">{st.title}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
