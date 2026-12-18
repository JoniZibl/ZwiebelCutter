/**
 * Effekt-Editor für eine Audiospur oder den Master: Noise Gate, 6-Band-EQ mit
 * Frequenzgang-Grafik, Kompressor (mit Kennlinie), Limiter und – am Master –
 * Lautheitsanzeige (LUFS). Alle Werte gelten für Vorschau und Export.
 */
import { useEffect, useRef, useState } from 'react';
import { compGainDb, defaultAudioFx, eqResponseDb, fxActive } from '../../core/audioFx';
import type { AudioFx, EqBand, EqBandType, ID } from '../../core/types';
import { engine } from '../../engine/playbackEngine';
import type { FxStats } from '../../engine/audioEngine';
import { useT } from '../../i18n';
import { copyAudioFx, updateAudioFx } from '../../state/audioFx';
import { useProjectStore, useTimeline } from '../../state/projectStore';
import { Row, ScrubNumber, Section, Toggle } from '../common/controls';

const begin = () => useProjectStore.getState().beginGesture();
const useEnd = () => {
  const t = useT();
  return () => useProjectStore.getState().endGesture(t('undo.audioFx'));
};

/** Anzeigewerte aus dem Worklet (≈ 12×/s) */
function useFxStats(target: ID | 'master') {
  const [s, setS] = useState<FxStats | null>(null);
  useEffect(() => {
    const id = window.setInterval(() => setS(engine.audioEngine.fxStats(target)), 90);
    return () => clearInterval(id);
  }, [target]);
  return s;
}

const FMIN = 20,
  FMAX = 20000,
  DBR = 18;
const fx2x = (f: number, w: number) => (Math.log(f / FMIN) / Math.log(FMAX / FMIN)) * w;
const x2f = (x: number, w: number) => FMIN * Math.pow(FMAX / FMIN, Math.max(0, Math.min(1, x / w)));
const BAND_COLORS = ['#8b8d98', '#f5a524', '#30a46c', '#3e90f0', '#c467d8', '#8b8d98'];

function EqGraph({ bands, onBand, onEnd }: { bands: EqBand[]; onBand: (i: number, b: EqBand, live: boolean) => void; onEnd: () => void }) {
  const W = 300,
    H = 110;
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<number | null>(null);
  const y = (db: number) => H / 2 - (db / DBR) * (H / 2);
  let path = '';
  for (let x = 0; x <= W; x += 2) path += `${x ? 'L' : 'M'}${x},${y(Math.max(-DBR * 1.2, Math.min(DBR * 1.2, eqResponseDb(bands, x2f(x, W))))).toFixed(1)}`;
  const pt = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H];
  };
  const hasGain = (b: EqBand) => b.type === 'peak' || b.type === 'lowshelf' || b.type === 'highshelf';
  return (
    <svg
      ref={svg}
      viewBox={`0 0 ${W} ${H}`}
      className="w-full touch-none rounded-md bg-bg0"
      style={{ aspectRatio: `${W}/${H}` }}
      onPointerMove={(e) => {
        const i = drag.current;
        if (i == null) return;
        const [px, py] = pt(e);
        const b = bands[i];
        const gain = hasGain(b) ? Math.round(Math.max(-DBR, Math.min(DBR, ((H / 2 - py) / (H / 2)) * DBR)) * 10) / 10 : b.gain;
        onBand(i, { ...b, freq: Math.round(x2f(px, W)), gain, on: true }, true);
      }}
      onPointerUp={() => {
        if (drag.current != null) onEnd();
        drag.current = null;
      }}
    >
      {[100, 1000, 10000].map((f) => (
        <line key={f} x1={fx2x(f, W)} x2={fx2x(f, W)} y1={0} y2={H} stroke="var(--zc-line)" strokeWidth={0.6} />
      ))}
      {[-12, -6, 0, 6, 12].map((d) => (
        <line key={d} x1={0} x2={W} y1={y(d)} y2={y(d)} stroke="var(--zc-line)" strokeWidth={d === 0 ? 0.9 : 0.4} />
      ))}
      {[
        [100, '100'],
        [1000, '1k'],
        [10000, '10k'],
      ].map(([f, l]) => (
        <text key={l} x={fx2x(f as number, W) + 2} y={H - 3} fontSize={7} fill="var(--zc-fg3)">
          {l}
        </text>
      ))}
      <path d={path} fill="none" stroke="var(--zc-accenthi)" strokeWidth={1.6} />
      {bands.map((b, i) => (
        <circle
          key={i}
          cx={fx2x(b.freq, W)}
          cy={y(hasGain(b) ? b.gain : 0)}
          r={5}
          fill={b.on ? BAND_COLORS[i % BAND_COLORS.length] : 'transparent'}
          stroke={BAND_COLORS[i % BAND_COLORS.length]}
          strokeWidth={1.4}
          className="cursor-grab"
          onPointerDown={(e) => {
            (e.target as Element).setPointerCapture?.(e.pointerId);
            e.stopPropagation();
            begin();
            drag.current = i;
          }}
          onWheel={(e) =>
            onBand(
              i,
              {
                ...b,
                q: Math.max(0.2, Math.min(12, b.q * (e.deltaY < 0 ? 1.1 : 1 / 1.1))),
              },
              false,
            )
          }
          onDoubleClick={() => onBand(i, { ...b, gain: 0 }, false)}
        >
          <title>{`${Math.round(b.freq)} Hz · ${b.gain.toFixed(1)} dB · Q ${b.q.toFixed(2)}`}</title>
        </circle>
      ))}
    </svg>
  );
}

function CompCurve({ c }: { c: AudioFx['comp'] }) {
  const S = 70;
  const map = (db: number) => ((db + 60) / 60) * S;
  let d = '';
  for (let x = -60; x <= 0; x += 1) {
    const o = x + compGainDb(x, c.threshold, c.ratio, c.knee);
    d += `${x === -60 ? 'M' : 'L'}${map(x).toFixed(1)},${(S - map(o)).toFixed(1)}`;
  }
  return (
    <svg viewBox={`0 0 ${S} ${S}`} className="h-[4.5rem] w-[4.5rem] shrink-0 rounded-md bg-bg0">
      <line x1={0} y1={S} x2={S} y2={0} stroke="var(--zc-line)" strokeWidth={0.6} />
      <path d={d} fill="none" stroke="var(--zc-accenthi)" strokeWidth={1.5} />
    </svg>
  );
}

function GrMeter({ db, label }: { db: number; label: string }) {
  const w = Math.min(1, db / 20);
  return (
    <div className="flex items-center gap-2 text-[0.8rem] text-fg3" title={label}>
      <span className="w-8 shrink-0">GR</span>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-bg0">
        <div className="ml-auto h-full bg-warn" style={{ width: `${w * 100}%` }} />
      </div>
      <span className="tc w-12 text-right">{db > 0.05 ? `−${db.toFixed(1)}` : '0.0'} dB</span>
    </div>
  );
}

const fmtL = (v: number | undefined) => (v == null || !isFinite(v) || v < -70 ? '–' : v.toFixed(1));

export function LoudnessReadout() {
  const t = useT();
  const s = useFxStats('master');
  const l = s?.lufs;
  return (
    <div className="rounded-md border border-line bg-bg2 p-2">
      <div className="mb-1 flex items-center justify-between">
        <span className="font-semibold">{t('lufs.title')}</span>
        <button className="rounded-md px-1.5 text-fg3 hover:bg-bg3 hover:text-fg" onClick={() => engine.audioEngine.resetLoudness()} title={t('lufs.resetTip')}>
          {t('lufs.reset')}
        </button>
      </div>
      <div className="grid grid-cols-4 gap-1 text-center">
        {[
          ['M', l?.m, t('lufs.m')],
          ['S', l?.s, t('lufs.s')],
          ['I', l?.i, t('lufs.i')],
          ['Peak', l && l.peak > 0 ? 20 * Math.log10(l.peak) : undefined, t('lufs.peak')],
        ].map(([k, v, tip]) => (
          <div key={k as string} className="rounded bg-bg0 py-1" title={tip as string}>
            <div className="text-[0.75rem] text-fg3">{k as string}</div>
            <div className={`tc text-[1.05rem] ${k === 'I' ? 'text-accenthi' : ''}`}>{fmtL(v as number | undefined)}</div>
          </div>
        ))}
      </div>
      <div className="mt-1 text-[0.8rem] text-fg3">{t('lufs.hint')}</div>
    </div>
  );
}

export function AudioFxPanel({ target }: { target: ID | 'master' }) {
  const t = useT();
  const end = useEnd();
  const tl = useTimeline();
  const masterFx = useProjectStore((s) => s.project.masterFx);
  const track = target === 'master' ? null : tl.tracks.find((x) => x.id === target);
  const fx = (target === 'master' ? masterFx : track?.fx) ?? defaultAudioFx();
  const stats = useFxStats(target);
  const avail = engine.audioEngine.fxAvailable;
  if (target !== 'master' && !track) return null;

  const set = (fn: (f: AudioFx) => AudioFx, live = false) => updateAudioFx(target, fn, live);
  const num = <K extends 'gate' | 'comp' | 'limiter'>(
    sec: K,
    key: keyof AudioFx[K] & string,
    o: {
      min: number;
      max: number;
      step: number;
      digits?: number;
      suffix?: string;
    },
  ) => (
    <ScrubNumber
      value={fx[sec][key] as unknown as number}
      min={o.min}
      max={o.max}
      step={o.step}
      digits={o.digits ?? 1}
      suffix={o.suffix}
      onBegin={begin}
      onEnd={end}
      onChange={(v, live) => set((f) => ({ ...f, [sec]: { ...f[sec], [key]: v } }), live)}
    />
  );
  const toggle = (sec: 'eq' | 'gate' | 'comp' | 'limiter') => (
    <span onClick={(e) => e.stopPropagation()}>
      <Toggle checked={fx[sec].enabled} onChange={(v) => set((f) => ({ ...f, [sec]: { ...f[sec], enabled: v } }))} />
    </span>
  );
  const setBand = (i: number, b: EqBand, live: boolean) =>
    set(
      (f) => ({
        ...f,
        eq: {
          enabled: true,
          bands: f.eq.bands.map((x, k) => (k === i ? b : x)),
        },
      }),
      live,
    );
  const others = tl.tracks.filter((x) => x.kind === 'audio' && x.id !== target);
  const TYPE_LABEL: Record<EqBandType, string> = {
    highpass: t('eq.hp'),
    lowshelf: t('eq.ls'),
    peak: t('eq.peak'),
    highshelf: t('eq.hs'),
    lowpass: t('eq.lp'),
  };

  return (
    <div className="py-1">
      <div className="mx-2 mb-1.5 flex items-center gap-2">
        <span className="font-semibold">
          {t('afx.title')}: <span className="text-accenthi">{target === 'master' ? 'Master' : track!.name}</span>
        </span>
        <span className="flex-1" />
        {fxActive(fx) && (
          <button className="rounded-md px-1.5 text-fg3 hover:bg-bg3 hover:text-fg" onClick={() => set(() => defaultAudioFx())}>
            {t('afx.reset')}
          </button>
        )}
        {target !== 'master' && others.length > 0 && (
          <button
            className="rounded-md px-1.5 text-fg3 hover:bg-bg3 hover:text-fg"
            title={t('afx.copyTip')}
            onClick={() =>
              copyAudioFx(
                track!.fx,
                others.map((x) => x.id),
              )
            }
          >
            {t('afx.copyAll')}
          </button>
        )}
      </div>
      {!avail && <div className="mx-2 mb-1.5 rounded-md bg-warn/10 p-1.5 text-warn">{t('afx.noWorklet')}</div>}
      {target === 'master' && (
        <div className="mx-2 mb-1.5">
          <LoudnessReadout />
        </div>
      )}
      <Section key={'gate' + fx.gate.enabled} title={t('afx.gate')} defaultOpen={fx.gate.enabled} right={toggle('gate')}>
        <div className="mb-1 text-[0.8rem] text-fg3">
          {t('afx.gateHint')} {fx.gate.enabled && <span className={stats?.gateOpen === false ? 'text-warn' : 'text-ok'}>● {stats?.gateOpen === false ? t('afx.gateClosed') : t('afx.gateOpen')}</span>}
        </div>
        <Row label={t('afx.threshold')}>
          {num('gate', 'threshold', {
            min: -90,
            max: 0,
            step: 0.5,
            suffix: ' dB',
          })}
        </Row>
        <Row label={t('afx.range')}>
          {num('gate', 'range', {
            min: -90,
            max: 0,
            step: 1,
            digits: 0,
            suffix: ' dB',
          })}
        </Row>
        <Row label={t('afx.attack')}>
          {num('gate', 'attack', {
            min: 0.1,
            max: 100,
            step: 0.1,
            suffix: ' ms',
          })}
        </Row>
        <Row label={t('afx.hold')}>
          {num('gate', 'hold', {
            min: 0,
            max: 1000,
            step: 5,
            digits: 0,
            suffix: ' ms',
          })}
        </Row>
        <Row label={t('afx.release')}>
          {num('gate', 'release', {
            min: 5,
            max: 2000,
            step: 5,
            digits: 0,
            suffix: ' ms',
          })}
        </Row>
      </Section>
      <Section key={'eq' + fx.eq.enabled} title={t('audio.eq')} defaultOpen={fx.eq.enabled} right={toggle('eq')}>
        <EqGraph bands={fx.eq.bands} onBand={setBand} onEnd={end} />
        <div className="mt-0.5 mb-1 text-[0.8rem] text-fg3">{t('eq.hint')}</div>
        {fx.eq.bands.map((b, i) => (
          <div key={i} className="flex items-center gap-1 py-0.5">
            <input type="checkbox" checked={b.on} onChange={(e) => setBand(i, { ...b, on: e.target.checked }, false)} style={{ accentColor: BAND_COLORS[i % BAND_COLORS.length] }} />
            <span className="w-16 shrink-0 truncate text-fg2">{TYPE_LABEL[b.type]}</span>
            <ScrubNumber
              value={b.freq}
              min={20}
              max={20000}
              step={b.freq < 200 ? 1 : b.freq < 2000 ? 10 : 50}
              digits={0}
              suffix=" Hz"
              width={66}
              onBegin={begin}
              onEnd={end}
              onChange={(v, live) => setBand(i, { ...b, freq: v }, live)}
            />
            {b.type === 'highpass' || b.type === 'lowpass' ? (
              <span className="w-[3.5rem]" />
            ) : (
              <ScrubNumber value={b.gain} min={-DBR} max={DBR} step={0.1} digits={1} suffix=" dB" width={56} onBegin={begin} onEnd={end} onChange={(v, live) => setBand(i, { ...b, gain: v }, live)} />
            )}
            <ScrubNumber value={b.q} min={0.2} max={12} step={0.01} digits={2} width={44} title="Q" onBegin={begin} onEnd={end} onChange={(v, live) => setBand(i, { ...b, q: v }, live)} />
          </div>
        ))}
      </Section>
      <Section key={'comp' + fx.comp.enabled} title={t('audio.compressor')} defaultOpen={fx.comp.enabled} right={toggle('comp')}>
        <div className="flex gap-2">
          <div className="min-w-0 flex-1">
            <Row label={t('afx.threshold')}>
              {num('comp', 'threshold', {
                min: -60,
                max: 0,
                step: 0.5,
                suffix: ' dB',
              })}
            </Row>
            <Row label={t('afx.ratio')}>
              {num('comp', 'ratio', {
                min: 1,
                max: 20,
                step: 0.1,
                suffix: ' : 1',
              })}
            </Row>
            <Row label={t('afx.knee')}>
              {num('comp', 'knee', {
                min: 0,
                max: 24,
                step: 0.5,
                suffix: ' dB',
              })}
            </Row>
          </div>
          <CompCurve c={fx.comp} />
        </div>
        <Row label={t('afx.attack')}>
          {num('comp', 'attack', {
            min: 0.1,
            max: 200,
            step: 0.1,
            suffix: ' ms',
          })}
        </Row>
        <Row label={t('afx.release')}>
          {num('comp', 'release', {
            min: 5,
            max: 2000,
            step: 5,
            digits: 0,
            suffix: ' ms',
          })}
        </Row>
        <Row label={t('afx.makeup')}>{num('comp', 'makeup', { min: 0, max: 24, step: 0.1, suffix: ' dB' })}</Row>
        {fx.comp.enabled && <GrMeter db={stats?.comp ?? 0} label={t('afx.gr')} />}
      </Section>
      <Section key={'limiter' + fx.limiter.enabled} title={t('afx.limiter')} defaultOpen={fx.limiter.enabled} right={toggle('limiter')}>
        <div className="mb-1 text-[0.8rem] text-fg3">{t('afx.limiterHint')}</div>
        <Row label={t('afx.ceiling')}>
          {num('limiter', 'ceiling', {
            min: -12,
            max: 0,
            step: 0.1,
            suffix: ' dB',
          })}
        </Row>
        <Row label={t('afx.release')}>
          {num('limiter', 'release', {
            min: 5,
            max: 1000,
            step: 5,
            digits: 0,
            suffix: ' ms',
          })}
        </Row>
        {fx.limiter.enabled && <GrMeter db={stats?.limiter ?? 0} label={t('afx.gr')} />}
      </Section>
    </div>
  );
}
