/**
 * Analysiert eine Datei und erzeugt die Metadaten für ein MediaItem.
 * Prüft die tatsächliche Decoder-Unterstützung des Browsers (WebCodecs).
 */
import { ALL_FORMATS, BlobSource, Input } from 'mediabunny';
import type { MediaItem, MediaKind } from '../core/types';

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i;
const AUDIO_EXT = /\.(mp3|wav|aac|m4a|ogg|oga|opus|flac|ac3|eac3|dts|wma|amr|aif|aiff|caf|mp2)$/i;
const VIDEO_EXT = /\.(mp4|m4v|mov|webm|mkv|ts|mts|m2ts|avi|mxf|flv|wmv|mpg|mpeg|m2v|vob|3gp|dv|ogv)$/i;

export function guessKind(file: File): MediaKind | null {
  if (file.type.startsWith('image/') || IMAGE_EXT.test(file.name)) return 'image';
  if (file.type.startsWith('audio/') || AUDIO_EXT.test(file.name)) return 'audio';
  if (file.type.startsWith('video/') || VIDEO_EXT.test(file.name)) return 'video';
  return null;
}

export type ProbeResult = Omit<MediaItem, 'id' | 'folderId' | 'addedAt'> & {
  /** Für SVG: gerasterte Version, die Vorschau und Export verwenden */
  renderBlob?: Blob;
};

async function rasterizeSvg(file: File): Promise<{ blob: Blob; w: number; h: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    let w = img.naturalWidth || 1920;
    let h = img.naturalHeight || 1080;
    // SVGs in hoher Auflösung rastern (längste Kante 3840 px)
    const s = 3840 / Math.max(w, h);
    w = Math.round(w * s);
    h = Math.round(h * s);
    const c = new OffscreenCanvas(w, h);
    c.getContext('2d')!.drawImage(img, 0, 0, w, h);
    return { blob: await c.convertToBlob({ type: 'image/png' }), w, h };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function probeFile(file: File): Promise<ProbeResult> {
  const kind = guessKind(file);
  const base: ProbeResult = {
    name: file.name,
    kind: kind ?? 'video',
    size: file.size,
    lastModified: file.lastModified,
    mime: file.type,
    duration: 0,
    width: 0,
    height: 0,
    fps: 0,
    hasVideo: false,
    hasAudio: false,
    videoCodec: null,
    audioCodec: null,
    sampleRate: 0,
    channels: 0,
    status: 'ok',
  };
  if (!kind) return { ...base, status: 'unsupported', error: 'Unbekannter Dateityp' };

  if (kind === 'image') {
    try {
      if (/\.svg$/i.test(file.name) || file.type === 'image/svg+xml') {
        const r = await rasterizeSvg(file);
        return { ...base, hasVideo: true, width: r.w, height: r.h, renderBlob: r.blob };
      }
      const bmp = await createImageBitmap(file);
      const res = { ...base, hasVideo: true, width: bmp.width, height: bmp.height };
      bmp.close();
      return res;
    } catch (e) {
      return { ...base, status: 'unsupported', error: 'Bild konnte nicht dekodiert werden' };
    }
  }

  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    if (!(await input.canRead())) {
      return { ...base, status: 'unsupported', error: 'Containerformat wird nicht unterstützt' };
    }
    const vt = await input.getPrimaryVideoTrack();
    const at = await input.getPrimaryAudioTrack();
    const res: ProbeResult = { ...base };
    const problems: string[] = [];
    if (vt) {
      res.videoCodec = await vt.getCodec();
      if (await vt.canDecode()) {
        res.hasVideo = true;
        res.width = await vt.getDisplayWidth();
        res.height = await vt.getDisplayHeight();
        try {
          const m = await vt.computeFrameRateMetrics({ targetPacketCount: 120 });
          res.fps = Math.round(m.bestGuessFrameRate * 1000) / 1000;
        } catch {
          res.fps = 30;
        }
      } else problems.push(`Videocodec ${res.videoCodec ?? '?'} kann von diesem Browser nicht dekodiert werden`);
    }
    if (at) {
      res.audioCodec = await at.getCodec();
      if (await at.canDecode()) {
        res.hasAudio = true;
        res.sampleRate = await at.getSampleRate();
        res.channels = await at.getNumberOfChannels();
      } else problems.push(`Audiocodec ${res.audioCodec ?? '?'} kann nicht dekodiert werden`);
    }
    const tracks = [vt, at].filter(Boolean) as NonNullable<typeof vt | typeof at>[];
    const meta = await input.getDurationFromMetadata(tracks).catch(() => null);
    res.duration = meta && meta > 0 ? meta : await input.computeDuration(tracks);
    res.kind = res.hasVideo ? 'video' : res.hasAudio ? 'audio' : kind;
    if (!res.hasVideo && !res.hasAudio) {
      res.status = 'unsupported';
      res.error = problems.join('; ') || 'Keine dekodierbaren Spuren gefunden';
    } else if (problems.length) {
      res.error = problems.join('; ');
    }
    return res;
  } catch (e) {
    return { ...base, status: 'unsupported', error: (e as Error).message || 'Datei konnte nicht gelesen werden' };
  } finally {
    input.dispose();
  }
}

/** Fingerabdruck für Relinking und Caches */
export const fingerprint = (m: { name: string; size: number; lastModified: number }) => `${m.name}|${m.size}|${m.lastModified}`;
