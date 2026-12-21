/** Inspector-Bereich „Automatisch“: Pausen entfernen, Szenen erkennen (später: Untertitel, Freistellen, Reframe) */
import { useEffect, useState } from 'react';
import type { Clip } from '../../core/types';
import { useT } from '../../i18n';
import { useUiStore } from '../../state/uiStore';
const useUiLang = () => useUiStore((s) => s.lang);
import { denoiseClip, findSilence, groupOf, removeSilence, splitAtScenes, useAutoStore } from '../../state/autoEdit';
import { getTimeline, useProjectStore } from '../../state/projectStore';
import { toast } from '../../state/toastStore';
import { Icon } from '../common/Icon';
import { Button, Row, ScrubNumber, Section, Select, Toggle } from '../common/controls';
import { autoSubtitles, WHISPER_SIZES } from '../../state/transcribe';
import { fitMusicToVideo } from '../../state/magic13';
import { autoDuck, beatMarkers, detectBeats, musicClipIn, syncToBeats } from '../../state/beats';
import { autoReframe, removeBackground, removeMatte, updateMatte } from '../../state/vision';

export function AutoSection({ clip, ids }: { clip: Clip; ids: string[] }) {
  const t = useT();
  const media = useProjectStore((s) => s.project.media);
  const opts = useAutoStore((s) => s.silence);
  const sens = useAutoStore((s) => s.sceneSensitivity);
  const busy = useAutoStore((s) => s.busy[clip.id]);
  const settings = useProjectStore((s) => s.project.settings);
  const strength = useAutoStore((s) => s.denoiseStrength);
  const [found, setFound] = useState<[number, number][] | null | 'loading'>('loading');
  const [working, setWorking] = useState(false);
  const usable = clip.kind === 'media' && !clip.reverse && !clip.freeze;
  const group = usable ? groupOf(getTimeline(), clip) : [];
  const hasAudio = group.some((c) => c.mediaId && media[c.mediaId]?.hasAudio);
  const hasVideo = !!(clip.mediaId && media[clip.mediaId]?.hasVideo && media[clip.mediaId]?.kind === 'video');
  // Vorschau: wie viele Pausen würden entfernt?
  useEffect(() => {
    if (!hasAudio) return;
    let live = true;
    setFound('loading');
    const h = setTimeout(() => void findSilence(clip.id, opts).then((r) => live && setFound(r)), 150);
    return () => {
      live = false;
      clearTimeout(h);
    };
  }, [clip.id, clip.sourceIn, clip.duration, opts, hasAudio]);
  const music = musicClipIn(getTimeline(), ids.length ? ids : [clip.id]);
  if (!music && (!usable || (!hasAudio && !hasVideo))) return null;
  const set = (p: Partial<typeof opts>) => useAutoStore.getState().set({ silence: { ...opts, ...p } });
  const total = Array.isArray(found) ? found.reduce((s, [a, b]) => s + b - a, 0) : 0;
  return (
    <Section title={t('auto.section')} icon="magic" defaultOpen={false}>
      {music && <MusicPart music={music} ids={ids} />}
      {usable && hasAudio && (
        <>
          <div className="px-1 pb-0.5 font-semibold">{t('auto.silence')}</div>
          <Row label={t('auto.threshold')} title={t('auto.thresholdTip')}>
            <ScrubNumber value={opts.thresholdDb} step={0.2} min={-42} max={-12} digits={0} suffix=" dB" onChange={(v) => set({ thresholdDb: v })} />
          </Row>
          <Row label={t('auto.minPause')}>
            <ScrubNumber value={opts.minSilence} step={0.01} min={0.2} max={3} digits={2} suffix=" s" onChange={(v) => set({ minSilence: v })} />
          </Row>
          <Row label={t('auto.padding')} title={t('auto.paddingTip')}>
            <ScrubNumber value={opts.padding} step={0.005} min={0} max={0.5} digits={2} suffix=" s" onChange={(v) => set({ padding: v })} />
          </Row>
          <p className="px-1 text-[0.88rem] text-fg3" data-testid="silence-preview">
            {found === 'loading' ? t('auto.analyzing') : found === null ? t('auto.noWave') : found.length ? t('auto.found', { n: found.length, s: total.toFixed(1) }) : t('auto.noneFound')}
          </p>
          <Button
            className="mx-1 my-1.5 w-[calc(100%-0.5rem)] justify-center"
            disabled={working || !Array.isArray(found) || !found.length}
            onClick={async () => {
              setWorking(true);
              await removeSilence(ids.length ? ids : [clip.id]).finally(() => setWorking(false));
            }}
            data-testid="silence-remove"
          >
            {t('auto.removeSilence')}
          </Button>
          <div className="px-1 pb-0.5 pt-1 font-semibold">{t('auto.denoise')}</div>
          <Row label={t('auto.strength')}>
            <ScrubNumber value={strength} step={0.005} min={0.2} max={1} scale={100} digits={0} suffix=" %" onChange={(v) => useAutoStore.getState().set({ denoiseStrength: v })} />
          </Row>
          {busy?.kind === 'denoise' ? (
            <Progress label={t('auto.denoising', { p: Math.round(busy.progress * 100) })} p={busy.progress} />
          ) : (
            <Button className="mx-1 my-1.5 w-[calc(100%-0.5rem)] justify-center" disabled={!!busy} onClick={() => void denoiseClip(clip.id)} data-testid="denoise">
              {t('auto.denoiseRun')}
            </Button>
          )}
          <p className="px-1 text-[0.88rem] text-fg3">{t('auto.denoiseHint')}</p>
          <SubsPart clipId={clip.id} busy={busy} />
        </>
      )}
      {usable && hasVideo && (
        <>
          <div className="px-1 pb-0.5 pt-1 font-semibold">{t('auto.scenes')}</div>
          <Row label={t('auto.sensitivity')}>
            <ScrubNumber value={sens} step={0.005} min={0} max={1} scale={100} digits={0} suffix=" %" onChange={(v) => useAutoStore.getState().set({ sceneSensitivity: v })} />
          </Row>
          {busy?.kind === 'scenes' ? (
            <Progress label={t('auto.scanning', { p: Math.round(busy.progress * 100) })} p={busy.progress} />
          ) : (
            <Button className="mx-1 my-1.5 w-[calc(100%-0.5rem)] justify-center" disabled={!!busy} onClick={() => void splitAtScenes(clip.id)} data-testid="scenes-split">
              {t('auto.splitScenes')}
            </Button>
          )}
          <p className="px-1 text-[0.88rem] text-fg3">{t('auto.scenesHint')}</p>
          <VisionPart clip={clip} busy={busy} aspectDiffers={Math.abs(settings.width / settings.height - (media[clip.mediaId!]?.width ?? 1) / (media[clip.mediaId!]?.height ?? 1)) > 0.02} />
        </>
      )}
    </Section>
  );
}

function MusicPart({ music, ids }: { music: Clip; ids: string[] }) {
  const t = useT();
  const m = useProjectStore((s) => (music.mediaId ? s.project.media[music.mediaId] : undefined));
  const busy = useAutoStore((s) => s.busy[music.id]);
  const [every, setEvery] = useState(1);
  const [duck, setDuck] = useState(-14);
  const tl = getTimeline();
  const others = ids.filter((id) => id !== music.id && tl.clips[id] && tl.tracks.find((x) => x.id === tl.clips[id].trackId)?.kind === 'video' && !(music.linkId && tl.clips[id].linkId === music.linkId));
  const wide = 'mx-1 my-1.5 w-[calc(100%-0.5rem)] justify-center';
  return (
    <>
      <div className="px-1 pb-0.5 font-semibold">{t('beat.section')}</div>
      {busy?.kind === 'beats' ? (
        <Progress label={t('beat.analyzing', { p: Math.round(busy.progress * 100) })} p={busy.progress} />
      ) : !m?.beats ? (
        <Button className={wide} disabled={!!busy} onClick={() => void detectBeats(music.id)} data-testid="beat-detect">
          {t('beat.detect')}
        </Button>
      ) : (
        <>
          <p className="px-1 text-[0.88rem] text-fg2" data-testid="beat-bpm">
            {t('beat.bpm', { bpm: Math.round(m.beats.bpm) })}
            {m.beats.confidence < 0.15 ? ` – ${t('beat.unsure')}` : ''}
          </p>
          <Row label={t('beat.every')}>
            <Select className="w-full" value={every} onChange={setEvery} options={[1, 2, 4, 8].map((n) => ({ value: n, label: n === 1 ? t('beat.every1') : t('beat.everyN', { n }) }))} />
          </Row>
          <div className="flex gap-1 px-1 py-1">
            <Button className="flex-1 justify-center" onClick={() => beatMarkers(music.id, every)} data-testid="beat-markers">
              {t('beat.markers')}
            </Button>
            <Button className="flex-1 justify-center" onClick={() => void detectBeats(music.id)}>
              {t('vision.recompute')}
            </Button>
          </div>
          <Button
            className={wide}
            disabled={!others.length}
            onClick={() => {
              const n = syncToBeats(music.id, others, every);
              if (n) toast(t('beat.synced', { n }));
            }}
            data-testid="beat-sync"
          >
            {t('beat.sync', { n: others.length })}
          </Button>
          {!others.length && <p className="px-1 text-[0.88rem] text-fg3">{t('beat.syncHint')}</p>}
        </>
      )}
      <Button className={wide} disabled={!!busy} onClick={() => void fitMusicToVideo(music.id)} data-testid="music-fit" title={t('mf.tip')}>
        {t('mf.go')}
      </Button>
      <div className="px-1 pb-0.5 pt-1 font-semibold">{t('duck.section')}</div>
      <Row label={t('duck.amount')}>
        <ScrubNumber value={duck} step={0.2} min={-30} max={-3} digits={0} suffix=" dB" onChange={setDuck} />
      </Row>
      <Button className={wide} onClick={() => void autoDuck(music.id, duck)} data-testid="duck-run">
        {t('duck.run')}
      </Button>
      <p className="px-1 pb-1 text-[0.88rem] text-fg3">{t('duck.hint')}</p>
    </>
  );
}

const LANGS = ['de', 'en', 'fr', 'es', 'it', 'nl', 'pl', 'tr', 'pt', 'ru', 'uk', 'ar'];

function SubsPart({ clipId, busy }: { clipId: string; busy?: { kind: string; progress: number } }) {
  const t = useT();
  const model = useAutoStore((s) => s.subModel);
  const lang = useAutoStore((s) => s.subLang);
  const stage = useAutoStore((s) => s.subStage);
  const karaoke = useAutoStore((s) => s.subKaraoke);
  const set = useAutoStore.getState().set;
  const names = new Intl.DisplayNames([useUiLang()], { type: 'language' });
  return (
    <>
      <div className="px-1 pb-0.5 pt-1 font-semibold">{t('subs.section')}</div>
      <Row label={t('subs.model')}>
        <Select className="w-full" value={model} onChange={(v) => set({ subModel: v })} options={(['tiny', 'base', 'small'] as const).map((m) => ({ value: m, label: t(`subs.${m}`, { mb: WHISPER_SIZES[m] }) }))} />
      </Row>
      <Row label={t('subs.lang')}>
        <Select className="w-full" value={lang ?? ''} onChange={(v) => set({ subLang: v || null })} options={[...LANGS.map((l) => ({ value: l, label: names.of(l) ?? l })), { value: '', label: t('subs.auto') }]} />
      </Row>
      <Row label={t('karaoke.label')} title={t('karaoke.tip')}>
        <Toggle checked={karaoke} onChange={(v) => set({ subKaraoke: v })} />
      </Row>
      {busy?.kind === 'subs' ? (
        <Progress label={t(`subs.${stage ?? 'decode'}`, { p: Math.round(busy.progress * 100) })} p={busy.progress} />
      ) : (
        <Button className="mx-1 my-1.5 w-[calc(100%-0.5rem)] justify-center" disabled={!!busy} onClick={() => void autoSubtitles(clipId)} data-testid="subs-run">
          <Icon name="magic" size={14} className="text-accenthi" />
          {t('subs.run')}
        </Button>
      )}
      <p className="px-1 text-[0.88rem] text-fg3">{t('subs.hint')}</p>
    </>
  );
}

const beginG = () => useProjectStore.getState().beginGesture();
const endG = () => useProjectStore.getState().endGesture('Maske');

function VisionPart({ clip, busy, aspectDiffers }: { clip: Clip; busy?: { kind: string; progress: number }; aspectDiffers: boolean }) {
  const t = useT();
  const mt = clip.matte;
  const wide = 'mx-1 my-1.5 w-[calc(100%-0.5rem)] justify-center';
  return (
    <>
      <div className="px-1 pb-0.5 pt-1 font-semibold">{t('vision.bg')}</div>
      {busy?.kind === 'matte' ? (
        <Progress label={t('vision.matting', { p: Math.round(busy.progress * 100) })} p={busy.progress} />
      ) : mt ? (
        <>
          <Row label={t('vision.active')}>
            <Toggle checked={mt.enabled} onChange={(v) => updateMatte(clip.id, { enabled: v })} />
          </Row>
          <Row label={t('vision.threshold')} title={t('vision.thresholdTip')}>
            <ScrubNumber value={mt.threshold} step={0.005} min={0.05} max={0.95} scale={100} digits={0} suffix=" %" onBegin={beginG} onEnd={endG} onChange={(v, live) => updateMatte(clip.id, { threshold: v }, live)} />
          </Row>
          <Row label={t('vision.feather')}>
            <ScrubNumber value={mt.feather} step={0.005} min={0} max={0.6} scale={100} digits={0} suffix=" %" onBegin={beginG} onEnd={endG} onChange={(v, live) => updateMatte(clip.id, { feather: v }, live)} />
          </Row>
          <Row label={t('vision.invert')} title={t('vision.invertTip')}>
            <Toggle checked={mt.invert} onChange={(v) => updateMatte(clip.id, { invert: v })} />
          </Row>
          <div className="flex gap-1 px-1">
            <Button className="flex-1 justify-center" disabled={!!busy} onClick={() => void removeBackground(clip.id)} data-testid="matte-redo">
              {t('vision.recompute')}
            </Button>
            <Button className="flex-1 justify-center" onClick={() => removeMatte(clip.id)} data-testid="matte-remove">
              {t('vision.removeMatte')}
            </Button>
          </div>
        </>
      ) : (
        <Button className={wide} disabled={!!busy} onClick={() => void removeBackground(clip.id)} data-testid="matte-run">
          <Icon name="magic" size={14} className="text-accenthi" />
          {t('vision.bgRun')}
        </Button>
      )}
      <p className="px-1 text-[0.88rem] text-fg3">{t('vision.bgHint')}</p>
      {aspectDiffers && (
        <>
          <div className="px-1 pb-0.5 pt-1 font-semibold">{t('vision.reframe')}</div>
          {busy?.kind === 'reframe' ? (
            <Progress label={t('vision.reframing', { p: Math.round(busy.progress * 100) })} p={busy.progress} />
          ) : (
            <Button className={wide} disabled={!!busy} onClick={() => void autoReframe(clip.id)} data-testid="reframe-run">
              <Icon name="magic" size={14} className="text-accenthi" />
          {t('vision.reframeRun')}
            </Button>
          )}
          <p className="px-1 text-[0.88rem] text-fg3">{t('vision.reframeHint')}</p>
        </>
      )}
    </>
  );
}

function Progress({ label, p }: { label: string; p: number }) {
  return (
    <div className="mx-1 my-1.5">
      <div className="mb-1 text-[0.88rem] text-fg2">{label}</div>
      <div className="h-1 overflow-hidden rounded bg-white/10">
        <div className="h-full bg-accent" style={{ width: `${p * 100}%` }} />
      </div>
    </div>
  );
}
