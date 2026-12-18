/** Inspector-Bereich „Bewegung verfolgen“: Clip folgt einem Objekt im Video darunter */
import { useState } from 'react';
import type { Clip } from '../../core/types';
import { useT } from '../../i18n';
import { useAutoStore } from '../../state/autoEdit';
import { getTimeline, useProjectStore } from '../../state/projectStore';
import { clearTracking, trackMotion, trackTarget } from '../../state/tracking';
import { Button, Row, ScrubNumber, Section } from '../common/controls';

export function TrackSection({ clip }: { clip: Clip }) {
  const t = useT();
  useProjectStore((s) => s.revision);
  const busy = useAutoStore((s) => s.busy[clip.id]);
  const [box, setBox] = useState(0.08);
  const target = trackTarget(getTimeline(), clip);
  if (!target) return null;
  const tracked = !!(clip.keyframes.x?.length && clip.keyframes.y?.length);
  return (
    <Section title={t('track.section')} defaultOpen={false}>
      <p className="px-1 pb-1 text-[0.88rem] text-fg3">{t('track.hint', { name: target.name })}</p>
      <Row label={t('track.box')} title={t('track.boxTip')}>
        <ScrubNumber value={box} step={0.001} min={0.03} max={0.25} scale={100} digits={0} suffix=" %" onChange={setBox} />
      </Row>
      {busy?.kind === 'track' ? (
        <div className="mx-1 my-1.5">
          <div className="mb-1 text-[0.88rem] text-fg2">{t('track.running', { p: Math.round(busy.progress * 100) })}</div>
          <div className="h-1 overflow-hidden rounded bg-white/10">
            <div className="h-full bg-accent" style={{ width: `${busy.progress * 100}%` }} />
          </div>
        </div>
      ) : (
        <div className="flex gap-1 px-1 py-1.5">
          <Button className="flex-1 justify-center" disabled={!!busy} onClick={() => void trackMotion(clip.id, box)} data-testid="track-run">
            {t('track.run')}
          </Button>
          {tracked && (
            <Button className="justify-center" onClick={() => clearTracking(clip.id)} data-testid="track-clear">
              {t('track.clear')}
            </Button>
          )}
        </div>
      )}
    </Section>
  );
}
