/**
 * Grafik-Vorlagen: Formen, Bauchbinden und Bild-im-Bild. Vorlagen bestehen aus
 * normalen Clips (Text/Form), die gruppiert über dem vorhandenen Material
 * eingefügt werden – danach ist alles einzeln bearbeitbar.
 */
import type { ClipProps, ID, ShapeStyle, ShapeType, TextStyle } from '../core/types';
import type { LayerSpec } from './actions';
import { pipProps, type PipId } from '../core/pip';
import { t } from '../i18n';
import { insertLayers } from './actions';
import { getProject, getTimeline, useProjectStore } from './projectStore';

const ACCENT = '#7c6cff';

/** Maßstab für Vorlagen: 1 bei 1080p (kürzere Seite) */
function unit() {
  const { width: W, height: H } = getProject().settings;
  return { W, H, u: Math.min(W, H) / 1080 };
}

export function defaultShape(type: ShapeType): ShapeStyle {
  const { u } = unit();
  const s = Math.round(360 * u);
  switch (type) {
    case 'line':
      return { type, width: Math.round(600 * u), height: Math.round(8 * u), fill: '', stroke: '#ffffff', strokeWidth: Math.round(8 * u), radius: 0 };
    case 'arrow':
      return { type, width: Math.round(500 * u), height: Math.round(40 * u), fill: '', stroke: '#ffd23f', strokeWidth: Math.round(14 * u), radius: 0 };
    case 'rect':
      return { type, width: Math.round(560 * u), height: Math.round(320 * u), fill: ACCENT, stroke: '', strokeWidth: 0, radius: Math.round(24 * u) };
    default:
      return { type, width: s, height: s, fill: ACCENT, stroke: '', strokeWidth: 0, radius: 0 };
  }
}

export function addShape(type: ShapeType) {
  insertLayers(t('undo.addShape'), [{ kind: 'shape', name: t(`shape.${type}`), shape: defaultShape(type), props: {}, anim: { in: 'pop' } }], 5);
}

export type LowerThirdId = 'classic' | 'modern' | 'band' | 'pill';
export const LOWER_THIRDS: LowerThirdId[] = ['classic', 'modern', 'band', 'pill'];

/** Bauchbinden: Name groß, Funktion klein, links unten (bzw. Band unten) */
export function addLowerThird(id: LowerThirdId, name = t('lt.name'), role = t('lt.role')) {
  const { W, H, u } = unit();
  const margin = Math.round(Math.min(W, H) * 0.07);
  const text = `${name}\n${role}`;
  const baseText: Partial<TextStyle> = {
    text,
    fontSize: Math.round(54 * u),
    fontWeight: 700,
    align: 'left',
    originX: 'left',
    lineHeight: 1.25,
    secondaryScale: 0.62,
    secondaryColor: '#d6d3ff',
  };
  const left = -W / 2 + margin;
  const yBottom = H / 2 - margin - Math.round(70 * u);
  let layers: LayerSpec[] = [];
  if (id === 'classic') {
    const bw = Math.round(Math.min(W - 2 * margin, 720 * u)),
      bh = Math.round(150 * u);
    layers = [
      { kind: 'shape', name: t('lt.bar'), shape: { type: 'rect', width: bw, height: bh, fill: 'rgba(12,13,18,0.82)', stroke: '', strokeWidth: 0, radius: Math.round(10 * u) }, props: { x: left + bw / 2, y: yBottom }, anim: { in: 'slideRight', out: 'fade' } },
      { kind: 'shape', name: t('lt.accent'), shape: { type: 'rect', width: Math.round(10 * u), height: bh, fill: ACCENT, stroke: '', strokeWidth: 0, radius: Math.round(4 * u) }, props: { x: left + Math.round(5 * u), y: yBottom }, anim: { in: 'slideRight', out: 'fade' } },
      { kind: 'text', name, text: baseText, props: { x: left + Math.round(40 * u), y: yBottom }, anim: { in: 'fade', out: 'fade' } },
    ];
  } else if (id === 'modern') {
    const bh = Math.round(130 * u);
    layers = [
      { kind: 'shape', name: t('lt.accent'), shape: { type: 'rect', width: Math.round(8 * u), height: bh, fill: ACCENT, stroke: '', strokeWidth: 0, radius: Math.round(4 * u) }, props: { x: left, y: yBottom }, anim: { in: 'slideUp', out: 'fade' } },
      { kind: 'text', name, text: { ...baseText, shadowBlur: Math.round(16 * u), shadowOffsetY: Math.round(3 * u), shadowColor: 'rgba(0,0,0,0.7)', secondaryColor: '#ffffff' }, props: { x: left + Math.round(30 * u), y: yBottom }, anim: { in: 'words', out: 'fade' } },
    ];
  } else if (id === 'band') {
    const bh = Math.round(140 * u);
    const y = H / 2 - bh / 2 - Math.round(40 * u);
    layers = [
      { kind: 'shape', name: t('lt.bar'), shape: { type: 'rect', width: W, height: bh, fill: ACCENT, stroke: '', strokeWidth: 0, radius: 0 }, props: { y }, anim: { in: 'slideUp', out: 'slideUp' } },
      { kind: 'text', name, text: { ...baseText, align: 'center', originX: 'center', secondaryColor: '#efeaff' }, props: { y }, anim: { in: 'fade', out: 'fade' } },
    ];
  } else {
    layers = [
      {
        kind: 'text',
        name,
        text: { ...baseText, text: `${name}  ·  ${role}`, fontSize: Math.round(40 * u), fontWeight: 600, background: 'rgba(255,255,255,0.95)', color: '#14151b', backgroundPadding: Math.round(22 * u), backgroundRadius: Math.round(60 * u) },
        props: { x: left + Math.round(22 * u), y: yBottom + Math.round(30 * u) },
        anim: { in: 'pop', out: 'fade' },
      },
    ];
  }
  insertLayers(t('undo.addTemplate'), layers, 5);
}

export { PIP_LAYOUTS, type PipId } from '../core/pip';

/** Wendet ein Bild-im-Bild-Layout auf Clips an (entfernt Keyframes der betroffenen Eigenschaften) */
export function applyPip(ids: ID[], id: PipId) {
  const p = getProject();
  const tl = getTimeline();
  const { width: W, height: H } = p.settings;
  useProjectStore.getState().commitTimeline(t('undo.pip'), (tl0) => {
    const clips = { ...tl0.clips };
    for (const cid of ids) {
      const c = tl.clips[cid];
      if (!c) continue;
      const m = c.mediaId ? p.media[c.mediaId] : undefined;
      const full = c.kind !== 'media' || !m;
      const mw = full ? W : m!.width || W,
        mh = full ? H : m!.height || H;
      const patch = pipProps(id, mw, mh, W, H);
      const keyframes = { ...c.keyframes };
      for (const k of Object.keys(patch)) delete keyframes[k as keyof ClipProps];
      clips[cid] = { ...c, props: { ...c.props, ...patch }, keyframes };
    }
    return { ...tl0, clips };
  });
}
