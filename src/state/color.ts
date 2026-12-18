/** Aktionen für Farbkorrektur, LUTs, Chromakey und Masken */
import { defaultGrade, encodeLutData, parseCube } from '../core/color';
import { uid } from '../core/defaults';
import type { ChromaKey, Clip, ColorGrade, ID, Lut, Mask } from '../core/types';
import { t } from '../i18n';
import { updateClips } from './actions';
import { useProjectStore } from './projectStore';
import { toast } from './toastStore';

export const DEFAULT_CHROMA: ChromaKey = { enabled: true, color: '#00ff00', similarity: 0.4, smoothness: 0.15, spill: 0.6 };
export const DEFAULT_MASK: Mask = { enabled: true, shape: 'ellipse', cx: 0.5, cy: 0.5, w: 0.6, h: 0.6, rotation: 0, feather: 40, invert: false };

/** Farbkorrektur der Clips ändern (live = während einer Ziehgeste) */
export function updateGrade(ids: ID[], fn: (g: ColorGrade) => ColorGrade, live = false) {
  updateClips(ids, t('undo.grade'), (c) => ({ ...c, grade: fn(c.grade ?? defaultGrade()) }), live);
}

export function resetGrade(ids: ID[], part?: 'lift' | 'gamma' | 'gain' | 'curves' | 'lut') {
  updateClips(ids, t('undo.grade'), (c) => {
    if (!c.grade) return c;
    if (!part) return { ...c, grade: null };
    const d = defaultGrade();
    if (part === 'lut') return { ...c, grade: { ...c.grade, lutId: null, lutMix: 1 } };
    return { ...c, grade: { ...c.grade, [part]: d[part] } };
  });
}

/** Farbkorrektur eines Clips auf andere übertragen */
export function copyGradeTo(src: Clip, ids: ID[]) {
  updateClips(ids, t('undo.grade'), (c) => ({ ...c, grade: src.grade ? structuredClone(src.grade) : null }));
}

/** .cube-Datei einlesen und im Projekt ablegen; gibt die neue LUT-ID zurück */
export async function importLut(file: File): Promise<ID | null> {
  try {
    const parsed = parseCube(await file.text());
    const lut: Lut = {
      id: uid('lut'),
      name: parsed.title || file.name.replace(/\.cube$/i, ''),
      size: parsed.size,
      data: encodeLutData(parsed.data),
      domainMin: parsed.domainMin,
      domainMax: parsed.domainMax,
    };
    useProjectStore.getState().commit(t('undo.lut'), (p) => ({ ...p, luts: { ...(p.luts ?? {}), [lut.id]: lut } }));
    toast(t('lut.imported', { name: lut.name, n: lut.size }));
    return lut.id;
  } catch (e) {
    toast(t('lut.error', { msg: (e as Error).message }), 'error');
    return null;
  }
}

export function pickLut(): Promise<File | null> {
  return new Promise((res) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.cube';
    inp.onchange = () => res(inp.files?.[0] ?? null);
    inp.click();
  });
}

export function removeLut(id: ID) {
  useProjectStore.getState().commit(t('undo.lut'), (p) => {
    const luts = { ...(p.luts ?? {}) };
    delete luts[id];
    const timelines = { ...p.timelines };
    for (const k in timelines) {
      const tl = timelines[k];
      let changed = false;
      const clips = { ...tl.clips };
      for (const cid in clips) {
        const g = clips[cid].grade;
        if (g?.lutId === id) {
          clips[cid] = { ...clips[cid], grade: { ...g, lutId: null } };
          changed = true;
        }
      }
      if (changed) timelines[k] = { ...tl, clips };
    }
    return { ...p, luts, timelines };
  });
}

export function updateChroma(ids: ID[], patch: Partial<ChromaKey> | null, live = false) {
  updateClips(ids, t('undo.effect'), (c) => ({ ...c, chroma: patch === null ? null : { ...(c.chroma ?? DEFAULT_CHROMA), ...patch } }), live);
}

export function updateMask(ids: ID[], patch: Partial<Mask> | null, live = false) {
  updateClips(ids, t('undo.effect'), (c) => ({ ...c, mask: patch === null ? null : { ...(c.mask ?? DEFAULT_MASK), ...patch } }), live);
}
