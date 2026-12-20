import type { CropKey } from '../core/faceFocus';
import type { Project } from '../core/types';

export type ExportFormat = 'mp4' | 'webm' | 'mov' | 'mkv' | 'wav' | 'png';
export type VCodec = 'avc' | 'hevc' | 'vp9' | 'av1' | 'vp8';
export type ACodec = 'aac' | 'opus';
export type QualityLevel = 'very_low' | 'low' | 'medium' | 'high' | 'very_high';

export interface ExportSettings {
  format: ExportFormat;
  videoCodec: VCodec;
  audioCodec: ACodec;
  width: number;
  height: number;
  fps: number;
  /** Bitrate in bit/s; null = Qualitätsstufe verwenden */
  bitrate: number | null;
  quality: QualityLevel;
  audioBitrate: number;
  includeAudio: boolean;
  range: 'all' | 'inout';
  hardware: 'no-preference' | 'prefer-hardware' | 'prefer-software';
  /** Anpassung bei abweichendem Seitenverhältnis */
  fit: 'contain' | 'cover';
  /** Bei „cover“: Ausschnittsmitte über die Zeit (folgt Gesichtern); fehlt = mittig */
  cropPath?: CropKey[];
  fileName: string;
}

export type WorkerIn =
  | {
      type: 'start';
      project: Project;
      settings: ExportSettings;
      files: Record<string, Blob>;
      /** Vom Nutzer gewählte Zieldatei (File System Access API) – sonst OPFS */
      fileHandle: FileSystemFileHandle | null;
      /** Ordner für PNG-Sequenz */
      dir: FileSystemDirectoryHandle | null;
    }
  | { type: 'cancel' };

export type WorkerOut =
  | { type: 'progress'; done: number; total: number; phase: 'video' | 'audio' | 'finalize' }
  | { type: 'done'; opfsName: string | null; buffer: ArrayBuffer | null; bytes: number; mime: string }
  | { type: 'error'; message: string }
  | { type: 'canceled' };

export interface Preset {
  id: string;
  name: string;
  settings: Partial<ExportSettings>;
}

export const PRESETS: Preset[] = [
  { id: 'youtube', name: 'YouTube 1080p', settings: { format: 'mp4', videoCodec: 'avc', audioCodec: 'aac', width: 1920, height: 1080, bitrate: 12_000_000, audioBitrate: 192_000 } },
  { id: 'youtube4k', name: 'YouTube 4K', settings: { format: 'mp4', videoCodec: 'avc', audioCodec: 'aac', width: 3840, height: 2160, bitrate: 40_000_000, audioBitrate: 192_000 } },
  { id: 'reels', name: 'Instagram Reels', settings: { format: 'mp4', videoCodec: 'avc', audioCodec: 'aac', width: 1080, height: 1920, fps: 30, bitrate: 8_000_000, audioBitrate: 128_000 } },
  { id: 'tiktok', name: 'TikTok', settings: { format: 'mp4', videoCodec: 'avc', audioCodec: 'aac', width: 1080, height: 1920, fps: 30, bitrate: 8_000_000, audioBitrate: 128_000 } },
  { id: 'shorts', name: 'YouTube Shorts', settings: { format: 'mp4', videoCodec: 'avc', audioCodec: 'aac', width: 1080, height: 1920, bitrate: 10_000_000, audioBitrate: 192_000 } },
  { id: 'story', name: 'Instagram Story', settings: { format: 'mp4', videoCodec: 'avc', audioCodec: 'aac', width: 1080, height: 1920, fps: 30, bitrate: 6_000_000, audioBitrate: 128_000 } },
  { id: 'linkedin', name: 'LinkedIn', settings: { format: 'mp4', videoCodec: 'avc', audioCodec: 'aac', width: 1920, height: 1080, fps: 30, bitrate: 8_000_000, audioBitrate: 128_000 } },
  { id: 'webm', name: 'Web (WebM VP9)', settings: { format: 'webm', videoCodec: 'vp9', audioCodec: 'opus', bitrate: null, quality: 'high' } },
  { id: 'custom', name: 'Benutzerdefiniert', settings: {} },
];

export const CODECS_FOR_FORMAT: Record<ExportFormat, { video: VCodec[]; audio: ACodec[] }> = {
  mp4: { video: ['avc', 'hevc', 'av1', 'vp9'], audio: ['aac', 'opus'] },
  mov: { video: ['avc', 'hevc'], audio: ['aac'] },
  webm: { video: ['vp9', 'av1', 'vp8'], audio: ['opus'] },
  mkv: { video: ['avc', 'hevc', 'vp9', 'av1'], audio: ['aac', 'opus'] },
  wav: { video: [], audio: [] },
  png: { video: [], audio: [] },
};
