import { useState } from 'react';
import { fontValue, LIB_FONTS } from '../../library/fonts';
import { familyValue, groupFamilies, matchesRef, userFontOf, userFontRef, useUserFonts } from '../../library/userFonts';
import { pickFontFiles } from '../../state/fontImport';
import { DEFAULT_PROPS } from '../../core/defaults';
import { propAt } from '../../core/keyframes';
import { formatTimecode, gainToDb, dbToGain } from '../../core/time';
import { clipEnd } from '../../core/timelineOps';
import type { AnimatableProp, BlendMode, Clip, ClipAnim, ClipAnimType, Easing, ShapeStyle, ShapeType, TextStyle, TransitionType } from '../../core/types';
import { ANIM_TYPES, TEXT_ONLY_ANIMS } from '../../core/clipAnim';
import { engine } from '../../engine/playbackEngine';
import { useT, type TKey } from '../../i18n';
import * as A from '../../state/actions';
import { usePlaybackStore } from '../../state/playbackStore';
import { useProjectStore, useSettings, useTimeline } from '../../state/projectStore';
import { useUiStore } from '../../state/uiStore';
import { Row, ScrubNumber, Section, Select, Toggle } from '../common/controls';
import { Icon } from '../common/Icon';
import { GraphEditor } from './GraphEditor';
import { applyStyleToTrack } from '../../state/subtitles';
import { applyPip, PIP_LAYOUTS, type PipId } from '../../state/templates';
import { LOUDNESS_TARGETS, normalizeClips } from '../../state/audioFx';
import { updateChroma, updateMask } from '../../state/color';
import { MulticamSection } from '../multicam/MulticamUi';
import { AutoSection } from './AutoSection';
import { TrackSection } from './TrackSection';
import { cancelStab, stabilizeClips, updateStab, useStabStore } from '../../state/stabilize';
import { motionCovers, stabAutoZoom } from '../../core/motion';

const begin = () => useProjectStore.getState().beginGesture();
const end = () => useProjectStore.getState().endGesture('Eigenschaft');

/** Eigenschaftszeile mit Keyframe-Raute und Navigation */
export function PropRow({
  clip,
  ids,
  prop,
  label,
  step = 1,
  min,
  max,
  digits = 1,
  scale = 1,
  suffix = '',
}: {
  clip: Clip;
  ids: string[];
  prop: AnimatableProp;
  label: string;
  step?: number;
  min?: number;
  max?: number;
  digits?: number;
  scale?: number;
  suffix?: string;
}) {
  const t = useT();
  const frame = usePlaybackStore((s) => s.frame);
  const rel = Math.max(0, Math.min(clip.duration - 1, frame - clip.start));
  const value = propAt(clip, prop, rel);
  const keys = clip.keyframes[prop] ?? [];
  const onKey = keys.some((k) => k.frame === rel);
  const prev = [...keys].reverse().find((k) => k.frame < rel);
  const next = keys.find((k) => k.frame > rel);
  const inside = frame >= clip.start && frame < clipEnd(clip);
  return (
    <Row label={label}>
      <ScrubNumber label={label} value={value} step={step} min={min} max={max} digits={digits} scale={scale} suffix={suffix} onBegin={begin} onEnd={end} onChange={(v, live) => A.setClipProp(ids, prop, v, live)} />
      <div className="flex-1" />
      <button className={`h-5 w-3 ${prev ? 'text-fg2 hover:text-fg' : 'text-transparent'}`} disabled={!prev} onClick={() => prev && engine.seek(clip.start + prev.frame)} title={t('kf.prev')}>
        ‹
      </button>
      <button
        title={inside ? t('kf.toggle') : t('kf.outside')}
        disabled={!inside}
        onClick={() => A.toggleKeyframe(clip.id, prop, value)}
        className={`flex h-5 w-5 items-center justify-center ${onKey ? 'text-warn' : keys.length ? 'text-warn/60' : 'text-fg3 hover:text-fg'}`}
      >
        <svg width="10" height="10" viewBox="0 0 10 10">
          <path d="M5 .8 9.2 5 5 9.2.8 5z" fill={onKey ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.2" />
        </svg>
      </button>
      <button className={`h-5 w-3 ${next ? 'text-fg2 hover:text-fg' : 'text-transparent'}`} disabled={!next} onClick={() => next && engine.seek(clip.start + next.frame)} title={t('kf.next')}>
        ›
      </button>
      <button className="h-5 w-4 text-fg3 hover:text-fg" title={t('inspector.reset')} onClick={() => A.resetProps(ids, [prop], DEFAULT_PROPS)}>
        <Icon name="reset" size={10} />
      </button>
    </Row>
  );
}

const FX_PROPS = ['blur', 'sharpen', 'glow', 'grain', 'vignette', 'pixelate', 'aberration', 'lens', 'motionBlur', 'shadow'] as const;
const fxActive = (c: Clip) => FX_PROPS.some((k) => (c.props[k] || 0) !== 0 || (c.keyframes[k]?.length ?? 0) > 0);

function StabSection({ clip, ids }: { clip: Clip; ids: string[] }) {
  const t = useT();
  const media = useProjectStore((s) => (clip.mediaId ? s.project.media[clip.mediaId] : undefined));
  const fps = useSettings().fps;
  const job = useStabStore((s) => (clip.mediaId ? s.jobs[clip.mediaId] : undefined));
  if (clip.kind !== 'media' || media?.kind !== 'video') return null;
  const st = clip.stab;
  const on = !!st?.enabled;
  const begin = () => useProjectStore.getState().beginGesture();
  const end = () => useProjectStore.getState().endGesture(t('undo.stab'));
  const len = (clip.duration * clip.speed) / fps;
  const covered = motionCovers(media.motion, clip.sourceIn, clip.sourceIn + len);
  const auto = st && media.motion ? stabAutoZoom(media.motion, st, (media.width || 16) / (media.height || 9)) : 1;
  return (
    <Section
      key={on ? 's1' : 's0'}
      title={t('fx.stabilization')}
      defaultOpen={on || !!job}
      right={<Toggle checked={on || !!job} onChange={(v) => (v ? stabilizeClips(ids) : (media && cancelStab(media.id), updateStab(ids, { enabled: false })))} />}
    >
      {job && (
        <div className="mb-1 flex items-center gap-2 px-1" data-testid="stab-progress">
          <span className="flex-1 text-fg2">{t('stab.analyzing', { pct: Math.round(job.progress * 100) })}</span>
          <button className="text-fg3 hover:text-danger" onClick={() => cancelStab(job.mediaId)}>
            {t('common.cancel')}
          </button>
        </div>
      )}
      {job && (
        <div className="mx-1 mb-2 h-1 overflow-hidden rounded bg-white/10">
          <div className="h-full bg-accent" style={{ width: `${job.progress * 100}%` }} />
        </div>
      )}
      {!st && !job && <p className="px-1 text-[0.88rem] text-fg3">{t('stab.hint')}</p>}
      {st && !job && (
        <>
          {!covered && (
            <p className="mb-1 px-1 text-[0.88rem] text-warn">
              {t('stab.outdated')}{' '}
              <button className="underline" onClick={() => stabilizeClips(ids)}>
                {t('stab.reanalyze')}
              </button>
            </p>
          )}
          <Row label={t('stab.mode')}>
            <Select
              className="flex-1"
              value={st.mode}
              onChange={(v) => updateStab(ids, { mode: v })}
              options={[
                { value: 'smooth', label: t('stab.smoothMode') },
                { value: 'lock', label: t('stab.lockMode') },
              ]}
            />
          </Row>
          {st.mode === 'smooth' && (
            <Row label={t('stab.smooth')}>
              <ScrubNumber value={st.smooth} step={0.005} min={0} max={1} scale={100} digits={0} suffix=" %" onBegin={begin} onEnd={end} onChange={(v, live) => updateStab(ids, { smooth: v }, live)} />
            </Row>
          )}
          <Row label={t('stab.zoom')}>
            <ScrubNumber value={st.zoom > 0 ? st.zoom : auto} step={0.002} min={1} max={1.6} scale={100} digits={1} suffix=" %" onBegin={begin} onEnd={end} onChange={(v, live) => updateStab(ids, { zoom: v }, live)} />
            <button className={`ml-2 rounded-md px-2 text-[0.88rem] ${st.zoom > 0 ? 'text-fg2 hover:bg-bg3' : 'bg-accent/20 text-accenthi'}`} onClick={() => updateStab(ids, { zoom: 0 })}>
              {t('stab.auto')}
            </button>
          </Row>
          <p className="px-1 text-[0.88rem] text-fg3">{t('stab.zoomHint')}</p>
        </>
      )}
    </Section>
  );
}

function ChromaSection({ clip, ids }: { clip: Clip; ids: string[] }) {
  const t = useT();
  const k = clip.chroma;
  const begin = () => useProjectStore.getState().beginGesture();
  const end = () => useProjectStore.getState().endGesture(t('undo.effect'));
  return (
    <Section key={k ? 'k1' : 'k0'} title={t('fx.chromaKey')} defaultOpen={!!k} right={<Toggle checked={!!k?.enabled} onChange={(v) => updateChroma(ids, v ? { enabled: true } : null)} />}>
      {!k && <p className="px-1 text-[0.88rem] text-fg3">{t('fx.chromaKeyHint')}</p>}
      {k && (
        <>
          <Row label={t('fx.keyColor')}>
            <input type="color" value={k.color} onChange={(e) => updateChroma(ids, { color: e.target.value })} className="h-6 w-10 cursor-pointer bg-transparent" />
            <button className="rounded-md px-2 text-[0.88rem] text-fg2 hover:bg-bg3" onClick={() => updateChroma(ids, { color: '#00ff00' })}>
              {t('fx.green')}
            </button>
            <button className="rounded-md px-2 text-[0.88rem] text-fg2 hover:bg-bg3" onClick={() => updateChroma(ids, { color: '#0047ff' })}>
              {t('fx.blue')}
            </button>
          </Row>
          {(['similarity', 'smoothness', 'spill'] as const).map((p) => (
            <Row key={p} label={t(`fx.key.${p}` as TKey)}>
              <ScrubNumber value={k[p]} step={0.003} min={0} max={1} scale={100} digits={0} suffix=" %" onBegin={begin} onEnd={end} onChange={(v, live) => updateChroma(ids, { [p]: v }, live)} />
            </Row>
          ))}
        </>
      )}
    </Section>
  );
}

function MaskSection({ clip, ids }: { clip: Clip; ids: string[] }) {
  const t = useT();
  const m = clip.mask;
  const begin = () => useProjectStore.getState().beginGesture();
  const end = () => useProjectStore.getState().endGesture(t('undo.effect'));
  const num = (p: 'cx' | 'cy' | 'w' | 'h', label: string) => (
    <Row label={label}>
      <ScrubNumber
        value={m![p]}
        step={0.002}
        min={p === 'w' || p === 'h' ? 0.01 : -1}
        max={2}
        scale={100}
        digits={1}
        suffix=" %"
        onBegin={begin}
        onEnd={end}
        onChange={(v, live) => updateMask(ids, { [p]: v }, live)}
      />
    </Row>
  );
  return (
    <Section key={m ? 'm1' : 'm0'} title={t('fx.masks')} defaultOpen={!!m} right={<Toggle checked={!!m?.enabled} onChange={(v) => updateMask(ids, v ? { enabled: true } : null)} />}>
      {!m && <p className="px-1 text-[0.88rem] text-fg3">{t('fx.maskHint')}</p>}
      {m && (
        <>
          <Row label={t('fx.mask.shape')}>
            <Select
              value={m.shape}
              onChange={(v) => updateMask(ids, { shape: v })}
              options={[
                { value: 'ellipse', label: t('shape.ellipse') },
                { value: 'rect', label: t('shape.rect') },
              ]}
            />
            <label className="ml-2 flex items-center gap-1.5 text-fg2">
              <input type="checkbox" checked={m.invert} onChange={(e) => updateMask(ids, { invert: e.target.checked })} /> {t('fx.mask.invert')}
            </label>
          </Row>
          {num('cx', t('fx.mask.cx'))}
          {num('cy', t('fx.mask.cy'))}
          {num('w', t('fx.mask.w'))}
          {num('h', t('fx.mask.h'))}
          <Row label={t('prop.rotation')}>
            <ScrubNumber value={m.rotation} step={0.5} digits={1} suffix="°" onBegin={begin} onEnd={end} onChange={(v, live) => updateMask(ids, { rotation: v }, live)} />
          </Row>
          <Row label={t('fx.mask.feather')}>
            <ScrubNumber value={m.feather} step={0.5} min={0} max={1000} digits={0} suffix=" px" onBegin={begin} onEnd={end} onChange={(v, live) => updateMask(ids, { feather: v }, live)} />
          </Row>
        </>
      )}
    </Section>
  );
}

/** Easing des Keyframes am Playhead */
function KeyframeEasing({ clip }: { clip: Clip }) {
  const t = useT();
  const frame = usePlaybackStore((s) => s.frame);
  const rel = frame - clip.start;
  const props = (Object.keys(clip.keyframes) as AnimatableProp[]).filter((p) => clip.keyframes[p]?.some((k) => k.frame === rel));
  if (!props.length) return null;
  const cur = clip.keyframes[props[0]]!.find((k) => k.frame === rel)!.easing;
  return (
    <Row label={t('kf.easing')}>
      <Select<Easing>
        value={cur}
        onChange={(easing) =>
          A.updateClips([clip.id], t('undo.keyframe'), (c) => {
            const kf = { ...c.keyframes };
            for (const p of props) kf[p] = kf[p]!.map((k) => (k.frame === rel ? { ...k, easing } : k));
            return { ...c, keyframes: kf };
          })
        }
        options={[
          { value: 'linear', label: t('ease.linear') },
          { value: 'easeIn', label: t('ease.in') },
          { value: 'easeOut', label: t('ease.out') },
          { value: 'easeInOut', label: t('ease.inOut') },
          { value: 'hold', label: t('ease.hold') },
          { value: 'bezier', label: t('ease.bezier') },
        ]}
        className="flex-1"
      />
    </Row>
  );
}

export function Inspector() {
  const t = useT();
  const sel = useUiStore((s) => s.selection);
  const easy = useUiStore((s) => s.mode === 'easy');
  const tl = useTimeline();
  const media = useProjectStore((s) => s.project.media);
  const fps = useSettings().fps;
  const clips = sel.map((id) => tl.clips[id]).filter(Boolean);
  if (!clips.length) return <ProjectInfo />;
  // primärer Clip: bevorzugt Video/Text
  const vTracks = new Set(tl.tracks.filter((x) => x.kind === 'video').map((x) => x.id));
  const visual = clips.filter((c) => vTracks.has(c.trackId));
  const audio = clips.filter((c) => !vTracks.has(c.trackId));
  const clip = visual[0] ?? audio[0];
  const vIds = visual.map((c) => c.id);
  const aIds = audio.map((c) => c.id);
  const m = clip.mediaId ? media[clip.mediaId] : undefined;
  // Kurveneditor öffnet sich automatisch, sobald es Keyframes gibt
  const hasKeys = Object.values(clip.keyframes).some((k) => k && k.length > 0);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mb-1.5 border-b border-[rgb(var(--zc-skin-hi)/0.06)] px-3.5 pb-2.5 pt-3">
        <div className="zc-display truncate text-[1.22rem] font-bold">{clip.kind === 'text' ? clip.text?.text.split('\n')[0] : clip.name || m?.name}</div>
        <div className="text-[0.88rem] text-fg3">
          {clips.length > 1 ? t('inspector.multi', { n: clips.length }) + ' · ' : ''}
          {formatTimecode(clip.duration, fps)} · {m ? `${m.width || ''}${m.width ? '×' : ''}${m.height || ''} ${m.videoCodec ?? m.audioCodec ?? ''}` : t(`clip.kind.${clip.kind}` as TKey)}
        </div>
      </div>

      <AutoSection clip={clip} ids={[...vIds, ...aIds]} />
      {visual.length === 1 && <TrackSection clip={clip} />}
      {visual.length > 0 && (
        <>
          {clip.kind === 'text' && clip.text && <TextSection clip={clip} />}
          {clip.kind === 'shape' && clip.shape && <ShapeSection clip={clip} />}
          <AnimSection clip={clip} ids={vIds} />
          <Section title={t('inspector.transform')}>
            <PropRow clip={clip} ids={vIds} prop="x" label={t('prop.x')} digits={0} />
            <PropRow clip={clip} ids={vIds} prop="y" label={t('prop.y')} digits={0} />
            <PropRow clip={clip} ids={vIds} prop="scaleX" label={t('prop.scaleX')} step={0.005} scale={100} digits={1} suffix=" %" min={0} />
            <PropRow clip={clip} ids={vIds} prop="scaleY" label={t('prop.scaleY')} step={0.005} scale={100} digits={1} suffix=" %" min={0} />
            <PropRow clip={clip} ids={vIds} prop="rotation" label={t('prop.rotation')} step={0.5} suffix="°" />
            {!easy && <PropRow clip={clip} ids={vIds} prop="anchorX" label={t('prop.anchorX')} digits={0} />}
            {!easy && <PropRow clip={clip} ids={vIds} prop="anchorY" label={t('prop.anchorY')} digits={0} />}
            <PropRow clip={clip} ids={vIds} prop="opacity" label={t('prop.opacity')} step={0.005} scale={100} min={0} max={1} digits={0} suffix=" %" />
            <Row label={t('prop.flip')}>
              <button
                className={`rounded-md px-2 py-0.5 ${clip.flipH ? 'bg-accent/25 text-accenthi' : 'bg-bg3 hover:bg-bg4'}`}
                onClick={() =>
                  A.updateClips(vIds, t('undo.property'), (c) => ({
                    ...c,
                    flipH: !clip.flipH,
                  }))
                }
              >
                ⇋ {t('prop.flipH')}
              </button>
              <button
                className={`rounded-md px-2 py-0.5 ${clip.flipV ? 'bg-accent/25 text-accenthi' : 'bg-bg3 hover:bg-bg4'}`}
                onClick={() =>
                  A.updateClips(vIds, t('undo.property'), (c) => ({
                    ...c,
                    flipV: !clip.flipV,
                  }))
                }
              >
                ⇵ {t('prop.flipV')}
              </button>
            </Row>
            {!easy && (
              <Row label={t('prop.blend')}>
                <Select<BlendMode>
                  value={clip.blendMode}
                  className="flex-1"
                  onChange={(v) =>
                    A.updateClips(vIds, t('undo.property'), (c) => ({
                      ...c,
                      blendMode: v,
                    }))
                  }
                  options={[
                    { value: 'normal', label: 'Normal' },
                    { value: 'add', label: t('blend.add') },
                    { value: 'screen', label: t('blend.screen') },
                    { value: 'multiply', label: t('blend.multiply') },
                  ]}
                />
              </Row>
            )}
            {clip.kind === 'media' && <PipRow ids={vIds} />}
            {!easy && <KeyframeEasing clip={clip} />}
          </Section>
          {!easy && (
            <Section title={t('inspector.crop')} defaultOpen={false}>
              {(['cropL', 'cropR', 'cropT', 'cropB'] as const).map((p) => (
                <PropRow key={p} clip={clip} ids={vIds} prop={p} label={t(`prop.${p}` as TKey)} step={0.002} scale={100} min={0} max={0.95} digits={1} suffix=" %" />
              ))}
            </Section>
          )}
          <Section title={t('inspector.color')} defaultOpen={!easy}>
            <PropRow clip={clip} ids={vIds} prop="exposure" label={t('prop.exposure')} step={0.01} digits={2} min={-4} max={4} />
            <PropRow clip={clip} ids={vIds} prop="contrast" label={t('prop.contrast')} step={0.005} scale={100} digits={0} suffix=" %" min={0} max={3} />
            <PropRow clip={clip} ids={vIds} prop="saturation" label={t('prop.saturation')} step={0.005} scale={100} digits={0} suffix=" %" min={0} max={3} />
            <PropRow clip={clip} ids={vIds} prop="temperature" label={t('prop.temperature')} step={0.005} scale={100} digits={0} min={-1} max={1} />
            <PropRow clip={clip} ids={vIds} prop="tint" label={t('prop.tint')} step={0.005} scale={100} digits={0} min={-1} max={1} />
          </Section>
          <Section key={fxActive(clip) ? 'fx1' : 'fx0'} title={t('inspector.effects')} defaultOpen={fxActive(clip)}>
            <PropRow clip={clip} ids={vIds} prop="blur" label={t('fx.gaussianBlur')} step={0.2} min={0} max={200} digits={1} suffix=" px" />
            <PropRow clip={clip} ids={vIds} prop="sharpen" label={t('fx.sharpen')} step={0.005} scale={100} min={0} max={2} digits={0} suffix=" %" />
            <PropRow clip={clip} ids={vIds} prop="glow" label={t('fx.glow')} step={0.005} scale={100} min={0} max={1} digits={0} suffix=" %" />
            <PropRow clip={clip} ids={vIds} prop="grain" label={t('fx.filmGrain')} step={0.005} scale={100} min={0} max={1} digits={0} suffix=" %" />
            <PropRow clip={clip} ids={vIds} prop="vignette" label={t('fx.vignette')} step={0.005} scale={100} min={0} max={1} digits={0} suffix=" %" />
            {!easy && (
              <>
                <PropRow clip={clip} ids={vIds} prop="pixelate" label={t('fx.pixelate')} step={0.5} min={0} max={200} digits={0} suffix=" px" />
                <PropRow clip={clip} ids={vIds} prop="aberration" label={t('fx.chromaticAberration')} step={0.1} min={0} max={60} digits={1} suffix=" px" />
                <PropRow clip={clip} ids={vIds} prop="lens" label={t('fx.lensDistortion')} step={0.005} scale={100} min={-1} max={1} digits={0} />
                <PropRow clip={clip} ids={vIds} prop="motionBlur" label={t('fx.motionBlur')} step={0.005} scale={360} min={0} max={1} digits={0} suffix="°" />
              </>
            )}
            <PropRow clip={clip} ids={vIds} prop="shadow" label={t('fx.dropShadow')} step={0.005} scale={100} min={0} max={1} digits={0} suffix=" %" />
            {(clip.props.shadow || 0) > 0 && (
              <>
                <PropRow clip={clip} ids={vIds} prop="shadowDist" label={t('fx.shadowDist')} step={0.5} min={0} max={200} digits={0} suffix=" px" />
                <PropRow clip={clip} ids={vIds} prop="shadowBlur" label={t('fx.shadowBlur')} step={0.5} min={0} max={200} digits={0} suffix=" px" />
              </>
            )}
            {(clip.props.motionBlur || 0) > 0 && <p className="px-1 text-[0.88rem] text-fg3">{t('fx.motionBlurHint')}</p>}
          </Section>
          {clip.kind === 'compound' && <MulticamSection clip={clip} ids={vIds} />}
          <StabSection clip={clip} ids={vIds} />
          <ChromaSection clip={clip} ids={vIds} />
          <MaskSection clip={clip} ids={vIds} />
          <Section title={t('inspector.transitions')} defaultOpen={false}>
            <TransitionRow clip={clip} ids={vIds} where="in" />
            <TransitionRow clip={clip} ids={vIds} where="out" />
          </Section>
        </>
      )}

      {clip.kind === 'media' && (
        <Section title={t('inspector.speed')} defaultOpen={!easy}>
          <Row label={t('prop.speed')}>
            <ScrubNumber value={clip.speed} step={0.01} scale={100} digits={0} suffix=" %" min={0.05} max={16} onChange={(v, live) => !live && A.setSpeed(clip.id, v)} />
            {[0.5, 1, 2].map((s) => (
              <button key={s} className="rounded-md bg-bg3 px-1.5 py-0.5 hover:bg-bg4" onClick={() => A.setSpeed(clip.id, s)}>
                {s * 100}%
              </button>
            ))}
          </Row>
          <Row label={t('clip.reverse')}>
            <Toggle
              checked={clip.reverse}
              onChange={(v) =>
                A.updateClips([...vIds, ...aIds], t('undo.property'), (c) => ({
                  ...c,
                  reverse: v,
                }))
              }
            />
          </Row>
          <Row label={t('clip.preservePitch')}>
            <Toggle
              checked={clip.preservePitch !== false}
              onChange={(v) =>
                A.updateClips([...vIds, ...aIds], t('undo.property'), (c) => ({
                  ...c,
                  preservePitch: v,
                }))
              }
            />
          </Row>
          <Row label={t('clip.freeze')}>
            <Toggle
              checked={clip.freeze}
              onChange={(v) =>
                A.updateClips([clip.id], t('undo.property'), (c) => ({
                  ...c,
                  freeze: v,
                }))
              }
            />
          </Row>
        </Section>
      )}

      {audio.length > 0 && <AudioSection clip={audio[0]} ids={aIds} />}
      {!easy && (
        <Section key={hasKeys ? 'kf' : 'nokf'} title={t('inspector.keyframeEditor')} defaultOpen={hasKeys}>
          <GraphEditor clip={clip} />
        </Section>
      )}
    </div>
  );
}

function TransitionRow({ clip, ids, where }: { clip: Clip; ids: string[]; where: 'in' | 'out' }) {
  const t = useT();
  const tr = where === 'in' ? clip.transitionIn : clip.transitionOut;
  const set = (v: Clip['transitionIn']) => A.updateClips(ids, t('undo.transition'), (c) => (where === 'in' ? { ...c, transitionIn: v } : { ...c, transitionOut: v }));
  const fps = useSettings().fps;
  return (
    <Row label={where === 'in' ? t('transition.in') : t('transition.out')}>
      <Select<string>
        value={tr?.type ?? ''}
        className="flex-1"
        onChange={(v) =>
          set(
            v
              ? {
                  type: v as TransitionType,
                  duration: tr?.duration ?? Math.min(fps, Math.floor(clip.duration / 2)),
                }
              : null,
          )
        }
        options={[
          { value: '', label: t('transition.none') },
          { value: 'dissolve', label: t('tr.dissolve') },
          { value: 'fadeBlack', label: t('tr.fadeBlack') },
          { value: 'fadeWhite', label: t('tr.fadeWhite') },
          ...(where === 'in'
            ? [
                { value: 'wipe', label: t('tr.wipe') },
                { value: 'slide', label: t('tr.slide') },
                { value: 'push', label: t('tr.push') },
                { value: 'zoom', label: t('tr.zoom') },
              ]
            : []),
        ]}
      />
      {tr && <ScrubNumber value={tr.duration} step={0.25} min={1} max={clip.duration} digits={0} suffix=" f" width={60} onChange={(v, live) => !live && set({ ...tr, duration: Math.round(v) })} />}
    </Row>
  );
}

function TextSection({ clip }: { clip: Clip }) {
  const t = useT();
  const s = clip.text!;
  const onSubTrack = useTimeline().tracks.find((x) => x.id === clip.trackId)?.subtitle;
  const ownFonts = useUserFonts((st) => st.list);
  const ownRef = userFontRef(s.fontFamily);
  const missingOwn = !!ownRef && !ownFonts.some((f) => matchesRef(f, ownRef));
  // ältere Texte verweisen auf einen einzelnen Schnitt: als eigener Eintrag zeigen
  const single = ownFonts.find((f) => f.id === userFontOf(s.fontFamily));
  const set = (patch: Partial<TextStyle>, live = false) =>
    A.updateClips(
      [clip.id],
      t('undo.text'),
      (c) => ({
        ...c,
        name: (patch.text ?? c.text!.text).split('\n')[0],
        text: { ...c.text!, ...patch },
      }),
      live,
    );
  return (
    <Section title={t('inspector.text')}>
      {onSubTrack && (
        <button className="mb-1.5 flex h-6 w-full items-center justify-center gap-1 rounded-md bg-accent/15 text-[0.88rem] text-accenthi hover:bg-accent/25" onClick={() => applyStyleToTrack(clip.id)}>
          {t('sub.applyStyle')}
        </button>
      )}
      <textarea
        className="zc-input mb-1 w-full resize-y"
        rows={3}
        value={s.text}
        onFocus={begin}
        onBlur={() => useProjectStore.getState().endGesture(t('undo.text'))}
        onChange={(e) => set({ text: e.target.value }, true)}
        onKeyDown={(e) => e.stopPropagation()}
      />
      {s.karaoke && (
        <Row label={t('karaoke.label')} title={t('karaoke.tip')}>
          <Toggle checked={s.karaoke.enabled} onChange={(v) => set({ karaoke: { ...s.karaoke!, enabled: v } })} />
          <input type="color" value={s.karaoke.color} onChange={(e) => set({ karaoke: { ...s.karaoke!, color: e.target.value } })} className="h-5 w-8 cursor-pointer bg-transparent" data-testid="karaoke-color" />
        </Row>
      )}
      <Row label={t('text.font')}>
        <Select
          value={s.fontFamily}
          className="flex-1"
          onChange={(v) => set({ fontFamily: v })}
          options={[
            ...groupFamilies(ownFonts).map((g) => ({ value: familyValue(g), label: `★ ${g.family}` })),
            ...(single ? [{ value: s.fontFamily, label: `★ ${single.label}` }] : []),
            ...(missingOwn ? [{ value: s.fontFamily, label: t('font.missing') }] : []),
            { value: 'Inter, system-ui, sans-serif', label: 'Sans Serif' },
            { value: 'Georgia, "Times New Roman", serif', label: 'Serif' },
            {
              value: '"JetBrains Mono", Consolas, monospace',
              label: 'Monospace',
            },
            { value: 'Impact, "Arial Black", sans-serif', label: 'Impact' },
            {
              value: '"Comic Sans MS", "Comic Neue", cursive',
              label: 'Handschrift',
            },
            ...LIB_FONTS.map((f) => ({ value: fontValue(f), label: f.label })),
          ]}
        />
        <button
          data-testid="font-add"
          title={t('font.addTip')}
          className="ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-fg2 hover:bg-bg3 hover:text-fg"
          onClick={async () => {
            const added = await pickFontFiles();
            if (added[0]) set({ fontFamily: familyValue(added[0]) });
          }}
        >
          <Icon name="plus" size={13} />
        </button>
      </Row>
      <Row label={t('text.size')}>
        <ScrubNumber value={s.fontSize} min={4} max={1000} digits={0} onBegin={begin} onEnd={end} onChange={(v, live) => set({ fontSize: Math.round(v) }, live)} />
        <Select<number>
          value={s.fontWeight}
          onChange={(v) => set({ fontWeight: v })}
          options={[300, 400, 500, 700, 900].map((w) => ({
            value: w,
            label: String(w),
          }))}
        />
        <button className={`rounded-md px-1.5 italic ${s.italic ? 'bg-accent/25 text-accenthi' : 'bg-bg3'}`} onClick={() => set({ italic: !s.italic })}>
          I
        </button>
      </Row>
      <Row label={t('text.color')}>
        <input type="color" value={s.color} onChange={(e) => set({ color: e.target.value })} className="h-5 w-8 cursor-pointer bg-transparent" />
        <Select
          value={s.align}
          onChange={(v) => set({ align: v as TextStyle['align'] })}
          options={[
            { value: 'left', label: t('text.left') },
            { value: 'center', label: t('text.center') },
            { value: 'right', label: t('text.right') },
          ]}
        />
      </Row>
      <Row label={t('text.letterSpacing')}>
        <ScrubNumber value={s.letterSpacing} digits={0} onBegin={begin} onEnd={end} onChange={(v, live) => set({ letterSpacing: Math.round(v) }, live)} />
      </Row>
      <Row label={t('text.lineHeight')}>
        <ScrubNumber value={s.lineHeight} step={0.01} digits={2} min={0.5} max={4} onBegin={begin} onEnd={end} onChange={(v, live) => set({ lineHeight: v }, live)} />
      </Row>
      <Row label={t('text.stroke')}>
        <input type="color" value={s.strokeColor} onChange={(e) => set({ strokeColor: e.target.value })} className="h-5 w-8 cursor-pointer bg-transparent" />
        <ScrubNumber value={s.strokeWidth} min={0} max={50} digits={0} onBegin={begin} onEnd={end} onChange={(v, live) => set({ strokeWidth: Math.round(v) }, live)} />
      </Row>
      <Row label={t('text.shadow')}>
        <ScrubNumber
          value={s.shadowBlur}
          min={0}
          max={100}
          digits={0}
          title={t('text.shadowBlur')}
          onBegin={begin}
          onEnd={end}
          onChange={(v, live) =>
            set(
              {
                shadowBlur: Math.round(v),
                shadowOffsetX: s.shadowOffsetX || 0,
                shadowOffsetY: s.shadowOffsetY || (v > 0 ? 4 : 0),
              },
              live,
            )
          }
        />
      </Row>
      <Row label={t('text.background')}>
        <Toggle checked={!!s.background} onChange={(v) => set({ background: v ? 'rgba(0,0,0,0.6)' : '' })} />
        {s.background && (
          <input
            type="color"
            value={rgbaToHex(s.background)}
            onChange={(e) => set({ background: hexWithAlpha(e.target.value, s.background) })}
            className="h-5 w-8 cursor-pointer bg-transparent"
            title={t('text.bgColor')}
          />
        )}
        {s.background && (
          <ScrubNumber
            value={s.backgroundPadding}
            min={0}
            max={200}
            digits={0}
            width={52}
            title={t('text.bgPadding')}
            onBegin={begin}
            onEnd={end}
            onChange={(v, live) => set({ backgroundPadding: Math.round(v) }, live)}
          />
        )}
        {s.background && (
          <ScrubNumber
            value={s.backgroundRadius ?? 0}
            min={0}
            max={200}
            digits={0}
            width={52}
            title={t('text.bgRadius')}
            onBegin={begin}
            onEnd={end}
            onChange={(v, live) => set({ backgroundRadius: Math.round(v) }, live)}
          />
        )}
      </Row>
      <Row label={t('text.origin')}>
        <Select
          value={s.originX ?? 'center'}
          className="flex-1"
          onChange={(v) => set({ originX: v as TextStyle['originX'] })}
          options={[
            { value: 'left', label: t('text.originLeft') },
            { value: 'center', label: t('text.center') },
            { value: 'right', label: t('text.originRight') },
          ]}
        />
      </Row>
      {s.text.includes('\n') && (
        <Row label={t('text.secondary')}>
          <ScrubNumber
            value={s.secondaryScale ?? 1}
            step={0.005}
            scale={100}
            min={0.2}
            max={2}
            digits={0}
            suffix=" %"
            title={t('text.secondaryScale')}
            onBegin={begin}
            onEnd={end}
            onChange={(v, live) => set({ secondaryScale: v }, live)}
          />
          <input
            type="color"
            value={s.secondaryColor || s.color}
            onChange={(e) => set({ secondaryColor: e.target.value })}
            className="h-5 w-8 cursor-pointer bg-transparent"
            title={t('text.secondaryColor')}
          />
        </Row>
      )}
    </Section>
  );
}

/** rgba()/hex → #rrggbb für Farbwähler */
function rgbaToHex(c: string): string {
  if (c.startsWith('#')) return c.slice(0, 7);
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (!m) return '#000000';
  const [r, g, b] = m[1].split(',').map((x) => parseInt(x));
  return (
    '#' +
    [r, g, b]
      .map((v) =>
        Math.max(0, Math.min(255, v || 0))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
/** Neue Farbe übernehmen, Deckkraft der alten behalten */
function hexWithAlpha(hex: string, old: string): string {
  const m = old.match(/rgba\([^)]*,\s*([\d.]+)\)/);
  const a = m ? parseFloat(m[1]) : 1;
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function ShapeSection({ clip }: { clip: Clip }) {
  const t = useT();
  const s = clip.shape!;
  const set = (patch: Partial<ShapeStyle>, live = false) => A.updateClips([clip.id], t('undo.property'), (c) => ({ ...c, shape: { ...c.shape!, ...patch } }), live);
  const types: ShapeType[] = ['rect', 'ellipse', 'triangle', 'star', 'line', 'arrow'];
  return (
    <Section title={t('inspector.shape')}>
      <Row label={t('shape.type')}>
        <Select<ShapeType>
          value={s.type}
          className="flex-1"
          onChange={(v) => set({ type: v })}
          options={types.map((x) => ({
            value: x,
            label: t(`shape.${x}` as TKey),
          }))}
        />
      </Row>
      <Row label={t('shape.size')}>
        <ScrubNumber value={s.width} min={1} max={8000} digits={0} width={60} onBegin={begin} onEnd={end} onChange={(v, live) => set({ width: Math.round(v) }, live)} />
        <span className="text-fg3">×</span>
        <ScrubNumber value={s.height} min={1} max={8000} digits={0} width={60} onBegin={begin} onEnd={end} onChange={(v, live) => set({ height: Math.round(v) }, live)} />
      </Row>
      {s.type !== 'line' && s.type !== 'arrow' && (
        <Row label={t('shape.fill')}>
          <Toggle checked={!!s.fill} onChange={(v) => set({ fill: v ? 'var(--zc-accenthi)' : '' })} />
          {s.fill && (
            <input
              type="color"
              value={rgbaToHex(s.fill)}
              onChange={(e) =>
                set({
                  fill: s.fill.startsWith('rgba') ? hexWithAlpha(e.target.value, s.fill) : e.target.value,
                })
              }
              className="h-5 w-8 cursor-pointer bg-transparent"
            />
          )}
        </Row>
      )}
      <Row label={s.type === 'line' || s.type === 'arrow' ? t('shape.line') : t('shape.stroke')}>
        <input type="color" value={rgbaToHex(s.stroke || '#ffffff')} onChange={(e) => set({ stroke: e.target.value })} className="h-5 w-8 cursor-pointer bg-transparent" />
        <ScrubNumber value={s.strokeWidth} min={0} max={200} digits={0} width={52} onBegin={begin} onEnd={end} onChange={(v, live) => set({ strokeWidth: Math.round(v) }, live)} />
      </Row>
      {s.type === 'rect' && (
        <Row label={t('shape.radius')}>
          <ScrubNumber value={s.radius} min={0} max={4000} digits={0} onBegin={begin} onEnd={end} onChange={(v, live) => set({ radius: Math.round(v) }, live)} />
        </Row>
      )}
    </Section>
  );
}

/** Bild-im-Bild: Schnell-Layouts für Videoclips */
function PipRow({ ids }: { ids: string[] }) {
  const t = useT();
  return (
    <div className="mb-1 mt-1">
      <div className="mb-1 text-[0.88rem] text-fg2">{t('pip.title')}</div>
      <div className="grid grid-cols-8 gap-1">
        {PIP_LAYOUTS.map((id) => (
          <button key={id} className="flex h-7 items-center justify-center rounded-md border border-line bg-bg2 hover:border-accent" title={t(`pip.${id}` as TKey)} onClick={() => applyPip(ids, id)}>
            <PipGlyph id={id} />
          </button>
        ))}
      </div>
    </div>
  );
}

function PipGlyph({ id }: { id: PipId }) {
  const a = 'var(--zc-accenthi)';
  const small = {
    tl: [2, 2],
    tr: [12, 2],
    bl: [2, 10],
    br: [12, 10],
  } as Record<string, [number, number]>;
  return (
    <svg width="22" height="16" viewBox="0 0 22 16">
      <rect x="0.5" y="0.5" width="21" height="15" rx="2" fill="none" stroke="var(--zc-fg3)" />
      {small[id] && <rect x={small[id][0]} y={small[id][1]} width="8" height="4.5" rx="0.8" fill={a} />}
      {id === 'center' && <rect x="5" y="4" width="12" height="8" rx="1" fill={a} />}
      {id === 'full' && <rect x="2" y="2" width="18" height="12" rx="1" fill={a} />}
      {id === 'splitL' && <rect x="2" y="2" width="8.5" height="12" rx="1" fill={a} />}
      {id === 'splitR' && <rect x="11.5" y="2" width="8.5" height="12" rx="1" fill={a} />}
    </svg>
  );
}

/** Ein-/Ausblend-Animation (Texte, Formen, Medien) */
function AnimSection({ clip, ids }: { clip: Clip; ids: string[] }) {
  const t = useT();
  const fps = useSettings().fps;
  const a: ClipAnim = clip.anim ?? {
    in: 'none',
    out: 'none',
    inDur: Math.round(fps * 0.6),
    outDur: Math.round(fps * 0.5),
  };
  const set = (patch: Partial<ClipAnim>) =>
    A.updateClips(ids, t('undo.anim'), (c) => ({
      ...c,
      anim: { ...(c.anim ?? a), ...patch },
    }));
  const opts = ANIM_TYPES.filter((x) => clip.kind === 'text' || !TEXT_ONLY_ANIMS.has(x)).map((x) => ({ value: x, label: t(`anim.${x}` as TKey) }));
  const active = a.in !== 'none' || a.out !== 'none';
  return (
    <Section title={t('inspector.anim')} defaultOpen={active || clip.kind === 'text'}>
      <Row label={t('anim.in')}>
        <Select<ClipAnimType> value={a.in} className="flex-1" onChange={(v) => set({ in: v })} options={opts} />
        {a.in !== 'none' && (
          <ScrubNumber
            value={a.inDur / fps}
            step={0.02}
            min={0.05}
            max={clip.duration / fps}
            digits={2}
            suffix=" s"
            width={60}
            onChange={(v, live) => !live && set({ inDur: Math.max(1, Math.round(v * fps)) })}
          />
        )}
      </Row>
      <Row label={t('anim.out')}>
        <Select<ClipAnimType> value={a.out} className="flex-1" onChange={(v) => set({ out: v })} options={opts} />
        {a.out !== 'none' && (
          <ScrubNumber
            value={a.outDur / fps}
            step={0.02}
            min={0.05}
            max={clip.duration / fps}
            digits={2}
            suffix=" s"
            width={60}
            onChange={(v, live) => !live && set({ outDur: Math.max(1, Math.round(v * fps)) })}
          />
        )}
      </Row>
    </Section>
  );
}

function AudioSection({ clip, ids }: { clip: Clip; ids: string[] }) {
  const t = useT();
  const fps = useSettings().fps;
  const [normTarget, setNormTarget] = useState(-14);
  const [busy, setBusy] = useState(false);
  return (
    <Section title={t('inspector.audio')}>
      <Row label={t('prop.volume')}>
        <ScrubNumber
          value={gainToDb(clip.props.volume)}
          step={0.1}
          min={-60}
          max={24}
          digits={1}
          suffix=" dB"
          onBegin={begin}
          onEnd={end}
          onChange={(v, live) => A.setClipProp(ids, 'volume', v <= -60 ? 0 : dbToGain(v), live)}
        />
      </Row>
      <Row label={t('prop.pan')}>
        <ScrubNumber value={clip.props.pan} step={0.01} min={-1} max={1} digits={2} onBegin={begin} onEnd={end} onChange={(v, live) => A.setClipProp(ids, 'pan', v, live)} />
      </Row>
      <Row label={t('audio.fadeIn')}>
        <ScrubNumber
          value={clip.fadeIn / fps}
          step={0.02}
          min={0}
          max={clip.duration / fps}
          digits={2}
          suffix=" s"
          onBegin={begin}
          onEnd={end}
          onChange={(v, live) => A.updateClips(ids, t('undo.property'), (c) => ({ ...c, fadeIn: Math.round(v * fps) }), live)}
        />
      </Row>
      <Row label={t('audio.fadeOut')}>
        <ScrubNumber
          value={clip.fadeOut / fps}
          step={0.02}
          min={0}
          max={clip.duration / fps}
          digits={2}
          suffix=" s"
          onBegin={begin}
          onEnd={end}
          onChange={(v, live) => A.updateClips(ids, t('undo.property'), (c) => ({ ...c, fadeOut: Math.round(v * fps) }), live)}
        />
      </Row>
      <Row label={t('audio.normalize')} title={t('norm.tip')}>
        <Select<number> value={normTarget} className="flex-1" onChange={setNormTarget} options={LOUDNESS_TARGETS} />
        <button
          className="shrink-0 rounded-md border border-line bg-bg3 px-2 py-0.5 hover:border-accent disabled:opacity-50"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await normalizeClips(ids, normTarget);
            } finally {
              setBusy(false);
            }
          }}
        >
          {t('norm.button')}
        </button>
      </Row>
    </Section>
  );
}

function ProjectInfo() {
  const t = useT();
  const s = useSettings();
  const tl = useTimeline();
  const media = useProjectStore((st) => st.project.media);
  return (
    <div className="flex h-full flex-col overflow-y-auto p-3.5 text-fg2">
      <div className="zc-display text-[1.22rem] font-bold text-fg">{t('inspector.projectTitle')}</div>
      <div className="mb-4 mt-1 leading-relaxed text-fg3">{t('inspector.empty')}</div>
      <div className="grid grid-cols-2 gap-1.5">
        {[
          [t('settings.resolution'), `${s.width}×${s.height}`],
          [t('settings.fps'), `${s.fps}`],
          ['Clips', `${Object.keys(tl.clips).length}`],
          [t('tab.media'), `${Object.keys(media).length}`],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl border border-[rgb(var(--zc-skin-hi)/0.05)] bg-bg2/70 px-3 py-2">
            <div className="text-[0.84rem] text-fg3">{k}</div>
            <div className="zc-display text-[1.2rem] font-semibold tabular-nums text-fg">{v}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
