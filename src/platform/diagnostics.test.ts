import { describe, expect, it, vi } from 'vitest';

vi.mock('../state/projectStore', () => ({ getProject: () => { throw new Error('kein Projekt'); } }));
vi.mock('../state/uiStore', () => ({ ui: () => ({}) }));
vi.mock('./pwa', () => ({ inNativeShell: false }));

import { cleanError } from './diagnostics';

describe('Fehlertexte', () => {
  it('entfernt Adressen und Pfade, behält Dateinamen', () => {
    expect(cleanError('TypeError: x is undefined (https://jonizibl.github.io/ZwiebelCutter/assets/index-abc.js?v=1:12)')).toBe('TypeError: x is undefined (index-abc.js:12)');
    expect(cleanError('at blob:https://a.b/5f3c-11 and file:///home/jo/Videos/urlaub.mp4')).toBe('at 5f3c-11 and urlaub.mp4');
    expect(cleanError('a\n   b')).toBe('a b');
    expect(cleanError('y'.repeat(1000)).length).toBe(300);
  });
});
