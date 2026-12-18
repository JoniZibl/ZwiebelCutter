import { describe, expect, it } from 'vitest';
import { makeTrack } from './defaults';
import { applyTrackPatch } from './trackGroups';

describe('Spurgruppen', () => {
  const mk = () => {
    const a = { ...makeTrack('audio', 0), group: 1, volume: 1 };
    const b = { ...makeTrack('audio', 1), group: 1, volume: 0.5 };
    const v = { ...makeTrack('video', 0), group: 1 };
    const c = makeTrack('audio', 2);
    return [a, b, v, c];
  };
  it('Stumm, Sperren und Solo wirken auf die ganze Gruppe', () => {
    const tr = mk();
    let r = applyTrackPatch(tr, tr[0].id, { muted: true, locked: true });
    expect(r.map((x) => x.muted)).toEqual([true, true, true, false]);
    expect(r.map((x) => x.locked)).toEqual([true, true, true, false]);
    r = applyTrackPatch(tr, tr[0].id, { solo: true });
    expect(r.map((x) => x.solo)).toEqual([true, true, false, false]);
  });
  it('Lautstärke ändert sich relativ', () => {
    const tr = mk();
    const r = applyTrackPatch(tr, tr[0].id, { volume: 2 });
    expect(r[0].volume).toBe(2);
    expect(r[1].volume).toBe(1);
    expect(r[3].volume).toBe(tr[3].volume);
  });
  it('ohne Gruppe nur die eine Spur', () => {
    const tr = mk();
    const r = applyTrackPatch(tr, tr[3].id, { muted: true });
    expect(r.filter((x) => x.muted).length).toBe(1);
  });
});
