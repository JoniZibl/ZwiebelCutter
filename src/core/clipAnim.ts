/**
 * Ein-/Ausblend-Animationen (rein rechnerisch, für Vorschau und Export gleich).
 * Liefert Zustandswerte, die auf die Clip-Eigenschaften angewendet werden,
 * sowie den sichtbaren Textanteil für Schreibmaschine / Wort für Wort.
 */
import type { ClipAnim, ClipAnimType, ClipProps } from './types';

export interface AnimState {
  opacity: number;
  dx: number;
  dy: number;
  scale: number;
  blur: number;
  /** sichtbarer Anteil des Textes 0..1 (1 = alles) */
  reveal: number;
  revealMode: 'chars' | 'words' | null;
}

export const ANIM_TYPES: ClipAnimType[] = ['none', 'fade', 'slideUp', 'slideDown', 'slideLeft', 'slideRight', 'pop', 'zoom', 'blur', 'typewriter', 'words'];
/** Animationen, die nur bei Texten Sinn ergeben */
export const TEXT_ONLY_ANIMS = new Set<ClipAnimType>(['typewriter', 'words']);

const easeOutCubic = (p: number) => 1 - Math.pow(1 - p, 3);
/** leichtes Überschwingen für "Pop" */
const easeOutBack = (p: number) => {
  const c1 = 1.70158,
    c3 = c1 + 1;
  return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
};

/**
 * Wirkung einer Animation mit Fortschritt p (0 = unsichtbar/Start, 1 = fertig).
 * Für Ausblendungen wird p rückwärts übergeben (1 → 0).
 */
function contribute(type: ClipAnimType, p: number, st: AnimState, W: number, H: number) {
  const e = easeOutCubic(p);
  const dist = Math.min(W, H) * 0.12;
  switch (type) {
    case 'fade':
      st.opacity *= e;
      break;
    case 'slideUp':
      st.dy += (1 - e) * dist;
      st.opacity *= Math.min(1, p * 2);
      break;
    case 'slideDown':
      st.dy -= (1 - e) * dist;
      st.opacity *= Math.min(1, p * 2);
      break;
    case 'slideLeft':
      st.dx += (1 - e) * dist;
      st.opacity *= Math.min(1, p * 2);
      break;
    case 'slideRight':
      st.dx -= (1 - e) * dist;
      st.opacity *= Math.min(1, p * 2);
      break;
    case 'pop':
      st.scale *= Math.max(0, easeOutBack(p));
      st.opacity *= Math.min(1, p * 3);
      break;
    case 'zoom':
      st.scale *= 1.6 - 0.6 * e;
      st.opacity *= e;
      break;
    case 'blur':
      st.blur += (1 - e) * 30;
      st.opacity *= Math.min(1, p * 1.5);
      break;
    case 'typewriter':
      st.reveal = Math.min(st.reveal, p);
      st.revealMode = 'chars';
      break;
    case 'words':
      st.reveal = Math.min(st.reveal, p);
      st.revealMode = 'words';
      break;
  }
}

/** Zustand für Frame `rel` (relativ zum Clipbeginn) eines Clips der Länge `duration` */
export function animStateAt(anim: ClipAnim | null | undefined, rel: number, duration: number, W: number, H: number): AnimState | null {
  if (!anim || (anim.in === 'none' && anim.out === 'none')) return null;
  const st: AnimState = { opacity: 1, dx: 0, dy: 0, scale: 1, blur: 0, reveal: 1, revealMode: null };
  // bei sehr kurzen Clips Ein- und Ausblendung anteilig kürzen
  let inD = anim.in === 'none' ? 0 : Math.max(1, anim.inDur);
  let outD = anim.out === 'none' ? 0 : Math.max(1, anim.outDur);
  if (inD + outD > duration && inD + outD > 0) {
    const k = duration / (inD + outD);
    inD *= k;
    outD *= k;
  }
  if (inD > 0 && rel < inD) contribute(anim.in, Math.max(0, rel / inD), st, W, H);
  // Ausblendung: der letzte Frame (rel = duration - 1) soll bereits ganz ausgeblendet sein
  const fromEnd = duration - 1 - rel;
  if (outD > 0 && fromEnd < outD) contribute(anim.out, Math.max(0, fromEnd / outD), st, W, H);
  return st;
}

/** Wendet den Animationszustand auf Clip-Eigenschaften an */
export function applyAnim(props: ClipProps, st: AnimState): ClipProps {
  return {
    ...props,
    x: props.x + st.dx,
    y: props.y + st.dy,
    scaleX: props.scaleX * st.scale,
    scaleY: props.scaleY * st.scale,
    opacity: props.opacity * st.opacity,
    blur: props.blur + st.blur,
  };
}

/**
 * Sichtbarer Text bei teilweiser Enthüllung: Anzahl sichtbarer Zeichen
 * (ohne Zeilenumbrüche). Bei "words" endet die Grenze immer an einem Wortende.
 */
export function revealCount(text: string, reveal: number, mode: 'chars' | 'words'): number {
  const chars = Array.from(text.replace(/\n/g, ''));
  if (reveal >= 1) return chars.length;
  if (reveal <= 0) return 0;
  if (mode === 'chars') return Math.floor(chars.length * reveal);
  // Wortenden als Anzahl Zeichen ohne Zeilenumbrüche (Umbrüche trennen Wörter)
  const ends: number[] = [];
  let count = 0,
    inWord = false;
  for (const ch of text) {
    const space = ch === '\n' || /\s/.test(ch);
    if (ch !== '\n') count++;
    if (!space) inWord = true;
    else if (inWord) {
      ends.push(ch === '\n' ? count : count - 1);
      inWord = false;
    }
  }
  if (inWord) ends.push(count);
  const n = Math.floor(ends.length * reveal);
  return n > 0 ? ends[n - 1] : 0;
}
