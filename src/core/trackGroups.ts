import type { ID, Track } from './types';

export const GROUP_COLORS = ['#e0a030', '#2fb4e8', '#a879f0', '#3cc489'];

/**
 * Änderung an einer Spur anwenden – bei gruppierten Spuren auf die ganze Gruppe:
 * Sperren, Stumm/Ausblenden und Solo werden übernommen, die Lautstärke ändert sich relativ (gleiche dB-Differenz).
 */
export function applyTrackPatch(tracks: Track[], id: ID, patch: Partial<Track>): Track[] {
  const src = tracks.find((x) => x.id === id);
  if (!src) return tracks;
  const g = src.group;
  const ratio = patch.volume !== undefined && src.volume > 0 ? patch.volume / src.volume : null;
  return tracks.map((x) => {
    if (x.id === id) return { ...x, ...patch };
    if (!g || x.group !== g) return x;
    const p: Partial<Track> = {};
    if (patch.locked !== undefined) p.locked = patch.locked;
    if (patch.muted !== undefined) p.muted = patch.muted;
    if (patch.solo !== undefined && x.kind === 'audio') p.solo = patch.solo;
    if (patch.volume !== undefined && x.kind === 'audio') p.volume = ratio !== null ? Math.min(4, x.volume * ratio) : patch.volume;
    return Object.keys(p).length ? { ...x, ...p } : x;
  });
}
