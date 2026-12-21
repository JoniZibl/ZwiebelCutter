/** Kompakte Bedienelemente im Desktop-Stil */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './Icon';
import { rem } from '../scale';
import { useUiStore } from '../../state/uiStore';
import { registerScrub } from './touchScrub';
import { openNumpad } from './Numpad';

export function IconButton({
  icon,
  title,
  onClick,
  active,
  disabled,
  size = 15,
  className = '',
  big,
}: {
  icon: IconName;
  title: string;
  onClick?: (e: React.MouseEvent) => void;
  active?: boolean;
  disabled?: boolean;
  size?: number;
  className?: string;
  big?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex items-center justify-center rounded-lg ${big ? 'h-9 min-w-9 px-2' : 'h-8 min-w-8 px-1.5'} ${
        active ? 'bg-accent/18 text-accenthi shadow-[inset_0_0_0_1px_rgb(var(--zc-glow)/0.35)]' : 'text-fg2 hover:bg-bg3 hover:text-fg'
      } disabled:opacity-35 disabled:pointer-events-none ${className}`}
    >
      <Icon name={icon} size={big ? 18 : size} />
    </button>
  );
}

export function Button({
  children,
  onClick,
  primary,
  disabled,
  title,
  className = '',
  small,
  'data-testid': testId,
}: {
  children: ReactNode;
  onClick?: () => void;
  primary?: boolean;
  disabled?: boolean;
  title?: string;
  className?: string;
  small?: boolean;
  'data-testid'?: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-[9px] ${small ? 'h-7 px-2.5' : 'h-8 px-3.5'} font-semibold disabled:opacity-40 disabled:pointer-events-none ${
        primary ? 'zc-primary' : 'zc-raised hover:brightness-110'
      } ${className}`}
    >
      {children}
    </button>
  );
}

/**
 * Numerisches Feld mit Ziehen zum Ändern (wie in professionellen Inspektoren).
 * onLive = während des Ziehens (ohne Undo), onCommit = Abschluss.
 */
export function ScrubNumber({
  value,
  onChange,
  onBegin,
  onEnd,
  step = 1,
  min = -Infinity,
  max = Infinity,
  digits = 1,
  suffix = '',
  scale = 1,
  width = 72,
  title,
  label,
}: {
  value: number;
  onChange: (v: number, live: boolean) => void;
  onBegin?: () => void;
  onEnd?: () => void;
  step?: number;
  min?: number;
  max?: number;
  digits?: number;
  suffix?: string;
  /** Anzeige-Faktor (z. B. 100 für Prozent) */
  scale?: number;
  width?: number;
  title?: string;
  /** Beschriftung für das Zahlenfeld (sonst aus der umgebenden Zeile) */
  label?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const drag = useRef<{ x: number; v: number; moved: boolean } | null>(null);
  const clampV = (v: number) => Math.max(min, Math.min(max, v));
  const display = (value * scale).toFixed(digits);
  // Aktuelle Werte für die Touch-Geste (die Registrierung bleibt bestehen)
  const live = useRef({ value, onChange, onBegin, onEnd, step, scale, digits, suffix, min, max, label });
  live.current = { value, onChange, onBegin, onEnd, step, scale, digits, suffix, min, max, label };
  const touchRef = useRef<(el: HTMLDivElement | null) => void>(null);
  touchRef.current ??= (el) =>
    registerScrub(el, () => {
      const L = live.current;
      const cl = (v: number) => Math.max(L.min, Math.min(L.max, v));
      let v = L.value;
      const v0 = L.value;
      const show = (x: number) => `${(x * L.scale).toFixed(L.digits)}${L.suffix}`;
      return {
        begin: () => L.onBegin?.(),
        move: (delta) => {
          v = cl(v0 + (delta * L.step) / L.scale);
          if (delta !== 0) L.onChange(v, true);
          return show(v);
        },
        end: () => L.onEnd?.(),
        tap: () => {
          const rowLabel = el?.closest('[data-zc-row]')?.querySelector('[data-zc-label]')?.textContent ?? undefined;
          openNumpad({
            label: L.label ?? rowLabel,
            value: L.value * L.scale,
            digits: L.digits,
            suffix: L.suffix,
            min: L.min * L.scale,
            max: L.max * L.scale,
            step: Math.max(L.step * L.scale, Math.pow(10, -L.digits)),
            onCommit: (x) => L.onChange(cl(x / L.scale), false),
          });
        },
      };
    });
  return editing ? (
    <input
      autoFocus
      className="zc-input tabular-nums text-right"
      style={{ width: typeof width === 'number' ? rem(width) : width }}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const v = parseFloat(text.replace(',', '.'));
        if (!Number.isNaN(v)) onChange(clampV(v / scale), false);
        setEditing(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') setEditing(false);
        e.stopPropagation();
      }}
    />
  ) : (
    <div
      ref={touchRef.current}
      data-zc-scrub=""
      title={title ?? 'Ziehen zum Ändern, Klicken zum Eingeben (Shift = fein)'}
      className="zc-input zc-scrub tabular-nums flex cursor-ew-resize items-center justify-end gap-0.5 whitespace-nowrap text-fg hover:border-line2"
      style={{ width: typeof width === 'number' ? rem(width) : width }}
      onPointerDown={(e) => {
        if (e.pointerType === 'touch') return; // Touch: siehe touchScrub
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, v: value, moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dx = e.clientX - d.x;
        if (!d.moved && Math.abs(dx) < 3) return;
        if (!d.moved) {
          d.moved = true;
          onBegin?.();
        }
        const k = e.shiftKey ? 0.1 : 1;
        onChange(clampV(d.v + (dx * step * k) / scale), true);
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        if (d && !d.moved) {
          setText(display);
          setEditing(true);
        } else if (d) onEnd?.();
      }}
    >
      {display}
      {suffix}
    </div>
  );
}

export function Slider({ value, min, max, step = 0.01, onChange, onBegin, onEnd, className = '' }: { value: number; min: number; max: number; step?: number; onChange: (v: number) => void; onBegin?: () => void; onEnd?: () => void; className?: string }) {
  return (
    <input
      type="range"
      className={`zc-range ${className}`}
      min={min}
      max={max}
      step={step}
      value={value}
      onPointerDown={onBegin}
      onPointerUp={onEnd}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      onKeyDown={(e) => e.stopPropagation()}
    />
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-1.5">
      <span
        onClick={() => onChange(!checked)}
        className={`relative inline-block h-[1.15rem] w-8 rounded-full transition-colors duration-200 ${checked ? 'zc-primary' : 'zc-well'}`}
      >
        <span className={`absolute top-[0.15rem] h-[0.85rem] w-[0.85rem] rounded-full bg-white shadow-md transition-all duration-300 ease-[var(--zc-spring)] ${checked ? 'left-[1.05rem]' : 'left-[0.15rem]'}`} />
      </span>
      {label && <span className="text-fg2" onClick={() => onChange(!checked)}>{label}</span>}
    </label>
  );
}

export function Select<T extends string | number>({ value, options, onChange, className = '', title }: { value: T; options: { value: T; label: string; disabled?: boolean }[]; onChange: (v: T) => void; className?: string; title?: string }) {
  return (
    <select
      title={title}
      className={`zc-input cursor-pointer ${className}`}
      value={String(value)}
      onChange={(e) => {
        const o = options.find((x) => String(x.value) === e.target.value);
        if (o) onChange(o.value);
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {options.filter((o, i) => options.findIndex((x) => x.value === o.value) === i).map((o) => (
        <option key={String(o.value)} value={String(o.value)} disabled={o.disabled} className="bg-bg2">
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Section({ title, children, defaultOpen = true, right, icon }: { title: string; children: ReactNode; defaultOpen?: boolean; right?: ReactNode; icon?: IconName }) {
  const focus = useUiStore((s) => s.focusSection);
  const [open, setOpen] = useState(defaultOpen || focus === title);
  const ref = useRef<HTMLDivElement>(null);
  // Handy: Werkzeug-Knopf öffnet diesen Abschnitt und scrollt dorthin
  useEffect(() => {
    if (focus !== title) return;
    setOpen(true);
    requestAnimationFrame(() => ref.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }, [focus, title]);
  return (
    <div
      ref={ref}
      data-section={title}
      className={`mx-2 mb-1.5 rounded-xl border transition-colors ${focus === title ? 'border-accent/45 bg-bg3/70' : 'border-[rgb(var(--zc-skin-hi)/0.045)] bg-bg2/70'}`}
    >
      <div className="zc-display flex h-9 cursor-pointer items-center gap-1.5 px-2.5 text-[1.02rem] font-semibold text-fg hover:text-white" onClick={() => setOpen(!open)}>
        <Icon name="chevronRight" size={12} className={`text-fg3 transition-transform duration-200 ${open ? 'rotate-90' : ''}`} />
        <span className="flex flex-1 items-center gap-1.5">
          {title}
          {icon && <Icon name={icon} size={14} className="text-accenthi" />}
        </span>
        <span onClick={(e) => e.stopPropagation()}>{right}</span>
      </div>
      {open && <div className="px-2.5 pb-2.5">{children}</div>}
    </div>
  );
}

export function Row({ label, children, title }: { label: string; children: ReactNode; title?: string }) {
  return (
    <div className="flex min-h-7 items-center gap-2 py-0.5" title={title} data-zc-row="">
      <span className="w-24 shrink-0 truncate text-fg2" data-zc-label="">{label}</span>
      <div className="flex min-w-0 flex-1 items-center gap-1">{children}</div>
    </div>
  );
}

/** Dropdown-Menü */
export interface MenuItem {
  label?: string;
  shortcut?: string;
  onClick?: () => void;
  disabled?: boolean;
  checked?: boolean;
  separator?: boolean;
}

export function Menu({ label, items }: { label: string; items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', h);
    return () => window.removeEventListener('pointerdown', h);
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button className={`h-8 rounded-lg px-2.5 ${open ? 'bg-bg4 text-fg' : 'text-fg2 hover:bg-bg3 hover:text-fg'}`} onClick={() => setOpen(!open)}>
        {label}
      </button>
      {open && (
        <div className="zc-pop absolute left-0 top-9 z-50 min-w-60 rounded-2xl border border-[rgb(var(--zc-skin-hi)/0.08)] bg-bg2/95 p-1.5 shadow-2xl shadow-black/60 backdrop-blur-xl">
          {items.map((it, i) =>
            it.separator ? (
              <div key={i} className="my-1 h-px bg-line" />
            ) : (
              <button
                key={i}
                data-nopress
                disabled={it.disabled}
                onClick={() => {
                  setOpen(false);
                  it.onClick?.();
                }}
                className="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left hover:bg-accent/90 hover:text-white disabled:opacity-40 disabled:hover:bg-transparent"
              >
                <span className="w-3">{it.checked ? '✓' : ''}</span>
                <span className="flex-1">{it.label}</span>
                {it.shortcut && <span className="text-[0.88rem] text-fg3">{it.shortcut}</span>}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-md border border-line2 bg-bg3 px-1 font-mono text-[0.8rem] text-fg2">{children}</kbd>;
}

export function Badge({ children, tone = 'default' }: { children: ReactNode; tone?: 'default' | 'warn' | 'danger' | 'accent' }) {
  const c = tone === 'warn' ? 'bg-warn/15 text-warn' : tone === 'danger' ? 'bg-danger/15 text-danger' : tone === 'accent' ? 'bg-accent/15 text-accenthi' : 'bg-bg4 text-fg2';
  return <span className={`inline-flex items-center rounded-md px-1.5 text-[0.8rem] font-medium leading-4 ${c}`}>{children}</span>;
}

/** Deutlich gekennzeichnete, noch nicht verfügbare Funktion */
export function ComingSoon({ phase, children }: { phase: number; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-md border border-dashed border-line2 px-2 py-1.5 text-fg3" title={`Geplant für Phase ${phase}`}>
      <span>{children}</span>
      <Badge>Phase {phase}</Badge>
    </div>
  );
}
