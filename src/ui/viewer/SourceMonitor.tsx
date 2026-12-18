/**
 * Quellmonitor: zeigt ein einzelnes Medium aus dem Media Pool mit eigenen
 * In/Out-Punkten. Verwendet das native Videoelement (Wiedergabe per Browser-
 * Decoder); Clips werden mit dem gewählten Bereich in die Timeline übernommen.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatTimecode } from '../../core/time';
import { timelineDuration } from '../../core/timelineOps';
import { useT } from '../../i18n';
import { mediaSources } from '../../media/registry';
import { clipsForMedia, placeClips } from '../../state/actions';
import { useAvailable } from '../../state/mediaStore';
import { playback } from '../../state/playbackStore';
import { getTimeline, useProjectStore, useSettings } from '../../state/projectStore';
import { useUiStore } from '../../state/uiStore';
import { IconButton } from '../common/controls';

export function SourceMonitor() {
  const t = useT();
  const id = useUiStore((s) => s.sourceMediaId);
  const m = useProjectStore((s) => (id ? s.project.media[id] : undefined));
  const available = useAvailable(id ?? '');
  const fps = useSettings().fps;
  const ref = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(0);
  const [inP, setIn] = useState<number | null>(null);
  const [outP, setOut] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const url = useMemo(() => {
    if (!id || !available) return null;
    const b = mediaSources.getBlob(id);
    return b ? URL.createObjectURL(b) : null;
  }, [id, available]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  useEffect(() => {
    setIn(null);
    setOut(null);
    setTime(0);
  }, [id]);

  const add = (insertAt: 'playhead' | 'end') => {
    if (!m) return;
    const start = insertAt === 'end' ? timelineDuration(getTimeline()) : playback().frame;
    const tl = getTimeline();
    const v = tl.tracks.find((x) => x.kind === 'video')!.id;
    const a = tl.tracks.find((x) => x.kind === 'audio')!.id;
    const clips = clipsForMedia(m, start, v, a, inP ?? 0, outP ?? undefined);
    useProjectStore.getState().commitTimeline(t('undo.addClip'), (cur) => placeClips(cur, clips, false));
  };

  if (!m) return <div className="flex h-full items-center justify-center bg-bg0 p-4 text-center text-fg3">{t('source.empty')}</div>;
  const dur = m.duration || 1;
  return (
    <div className="flex h-full min-h-0 flex-col bg-bg0">
      <div className="flex h-6 shrink-0 items-center border-b border-line/70 px-2 text-[0.88rem] text-fg2">
        <span className="flex-1 truncate">
          {t('source.title')}: {m.name}
        </span>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center bg-black">
        {m.kind === 'image' && url ? (
          <img src={url} className="max-h-full max-w-full" />
        ) : url ? (
          <video
            ref={ref}
            src={url}
            className="max-h-full max-w-full"
            onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onKeyDown={(e) => e.stopPropagation()}
          />
        ) : (
          <span className="text-danger">{t('media.missing')}</span>
        )}
      </div>
      {m.kind !== 'image' && (
        <div
          className="relative h-3 shrink-0 cursor-pointer bg-bg2"
          onPointerDown={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const seek = (x: number) => {
              const tt = Math.max(0, Math.min(1, (x - r.left) / r.width)) * dur;
              if (ref.current) ref.current.currentTime = tt;
              setTime(tt);
            };
            seek(e.clientX);
            const mv = (ev: PointerEvent) => seek(ev.clientX);
            const up = () => (window.removeEventListener('pointermove', mv), window.removeEventListener('pointerup', up));
            window.addEventListener('pointermove', mv);
            window.addEventListener('pointerup', up);
          }}
        >
          {(inP != null || outP != null) && <div className="absolute inset-y-0 bg-accent/30" style={{ left: `${((inP ?? 0) / dur) * 100}%`, right: `${100 - ((outP ?? dur) / dur) * 100}%` }} />}
          <div className="absolute inset-y-0 w-px bg-danger" style={{ left: `${(time / dur) * 100}%` }} />
        </div>
      )}
      <div className="flex h-8 shrink-0 items-center gap-1 border-t border-line bg-bg2 px-2">
        <span className="tc w-[7.2rem] text-accenthi">{formatTimecode(Math.round(time * fps), fps)}</span>
        {m.kind !== 'image' && (
          <>
            <IconButton icon={playing ? 'pause' : 'play'} title={t('cmd.playPause')} onClick={() => (ref.current?.paused ? ref.current.play() : ref.current?.pause())} />
            <button className="h-6 rounded-md px-1.5 font-semibold text-fg2 hover:bg-bg4" title={t('cmd.inPoint')} onClick={() => setIn(time)}>
              I
            </button>
            <button className="h-6 rounded-md px-1.5 font-semibold text-fg2 hover:bg-bg4" title={t('cmd.outPoint')} onClick={() => setOut(time)}>
              O
            </button>
          </>
        )}
        <div className="flex-1" />
        <button className="h-6 rounded-md bg-bg3 px-2 hover:bg-bg4" onClick={() => add('playhead')} title={t('source.overwriteTip')}>
          {t('source.overwrite')}
        </button>
        <button className="h-6 rounded-md bg-accent px-2 text-white hover:bg-accent2" onClick={() => add('end')}>
          {t('source.append')}
        </button>
      </div>
    </div>
  );
}
