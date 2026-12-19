/**
 * Kleine Rückmeldungen, die sich gut anfühlen sollen: der Schnitt blitzt in
 * der Timeline auf, auf dem Handy gibt es einen kurzen Vibrationsimpuls.
 */
import { sound } from './sounds';

type CutListener = (frame: number) => void;
const cutListeners = new Set<CutListener>();

export function onCut(fn: CutListener) {
  cutListeners.add(fn);
  return () => cutListeners.delete(fn);
}

export function feelCut(frame: number) {
  cutListeners.forEach((fn) => fn(frame));
  haptic(12);
  sound.cut();
}

export function haptic(ms = 8) {
  try {
    if (matchMedia('(pointer: coarse)').matches) navigator.vibrate?.(ms);
  } catch {
    /* nicht verfügbar */
  }
}
