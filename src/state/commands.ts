/** Zentrale Befehlsausführung für Tastaturkürzel und Menüs */
import { closeCompound, nestSelection } from './compound';
import { timelineDuration } from '../core/timelineOps';
import { engine } from '../engine/playbackEngine';
import { saveProject } from '../project/persistence';
import * as A from './actions';
import { playback } from './playbackStore';
import { getTimeline, useProjectStore } from './projectStore';
import { multicamClipAt, switchAngle } from './multicam';
import { sound } from '../ui/sounds';
import { comboFromEvent, commandForCombo, type CommandId } from './shortcuts';
import { ui } from './uiStore';
import { togglePreviewWindow } from '../ui/viewer/PreviewWindow';

/** Von der Timeline registrierte View-Funktionen (Zoom) */
export const timelineView = {
  zoomBy: (_f: number) => {},
  fit: () => {},
};

/** Vom Viewer registriert */
export const viewerView = {
  fullscreen: () => {},
};

export function runCommand(id: CommandId) {
  const fps = useProjectStore.getState().project.settings.fps;
  switch (id) {
    case 'playPause':
      return engine.togglePlay();
    case 'selectTool':
      return ui().set({ tool: 'select' });
    case 'trimTool':
      return ui().set({ tool: 'trim' });
    case 'bladeTool':
      return ui().set({ tool: 'blade' });
    case 'marker':
      return A.addMarker();
    case 'snapping':
      return ui().set({ snapping: !ui().snapping });
    case 'linkedSelection':
      return ui().set({ linkedSelection: !ui().linkedSelection });
    case 'inPoint':
      return A.setInPoint();
    case 'outPoint':
      return A.setOutPoint();
    case 'clearInOut':
      return A.clearInOut();
    case 'shuttleBack':
      return engine.shuttle(-1);
    case 'pause':
      return engine.pause();
    case 'shuttleForward':
      return engine.shuttle(1);
    case 'split':
      return A.splitAtPlayhead();
    case 'undo':
      sound.undo();
      return useProjectStore.getState().undo();
    case 'redo':
      return useProjectStore.getState().redo();
    case 'copy':
      return A.copySelection();
    case 'cut':
      return A.cutSelection();
    case 'paste':
      return A.paste();
    case 'duplicate':
      return A.duplicateSelection();
    case 'nest':
      return nestSelection();
    case 'exitNest':
      return closeCompound();
    case 'save':
      return void saveProject();
    case 'delete':
      return A.deleteSelection(false);
    case 'rippleDelete':
      return A.deleteSelection(true);
    case 'prevFrame':
      return engine.step(-1);
    case 'nextFrame':
      return engine.step(1);
    case 'prevFrame10':
      return engine.step(-Math.round(fps));
    case 'nextFrame10':
      return engine.step(Math.round(fps));
    case 'prevEdit':
      return A.jumpEdit(-1);
    case 'nextEdit':
      return A.jumpEdit(1);
    case 'prevMarker':
      return A.jumpMarker(-1);
    case 'nextMarker':
      return A.jumpMarker(1);
    case 'home':
      return engine.seek(0);
    case 'end':
      return engine.seek(Math.max(0, timelineDuration(getTimeline()) - 1));
    case 'selectAll':
      return ui().select(Object.keys(getTimeline().clips));
    case 'deselect':
      return ui().select([]);
    case 'zoomIn':
      return timelineView.zoomBy(1.4);
    case 'zoomOut':
      return timelineView.zoomBy(1 / 1.4);
    case 'zoomFit':
      return timelineView.fit();
    case 'linkToggle': {
      const tl = getTimeline();
      const sel = ui().selection.map((i) => tl.clips[i]).filter(Boolean);
      return A.linkSelection(!sel.some((c) => c.linkId));
    }
    case 'fullscreen':
      return viewerView.fullscreen();
    case 'import':
      return void A.pickAndImport();
    case 'addText':
      return A.addTextClip();
    case 'palette':
      return ui().set({ dialog: ui().dialog === 'palette' ? null : 'palette' });
    case 'focusMode':
      return A.toggleFocusMode();
    case 'skimming':
      return A.toggleSkimming();
    case 'uiSounds':
      ui().set({ uiSounds: !ui().uiSounds });
      if (ui().uiSounds) sound.pop();
      return;
    case 'previewWindow':
      return void togglePreviewWindow();
    case 'scrubAudio':
      return ui().set({ scrubAudio: !ui().scrubAudio });
  }
}

/** Globaler Tastatur-Handler (ignoriert Eingabefelder) */
export function installKeyboard() {
  window.addEventListener('keydown', (e) => {
    const el = e.target as HTMLElement;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) {
      if (!(e.ctrlKey || e.metaKey) || ['c', 'v', 'x', 'a', 'z'].includes(e.key.toLowerCase())) return;
    }
    if (ui().dialog === 'shortcuts') return; // Kürzel-Editor erfasst Tasten selbst
    if (ui().home && !ui().dialog) return; // Startbildschirm hat eigene Tasten
    // Mehrkamera: Ziffern 1–9 schneiden auf den Winkel
    if (/^[1-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey && multicamClipAt(Math.round(playback().frame))) {
      e.preventDefault();
      switchAngle(+e.key - 1);
      return;
    }
    const combo = comboFromEvent(e);
    // In Dialogen bleibt Tab die normale Fokus-Navigation
    if (ui().dialog && combo === 'Tab') return;
    const cmd = commandForCombo(combo);
    if (!cmd) return;
    e.preventDefault();
    runCommand(cmd);
  });
}
