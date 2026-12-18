/** Aktionen für Farbkorrektur, LUTs, Chromakey und Masken */
import { defaultGrade, defaultNode, encodeLutData, getNode, MAX_NODES, parseCube, setNode } from '../core/color';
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

/** Eine Node der Korrektur ändern (Clips ohne diese Node bleiben unverändert) */
export function updateNode(ids: ID[], node: number, fn: (n: ColorGrade) => ColorGrade, live = false) {
  updateClips(
    ids,
    t('undo.grade'),
    (c) => {
      const g = c.grade ?? defaultGrade();
      if (!getNode(g, node)) return c;
      return { ...c, grade: setNode(g, node, fn) };
    },
    live,
  );
}

export function resetGrade(ids: ID[], part?: 'lift' | 'gamma' | 'gain' | 'curves' | 'lut' | 'qual', node = 0) {
  updateClips(ids, t('undo.grade'), (c) => {
    if (!c.grade) return c;
    if (!part) return { ...c, grade: null };
    const d = defaultGrade();
    if (!getNode(c.grade, node)) return c;
    return {
      ...c,
      grade: setNode(c.grade, node, (n) => (part === 'lut' ? { ...n, lutId: null, lutMix: 1 } : part === 'qual' ? { ...n, qual: null } : { ...n, [part]: d[part] })),
    };
  });
}

/** Neue Node hinten anfügen; gibt ihren Index zurück */
export function addNode(ids: ID[]): number {
  let idx = 0;
  updateClips(ids, t('undo.node'), (c) => {
    const g = c.grade ?? defaultGrade();
    const nodes = g.nodes ?? [];
    if (nodes.length + 1 >= MAX_NODES) return c;
    idx = Math.max(idx, nodes.length + 1);
    return { ...c, grade: { ...g, nodes: [...nodes, defaultNode()] } };
  });
  return idx;
}

export function removeNode(ids: ID[], node: number) {
  updateClips(ids, t('undo.node'), (c) => {
    const g = c.grade;
    if (!g || !getNode(g, node)) return c;
    const nodes = g.nodes ?? [];
    if (node === 0) {
      // erste Node entfernen: die zweite rückt nach vorn
      if (!nodes.length) return { ...c, grade: null };
      return { ...c, grade: { ...nodes[0], nodes: nodes.slice(1) } };
    }
    return { ...c, grade: { ...g, nodes: nodes.filter((_, k) => k !== node - 1) } };
  });
}

/** Node um eine Position verschieben (dir −1 = nach vorn) */
export function moveNode(ids: ID[], node: number, dir: -1 | 1) {
  updateClips(ids, t('undo.node'), (c) => {
    const g = c.grade;
    if (!g) return c;
    const { nodes: rest, ...first } = g;
    const list: ColorGrade[] = [first as ColorGrade, ...(rest ?? [])];
    const j = node + dir;
    if (!list[node] || !list[j]) return c;
    [list[node], list[j]] = [list[j], list[node]];
    return { ...c, grade: { ...list[0], nodes: list.slice(1) } };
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
        if (g && (g.lutId === id || g.nodes?.some((n) => n.lutId === id))) {
          const strip = (n: ColorGrade) => (n.lutId === id ? { ...n, lutId: null } : n);
          clips[cid] = { ...clips[cid], grade: { ...strip(g), ...(g.nodes ? { nodes: g.nodes.map(strip) } : {}) } };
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
