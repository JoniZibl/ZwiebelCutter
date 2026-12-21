import { describe, expect, it } from 'vitest';
import { makeClip, makeTimeline } from './defaults';
import { appendTrack, placeWithoutOverwrite, tracksOfKind } from './timelineOps';
import type { Timeline } from './types';

/** Standard-Timeline: V1, V2, A1, A2; Video+Ton auf V1/A1 von 0 bis 90 */
function setup(): Timeline {
  const tl = makeTimeline();
  const [v1] = tracksOfKind(tl, 'video');
  const [a1] = tracksOfKind(tl, 'audio');
  const c1 = makeClip({ id: 'c1', trackId: v1.id, mediaId: 'm', start: 0, duration: 90, linkId: 'l' });
  const c2 = makeClip({ id: 'c2', trackId: a1.id, mediaId: 'm', start: 0, duration: 90, linkId: 'l' });
  return { ...tl, clips: { c1, c2 } };
}
const copy = (tl: Timeline, start: number) =>
  Object.values(tl.clips).map((c) => ({ ...c, id: c.id + 'x', start }));

describe('placeWithoutOverwrite', () => {
  it('bleibt auf derselben Spur, wenn dort Platz ist', () => {
    const tl = setup();
    const r = placeWithoutOverwrite(tl, copy(tl, 90));
    expect(r.clips.map((c) => c.trackId)).toEqual(Object.values(tl.clips).map((c) => c.trackId));
    expect(r.tl.tracks.length).toBe(tl.tracks.length);
  });

  it('weicht bei Überlappung auf die nächste freie Spur aus (Video hoch, Audio runter)', () => {
    const tl = setup();
    const r = placeWithoutOverwrite(tl, copy(tl, 30));
    const v = tracksOfKind(r.tl, 'video'), a = tracksOfKind(r.tl, 'audio');
    const nv = r.clips.find((c) => c.id === 'c1x')!, na = r.clips.find((c) => c.id === 'c2x')!;
    const vi = v.findIndex((t) => t.id === nv.trackId), ai = a.findIndex((t) => t.id === na.trackId);
    expect(vi).toBeGreaterThan(0);
    expect(ai).toBeGreaterThan(0);
  });

  it('legt neue Spuren an, wenn alle belegt sind', () => {
    let tl = setup();
    // alle vorhandenen Spuren belegen
    const clips = { ...tl.clips };
    for (const t of tl.tracks) clips['f' + t.id] = makeClip({ id: 'f' + t.id, trackId: t.id, mediaId: 'm', start: 0, duration: 200 });
    tl = { ...tl, clips };
    const nV = tracksOfKind(tl, 'video').length, nA = tracksOfKind(tl, 'audio').length;
    const r = placeWithoutOverwrite(tl, copy(setup(), 30).map((c, i) => ({ ...c, trackId: (i === 0 ? tracksOfKind(tl, 'video') : tracksOfKind(tl, 'audio'))[0].id })));
    expect(tracksOfKind(r.tl, 'video').length).toBe(nV + 1);
    expect(tracksOfKind(r.tl, 'audio').length).toBe(nA + 1);
    // neue Videospur liegt oben (letzte Videospur), neue Audiospur unten
    expect(r.clips[0].trackId).toBe(tracksOfKind(r.tl, 'video').at(-1)!.id);
    expect(r.clips[1].trackId).toBe(tracksOfKind(r.tl, 'audio').at(-1)!.id);
    // nichts im Bestand verändert
    expect(Object.keys(r.tl.clips).length).toBe(Object.keys(tl.clips).length);
  });

  it('meidet gesperrte Spuren und Untertitelspuren', () => {
    let tl = setup();
    const [v1, v2] = tracksOfKind(tl, 'video');
    tl = { ...tl, tracks: tl.tracks.map((t) => (t.id === v2.id ? { ...t, locked: true } : t)) };
    let [tl2] = appendTrack(tl, 'video');
    const sub = tracksOfKind(tl2, 'video').at(-1)!;
    tl2 = { ...tl2, tracks: tl2.tracks.map((t) => (t.id === sub.id ? { ...t, subtitle: true } : t)) };
    const r = placeWithoutOverwrite(tl2, [{ ...tl.clips.c1, id: 'n', start: 10 }]);
    const target = r.tl.tracks.find((t) => t.id === r.clips[0].trackId)!;
    expect(target.id).not.toBe(v1.id);
    expect(target.locked).toBeFalsy();
    expect(target.subtitle).toBeFalsy();
  });
});
