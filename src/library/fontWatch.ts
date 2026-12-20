/** Lädt Bibliotheksschriften, sobald ein Text im Projekt sie verwendet, und zeichnet neu */
import { engine } from '../engine/playbackEngine';
import { clearTextCache } from '../engine/textRenderer';
import { playback } from '../state/playbackStore';
import { useProjectStore } from '../state/projectStore';
import { libFontOf, loadFontsFor, projectFonts } from './fonts';

const done = new Set<string>();

function check() {
  const fams = [...projectFonts(useProjectStore.getState().project)].filter((f) => libFontOf(f) && !done.has(f));
  if (!fams.length) return;
  fams.forEach((f) => done.add(f));
  void loadFontsFor(fams).then(() => {
    clearTextCache();
    engine.requestRender(playback().frame, true);
  });
}

export function startFontWatch() {
  check();
  useProjectStore.subscribe((s, prev) => {
    if (s.project !== prev.project) check();
  });
}
