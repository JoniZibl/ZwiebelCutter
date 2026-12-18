/** Hilfsfunktionen für Zeit, Frames und Timecode */

export function framesToSeconds(frames: number, fps: number): number {
  return frames / fps;
}

export function secondsToFrames(seconds: number, fps: number): number {
  return Math.round(seconds * fps);
}

/** Formatiert Frames als SMPTE-Timecode HH:MM:SS:FF (Non-Drop) */
export function formatTimecode(frames: number, fps: number): string {
  const neg = frames < 0;
  let f = Math.abs(Math.round(frames));
  const fpsInt = Math.round(fps);
  const ff = f % fpsInt;
  f = Math.floor(f / fpsInt);
  const ss = f % 60;
  f = Math.floor(f / 60);
  const mm = f % 60;
  const hh = Math.floor(f / 60);
  const p = (n: number) => n.toString().padStart(2, '0');
  return (neg ? '-' : '') + `${p(hh)}:${p(mm)}:${p(ss)}:${p(ff)}`;
}

/** Parst Timecode (HH:MM:SS:FF, MM:SS:FF, SS:FF oder reine Frameanzahl) */
export function parseTimecode(input: string, fps: number): number | null {
  const s = input.trim();
  if (/^-?\d+$/.test(s)) return parseInt(s, 10);
  const parts = s.split(/[:;.]/).map((x) => parseInt(x, 10));
  if (parts.some((x) => Number.isNaN(x))) return null;
  while (parts.length < 4) parts.unshift(0);
  const [hh, mm, ss, ff] = parts;
  return ((hh * 60 + mm) * 60 + ss) * Math.round(fps) + ff;
}

export function formatDuration(seconds: number): string {
  if (!isFinite(seconds) || seconds <= 0) return '–';
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0
    ? `${h}:${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`
    : `${m}:${sec.toString().padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return v.toFixed(v < 10 ? 1 : 0) + ' ' + units[i];
}

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export const dbToGain = (db: number) => Math.pow(10, db / 20);
export const gainToDb = (g: number) => (g <= 0.00001 ? -100 : 20 * Math.log10(g));
