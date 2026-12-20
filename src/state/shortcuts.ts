/**
 * Anpassbare Tastaturkürzel. Bindungen werden als normalisierte Strings
 * gespeichert, z. B. "Ctrl+Shift+Z", "Space", "ArrowLeft".
 */
import { safeStorage } from '../platform/host';
import { create } from 'zustand';
import type { TKey } from '../i18n';

export type CommandId =
  | 'playPause' | 'selectTool' | 'trimTool' | 'bladeTool' | 'marker' | 'snapping' | 'inPoint' | 'outPoint'
  | 'shuttleBack' | 'pause' | 'shuttleForward' | 'split' | 'undo' | 'redo' | 'copy' | 'cut' | 'paste'
  | 'save' | 'delete' | 'rippleDelete' | 'prevFrame' | 'nextFrame' | 'prevFrame10' | 'nextFrame10'
  | 'prevEdit' | 'nextEdit' | 'home' | 'end' | 'duplicate' | 'selectAll' | 'deselect' | 'zoomIn' | 'zoomOut'
  | 'zoomFit' | 'linkToggle' | 'fullscreen' | 'import' | 'clearInOut' | 'prevMarker' | 'nextMarker' | 'addText' | 'linkedSelection' | 'nest' | 'exitNest' | 'palette' | 'focusMode' | 'skimming' | 'uiSounds' | 'scrubAudio' | 'previewWindow';

export const COMMANDS: { id: CommandId; label: TKey; default: string[] }[] = [
  { id: 'palette', label: 'cmd.palette', default: ['Ctrl+K'] },
  { id: 'focusMode', label: 'cmd.focusMode', default: ['Tab'] },
  { id: 'skimming', label: 'cmd.skimming', default: ['S'] },
  { id: 'scrubAudio', label: 'cmd.scrubAudio', default: [] },
  { id: 'uiSounds', label: 'cmd.uiSounds', default: [] },
  { id: 'playPause', label: 'cmd.playPause', default: ['Space'] },
  { id: 'selectTool', label: 'cmd.selectTool', default: ['A'] },
  { id: 'trimTool', label: 'cmd.trimTool', default: ['T'] },
  { id: 'bladeTool', label: 'cmd.bladeTool', default: ['B'] },
  { id: 'marker', label: 'cmd.marker', default: ['M'] },
  { id: 'snapping', label: 'cmd.snapping', default: ['N'] },
  { id: 'inPoint', label: 'cmd.inPoint', default: ['I'] },
  { id: 'outPoint', label: 'cmd.outPoint', default: ['O'] },
  { id: 'clearInOut', label: 'cmd.clearInOut', default: ['Alt+X'] },
  { id: 'shuttleBack', label: 'cmd.shuttleBack', default: ['J'] },
  { id: 'pause', label: 'cmd.pause', default: ['K'] },
  { id: 'shuttleForward', label: 'cmd.shuttleForward', default: ['L'] },
  { id: 'split', label: 'cmd.split', default: ['Ctrl+B', 'Ctrl+\\'] },
  { id: 'undo', label: 'cmd.undo', default: ['Ctrl+Z'] },
  { id: 'redo', label: 'cmd.redo', default: ['Ctrl+Shift+Z', 'Ctrl+Y'] },
  { id: 'copy', label: 'cmd.copy', default: ['Ctrl+C'] },
  { id: 'cut', label: 'cmd.cut', default: ['Ctrl+X'] },
  { id: 'paste', label: 'cmd.paste', default: ['Ctrl+V'] },
  { id: 'duplicate', label: 'cmd.duplicate', default: ['Ctrl+D'] },
  { id: 'save', label: 'cmd.save', default: ['Ctrl+S'] },
  { id: 'delete', label: 'cmd.delete', default: ['Delete', 'Backspace'] },
  { id: 'rippleDelete', label: 'cmd.rippleDelete', default: ['Shift+Delete', 'Shift+Backspace'] },
  { id: 'prevFrame', label: 'cmd.prevFrame', default: ['ArrowLeft'] },
  { id: 'nextFrame', label: 'cmd.nextFrame', default: ['ArrowRight'] },
  { id: 'prevFrame10', label: 'cmd.prevFrame10', default: ['Shift+ArrowLeft'] },
  { id: 'nextFrame10', label: 'cmd.nextFrame10', default: ['Shift+ArrowRight'] },
  { id: 'prevEdit', label: 'cmd.prevEdit', default: ['ArrowUp'] },
  { id: 'nextEdit', label: 'cmd.nextEdit', default: ['ArrowDown'] },
  { id: 'prevMarker', label: 'cmd.prevMarker', default: ['Shift+ArrowUp'] },
  { id: 'nextMarker', label: 'cmd.nextMarker', default: ['Shift+ArrowDown'] },
  { id: 'home', label: 'cmd.home', default: ['Home'] },
  { id: 'end', label: 'cmd.end', default: ['End'] },
  { id: 'selectAll', label: 'cmd.selectAll', default: ['Ctrl+A'] },
  { id: 'deselect', label: 'cmd.deselect', default: ['Escape'] },
  { id: 'zoomIn', label: 'cmd.zoomIn', default: ['Ctrl+=', '='] },
  { id: 'zoomOut', label: 'cmd.zoomOut', default: ['Ctrl+-', '-'] },
  { id: 'zoomFit', label: 'cmd.zoomFit', default: ['Shift+Z'] },
  { id: 'linkToggle', label: 'cmd.linkToggle', default: ['Ctrl+L'] },
  { id: 'linkedSelection', label: 'cmd.linkedSelection', default: ['Ctrl+Shift+L'] },
  { id: 'nest', label: 'nest.create', default: ['Ctrl+Alt+G'] },
  { id: 'exitNest', label: 'nest.back', default: ['Ctrl+Shift+ArrowUp'] },
  { id: 'fullscreen', label: 'cmd.fullscreen', default: ['F'] },
  { id: 'previewWindow', label: 'pw.open', default: ['Shift+F'] },
  { id: 'import', label: 'cmd.import', default: ['Ctrl+I'] },
  { id: 'addText', label: 'cmd.addText', default: ['Ctrl+T'] },
];

export function comboFromEvent(e: KeyboardEvent): string {
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  let k = e.key;
  if (e.code === 'Space') k = 'Space';
  else if (k.length === 1) k = k.toUpperCase();
  if (k === '+') k = '=';
  if (k === '_') k = '-';
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(k)) return parts.join('+');
  parts.push(k);
  return parts.join('+');
}

interface ShortcutState {
  bindings: Record<CommandId, string[]>;
  setBinding: (id: CommandId, keys: string[]) => void;
  reset: () => void;
}

const defaults = () => Object.fromEntries(COMMANDS.map((c) => [c.id, c.default])) as Record<CommandId, string[]>;

function load(): Record<CommandId, string[]> {
  try {
    return { ...defaults(), ...JSON.parse(safeStorage.get('zc.shortcuts') || '{}') };
  } catch {
    return defaults();
  }
}

export const useShortcuts = create<ShortcutState>((set, get) => ({
  bindings: load(),
  setBinding: (id, keys) => {
    const b = { ...get().bindings, [id]: keys };
    safeStorage.set('zc.shortcuts', JSON.stringify(b));
    set({ bindings: b });
  },
  reset: () => {
    safeStorage.remove('zc.shortcuts');
    set({ bindings: defaults() });
  },
}));

export function commandForCombo(combo: string): CommandId | null {
  const b = useShortcuts.getState().bindings;
  for (const id in b) if (b[id as CommandId].includes(combo)) return id as CommandId;
  return null;
}
