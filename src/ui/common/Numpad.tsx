/**
 * Eigenes Zahlenfeld für Touch-Geräte: Antippen eines Zahlenwerts öffnet
 * diese Tastatur statt der System-Tastatur – große Tasten, Plus/Minus-
 * Schritte und der Wertebereich direkt im Blick.
 */
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { t } from '../../i18n';
import { haptic } from '../feel';

export interface NumpadRequest {
  label?: string;
  /** angezeigter Wert (bereits skaliert) */
  value: number;
  digits: number;
  suffix?: string;
  /** Grenzen und Schrittweite in Anzeige-Einheiten */
  min?: number;
  max?: number;
  step?: number;
  onCommit: (v: number) => void;
}

const useNumpad = create<{ req: NumpadRequest | null }>(() => ({ req: null }));

export function openNumpad(req: NumpadRequest) {
  useNumpad.setState({ req });
}
export function closeNumpad() {
  useNumpad.setState({ req: null });
}

const fmt = (v: number, d: number) => v.toFixed(d).replace('.', ',');

export function NumpadHost() {
  const req = useNumpad((s) => s.req);
  return req ? <Pad key={`${req.label}-${req.value}`} req={req} /> : null;
}

function Pad({ req }: { req: NumpadRequest }) {
  const { digits, suffix = '', label } = req;
  const min = req.min ?? -Infinity;
  const max = req.max ?? Infinity;
  const [text, setText] = useState(fmt(req.value, digits));
  /** erster Tastendruck ersetzt den Wert (wie markierter Text) */
  const [fresh, setFresh] = useState(true);
  const num = parseFloat(text.replace(',', '.'));
  const valid = !Number.isNaN(num);
  const out = valid && (num < min || num > max);
  const step = req.step && req.step > 0 ? req.step : Math.pow(10, -digits);

  const press = (k: string) => {
    haptic(5);
    if (k === 'back') {
      setText((s) => (fresh ? '' : s.slice(0, -1)));
      setFresh(false);
      return;
    }
    if (k === 'clear') {
      setText('');
      setFresh(false);
      return;
    }
    if (k === 'neg') {
      setText((s) => (s.startsWith('-') ? s.slice(1) : `-${s}`));
      setFresh(false);
      return;
    }
    if (k === ',') {
      if (digits === 0) return;
      setText((s) => (fresh ? '0,' : s.includes(',') ? s : `${s || '0'},`));
      setFresh(false);
      return;
    }
    setText((s) => {
      const base = fresh ? '' : s;
      if (base === '0') return k;
      if (base === '-0') return `-${k}`;
      const dec = base.split(',')[1];
      if (dec !== undefined && dec.length >= Math.max(digits, 1) + 1) return base;
      return base.length >= 12 ? base : base + k;
    });
    setFresh(false);
  };

  const nudge = (d: number) => {
    haptic(5);
    const base = valid ? num : req.value;
    const v = Math.max(min, Math.min(max, Math.round((base + d) / step) * step));
    setText(fmt(v, digits));
    setFresh(true);
  };

  const commit = () => {
    if (!valid) return closeNumpad();
    req.onCommit(Math.max(min, Math.min(max, num)));
    haptic(10);
    closeNumpad();
  };

  // Hardware-Tastatur (z. B. Tablet mit Tastatur) funktioniert ebenfalls
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (/^[0-9]$/.test(e.key)) press(e.key);
      else if (e.key === ',' || e.key === '.') press(',');
      else if (e.key === '-') press('neg');
      else if (e.key === 'Backspace') press('back');
      else if (e.key === 'Enter') commit();
      else if (e.key === 'Escape') closeNumpad();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const range =
    Number.isFinite(min) && Number.isFinite(max) ? `${fmt(min, digits)} – ${fmt(max, digits)}${suffix}` : Number.isFinite(min) ? `≥ ${fmt(min, digits)}${suffix}` : '';
  const key = (k: string, content: React.ReactNode, cls = '') => (
    <button
      type="button"
      key={k}
      data-testid={`np-${k === ',' ? 'comma' : k}`}
      className={`zc-np-key ${cls}`}
      onPointerDown={(e) => e.preventDefault()}
      onClick={() => press(k)}
    >
      {content}
    </button>
  );

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center" data-testid="numpad">
      <div className="zc-fade absolute inset-0 bg-black/45" onClick={closeNumpad} />
      <div className="zc-layer zc-rise relative w-full max-w-[26rem] rounded-t-[26px] px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-16px_50px_rgba(0,0,0,.6)]">
        <div className="mx-auto mb-2 h-1.5 w-11 rounded-full bg-fg3/45" />
        <div className="flex items-baseline justify-between gap-3 px-1">
          <span className="truncate text-[0.95rem] font-semibold text-fg2">{label || t('numpad.title')}</span>
          {range && <span className="tc shrink-0 text-[0.8rem] text-fg3">{range}</span>}
        </div>
        <div
          className={`zc-np-display mt-2 flex h-16 items-center justify-end gap-1 rounded-2xl px-4 ${out ? 'is-out' : ''}`}
          data-testid="np-display"
        >
          <span className={`tc text-[2.1rem] font-semibold leading-none ${fresh ? 'zc-np-fresh' : ''}`}>{text || '0'}</span>
          {!fresh && <span className="zc-np-caret" />}
          {suffix && <span className="text-[1.1rem] text-fg3">{suffix.trim()}</span>}
        </div>
        <div className="mt-3 grid grid-cols-4 gap-2">
          {[-10, -1, 1, 10].map((m) => (
            <button
              type="button"
              key={m}
              data-testid={`np-nudge${m}`}
              className="zc-np-key zc-np-nudge"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => nudge(m * step)}
            >
              {m > 0 ? '+' : '−'}
              {fmt(Math.abs(m * step), Math.max(0, digits))}
            </button>
          ))}
        </div>
        <div className="mt-2 grid grid-cols-4 gap-2">
          {key('7', '7')}
          {key('8', '8')}
          {key('9', '9')}
          {key('back', '⌫', 'zc-np-fn')}
          {key('4', '4')}
          {key('5', '5')}
          {key('6', '6')}
          {key('neg', '±', 'zc-np-fn')}
          {key('1', '1')}
          {key('2', '2')}
          {key('3', '3')}
          {key('clear', 'C', 'zc-np-fn')}
          {key(',', ',', digits === 0 ? 'opacity-30' : '')}
          {key('0', '0')}
          <button type="button" data-testid="np-ok" className="zc-np-key zc-primary col-span-2 text-[1.05rem] font-bold" onClick={commit}>
            {t('numpad.ok')}
          </button>
        </div>
      </div>
    </div>
  );
}
