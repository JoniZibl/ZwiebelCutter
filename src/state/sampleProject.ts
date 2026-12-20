/**
 * Beispielprojekt für den ersten Start: ein fertiges, kurzes Video zum
 * Ausprobieren – vier auf dem Gerät gezeichnete Landschaften mit sanften
 * Kamerafahrten, Überblendungen, Titeln und Musik aus der Bibliothek.
 * Alles ist normales Material und lässt sich frei schneiden und ändern.
 */
import { DEFAULT_TEXT, makeClip } from '../core/defaults';
import type { Clip, Keyframe } from '../core/types';
import { t, type TKey } from '../i18n';
import { SCENES, sceneImage } from '../library/scenes';
import { newProject, saveToIdb } from '../project/persistence';
import { engine } from '../engine/playbackEngine';
import { ensureTrack, formatChoice, importFiles } from './actions';
import { getProject, useProjectStore } from './projectStore';
import { toast } from './toastStore';

const SCENE_SEC = 3.5;
const FADE_SEC = 0.6;

const kf = (frame: number, value: number): Keyframe => ({ frame, value, easing: 'easeInOut' });

let running: Promise<void> | null = null;

/** Legt das Beispielprojekt an und öffnet es. Musik kommt im Hintergrund dazu. */
export function openSampleProject(): Promise<void> {
  running ??= build().finally(() => (running = null));
  return running;
}

async function build() {
  const W = 1920;
  const H = 1080;
  await newProject(t('sample.name'), { width: W, height: H });
  formatChoice.projectId = getProject().id;
  const fps = getProject().settings.fps;

  const files = await Promise.all(SCENES.map(async (id) => new File([await sceneImage(id, W, H)], `${t(`sample.${id}` as TKey)}.png`, { type: 'image/png' })));
  const imported = await importFiles(files.map((file) => ({ file })), null);
  // Import läuft parallel – Reihenfolge der Szenen wiederherstellen
  const media = files.map((f) => imported.find((m) => m.name === f.name)).filter((m) => !!m);
  if (media.length < SCENES.length) throw new Error(t('sample.failed'));

  const len = Math.round(SCENE_SEC * fps);
  const fade = Math.round(FADE_SEC * fps);
  const total = len * media.length;

  useProjectStore.getState().commitTimeline(t('sample.name'), (tl0) => {
    let tl = tl0;
    let v1: string, v2: string;
    [tl, v1] = ensureTrack(tl, 'video', 0);
    [tl, v2] = ensureTrack(tl, 'video', 1);
    const clips: Clip[] = [];
    media.forEach((m, i) => {
      // abwechselnd hinein- und herauszoomen, leicht seitlich wandern
      const zoomIn = i % 2 === 0;
      const s0 = zoomIn ? 1.02 : 1.14;
      const s1 = zoomIn ? 1.14 : 1.02;
      const dx = (i % 3 === 1 ? -1 : 1) * W * 0.025;
      const c = makeClip({ trackId: v1, mediaId: m.id, name: m.name.replace(/\.png$/, ''), start: i * len, duration: len });
      clips.push({
        ...c,
        transitionIn: i > 0 ? { type: 'dissolve', duration: fade } : null,
        transitionOut: i === media.length - 1 ? { type: 'fadeBlack', duration: fade } : null,
        keyframes: {
          scaleX: [kf(0, s0), kf(len - 1, s1)],
          scaleY: [kf(0, s0), kf(len - 1, s1)],
          x: [kf(0, -dx), kf(len - 1, dx)],
        },
      });
    });

    const text = (start: number, duration: number, value: string, extra: Partial<Clip>, style: Partial<typeof DEFAULT_TEXT>): Clip => {
      const c = makeClip({ trackId: v2, kind: 'text', name: value.split('\n')[0], start, duration });
      return { ...c, ...extra, text: { ...DEFAULT_TEXT, text: value, fontWeight: 800, shadowBlur: 24, shadowColor: 'rgba(0,0,0,0.45)', ...style } };
    };
    // Titel
    clips.push(
      text(Math.round(0.3 * fps), Math.round(2.9 * fps), t('sample.title'), { anim: { in: 'words', out: 'fade', inDur: 18, outDur: 10 } }, { fontSize: 128, lineHeight: 1.15, secondaryScale: 0.42, secondaryColor: '#ffe3f0' }),
    );
    // Hinweis zum Ausprobieren
    clips.push(
      text(
        len + Math.round(0.4 * fps),
        len * 2 - Math.round(0.8 * fps),
        t('sample.tip'),
        { anim: { in: 'slideUp', out: 'fade', inDur: 12, outDur: 10 }, props: { ...makeClip({ trackId: v2, start: 0, duration: 1 }).props, y: Math.round(H * 0.34) } },
        { fontSize: 54, fontWeight: 700, background: '#000000a0', backgroundPadding: 26, backgroundRadius: 18, shadowBlur: 0 },
      ),
    );
    // Schluss
    clips.push(text(len * 3 + Math.round(0.5 * fps), len - Math.round(0.9 * fps), t('sample.end'), { anim: { in: 'pop', out: 'fade', inDur: 12, outDur: 8 } }, { fontSize: 150, color: '#ffffff' }));

    const all = { ...tl.clips };
    for (const c of clips) all[c.id] = c;
    return { ...tl, clips: all };
  });
  // Anlegen soll nicht als Rückgängig-Schritt erscheinen
  useProjectStore.setState({ past: [], future: [] });
  // Abspielkopf dorthin, wo der Titel schon zu sehen ist
  engine.seek(Math.round(1.6 * fps));
  await saveToIdb({ thumb: true }).catch(() => {});
  void addMusic(total);
}

/** Musik aus der Bibliothek (wird beim ersten Mal auf dem Gerät erzeugt) */
async function addMusic(frames: number) {
  const id = getProject().id;
  try {
    const { SONGS, libraryFile } = await import('../library/catalog');
    const song = SONGS.find((s) => s.id === 'm-sommer') ?? SONGS[0];
    const file = await libraryFile(song);
    if (getProject().id !== id) return;
    const [m] = await importFiles([{ file }], null);
    if (!m || getProject().id !== id) return;
    const fps = getProject().settings.fps;
    useProjectStore.getState().commitTimeline(t('sample.name'), (tl0) => {
      const [tl, a1] = ensureTrack(tl0, 'audio', 0);
      const c = makeClip({ trackId: a1, mediaId: m.id, name: m.name.replace(/\.wav$/, ''), start: 0, duration: Math.min(frames, Math.floor(m.duration * fps)) });
      const clip: Clip = { ...c, fadeIn: Math.round(0.3 * fps), fadeOut: Math.round(1.2 * fps), props: { ...c.props, volume: 0.7 } };
      return { ...tl, clips: { ...tl.clips, [clip.id]: clip } };
    });
    useProjectStore.setState({ past: [], future: [] });
    await saveToIdb().catch(() => {});
  } catch (e) {
    toast((e as Error).message, 'error');
  }
}
