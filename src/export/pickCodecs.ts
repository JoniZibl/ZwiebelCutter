import { canEncodeAudio, canEncodeVideo } from 'mediabunny';
import type { ExportSettings } from './types';

/**
 * Für MP4 passende Codecs wählen: H.264, sonst VP9/AV1 – und AAC, sonst Opus
 * (AAC fehlt in manchen Browsern, z. B. Chromium unter Linux).
 */
export async function pickMp4Codecs(width: number, height: number, fps: number, bitrate: number): Promise<Pick<ExportSettings, 'videoCodec' | 'audioCodec'>> {
  const aac = await canEncodeAudio('aac', { bitrate: 192_000, numberOfChannels: 2, sampleRate: 48_000 }).catch(() => false);
  let videoCodec: ExportSettings['videoCodec'] = 'avc';
  for (const c of ['avc', 'vp9', 'av1'] as const) {
    if (await canEncodeVideo(c, { width, height, bitrate, frameRate: fps }).catch(() => false)) {
      videoCodec = c;
      break;
    }
  }
  return { videoCodec, audioCodec: aac ? 'aac' : 'opus' };
}
