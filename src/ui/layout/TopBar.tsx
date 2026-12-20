import { useState } from 'react';
import { getProject } from '../../state/projectStore';
import { backupProject } from '../../project/package';
import { useT } from '../../i18n';
import { newProject, openProjectFile, saveProject, saveProjectFile } from '../../project/persistence';
import * as A from '../../state/actions';
import { runCommand } from '../../state/commands';
import { useProjectStore } from '../../state/projectStore';
import { ui, useUiStore } from '../../state/uiStore';
import { useCollabStore } from '../../state/collabStore';
import { CollabButton } from '../collab/CollabUi';
import { ClaudeBadge } from '../magic/ClaudeDialog';
import { IconButton, Menu } from '../common/controls';
import { Icon } from '../common/Icon';
import { BrandMark, Wordmark } from '../common/Brand';
import { openHome } from '../home/Home';
import { useExportStore } from '../../export/exporter';
import { promptInstall, usePwa } from '../../platform/pwa';
import { previewWindowSupported } from '../viewer/PreviewWindow';
import { openSample, startTour } from '../intro/Intro';
import { CloudChip } from '../cloud/CloudUi';

export function TopBar() {
  const t = useT();
  const name = useProjectStore((s) => s.project.name);
  const live = useCollabStore((s) => s.status !== 'off');
  const cu = useCollabStore((s) => s.undo);
  const lUndo = useProjectStore((s) => s.past.length > 0);
  const lRedo = useProjectStore((s) => s.future.length > 0);
  const lUndoLabel = useProjectStore((s) => s.past[s.past.length - 1]?.label);
  const lRedoLabel = useProjectStore((s) => s.future[0]?.label);
  const canUndo = live ? cu.canUndo : lUndo;
  const canRedo = live ? cu.canRedo : lRedo;
  const undoLabel = live ? cu.undoLabel : lUndoLabel;
  const redoLabel = live ? cu.redoLabel : lRedoLabel;
  const dirty = useProjectStore((s) => s.revision !== s.savedRevision);
  const mode = useUiStore((s) => s.mode);
  const lang = useUiStore((s) => s.lang);
  const panels = useUiStore((s) => s.panels);
  const snapping = useUiStore((s) => s.snapping);
  const focusMode = useUiStore((s) => s.focusMode);
  const skimming = useUiStore((s) => s.skimming);
  const uiSounds = useUiStore((s) => s.uiSounds);
  const scrubAudio = useUiStore((s) => s.scrubAudio);
  const previewWindow = useUiStore((s) => s.previewWindow);
  const [editing, setEditing] = useState(false);
  const canInstall = usePwa((s) => s.canInstall);

  return (
    <div className="flex h-[3.4rem] shrink-0 items-center gap-1 px-3.5">
      <button data-testid="open-home" className="mr-2 flex items-center gap-2 rounded-xl py-1 pr-1.5 text-left hover:bg-bg3/60" title={t('home.startscreen')} onClick={() => void openHome()}>
        <BrandMark size={27} className="drop-shadow-[0_3px_8px_rgb(208_67_127/0.45)]" />
        <div className="flex flex-col leading-none">
          <Wordmark className="text-[1.3rem]" />
          <span className="zc-display mt-0.5 hidden text-[0.74rem] font-medium tracking-[0.01em] text-gold/80 xl:inline">{t('app.by')}</span>
        </div>
      </button>
      <Menu
        label={t('menu.file')}
        items={[
          { label: t('home.startscreen'), onClick: () => void openHome() },
          { label: t('menu.newProject'), onClick: () => newProject() },
          { label: t('menu.newFromTemplate'), onClick: () => ui().set({ dialog: 'templates' }) },
          ...(canInstall ? [{ label: t('pwa.install'), onClick: () => void promptInstall() }] : []),
          { label: t('menu.projectManager'), onClick: () => ui().set({ dialog: 'project' }) },
          { label: t('menu.openFile'), onClick: () => openProjectFile() },
          { separator: true },
          { label: t('cmd.save'), shortcut: 'Ctrl+S', onClick: () => saveProject() },
          { label: t('menu.saveAs'), onClick: () => saveProjectFile(true) },
          { label: t('backup.menu'), onClick: () => void backupProject(getProject().id) },
          { label: t('cloud.menu'), onClick: () => ui().set({ dialog: 'cloud' }) },
          { separator: true },
          { label: t('cmd.import'), shortcut: 'Ctrl+I', onClick: () => A.pickAndImport() },
          { label: t('menu.projectSettings'), onClick: () => ui().set({ dialog: 'settings' }) },
          { label: t('menu.performance'), onClick: () => ui().set({ dialog: 'performance' }) },
          { separator: true },
          { label: t('menu.export'), onClick: () => ui().set({ page: 'export' }) },
        ]}
      />
      <Menu
        label={t('menu.edit')}
        items={[
          { label: `${t('cmd.undo')}${undoLabel ? ': ' + undoLabel : ''}`, shortcut: 'Ctrl+Z', onClick: () => runCommand('undo'), disabled: !canUndo },
          { label: `${t('cmd.redo')}${redoLabel ? ': ' + redoLabel : ''}`, shortcut: 'Ctrl+Shift+Z', onClick: () => runCommand('redo'), disabled: !canRedo },
          { separator: true },
          { label: t('cmd.cut'), shortcut: 'Ctrl+X', onClick: () => runCommand('cut') },
          { label: t('cmd.copy'), shortcut: 'Ctrl+C', onClick: () => runCommand('copy') },
          { label: t('cmd.paste'), shortcut: 'Ctrl+V', onClick: () => runCommand('paste') },
          { label: t('cmd.duplicate'), shortcut: 'Ctrl+D', onClick: () => runCommand('duplicate') },
          { label: t('cmd.delete'), shortcut: 'Entf', onClick: () => runCommand('delete') },
          { label: t('cmd.rippleDelete'), shortcut: 'Shift+Entf', onClick: () => runCommand('rippleDelete') },
          { separator: true },
          { label: t('cmd.selectAll'), shortcut: 'Ctrl+A', onClick: () => runCommand('selectAll') },
          { label: t('menu.shortcuts'), onClick: () => ui().set({ dialog: 'shortcuts' }) },
        ]}
      />
      <Menu
        label={t('menu.timeline')}
        items={[
          { label: t('cmd.split'), shortcut: 'Ctrl+B', onClick: () => runCommand('split') },
          { label: t('cmd.marker'), shortcut: 'M', onClick: () => runCommand('marker') },
          { label: t('cmd.inPoint'), shortcut: 'I', onClick: () => runCommand('inPoint') },
          { label: t('cmd.outPoint'), shortcut: 'O', onClick: () => runCommand('outPoint') },
          { label: t('cmd.clearInOut'), shortcut: 'Alt+X', onClick: () => runCommand('clearInOut') },
          { separator: true },
          { label: t('clip.link'), onClick: () => A.linkSelection(true) },
          { label: t('clip.unlink'), shortcut: 'Ctrl+L', onClick: () => A.linkSelection(false) },
          { label: t('clip.group'), onClick: () => A.groupSelection(true) },
          { label: t('clip.ungroup'), onClick: () => A.groupSelection(false) },
          { separator: true },
          { label: t('tool.snapping'), shortcut: 'N', checked: snapping, onClick: () => runCommand('snapping') },
          { label: t('track.addVideo'), onClick: () => A.addTrack('video') },
          { label: t('track.addAudio'), onClick: () => A.addTrack('audio') },
          { label: t('cmd.addText'), shortcut: 'Ctrl+T', onClick: () => A.addTextClip() },
        ]}
      />
      <Menu
        label={t('menu.view')}
        items={[
          { label: t('menu.panelLeft'), checked: panels.left, onClick: () => ui().set({ panels: { ...panels, left: !panels.left } }) },
          { label: t('menu.panelRight'), checked: panels.right, onClick: () => ui().set({ panels: { ...panels, right: !panels.right } }) },
          { label: t('menu.panelTimeline'), checked: panels.timeline, onClick: () => ui().set({ panels: { ...panels, timeline: !panels.timeline } }) },
          { label: t('menu.sourceMonitor'), checked: useUiStore.getState().showSourceMonitor, onClick: () => ui().set({ showSourceMonitor: !ui().showSourceMonitor }) },
          { separator: true },
          { label: t('cmd.focusMode'), shortcut: 'Tab', checked: focusMode, onClick: () => runCommand('focusMode') },
          { label: t('cmd.skimming'), shortcut: 'S', checked: skimming, onClick: () => runCommand('skimming') },
          { label: t('cmd.scrubAudio'), checked: scrubAudio, onClick: () => runCommand('scrubAudio') },
          { label: t('cmd.uiSounds'), checked: uiSounds, onClick: () => runCommand('uiSounds') },
          { label: t('cmd.fullscreen'), shortcut: 'F', onClick: () => runCommand('fullscreen') },
          ...(previewWindowSupported() ? [{ label: t('pw.open'), shortcut: 'Shift+F', checked: previewWindow, onClick: () => runCommand('previewWindow') }] : []),
          { label: t('m.mobileView'), onClick: () => ui().set({ layoutPref: 'mobile' }) },
          { label: t('menu.resetLayout'), onClick: () => ui().set({ panels: { left: true, right: true, timeline: true }, sizes: { left: 300, right: 320, timeline: 300 } }) },
        ]}
      />
      <Menu
        label={t('menu.help')}
        items={[
          { label: t('cmd.palette'), shortcut: 'Ctrl+K', onClick: () => runCommand('palette') },
          { label: t('tour.menu'), onClick: () => startTour() },
          { label: t('sample.menu'), onClick: () => void openSample(false) },
          { label: t('menu.shortcuts'), onClick: () => ui().set({ dialog: 'shortcuts' }) },
          { label: t('claude.menu'), onClick: () => ui().set({ dialog: 'claude' }) },
          { label: t('fb.menu'), onClick: () => ui().set({ dialog: 'feedback', feedbackKind: 'bug' }) },
          { label: t('fb.menuIdea'), onClick: () => ui().set({ dialog: 'feedback', feedbackKind: 'idea' }) },
          { label: t('legal.privacy'), onClick: () => ui().set({ dialog: 'legal', legalTab: 'privacy' }) },
          { label: t('legal.licenses'), onClick: () => ui().set({ dialog: 'legal', legalTab: 'licenses' }) },
          { label: t('legal.imprint'), onClick: () => ui().set({ dialog: 'legal', legalTab: 'imprint' }) },
          { label: t('menu.about'), onClick: () => ui().set({ dialog: 'about' }) },
        ]}
      />

      <div className="flex flex-1 items-center justify-center gap-1.5">
        {editing ? (
          <input
            autoFocus
            className="zc-input w-56 text-center"
            defaultValue={name}
            onBlur={(e) => {
              if (e.target.value.trim()) A.renameProject(e.target.value.trim());
              setEditing(false);
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            }}
          />
        ) : (
          <button className="zc-display max-w-72 truncate rounded-lg px-2.5 py-1 text-[1.02rem] font-semibold text-fg hover:bg-bg3" onClick={() => setEditing(true)} title={t('project.renameTip')}>
            {name}
          </button>
        )}
        <span className={`text-[0.8rem] ${dirty ? 'text-warn' : 'text-fg3'}`} title={dirty ? t('project.unsavedTip') : t('project.savedTip')}>
          {dirty ? '●' : t('project.autosaved')}
        </span>
      </div>

      <button
        data-testid="palette-open"
        className="mr-1 flex h-8 items-center gap-2 rounded-full border border-line px-3 text-[0.92rem] text-fg3 hover:border-accent/50 hover:text-fg"
        title={`${t('cmd.palette')} (Ctrl+K)`}
        onClick={() => runCommand('palette')}
      >
        <Icon name="search" size={13} />
        <span className="hidden lg:inline">{t('cmd.palette')}</span>
        <kbd className="rounded bg-bg3 px-1 font-mono text-[0.72rem]">Ctrl K</kbd>
      </button>
      <ClaudeBadge />
      <CollabButton />
      <div className="mx-1 h-5 w-px bg-white/10" />
      <IconButton icon="undo" title={`${t('cmd.undo')} (Ctrl+Z)${undoLabel ? ': ' + undoLabel : ''}`} disabled={!canUndo} onClick={() => runCommand('undo')} />
      <IconButton icon="redo" title={`${t('cmd.redo')} (Ctrl+Shift+Z)${redoLabel ? ': ' + redoLabel : ''}`} disabled={!canRedo} onClick={() => runCommand('redo')} />
      <IconButton icon="save" title={`${t('cmd.save')} (Ctrl+S)`} onClick={() => saveProject()} />
      <IconButton icon="gear" title={t('menu.projectSettings')} onClick={() => ui().set({ dialog: 'settings' })} />
      <div className="mx-1.5 h-5 w-px bg-line2" />
      <div data-tour="mode" className="zc-well flex h-8 items-center gap-0.5 rounded-[10px] p-0.5" title={t('mode.tip')}>
        {(['easy', 'pro'] as const).map((m) => (
          <button key={m} className={`zc-display h-7 rounded-lg px-3 text-[0.96rem] font-semibold ${mode === m ? 'zc-raised' : 'text-fg3 hover:text-fg'}`} onClick={() => ui().set({ mode: m })}>
            {m === 'easy' ? t('mode.easy') : t('mode.pro')}
          </button>
        ))}
      </div>
      <button className="h-8 rounded-lg px-2 text-[0.96rem] font-medium text-fg2 hover:bg-bg3" title={t('lang.tip')} onClick={() => ui().set({ lang: lang === 'de' ? 'en' : 'de' })}>
        {lang.toUpperCase()}
      </button>
      <CloudChip />
      <button data-tour="export" className="zc-primary zc-display ml-1.5 flex h-9 items-center gap-2 rounded-full px-5 text-[1.02rem] font-bold" onClick={() => ui().set({ page: 'export' })}>
        <Icon name="export" size={13} />
        <ExportLabel />
      </button>
    </div>
  );
}

/** Export-Knopf zeigt den Fortschritt laufender Hintergrund-Exporte */
export function ExportLabel() {
  const t = useT();
  const p = useExportStore((s) => (s.running && s.total > 0 ? Math.floor((s.done / s.total) * 100) : null));
  return <span data-testid="export-progress">{p !== null ? t('queue.badge', { p }) : t('menu.export')}</span>;
}
