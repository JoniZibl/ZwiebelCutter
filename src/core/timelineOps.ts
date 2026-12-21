/**
 * Reine, immutable Timeline-Operationen. Sie werden sowohl für die Live-Vorschau
 * während eines Drag-Vorgangs als auch für den endgültigen Commit (mit Undo)
 * verwendet. Keine Seiteneffekte, keine Abhängigkeit von React oder Engine.
 */
import { makeTrack, uid } from './defaults';
import type { Clip, ID, MediaItem, Project, Timeline, Track } from './types';

export type MediaLookup = (id: ID | null) => MediaItem | undefined;

export const clipEnd = (c: Clip) => c.start + c.duration;

/** Quelldauer in Sekunden, die der Clip belegt */
export const sourceSpan = (c: Clip, fps: number) => (c.duration * c.speed) / fps;

/** Quellzeit (Sekunden) für einen absoluten Timeline-Frame (fraktional erlaubt) */
export function sourceTimeAt(c: Clip, frame: number, fps: number): number {
  if (c.freeze) return c.sourceIn;
  const rel = frame - c.start;
  if (c.reverse) return c.sourceIn + ((c.duration - rel - 1) * c.speed) / fps;
  return c.sourceIn + (rel * c.speed) / fps;
}

/** Ist die Länge dieses Clips durch die Quellmedien begrenzt? */
function mediaLimit(c: Clip, media: MediaLookup): number {
  if (c.kind === 'compound' && !c.freeze) return c.sourceDuration && c.sourceDuration > 0 ? c.sourceDuration : Infinity;
  if (c.kind !== 'media' || c.freeze) return Infinity;
  const m = media(c.mediaId);
  if (!m || m.kind === 'image') return Infinity;
  return m.duration > 0 ? m.duration : Infinity;
}

/** Wie viele Frames kann der Clip links/rechts verlängert werden (Quellmaterial) */
export function handleFrames(c: Clip, edge: 'left' | 'right', fps: number, media: MediaLookup): number {
  const limit = mediaLimit(c, media);
  if (!isFinite(limit)) return Infinity;
  const head = c.sourceIn; // Sekunden vor dem Quellbereich
  const tail = limit - (c.sourceIn + sourceSpan(c, fps)); // Sekunden danach
  const forwardLeft = edge === 'left' ? head : tail;
  const avail = c.reverse ? (edge === 'left' ? tail : head) : forwardLeft;
  return Math.max(0, Math.floor((avail * fps) / c.speed + 1e-6));
}

export function sortedTrackClips(tl: Timeline, trackId: ID, exclude?: Set<ID>): Clip[] {
  const out: Clip[] = [];
  for (const id in tl.clips) {
    const c = tl.clips[id];
    if (c.trackId === trackId && !(exclude && exclude.has(id))) out.push(c);
  }
  out.sort((a, b) => a.start - b.start);
  return out;
}

export function timelineDuration(tl: Timeline): number {
  let end = 0;
  for (const id in tl.clips) end = Math.max(end, clipEnd(tl.clips[id]));
  return end;
}

export function trackById(tl: Timeline, id: ID): Track | undefined {
  return tl.tracks.find((t) => t.id === id);
}

export function tracksOfKind(tl: Timeline, kind: Track['kind']): Track[] {
  return tl.tracks.filter((t) => t.kind === kind);
}

/** Ändert einen Clip am linken oder rechten Rand um delta Frames (positiv = nach rechts) */
export function applyTrim(c: Clip, edge: 'left' | 'right', delta: number, fps: number): Clip {
  if (delta === 0) return c;
  const srcDelta = (delta * c.speed) / fps;
  if (edge === 'left') {
    // start verschiebt sich, Länge entgegengesetzt
    return {
      ...c,
      start: c.start + delta,
      duration: c.duration - delta,
      sourceIn: c.freeze || c.reverse ? c.sourceIn : c.sourceIn + srcDelta,
    };
  }
  return {
    ...c,
    duration: c.duration + delta,
    sourceIn: c.reverse && !c.freeze ? c.sourceIn - srcDelta : c.sourceIn,
  };
}

/** Teilt einen Clip am absoluten Frame. Gibt [links, rechts] zurück oder null */
export function splitClip(c: Clip, frame: number, fps: number): [Clip, Clip] | null {
  if (frame <= c.start || frame >= clipEnd(c)) return null;
  const leftDur = frame - c.start;
  const left: Clip = { ...c, duration: leftDur, transitionOut: null, anim: c.anim ? { ...c.anim, out: 'none' } : c.anim };
  const right: Clip = { ...c, id: uid('c'), start: frame, duration: c.duration - leftDur, transitionIn: null, anim: c.anim ? { ...c.anim, in: 'none' } : c.anim };
  if (!c.freeze) {
    if (c.reverse) {
      left.sourceIn = c.sourceIn + ((c.duration - leftDur) * c.speed) / fps;
      right.sourceIn = c.sourceIn;
    } else {
      right.sourceIn = c.sourceIn + (leftDur * c.speed) / fps;
    }
  }
  // Keyframes aufteilen (relativ zum jeweiligen Clipbeginn)
  const kfLeft: Clip['keyframes'] = {};
  const kfRight: Clip['keyframes'] = {};
  for (const k in c.keyframes) {
    const list = c.keyframes[k as keyof Clip['keyframes']]!;
    kfLeft[k as keyof Clip['keyframes']] = list.filter((x) => x.frame <= leftDur);
    kfRight[k as keyof Clip['keyframes']] = list.filter((x) => x.frame >= leftDur).map((x) => ({ ...x, frame: x.frame - leftDur }));
  }
  left.keyframes = kfLeft;
  right.keyframes = kfRight;
  left.fadeOut = 0;
  right.fadeIn = 0;
  return [left, right];
}

/**
 * Überschreibt einen Bereich auf einer Spur: Clips darin werden gekürzt, geteilt
 * oder entfernt (Overwrite-Semantik wie in professionellen NLEs).
 */
export function clearRange(clips: Record<ID, Clip>, trackId: ID, start: number, end: number, exclude: Set<ID>, fps: number): Record<ID, Clip> {
  if (end <= start) return clips;
  let out = clips;
  const mut = () => {
    if (out === clips) out = { ...clips };
  };
  for (const id in clips) {
    const c = clips[id];
    if (c.trackId !== trackId || exclude.has(id)) continue;
    const cs = c.start,
      ce = clipEnd(c);
    if (ce <= start || cs >= end) continue;
    mut();
    if (cs >= start && ce <= end) {
      delete out[id];
    } else if (cs < start && ce > end) {
      // Mitte ausschneiden
      const parts = splitClip(c, start, fps)!;
      const rest = splitClip(parts[1], end, fps)!;
      out[parts[0].id] = parts[0];
      out[rest[1].id] = rest[1];
    } else if (cs < start) {
      out[id] = applyTrim(c, 'right', start - ce, fps);
    } else {
      out[id] = applyTrim(c, 'left', end - cs, fps);
    }
  }
  return out;
}

/** Erweitert eine Auswahl um verknüpfte und gruppierte Clips */
export function expandSelection(tl: Timeline, ids: Iterable<ID>, includeLinked = true): Set<ID> {
  const set = new Set<ID>();
  const links = new Set<ID>();
  const groups = new Set<ID>();
  for (const id of ids) {
    const c = tl.clips[id];
    if (!c) continue;
    set.add(id);
    if (includeLinked && c.linkId) links.add(c.linkId);
    if (c.groupId) groups.add(c.groupId);
  }
  if (links.size || groups.size) {
    for (const id in tl.clips) {
      const c = tl.clips[id];
      if ((c.linkId && links.has(c.linkId)) || (c.groupId && groups.has(c.groupId))) set.add(id);
    }
  }
  return set;
}

function lockedTrackIds(tl: Timeline): Set<ID> {
  return new Set(tl.tracks.filter((t) => t.locked).map((t) => t.id));
}

/** Verschiebt die Spur eines Clips um dTrack innerhalb derselben Spurart */
function shiftTrack(tl: Timeline, trackId: ID, dTrack: number): ID {
  if (!dTrack) return trackId;
  const t = trackById(tl, trackId);
  if (!t) return trackId;
  const list = tracksOfKind(tl, t.kind);
  const idx = list.findIndex((x) => x.id === trackId);
  const ni = Math.max(0, Math.min(list.length - 1, idx + dTrack));
  return list[ni].id;
}

export interface MoveParams {
  ids: ID[];
  dFrames: number;
  dVideoTrack: number;
  dAudioTrack: number;
  copy: boolean;
  /** Insert statt Overwrite: nachfolgende Clips werden verschoben */
  insert?: boolean;
}

/** Bewegt (oder dupliziert) Clips mit Overwrite-Semantik */
export function moveClips(tl: Timeline, p: MoveParams, fps: number): Timeline {
  const locked = lockedTrackIds(tl);
  const moving = p.ids.map((id) => tl.clips[id]).filter((c) => c && !locked.has(c.trackId));
  if (!moving.length) return tl;
  const minStart = Math.min(...moving.map((c) => c.start));
  const d = Math.max(-minStart, p.dFrames);
  let clips = { ...tl.clips };
  const linkMap = new Map<ID, ID>();
  const groupMap = new Map<ID, ID>();
  const placed: Clip[] = [];
  for (const c of moving) {
    const kind = trackById(tl, c.trackId)?.kind;
    let trackId = shiftTrack(tl, c.trackId, kind === 'video' ? p.dVideoTrack : p.dAudioTrack);
    if (locked.has(trackId)) trackId = c.trackId;
    let nc: Clip = { ...c, start: c.start + d, trackId };
    if (p.copy) {
      const linkId = c.linkId ? linkMap.get(c.linkId) ?? (linkMap.set(c.linkId, uid('l')), linkMap.get(c.linkId)!) : null;
      const groupId = c.groupId ? groupMap.get(c.groupId) ?? (groupMap.set(c.groupId, uid('g')), groupMap.get(c.groupId)!) : null;
      nc = { ...nc, id: uid('c'), linkId, groupId };
    } else {
      delete clips[c.id];
    }
    placed.push(nc);
  }
  const placedIds = new Set(placed.map((c) => c.id));
  if (p.insert) {
    // Insert: auf den Zielspuren ab dem Einfügepunkt alles nach rechts schieben
    const perTrack = new Map<ID, { start: number; len: number }>();
    for (const c of placed) {
      const cur = perTrack.get(c.trackId);
      const s = Math.min(cur?.start ?? Infinity, c.start);
      const e = Math.max(cur ? cur.start + cur.len : -Infinity, clipEnd(c));
      perTrack.set(c.trackId, { start: s, len: e - s });
    }
    for (const [trackId, r] of perTrack) {
      // Clip, der den Einfügepunkt überdeckt, teilen
      for (const id in clips) {
        const c = clips[id];
        if (c.trackId === trackId && c.start < r.start && clipEnd(c) > r.start) {
          const parts = splitClip(c, r.start, fps);
          if (parts) {
            delete clips[id];
            clips[parts[0].id] = parts[0];
            clips[parts[1].id] = parts[1];
          }
        }
      }
      for (const id in clips) {
        const c = clips[id];
        if (c.trackId === trackId && c.start >= r.start) clips[id] = { ...c, start: c.start + r.len };
      }
    }
  } else {
    for (const c of placed) clips = clearRange(clips, c.trackId, c.start, clipEnd(c), placedIds, fps);
  }
  for (const c of placed) clips[c.id] = c;
  return { ...tl, clips };
}

/**
 * Magnetisches Verschieben (Einfach-Modus, Hauptspur): Die Clips werden an der
 * alten Stelle herausgenommen (die Lücke schließt sich) und an der nächsten
 * Clipgrenze eingefügt – die Nachbarn rücken zur Seite. Nichts wird überschrieben.
 * `anchorTrack` ist die Spur, auf der die Einfügestelle gesucht wird.
 */
export function magneticMoveClips(tl: Timeline, p: MoveParams & { anchorTrack: ID }, fps: number): Timeline {
  const locked = lockedTrackIds(tl);
  const moving = p.ids.map((id) => tl.clips[id]).filter((c) => c && !locked.has(c.trackId));
  if (!moving.length) return tl;
  const blockStart = Math.min(...moving.map((c) => c.start));
  const blockEnd = Math.max(...moving.map(clipEnd));
  const len = blockEnd - blockStart;
  let clips = { ...tl.clips };
  // 1) herausnehmen und Lücke auf den Quellspuren schließen
  const removedByTrack = new Map<ID, Clip[]>();
  if (!p.copy) {
    for (const c of moving) {
      delete clips[c.id];
      removedByTrack.set(c.trackId, [...(removedByTrack.get(c.trackId) ?? []), c]);
    }
    for (const [trackId, list] of removedByTrack) {
      for (const r of [...list].sort((a, b) => b.start - a.start)) {
        for (const id in clips) {
          const o = clips[id];
          if (o.trackId === trackId && o.start >= clipEnd(r)) clips[id] = { ...o, start: o.start - r.duration };
        }
      }
    }
  }
  // Zielposition (in alten Koordinaten) in die geschlossene Spur umrechnen
  const anchorRemoved = removedByTrack.get(p.anchorTrack) ?? [];
  const map = (f: number) => {
    let out = f;
    for (const r of anchorRemoved) {
      if (f >= clipEnd(r)) out -= r.duration;
      else if (f > r.start) out -= f - r.start;
    }
    return out;
  };
  const d = Math.max(-blockStart, p.dFrames);
  const center = map(blockStart + d + len / 2);
  const left = Math.max(0, map(blockStart + d));
  const onAnchor = Object.values(clips)
    .filter((c) => c.trackId === p.anchorTrack)
    .sort((a, b) => a.start - b.start);
  let ins = left;
  const hit = onAnchor.find((c) => c.start <= center && clipEnd(c) > center);
  if (hit) ins = center < hit.start + hit.duration / 2 ? hit.start : clipEnd(hit);
  else {
    // In einer Lücke: nicht in den Clip davor ragen
    const prevEnd = onAnchor.filter((c) => clipEnd(c) <= center).reduce((m, c) => Math.max(m, clipEnd(c)), 0);
    ins = Math.max(prevEnd, Math.round(left));
  }
  ins = Math.round(ins);
  // 2) Platz schaffen und einsetzen
  const placed: Clip[] = [];
  const linkMap = new Map<ID, ID>();
  const groupMap = new Map<ID, ID>();
  for (const c of moving) {
    const kind = trackById(tl, c.trackId)?.kind;
    let trackId = shiftTrack(tl, c.trackId, kind === 'video' ? p.dVideoTrack : p.dAudioTrack);
    if (locked.has(trackId)) trackId = c.trackId;
    let nc: Clip = { ...c, start: ins + (c.start - blockStart), trackId };
    if (p.copy) {
      const linkId = c.linkId ? linkMap.get(c.linkId) ?? (linkMap.set(c.linkId, uid('l')), linkMap.get(c.linkId)!) : null;
      const groupId = c.groupId ? groupMap.get(c.groupId) ?? (groupMap.set(c.groupId, uid('g')), groupMap.get(c.groupId)!) : null;
      nc = { ...nc, id: uid('c'), linkId, groupId };
    }
    placed.push(nc);
  }
  for (const trackId of new Set(placed.map((c) => c.trackId))) {
    for (const id in clips) {
      const c = clips[id];
      if (c.trackId === trackId && c.start < ins && clipEnd(c) > ins) {
        const parts = splitClip(c, ins, fps);
        if (parts) {
          delete clips[id];
          clips[parts[0].id] = parts[0];
          clips[parts[1].id] = parts[1];
        }
      }
    }
    for (const id in clips) {
      const c = clips[id];
      if (c.trackId === trackId && c.start >= ins) clips[id] = { ...c, start: c.start + len };
    }
  }
  clips = { ...clips };
  for (const c of placed) clips[c.id] = c;
  return { ...tl, clips };
}

/** Grenzen für einen Trim (nicht-Ripple): Nachbarclips und Quellmaterial */
export function trimLimits(tl: Timeline, c: Clip, edge: 'left' | 'right', fps: number, media: MediaLookup, ripple: boolean): [number, number] {
  const handles = handleFrames(c, edge, fps, media);
  const others = sortedTrackClips(tl, c.trackId, new Set([c.id]));
  if (edge === 'left') {
    const prevEnd = others.filter((o) => clipEnd(o) <= c.start).reduce((m, o) => Math.max(m, clipEnd(o)), 0);
    const minDelta = ripple ? -handles : -Math.min(handles, c.start - prevEnd);
    return [minDelta, c.duration - 1];
  }
  const nextStart = others.filter((o) => o.start >= clipEnd(c)).reduce((m, o) => Math.min(m, o.start), Infinity);
  const maxDelta = ripple ? handles : Math.min(handles, nextStart - clipEnd(c));
  return [-(c.duration - 1), maxDelta];
}

/** Verschiebt alle Clips (nicht gesperrter Spuren), die bei/nach `from` beginnen */
export function rippleShift(clips: Record<ID, Clip>, tl: Timeline, from: number, delta: number, exclude: Set<ID>, trackIds?: Set<ID>): Record<ID, Clip> {
  if (!delta) return clips;
  const locked = lockedTrackIds(tl);
  const out = { ...clips };
  for (const id in out) {
    const c = out[id];
    if (exclude.has(id) || locked.has(c.trackId)) continue;
    if (trackIds && !trackIds.has(c.trackId)) continue;
    if (c.start >= from) out[id] = { ...c, start: Math.max(0, c.start + delta) };
  }
  return out;
}

/**
 * Trimmt die Kanten der Clips `ids` um delta Frames. Bei Ripple werden die
 * nachfolgenden Clips auf allen entsperrten Spuren mitverschoben.
 */
export function trimClips(tl: Timeline, ids: ID[], edge: 'left' | 'right', delta: number, fps: number, media: MediaLookup, ripple: boolean): Timeline {
  const locked = lockedTrackIds(tl);
  const targets = ids.map((id) => tl.clips[id]).filter((c) => c && !locked.has(c.trackId));
  if (!targets.length || !delta) return tl;
  // gemeinsame Grenzen
  let lo = -Infinity,
    hi = Infinity;
  for (const c of targets) {
    const [a, b] = trimLimits(tl, c, edge, fps, media, ripple);
    lo = Math.max(lo, a);
    hi = Math.min(hi, b);
  }
  const d = Math.max(lo, Math.min(hi, delta));
  if (!d) return tl;
  let clips = { ...tl.clips };
  const ex = new Set(targets.map((c) => c.id));
  if (ripple) {
    if (edge === 'right') {
      const editPoint = Math.min(...targets.map(clipEnd));
      clips = rippleShift(clips, tl, editPoint, d, ex);
      for (const c of targets) clips[c.id] = applyTrim(c, 'right', d, fps);
    } else {
      // linke Kante ripple: Clip bleibt am Platz, Länge ändert sich, Rest verschiebt sich
      const editPoint = Math.min(...targets.map((c) => c.start));
      clips = rippleShift(clips, tl, editPoint + 1, -d, ex);
      for (const c of targets) {
        const t = applyTrim(c, 'left', d, fps);
        clips[c.id] = { ...t, start: c.start };
      }
    }
  } else {
    for (const c of targets) clips[c.id] = applyTrim(c, edge, d, fps);
  }
  return { ...tl, clips };
}

/** Roll Edit: verschiebt den Schnittpunkt zwischen zwei benachbarten Clips */
export function rollEdit(tl: Timeline, leftId: ID, rightId: ID, delta: number, fps: number, media: MediaLookup): Timeline {
  const a = tl.clips[leftId],
    b = tl.clips[rightId];
  if (!a || !b) return tl;
  const lo = Math.max(-(a.duration - 1), -handleFrames(b, 'left', fps, media));
  const hi = Math.min(b.duration - 1, handleFrames(a, 'right', fps, media));
  const d = Math.max(lo, Math.min(hi, delta));
  if (!d) return tl;
  return { ...tl, clips: { ...tl.clips, [a.id]: applyTrim(a, 'right', d, fps), [b.id]: applyTrim(b, 'left', d, fps) } };
}

/** Slip: verschiebt den Quellausschnitt, Position und Länge bleiben */
export function slipClip(tl: Timeline, id: ID, delta: number, fps: number, media: MediaLookup): Timeline {
  const c = tl.clips[id];
  if (!c || c.kind !== 'media' || c.freeze) return tl;
  // delta > 0: späteres Quellmaterial
  const maxFwd = handleFrames(c, c.reverse ? 'left' : 'right', fps, media);
  const maxBack = handleFrames(c, c.reverse ? 'right' : 'left', fps, media);
  const d = Math.max(-maxBack, Math.min(maxFwd, delta));
  if (!d) return tl;
  const nc = { ...c, sourceIn: c.sourceIn + (d * c.speed) / fps };
  return { ...tl, clips: { ...tl.clips, [id]: nc } };
}

/** Slide: verschiebt den Clip zwischen seinen Nachbarn, die Nachbarn werden angepasst */
export function slideClip(tl: Timeline, id: ID, delta: number, fps: number, media: MediaLookup): Timeline {
  const c = tl.clips[id];
  if (!c) return tl;
  const others = sortedTrackClips(tl, c.trackId, new Set([id]));
  const prev = others.filter((o) => clipEnd(o) === c.start).pop();
  const next = others.find((o) => o.start === clipEnd(c));
  let lo = -c.start,
    hi = Infinity;
  if (prev) {
    lo = Math.max(lo, -(prev.duration - 1));
    hi = Math.min(hi, handleFrames(prev, 'right', fps, media));
  } else {
    const before = others.filter((o) => clipEnd(o) <= c.start).reduce((m, o) => Math.max(m, clipEnd(o)), 0);
    lo = Math.max(lo, before - c.start);
  }
  if (next) {
    hi = Math.min(hi, next.duration - 1);
    lo = Math.max(lo, -handleFrames(next, 'left', fps, media));
  } else {
    const after = others.filter((o) => o.start >= clipEnd(c)).reduce((m, o) => Math.min(m, o.start), Infinity);
    hi = Math.min(hi, after - clipEnd(c));
  }
  const d = Math.max(lo, Math.min(hi, delta));
  if (!d) return tl;
  const clips = { ...tl.clips, [id]: { ...c, start: c.start + d } };
  if (prev) clips[prev.id] = applyTrim(prev, 'right', d, fps);
  if (next) clips[next.id] = applyTrim(next, 'left', d, fps);
  return { ...tl, clips };
}

/** Schneidet am Frame. Ohne ids: alle Clips auf entsperrten Spuren */
export function bladeAt(tl: Timeline, frame: number, fps: number, ids?: ID[]): { tl: Timeline; created: ID[] } {
  const locked = lockedTrackIds(tl);
  const cand = ids ? ids.map((i) => tl.clips[i]).filter(Boolean) : Object.values(tl.clips);
  let clips = tl.clips;
  const created: ID[] = [];
  for (const c of cand) {
    if (locked.has(c.trackId)) continue;
    const parts = splitClip(c, frame, fps);
    if (!parts) continue;
    if (clips === tl.clips) clips = { ...tl.clips };
    clips[parts[0].id] = parts[0];
    clips[parts[1].id] = parts[1];
    created.push(parts[1].id);
  }
  if (clips === tl.clips) return { tl, created };
  // verknüpfte rechte Hälften bekommen gemeinsam eine neue linkId
  const newLinks = new Map<ID, ID>();
  for (const id of created) {
    const c = clips[id];
    if (c.linkId) {
      if (!newLinks.has(c.linkId)) newLinks.set(c.linkId, uid('l'));
      clips[id] = { ...c, linkId: newLinks.get(c.linkId)! };
    }
  }
  return { tl: { ...tl, clips }, created };
}

/** Löscht Clips; mit ripple werden entstehende Lücken pro Spur geschlossen */
export function deleteClips(tl: Timeline, ids: ID[], ripple: boolean): Timeline {
  const locked = lockedTrackIds(tl);
  const del = ids.map((id) => tl.clips[id]).filter((c) => c && !locked.has(c.trackId));
  if (!del.length) return tl;
  let clips = { ...tl.clips };
  for (const c of del) delete clips[c.id];
  if (ripple) {
    // Pro Spur: Lücken schließen, von hinten nach vorn
    const byTrack = new Map<ID, Clip[]>();
    for (const c of del) byTrack.set(c.trackId, [...(byTrack.get(c.trackId) ?? []), c]);
    // Gelöschte Bereiche zusammenfassen und auf den betroffenen Spuren schließen
    const ranges = del.map((c) => [c.start, clipEnd(c)] as const).sort((a, b) => a[0] - b[0]);
    const merged: [number, number][] = [];
    for (const [s, e] of ranges) {
      const last = merged[merged.length - 1];
      if (last && s <= last[1]) last[1] = Math.max(last[1], e);
      else merged.push([s, e]);
    }
    const affectedTracks = new Set(byTrack.keys());
    for (const [s, e] of merged.reverse()) {
      clips = rippleShift(clips, tl, e, -(e - s), new Set(), affectedTracks);
    }
  }
  return { ...tl, clips };
}

/** Lücke am Frame auf einer Spur schließen (Ripple Delete einer Lücke) */
export function closeGapAt(tl: Timeline, trackId: ID, frame: number): Timeline {
  const list = sortedTrackClips(tl, trackId);
  let prevEnd = 0;
  for (const c of list) {
    if (c.start > frame && prevEnd <= frame) {
      const gap = c.start - prevEnd;
      return { ...tl, clips: rippleShift(tl.clips, tl, c.start, -gap, new Set()) };
    }
    prevEnd = Math.max(prevEnd, clipEnd(c));
  }
  return tl;
}

export function linkClips(tl: Timeline, ids: ID[]): Timeline {
  const linkId = uid('l');
  const clips = { ...tl.clips };
  for (const id of ids) if (clips[id]) clips[id] = { ...clips[id], linkId };
  return { ...tl, clips };
}

export function unlinkClips(tl: Timeline, ids: ID[]): Timeline {
  const clips = { ...tl.clips };
  for (const id of ids) if (clips[id]) clips[id] = { ...clips[id], linkId: null };
  return { ...tl, clips };
}

export function groupClips(tl: Timeline, ids: ID[], group: boolean): Timeline {
  const groupId = group ? uid('g') : null;
  const clips = { ...tl.clips };
  for (const id of ids) if (clips[id]) clips[id] = { ...clips[id], groupId };
  return { ...tl, clips };
}

/** Ändert die Geschwindigkeit; die Clip-Länge passt sich an (wie "Change Clip Speed") */
export function setClipSpeed(tl: Timeline, id: ID, speed: number, fps: number, media: MediaLookup, ripple: boolean): Timeline {
  const c = tl.clips[id];
  if (!c || speed <= 0) return tl;
  const span = sourceSpan(c, fps);
  let newDur = Math.max(1, Math.round((span * fps) / speed));
  const limit = mediaLimit(c, media);
  if (isFinite(limit)) newDur = Math.min(newDur, Math.floor(((limit - c.sourceIn) * fps) / speed));
  const nc = { ...c, speed, duration: Math.max(1, newDur) };
  let clips = { ...tl.clips };
  const delta = nc.duration - c.duration;
  if (ripple && delta) clips = rippleShift(clips, tl, clipEnd(c), delta, new Set([id]));
  else if (delta > 0) clips = clearRange(clips, c.trackId, clipEnd(c), clipEnd(nc), new Set([id]), fps);
  clips[id] = nc;
  return { ...tl, clips };
}

/** Snap: nächster Snap-Punkt innerhalb threshold (in Frames) */
export function findSnap(points: number[], candidates: number[], threshold: number): { delta: number; at: number } | null {
  let best: { delta: number; at: number } | null = null;
  for (const c of candidates) {
    // binäre Suche nach nächstem Punkt
    let lo = 0,
      hi = points.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (points[mid] < c) lo = mid + 1;
      else hi = mid;
    }
    for (const i of [lo - 1, lo]) {
      if (i < 0 || i >= points.length) continue;
      const d = points[i] - c;
      if (Math.abs(d) <= threshold && (!best || Math.abs(d) < Math.abs(best.delta))) best = { delta: d, at: points[i] };
    }
  }
  return best;
}

export function snapPoints(tl: Timeline, exclude: Set<ID>, extra: number[]): number[] {
  const pts = new Set<number>(extra);
  pts.add(0);
  for (const id in tl.clips) {
    if (exclude.has(id)) continue;
    const c = tl.clips[id];
    pts.add(c.start);
    pts.add(clipEnd(c));
  }
  for (const m of tl.markers) pts.add(m.frame);
  if (tl.inPoint != null) pts.add(tl.inPoint);
  if (tl.outPoint != null) pts.add(tl.outPoint);
  return [...pts].sort((a, b) => a - b);
}

/** Clips, die zu einem Zeitpunkt (Frame) auf einer Spur aktiv sind */
export function clipAt(tl: Timeline, trackId: ID, frame: number): Clip | undefined {
  for (const id in tl.clips) {
    const c = tl.clips[id];
    if (c.trackId === trackId && frame >= c.start && frame < clipEnd(c)) return c;
  }
  return undefined;
}

/** Nächster Schnittpunkt (Clipgrenze) vor/nach einem Frame */
export function nextEditPoint(tl: Timeline, frame: number, dir: 1 | -1): number | null {
  let best: number | null = null;
  for (const id in tl.clips) {
    const c = tl.clips[id];
    for (const p of [c.start, clipEnd(c)]) {
      if (dir > 0 ? p > frame : p < frame) {
        if (best === null || (dir > 0 ? p < best : p > best)) best = p;
      }
    }
  }
  return best;
}

/** Haupt-Timeline eines Projekts (wird exportiert) */
export function mainTimelineId(p: Project): ID {
  return p.mainTimelineId && p.timelines[p.mainTimelineId] ? p.mainTimelineId : p.activeTimelineId;
}

/** Alle in einer Timeline (inkl. verschachtelter Sequenzen) benutzten Medien */
export function collectMediaIds(p: Project, tlId: ID, out = new Set<ID>(), seen = new Set<ID>()): Set<ID> {
  const tl = p.timelines[tlId];
  if (!tl || seen.has(tlId)) return out;
  seen.add(tlId);
  for (const id in tl.clips) {
    const c = tl.clips[id];
    if (c.mediaId) out.add(c.mediaId);
    if (c.matte?.enabled) out.add(c.matte.mediaId);
    if (c.kind === 'compound' && c.timelineId) collectMediaIds(p, c.timelineId, out, seen);
  }
  return out;
}

// ------------------------------------------------------------------ Neue Spuren und freie Plätze

/** Neue Spur anhängen: Video oben (über allen Videospuren), Audio unten */
export function appendTrack(tl: Timeline, kind: Track['kind']): [Timeline, ID] {
  const nt = makeTrack(kind, tracksOfKind(tl, kind).length + 1);
  const tracks = kind === 'video' ? [...tl.tracks.filter((x) => x.kind === 'video'), nt, ...tl.tracks.filter((x) => x.kind === 'audio')] : [...tl.tracks, nt];
  return [{ ...tl, tracks }, nt.id];
}

/** Liegt auf der Spur etwas im Bereich [start, end)? */
function occupied(tl: Timeline, trackId: ID, start: number, end: number) {
  for (const id in tl.clips) {
    const c = tl.clips[id];
    if (c.trackId === trackId && c.start < end && clipEnd(c) > start) return true;
  }
  return false;
}

/**
 * Neue Clips so verteilen, dass nichts überschrieben wird: Jede Spurart wird als Block
 * verschoben (Video nach oben, Audio nach unten), bis alle Clips freie Spuren finden;
 * fehlen Spuren, werden neue angelegt. Untertitelspuren nehmen nur Untertitel auf.
 */
export function placeWithoutOverwrite(tl: Timeline, clips: Clip[]): { tl: Timeline; clips: Clip[] } {
  const out = clips.map((c) => ({ ...c }));
  let res = tl;
  for (const kind of ['video', 'audio'] as const) {
    const isSub = (id: ID) => !!res.tracks.find((t) => t.id === id)?.subtitle;
    const usable = () => tracksOfKind(res, kind).filter((t) => !t.subtitle);
    const mine = out.filter((c) => res.tracks.find((t) => t.id === c.trackId)?.kind === kind && !isSub(c.trackId));
    if (!mine.length) continue;
    const list0 = usable();
    const srcIdx = mine.map((c) => Math.max(0, list0.findIndex((t) => t.id === c.trackId)));
    const fits = (off: number) => {
      const list = usable();
      return mine.every((c, i) => {
        const tr = list[srcIdx[i] + off];
        if (!tr) return true; // wird neu angelegt
        if (tr.locked) return false;
        if (occupied(res, tr.id, c.start, clipEnd(c))) return false;
        // auch nicht mit anderen neuen Clips auf derselben Spur kollidieren
        return !mine.some((o, j) => j !== i && srcIdx[j] + off === srcIdx[i] + off && o.start < clipEnd(c) && clipEnd(o) > c.start && j < i);
      });
    };
    let off = 0;
    while (!fits(off)) off++;
    const need = Math.max(...srcIdx) + off + 1;
    while (usable().length < need) [res] = appendTrack(res, kind);
    const list = usable();
    mine.forEach((c, i) => (c.trackId = list[srcIdx[i] + off].id));
  }
  return { tl: res, clips: out };
}
