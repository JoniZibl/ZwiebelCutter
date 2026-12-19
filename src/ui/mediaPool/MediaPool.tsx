import { useEffect, useMemo, useRef, useState } from 'react';
import { placeholdersOf } from '../../core/projectTemplates';
import { fillPlaceholders, placeholderCount } from '../../state/projectTemplates';
import { formatBytes, formatDuration } from '../../core/time';
import type { Folder, ID, MediaItem } from '../../core/types';
import { useT } from '../../i18n';
import { getThumbs, onThumbs, requestThumbs, thumbAt } from '../../media/thumbnails';
import { reconnectMedia } from '../../project/persistence';
import * as A from '../../state/actions';
import { useMediaRuntime } from '../../state/mediaStore';
import { mediaSources } from '../../media/registry';
import { peerWith, requestAllMissing, requestMedia } from '../../collab/session';
import { useCollabStore } from '../../state/collabStore';
import { createProxies, deleteProxy, useProxyStore } from '../../media/proxies';
import { useProjectStore } from '../../state/projectStore';
import { toast } from '../../state/toastStore';
import { ui, useUiStore } from '../../state/uiStore';
import { Badge, IconButton, Select } from '../common/controls';
import { Icon } from '../common/Icon';
import { useDevice } from '../mobile/device';
import { playback } from '../../state/playbackStore';
import { canConvert, convertMedia } from '../../state/convert';
import { useTranscodeStore } from '../../media/transcodeStore';

export function MediaPool({ filter }: { filter?: 'audio' | 'favorites' }) {
  const t = useT();
  const media = useProjectStore((s) => s.project.media);
  const folders = useProjectStore((s) => s.project.folders);
  useMediaRuntime((s) => s.version);
  const importing = useMediaRuntime((s) => s.importing);
  const view = useUiStore((s) => s.mediaView);
  const sort = useUiStore((s) => s.mediaSort);
  const folder = useUiStore((s) => s.currentFolder);
  const easy = useUiStore((s) => s.mode === 'easy');
  const hasVisual = Object.values(media).some((m) => m.status === 'ok' && (m.kind === 'image' || m.hasVideo));
  const [query, setQuery] = useState('');
  const [sel, setSel] = useState<ID[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; id: ID } | null>(null);
  const { mobile } = useDevice();

  const items = useMemo(() => {
    let list = Object.values(media).filter((m) => !m.matteFor);
    if (filter === 'audio') list = list.filter((m) => m.kind === 'audio' || (m.hasAudio && !m.hasVideo));
    else if (filter === 'favorites') list = list.filter((m) => m.favorite);
    else if (!query) list = list.filter((m) => m.folderId === folder);
    if (query) list = list.filter((m) => m.name.toLowerCase().includes(query.toLowerCase()));
    const cmp: Record<string, (a: MediaItem, b: MediaItem) => number> = {
      name: (a, b) => a.name.localeCompare(b.name),
      date: (a, b) => a.addedAt - b.addedAt,
      duration: (a, b) => b.duration - a.duration,
      type: (a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name),
    };
    return list.sort(cmp[sort]);
  }, [media, folder, query, sort, filter]);

  const missingCount = Object.values(media).filter((m) => m.status !== 'unsupported' && !mediaSources.has(m.id)).length;
  const peers = useCollabStore((s) => s.peers);
  const peerCanSend = missingCount > 0 && Object.keys(peers).length > 0 && Object.values(media).some((m) => !mediaSources.has(m.id) && peerWith(m.id));
  const subfolders = Object.values(folders).filter((f) => f.parentId === folder);
  const freeSlots = useProjectStore((s) => placeholdersOf(s.project.timelines[s.project.activeTimelineId]?.clips ?? {}).length);

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const ids = e.dataTransfer.getData('application/x-zc-media');
    if (ids) return;
    if (e.dataTransfer.files.length) await A.importFiles(await A.entriesFromDataTransfer(e.dataTransfer), folder);
  };

  const click = (e: React.MouseEvent, m: MediaItem) => {
    // Handy: Antippen wählt zusätzlich aus bzw. ab (Mehrfachauswahl ohne Tasten)
    if (e.ctrlKey || e.metaKey || mobile) setSel(sel.includes(m.id) ? sel.filter((x) => x !== m.id) : [...sel, m.id]);
    else if (e.shiftKey && sel.length) {
      const a = items.findIndex((x) => x.id === sel[sel.length - 1]);
      const b = items.findIndex((x) => x.id === m.id);
      setSel(items.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.id));
    } else setSel([m.id]);
  };

  const dragStart = (e: React.DragEvent, m: MediaItem) => {
    const ids = sel.includes(m.id) ? sel : [m.id];
    e.dataTransfer.setData('application/x-zc-media', JSON.stringify(ids));
    e.dataTransfer.effectAllowed = 'copy';
    (window as unknown as { __zcDragMedia?: ID[] }).__zcDragMedia = ids;
  };

  return (
    <div
      className={`flex h-full min-h-0 flex-col ${dragOver ? 'outline outline-2 -outline-offset-2 outline-accent' : ''}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop}
      onKeyDown={(e) => {
        if ((e.key === 'Delete' || e.key === 'Backspace') && sel.length) {
          e.stopPropagation();
          A.removeMedia(sel);
          setSel([]);
        }
      }}
      tabIndex={-1}
    >
      {/* Werkzeuge */}
      <div className="flex shrink-0 items-center gap-1 px-2 pt-2">
        <button className="flex h-8 items-center gap-1.5 rounded-lg zc-primary zc-display px-3.5 font-bold" onClick={() => A.pickAndImport()} title={`${t('cmd.import')} (Ctrl+I)`}>
          <Icon name="import" size={14} /> {t('media.import')}
        </button>
        {hasVisual && (
          <button data-testid="firstcut-open" aria-label={t('fc.cmd')} className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent/15 text-accenthi hover:bg-accent/25" onClick={() => ui().set({ dialog: 'firstCut' })} title={t('fc.cmd')}>
            <Icon name="magic" size={15} />
          </button>
        )}
        {!filter && !easy && (
          <IconButton
            icon="folder"
            title={t('media.newFolder')}
            onClick={() => {
              const n = prompt(t('media.folderName'), t('media.newFolder'));
              if (n) A.createFolder(n, folder);
            }}
          />
        )}
        <div className="flex-1" />
        {!easy && (
          <Select
            value={sort}
            title={t('media.sort')}
            onChange={(v) => ui().set({ mediaSort: v })}
            options={[
              { value: 'date', label: t('media.sortDate') },
              { value: 'name', label: t('media.sortName') },
              { value: 'duration', label: t('media.sortDuration') },
              { value: 'type', label: t('media.sortType') },
            ]}
            className="w-[5.92rem]"
          />
        )}
        <IconButton icon={view === 'grid' ? 'list' : 'grid'} title={view === 'grid' ? t('media.listView') : t('media.gridView')} onClick={() => ui().set({ mediaView: view === 'grid' ? 'list' : 'grid' })} />
      </div>
      <div className="relative shrink-0 border-b border-line px-2 pb-2 pt-1.5">
        <Icon name="search" size={13} className="pointer-events-none absolute left-4 top-1/2 -translate-y-[35%] text-fg3" />
        <input className="zc-input w-full !pl-8" placeholder={t('media.search')} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
      </div>

      {missingCount > 0 && (
        <div className="flex items-center gap-2 border-b border-line bg-warn/10 px-2 py-1 text-warn">
          <Icon name="warning" size={12} />
          <span className="flex-1">{t('media.missingCount', { n: missingCount })}</span>
          <button
            className="rounded-md px-1.5 underline hover:bg-warn/20"
            onClick={async () => {
              const r = await reconnectMedia();
              if (r.missing) toast(t('media.stillMissing', { n: r.missing }), 'warn');
            }}
          >
            {t('media.reconnect')}
          </button>
          {peerCanSend && (
            <button className="rounded-md px-1.5 underline hover:bg-warn/20" onClick={() => void requestAllMissing()}>
              {t('collab.loadAll')}
            </button>
          )}
        </div>
      )}
      {freeSlots > 0 && !filter && (
        <div className="flex items-center gap-2 border-b border-line bg-accent/10 px-2 py-1 text-accenthi" data-testid="tpl-banner">
          <Icon name="film" size={12} />
          <span className="flex-1 leading-tight">{t('tpl.banner', { n: freeSlots })}</span>
          <button
            data-testid="tpl-fill"
            className="shrink-0 rounded-md zc-primary px-2.5 py-0.5 font-semibold"
            onClick={() => fillPlaceholders(sel.length ? items.filter((m) => sel.includes(m.id)).map((m) => m.id) : items.map((m) => m.id))}
          >
            {t('tpl.fill')}
          </button>
        </div>
      )}
      {importing > 0 && <div className="border-b border-line px-2 py-1 text-accenthi">{t('media.importing', { n: importing })}</div>}

      {!filter && (folder || subfolders.length > 0) && !query && <FolderBar folders={folders} current={folder} subfolders={subfolders} />}

      <div className="min-h-0 flex-1 overflow-y-auto p-1.5" onClick={(e) => e.target === e.currentTarget && setSel([])}>
        {items.length === 0 && (
          <div className="m-1 flex h-[calc(100%-0.5rem)] flex-col items-center justify-center gap-2.5 rounded-2xl border-2 border-dashed border-[rgb(var(--zc-skin-hi)/0.08)] p-5 text-center text-fg3">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-accent/12 text-accenthi shadow-[0_0_0_6px_rgb(var(--zc-glow)/0.06),0_0_0_12px_rgb(var(--zc-glow)/0.03)]">
              <Icon name="import" size={20} />
            </span>
            <div className="max-w-[16rem] leading-relaxed">{filter === 'favorites' ? t('media.noFavorites') : t('media.empty')}</div>
          </div>
        )}
        {view === 'grid' ? (
          <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${easy ? 140 : 112}px, 1fr))` }}>
            {items.map((m) => (
              <GridItem key={m.id} m={m} selected={sel.includes(m.id)} onClick={(e) => click(e, m)} onDragStart={(e) => dragStart(e, m)} onMenu={(x, y) => setMenu({ x, y, id: m.id })} />
            ))}
          </div>
        ) : (
          <table className="w-full border-collapse text-[0.88rem]">
            <thead className="text-left text-fg3">
              <tr>
                <th className="px-1 font-normal">{t('media.name')}</th>
                <th className="px-1 font-normal">{t('media.duration')}</th>
                <th className="px-1 font-normal">{t('media.resolution')}</th>
                <th className="px-1 font-normal">FPS</th>
              </tr>
            </thead>
            <tbody>
              {items.map((m) => (
                <tr
                  key={m.id}
                  draggable
                  onDragStart={(e) => dragStart(e, m)}
                  onClick={(e) => click(e, m)}
                  onDoubleClick={() => ui().set({ sourceMediaId: m.id, showSourceMonitor: true })}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setMenu({ x: e.clientX, y: e.clientY, id: m.id });
                  }}
                  className={`h-6 cursor-default ${sel.includes(m.id) ? 'bg-accent/25' : 'hover:bg-bg3'}`}
                >
                  <td className="max-w-0 truncate px-1">
                    <span className={mediaSources.has(m.id) ? '' : 'text-danger'}>{m.name}</span>
                  </td>
                  <td className="tc px-1 text-fg2">{m.kind === 'image' ? '–' : formatDuration(m.duration)}</td>
                  <td className="px-1 text-fg2">{m.width ? `${m.width}×${m.height}` : '–'}</td>
                  <td className="px-1 text-fg2">{m.fps ? m.fps.toFixed(2).replace(/\.00$/, '') : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {!mobile && sel.length > 0 && (
        <div className="flex h-7 shrink-0 items-center gap-1 border-t border-line px-2 text-fg2">
          <span className="flex-1">{t('media.selected', { n: sel.length })}</span>
          <button className="rounded-md px-1.5 hover:bg-bg4 hover:text-fg" onClick={() => A.appendMedia(sel)}>
            {t('media.appendToTimeline')}
          </button>
        </div>
      )}
      {mobile && sel.length > 0 && (
        <div className="flex shrink-0 items-center gap-2 border-t border-line bg-bg2 px-3 py-2" data-testid="m-media-actions">
          <span className="flex-1 text-fg2">{t('m.selected', { n: sel.length })}</span>
          <button
            data-testid="m-media-insert"
            className="h-10 rounded-full zc-primary zc-display px-5 font-bold"
            onClick={() => {
              A.insertMedia(sel, playback().frame, { insert: true });
              setSel([]);
              ui().set({ mobileSheet: null });
            }}
          >
            {t('m.insert')}
          </button>
          <button
            className="h-10 rounded-full bg-bg4 px-4 font-semibold text-fg active:bg-bg3"
            onClick={() => {
              A.appendMedia(sel);
              setSel([]);
              ui().set({ mobileSheet: null });
            }}
          >
            {t('m.append')}
          </button>
        </div>
      )}
      {menu && <MediaMenu {...menu} sel={sel.includes(menu.id) ? sel : [menu.id]} onClose={() => setMenu(null)} />}
    </div>
  );
}

function FolderBar({ folders, current, subfolders }: { folders: Record<ID, Folder>; current: ID | null; subfolders: Folder[] }) {
  const t = useT();
  const path: Folder[] = [];
  let f = current ? folders[current] : null;
  while (f) {
    path.unshift(f);
    f = f.parentId ? folders[f.parentId] : null;
  }
  const dropTo = (e: React.DragEvent, id: ID | null) => {
    const d = e.dataTransfer.getData('application/x-zc-media');
    if (d) {
      e.preventDefault();
      e.stopPropagation();
      A.moveMediaToFolder(JSON.parse(d), id);
    }
  };
  return (
    <div className="shrink-0 border-b border-line px-1.5 py-1">
      <div className="flex flex-wrap items-center gap-0.5 text-fg2">
        <button className="rounded-md px-1 hover:bg-bg4" onClick={() => ui().set({ currentFolder: null })} onDragOver={(e) => e.preventDefault()} onDrop={(e) => dropTo(e, null)}>
          {t('media.root')}
        </button>
        {path.map((p) => (
          <span key={p.id} className="flex items-center">
            <Icon name="chevronRight" size={10} />
            <button className="rounded-md px-1 hover:bg-bg4" onClick={() => ui().set({ currentFolder: p.id })} onDragOver={(e) => e.preventDefault()} onDrop={(e) => dropTo(e, p.id)}>
              {p.name}
            </button>
          </span>
        ))}
      </div>
      {subfolders.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {subfolders.map((sf) => (
            <div
              key={sf.id}
              className="group flex h-6 cursor-pointer items-center gap-1 rounded-md bg-bg3 px-1.5 hover:bg-bg4"
              onDoubleClick={() => ui().set({ currentFolder: sf.id })}
              onClick={() => ui().set({ currentFolder: sf.id })}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => dropTo(e, sf.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                const n = prompt(t('media.folderName'), sf.name);
                if (n === '') A.deleteFolder(sf.id);
                else if (n) A.renameFolder(sf.id, n);
              }}
              title={t('media.folderTip')}
            >
              <Icon name="folder" size={12} className="text-accenthi" />
              {sf.name}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function useThumbVersion(id: ID) {
  const [, set] = useState(0);
  useEffect(() => onThumbs((x) => x === id && set((v) => v + 1)), [id]);
}

function GridItem({ m, selected, onClick, onDragStart, onMenu }: { m: MediaItem; selected: boolean; onClick: (e: React.MouseEvent) => void; onDragStart: (e: React.DragEvent) => void; onMenu: (x: number, y: number) => void }) {
  const t = useT();
  useThumbVersion(m.id);
  const available = mediaSources.has(m.id);
  const strip = getThumbs(m.id);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    if (available && m.status === 'ok') requestThumbs(m);
  }, [m, available]);
  // Hover-Vorschau: echte Frames aus dem Filmstreifen-Cache
  useEffect(() => {
    if (hover == null || !strip || !canvasRef.current) return;
    const bmp = thumbAt(strip, hover * m.duration);
    const c = canvasRef.current;
    const ctx = c.getContext('2d')!;
    if (bmp) {
      c.width = bmp.width;
      c.height = bmp.height;
      ctx.drawImage(bmp, 0, 0);
    }
  }, [hover, strip, m.duration]);
  const icon = m.kind === 'audio' ? 'audio' : m.kind === 'image' ? 'image' : 'film';
  return (
    <div
      draggable={m.status !== 'unsupported'}
      onDragStart={onDragStart}
      onClick={onClick}
      onDoubleClick={() => ui().set({ sourceMediaId: m.id, showSourceMonitor: true })}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu(e.clientX, e.clientY);
      }}
      className={`group cursor-default overflow-hidden rounded-xl p-1 transition-colors ${Date.now() - m.addedAt < 1500 ? 'zc-arrive' : ''} ${selected ? 'bg-accent/15 shadow-[inset_0_0_0_1.5px_var(--zc-accent)]' : 'hover:bg-bg3/70'}`}
      title={`${m.name}\n${m.error ?? ''}`}
    >
      <div
        className="relative aspect-video overflow-hidden rounded-lg bg-bg0 shadow-[0_4px_12px_-4px_rgb(0_0_0/0.6),inset_0_0_0_1px_rgb(var(--zc-skin-hi)/0.06)] transition-transform duration-300 ease-[var(--zc-spring)] group-hover:scale-[1.03]"
        onMouseMove={(e) => {
          if (m.kind !== 'video') return;
          const r = e.currentTarget.getBoundingClientRect();
          setHover(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)));
        }}
        onMouseLeave={() => setHover(null)}
      >
        {strip?.posterUrl && hover == null && <img src={strip.posterUrl} className="h-full w-full object-cover" draggable={false} />}
        {hover != null && strip && <canvas ref={canvasRef} className="h-full w-full object-cover" />}
        {!strip?.posterUrl && hover == null && (
          <div className="flex h-full items-center justify-center text-fg3">
            <Icon name={icon} size={22} />
          </div>
        )}
        {hover != null && <div className="absolute bottom-0 h-0.5 bg-accent" style={{ width: `${hover * 100}%` }} />}
        <div className="absolute bottom-1 right-1 rounded-md bg-black/65 px-1.5 text-[0.8rem] font-semibold tabular-nums text-white backdrop-blur-sm">{m.kind === 'image' ? 'IMG' : formatDuration(m.duration)}</div>
        {m.favorite && <Icon name="star" fill size={11} className="absolute left-1 top-1 text-warn" />}
        <ProxyBadge id={m.id} />
        <ConvertBadge id={m.id} />
        {(!available || m.status === 'unsupported') && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/60">
            <Badge tone="danger">{m.status === 'unsupported' ? t('media.unsupported') : t('media.missing')}</Badge>
          </div>
        )}
      </div>
      <div className="truncate px-0.5 pt-1 text-[0.9rem] font-medium">{m.name}</div>
      <div className="truncate px-0.5 pb-0.5 text-[0.8rem] text-fg3">
        {m.kind === 'audio' ? `${(m.sampleRate / 1000).toFixed(1)} kHz · ${m.channels} ch` : `${m.width}×${m.height}${m.fps ? ` · ${+m.fps.toFixed(2)} fps` : ''}`}
      </div>
    </div>
  );
}

/** Fortschritt der FFmpeg-Umwandlung */
function ConvertBadge({ id }: { id: ID }) {
  const t = useT();
  const j = useTranscodeStore((s) => s.jobs[id]);
  const loading = useTranscodeStore((s) => s.loading);
  if (!j || j.error) return null;
  return (
    <div className="absolute inset-0 z-[1] flex items-center justify-center bg-black/70 p-1 text-center text-[0.8rem] text-white" data-testid="conv-progress">
      {loading && j.progress === 0 ? t('conv.loading') : t('conv.badge', { p: Math.round(j.progress * 100) })}
    </div>
  );
}

/** Proxy-Status: Fortschritt beim Erzeugen, "P" wenn bereit */
function ProxyBadge({ id }: { id: ID }) {
  const t = useT();
  const p = useProxyStore((s) => s.items[id]);
  if (!p) return null;
  if (p.state === 'running')
    return (
      <div className="absolute inset-x-1 top-1 h-1 overflow-hidden rounded-full bg-black/60" title={t('proxy.running')}>
        <div className="h-full bg-accent transition-[width]" style={{ width: `${Math.round(p.progress * 100)}%` }} />
      </div>
    );
  return (
    <div
      className={`absolute right-1 top-1 rounded px-1 font-mono text-[0.72rem] font-semibold leading-[14px] ${p.state === 'ready' ? 'bg-accent text-white' : 'bg-danger text-white'}`}
      title={p.state === 'ready' ? t('proxy.ready') : `${t('proxy.error')}: ${p.message}`}
    >
      {p.state === 'ready' ? 'P' : '!'}
    </div>
  );
}

function MediaMenu({ x, y, id, sel, onClose }: { x: number; y: number; id: ID; sel: ID[]; onClose: () => void }) {
  const t = useT();
  const m = useProjectStore((s) => s.project.media[id]);
  const media = useProjectStore((s) => s.project.media);
  const proxy = useProxyStore((s) => s.items[id]);
  useEffect(() => {
    const h = () => onClose();
    window.addEventListener('pointerdown', h);
    return () => window.removeEventListener('pointerdown', h);
  }, [onClose]);
  if (!m) return null;
  const item = (label: string, fn: () => void) => (
    <button className="flex h-6 w-full items-center px-3 text-left hover:bg-accent hover:text-white" onPointerDown={(e) => e.stopPropagation()} onClick={() => (fn(), onClose())}>
      {label}
    </button>
  );
  return (
    <div className="fixed z-50 min-w-48 rounded-lg border border-line2 bg-bg2 py-1 shadow-2xl shadow-black/60" style={{ left: x, top: y }} onPointerDown={(e) => e.stopPropagation()}>
      {item(t('media.appendToTimeline'), () => A.appendMedia(sel))}
      {placeholderCount() > 0 && item(t('tpl.fill'), () => fillPlaceholders(sel))}
      {item(t('media.openSource'), () => ui().set({ sourceMediaId: id, showSourceMonitor: true }))}
      {item(m.favorite ? t('media.unfavorite') : t('media.favorite'), () => A.toggleFavorite(id))}
      {sel.filter((s) => media[s]?.hasVideo).length >= 2 && item(t('mc.create'), () => ui().set({ dialog: 'multicam', mcMedia: sel.filter((s) => media[s]?.hasVideo) }))}
      {canConvert(id) && item(t('conv.action'), () => sel.filter(canConvert).forEach((s) => void convertMedia(s)))}
      {item(t('media.relink'), () => A.relinkMedia(id))}
      {!mediaSources.has(id) && peerWith(id) && item(t('collab.loadOne'), () => void requestMedia(id))}
      {m.kind === 'video' &&
        (proxy
          ? item(proxy.state === 'running' ? t('proxy.cancel') : t('proxy.delete'), () => sel.forEach((s) => void deleteProxy(s)))
          : item(t('proxy.create'), () => {
              const n = createProxies(sel.map((s) => media[s]).filter(Boolean));
              if (n) toast(t('proxy.started', { n }), 'info');
            }))}
      <div className="my-1 h-px bg-line" />
      <div className="px-3 py-1 text-[0.8rem] leading-4 text-fg3">
        {formatBytes(m.size)} · {m.videoCodec ?? ''} {m.audioCodec ?? ''}
        {m.converted && <div>{t('conv.converted', { from: m.converted.from })}</div>}
      </div>
      {item(t('media.remove'), () => A.removeMedia(sel))}
    </div>
  );
}
