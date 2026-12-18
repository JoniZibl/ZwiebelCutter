import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { makeClip, makeProject } from '../core/defaults';
import type { Clip, Project } from '../core/types';
import { applyChanges, collectChanges, readProject, writeDiff } from './ydoc';

/** Zwei verbundene Teilnehmer: Dokument + lokaler Projektstand, Updates laufen sofort hin und her */
function pair(p0: Project) {
  const a = { doc: new Y.Doc(), p: p0 };
  const b = { doc: new Y.Doc(), p: null as Project | null };
  const peers = [a, b];
  for (const me of peers) {
    me.doc.on('update', (u: Uint8Array, origin: unknown) => {
      if (origin === 'remote') return;
      for (const other of peers) if (other !== me) Y.applyUpdate(other.doc, u, 'remote');
    });
    me.doc.on('afterTransaction', (tr: Y.Transaction) => {
      if (tr.origin === 'local' || !me.p) return;
      me.p = applyChanges(me.p, me.doc, collectChanges(tr, me.doc));
    });
  }
  writeDiff(a.doc, null, p0);
  b.p = readProject(b.doc);
  return { a, b };
}

function edit(s: { doc: Y.Doc; p: Project | null }, fn: (p: Project) => Project) {
  const next = fn(s.p!);
  writeDiff(s.doc, s.p, next);
  s.p = next;
}

const tlOf = (p: Project) => p.timelines[p.activeTimelineId];
function withClip(p: Project, c: Clip): Project {
  const tl = tlOf(p);
  return { ...p, timelines: { ...p.timelines, [tl.id]: { ...tl, clips: { ...tl.clips, [c.id]: c } } } };
}
function moveClip(p: Project, id: string, start: number): Project {
  const tl = tlOf(p);
  return { ...p, timelines: { ...p.timelines, [tl.id]: { ...tl, clips: { ...tl.clips, [id]: { ...tl.clips[id], start } } } } };
}

describe('Projekt ↔ Yjs', () => {
  it('vollständiger Abgleich beim Beitritt', () => {
    const p = makeProject('Test');
    const tr = tlOf(p).tracks[0];
    const p1 = withClip(p, makeClip({ trackId: tr.id, start: 10, duration: 30 }));
    const { b } = pair(p1);
    expect(b.p!.name).toBe('Test');
    expect(Object.values(tlOf(b.p!).clips)[0].start).toBe(10);
    expect(b.p!.activeTimelineId).toBe(p1.activeTimelineId);
  });

  it('Änderungen beider Seiten kommen an, unveränderte Clips behalten ihre Identität', () => {
    const p = makeProject();
    const tr = tlOf(p).tracks[0];
    const c1 = makeClip({ trackId: tr.id, start: 0, duration: 30 });
    const c2 = makeClip({ trackId: tr.id, start: 50, duration: 30 });
    const { a, b } = pair(withClip(withClip(p, c1), c2));
    const before = tlOf(b.p!).clips[c2.id];
    edit(a, (x) => moveClip(x, c1.id, 5));
    expect(tlOf(b.p!).clips[c1.id].start).toBe(5);
    expect(tlOf(b.p!).clips[c2.id]).toBe(before);
    edit(b, (x) => ({ ...x, name: 'Neu' }));
    expect(a.p.name).toBe('Neu');
    // Clip löschen
    edit(b, (x) => {
      const tl = tlOf(x);
      const clips = { ...tl.clips };
      delete clips[c2.id];
      return { ...x, timelines: { ...x.timelines, [tl.id]: { ...tl, clips } } };
    });
    expect(tlOf(a.p).clips[c2.id]).toBeUndefined();
  });

  it('gleichzeitige Änderungen an verschiedenen Clips mischen sich', () => {
    const p = makeProject();
    const tr = tlOf(p).tracks[0];
    const c1 = makeClip({ trackId: tr.id, start: 0, duration: 30 });
    const c2 = makeClip({ trackId: tr.id, start: 50, duration: 30 });
    const base = withClip(withClip(p, c1), c2);
    // getrennte Docs, später zusammenführen
    const da = new Y.Doc(),
      db = new Y.Doc();
    writeDiff(da, null, base);
    Y.applyUpdate(db, Y.encodeStateAsUpdate(da));
    const pb = readProject(db)!;
    writeDiff(da, base, moveClip(base, c1.id, 7));
    writeDiff(db, pb, moveClip(pb, c2.id, 99));
    Y.applyUpdate(da, Y.encodeStateAsUpdate(db));
    Y.applyUpdate(db, Y.encodeStateAsUpdate(da));
    for (const d of [da, db]) {
      const r = readProject(d)!;
      expect(tlOf(r).clips[c1.id].start).toBe(7);
      expect(tlOf(r).clips[c2.id].start).toBe(99);
    }
  });

  it('Rückgängig betrifft nur eigene Änderungen', () => {
    const p = makeProject();
    const tr = tlOf(p).tracks[0];
    const c1 = makeClip({ trackId: tr.id, start: 0, duration: 30 });
    const c2 = makeClip({ trackId: tr.id, start: 50, duration: 30 });
    const { a, b } = pair(withClip(withClip(p, c1), c2));
    const y = a.doc;
    const um = new Y.UndoManager([y.getMap('root'), y.getMap('media'), y.getMap('folders'), y.getMap('luts'), y.getMap('timelines')], { trackedOrigins: new Set(['local']), captureTimeout: 0 });
    edit(a, (x) => moveClip(x, c1.id, 20));
    edit(b, (x) => moveClip(x, c2.id, 80));
    um.undo();
    expect(tlOf(a.p).clips[c1.id].start).toBe(0);
    expect(tlOf(a.p).clips[c2.id].start).toBe(80);
    expect(tlOf(b.p!).clips[c1.id].start).toBe(0);
    um.redo();
    expect(tlOf(b.p!).clips[c1.id].start).toBe(20);
  });

  it('Spuränderungen und neue Timelines', () => {
    const p = makeProject();
    const { a, b } = pair(p);
    edit(a, (x) => {
      const tl = tlOf(x);
      return { ...x, timelines: { ...x.timelines, [tl.id]: { ...tl, tracks: tl.tracks.map((t, i) => (i === 0 ? { ...t, muted: true } : t)) } } };
    });
    expect(tlOf(b.p!).tracks[0].muted).toBe(true);
    const nt = { ...tlOf(p), id: 'tl2', name: 'Seq', clips: {} };
    edit(b, (x) => ({ ...x, timelines: { ...x.timelines, tl2: nt } }));
    expect(a.p.timelines.tl2.name).toBe('Seq');
    expect(a.p.activeTimelineId).toBe(p.activeTimelineId);
  });
});
