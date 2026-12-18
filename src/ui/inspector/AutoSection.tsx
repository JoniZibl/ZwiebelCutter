/** Inspector-Bereich „Automatisch“: Pausen entfernen, Szenen erkennen (später: Untertitel, Freistellen, Reframe) */
import { useEffect, useState } from 'react';
import type { Clip } from '../../core/types';
import { useT } from '../../i18n';
import { denoiseClip, findSilence, groupOf, removeSilence, splitAtScenes, useAutoStore } from '../../state/autoEdit';
import { getTimeline, useProjectStore } from '../../state/projectStore';
import { Button, Row, ScrubNumber, Section } from '../common/controls';

export function AutoSection({ clip, ids }: { clip: Clip; ids: string[] }) {
  const t = useT();
  const media = useProjectStore((s) => s.project.media);
  const opts = useAutoStore((s) => s.silence);
  const sens = useAutoStore((s) => s.sceneSensitivity);
  const busy = useAutoStore((s) => s.busy[clip.id]);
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
  if (!usable || (!hasAudio && !hasVideo)) return null;
  const set = (p: Partial<typeof opts>) => useAutoStore.getState().set({ silence: { ...opts, ...p } });
  const total = Array.isArray(found) ? found.reduce((s, [a, b]) => s + b - a, 0) : 0;
  return (
    <Section title={t('auto.section')} defaultOpen={false}>
      {hasAudio && (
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
        </>
      )}
      {hasVideo && (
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
        </>
      )}
    </Section>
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
