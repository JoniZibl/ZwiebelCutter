/**
 * Inhalte-Bibliothek: Musik, Soundeffekte und Sticker zum direkten Einfügen.
 * Alles wird lokal erzeugt (Synthesizer bzw. Vektorgrafik) und ist frei
 * verwendbar – auch kommerziell, ohne Namensnennung (CC0).
 */
import { clipEnd, timelineDuration, tracksOfKind } from '../core/timelineOps';
import { t } from '../i18n';
import * as A from '../state/actions';
import { playback } from '../state/playbackStore';
import { getProject, getTimeline } from '../state/projectStore';
import { toast } from '../state/toastStore';
import { useUiStore } from '../state/uiStore';
import { renderSfx, renderSong, SFX_LENGTH, songLength, toWav, type SfxId, type SongSpec } from './synth';
import { STICKERS, stickerPng } from './stickers';

export type LibKind = 'music' | 'sfx' | 'sticker';

export interface LibItem {
  id: string;
  kind: LibKind;
  name: { de: string; en: string };
  mood?: { de: string; en: string };
  /** Länge in Sekunden (Audio) */
  seconds?: number;
}

// ───────────── Musik

const C = [60, 64, 67],
  G = [59, 62, 67],
  Am = [60, 64, 69],
  F = [60, 65, 69];

const SONG_DEFS: { id: string; name: LibItem['name']; mood: LibItem['mood']; spec: SongSpec }[] = [
  {
    id: 'm-sommer',
    name: { de: 'Sommerlaune', en: 'Summer Mood' },
    mood: { de: 'fröhlich · Pop · 116 BPM', en: 'happy · pop · 116 BPM' },
    spec: { bpm: 116, chords: [C, G, Am, F], bass: [48, 43, 45, 41], drums: 'pop', chordStyle: 'pluck', bassStyle: 'eighth', lead: 'bells', seed: 1, bars: 16 },
  },
  {
    id: 'm-nacht',
    name: { de: 'Nachtfahrt', en: 'Night Drive' },
    mood: { de: 'entspannt · Lo-Fi · 80 BPM', en: 'chill · lo-fi · 80 BPM' },
    spec: { bpm: 80, chords: [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]], bass: [53, 52, 50, 48], drums: 'boombap', chordStyle: 'epiano', bassStyle: 'root', swing: 0.3, vinyl: true, seed: 2, bars: 16 },
  },
  {
    id: 'm-glanz',
    name: { de: 'Glanzlicht', en: 'Highlight' },
    mood: { de: 'energisch · Dance · 124 BPM', en: 'energetic · dance · 124 BPM' },
    spec: { bpm: 124, chords: [Am, F, C, G], bass: [57, 53, 60, 55], drums: 'four', chordStyle: 'stab', bassStyle: 'pulse', lead: 'arp', seed: 3, bars: 16 },
  },
  {
    id: 'm-aufbruch',
    name: { de: 'Aufbruch', en: 'New Start' },
    mood: { de: 'zuversichtlich · Werbung · 108 BPM', en: 'hopeful · corporate · 108 BPM' },
    spec: { bpm: 108, chords: [C, [57, 60, 64], [53, 57, 60, 65], G], bass: [48, 45, 41, 43], drums: 'soft', chordStyle: 'arp', bassStyle: 'root', seed: 4, bars: 16 },
  },
  {
    id: 'm-strasse',
    name: { de: 'Straßenzug', en: 'Block' },
    mood: { de: 'cool · Hip-Hop · 75 BPM', en: 'cool · hip-hop · 75 BPM' },
    spec: { bpm: 75, chords: [[57, 60, 64], [53, 57, 60], [55, 60, 64], [55, 59, 62]], bass: [57, 53, 60, 55], drums: 'trap', chordStyle: 'pad', bassStyle: 'sub', lead: 'bells', seed: 5, bars: 12 },
  },
  {
    id: 'm-weit',
    name: { de: 'Weitblick', en: 'Wide View' },
    mood: { de: 'episch · Film · 70 BPM', en: 'epic · cinematic · 70 BPM' },
    spec: { bpm: 70, chords: [[57, 60, 64], [53, 57, 60], [55, 60, 64], [55, 59, 62]], bass: [45, 41, 48, 43], drums: 'soft', chordStyle: 'pad', bassStyle: 'root', lead: 'bells', seed: 6, bars: 12 },
  },
  {
    id: 'm-sonntag',
    name: { de: 'Sonntag', en: 'Sunday' },
    mood: { de: 'leicht · Akustik-Gefühl · 96 BPM', en: 'light · acoustic feel · 96 BPM' },
    spec: { bpm: 96, chords: [[55, 59, 62], [57, 62, 66], [55, 59, 64], [55, 60, 64]], bass: [43, 50, 52, 48], drums: 'soft', chordStyle: 'arp', bassStyle: 'root', seed: 7, bars: 16 },
  },
  {
    id: 'm-stille',
    name: { de: 'Stille Stunde', en: 'Quiet Hour' },
    mood: { de: 'ruhig · Ambient · ohne Schlagzeug', en: 'calm · ambient · no drums' },
    spec: { bpm: 60, chords: [[50, 54, 57, 61], [47, 50, 54, 57], [43, 47, 50, 54], [45, 49, 52, 57]], bass: [38, 35, 43, 45], drums: 'none', chordStyle: 'pad', bassStyle: 'none', lead: 'bells', seed: 8, bars: 8 },
  },
];

export const SONGS: (LibItem & { spec: SongSpec })[] = SONG_DEFS.map((s) => ({ ...s, kind: 'music' as const, seconds: songLength(s.spec) }));

// ───────────── Soundeffekte

const SFX_NAMES: Record<SfxId, [string, string]> = {
  whoosh: ['Wusch', 'Whoosh'],
  swoosh: ['Wisch (kurz)', 'Swoosh (short)'],
  pop: ['Plopp', 'Pop'],
  click: ['Klick', 'Click'],
  ding: ['Ding', 'Ding'],
  notify: ['Benachrichtigung', 'Notification'],
  impact: ['Einschlag', 'Impact'],
  riser: ['Spannungsaufbau', 'Riser'],
  downer: ['Absacken', 'Downlifter'],
  glitch: ['Glitch', 'Glitch'],
  shutter: ['Kamera-Auslöser', 'Camera shutter'],
  typing: ['Tippen', 'Typing'],
  success: ['Erfolg', 'Success'],
  fail: ['Daneben', 'Fail'],
  coin: ['Münze', 'Coin'],
  boing: ['Boing', 'Boing'],
};

export const SFX: (LibItem & { sfx: SfxId })[] = (Object.keys(SFX_NAMES) as SfxId[]).map((k) => ({
  id: `s-${k}`,
  kind: 'sfx',
  sfx: k,
  name: { de: SFX_NAMES[k][0], en: SFX_NAMES[k][1] },
  seconds: SFX_LENGTH[k],
}));

export const STICKER_ITEMS: LibItem[] = STICKERS.map((s) => ({ id: `k-${s.id}`, kind: 'sticker', name: s.name }));

// ───────────── Erzeugen, Vorhören, Einfügen

const audioCache = new Map<string, Promise<AudioBuffer>>();

// Erzeugte Klänge bleiben im Browser-Cache des Geräts – so wird jedes Stück
// nur einmal berechnet. Bei Änderungen am Klang die Version erhöhen.
const DISK_CACHE = 'zc-library-v1';

async function fromDisk(id: string): Promise<AudioBuffer | null> {
  try {
    if (typeof caches === 'undefined') return null;
    const res = await (await caches.open(DISK_CACHE)).match(`/zc-library/${id}.wav`);
    if (!res) return null;
    const ctx = new OfflineAudioContext(2, 1, 44100);
    return await ctx.decodeAudioData(await res.arrayBuffer());
  } catch {
    return null;
  }
}

function toDisk(id: string, buf: AudioBuffer) {
  if (typeof caches === 'undefined') return;
  void caches
    .open(DISK_CACHE)
    .then((c) => c.put(`/zc-library/${id}.wav`, new Response(toWav(buf), { headers: { 'content-type': 'audio/wav' } })))
    .catch(() => undefined);
}

export function renderAudio(id: string): Promise<AudioBuffer> {
  let p = audioCache.get(id);
  if (!p) {
    const song = SONGS.find((s) => s.id === id);
    const sfx = SFX.find((s) => s.id === id);
    p = (async () => {
      const cached = await fromDisk(id);
      if (cached) {
        renderedIds.add(id);
        return cached;
      }
      const buf = song ? await renderSong(song.spec) : sfx ? await renderSfx(sfx.sfx) : null;
      if (!buf) throw new Error(`unbekannt: ${id}`);
      toDisk(id, buf);
      renderedIds.add(id);
      return buf;
    })();
    p.catch(() => audioCache.delete(id));
    audioCache.set(id, p);
  }
  return p;
}

/** true, wenn der Klang schon fertig im Speicher liegt (für die Anzeige) */
export function isRendered(id: string) {
  return renderedIds.has(id);
}
const renderedIds = new Set<string>();

let previewCtx: AudioContext | null = null;
let previewSrc: AudioBufferSourceNode | null = null;

/** Spielt eine Vorschau ab; liefert eine Funktion zum Anhalten */
export async function preview(id: string, onEnd?: () => void): Promise<() => void> {
  stopPreview();
  const buf = await renderAudio(id);
  previewCtx ??= new AudioContext();
  await previewCtx.resume();
  const src = previewCtx.createBufferSource();
  src.buffer = buf;
  src.connect(previewCtx.destination);
  src.onended = () => {
    if (previewSrc === src) previewSrc = null;
    onEnd?.();
  };
  src.start();
  previewSrc = src;
  return stopPreview;
}

export function stopPreview() {
  try {
    previewSrc?.stop();
  } catch {
    /* schon beendet */
  }
  previewSrc = null;
}

const lang = () => useUiStore.getState().lang;
const label = (it: LibItem) => it.name[lang()] ?? it.name.de;

/** Erzeugt die Datei zu einem Bibliothekseintrag */
export async function libraryFile(it: LibItem): Promise<File> {
  const base = label(it).replace(/[^\p{L}\p{N} ()_-]+/gu, '').trim();
  if (it.kind === 'sticker') {
    const st = STICKERS.find((s) => `k-${s.id}` === it.id)!;
    return new File([await stickerPng(st)], `${base} (Sticker).png`, { type: 'image/png' });
  }
  return new File([toWav(await renderAudio(it.id))], `${base} (ZwiebelCutter).wav`, { type: 'audio/wav' });
}

const fps = () => getProject().settings.fps;

/** Erste Spur der Art, die im Bereich frei ist (sonst eine neue) */
function freeTrack(kind: 'video' | 'audio', start: number, len: number, from = 0) {
  const tl = getTimeline();
  const tracks = tracksOfKind(tl, kind);
  for (let i = from; i < tracks.length; i++) if (!Object.values(tl.clips).some((c) => c.trackId === tracks[i].id && c.start < start + len && clipEnd(c) > start)) return i;
  return Math.max(from, tracks.length);
}

/**
 * Fügt einen Eintrag ein: Musik ab Anfang (oder Abspielkopf) auf eine freie
 * Tonspur, Effekte am Abspielkopf, Sticker am Abspielkopf über dem Bild.
 */
export async function addLibraryItem(it: LibItem): Promise<boolean> {
  try {
    const file = await libraryFile(it);
    const [m] = await A.importFiles([{ file }], null);
    if (!m) return false;
    const len = Math.max(1, Math.round((it.kind === 'sticker' ? 3 : m.duration) * fps()));
    const head = Math.round(playback().frame);
    const tlEmpty = Object.keys(getTimeline().clips).length === 0;
    if (it.kind === 'music') {
      const start = tlEmpty || head >= timelineDuration(getTimeline()) ? 0 : head;
      A.insertMedia([m.id], start, { audioIndex: freeTrack('audio', start, len) });
    } else if (it.kind === 'sfx') {
      A.insertMedia([m.id], head, { audioIndex: freeTrack('audio', head, len) });
    } else {
      A.insertMedia([m.id], head, { videoIndex: tlEmpty ? 0 : freeTrack('video', head, len, 1) });
      // Sticker kommen nicht bildfüllend, sondern handlich groß ins Bild
      const ids = Object.values(getTimeline().clips).filter((c) => c.mediaId === m.id).map((c) => c.id);
      if (ids.length) A.updateClips(ids, t('undo.addClip'), (c) => ({ ...c, props: { ...c.props, scaleX: 0.42, scaleY: 0.42 } }), true);
    }
    toast(t('lib.added', { name: label(it) }));
    return true;
  } catch (e) {
    toast((e as Error).message, 'error');
    return false;
  }
}
