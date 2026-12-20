import { describe, expect, it } from 'vitest';
import { cutFrameRanges, mergeFrameRanges } from './cutRanges';
import { makeClip, makeTimeline } from './defaults';
import type { Timeline } from './types';

const FPS = 30;
function setup(): Timeline {
  const tl = makeTimeline();
  const v = tl.tracks[0].id;
  const a = tl.tracks[2].id;
  const c1 = makeClip({ id: 'c1', trackId: v, mediaId: 'm1', start: 0, duration: 300, sourceIn: 0, linkId: 'L' });
  const c2 = makeClip({ id: 'c2', trackId: a, mediaId: 'm1', start: 0, duration: 300, sourceIn: 0, linkId: 'L' });
  const t1 = makeClip({ id: 't1', trackId: tl.tracks[1].id, kind: 'text', start: 240, duration: 30 });
  return { ...tl, clips: { c1, c2, t1 }, markers: [{ id: 'mk', frame: 270, name: '', color: '', note: '' }] };
}

describe('cutRanges', () => {
  it('fasst Bereiche zusammen', () => {
    expect(mergeFrameRanges([[50, 60], [10, 20], [15, 30], [70, 70]])).toEqual([[10, 30], [50, 60]]);
  });

  it('schneidet aus allen Spuren und schließt die Lücke', () => {
    const base = setup();
    const { tl, removed } = cutFrameRanges(base, [[30, 60], [90, 120]], FPS);
    expect(removed).toBe(60);
    const clips = Object.values(tl.clips);
    const video = clips.filter((c) => c.trackId === base.tracks[0].id).sort((x, y) => x.start - y.start);
    // 0–30, 30–60 (früher 60–90), 60–240 (früher 120–300)
    expect(video.map((c) => [c.start, c.duration])).toEqual([[0, 30], [30, 30], [60, 180]]);
    expect(video[1].sourceIn).toBeCloseTo(2);
    expect(video[2].sourceIn).toBeCloseTo(4);
    // Ton wurde genauso geschnitten
    const audio = clips.filter((c) => c.trackId === base.tracks[2].id);
    expect(audio.reduce((s, c) => s + c.duration, 0)).toBe(240);
    // Text und Marker rücken nach vorn
    expect(tl.clips.t1.start).toBe(180);
    expect(tl.markers[0].frame).toBe(210);
  });

  it('lässt gesperrte Spuren in Ruhe', () => {
    const base = setup();
    const locked = { ...base, tracks: base.tracks.map((t, i) => (i === 1 ? { ...t, locked: true } : t)) };
    const { tl } = cutFrameRanges(locked, [[0, 60]], FPS);
    expect(tl.clips.t1.start).toBe(240);
  });
});
