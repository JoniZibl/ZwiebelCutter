/** Farbräder, Kurven, LUT – arbeitet auf den ausgewählten Bild-Clips */
import { useMemo, useRef, useState } from 'react';
import { curveFn, defaultGrade, polarFromWheel, wheelFromPolar } from '../../core/color';
import type { Clip, ColorGrade, CurvePoints, Wheel } from '../../core/types';
import { useT, type TKey } from '../../i18n';
import { copyGradeTo, importLut, pickLut, removeLut, resetGrade, updateGrade } from '../../state/color';
import { useProjectStore, useTimeline } from '../../state/projectStore';
import { ui, useUiStore } from '../../state/uiStore';
import { ComingSoon, Row, ScrubNumber, Section, Select } from '../common/controls';
import { Icon } from '../common/Icon';
import { rem } from '../scale';
import { PropRow } from '../inspector/Inspector';

const begin = () => useProjectStore.getState().beginGesture();

/** Ausgewählte Bild-Clips (Video, Bild, Text, Form, Sequenz) */
export function useVisualSelection(): { clip: Clip | null; ids: string[] } {
  const sel = useUiStore((s) => s.selection);
  const tl = useTimeline();
  const vTracks = new Set(tl.tracks.filter((x) => x.kind === 'video').map((x) => x.id));
  const clips = sel.map((id) => tl.clips[id]).filter((c) => c && vTracks.has(c.trackId));
  return { clip: clips[0] ?? null, ids: clips.map((c) => c.id) };
}

export function ColorTools() {
  const t = useT();
  const { clip, ids } = useVisualSelection();
  const compare = useUiStore((s) => s.compare);
  if (!clip) return <div className="p-3 text-fg3">{t('color.select')}</div>;
  const g = clip.grade ?? defaultGrade();
  const end = () => useProjectStore.getState().endGesture(t('undo.grade'));
  return (
    <>
      <div className="flex items-center gap-2 border-b border-line px-3 py-2">
        <button
          className={`flex h-8 items-center gap-1.5 rounded-lg px-3 font-medium ${compare > 0 ? 'bg-accent text-white' : 'bg-bg3 text-fg2 hover:text-fg'}`}
          onClick={() => ui().set({ compare: compare > 0 ? 0 : 0.5 })}
        >
          <Icon name="compare" size={15} /> {t('viewer.compare')}
        </button>
        <div className="flex-1" />
        {ids.length > 1 && (
          <button className="flex h-8 items-center gap-1 rounded-lg px-2 text-fg3 hover:bg-bg3 hover:text-fg" onClick={() => copyGradeTo(clip, ids.filter((id) => id !== clip.id))} title={t('color.copyTip')}>
            {t('color.copy')}
          </button>
        )}
        <button className="flex h-8 items-center gap-1 rounded-lg px-2 text-fg3 hover:bg-bg3 hover:text-fg" onClick={() => resetGrade(ids)} title={t('color.resetAll')}>
          <Icon name="reset" size={13} /> {t('color.resetAll')}
        </button>
      </div>
      <Section title={t('color.basic')}>
        <PropRow clip={clip} ids={ids} prop="exposure" label={t('prop.exposure')} step={0.01} digits={2} min={-4} max={4} />
        <PropRow clip={clip} ids={ids} prop="contrast" label={t('prop.contrast')} step={0.005} scale={100} digits={0} suffix=" %" min={0} max={3} />
        <PropRow clip={clip} ids={ids} prop="saturation" label={t('prop.saturation')} step={0.005} scale={100} digits={0} suffix=" %" min={0} max={3} />
        <PropRow clip={clip} ids={ids} prop="temperature" label={t('prop.temperature')} step={0.005} scale={100} digits={0} min={-1} max={1} />
        <PropRow clip={clip} ids={ids} prop="tint" label={t('prop.tint')} step={0.005} scale={100} digits={0} min={-1} max={1} />
      </Section>
      <Section title={t('color.wheels')}>
        <div className="grid grid-cols-3 gap-2">
          {(['lift', 'gamma', 'gain'] as const).map((k) => (
            <WheelControl
              key={k}
              label={t(`color.${k}` as TKey)}
              value={g[k]}
              onBegin={begin}
              onEnd={end}
              onChange={(w, live) => updateGrade(ids, (gr) => ({ ...gr, [k]: w }), live)}
              onReset={() => resetGrade(ids, k)}
            />
          ))}
        </div>
      </Section>
      <Section title={t('color.curves')}>
        <CurvesEditor grade={g} onBegin={begin} onEnd={end} onChange={(curves, live) => updateGrade(ids, (gr) => ({ ...gr, curves }), live)} onReset={() => resetGrade(ids, 'curves')} />
      </Section>
      <Section title={t('color.lut')}>
        <LutControls grade={g} ids={ids} />
      </Section>
      <Section title={t('color.more')} defaultOpen={false}>
        <ComingSoon phase={5}>{t('color.nodes')}</ComingSoon>
      </Section>
    </>
  );
}

function WheelControl({ label, value, onChange, onBegin, onEnd, onReset }: { label: string; value: Wheel; onChange: (w: Wheel, live: boolean) => void; onBegin: () => void; onEnd: () => void; onReset: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const { angle, radius } = polarFromWheel(value);
  const set = (e: { clientX: number; clientY: number }, live: boolean, fine: boolean, start?: { x: number; y: number; px: number; py: number }) => {
    const r = ref.current!.getBoundingClientRect();
    const R = r.width / 2;
    let dx = (e.clientX - (r.left + R)) / R,
      dy = (e.clientY - (r.top + R)) / R;
    if (fine && start) {
      dx = start.px + ((e.clientX - start.x) / R) * 0.2;
      dy = start.py + ((e.clientY - start.y) / R) * 0.2;
    }
    let rad = Math.min(1, Math.hypot(dx, dy));
    if (rad < 0.03) rad = 0;
    const a = Math.atan2(-dy, dx);
    const [cr, cg, cb] = wheelFromPolar(a, rad);
    onChange([cr, cg, cb, value[3]], live);
  };
  const px = Math.cos(angle) * radius,
    py = -Math.sin(angle) * radius;
  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="flex w-full items-center">
        <span className="flex-1 text-center font-semibold text-fg2">{label}</span>
        <button className="text-fg3 hover:text-fg" title="Reset" onClick={onReset}>
          <Icon name="reset" size={11} />
        </button>
      </div>
      <div
        ref={ref}
        className="relative aspect-square w-full max-w-[8.5rem] cursor-crosshair rounded-full"
        style={{ background: 'radial-gradient(circle, rgba(40,32,48,1) 0%, rgba(40,32,48,0.15) 72%), conic-gradient(from 90deg, #f33, #f3f, #33f, #3ff, #3f3, #ff3, #f33)' }}
        onPointerDown={(e) => {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          onBegin();
          const start = { x: e.clientX, y: e.clientY, px, py };
          if (!e.shiftKey) set(e, true, false);
          const move = (ev: PointerEvent) => set(ev, true, ev.shiftKey, start);
          const up = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            onEnd();
          };
          window.addEventListener('pointermove', move);
          window.addEventListener('pointerup', up);
        }}
        onDoubleClick={onReset}
      >
        <div className="absolute left-1/2 top-1/2 h-px w-3 -translate-x-1/2 bg-white/30" />
        <div className="absolute left-1/2 top-1/2 h-3 w-px -translate-y-1/2 bg-white/30" />
        <div
          className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_4px_rgba(0,0,0,0.8)]"
          style={{ left: `${50 + px * 50}%`, top: `${50 + py * 50}%` }}
        />
      </div>
      <ScrubNumber value={value[3]} step={0.005} min={-1} max={1} digits={2} width={64} onBegin={onBegin} onEnd={onEnd} onChange={(v, live) => onChange([value[0], value[1], value[2], v], live)} />
    </div>
  );
}

type Ch = 'm' | 'r' | 'g' | 'b';
const CH_COLOR: Record<Ch, string> = { m: '#f5eef6', r: '#ff5a5a', g: '#5ad66b', b: '#5a8dff' };

function CurvesEditor({ grade, onChange, onBegin, onEnd, onReset }: { grade: ColorGrade; onChange: (c: ColorGrade['curves'], live: boolean) => void; onBegin: () => void; onEnd: () => void; onReset: () => void }) {
  const t = useT();
  const [ch, setCh] = useState<Ch>('m');
  const ref = useRef<SVGSVGElement>(null);
  const S = 200;
  const pts = grade.curves[ch];
  const paths = useMemo(() => {
    const out: Record<Ch, string> = { m: '', r: '', g: '', b: '' };
    for (const k of ['m', 'r', 'g', 'b'] as Ch[]) {
      const f = curveFn(grade.curves[k]);
      let d = '';
      for (let i = 0; i <= 64; i++) {
        const x = i / 64;
        d += `${i ? 'L' : 'M'}${(x * S).toFixed(1)} ${((1 - f(x)) * S).toFixed(1)}`;
      }
      out[k] = d;
    }
    return out;
  }, [grade.curves]);
  const toPt = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = ref.current!.getBoundingClientRect();
    return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, 1 - (e.clientY - r.top) / r.height))];
  };
  const setPts = (p: CurvePoints, live: boolean) => onChange({ ...grade.curves, [ch]: p }, live);
  const drag = (index: number, list: CurvePoints, e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    onBegin();
    const isEnd = index === 0 || index === list.length - 1;
    const move = (ev: PointerEvent) => {
      const [x, y] = toPt(ev);
      const next = list.map((q) => [...q] as [number, number]);
      const lo = index > 0 ? next[index - 1][0] + 0.01 : 0;
      const hi = index < next.length - 1 ? next[index + 1][0] - 0.01 : 1;
      next[index] = [isEnd ? (index === 0 ? Math.min(x, hi) : Math.max(x, lo)) : Math.max(lo, Math.min(hi, x)), y];
      setPts(next, true);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      onEnd();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1">
        {(['m', 'r', 'g', 'b'] as Ch[]).map((k) => (
          <button
            key={k}
            className={`h-7 min-w-9 rounded-md px-2 font-semibold ${ch === k ? 'bg-bg4 text-fg' : 'text-fg3 hover:text-fg'}`}
            style={{ color: ch === k ? CH_COLOR[k] : undefined }}
            onClick={() => setCh(k)}
          >
            {k === 'm' ? 'Y' : k.toUpperCase()}
          </button>
        ))}
        <div className="flex-1" />
        <button className="flex items-center gap-1 text-fg3 hover:text-fg" onClick={onReset}>
          <Icon name="reset" size={11} /> {t('color.reset')}
        </button>
      </div>
      <svg
        ref={ref}
        viewBox={`0 0 ${S} ${S}`}
        className="aspect-square w-full cursor-crosshair rounded-lg bg-bg0"
        style={{ maxWidth: rem(320) }}
        onPointerDown={(e) => {
          if ((e.target as Element).tagName === 'circle') return;
          const [x, y] = toPt(e);
          const next = [...pts, [x, y] as [number, number]].sort((a, b) => a[0] - b[0]);
          const i = next.findIndex((q) => q[0] === x && q[1] === y);
          setPts(next, false);
          drag(i, next, e);
        }}
      >
        {[0.25, 0.5, 0.75].map((v) => (
          <g key={v} stroke="var(--zc-line2)" strokeWidth="0.6">
            <line x1={v * S} x2={v * S} y1={0} y2={S} />
            <line y1={v * S} y2={v * S} x1={0} x2={S} />
          </g>
        ))}
        <line x1={0} y1={S} x2={S} y2={0} stroke="var(--zc-line2)" strokeDasharray="3 3" strokeWidth="0.8" />
        {(['m', 'r', 'g', 'b'] as Ch[])
          .filter((k) => k !== ch)
          .map((k) => (
            <path key={k} d={paths[k]} fill="none" stroke={CH_COLOR[k]} strokeOpacity="0.25" strokeWidth="1" />
          ))}
        <path d={paths[ch]} fill="none" stroke={CH_COLOR[ch]} strokeWidth="1.8" />
        {pts.map((q, i) => (
          <circle
            key={i}
            cx={q[0] * S}
            cy={(1 - q[1]) * S}
            r={4.5}
            fill="var(--zc-bg1)"
            stroke={CH_COLOR[ch]}
            strokeWidth="1.8"
            className="cursor-move"
            onPointerDown={(e) => {
              e.stopPropagation();
              drag(i, pts, e);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (i > 0 && i < pts.length - 1) setPts(pts.filter((_, j) => j !== i), false);
            }}
          />
        ))}
      </svg>
      <p className="text-[0.88rem] text-fg3">{t('color.curvesHint')}</p>
    </div>
  );
}

function LutControls({ grade, ids }: { grade: ColorGrade; ids: string[] }) {
  const t = useT();
  const luts = useProjectStore((s) => s.project.luts) ?? {};
  const list = Object.values(luts);
  return (
    <div className="flex flex-col gap-1.5">
      <Row label={t('color.lutActive')}>
        <Select
          className="flex-1"
          value={grade.lutId ?? ''}
          onChange={(v) => updateGrade(ids, (g) => ({ ...g, lutId: v || null }))}
          options={[{ value: '', label: t('color.lutNone') }, ...list.map((l) => ({ value: l.id, label: `${l.name} (${l.size}³)` }))]}
        />
      </Row>
      {grade.lutId && (
        <Row label={t('color.lutMix')}>
          <ScrubNumber
            value={grade.lutMix}
            step={0.005}
            min={0}
            max={1}
            scale={100}
            digits={0}
            suffix=" %"
            onBegin={begin}
            onEnd={() => useProjectStore.getState().endGesture(t('undo.grade'))}
            onChange={(v, live) => updateGrade(ids, (g) => ({ ...g, lutMix: v }), live)}
          />
        </Row>
      )}
      <div className="flex gap-1.5">
        <button
          className="flex h-8 items-center gap-1.5 rounded-lg bg-bg3 px-3 text-fg hover:bg-bg4"
          onClick={async () => {
            const f = await pickLut();
            if (!f) return;
            const id = await importLut(f);
            if (id) updateGrade(ids, (g) => ({ ...g, lutId: id }));
          }}
        >
          <Icon name="import" size={13} /> {t('color.lutImport')}
        </button>
        {grade.lutId && (
          <button className="flex h-8 items-center gap-1 rounded-lg px-2 text-fg3 hover:bg-bg3 hover:text-danger" onClick={() => grade.lutId && removeLut(grade.lutId)} title={t('color.lutRemove')}>
            <Icon name="trash" size={13} />
          </button>
        )}
      </div>
      <p className="text-[0.88rem] text-fg3">{t('color.lutHint')}</p>
    </div>
  );
}
