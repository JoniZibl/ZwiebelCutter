import { DEFAULT_PROPS } from '../../core/defaults';
import { propAt } from '../../core/keyframes';
import { formatTimecode, gainToDb, dbToGain } from '../../core/time';
import { clipEnd } from '../../core/timelineOps';
import type { AnimatableProp, BlendMode, Clip, Easing, TextStyle, TransitionType } from '../../core/types';
import { engine } from '../../engine/playbackEngine';
import { useT, type TKey } from '../../i18n';
import * as A from '../../state/actions';
import { usePlaybackStore } from '../../state/playbackStore';
import { useProjectStore, useSettings, useTimeline } from '../../state/projectStore';
import { useUiStore } from '../../state/uiStore';
import { Row, ScrubNumber, Section, Select, Toggle } from '../common/controls';
import { Icon } from '../common/Icon';
import { GraphEditor } from './GraphEditor';

const begin = () => useProjectStore.getState().beginGesture();
const end = () => useProjectStore.getState().endGesture('Eigenschaft');

/** Eigenschaftszeile mit Keyframe-Raute und Navigation */
function PropRow({ clip, ids, prop, label, step = 1, min, max, digits = 1, scale = 1, suffix = '' }: { clip: Clip; ids: string[]; prop: AnimatableProp; label: string; step?: number; min?: number; max?: number; digits?: number; scale?: number; suffix?: string }) {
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
      <ScrubNumber value={value} step={step} min={min} max={max} digits={digits} scale={scale} suffix={suffix} onBegin={begin} onEnd={end} onChange={(v, live) => A.setClipProp(ids, prop, v, live)} />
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
      <div className="border-b border-line px-2 py-1.5">
        <div className="truncate font-semibold">{clip.kind === 'text' ? clip.text?.text.split('\n')[0] : clip.name || m?.name}</div>
        <div className="text-[11px] text-fg3">
          {clips.length > 1 ? t('inspector.multi', { n: clips.length }) + ' · ' : ''}
          {formatTimecode(clip.duration, fps)} · {m ? `${m.width || ''}${m.width ? '×' : ''}${m.height || ''} ${m.videoCodec ?? m.audioCodec ?? ''}` : t(`clip.kind.${clip.kind}` as TKey)}
        </div>
      </div>

      {visual.length > 0 && (
        <>
          {clip.kind === 'text' && clip.text && <TextSection clip={clip} />}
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
              <button className={`rounded-md px-2 py-0.5 ${clip.flipH ? 'bg-accent/25 text-accent' : 'bg-bg3 hover:bg-bg4'}`} onClick={() => A.updateClips(vIds, t('undo.property'), (c) => ({ ...c, flipH: !clip.flipH }))}>
                ⇋ {t('prop.flipH')}
              </button>
              <button className={`rounded-md px-2 py-0.5 ${clip.flipV ? 'bg-accent/25 text-accent' : 'bg-bg3 hover:bg-bg4'}`} onClick={() => A.updateClips(vIds, t('undo.property'), (c) => ({ ...c, flipV: !clip.flipV }))}>
                ⇵ {t('prop.flipV')}
              </button>
            </Row>
            {!easy && (
              <Row label={t('prop.blend')}>
                <Select<BlendMode>
                  value={clip.blendMode}
                  className="flex-1"
                  onChange={(v) => A.updateClips(vIds, t('undo.property'), (c) => ({ ...c, blendMode: v }))}
                  options={[
                    { value: 'normal', label: 'Normal' },
                    { value: 'add', label: t('blend.add') },
                    { value: 'screen', label: t('blend.screen') },
                    { value: 'multiply', label: t('blend.multiply') },
                  ]}
                />
              </Row>
            )}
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
          <Section title={t('inspector.effects')} defaultOpen={false}>
            <PropRow clip={clip} ids={vIds} prop="blur" label={t('fx.gaussianBlur')} step={0.2} min={0} max={200} digits={1} suffix=" px" />
            <PropRow clip={clip} ids={vIds} prop="vignette" label={t('fx.vignette')} step={0.005} scale={100} min={0} max={1} digits={0} suffix=" %" />
          </Section>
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
            <Toggle checked={clip.reverse} onChange={(v) => A.updateClips([...vIds, ...aIds], t('undo.property'), (c) => ({ ...c, reverse: v }))} />
          </Row>
          <Row label={t('clip.preservePitch')}>
            <Toggle checked={clip.preservePitch !== false} onChange={(v) => A.updateClips([...vIds, ...aIds], t('undo.property'), (c) => ({ ...c, preservePitch: v }))} />
          </Row>
          <Row label={t('clip.freeze')}>
            <Toggle checked={clip.freeze} onChange={(v) => A.updateClips([clip.id], t('undo.property'), (c) => ({ ...c, freeze: v }))} />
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
        onChange={(v) => set(v ? { type: v as TransitionType, duration: tr?.duration ?? Math.min(fps, Math.floor(clip.duration / 2)) } : null)}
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
  const set = (patch: Partial<TextStyle>, live = false) => A.updateClips([clip.id], t('undo.text'), (c) => ({ ...c, name: (patch.text ?? c.text!.text).split('\n')[0], text: { ...c.text!, ...patch } }), live);
  return (
    <Section title={t('inspector.text')}>
      <textarea
        className="zc-input mb-1 w-full resize-y"
        rows={3}
        value={s.text}
        onFocus={begin}
        onBlur={() => useProjectStore.getState().endGesture(t('undo.text'))}
        onChange={(e) => set({ text: e.target.value }, true)}
        onKeyDown={(e) => e.stopPropagation()}
      />
      <Row label={t('text.font')}>
        <Select
          value={s.fontFamily}
          className="flex-1"
          onChange={(v) => set({ fontFamily: v })}
          options={[
            { value: 'Inter, system-ui, sans-serif', label: 'Sans Serif' },
            { value: 'Georgia, "Times New Roman", serif', label: 'Serif' },
            { value: '"JetBrains Mono", Consolas, monospace', label: 'Monospace' },
            { value: 'Impact, "Arial Black", sans-serif', label: 'Impact' },
            { value: '"Comic Sans MS", "Comic Neue", cursive', label: 'Handschrift' },
          ]}
        />
      </Row>
      <Row label={t('text.size')}>
        <ScrubNumber value={s.fontSize} min={4} max={1000} digits={0} onBegin={begin} onEnd={end} onChange={(v, live) => set({ fontSize: Math.round(v) }, live)} />
        <Select<number> value={s.fontWeight} onChange={(v) => set({ fontWeight: v })} options={[300, 400, 500, 700, 900].map((w) => ({ value: w, label: String(w) }))} />
        <button className={`rounded-md px-1.5 italic ${s.italic ? 'bg-accent/25 text-accent' : 'bg-bg3'}`} onClick={() => set({ italic: !s.italic })}>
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
        <ScrubNumber value={s.shadowBlur} min={0} max={100} digits={0} title={t('text.shadowBlur')} onBegin={begin} onEnd={end} onChange={(v, live) => set({ shadowBlur: Math.round(v), shadowOffsetX: s.shadowOffsetX || 0, shadowOffsetY: s.shadowOffsetY || (v > 0 ? 4 : 0) }, live)} />
      </Row>
      <Row label={t('text.background')}>
        <Toggle checked={!!s.background} onChange={(v) => set({ background: v ? 'rgba(0,0,0,0.6)' : '' })} />
        {s.background && <ScrubNumber value={s.backgroundPadding} min={0} max={200} digits={0} onBegin={begin} onEnd={end} onChange={(v, live) => set({ backgroundPadding: Math.round(v) }, live)} />}
      </Row>
    </Section>
  );
}

function AudioSection({ clip, ids }: { clip: Clip; ids: string[] }) {
  const t = useT();
  const fps = useSettings().fps;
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
        <ScrubNumber value={clip.fadeIn / fps} step={0.02} min={0} max={clip.duration / fps} digits={2} suffix=" s" onBegin={begin} onEnd={end} onChange={(v, live) => A.updateClips(ids, t('undo.property'), (c) => ({ ...c, fadeIn: Math.round(v * fps) }), live)} />
      </Row>
      <Row label={t('audio.fadeOut')}>
        <ScrubNumber value={clip.fadeOut / fps} step={0.02} min={0} max={clip.duration / fps} digits={2} suffix=" s" onBegin={begin} onEnd={end} onChange={(v, live) => A.updateClips(ids, t('undo.property'), (c) => ({ ...c, fadeOut: Math.round(v * fps) }), live)} />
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
    <div className="h-full overflow-y-auto p-3 text-fg2">
      <div className="mb-3 text-fg3">{t('inspector.empty')}</div>
      <div className="space-y-1">
        <div>
          {t('settings.resolution')}: <span className="text-fg">{s.width}×{s.height}</span>
        </div>
        <div>
          {t('settings.fps')}: <span className="text-fg">{s.fps}</span>
        </div>
        <div>
          Clips: <span className="text-fg">{Object.keys(tl.clips).length}</span> · {t('tab.media')}: <span className="text-fg">{Object.keys(media).length}</span>
        </div>
      </div>
    </div>
  );
}
