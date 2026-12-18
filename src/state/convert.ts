/** Medien mit FFmpeg.wasm in ein vom Browser lesbares Format umwandeln – die Clips behalten ihre Verweise */
import type { ID } from '../core/types';
import { t } from '../i18n';
import { probeFile } from '../media/probe';
import { mediaSources } from '../media/registry';
import { requestThumbs } from '../media/thumbnails';
import { requestWaveform } from '../media/waveform';
import { registerFile } from '../media/registry';
import { getProject, useProjectStore } from './projectStore';
import { toast } from './toastStore';

/** Kann diese Datei umgewandelt werden? (nicht unterstützt oder teilweise lesbar, z. B. Bild ja, Ton nein) */
export function canConvert(id: ID): boolean {
  const m = getProject().media[id];
  return !!m && m.kind !== 'image' && !m.converted && (m.status === 'unsupported' || !!m.error) && mediaSources.has(id);
}

export async function convertMedia(id: ID): Promise<boolean> {
  const m = getProject().media[id];
  const blob = mediaSources.getBlob(id);
  if (!m || !blob) return false;
  const { transcodeFile } = await import('../media/transcode');
  const hasVideo = m.kind === 'video' && (m.hasVideo || !!m.videoCodec || m.status === 'unsupported');
  toast(t('conv.started', { name: m.name }));
  try {
    let r = await transcodeFile(id, blob, m.name, hasVideo).catch(async (e) => {
      // Datei ohne Bildspur (z. B. .mts nur mit Ton)? Dann als Ton versuchen
      if (hasVideo) return transcodeFile(id, blob, m.name, false);
      throw e;
    });
    if (!r) return false;
    const info = await probeFile(r.file);
    if (info.status === 'unsupported') throw new Error(info.error ?? t('media.unsupported'));
    registerFile(id, r.file, r.handle);
    const { renderBlob: _rb, name: _n, size: _s, lastModified: _l, ...meta } = info;
    void _rb, _n, _s, _l;
    useProjectStore.getState().commit(t('undo.convert'), (p) => ({
      ...p,
      media: { ...p.media, [id]: { ...p.media[id], ...meta, error: undefined, converted: { from: [m.videoCodec, m.audioCodec].filter(Boolean).join(' / ') || m.name.split('.').pop() || '?', at: Date.now() } } },
    }));
    const item = getProject().media[id];
    requestThumbs(item);
    requestWaveform(item);
    toast(t('conv.done', { name: m.name }), 'info');
    r = null;
    return true;
  } catch (e) {
    toast(`${m.name}: ${t('conv.failed')} (${(e as Error).message})`, 'error');
    return false;
  }
}
