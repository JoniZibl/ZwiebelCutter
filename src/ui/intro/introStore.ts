/**
 * Einführung: Willkommen beim allerersten Öffnen und Rundgang durch den Editor.
 * Wer ZwiebelCutter schon vorher benutzt hat (gespeicherte Oberfläche), sieht
 * beides nicht ungefragt – der Rundgang lässt sich jederzeit über „Hilfe“ starten.
 */
import { create } from 'zustand';
import { safeStorage } from '../../platform/host';

interface Saved {
  welcome?: 1;
  tour?: 1;
}

function load(): Saved {
  try {
    const raw = safeStorage.get('zc.intro');
    if (raw) return JSON.parse(raw) as Saved;
    // Schon benutzt (Einstellungen gespeichert), aber vor dieser Version: nichts aufdrängen
    if (safeStorage.get('zc.ui')) return { welcome: 1, tour: 1 };
  } catch {
    /* ignorieren */
  }
  return {};
}

interface IntroState {
  /** Willkommen anzeigen */
  welcome: boolean;
  /** Rundgang läuft */
  tour: boolean;
  /** Rundgang wurde schon einmal gezeigt (oder bewusst übersprungen) */
  tourSeen: boolean;
}

const saved = load();

export const useIntroStore = create<IntroState>(() => ({
  welcome: !saved.welcome,
  tour: false,
  tourSeen: !!saved.tour,
}));

function persist() {
  const s = useIntroStore.getState();
  const o: Saved = {};
  if (!s.welcome) o.welcome = 1;
  if (s.tourSeen) o.tour = 1;
  safeStorage.set('zc.intro', JSON.stringify(o));
}

export function finishWelcome() {
  useIntroStore.setState({ welcome: false });
  persist();
}

export function startTour() {
  useIntroStore.setState({ tour: true, welcome: false });
}

export function endTour() {
  useIntroStore.setState({ tour: false, tourSeen: true });
  persist();
}

/** Einführung ganz überspringen (auch keinen Rundgang anbieten) */
export function skipIntro() {
  useIntroStore.setState({ welcome: false, tour: false, tourSeen: true });
  persist();
}
