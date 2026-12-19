import { describe, expect, it } from 'vitest';
import { makeClip, makeTimeline } from './defaults';
import { bladeAt, clearRange, clipEnd, deleteClips, magneticMoveClips, moveClips, rollEdit, slideClip, slipClip, splitClip, trimClips, type MediaLookup } from './timelineOps';
import type { MediaItem, Timeline } from './types';

const FPS = 30;
const media: MediaItem = {
  id: 'm1', name: 'a.mp4', kind: 'video', folderId: null, size: 1, lastModified: 1, mime: '', duration: 20, width: 1920, height: 1080, fps: 30,
  hasVideo: true, hasAudio: true, videoCodec: 'avc', audioCodec: 'aac', sampleRate: 48000, channels: 2, status: 'ok', addedAt: 0,
};
const lookup: MediaLookup = (id) => (id === 'm1' ? media : undefined);

function setup(): { tl: Timeline; v: string; a: string } {
  const tl = makeTimeline();
  const v = tl.tracks[0].id;
  const a = tl.tracks[2].id;
  const c1 = makeClip({ id: 'c1', trackId: v, mediaId: 'm1', start: 0, duration: 90, sourceIn: 2 });
  const c2 = makeClip({ id: 'c2', trackId: v, mediaId: 'm1', start: 90, duration: 60, sourceIn: 10 });
  const c3 = makeClip({ id: 'c3', trackId: a, mediaId: 'm1', start: 0, duration: 90, sourceIn: 2 });
  return { tl: { ...tl, clips: { c1, c2, c3 } }, v, a };
}

describe('timelineOps', () => {
  it('splitClip teilt framegenau und passt sourceIn an', () => {
    const { tl } = setup();
    const [l, r] = splitClip(tl.clips.c1, 30, FPS)!;
    expect(l.duration).toBe(30);
    expect(r.start).toBe(30);
    expect(r.duration).toBe(60);
    expect(r.sourceIn).toBeCloseTo(3);
  });

  it('bladeAt schneidet alle Clips am Frame', () => {
    const { tl } = setup();
    const res = bladeAt(tl, 45, FPS).tl;
    expect(Object.keys(res.clips).length).toBe(5);
  });

  it('moveClips überschreibt den Zielbereich', () => {
    const { tl } = setup();
    const res = moveClips(tl, { ids: ['c2'], dFrames: -30, dVideoTrack: 0, dAudioTrack: 0, copy: false }, FPS);
    expect(res.clips.c2.start).toBe(60);
    expect(res.clips.c1.duration).toBe(60);
  });

  it('moveClips mit Kopie behält Original', () => {
    const { tl } = setup();
    const res = moveClips(tl, { ids: ['c2'], dFrames: 100, dVideoTrack: 0, dAudioTrack: 0, copy: true }, FPS);
    expect(res.clips.c2.start).toBe(90);
    expect(Object.values(res.clips).filter((c) => c.start === 190).length).toBe(1);
  });

  it('trim nicht-ripple wird durch Nachbarclip begrenzt', () => {
    const { tl } = setup();
    const res = trimClips(tl, ['c1'], 'right', 50, FPS, lookup, false);
    expect(clipEnd(res.clips.c1)).toBe(90);
  });

  it('ripple trim verschiebt nachfolgende Clips', () => {
    const { tl } = setup();
    const res = trimClips(tl, ['c1'], 'right', -30, FPS, lookup, true);
    expect(res.clips.c1.duration).toBe(60);
    expect(res.clips.c2.start).toBe(60);
  });

  it('trim links durch Quellmaterial begrenzt', () => {
    const { tl } = setup();
    const res = trimClips(tl, ['c2'], 'left', -1000, FPS, lookup, true);
    // sourceIn 10 s → maximal 300 Frames nach links
    expect(res.clips.c2.sourceIn).toBeCloseTo(0);
  });

  it('roll edit verschiebt Schnittpunkt', () => {
    const { tl } = setup();
    const res = rollEdit(tl, 'c1', 'c2', 15, FPS, lookup);
    expect(clipEnd(res.clips.c1)).toBe(105);
    expect(res.clips.c2.start).toBe(105);
    expect(clipEnd(res.clips.c2)).toBe(150);
  });

  it('slip verändert nur sourceIn', () => {
    const { tl } = setup();
    const res = slipClip(tl, 'c2', 30, FPS, lookup);
    expect(res.clips.c2.start).toBe(90);
    expect(res.clips.c2.sourceIn).toBeCloseTo(11);
  });

  it('slide passt Nachbarn an', () => {
    const { tl: base, v } = setup();
    const c4 = makeClip({ id: 'c4', trackId: v, mediaId: 'm1', start: 150, duration: 30, sourceIn: 15 });
    const tl = { ...base, clips: { ...base.clips, c4 } };
    const res = slideClip(tl, 'c2', 10, FPS, lookup);
    expect(res.clips.c2.start).toBe(100);
    expect(clipEnd(res.clips.c1)).toBe(100);
    expect(res.clips.c4.start).toBe(160);
  });

  it('ripple delete schließt die Lücke', () => {
    const { tl } = setup();
    const res = deleteClips(tl, ['c1'], true);
    expect(res.clips.c2.start).toBe(0);
  });

  it('clearRange schneidet Mitte heraus', () => {
    const { tl, v } = setup();
    const out = clearRange(tl.clips, v, 30, 60, new Set(), FPS);
    const onV = Object.values(out).filter((c) => c.trackId === v).sort((a, b) => a.start - b.start);
    expect(onV.map((c) => [c.start, c.duration])).toEqual([
      [0, 30],
      [60, 30],
      [90, 60],
    ]);
  });

  it('magneticMoveClips tauscht Clips: Lücke schließt sich, Nachbar rückt zur Seite', () => {
    const { tl, v } = setup();
    const res = magneticMoveClips(tl, { ids: ['c1'], dFrames: 100, dVideoTrack: 0, dAudioTrack: 0, copy: false, anchorTrack: v }, FPS);
    expect(res.clips.c2.start).toBe(0);
    expect(res.clips.c1.start).toBe(60);
    expect(res.clips.c3.start).toBe(0); // andere Spur bleibt
    const back = magneticMoveClips(tl, { ids: ['c2'], dFrames: -80, dVideoTrack: 0, dAudioTrack: 0, copy: false, anchorTrack: v }, FPS);
    expect(back.clips.c2.start).toBe(0);
    expect(back.clips.c1.start).toBe(60);
    // nichts überlappt
    const vs = Object.values(back.clips).filter((c) => c.trackId === v).sort((a, b) => a.start - b.start);
    for (let k = 1; k < vs.length; k++) expect(vs[k].start).toBeGreaterThanOrEqual(clipEnd(vs[k - 1]));
  });
});
