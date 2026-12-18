/**
 * Kurveneditor für Keyframes: zeigt den Werteverlauf einer Eigenschaft über die
 * Cliplänge. Keyframes lassen sich ziehen (Zeit + Wert), zwischen zwei Keyframes
 * formen Bezier-Griffe die Beschleunigung frei.
 */
import { useEffect, useRef, useState } from 'react';
import { EASING_CURVES, evalKeyframes } from '../../core/keyframes';
import type { AnimatableProp, Clip, Easing, Keyframe } from '../../core/types';
import { engine } from '../../engine/playbackEngine';
import { useT, type TKey } from '../../i18n';
import { usePlaybackStore } from '../../state/playbackStore';
import { useProjectStore } from '../../state/projectStore';
import { Select } from '../common/controls';

/** Anzeige-Skalierung je Eigenschaft (z. B. 1 → 100 %) */
const DISPLAY: Partial<Record<AnimatableProp, { scale: number; suffix: string }>> = {
  scaleX: { scale: 100, suffix: ' %' },
  scaleY: { scale: 100, suffix: ' %' },
  opacity: { scale: 100, suffix: ' %' },
  contrast: { scale: 100, suffix: ' %' },
  saturation: { scale: 100, suffix: ' %' },
  rotation: { scale: 1, suffix: '°' },
  volume: { scale: 100, suffix: ' %' },
};

const H = 170;
const PAD = { l: 34, r: 10, t: 12, b: 18 };

type Drag =
  | { kind: 'key'; index: number; x0: number; y0: number; key0: Keyframe }
  | { kind: 'handle'; index: number; which: 0 | 1 }
  | { kind: 'scrub' };

export function GraphEditor({ clip }: { clip: Clip }) {
  const t = useT();
  const props = (Object.keys(clip.keyframes) as AnimatableProp[]).filter((p) => (clip.keyframes[p]?.length ?? 0) > 0);
  const [prop, setProp] = useState<AnimatableProp | null>(null);
  const [selIdx, setSelIdx] = useState<number | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(280);
  const frame = usePlaybackStore((s) => s.frame);
  const drag = useRef<Drag | null>(null);
  // Wertebereich während des Ziehens einfrieren (sonst „springt“ die Skala)
  const frozen = useRef<{ lo: number; hi: number } | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const active = prop && props.includes(prop) ? prop : props[0];
  if (!active) return <p className="text-fg3">{t('graph.empty')}</p>;
  const keys = clip.keyframes[active]!;
  const sel = selIdx != null && selIdx < keys.length ? selIdx : null;
  const disp = DISPLAY[active] ?? { scale: 1, suffix: '' };

  // Wertebereich
  let lo = Infinity,
    hi = -Infinity;
  if (frozen.current) ({ lo, hi } = frozen.current);
  else {
    for (let f = 0; f <= clip.duration; f += Math.max(1, clip.duration / 120)) {
      const v = evalKeyframes(keys, f);
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    for (const k of keys) {
      lo = Math.min(lo, k.value);
      hi = Math.max(hi, k.value);
    }
    if (hi - lo < 1e-6) {
      const d = Math.max(Math.abs(hi) * 0.2, 0.1);
      lo -= d;
      hi += d;
    }
    const pad = (hi - lo) * 0.12;
    lo -= pad;
    hi += pad;
  }
  const iw = Math.max(40, w - PAD.l - PAD.r);
  const ih = H - PAD.t - PAD.b;
  const fx = (f: number) => PAD.l + (f / Math.max(1, clip.duration - 1)) * iw;
  const fy = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * ih;
  const xf = (x: number) => ((x - PAD.l) / iw) * Math.max(1, clip.duration - 1);
  const yv = (y: number) => lo + (1 - (y - PAD.t) / ih) * (hi - lo);

  // Kurve
  let d = '';
  const steps = Math.min(400, Math.max(40, iw));
  for (let i = 0; i <= steps; i++) {
    const f = (i / steps) * Math.max(1, clip.duration - 1);
    d += `${i ? 'L' : 'M'}${fx(f).toFixed(1)},${fy(evalKeyframes(keys, f)).toFixed(1)}`;
  }

  const store = () => useProjectStore.getState();
  const writeKeys = (fn: (ks: Keyframe[]) => Keyframe[]) =>
    store().liveTimeline((tl) => {
      const c = tl.clips[clip.id];
      if (!c) return tl;
      const ks = fn(c.keyframes[active] ?? []);
      return { ...tl, clips: { ...tl.clips, [c.id]: { ...c, keyframes: { ...c.keyframes, [active]: ks } } } };
    });

  const curveOf = (k: Keyframe): [number, number, number, number] =>
    k.easing === 'bezier' && k.bezier ? k.bezier : k.easing === 'hold' ? [0.33, 0, 0.66, 0] : EASING_CURVES[k.easing as Exclude<Easing, 'hold' | 'bezier'>] ?? EASING_CURVES.linear;

  const local = (e: React.PointerEvent) => {
    const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const { x, y } = local(e);
    (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
    store().beginGesture();
    frozen.current = { lo, hi };
    // Griffe des gewählten Segments
    if (sel != null && sel < keys.length - 1 && keys[sel].easing !== 'hold') {
      const a = keys[sel],
        b = keys[sel + 1];
      const c = curveOf(a);
      for (const which of [0, 1] as const) {
        const hx = fx(a.frame + c[which * 2] * (b.frame - a.frame));
        const hy = fy(a.value + c[which * 2 + 1] * (b.value - a.value));
        if (Math.hypot(hx - x, hy - y) < 8) {
          drag.current = { kind: 'handle', index: sel, which };
          return;
        }
      }
    }
    const hit = keys.findIndex((k) => Math.hypot(fx(k.frame) - x, fy(k.value) - y) < 8);
    if (hit >= 0) {
      setSelIdx(hit);
      drag.current = { kind: 'key', index: hit, x0: x, y0: y, key0: keys[hit] };
      return;
    }
    setSelIdx(null);
    drag.current = { kind: 'scrub' };
    engine.seek(clip.start + Math.round(Math.max(0, Math.min(clip.duration - 1, xf(x)))));
  };

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const dr = drag.current;
    if (!dr) return;
    const { x, y } = local(e);
    if (dr.kind === 'scrub') {
      engine.seek(clip.start + Math.round(Math.max(0, Math.min(clip.duration - 1, xf(x)))));
      return;
    }
    if (dr.kind === 'key') {
      const i = dr.index;
      const minF = i > 0 ? keys[i - 1].frame + 1 : 0;
      const maxF = i < keys.length - 1 ? keys[i + 1].frame - 1 : clip.duration - 1;
      const nf = e.shiftKey ? dr.key0.frame : Math.round(Math.max(minF, Math.min(maxF, dr.key0.frame + xf(x) - xf(dr.x0))));
      const nv = e.altKey ? dr.key0.value : dr.key0.value + yv(y) - yv(dr.y0);
      writeKeys((ks) => ks.map((k, j) => (j === i ? { ...k, frame: nf, value: nv } : k)));
      return;
    }
    // Bezier-Griff
    const i = dr.index;
    const a = keys[i],
      b = keys[i + 1];
    const c = [...curveOf(a)] as [number, number, number, number];
    const span = b.frame - a.frame;
    const dv = b.value - a.value;
    c[dr.which * 2] = Math.max(0, Math.min(1, (xf(x) - a.frame) / span));
    c[dr.which * 2 + 1] = Math.abs(dv) < 1e-9 ? 0 : Math.max(-1.5, Math.min(2.5, (yv(y) - a.value) / dv));
    writeKeys((ks) => ks.map((k, j) => (j === i ? { ...k, easing: 'bezier', bezier: c } : k)));
  };

  const onUp = () => {
    if (!drag.current) return;
    drag.current = null;
    frozen.current = null;
    store().endGesture(t('undo.keyframe'));
  };

  const setEasing = (easing: Easing) => {
    if (sel == null) return;
    store().beginGesture();
    writeKeys((ks) => ks.map((k, j) => (j === sel ? { ...k, easing, bezier: easing === 'bezier' ? k.bezier ?? curveOf(k) : k.bezier } : k)));
    store().endGesture(t('undo.keyframe'));
  };
  const removeSel = () => {
    if (sel == null) return;
    store().beginGesture();
    writeKeys((ks) => ks.filter((_, j) => j !== sel));
    store().endGesture(t('undo.keyframe'));
    setSelIdx(null);
  };

  const rel = frame - clip.start;
  const fmt = (v: number) => (v * disp.scale).toFixed(Math.abs(hi - lo) * disp.scale < 10 ? 2 : 0);
  const selKey = sel != null ? keys[sel] : null;
  const segHandles =
    sel != null && sel < keys.length - 1 && keys[sel].easing !== 'hold'
      ? (() => {
          const a = keys[sel],
            b = keys[sel + 1];
          const c = curveOf(a);
          return [0, 1].map((n) => ({
            ax: fx(n === 0 ? a.frame : b.frame),
            ay: fy(n === 0 ? a.value : b.value),
            hx: fx(a.frame + c[n * 2] * (b.frame - a.frame)),
            hy: fy(a.value + c[n * 2 + 1] * (b.value - a.value)),
          }));
        })()
      : [];

  return (
    <div ref={wrap}>
      <div className="mb-2 flex items-center gap-2">
        <Select<AnimatableProp> value={active} className="flex-1" onChange={(p) => (setProp(p), setSelIdx(null))} options={props.map((p) => ({ value: p, label: t(`prop.${p}` as TKey) }))} />
      </div>
      <svg width={w} height={H} className="block touch-none rounded-lg bg-bg0" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        {/* Raster */}
        {[0, 0.25, 0.5, 0.75, 1].map((q) => {
          const v = lo + q * (hi - lo);
          return (
            <g key={q}>
              <line x1={PAD.l} x2={w - PAD.r} y1={fy(v)} y2={fy(v)} stroke="var(--zc-line)" />
              <text x={PAD.l - 4} y={fy(v) + 3} textAnchor="end" fontSize="9" fill="var(--zc-fg3)">
                {fmt(v)}
              </text>
            </g>
          );
        })}
        {/* Playhead */}
        {rel >= 0 && rel < clip.duration && <line x1={fx(rel)} x2={fx(rel)} y1={PAD.t - 6} y2={H - PAD.b + 4} stroke="var(--zc-playhead)" strokeWidth="1" />}
        <path d={d} fill="none" stroke="var(--zc-accenthi)" strokeWidth="2" />
        {segHandles.map((h, i) => (
          <g key={i}>
            <line x1={h.ax} y1={h.ay} x2={h.hx} y2={h.hy} stroke="var(--zc-fg2)" strokeDasharray="3 2" />
            <circle cx={h.hx} cy={h.hy} r="4.5" fill="var(--zc-bg1)" stroke="var(--zc-fg)" strokeWidth="1.5" className="cursor-move" />
          </g>
        ))}
        {keys.map((k, i) => (
          <path
            key={i}
            d={`M${fx(k.frame)},${fy(k.value) - 5.5}l5.5,5.5l-5.5,5.5l-5.5,-5.5z`}
            fill={i === sel ? 'var(--zc-gold)' : 'var(--zc-bg1)'}
            stroke="var(--zc-gold)"
            strokeWidth="1.5"
            className="cursor-pointer"
          />
        ))}
        <text x={PAD.l} y={H - 4} fontSize="9" fill="var(--zc-fg3)">
          0
        </text>
        <text x={w - PAD.r} y={H - 4} fontSize="9" fill="var(--zc-fg3)" textAnchor="end">
          {clip.duration - 1}
        </text>
      </svg>
      {selKey ? (
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {(['linear', 'easeIn', 'easeOut', 'easeInOut', 'hold', 'bezier'] as Easing[]).map((e) => (
            <button key={e} onClick={() => setEasing(e)} className={`h-6 rounded-md px-2 text-[0.88rem] ${selKey.easing === e ? 'bg-accent text-white' : 'bg-bg3 text-fg2 hover:bg-bg4'}`}>
              {t(`ease.${e === 'easeIn' ? 'in' : e === 'easeOut' ? 'out' : e === 'easeInOut' ? 'inOut' : e}` as TKey)}
            </button>
          ))}
          <div className="flex-1" />
          <button onClick={removeSel} className="h-6 rounded-md px-2 text-[0.88rem] text-danger hover:bg-danger/15">
            {t('graph.delete')}
          </button>
        </div>
      ) : (
        <p className="mt-2 text-[0.88rem] text-fg3">{t('graph.hint')}</p>
      )}
    </div>
  );
}
