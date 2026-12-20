/**
 * Schutz vor Datenverlust. Projekte liegen nur im Browser-Speicher – wer die
 * Website-Daten löscht oder der Browser bei Platzmangel aufräumt, verliert sie.
 * Darum:
 *  - nach dem ersten Import bittet die App den Browser, den Speicher dauerhaft
 *    zu behalten (navigator.storage.persist),
 *  - sie merkt sich je Projekt, wann zuletzt eine Sicherung (.zwiebel-Paket mit
 *    allen Medien) erstellt wurde und wie viel seitdem bearbeitet wurde,
 *  - und erinnert höchstens einmal am Tag freundlich daran, wenn sich genug
 *    ungesicherte Arbeit angesammelt hat.
 */
import type { ID } from '../core/types';
import { t } from '../i18n';
import { requestPersistent, storageInfo } from '../media/storage';
import { useProjectStore } from '../state/projectStore';
import { toast } from '../state/toastStore';
import { safeStorage } from '../platform/host';

const KEY = 'zc.backups';
const ASKED = 'zc.persistAsked';

export interface BackupState {
  /** letzte Sicherung (ms) */
  at?: number;
  /** Tage (JJJJ-MM-TT), an denen seit der letzten Sicherung bearbeitet wurde */
  days: string[];
  /** Minuten mit Bearbeitung seit der letzten Sicherung */
  mins: number;
  lastMin?: number;
  remindedDay?: string;
}

/** Ab so viel ungesicherter Arbeit erinnert die App */
export const DUE_DAYS = 2;
export const DUE_MINUTES = 45;

const today = () => new Date().toISOString().slice(0, 10);

function readAll(): Record<ID, BackupState> {
  try {
    return JSON.parse(safeStorage.get(KEY) ?? '{}');
  } catch {
    return {};
  }
}
function writeAll(all: Record<ID, BackupState>) {
  safeStorage.set(KEY, JSON.stringify(all));
}

export function backupState(id: ID): BackupState {
  return readAll()[id] ?? { days: [], mins: 0 };
}

export function markBackedUp(id: ID) {
  const all = readAll();
  all[id] = { at: Date.now(), days: [], mins: 0 };
  writeAll(all);
}

export function forgetBackup(id: ID) {
  const all = readAll();
  delete all[id];
  writeAll(all);
}

/** Eine Bearbeitung zählen (höchstens einmal pro Minute) */
export function noteEdit(id: ID, now = Date.now()) {
  const all = readAll();
  const s = all[id] ?? { days: [], mins: 0 };
  const min = Math.floor(now / 60000);
  if (s.lastMin === min) return;
  s.lastMin = min;
  s.mins += 1;
  const d = new Date(now).toISOString().slice(0, 10);
  if (!s.days.includes(d)) s.days = [...s.days, d].slice(-14);
  all[id] = s;
  writeAll(all);
}

/** Ist eine Sicherung fällig? (reine Funktion, getestet) */
export function backupDue(s: BackupState): boolean {
  return s.days.length >= DUE_DAYS || s.mins >= DUE_MINUTES;
}

/** Bittet den Browser einmalig, den Speicher nicht automatisch zu räumen */
export async function ensurePersistence(): Promise<boolean | null> {
  if (!navigator.storage?.persist) return null;
  if (await navigator.storage.persisted?.().catch(() => false)) return true;
  if (safeStorage.get(ASKED)) return false;
  safeStorage.set(ASKED, '1');
  return requestPersistent();
}

let started = false;

/** Beobachtet das geöffnete Projekt: zählt Arbeit und erinnert an Sicherungen */
export function startBackupGuard(backup: (id: ID) => void) {
  if (started) return;
  started = true;
  useProjectStore.subscribe((s, prev) => {
    if (s.revision === prev.revision) return;
    const p = s.project;
    if (p.id !== prev.project.id) return; // Projektwechsel ist keine Bearbeitung
    const mediaCount = Object.keys(p.media).length;
    if (!mediaCount) return;
    if (!Object.keys(prev.project.media).length) void ensurePersistence();
    noteEdit(p.id);
    const st = backupState(p.id);
    if (!backupDue(st) || st.remindedDay === today()) return;
    const all = readAll();
    all[p.id] = { ...st, remindedDay: today() };
    writeAll(all);
    toast(st.at ? t('backup.remind') : t('backup.remindFirst'), 'info', { label: t('backup.now'), run: () => backup(p.id) });
  });
  // Beim Start: Platz knapp und nicht dauerhaft? Dann deutlich warnen.
  window.setTimeout(async () => {
    const info = await storageInfo().catch(() => null);
    if (!info || info.persisted || !info.usage || !info.quota) return;
    if (info.usage / info.quota > 0.8) toast(t('backup.lowSpace'), 'warn');
  }, 4000);
}
