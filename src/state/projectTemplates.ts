/**
 * Projektvorlagen anwenden: neues Projekt aus einer Vorlage anlegen und die
 * nummerierten Platzhalter mit eigenem Material füllen.
 */
import { makeClip, uid } from '../core/defaults';
import { buildTemplateProject, placeholdersOf, type TemplateId } from '../core/projectTemplates';
import type { Clip, ID, MediaItem } from '../core/types';
import { t, type TKey } from '../i18n';
import { activateProject, saveToIdb } from '../project/persistence';
import { ensureTrack } from './actions';
import { tracksOfKind } from '../core/timelineOps';
import { getProject, getTimeline, useProjectStore } from './projectStore';
import { toast } from './toastStore';

export async function newProjectFromTemplate(id: TemplateId) {
  await saveToIdb();
  const name = t(`tpl.${id}` as TKey);
  await activateProject(buildTemplateProject(id, name, (k) => t(`tpl.${k}` as TKey)));
  await saveToIdb();
}

/** Skalierung, damit das Medium das Bild füllt (Clips werden standardmäßig eingepasst) */
function coverScale(m: MediaItem, W: number, H: number) {
  if (!m.width || !m.height) return 1;
  const a = W / m.width;
  const b = H / m.height;
  return Math.max(a, b) / Math.min(a, b);
}

export function placeholderCount() {
  return placeholdersOf(getTimeline().clips).length;
}

/** Ersetzt die Platzhalter der Reihe nach durch die gewählten Medien. Gibt die Anzahl zurück. */
export function fillPlaceholders(mediaIds: ID[]): number {
  const p = getProject();
  const { width: W, height: H, fps } = p.settings;
  const items = mediaIds.map((id) => p.media[id]).filter((m): m is MediaItem => !!m && m.status !== 'unsupported' && (m.hasVideo || m.kind === 'image'));
  const slots = placeholdersOf(getTimeline().clips);
  const n = Math.min(items.length, slots.length);
  if (!n) {
    toast(t(slots.length ? 'tpl.noMedia' : 'tpl.noSlots'), 'info');
    return 0;
  }
  useProjectStore.getState().commitTimeline(t('undo.fillTemplate'), (tl0) => {
    let tl = tl0;
    let aId: ID | null = null;
    const clips = { ...tl.clips };
    for (let i = 0; i < n; i++) {
      const slot = slots[i];
      const m = items[i];
      delete clips[slot.id];
      const s = coverScale(m, W, H);
      const isVideo = m.kind !== 'image';
      const srcFrames = m.duration * fps;
      const speed = isVideo && srcFrames < slot.duration ? Math.max(0.1, srcFrames / slot.duration) : 1;
      const linkId = isVideo && m.hasAudio ? uid('l') : null;
      const v: Clip = {
        ...makeClip({ trackId: slot.trackId, mediaId: m.id, name: m.name, start: slot.start, duration: slot.duration, sourceIn: 0, linkId }),
        transitionIn: slot.transitionIn ?? null,
        transitionOut: slot.transitionOut ?? null,
      };
      v.speed = speed;
      v.props = { ...v.props, scaleX: s, scaleY: s };
      clips[v.id] = v;
      if (linkId) {
        if (!aId) {
          // erste A-Spur, die im Vorlagenbereich frei ist (Musik bleibt unberührt)
          const lo = slots[0].start;
          const hi = Math.max(...slots.slice(0, n).map((x) => x.start + x.duration));
          const aud = tracksOfKind(tl, 'audio');
          let idx = aud.findIndex((tr) => !Object.values(clips).some((c) => c.trackId === tr.id && c.start < hi && lo < c.start + c.duration));
          if (idx < 0) idx = aud.length;
          [tl, aId] = ensureTrack(tl, 'audio', idx);
        }
        const a: Clip = { ...makeClip({ trackId: aId, mediaId: m.id, name: m.name, start: slot.start, duration: slot.duration, sourceIn: 0, linkId }), speed };
        clips[a.id] = a;
      }
    }
    return { ...tl, clips };
  });
  toast(t('tpl.filled', { n, total: slots.length }), 'info');
  return n;
}
