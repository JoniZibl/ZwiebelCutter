/** Lädt Bibliotheks- und eigene Schriften, sobald ein Text im Projekt sie verwendet, und zeichnet neu */
import { engine } from '../engine/playbackEngine';
import { clearTextCache } from '../engine/textRenderer';
import { playback } from '../state/playbackStore';
import { useProjectStore } from '../state/projectStore';
import { loadFontsFor, managedFont, projectFonts } from './fonts';
import { refreshUserFonts, useUserFonts } from './userFonts';

const done = new Set<string>();

function check() {
  const fams = [...projectFonts(useProjectStore.getState().project)].filter((f) => managedFont(f) && !done.has(f));
  if (!fams.length) return;
  fams.forEach((f) => done.add(f));
  void loadFontsFor(fams).then(() => {
    clearTextCache();
    engine.requestRender(playback().frame, true);
  });
}

export function startFontWatch() {
  void refreshUserFonts();
  check();
  useProjectStore.subscribe((s, prev) => {
    if (s.project !== prev.project) check();
  });
  // neue eigene Schriften (importiert, aus Paket oder Google Drive): fehlende erneut versuchen
  useUserFonts.subscribe((s, prev) => {
    if (s.list === prev.list) return;
    done.clear();
    check();
  });
}
