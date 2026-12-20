import { LegalBody, openLegal } from './LegalDialog';
import { rem } from '../scale';
import { useEffect, useState, type ReactNode } from 'react';
import { useT, type TKey } from '../../i18n';
import { deleteProject, listProjects, newProject, openProjectById, openProjectFile, type ProjectSummary } from '../../project/persistence';
import { formatForMedia, updateSettings } from '../../state/actions';
import { useProjectStore } from '../../state/projectStore';
import { COMMANDS, comboFromEvent, useShortcuts, type CommandId } from '../../state/shortcuts';
import { ui, useUiStore } from '../../state/uiStore';
import { Button, Row, Select } from '../common/controls';
import { Icon } from '../common/Icon';
import { useToastStore } from '../../state/toastStore';
import { CollabDialog, JoinDialog } from '../collab/CollabUi';
import { MulticamDialog } from '../multicam/MulticamUi';
import { deviceInfo, PROFILES, resolveProfile, type PerfProfile } from '../../engine/perf';
import { engine } from '../../engine/playbackEngine';
import { thumbCount, trimThumbs } from '../../media/thumbnails';
import { clearExportTemp, requestPersistent, storageInfo, type StorageInfo } from '../../media/storage';
import { formatBytes } from '../../core/time';
import { toast } from '../../state/toastStore';
import { TEMPLATE_IDS, templateInfo } from '../../core/projectTemplates';
import { newProjectFromTemplate } from '../../state/projectTemplates';
import { CommandPalette } from './CommandPalette';
import { useDevice } from '../mobile/device';
import { FirstCutDialog } from '../magic/FirstCutDialog';
import { ClaudeDialog } from '../magic/ClaudeDialog';
import { FeedbackBody, openFeedback } from './FeedbackDialog';
import { APP_VERSION } from '../../platform/diagnostics';
import { CloudBody } from '../cloud/CloudUi';

function Modal({ title, children, onClose, width = 520 }: { title: string; children: ReactNode; onClose: () => void; width?: number }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="zc-fade fixed inset-0 z-[100] flex items-center justify-center bg-[rgb(10_2_10/0.6)] backdrop-blur-[6px]" onPointerDown={onClose}>
      <div className="zc-card zc-pop flex max-h-[85vh] flex-col !rounded-[22px] !shadow-[0_30px_80px_-20px_rgb(0_0_0/0.85),inset_0_1px_0_rgb(var(--zc-skin-hi)/0.08)]" style={{ width: rem(width), maxWidth: '94vw' }} onPointerDown={(e) => e.stopPropagation()}>
        <div className="flex h-14 shrink-0 items-center px-5 pt-1">
          <span className="zc-display flex-1 text-[1.45rem] font-bold tracking-[-0.02em]">{title}</span>
          <button className="flex h-8 w-8 items-center justify-center rounded-full text-fg3 hover:bg-bg3 hover:text-fg" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto px-5 pb-5">{children}</div>
      </div>
    </div>
  );
}

export function Dialogs() {
  const t = useT();
  const d = useUiStore((s) => s.dialog);
  const close = () => ui().set({ dialog: null });
  if (d === 'project') return <ProjectManager onClose={close} />;
  if (d === 'settings') return <SettingsDialog onClose={close} />;
  if (d === 'shortcuts') return <ShortcutsDialog onClose={close} />;
  if (d === 'about') return <AboutDialog onClose={close} />;
  if (d === 'legal')
    return (
      <Modal title={t('legal.title')} onClose={close} width={640}>
        <LegalBody />
      </Modal>
    );
  if (d === 'feedback')
    return (
      <Modal title={t('fb.dialogTitle')} onClose={close} width={600}>
        <FeedbackBody />
      </Modal>
    );
  if (d === 'cloud')
    return (
      <Modal title={t('cloud.title')} onClose={close} width={520}>
        <CloudBody />
      </Modal>
    );
  if (d === 'collab') return <CollabDialog onClose={close} />;
  if (d === 'join') return <JoinDialog onClose={close} />;
  if (d === 'multicam') return <MulticamDialog onClose={close} />;
  if (d === 'performance') return <PerformanceDialog onClose={close} />;
  if (d === 'templates') return <TemplatesDialog onClose={close} />;
  if (d === 'palette') return <CommandPalette onClose={close} />;
  if (d === 'firstCut') return <FirstCutDialog onClose={close} />;
  if (d === 'claude') return <ClaudeDialog onClose={close} />;
  return null;
}

function ProjectManager({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [list, setList] = useState<ProjectSummary[]>([]);
  const current = useProjectStore((s) => s.project.id);
  const refresh = () => listProjects().then(setList);
  useEffect(() => {
    refresh();
  }, []);
  return (
    <Modal title={t('menu.projectManager')} onClose={onClose} width={620}>
      <div className="mb-3 flex gap-2">
        <Button primary onClick={async () => (await newProject(), onClose())}>
          <Icon name="plus" size={12} /> {t('menu.newProject')}
        </Button>
        <Button onClick={() => ui().set({ dialog: 'templates' })}>{t('menu.newFromTemplate')}</Button>
        <Button onClick={async () => (await openProjectFile(), onClose())}>{t('menu.openFile')}</Button>
      </div>
      <div className="mb-1 text-[0.96rem] font-semibold text-fg2">{t('project.recent')}</div>
      <div className="flex flex-col">
        {list.map((p) => (
          <div key={p.id} className={`flex h-9 items-center gap-2 rounded-md px-2 ${p.id === current ? 'bg-accent/15' : 'hover:bg-bg3'}`}>
            <Icon name="film" className="text-fg3" />
            <button className="flex-1 truncate text-left" onClick={async () => (await openProjectById(p.id), onClose())}>
              {p.name}
            </button>
            <span className="text-[0.88rem] text-fg3">
              {p.clipCount} Clips · {p.mediaCount} {t('tab.media')} · {new Date(p.modifiedAt).toLocaleString()}
            </span>
            <button
              className="text-fg3 hover:text-danger"
              title={t('project.delete')}
              onClick={async () => {
                if (confirm(t('project.deleteConfirm', { name: p.name }))) {
                  await deleteProject(p.id);
                  refresh();
                }
              }}
            >
              <Icon name="trash" size={13} />
            </button>
          </div>
        ))}
        {!list.length && <div className="p-2 text-fg3">{t('project.none')}</div>}
      </div>
    </Modal>
  );
}

function TemplatesDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={t('tpl.dialog')} onClose={onClose} width={680}>
      <p className="mb-3 text-fg2">{t('tpl.dialogIntro')}</p>
      <div className="grid grid-cols-2 gap-3">
        {TEMPLATE_IDS.map((id) => {
          const info = templateInfo(id);
          const portrait = info.height > info.width;
          return (
            <button
              key={id}
              data-testid={`tpl-${id}`}
              disabled={busy}
              className="group flex items-center gap-3 rounded-xl border border-white/5 bg-bg2 p-3 text-left hover:border-accent/60 hover:bg-bg3 disabled:opacity-50"
              onClick={async () => {
                setBusy(true);
                try {
                  await newProjectFromTemplate(id);
                  onClose();
                } finally {
                  setBusy(false);
                }
              }}
            >
              <div className="flex h-16 w-16 shrink-0 items-center justify-center">
                <div
                  className="flex items-center justify-center rounded-md border-2 border-dashed border-accent/70 bg-accent/10 text-[0.8rem] font-semibold text-accent"
                  style={portrait ? { width: rem(36), height: rem(64) } : { width: rem(64), height: rem(36) }}
                >
                  {portrait ? '9:16' : '16:9'}
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{t(`tpl.${id}` as TKey)}</div>
                <div className="text-[0.9rem] leading-snug text-fg2">{t(`tpl.${id}.desc` as TKey)}</div>
                <div className="mt-1 text-[0.84rem] text-fg3">
                  {t('tpl.slots', { n: info.slots })}, {t('tpl.seconds', { n: info.seconds })}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </Modal>
  );
}

function SettingsDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const s = useProjectStore((st) => st.project.settings);
  const [w, setW] = useState(s.width);
  const [h, setH] = useState(s.height);
  const [fps, setFps] = useState(s.fps);
  const [bg, setBg] = useState(s.background);
  const lang = useUiStore((st) => st.lang);
  const uiSize = useUiStore((st) => st.uiSize);
  const theme = useUiStore((st) => st.theme);
  const presets = [
    ['1920x1080', '1080p HD 16:9'],
    ['3840x2160', '4K UHD 16:9'],
    ['1280x720', '720p 16:9'],
    ['2560x1440', '1440p 16:9'],
    ['1080x1920', 'Hochformat 9:16'],
    ['1080x1080', 'Quadrat 1:1'],
    ['1080x1350', 'Portrait 4:5'],
  ];
  return (
    <Modal title={t('menu.projectSettings')} onClose={onClose}>
      <Row label={t('settings.preset')}>
        <Select
          value={`${w}x${h}`}
          className="flex-1"
          onChange={(v) => {
            const [a, b] = v.split('x').map(Number);
            if (a) {
              setW(a);
              setH(b);
            }
          }}
          options={[...presets.map(([v, l]) => ({ value: v, label: l })), ...(presets.some(([v]) => v === `${w}x${h}`) ? [] : [{ value: `${w}x${h}`, label: t('export.custom') }])]}
        />
      </Row>
      <Row label={t('settings.resolution')}>
        <input type="number" className="zc-input w-20" value={w} onChange={(e) => setW(Math.round(+e.target.value / 2) * 2)} onKeyDown={(e) => e.stopPropagation()} />×
        <input type="number" className="zc-input w-20" value={h} onChange={(e) => setH(Math.round(+e.target.value / 2) * 2)} onKeyDown={(e) => e.stopPropagation()} />
      </Row>
      <Row label={t('settings.fps')}>
        <Select<number> value={fps} className="flex-1" onChange={setFps} options={[23.976, 24, 25, 29.97, 30, 50, 59.94, 60].map((f) => ({ value: f, label: `${f}` }))} />
      </Row>
      <Row label={t('settings.background')}>
        <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} className="h-5 w-10 bg-transparent" />
      </Row>
      <Row label={t('settings.language')}>
        <Select value={lang} onChange={(v) => ui().set({ lang: v })} options={[{ value: 'de', label: 'Deutsch' }, { value: 'en', label: 'English' }]} />
      </Row>
      <Row label={t('settings.uiSize')}>
        <Segmented
          value={uiSize}
          onChange={(v) => ui().set({ uiSize: v })}
          options={(['auto', 'compact', 'normal', 'large'] as const).map((v) => ({ value: v, label: t(`settings.uiSize.${v}` as TKey) }))}
        />
      </Row>
      <Row label={t('settings.theme')}>
        <Segmented
          value={theme}
          onChange={(v) => ui().set({ theme: v })}
          options={(['zwiebel', 'graphit'] as const).map((v) => ({
            value: v,
            label: (
              <span className="flex items-center gap-1.5">
                <span className={`zc-swatch zc-swatch-${v}`} />
                {t(`settings.theme.${v}` as TKey)}
              </span>
            ),
          }))}
        />
      </Row>
      <p className="mt-2 text-[0.88rem] text-fg3">{t('settings.fpsNote')}</p>
      <div className="mt-3 flex justify-end gap-2">
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button
          primary
          onClick={() => {
            updateSettings({ width: Math.max(16, w), height: Math.max(16, h), fps, background: bg });
            onClose();
          }}
        >
          {t('common.apply')}
        </Button>
      </div>
    </Modal>
  );
}

function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const bindings = useShortcuts((s) => s.bindings);
  const [rec, setRec] = useState<CommandId | null>(null);
  useEffect(() => {
    if (!rec) return;
    const h = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') return setRec(null);
      const c = comboFromEvent(e);
      if (!c || ['Ctrl', 'Shift', 'Alt'].includes(c)) return;
      useShortcuts.getState().setBinding(rec, [c]);
      setRec(null);
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [rec]);
  return (
    <Modal title={t('menu.shortcuts')} onClose={onClose} width={560}>
      <p className="mb-2 text-fg3">{t('shortcuts.hint')}</p>
      <div className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5">
        {COMMANDS.map((c) => (
          <div key={c.id} className="contents">
            <span className="py-0.5 text-fg2">{t(c.label)}</span>
            <button className={`min-w-28 rounded-md border px-2 py-0.5 text-right font-mono text-[0.88rem] ${rec === c.id ? 'border-accent text-accenthi' : 'border-line hover:border-line2'}`} onClick={() => setRec(c.id)}>
              {rec === c.id ? t('shortcuts.press') : bindings[c.id].join(' / ') || '–'}
            </button>
          </div>
        ))}
      </div>
      <div className="mt-3 flex justify-end">
        <Button onClick={() => useShortcuts.getState().reset()}>{t('shortcuts.reset')}</Button>
      </div>
    </Modal>
  );
}

function AboutDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const caps = [
    ['WebCodecs', 'VideoDecoder' in window],
    ['WebGL2', !!document.createElement('canvas').getContext('webgl2')],
    ['WebGPU', 'gpu' in navigator],
    ['File System Access', 'showOpenFilePicker' in window],
    ['OPFS', 'storage' in navigator && 'getDirectory' in navigator.storage],
    ['OffscreenCanvas', 'OffscreenCanvas' in window],
  ] as const;
  return (
    <Modal title={t('menu.about')} onClose={onClose}>
      <p className="mb-1">{t('about.text')}</p>
      <p className="mb-2 text-gold">{t('about.by')}</p>
      <p className="mb-3 flex flex-wrap gap-x-3 text-[0.92rem]">
        <button className="text-accenthi hover:underline" onClick={() => openLegal('privacy')}>{t('legal.privacy')}</button>
        <button className="text-accenthi hover:underline" onClick={() => openLegal('licenses')}>{t('legal.licenses')}</button>
        <button className="text-accenthi hover:underline" onClick={() => openLegal('imprint')}>{t('legal.imprint')}</button>
        <button className="text-accenthi hover:underline" onClick={() => openFeedback('bug')}>{t('fb.menu')}</button>
      </p>
      <p className="mb-3 font-mono text-[0.82rem] text-fg3">Version {APP_VERSION}</p>
      <div className="mb-1 text-[0.96rem] font-semibold text-fg2">{t('about.caps')}</div>
      {caps.map(([k, v]) => (
        <div key={k} className="flex justify-between">
          <span className="text-fg2">{k}</span>
          <span className={v ? 'text-ok' : 'text-danger'}>{v ? '✓' : '✕'}</span>
        </div>
      ))}
    </Modal>
  );
}

export function Toasts() {
  const toasts = useToastStore((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed bottom-12 right-3 z-[130] flex flex-col gap-1.5">
      {toasts.map((x) => (
        <div
          key={x.id}
          className={`zc-pop pointer-events-auto max-w-96 rounded-2xl border px-3.5 py-2.5 shadow-2xl shadow-black/60 backdrop-blur-xl ${x.kind === 'error' ? 'border-danger/50 bg-[#2c1219]/95' : x.kind === 'warn' ? 'border-warn/50 bg-[#2a2014]/95' : 'border-[rgb(var(--zc-skin-hi)/0.1)] bg-bg3/95'}`}
          onClick={() => useToastStore.getState().remove(x.id)}
        >
          <div className="flex items-center gap-3">
            <span className="min-w-0 flex-1">{x.text}</span>
            {x.action && (
              <button
                data-testid="toast-action"
                className="zc-display shrink-0 rounded-full bg-accent/20 px-3 py-1 font-bold text-accenthi hover:bg-accent/35"
                onClick={(e) => {
                  e.stopPropagation();
                  x.action!.run();
                  useToastStore.getState().remove(x.id);
                }}
              >
                {x.action.label}
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Beim ersten Video: Projektformat übernehmen? (z. B. Hochformat 1080×1920) */
/**
 * Ruhiger Vorschlag statt eines Fensters in der Mitte: Das erste Video hat ein
 * anderes Format als das Projekt → kleine Karte unten rechts, die nicht unterbricht.
 */
export function FormatSuggestion() {
  const t = useT();
  const id = useUiStore((s) => s.matchMediaId);
  const home = useUiStore((s) => s.home);
  const m = useProjectStore((s) => (id ? s.project.media[id] : undefined));
  const cur = useProjectStore((s) => s.project.settings);
  const { mobile } = useDevice();
  const [withFps, setWithFps] = useState(true);
  if (!m || home) return null;
  const f = formatForMedia(m);
  const fpsDiffers = f.fps !== cur.fps;
  const close = () => ui().set({ matchMediaId: null });
  const shape = (w: number, h: number, accent: boolean) => {
    const k = 34 / Math.max(w, h);
    return <div className={`rounded-[5px] border-2 ${accent ? 'border-accent bg-accent/15' : 'border-line2 bg-bg3'}`} style={{ width: w * k, height: h * k }} />;
  };
  const orient = (w: number, h: number) => (h > w ? t('match.portrait') : w > h ? t('match.landscape') : t('match.square'));
  const apply = () => {
    updateSettings({ width: f.width, height: f.height, ...(withFps && fpsDiffers ? { fps: f.fps } : {}) });
    close();
  };
  return (
    <div
      data-testid="format-suggestion"
      role="status"
      className={`zc-card zc-pop fixed z-[86] w-[25rem] max-w-[calc(100vw-1.5rem)] !rounded-[20px] p-4 shadow-[0_24px_60px_-18px_rgb(0_0_0/0.9)] ${mobile ? 'bottom-24 left-1/2 -translate-x-1/2' : 'bottom-20 right-4'}`}
    >
      <div className="flex items-center gap-3.5">
        <div className="flex h-10 shrink-0 items-end gap-1.5">
          {shape(cur.width, cur.height, false)}
          <Icon name="chevronRight" size={12} className="mb-2 text-fg3" />
          {shape(f.width, f.height, true)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="zc-display text-[1.02rem] font-bold leading-tight">{t('match.title')}</div>
          <div className="mt-0.5 text-[0.88rem] leading-snug text-fg3">
            {t('match.short', { size: `${f.width}×${f.height}`, orient: orient(f.width, f.height) })}
          </div>
        </div>
        <button className="-mr-1 self-start rounded-full p-1 text-fg3 hover:bg-bg3 hover:text-fg" title={t('match.keep')} onClick={close} data-nopress>
          <Icon name="close" size={14} />
        </button>
      </div>
      {fpsDiffers && (
        <label className="mt-3 flex cursor-pointer items-center gap-2 text-[0.88rem] text-fg2">
          <input type="checkbox" checked={withFps} onChange={(e) => setWithFps(e.target.checked)} className="accent-[var(--color-accent)]" />
          {t('match.fps', { a: cur.fps, b: f.fps })}
        </label>
      )}
      <div className="mt-3 flex justify-end gap-2">
        <Button onClick={close}>{t('match.keep')}</Button>
        <Button primary onClick={apply}>
          {t('match.apply')}
        </Button>
      </div>
    </div>
  );
}

function PerformanceDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const profile = useUiStore((s) => s.perfProfile);
  const dev = deviceInfo();
  const resolved = resolveProfile(profile);
  const p = PROFILES[resolved];
  const [tick, setTick] = useState(0);
  const [store, setStore] = useState<StorageInfo | null>(null);
  useEffect(() => {
    const iv = setInterval(() => setTick((x) => x + 1), 1000);
    return () => clearInterval(iv);
  }, []);
  useEffect(() => {
    if (tick % 5 === 0) void storageInfo().then(setStore);
  }, [tick]);
  const st = engine.stats();
  const mem = (performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
  const stat = (label: string, value: ReactNode) => (
    <div className="flex justify-between border-b border-line py-1">
      <span className="text-fg2">{label}</span>
      <span className="tc">{value}</span>
    </div>
  );
  return (
    <Modal title={t('perf.title')} onClose={onClose} width={560}>
      <Row label={t('perf.profile')}>
        <Segmented
          value={profile}
          onChange={(v: PerfProfile) => ui().set({ perfProfile: v })}
          options={(['auto', 'eco', 'balanced', 'max'] as const).map((v) => ({ value: v, label: t(`perf.p.${v}` as TKey) }))}
        />
      </Row>
      <p className="mb-3 text-[0.88rem] leading-relaxed text-fg3">
        {t(`perf.d.${resolved}` as TKey)}
        {profile === 'auto' && ' ' + t('perf.autoPicked', { p: t(`perf.p.${resolved}` as TKey), mem: dev.memoryGb ?? '?', cores: dev.cores ?? '?' })}
      </p>
      <div className="mb-3 grid grid-cols-2 gap-x-6 text-[0.92rem]" data-testid="perf-stats">
        {stat(t('perf.decoders'), `${st.decoders} / ${p.maxStreams}`)}
        {stat(t('perf.lookahead'), p.lookahead)}
        {stat(t('perf.thumbs'), `${thumbCount()} / ${p.thumbStrips}`)}
        {stat(t('perf.nested'), st.nested)}
        {mem && stat(t('perf.heap'), `${formatBytes(mem.usedJSHeapSize)} / ${formatBytes(mem.jsHeapSizeLimit)}`)}
        {store?.usage != null && stat(t('perf.storage'), `${formatBytes(store.usage)}${store.quota ? ' / ' + formatBytes(store.quota) : ''}`)}
        {store && stat(t('perf.proxies'), formatBytes(store.proxies))}
        {store && stat(t('perf.converted'), formatBytes(store.converted))}
        {store && stat(t('perf.exports'), formatBytes(store.exports))}
        {store?.persisted != null && stat(t('perf.persisted'), store.persisted ? t('perf.yes') : t('perf.no'))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => {
            engine.freeMemory();
            const n = trimThumbs(Math.min(20, p.thumbStrips));
            toast(t('perf.freed', { n }));
            setTick((x) => x + 1);
          }}
          data-testid="perf-free"
        >
          {t('perf.free')}
        </Button>
        {store && store.exports > 0 && (
          <Button
            onClick={async () => {
              await clearExportTemp();
              setStore(await storageInfo());
            }}
          >
            {t('perf.clearExports', { s: formatBytes(store.exports) })}
          </Button>
        )}
        {store?.persisted === false && (
          <Button
            onClick={async () => {
              const ok = await requestPersistent();
              toast(ok ? t('perf.persistOk') : t('perf.persistNo'), ok ? 'info' : 'warn');
              setStore(await storageInfo());
            }}
          >
            {t('perf.persist')}
          </Button>
        )}
      </div>
      <p className="mt-3 text-[0.85rem] leading-relaxed text-fg3">{t('perf.tips')}</p>
    </Modal>
  );
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[] }) {
  return (
    <div className="flex rounded-lg bg-bg3 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={`rounded-md px-2.5 py-1 text-[0.96rem] transition-colors ${o.value === value ? 'bg-bg1 text-fg shadow-sm shadow-black/40' : 'text-fg2 hover:text-fg'}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
