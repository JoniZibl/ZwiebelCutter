import { describe, expect, it } from 'vitest';
import { makeClip, makeProject, makeTimeline, makeTrack } from './defaults';
import { angleView, correlate, findMulticamClip, gridOf, gridView, onsetEnvelope } from './multicam';

/** Wellenform-Spitzen (min/max-Paare) mit Klicks an den gegebenen Stellen */
function peaks(n: number, clicks: number[], seed = 1): Int8Array {
  const p = new Int8Array(n * 2);
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 6;
  for (let i = 0; i < n; i++) {
    p[i * 2] = -rnd();
    p[i * 2 + 1] = rnd();
  }
  for (const c of clicks) {
    for (let k = 0; k < 8 && c + k < n; k++) {
      const v = Math.round(110 * Math.exp(-k / 3));
      p[(c + k) * 2] = -v;
      p[(c + k) * 2 + 1] = v;
    }
  }
  return p;
}

describe('Mehrkamera-Synchronisation', () => {
  it('findet den Versatz zweier Aufnahmen desselben Tons', () => {
    const events = [40, 95, 180, 230, 310, 420, 470, 560, 640, 700];
    const a = onsetEnvelope(peaks(800, events, 3));
    const d = 137;
    const b = onsetEnvelope(peaks(900, events.map((e) => e + d), 7));
    const r = correlate(a, b);
    // b ist a um d verzögert → Lag −d
    expect(r.lag).toBe(-d);
    expect(r.score).toBeGreaterThan(0.5);
  });

  it('respektiert die maximale Verschiebung', () => {
    const events = [50, 120, 260, 330];
    const a = onsetEnvelope(peaks(400, events));
    const b = onsetEnvelope(peaks(400, events.map((e) => e + 30), 5));
    expect(Math.abs(correlate(a, b, 10).lag)).toBeLessThanOrEqual(10);
  });

  it('unkorrelierter Ton ergibt eine niedrige Güte', () => {
    const a = onsetEnvelope(peaks(600, [30, 200, 410], 2));
    const b = onsetEnvelope(peaks(600, [90, 333, 520, 560], 9));
    const good = correlate(a, onsetEnvelope(peaks(600, [60, 230, 440], 4))).score;
    expect(correlate(a, b).score).toBeLessThan(good);
  });
});

describe('Mehrkamera-Ansichten', () => {
  function mc(n: number) {
    const tl = makeTimeline('MC');
    const angles: { name: string; video: string; audio: string }[] = [];
    for (let i = 0; i < n; i++) {
      const v = makeTrack('video', i);
      const a = makeTrack('audio', i);
      tl.tracks.push(v, a);
      const c = makeClip({ trackId: v.id, start: 0, duration: 100 });
      tl.clips[c.id] = c;
      angles.push({ name: 'Kamera ' + (i + 1), video: v.id, audio: a.id });
    }
    tl.tracks = tl.tracks.filter((t) => angles.some((a) => a.video === t.id || a.audio === t.id));
    tl.multicam = { angles };
    return tl;
  }

  it('Winkelansicht schaltet nur den gewählten Winkel hörbar und sichtbar', () => {
    const tl = mc(3);
    const v = angleView(tl, 1, -1);
    const on = v.tracks.filter((t) => !t.muted).map((t) => t.id);
    expect(on).toEqual([tl.multicam!.angles[1].video, tl.multicam!.angles[1].audio]);
    expect(angleView(tl, 1, -1)).toBe(v); // gecacht
    const v2 = angleView(tl, 2, 0);
    expect(v2.tracks.filter((t) => !t.muted).map((t) => t.id).sort()).toEqual([tl.multicam!.angles[2].video, tl.multicam!.angles[0].audio].sort());
  });

  it('Raster verteilt die Winkel auf Zellen', () => {
    expect(gridOf(2)).toEqual({ cols: 2, rows: 1 });
    expect(gridOf(4)).toEqual({ cols: 2, rows: 2 });
    expect(gridOf(5)).toEqual({ cols: 3, rows: 2 });
    const tl = mc(4);
    const g = gridView(tl, 1920, 1080);
    const pos = Object.values(g.clips).map((c) => [c.props.x, c.props.y, c.props.scaleX]);
    expect(pos).toContainEqual([-480, -270, 0.5]);
    expect(pos).toContainEqual([480, 270, 0.5]);
    expect(g.tracks.filter((t) => t.kind === 'audio').every((t) => t.muted)).toBe(true);
  });

  it('findet den Mehrkamera-Clip unter der Abspielposition', () => {
    const p = makeProject();
    const inner = mc(2);
    p.timelines[inner.id] = inner;
    const main = p.timelines[p.activeTimelineId];
    const vt = main.tracks.find((t) => t.kind === 'video')!;
    const c = makeClip({ trackId: vt.id, start: 10, duration: 50, kind: 'compound', timelineId: inner.id });
    main.clips[c.id] = c;
    expect(findMulticamClip(p, main, 30)?.id).toBe(c.id);
    expect(findMulticamClip(p, main, 5)).toBeNull();
    expect(findMulticamClip(p, main, 60)).toBeNull();
  });
});
