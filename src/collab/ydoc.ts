/**
 * Abbildung Projekt ↔ Yjs-Dokument (CRDT) für die Live-Zusammenarbeit.
 *
 * Granularität (gleichzeitige Änderungen an verschiedenen Einträgen mischen sich,
 * am selben Eintrag gewinnt die letzte Änderung):
 *   root      : Projekt-Felder (Name, Einstellungen, Master-Effekte, …) je Feld
 *   media     : Medien je ID
 *   folders   : Ordner je ID
 *   luts      : LUTs je ID
 *   timelines : je Timeline eine Y.Map mit `clips` (Y.Map je Clip) und übrigen Feldern
 *
 * Nicht synchronisiert: `activeTimelineId` (jeder navigiert selbst) und `modifiedAt`.
 */
import * as Y from 'yjs';
import type { Project, Timeline } from '../core/types';

type Dict = Record<string, unknown>;
const LOCAL_ROOT = new Set(['timelines', 'media', 'folders', 'luts', 'activeTimelineId', 'modifiedAt']);
const COLLECTIONS = ['media', 'folders', 'luts'] as const;
type Coll = (typeof COLLECTIONS)[number];

/** JSON-Kopie ohne `undefined` (Yjs speichert nur JSON-Werte) */
const plain = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

export function yTypes(doc: Y.Doc) {
  return {
    root: doc.getMap<unknown>('root'),
    media: doc.getMap<unknown>('media'),
    folders: doc.getMap<unknown>('folders'),
    luts: doc.getMap<unknown>('luts'),
    timelines: doc.getMap<Y.Map<unknown>>('timelines'),
  };
}

const EMPTY: Project = { timelines: {}, media: {}, folders: {}, luts: {} } as unknown as Project;

function writeTimeline(ytl: Y.Map<unknown>, prev: Timeline | undefined, next: Timeline) {
  let yclips = ytl.get('clips') as Y.Map<unknown> | undefined;
  if (!yclips) {
    yclips = new Y.Map();
    ytl.set('clips', yclips);
  }
  const pc = prev?.clips ?? {};
  if (!prev || pc !== next.clips) {
    for (const id in next.clips) if (pc[id] !== next.clips[id]) yclips.set(id, plain(next.clips[id]));
    for (const id in pc) if (!(id in next.clips)) yclips.delete(id);
  }
  const keys = new Set([...Object.keys(prev ?? {}), ...Object.keys(next)]);
  for (const k of keys) {
    if (k === 'clips') continue;
    const a = (prev as unknown as Dict | undefined)?.[k],
      b = (next as unknown as Dict)[k];
    if (prev && a === b) continue;
    if (b === undefined) ytl.delete(k);
    else ytl.set(k, plain(b));
  }
}

/** Überträgt die Unterschiede prev → next ins Dokument (in einer Transaktion) */
export function writeDiff(doc: Y.Doc, prev: Project | null, next: Project, origin: unknown = 'local') {
  const p = prev ?? EMPTY;
  const y = yTypes(doc);
  doc.transact(() => {
    const keys = new Set([...Object.keys(p), ...Object.keys(next)]);
    for (const k of keys) {
      if (LOCAL_ROOT.has(k)) continue;
      const a = (p as unknown as Dict)[k],
        b = (next as unknown as Dict)[k];
      if (prev && a === b) continue;
      if (b === undefined) y.root.delete(k);
      else y.root.set(k, plain(b));
    }
    for (const c of COLLECTIONS) {
      const a = ((p as unknown as Dict)[c] ?? {}) as Dict,
        b = ((next as unknown as Dict)[c] ?? {}) as Dict;
      if (prev && a === b) continue;
      for (const id in b) if (a[id] !== b[id]) y[c].set(id, plain(b[id]));
      for (const id in a) if (!(id in b)) y[c].delete(id);
    }
    if (!prev || p.timelines !== next.timelines) {
      for (const id in next.timelines) {
        const a = p.timelines[id],
          b = next.timelines[id];
        if (a === b) continue;
        let ytl = y.timelines.get(id);
        if (!ytl) {
          ytl = new Y.Map();
          y.timelines.set(id, ytl);
          writeTimeline(ytl, undefined, b);
        } else writeTimeline(ytl, a, b);
      }
      for (const id in p.timelines) if (!(id in next.timelines)) y.timelines.delete(id);
    }
  }, origin);
}

function readTimeline(ytl: Y.Map<unknown>): Timeline {
  const out: Dict = {};
  ytl.forEach((v, k) => {
    if (k !== 'clips') out[k] = v;
  });
  const yclips = ytl.get('clips') as Y.Map<unknown> | undefined;
  const clips: Dict = {};
  yclips?.forEach((v, id) => (clips[id] = v));
  out.clips = clips;
  return out as unknown as Timeline;
}

/** Liest das ganze Projekt aus dem Dokument. `local` liefert nicht synchronisierte Felder. */
export function readProject(doc: Y.Doc, local?: Pick<Project, 'activeTimelineId'>): Project | null {
  const y = yTypes(doc);
  if (!y.root.has('id') || y.timelines.size === 0) return null;
  const p: Dict = {};
  y.root.forEach((v, k) => (p[k] = v));
  for (const c of COLLECTIONS) {
    const o: Dict = {};
    y[c].forEach((v, id) => (o[id] = v));
    p[c] = o;
  }
  const tls: Dict = {};
  y.timelines.forEach((ytl, id) => (tls[id] = readTimeline(ytl)));
  p.timelines = tls;
  const main = (p.mainTimelineId as string | undefined) ?? Object.keys(tls)[0];
  p.activeTimelineId = local?.activeTimelineId && tls[local.activeTimelineId] ? local.activeTimelineId : main;
  p.modifiedAt = Date.now();
  return p as unknown as Project;
}

/** Welche Teile eine Transaktion geändert hat (für gezieltes Übernehmen) */
export interface Changes {
  root: Set<string>;
  coll: Record<Coll, Set<string>>;
  /**
   * Timeline-ID → geänderte Clip-IDs; '#' = Timeline neu/ersetzt/gelöscht (alles neu lesen),
   * '*' = übrige Felder der Timeline (Spuren, Marker, …)
   */
  timelines: Map<string, Set<string>>;
}

export function collectChanges(tr: Y.Transaction, doc: Y.Doc): Changes {
  const y = yTypes(doc);
  const ch: Changes = { root: new Set(), coll: { media: new Set(), folders: new Set(), luts: new Set() }, timelines: new Map() };
  const tl = (id: string) => {
    let s = ch.timelines.get(id);
    if (!s) ch.timelines.set(id, (s = new Set()));
    return s;
  };
  tr.changed.forEach((keys, t) => {
    const type = t as unknown as Y.AbstractType<unknown>;
    const ks = [...keys].filter((k): k is string => k != null);
    if (type === (y.root as unknown)) ks.forEach((k) => ch.root.add(k));
    else if (type === (y.media as unknown)) ks.forEach((k) => ch.coll.media.add(k));
    else if (type === (y.folders as unknown)) ks.forEach((k) => ch.coll.folders.add(k));
    else if (type === (y.luts as unknown)) ks.forEach((k) => ch.coll.luts.add(k));
    else if (type === (y.timelines as unknown)) ks.forEach((k) => tl(k).add('#'));
    else if (type.parent === (y.timelines as unknown)) {
      // Felder einer Timeline
      const id = type._item?.parentSub;
      if (id) ks.forEach((k) => tl(id).add(k === 'clips' ? '#' : '*'));
    } else if (type.parent?.parent === (y.timelines as unknown)) {
      // Clips einer Timeline
      const id = (type.parent as Y.AbstractType<unknown>)._item?.parentSub;
      if (id) ks.forEach((k) => tl(id).add(k));
    }
  });
  return ch;
}

/** Wendet die Änderungen gezielt auf `cur` an; unveränderte Objekte behalten ihre Identität */
export function applyChanges(cur: Project, doc: Y.Doc, ch: Changes): Project {
  const y = yTypes(doc);
  let p: Dict = cur as unknown as Dict;
  const set = (k: string, v: unknown) => {
    if (p === (cur as unknown as Dict)) p = { ...p };
    if (v === undefined) delete p[k];
    else p[k] = v;
  };
  for (const k of ch.root) if (!LOCAL_ROOT.has(k)) set(k, y.root.get(k));
  for (const c of COLLECTIONS) {
    if (!ch.coll[c].size) continue;
    const o: Dict = { ...((p[c] as Dict) ?? {}) };
    for (const id of ch.coll[c]) {
      const v = y[c].get(id);
      if (v === undefined) delete o[id];
      else o[id] = v;
    }
    set(c, o);
  }
  if (ch.timelines.size) {
    const tls: Dict = { ...(p.timelines as Dict) };
    for (const [id, keys] of ch.timelines) {
      const ytl = y.timelines.get(id);
      const old = tls[id] as Timeline | undefined;
      if (!ytl) {
        delete tls[id];
        continue;
      }
      if (!old || keys.has('#')) {
        tls[id] = readTimeline(ytl);
        continue;
      }
      let next: Timeline = old;
      if (keys.has('*')) {
        const f: Dict = {};
        ytl.forEach((v, k) => {
          if (k !== 'clips') f[k] = v;
        });
        next = { ...(f as unknown as Timeline), clips: old.clips };
      }
      const clipKeys = [...keys].filter((k) => k !== '*');
      if (clipKeys.length) {
        const yclips = ytl.get('clips') as Y.Map<unknown> | undefined;
        const clips = { ...old.clips };
        for (const k of clipKeys) {
          const v = yclips?.get(k);
          if (v === undefined) delete clips[k];
          else clips[k] = v as Timeline['clips'][string];
        }
        next = { ...next, clips };
      }
      tls[id] = next;
    }
    set('timelines', tls);
  }
  if (p === (cur as unknown as Dict)) return cur;
  const out = p as unknown as Project;
  if (!out.timelines[out.activeTimelineId]) out.activeTimelineId = out.mainTimelineId && out.timelines[out.mainTimelineId] ? out.mainTimelineId : Object.keys(out.timelines)[0];
  return out;
}
