import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { engine } from '../../engine/playbackEngine';
import { firstCut, musicMedia, useFirstCut, visualMedia, type CutLength, type FirstCutOpts } from '../../state/firstCut';
import { useProjectStore } from '../../state/projectStore';
import { toast } from '../../state/toastStore';
import { ui } from '../../state/uiStore';
import { activeTimelineView } from '../timeline/timelineView';
import { Icon } from '../common/Icon';
import { sound } from '../sounds';
import { rem } from '../scale';

/** Segment-Auswahl im Stil der App */
function Seg<T extends string | number>({ value, options, onChange, testid }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; testid?: string }) {
  return (
    <div className="flex rounded-full bg-bg3 p-1" data-testid={testid}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          data-value={o.value}
          className={`h-8 flex-1 rounded-full px-3 text-[0.95rem] font-semibold transition-colors ${o.value === value ? 'zc-primary' : 'text-fg2 hover:text-fg'}`}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function FirstCutDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const media = useProjectStore((s) => s.project.media);
  const hasClips = useProjectStore((s) => Object.keys(s.project.timelines[s.project.activeTimelineId]?.clips ?? {}).length > 0);
  const visuals = useMemo(() => visualMedia(), [media]);
  const music = useMemo(() => musicMedia(), [media]);
  const [musicId, setMusicId] = useState<string>(music[0]?.id ?? '');
  const [length, setLength] = useState<CutLength>(music.length ? 'music' : 30);
  const [pace, setPace] = useState<FirstCutOpts['pace']>('lively');
  const [mode, setMode] = useState<FirstCutOpts['mode']>('replace');
  const stage = useFirstCut((s) => s.stage);
  const progress = useFirstCut((s) => s.progress);
  const current = useFirstCut((s) => s.current);
  const busy = !!stage;

  useEffect(() => {
    if (!musicId && length === 'music') setLength(30);
  }, [musicId, length]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose, busy]);

  const go = async () => {
    const n = await firstCut({ mediaIds: visuals.map((m) => m.id), musicId: musicId || null, length, pace, mode: hasClips ? mode : 'replace' });
    if (!n) return;
    onClose();
    engine.seek(0);
    requestAnimationFrame(() => activeTimelineView?.fit());
    sound.done();
    toast(t('fc.done', { n }), 'info', { label: t('fc.undo'), run: () => useProjectStore.getState().undo() });
  };

  const lengths: { value: CutLength; label: string }[] = [
    ...(musicId ? [{ value: 'music' as CutLength, label: t('fc.lenMusic') }] : []),
    { value: 15, label: '15 s' },
    { value: 30, label: '30 s' },
    { value: 60, label: '60 s' },
  ];
  const stageLabel = stage === 'beats' ? t('fc.stageBeats') : stage === 'analyze' ? t('fc.stageAnalyze', { name: current }) : t('fc.stageBuild');

  return (
    <div className="zc-fade fixed inset-0 z-[100] flex items-center justify-center bg-[rgb(10_2_10/0.6)] backdrop-blur-[6px]" onPointerDown={() => !busy && onClose()}>
      <div
        data-testid="firstcut-dialog"
        className="zc-card zc-pop flex max-h-[88vh] flex-col overflow-hidden !rounded-[24px] !shadow-[0_30px_80px_-20px_rgb(0_0_0/0.85),inset_0_1px_0_rgb(var(--zc-skin-hi)/0.08)]"
        style={{ width: rem(460), maxWidth: '94vw' }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="relative px-6 pb-4 pt-6">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_90%_at_0%_0%,rgb(var(--zc-accent)/0.22),transparent_60%)]" />
          <div className="relative flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-accent/20 text-accenthi">
              <Icon name="magic" size={22} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="zc-display text-[1.55rem] font-bold leading-tight tracking-[-0.02em]">{t('fc.title')}</div>
              <div className="mt-1 text-[0.98rem] leading-snug text-fg2">{t('fc.intro', { n: visuals.length })}</div>
            </div>
            {!busy && (
              <button className="flex h-8 w-8 items-center justify-center rounded-full text-fg3 hover:bg-bg3 hover:text-fg" onClick={onClose}>
                <Icon name="close" />
              </button>
            )}
          </div>
        </div>

        <div className="min-h-0 overflow-y-auto px-6 pb-6">
          {!visuals.length ? (
            <div className="rounded-2xl bg-bg3 p-4 text-fg2">{t('fc.noMedia')}</div>
          ) : busy ? (
            <div className="py-6" data-testid="firstcut-progress">
              <div className="mb-2 truncate text-[1rem] font-semibold">{stageLabel}</div>
              <div className="h-2 overflow-hidden rounded-full bg-bg3">
                <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${Math.round(progress * 100)}%` }} />
              </div>
              <div className="mt-3 text-[0.9rem] text-fg3">{t('fc.local')}</div>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="text-[0.92rem] font-semibold text-fg2">{t('fc.music')}</span>
                <select data-testid="firstcut-music" className="h-10 rounded-xl bg-bg3 px-3 text-[1rem] outline-none focus-visible:ring-2 focus-visible:ring-accent" value={musicId} onChange={(e) => setMusicId(e.target.value)}>
                  <option value="">{t('fc.noMusic')}</option>
                  {music.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
                {!music.length && <span className="text-[0.86rem] text-fg3">{t('fc.musicHint')}</span>}
              </label>
              <div className="flex flex-col gap-1.5">
                <span className="text-[0.92rem] font-semibold text-fg2">{t('fc.length')}</span>
                <Seg value={length} options={lengths} onChange={setLength} testid="firstcut-length" />
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="text-[0.92rem] font-semibold text-fg2">{t('fc.pace')}</span>
                <Seg value={pace} options={[{ value: 'calm', label: t('fc.calm') }, { value: 'lively', label: t('fc.lively') }]} onChange={setPace} testid="firstcut-pace" />
              </div>
              {hasClips && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-[0.92rem] font-semibold text-fg2">{t('fc.timeline')}</span>
                  <Seg value={mode} options={[{ value: 'replace', label: t('fc.replace') }, { value: 'append', label: t('fc.append') }]} onChange={setMode} testid="firstcut-mode" />
                </div>
              )}
              <button data-testid="firstcut-go" className="zc-primary zc-display mt-1 flex h-12 items-center justify-center gap-2 rounded-full text-[1.1rem] font-bold" onClick={() => void go()}>
                <Icon name="magic" size={16} /> {t('fc.go')}
              </button>
              <div className="-mt-1 text-center text-[0.86rem] text-fg3">{t('fc.how')}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export const openFirstCut = () => ui().set({ dialog: 'firstCut' });
