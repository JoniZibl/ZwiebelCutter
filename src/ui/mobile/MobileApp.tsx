/**
 * Handy-Oberfläche: Viewer oben, Timeline darunter, Werkzeugleiste unten.
 * Werkzeuge öffnen Fenster (unten im Hochformat, rechts im Querformat), die
 * dieselben Bausteine wie die Desktop-Ansicht verwenden – alle Funktionen bleiben erreichbar.
 */
import { getProject } from '../../state/projectStore';
import { backupProject } from '../../project/package';
import { BrandMark } from '../common/Brand';
import { openHome } from '../home/Home';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useT, type TKey } from '../../i18n';
import { newProject, openProjectFile, saveProject, saveProjectFile } from '../../project/persistence';
import * as A from '../../state/actions';
import { runCommand } from '../../state/commands';
import { useCollabStore } from '../../state/collabStore';
import { useProjectStore, useTimeline } from '../../state/projectStore';
import { ui, useUiStore, type MobileSheet } from '../../state/uiStore';
import { ColorTools } from '../color/ColorTools';
import { Icon, type IconName } from '../common/Icon';
import { Inspector } from '../inspector/Inspector';
import { ExportLabel } from '../layout/TopBar';
import { LeftPanel } from '../layout/LeftPanel';
import { ExportPage } from '../pages/ExportPage';
import { Mixer } from '../pages/Mixer';
import { Scopes } from '../pages/Scopes';
import { TimelinePanel } from '../timeline/TimelinePanel';
import { Viewer } from '../viewer/Viewer';
import { useDevice } from './device';
import { androidBrowser, APK_URL, inNativeShell, iosNeedsManualInstall, promptInstall, usePwa } from '../../platform/pwa';
import { fullscreenSupported } from '../../platform/fullscreen';
import { openSample, startTour } from '../intro/Intro';

const open = (s: MobileSheet, focusSection: string | null = null) => ui().set({ mobileSheet: s, focusSection });
const close = () => ui().set({ mobileSheet: null, focusSection: null });

export function MobileApp({ banner }: { banner?: ReactNode }) {
  const { landscape } = useDevice();
  const sheet = useUiStore((s) => s.mobileSheet);
  // Export füllt den ganzen Bildschirm
  if (sheet === 'export') return <FullSheet title="menu.export" content={<ExportPage />} />;
  return (
    <div className="flex h-full flex-col" data-testid="mobile-app" data-orientation={landscape ? 'landscape' : 'portrait'}>
      <MTopBar />
      {banner}
      {landscape ? (
        <div className="flex min-h-0 flex-1">
          <MToolbar vertical />
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="min-h-0 flex-[11]" data-tour="m-viewer">
              <Viewer compact />
            </div>
            <div className="zc-layer min-h-0 flex-[9] rounded-tl-[22px]" data-tour="m-timeline">
              <TimelinePanel mobile />
            </div>
          </div>
          {sheet && (
            <div className="zc-layer zc-slide-in-r w-[46%] max-w-[30rem] shrink-0 rounded-l-[22px]">
              <SheetBody sheet={sheet} />
            </div>
          )}
        </div>
      ) : (
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-[10]" data-tour="m-viewer">
            <Viewer compact />
          </div>
          <div className="zc-layer min-h-0 flex-[9] rounded-t-[22px]" data-tour="m-timeline">
            <TimelinePanel mobile />
          </div>
          <MToolbar />
          {sheet && <BottomSheet sheet={sheet} />}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Kopfzeile

function MTopBar() {
  const t = useT();
  const name = useProjectStore((s) => s.project.name);
  const live = useCollabStore((s) => s.status !== 'off');
  const cu = useCollabStore((s) => s.undo);
  const lUndo = useProjectStore((s) => s.past.length > 0);
  const lRedo = useProjectStore((s) => s.future.length > 0);
  const canUndo = live ? cu.canUndo : lUndo;
  const canRedo = live ? cu.canRedo : lRedo;
  return (
    <div className="flex h-12 shrink-0 items-center gap-1 px-1.5">
      <TapIcon icon="menu" label={t('m.menu')} onClick={() => open('menu')} testid="m-menu" />
      <button data-testid="m-open-home" className="shrink-0 rounded-lg p-1" aria-label={t('home.startscreen')} onClick={() => void openHome()}>
        <BrandMark size={24} className="drop-shadow-[0_2px_6px_rgb(208_67_127/0.45)]" />
      </button>
      <button
        className="zc-display min-w-0 flex-1 truncate px-1.5 text-left text-[1.08rem] font-bold tracking-[-0.02em]"
        onClick={() => {
          const n = prompt(t('project.renameTip'), name);
          if (n?.trim()) A.renameProject(n.trim());
        }}
      >
        {name}
      </button>
      <TapIcon icon="undo" label={t('cmd.undo')} disabled={!canUndo} onClick={() => runCommand('undo')} />
      <TapIcon icon="redo" label={t('cmd.redo')} disabled={!canRedo} onClick={() => runCommand('redo')} />
      <button data-testid="m-export" className="zc-primary zc-display ml-1 flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 font-bold" onClick={() => open('export')}>
        <Icon name="export" size={14} />
        <ExportLabel />
      </button>
    </div>
  );
}

function TapIcon({ icon, label, onClick, disabled, active, testid }: { icon: IconName; label: string; onClick: () => void; disabled?: boolean; active?: boolean; testid?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      data-testid={testid}
      disabled={disabled}
      onClick={onClick}
      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full disabled:opacity-30 ${active ? 'zc-raised text-accenthi' : 'text-fg2 active:bg-bg3'}`}
    >
      <Icon name={icon} size={19} />
    </button>
  );
}

// ------------------------------------------------------------------ Werkzeugleiste

interface Tool {
  id: string;
  icon: IconName;
  label: string;
  run: () => void;
  active?: boolean;
  danger?: boolean;
}

function useTools(): { tools: Tool[]; clipMode: boolean } {
  const t = useT();
  const sel = useUiStore((s) => s.selection);
  const snapping = useUiStore((s) => s.snapping);
  const tl = useTimeline();
  const clips = sel.map((id) => tl.clips[id]).filter(Boolean);
  if (!clips.length) {
    return {
      clipMode: false,
      tools: [
        { id: 'media', icon: 'media', label: t('tab.media'), run: () => open('media') },
        { id: 'library', icon: 'star', label: t('tab.library'), run: () => open('library') },
        { id: 'text', icon: 'text', label: t('titles.text'), run: () => A.addTextClip() },
        { id: 'titles', icon: 'shape', label: t('tab.titles'), run: () => open('titles') },
        { id: 'audio', icon: 'audio', label: t('tab.audio'), run: () => open('audio') },
        { id: 'effects', icon: 'fx', label: t('tab.effects'), run: () => open('effects') },
        { id: 'transitions', icon: 'transition', label: t('tab.transitions'), run: () => open('transitions') },
        { id: 'script', icon: 'script', label: t('tab.script'), run: () => open('script') },
        { id: 'layers3d', icon: 'layers', label: t('l3.short'), run: () => ui().set({ layers3d: !ui().layers3d }) },
        { id: 'firstCut', icon: 'magic', label: t('fc.short'), run: () => ui().set({ dialog: 'firstCut' }) },
        { id: 'templates', icon: 'film', label: t('m.templates'), run: () => ui().set({ dialog: 'templates' }) },
        { id: 'mixer', icon: 'mixer', label: t('panel.mixer'), run: () => open('mixer') },
        { id: 'split', icon: 'cut', label: t('m.split'), run: () => A.splitAtPlayhead() },
        { id: 'marker', icon: 'marker', label: t('m.marker'), run: () => A.addMarker() },
        { id: 'snap', icon: 'magnet', label: t('m.snap'), run: () => ui().set({ snapping: !snapping }), active: snapping },
        { id: 'trackV', icon: 'plus', label: t('m.trackV'), run: () => A.addTrack('video') },
        { id: 'trackA', icon: 'plus', label: t('m.trackA'), run: () => A.addTrack('audio') },
        { id: 'format', icon: 'gear', label: t('m.format'), run: () => ui().set({ dialog: 'settings' }) },
      ],
    };
  }
  const vTracks = new Set(tl.tracks.filter((x) => x.kind === 'video').map((x) => x.id));
  const visual = clips.filter((c) => vTracks.has(c.trackId));
  const media = useProjectStore.getState().project.media;
  const hasAudio = clips.some((c) => !vTracks.has(c.trackId) || (c.mediaId && media[c.mediaId]?.hasAudio));
  const first = visual[0] ?? clips[0];
  const sec = (key: TKey) => () => open('inspector', t(key));
  const tools: Tool[] = [
    { id: 'split', icon: 'cut', label: t('m.split'), run: () => A.splitAtPlayhead() },
    { id: 'edit', icon: 'edit', label: t('m.allProps'), run: () => open('inspector') },
  ];
  if (first.kind === 'text') tools.push({ id: 'textEdit', icon: 'text', label: t('inspector.text'), run: sec('inspector.text') });
  if (first.kind === 'shape') tools.push({ id: 'shape', icon: 'shape', label: t('inspector.shape'), run: sec('inspector.shape') });
  tools.push({ id: 'speed', icon: 'forward', label: t('m.speed'), run: sec('inspector.speed') });
  if (visual.length) {
    tools.push(
      { id: 'anim', icon: 'star', label: t('inspector.anim'), run: sec('inspector.anim') },
      { id: 'transform', icon: 'fit', label: t('m.transform'), run: sec('inspector.transform') },
      { id: 'crop', icon: 'safe', label: t('inspector.crop'), run: sec('inspector.crop') },
      { id: 'color', icon: 'color', label: t('page.color'), run: () => open('color') },
      { id: 'fx', icon: 'fx', label: t('inspector.effects'), run: sec('inspector.effects') },
      { id: 'trans', icon: 'transition', label: t('tab.transitions'), run: sec('inspector.transitions') },
    );
  }
  if (hasAudio) tools.push({ id: 'audio', icon: 'speaker', label: t('inspector.audio'), run: sec('inspector.audio') });
  tools.push({ id: 'auto', icon: 'wave', label: t('m.auto'), run: sec('auto.section') });
  if (visual.length === 1) tools.push({ id: 'track', icon: 'target', label: t('m.track'), run: sec('track.section') });
  tools.push(
    { id: 'keys', icon: 'diamond', label: t('m.keyframes'), run: sec('inspector.keyframeEditor') },
    { id: 'dup', icon: 'plus', label: t('cmd.duplicate'), run: () => runCommand('duplicate') },
    { id: 'del', icon: 'trash', label: t('cmd.delete'), run: () => A.deleteSelection(false), danger: true },
  );
  return { tools, clipMode: true };
}

function MToolbar({ vertical = false }: { vertical?: boolean }) {
  const t = useT();
  const { tools, clipMode } = useTools();
  const scroller = useRef<HTMLDivElement>(null);
  // Beim Wechsel zwischen Clip- und Grundwerkzeugen an den Anfang springen
  useEffect(() => {
    scroller.current?.scrollTo({ left: 0, top: 0 });
  }, [clipMode]);
  return (
    <div className={`flex shrink-0 bg-bg1 ${vertical ? 'w-[4.8rem] flex-col' : 'h-[4.9rem] border-t border-[rgb(var(--zc-skin-hi)/0.05)]'}`} data-testid="m-toolbar">
      {clipMode && (
        <button
          className={`flex shrink-0 items-center justify-center text-accenthi active:bg-bg3 ${vertical ? 'h-12 border-b border-[rgb(var(--zc-skin-hi)/0.06)]' : 'w-12 border-r border-[rgb(var(--zc-skin-hi)/0.06)]'}`}
          aria-label={t('m.back')}
          data-testid="m-deselect"
          onClick={() => ui().select([])}
        >
          <Icon name="chevronLeft" size={20} />
        </button>
      )}
      <div ref={scroller} className={`flex min-h-0 min-w-0 flex-1 ${vertical ? 'flex-col overflow-y-auto' : 'overflow-x-auto'} [scrollbar-width:none]`}>
        {tools.map((x) => (
          <button
            key={x.id}
            data-testid={`m-tool-${x.id}`}
            onClick={x.run}
            className={`group flex shrink-0 flex-col items-center justify-center gap-1 px-1 ${vertical ? 'h-[4.4rem] w-full' : 'h-full w-[4.5rem]'} ${x.danger ? 'text-danger' : x.active ? 'text-accenthi' : 'text-fg'}`}
          >
            <span className={`flex h-9 w-9 items-center justify-center rounded-[14px] transition-colors group-active:bg-accent/25 ${x.active ? 'bg-accent/15 shadow-[inset_0_0_0_1px_rgb(var(--zc-glow)/0.4)]' : 'bg-bg2 shadow-[inset_0_1px_0_rgb(var(--zc-skin-hi)/0.06)]'}`}>
              <Icon name={x.icon} size={19} />
            </span>
            <span className="zc-display w-full truncate text-center text-[0.78rem] font-medium leading-tight text-fg2">{x.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ Fenster

const SHEET_TITLES: Record<MobileSheet, TKey> = {
  menu: 'm.menu',
  media: 'tab.media',
  titles: 'tab.titles',
  audio: 'tab.audio',
  effects: 'tab.effects',
  transitions: 'tab.transitions',
  inspector: 'panel.inspector',
  color: 'page.color',
  mixer: 'panel.mixer',
  export: 'menu.export',
  subtitles: 'tab.titles',
      script: 'tc.title',
      library: 'tab.library',
};

/** Hochformat: Fenster von unten, Griff zum Vergrößern/Schließen */
function BottomSheet({ sheet }: { sheet: MobileSheet }) {
  const [h, setH] = useState(58);
  const drag = useRef<{ y0: number; h0: number } | null>(null);
  useEffect(() => setH(sheet === 'menu' ? 70 : 58), [sheet]);
  return (
    <>
      <div className="zc-layer zc-rise absolute inset-x-0 bottom-0 z-40 flex flex-col rounded-t-[26px] shadow-[0_-16px_50px_rgba(0,0,0,.6)]" style={{ height: `${h}%` }} data-testid="m-sheet">
        <div
          className="flex h-6 shrink-0 cursor-grab touch-none items-center justify-center"
          onPointerDown={(e) => {
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
            drag.current = { y0: e.clientY, h0: h };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            const parent = (e.currentTarget.parentElement?.parentElement as HTMLElement).getBoundingClientRect().height;
            setH(Math.max(15, Math.min(96, d.h0 - ((e.clientY - d.y0) / parent) * 100)));
          }}
          onPointerUp={() => {
            drag.current = null;
            setH((x) => (x < 30 ? (close(), 58) : x > 78 ? 96 : x));
          }}
        >
          <div className="h-1.5 w-11 rounded-full bg-fg3/45" />
        </div>
        <SheetBody sheet={sheet} expanded={h > 78} onExpand={() => setH((x) => (x > 78 ? 58 : 96))} />
      </div>
    </>
  );
}

function SheetBody({ sheet, expanded, onExpand }: { sheet: MobileSheet; expanded?: boolean; onExpand?: () => void }) {
  const t = useT();
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1 px-3">
        <span className="zc-display flex-1 text-[1.3rem] font-bold tracking-[-0.02em]">{t(SHEET_TITLES[sheet])}</span>
        {onExpand && (
          <button className="flex h-9 w-9 items-center justify-center rounded-full text-fg2 active:bg-bg3" aria-label={t('m.expand')} onClick={onExpand}>
            <Icon name={expanded ? 'chevronDown' : 'chevronRight'} size={16} className={expanded ? '' : '-rotate-90'} />
          </button>
        )}
        <button className="flex h-9 w-9 items-center justify-center rounded-full text-fg2 active:bg-bg3" aria-label={t('m.close')} data-testid="m-sheet-close" onClick={close}>
          <Icon name="close" size={16} />
        </button>
      </div>
      <div className="min-h-0 flex-1">
        <SheetContent sheet={sheet} />
      </div>
    </div>
  );
}

function SheetContent({ sheet }: { sheet: MobileSheet }) {
  switch (sheet) {
    case 'menu':
      return <MainMenu />;
    case 'media':
      return <LeftPanel only="media" />;
    case 'titles':
    case 'subtitles':
      return <LeftPanel only="titles" />;
    case 'audio':
      return <LeftPanel only="audio" />;
    case 'effects':
      return <LeftPanel only="effects" />;
    case 'transitions':
      return <LeftPanel only="transitions" />;
    case 'library':
      return <LeftPanel only="library" />;
    case 'script':
      return <LeftPanel only="script" />;
    case 'inspector':
      return <Inspector />;
    case 'color':
      return <ColorSheet />;
    case 'mixer':
      return <Mixer />;
    case 'export':
      return <ExportPage />;
  }
}

function ColorSheet() {
  const t = useT();
  const [scopes, setScopes] = useState(false);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <button className="mx-2 mb-1 flex h-8 shrink-0 items-center gap-2 rounded-lg bg-bg2 px-3 text-fg2" onClick={() => setScopes(!scopes)}>
        <Icon name={scopes ? 'chevronDown' : 'chevronRight'} size={12} />
        {t('m.scopes')}
      </button>
      {scopes && (
        <div className="h-44 shrink-0">
          <Scopes />
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ColorTools />
      </div>
    </div>
  );
}

function FullSheet({ title, content }: { title: TKey; content: ReactNode }) {
  const t = useT();
  return (
    <div className="zc-rise flex h-full flex-col" data-testid="m-fullsheet">
      <div className="flex h-12 shrink-0 items-center gap-1 px-1.5">
        <TapIcon icon="chevronLeft" label={t('m.back')} onClick={close} testid="m-fullsheet-back" />
        <span className="zc-display flex-1 text-[1.3rem] font-bold tracking-[-0.02em]">{t(title)}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{content}</div>
    </div>
  );
}

// ------------------------------------------------------------------ Hauptmenü

function MainMenu() {
  const t = useT();
  const lang = useUiStore((s) => s.lang);
  const mode = useUiStore((s) => s.mode);
  const uiSounds = useUiStore((s) => s.uiSounds);
  const autoFs = useUiStore((s) => s.autoFullscreen);
  const canInstall = usePwa((s) => s.canInstall);
  const item = (icon: IconName, label: string, fn: () => void, testid?: string) => (
    <button
      data-testid={testid}
      className="flex h-12 w-full items-center gap-3 rounded-xl px-3 text-left active:bg-bg3"
      onClick={() => {
        close();
        fn();
      }}
    >
      <Icon name={icon} size={18} className="text-fg2" />
      <span className="flex-1">{label}</span>
    </button>
  );
  return (
    <div className="h-full overflow-y-auto px-2 pb-6">
      {canInstall && (
        <button data-testid="m-install" className="mb-2 flex h-12 w-full items-center gap-3 rounded-xl zc-primary zc-display px-3.5 text-left font-bold" onClick={() => void promptInstall()}>
          <Icon name="import" size={18} />
          <span className="flex-1">{t('pwa.install')}</span>
        </button>
      )}
      {!canInstall && iosNeedsManualInstall && <p className="mb-2 rounded-xl bg-bg2 px-3 py-2 text-[0.9rem] leading-snug text-fg2">{t('pwa.iosHint')}</p>}
      {item('plus', t('menu.newProject'), () => newProject())}
      {item('film', t('menu.newFromTemplate'), () => ui().set({ dialog: 'templates' }), 'm-menu-templates')}
      {item('folderOpen', t('menu.projectManager'), () => ui().set({ dialog: 'project' }))}
      {item('import', t('cmd.import'), () => A.pickAndImport())}
      {item('save', t('cmd.save'), () => saveProject())}
      {item('upload', t('menu.saveAs'), () => saveProjectFile(true))}
      {item('deliver', t('backup.menu'), () => void backupProject(getProject().id), 'm-backup')}
      {item('folder', t('menu.openFile'), () => openProjectFile())}
      <div className="mx-3 my-1 h-px bg-line" />
      {item('users', t('collab.share'), () => ui().set({ dialog: 'collab' }))}
      {item('gear', t('menu.projectSettings'), () => ui().set({ dialog: 'settings' }))}
      {item('wave', t('menu.performance'), () => ui().set({ dialog: 'performance' }))}
      <div className="mx-3 my-1 h-px bg-line" />
      <div className="flex items-center gap-2 px-3 py-2">
        <span className="flex-1 text-fg2">{t('m.mode')}</span>
        {(['easy', 'pro'] as const).map((m) => (
          <button key={m} className={`h-9 rounded-full px-4 ${mode === m ? 'bg-accent text-white' : 'bg-bg2 text-fg2'}`} onClick={() => ui().set({ mode: m })}>
            {m === 'easy' ? t('mode.easy') : t('mode.pro')}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2 px-3 py-2">
        <span className="flex-1 text-fg2">{t('m.language')}</span>
        {(['de', 'en'] as const).map((l) => (
          <button key={l} className={`h-9 rounded-full px-4 ${lang === l ? 'bg-accent text-white' : 'bg-bg2 text-fg2'}`} onClick={() => ui().set({ lang: l })}>
            {l.toUpperCase()}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2 px-3 py-2">
        <span className="flex-1 text-fg2">{t('cmd.uiSounds')}</span>
        <button data-testid="m-sounds" className={`h-9 rounded-full px-4 ${uiSounds ? 'bg-accent text-white' : 'bg-bg2 text-fg2'}`} onClick={() => runCommand('uiSounds')}>
          {uiSounds ? t('m.on') : t('m.off')}
        </button>
      </div>
      {fullscreenSupported() && !inNativeShell && (
        <div className="flex items-center gap-2 px-3 py-2">
          <span className="flex-1 text-fg2">{t('m.autoFullscreen')}</span>
          <button data-testid="m-fullscreen" className={`h-9 rounded-full px-4 ${autoFs ? 'bg-accent text-white' : 'bg-bg2 text-fg2'}`} onClick={() => ui().set({ autoFullscreen: !autoFs })}>
            {autoFs ? t('m.on') : t('m.off')}
          </button>
        </div>
      )}
      {androidBrowser && item('deliver', t('native.download'), () => window.open(APK_URL, '_blank'))}
      {item('grid', t('m.desktopView'), () => ui().set({ layoutPref: 'desktop' }), 'm-desktop')}
      {item('magic', t('tour.menu'), () => startTour(), 'm-tour')}
      {item('cloud', t('cloud.title'), () => ui().set({ dialog: 'cloud' }), 'm-cloud')}
      {item('play', t('sample.menu'), () => void openSample(false), 'm-sample')}
      {item('help', t('menu.about'), () => ui().set({ dialog: 'about' }))}
      {item('warning', t('fb.menuShort'), () => ui().set({ dialog: 'feedback', feedbackKind: 'bug' }), 'm-feedback')}
      {item('safe', t('legal.short'), () => ui().set({ dialog: 'legal', legalTab: 'privacy' }), 'm-legal')}
    </div>
  );
}
