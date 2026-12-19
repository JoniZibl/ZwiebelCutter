/** Ziel-Formate für soziale Plattformen: eine Datei je Seitenverhältnis */
export type TargetId = 'wide' | 'vertical' | 'portrait' | 'square';
export interface PlatformTarget {
  id: TargetId;
  ratio: string;
  width: number;
  height: number;
  bitrate: number;
  /** Plattformen, für die die Datei passt */
  names: string[];
  /** Längengrenzen beim Hochladen (Sekunden), Stand 2025 */
  limits: [name: string, sec: number][];
}

export const TARGETS: PlatformTarget[] = [
  { id: 'wide', ratio: '16:9', width: 1920, height: 1080, bitrate: 12_000_000, names: ['YouTube', 'LinkedIn', 'Facebook'], limits: [['LinkedIn', 600]] },
  { id: 'vertical', ratio: '9:16', width: 1080, height: 1920, bitrate: 10_000_000, names: ['Reels', 'TikTok', 'Shorts', 'Story'], limits: [['YouTube Shorts', 180], ['Instagram Reels', 180], ['TikTok', 600], ['Instagram Story', 60]] },
  { id: 'portrait', ratio: '4:5', width: 1080, height: 1350, bitrate: 8_000_000, names: ['Instagram-Feed', 'Facebook'], limits: [] },
  { id: 'square', ratio: '1:1', width: 1080, height: 1080, bitrate: 8_000_000, names: ['Instagram', 'LinkedIn', 'Facebook'], limits: [['LinkedIn', 600]] },
];

/** Anteil des Bildes, der beim Füllen des Zielformats abgeschnitten wird (0 = nichts) */
export function cropShare(projW: number, projH: number, t: Pick<PlatformTarget, 'width' | 'height'>): number {
  const rp = projW / projH;
  const rt = t.width / t.height;
  return 1 - Math.min(rp / rt, rt / rp);
}

/** Plattformen, deren Längengrenze überschritten wird */
export function overLimits(t: PlatformTarget, durSec: number): [string, number][] {
  return t.limits.filter(([, s]) => durSec > s + 0.5);
}

/** Vorauswahl: Format des Projekts plus Hochformat (bzw. Querformat bei Hochkant-Projekten) */
export function defaultTargets(projW: number, projH: number): TargetId[] {
  const own = TARGETS.reduce((b, t) => (cropShare(projW, projH, t) < cropShare(projW, projH, b) ? t : b)).id;
  const other: TargetId = own === 'vertical' ? 'square' : 'vertical';
  return [own, other];
}
