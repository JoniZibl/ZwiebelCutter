/** Effekt- und Übergangsbibliothek (verfügbare und geplante Einträge) */
import type { ClipProps, ID, TransitionType } from '../core/types';
import type { TKey } from '../i18n';
import { t } from '../i18n';
import { updateClips } from './actions';
import { getProject } from './projectStore';

export interface FxPreset {
  id: string;
  label: TKey;
  /** Eigenschaften, die gesetzt werden (additiv kombinierbar) */
  props?: Partial<ClipProps>;
  /** geplante Phase, wenn noch nicht verfügbar */
  phase?: number;
}

export const EFFECTS: FxPreset[] = [
  { id: 'blur', label: 'fx.gaussianBlur', props: { blur: 12 } },
  { id: 'vignette', label: 'fx.vignette', props: { vignette: 0.6 } },
  { id: 'bw', label: 'fx.blackWhite', props: { saturation: 0 } },
  { id: 'warm', label: 'fx.warm', props: { temperature: 0.35 } },
  { id: 'cool', label: 'fx.cool', props: { temperature: -0.35 } },
  { id: 'contrast', label: 'fx.contrast', props: { contrast: 1.3 } },
  { id: 'bright', label: 'fx.brighten', props: { exposure: 0.5 } },
  { id: 'motionBlur', label: 'fx.motionBlur', phase: 4 },
  { id: 'sharpen', label: 'fx.sharpen', phase: 4 },
  { id: 'glow', label: 'fx.glow', phase: 4 },
  { id: 'grain', label: 'fx.filmGrain', phase: 4 },
  { id: 'chroma', label: 'fx.chromaticAberration', phase: 4 },
  { id: 'pixelate', label: 'fx.pixelate', phase: 4 },
  { id: 'chromaKey', label: 'fx.chromaKey', phase: 4 },
  { id: 'shadow', label: 'fx.dropShadow', phase: 4 },
  { id: 'mirror', label: 'fx.mirror', phase: 4 },
  { id: 'lens', label: 'fx.lensDistortion', phase: 4 },
  { id: 'mask', label: 'fx.masks', phase: 4 },
  { id: 'stabilize', label: 'fx.stabilization', phase: 4 },
];

export interface TransitionPreset {
  id: TransitionType | 'blur';
  label: TKey;
  phase?: number;
}

export const TRANSITIONS: TransitionPreset[] = [
  { id: 'dissolve', label: 'tr.dissolve' },
  { id: 'fadeBlack', label: 'tr.fadeBlack' },
  { id: 'fadeWhite', label: 'tr.fadeWhite' },
  { id: 'wipe', label: 'tr.wipe' },
  { id: 'slide', label: 'tr.slide' },
  { id: 'push', label: 'tr.push' },
  { id: 'zoom', label: 'tr.zoom' },
  { id: 'blur', label: 'tr.blur', phase: 4 },
];

export function applyEffect(ids: ID[], id: string) {
  const fx = EFFECTS.find((e) => e.id === id);
  if (!fx?.props) return;
  updateClips(ids, t('undo.effect'), (c) => (c.kind === 'media' && !getProject().media[c.mediaId!]?.hasVideo ? c : { ...c, props: { ...c.props, ...fx.props } }));
}

export function applyTransition(ids: ID[], type: TransitionType, where: 'in' | 'out' = 'in') {
  const fps = getProject().settings.fps;
  updateClips(ids, t('undo.transition'), (c) => {
    const dur = Math.max(1, Math.min(Math.round(fps), Math.floor(c.duration / 2)));
    return where === 'in' ? { ...c, transitionIn: { type, duration: dur } } : { ...c, transitionOut: { type, duration: dur } };
  });
}
