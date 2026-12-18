/**
 * Leistungsprofile: steuern Vorausdekodierung, wie lange Dekoder offen bleiben, wie viele gleichzeitig offen sein dürfen
 * und wie viele Filmstreifen im Arbeitsspeicher bleiben. Ohne UI-Abhängigkeiten (läuft auch im Export-Worker).
 */
export type PerfProfile = 'auto' | 'eco' | 'balanced' | 'max';
export type ResolvedProfile = Exclude<PerfProfile, 'auto'>;

export interface PerfParams {
  /** Vorausdekodierte Frames je Videostrom */
  lookahead: number;
  /** Ungenutzte Dekoder nach so vielen ms schließen */
  streamIdleMs: number;
  /** Zwischenbilder verschachtelter Sequenzen nach so vielen ms freigeben */
  nestedIdleMs: number;
  /** Höchstzahl gleichzeitig offener Dekoder (ältere ungenutzte werden geschlossen) */
  maxStreams: number;
  /** Filmstreifen im Arbeitsspeicher (der Rest bleibt in IndexedDB und wird bei Bedarf nachgeladen) */
  thumbStrips: number;
}

export const PROFILES: Record<ResolvedProfile, PerfParams> = {
  eco: { lookahead: 3, streamIdleMs: 1500, nestedIdleMs: 2000, maxStreams: 6, thumbStrips: 40 },
  balanced: { lookahead: 6, streamIdleMs: 4000, nestedIdleMs: 5000, maxStreams: 12, thumbStrips: 150 },
  max: { lookahead: 12, streamIdleMs: 10000, nestedIdleMs: 10000, maxStreams: 24, thumbStrips: 600 },
};

/** Aktuelle Werte (veränderlich, damit heiße Pfade ohne Store-Zugriff lesen können) */
export const perf: PerfParams = { ...PROFILES.balanced };

export function deviceInfo() {
  const n = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }) : null;
  return { memoryGb: n?.deviceMemory ?? null, cores: n?.hardwareConcurrency ?? null };
}

/** „Automatisch“: nach Arbeitsspeicher und Prozessorkernen des Geräts */
export function resolveProfile(p: PerfProfile, dev = deviceInfo()): ResolvedProfile {
  if (p !== 'auto') return p;
  // Chrome meldet höchstens 8 GB (Datenschutz); Firefox/Safari melden gar nichts → dann ausgewogen
  const mem = dev.memoryGb ?? 8;
  const cores = dev.cores ?? 8;
  if (mem <= 4 || cores <= 4) return 'eco';
  if (mem >= 8 && cores >= 12) return 'max';
  return 'balanced';
}

export function applyProfile(p: PerfProfile): ResolvedProfile {
  const r = resolveProfile(p);
  Object.assign(perf, PROFILES[r]);
  return r;
}
