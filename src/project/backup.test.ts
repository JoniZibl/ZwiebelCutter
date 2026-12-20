import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../platform/host', () => ({
  safeStorage: {
    get: (k: string) => mem.get(k) ?? null,
    set: (k: string, v: string) => void mem.set(k, v),
  },
}));
vi.mock('../state/projectStore', () => ({ useProjectStore: { subscribe: () => () => {} } }));
vi.mock('../media/storage', () => ({ requestPersistent: async () => true, storageInfo: async () => null }));
vi.mock('../state/toastStore', () => ({ toast: () => 0 }));
vi.mock('../i18n', () => ({ t: (k: string) => k }));

const mem = vi.hoisted(() => new Map<string, string>());

const { backupDue, backupState, forgetBackup, markBackedUp, noteEdit, DUE_MINUTES } = await import('./backup');

describe('Sicherungs-Erinnerung', () => {
  beforeEach(() => mem.clear());

  it('zählt höchstens eine Bearbeitung pro Minute', () => {
    const t0 = Date.UTC(2026, 0, 5, 10, 0, 0);
    noteEdit('p', t0);
    noteEdit('p', t0 + 20_000);
    noteEdit('p', t0 + 61_000);
    expect(backupState('p').mins).toBe(2);
    expect(backupState('p').days).toEqual(['2026-01-05']);
  });

  it('wird nach genug Arbeitszeit oder an zwei Tagen fällig', () => {
    expect(backupDue({ days: ['2026-01-05'], mins: DUE_MINUTES - 1 })).toBe(false);
    expect(backupDue({ days: ['2026-01-05'], mins: DUE_MINUTES })).toBe(true);
    expect(backupDue({ days: ['2026-01-05', '2026-01-06'], mins: 3 })).toBe(true);
  });

  it('Sicherung setzt den Zähler zurück, Löschen vergisst das Projekt', () => {
    const t0 = Date.UTC(2026, 0, 5, 10, 0, 0);
    for (let i = 0; i < 50; i++) noteEdit('p', t0 + i * 60_000);
    expect(backupDue(backupState('p'))).toBe(true);
    markBackedUp('p');
    const s = backupState('p');
    expect(s.at).toBeGreaterThan(0);
    expect(backupDue(s)).toBe(false);
    forgetBackup('p');
    expect(backupState('p').at).toBeUndefined();
  });
});
