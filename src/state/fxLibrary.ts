/** Effekt- und Übergangsbibliothek (verfügbare und geplante Einträge) */
import type { ClipProps, ID, TransitionType } from '../core/types';
import type { TKey } from '../i18n';
import { t } from '../i18n';
import { updateClips } from './actions';
import { getProject } from './projectStore';
import { DEFAULT_CHROMA, DEFAULT_MASK } from './color';
import { stabilizeClips } from './stabilize';

export interface FxPreset {
  id: string;
  label: TKey;
  /** Eigenschaften, die gesetzt werden (additiv kombinierbar) */
  props?: Partial<ClipProps>;
  /** geplante Phase, wenn noch nicht verfügbar */
  phase?: number;
  /** Effekte mit eigenem Datenblock */
  special?: 'chromaKey' | 'mask' | 'mirror' | 'stabilize';
}

export const EFFECTS: FxPreset[] = [
  { id: 'blur', label: 'fx.gaussianBlur', props: { blur: 12 } },
  { id: 'vignette', label: 'fx.vignette', props: { vignette: 0.6 } },
  { id: 'bw', label: 'fx.blackWhite', props: { saturation: 0 } },
  { id: 'warm', label: 'fx.warm', props: { temperature: 0.35 } },
  { id: 'cool', label: 'fx.cool', props: { temperature: -0.35 } },
  { id: 'contrast', label: 'fx.contrast', props: { contrast: 1.3 } },
  { id: 'bright', label: 'fx.brighten', props: { exposure: 0.5 } },
  { id: 'sharpen', label: 'fx.sharpen', props: { sharpen: 0.6 } },
  { id: 'glow', label: 'fx.glow', props: { glow: 0.5 } },
  { id: 'grain', label: 'fx.filmGrain', props: { grain: 0.35 } },
  { id: 'chroma', label: 'fx.chromaticAberration', props: { aberration: 6 } },
  { id: 'pixelate', label: 'fx.pixelate', props: { pixelate: 24 } },
  { id: 'lens', label: 'fx.lensDistortion', props: { lens: 0.25 } },
  { id: 'shadow', label: 'fx.dropShadow', props: { shadow: 0.6 } },
  { id: 'motionBlur', label: 'fx.motionBlur', props: { motionBlur: 0.5 } },
  { id: 'chromaKey', label: 'fx.chromaKey', special: 'chromaKey' },
  { id: 'mask', label: 'fx.masks', special: 'mask' },
  { id: 'mirror', label: 'fx.mirror', special: 'mirror' },
  { id: 'stabilize', label: 'fx.stabilization', special: 'stabilize' },
];

export interface TransitionPreset {
  id: TransitionType;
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
  { id: 'blur', label: 'tr.blur' },
];

export function applyEffect(ids: ID[], id: string) {
  const fx = EFFECTS.find((e) => e.id === id);
  if (!fx || fx.phase) return;
  if (fx.special === 'stabilize') return stabilizeClips(ids);
  updateClips(ids, t('undo.effect'), (c) => {
    if (c.kind === 'media' && !getProject().media[c.mediaId!]?.hasVideo) return c;
    if (fx.special === 'chromaKey') return { ...c, chroma: { ...DEFAULT_CHROMA } };
    if (fx.special === 'mask') return { ...c, mask: { ...DEFAULT_MASK } };
    if (fx.special === 'mirror') return { ...c, flipH: !c.flipH };
    return { ...c, props: { ...c.props, ...fx.props } };
  });
}

export function applyTransition(ids: ID[], type: TransitionType, where: 'in' | 'out' = 'in') {
  const fps = getProject().settings.fps;
  updateClips(ids, t('undo.transition'), (c) => {
    const dur = Math.max(1, Math.min(Math.round(fps), Math.floor(c.duration / 2)));
    return where === 'in' ? { ...c, transitionIn: { type, duration: dur } } : { ...c, transitionOut: { type, duration: dur } };
  });
}
