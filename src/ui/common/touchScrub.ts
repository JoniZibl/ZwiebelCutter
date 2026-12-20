/**
 * Touch-Bedienung für alle Regler: gedrückt halten (oder einfach seitlich
 * ziehen) und den Finger bewegen ändert den Wert relativ – kein Springen
 * beim Antippen, kein Zielen auf den kleinen Knopf. Wer den Finger beim
 * Ziehen vom Regler weg nach oben/unten bewegt, regelt feiner.
 *
 * Funktioniert für
 *  - ScrubNumber (registriert sich per registerScrub) und
 *  - jedes native <input type="range" class="zc-range"> ohne weitere
 *    Anpassung: bei grobem Zeiger bekommt es keine eigenen Touch-Ereignisse
 *    mehr (CSS), die Gesten hier setzen den Wert und lösen die normalen
 *    React-Ereignisse aus (pointerdown → input → pointerup).
 *
 * Senkrechte Wischbewegungen vor dem Aktivieren bleiben normales Scrollen.
 */
import { haptic } from '../feel';
import { openNumpad } from './Numpad';

export interface ScrubTarget {
  /** Hauptachse: x = waagerecht (Standard), y = senkrecht (Mixer-Fader) */
  axis?: 'x' | 'y';
  begin(): void;
  /** delta = aufsummierte Bewegung in px (fein-gewichtet); gibt den Anzeigetext zurück */
  move(delta: number): string;
  end(): void;
  tap?(): void;
}

const registry = new WeakMap<Element, () => ScrubTarget>();

/** Für Komponenten: liefert eine ref-Funktion, die das Element anmeldet */
export function registerScrub(el: Element | null, make: () => ScrubTarget) {
  if (el) registry.set(el, make);
}

const HOLD_MS = 230;
const SLOP = 8;

const coarse = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

function stepDigits(step: number) {
  if (!Number.isFinite(step) || step <= 0) return 2;
  const s = String(step);
  const i = s.indexOf('.');
  return i < 0 ? 0 : Math.min(4, s.length - i - 1);
}

/** Native Wertänderung, die React als onChange erkennt */
function setNativeValue(input: HTMLInputElement, v: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, v);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function rangeTarget(input: HTMLInputElement): ScrubTarget {
  const vert = input.classList.contains('zc-vert');
  const min = parseFloat(input.min || '0');
  const max = parseFloat(input.max || '100');
  const stepAttr = input.step === 'any' ? 0 : parseFloat(input.step || '1');
  const digits = stepDigits(stepAttr || 0.01);
  const r = input.getBoundingClientRect();
  // kleine Regler: der ganze Bereich braucht trotzdem genug Fingerweg
  const len = Math.max(180, vert ? r.height : r.width);
  let v0 = 0;
  const unit = input.dataset.zcUnit ?? '';
  const fmt = (v: number) => (input.dataset.zcFmt === 'none' ? '' : `${v.toFixed(digits)}${unit}`);
  return {
    axis: vert ? 'y' : 'x',
    begin() {
      v0 = parseFloat(input.value);
      input.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
    },
    move(delta) {
      let v = v0 + (delta / len) * (max - min);
      if (stepAttr > 0) v = Math.round((v - min) / stepAttr) * stepAttr + min;
      v = Math.max(min, Math.min(max, v));
      const s = stepAttr > 0 ? v.toFixed(digits) : String(v);
      if (s !== input.value) setNativeValue(input, s);
      return fmt(v);
    },
    end() {
      input.dispatchEvent(new Event('change', { bubbles: true }));
      input.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }));
    },
  };
}

/** Zahlenfelder (<input type="number">): ziehen ändert, Antippen öffnet das ZwiebelCutter-Zahlenfeld */
function numberTarget(input: HTMLInputElement): ScrubTarget {
  const step = input.step && input.step !== 'any' ? parseFloat(input.step) : 1;
  const min = input.min ? parseFloat(input.min) : -Infinity;
  const max = input.max ? parseFloat(input.max) : Infinity;
  const digits = stepDigits(step);
  let v0 = 0;
  const cl = (v: number) => Math.max(min, Math.min(max, v));
  return {
    begin() {
      v0 = parseFloat(input.value) || 0;
    },
    move(delta) {
      // leicht beschleunigt, damit auch große Werte (1920 px) schnell erreichbar sind
      const n = Math.sign(delta) * Math.pow(Math.abs(delta) / 5, 1.35);
      const v = cl(v0 + Math.round(n) * step);
      const s = v.toFixed(digits);
      if (delta !== 0 && s !== input.value) setNativeValue(input, s);
      return `${parseFloat(input.value || '0').toFixed(digits)}`;
    },
    end() {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    },
    tap() {
      const label = input.title || input.getAttribute('aria-label') || input.closest('label, [data-zc-row]')?.textContent?.trim() || undefined;
      openNumpad({
        label: label && label.length < 40 ? label : undefined,
        value: parseFloat(input.value) || 0,
        digits,
        min,
        max,
        step,
        onCommit: (v) => {
          setNativeValue(input, String(v));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        },
      });
    },
  };
}

/** Sucht einen Range-Regler am Berührpunkt (die Regler selbst sind bei Touch „durchlässig“) */
function findRange(target: Element, x: number, y: number): HTMLInputElement | null {
  if (target instanceof HTMLInputElement && target.classList.contains('zc-range')) return target;
  const scopes = [target, target.parentElement].filter(Boolean) as Element[];
  for (const scope of scopes) {
    for (const el of scope.querySelectorAll<HTMLInputElement>('input.zc-range')) {
      if (el.disabled) continue;
      const r = el.getBoundingClientRect();
      const pad = 14;
      if (x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad) return el;
    }
  }
  return null;
}

let bubble: HTMLDivElement | null = null;
function showBubble(anchor: Element, x: number, text: string) {
  if (!text) return hideBubble();
  if (!bubble) {
    bubble = document.createElement('div');
    bubble.className = 'zc-scrub-bubble';
    bubble.dataset.testid = 'scrub-bubble';
    document.body.appendChild(bubble);
  }
  bubble.textContent = text;
  const r = anchor.getBoundingClientRect();
  const w = bubble.offsetWidth || 80;
  const left = Math.max(8, Math.min(window.innerWidth - w - 8, x - w / 2));
  const top = r.top - 58 > 8 ? r.top - 58 : r.bottom + 12;
  bubble.style.transform = `translate(${left}px, ${top}px)`;
}
function hideBubble() {
  bubble?.remove();
  bubble = null;
}

let installed = false;

export function installTouchScrub() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('touchstart', onStart, { capture: true, passive: true });
}

function onStart(e: TouchEvent) {
  if (e.touches.length !== 1) return;
  const t0 = e.touches[0];
  const target = e.target as Element | null;
  if (!target || !(target instanceof Element)) return;

  let el: Element | null = target.closest('[data-zc-scrub]');
  let make = el ? registry.get(el) : undefined;
  if (!make && coarse()) {
    const range = findRange(target, t0.clientX, t0.clientY);
    if (range) {
      el = range;
      make = () => rangeTarget(range);
    } else if (target instanceof HTMLInputElement && target.type === 'number' && !target.disabled) {
      el = target;
      make = () => numberTarget(target);
    }
  }
  if (!el || !make) return;
  const anchor = el;
  const sc = make();
  const axis = sc.axis ?? 'x';
  const id = t0.identifier;
  const start = performance.now();
  let lastP = axis === 'x' ? t0.clientX : t0.clientY;
  let originS = axis === 'x' ? t0.clientY : t0.clientX;
  let acc = 0;
  let active = false;
  let moved = false;

  const activate = () => {
    if (active) return;
    active = true;
    haptic(8);
    anchor.classList.add('zc-scrubbing');
    sc.begin();
    showBubble(anchor, t0.clientX, sc.move(0));
  };
  const timer = window.setTimeout(activate, HOLD_MS);

  const find = (list: TouchList) => {
    for (let i = 0; i < list.length; i++) if (list[i].identifier === id) return list[i];
    return null;
  };

  const onMove = (ev: TouchEvent) => {
    const p = find(ev.changedTouches);
    if (!p) return;
    const P = axis === 'x' ? p.clientX : p.clientY;
    const S = axis === 'x' ? p.clientY : p.clientX;
    if (!active) {
      const dP = P - lastP;
      const dS = S - originS;
      if (Math.abs(dP) > SLOP || Math.abs(dS) > SLOP) moved = true;
      if (Math.abs(dP) > SLOP && Math.abs(dP) > Math.abs(dS) * 1.2) {
        window.clearTimeout(timer);
        activate();
        lastP = P;
        originS = S;
      } else if (Math.abs(dS) > SLOP) {
        // senkrecht gewischt → normales Scrollen
        cleanup();
        return;
      } else return;
    }
    if (ev.cancelable) ev.preventDefault();
    // Fein-Modus: je weiter der Finger quer zur Achse wandert, desto feiner
    const fine = 1 / (1 + Math.abs(S - originS) / 70);
    const dir = axis === 'y' ? -1 : 1;
    acc += (P - lastP) * fine * dir;
    lastP = P;
    showBubble(anchor, p.clientX, sc.move(acc));
  };

  const onEnd = (ev: TouchEvent) => {
    if (!find(ev.changedTouches)) return;
    const wasActive = active;
    cleanup();
    if (wasActive) {
      if (ev.cancelable) ev.preventDefault();
      sc.end();
    } else if (ev.type === 'touchend' && !moved && performance.now() - start < 600 && sc.tap) {
      if (ev.cancelable) ev.preventDefault(); // kein Klick/Fokus hinterher
      sc.tap();
    }
  };
  const noMenu = (ev: Event) => active && ev.preventDefault();

  function cleanup() {
    window.clearTimeout(timer);
    window.removeEventListener('touchmove', onMove);
    window.removeEventListener('touchend', onEnd);
    window.removeEventListener('touchcancel', onEnd);
    window.removeEventListener('contextmenu', noMenu, true);
    anchor.classList.remove('zc-scrubbing');
    hideBubble();
    active = false;
  }

  window.addEventListener('touchmove', onMove, { passive: false });
  window.addEventListener('touchend', onEnd, { passive: false });
  window.addEventListener('touchcancel', onEnd, { passive: false });
  window.addEventListener('contextmenu', noMenu, true);
}
