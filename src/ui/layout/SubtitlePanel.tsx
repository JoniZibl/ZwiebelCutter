/** Untertitel-Bereich im Titel-Tab: Import/Export, Liste mit Bearbeitung */
import { useMemo, useState } from 'react';
import { formatTimecode } from '../../core/time';
import { engine } from '../../engine/playbackEngine';
import { useT } from '../../i18n';
import { inHostFrame } from '../../platform/host';
import { usePlaybackStore } from '../../state/playbackStore';
import { useProjectStore, useTimeline } from '../../state/projectStore';
import { addSubtitleAtPlayhead, exportSrt, pickSubtitleFile, setSubtitleText, subtitleTracks } from '../../state/subtitles';
import { ui } from '../../state/uiStore';
import { Icon } from '../common/Icon';

export function SubtitlePanel() {
  const t = useT();
  const tl = useTimeline();
  const fps = useProjectStore((s) => s.project.settings.fps);
  const frame = usePlaybackStore((s) => s.frame);
  const [edit, setEdit] = useState<string | null>(null);
  const clips = useMemo(() => {
    const ids = new Set(subtitleTracks(tl).map((x) => x.id));
    return Object.values(tl.clips)
      .filter((c) => ids.has(c.trackId) && c.kind === 'text' && c.text)
      .sort((a, b) => a.start - b.start);
  }, [tl]);
  const btn = 'flex h-7 flex-1 items-center justify-center gap-1 rounded-md border border-line bg-bg2 px-1.5 text-[11px] hover:border-accent disabled:opacity-40';
  return (
    <>
      <div className="mb-1 mt-3 flex items-center px-0.5 text-[10px] font-semibold uppercase tracking-wider text-fg3">
        <span className="flex-1">{t('sub.title')}</span>
        {clips.length > 0 && <span className="font-mono normal-case">{clips.length}</span>}
      </div>
      <div className="flex gap-1">
        <button className={btn} onClick={pickSubtitleFile} title={t('sub.import')}>
          <Icon name="import" size={11} /> SRT/VTT
        </button>
        <button className={btn} onClick={addSubtitleAtPlayhead} title={t('sub.add')}>
          <Icon name="plus" size={11} /> {t('sub.addShort')}
        </button>
        <button className={btn} onClick={exportSrt} disabled={!clips.length || inHostFrame} title={inHostFrame ? t('sub.localOnly') : t('sub.export')}>
          <Icon name="export" size={11} /> SRT
        </button>
      </div>
      {clips.length === 0 ? (
        <p className="mt-1.5 px-0.5 text-[11px] leading-4 text-fg3">{t('sub.empty')}</p>
      ) : (
        <div className="mt-1.5 flex flex-col gap-0.5">
          {clips.map((c) => {
            const active = frame >= c.start && frame < c.start + c.duration;
            return (
              <div
                key={c.id}
                className={`rounded-md border px-1.5 py-1 ${active ? 'border-accent/60 bg-accent/10' : 'border-transparent hover:bg-bg3'}`}
                onClick={() => {
                  engine.seek(c.start);
                  ui().select([c.id]);
                }}
              >
                <div className="font-mono text-[10px] text-fg3">
                  {formatTimecode(c.start, fps)} → {formatTimecode(c.start + c.duration, fps)}
                </div>
                {edit === c.id ? (
                  <textarea
                    autoFocus
                    className="zc-input mt-0.5 w-full resize-y text-[12px]"
                    rows={2}
                    defaultValue={c.text!.text}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        (e.target as HTMLTextAreaElement).blur();
                      }
                      if (e.key === 'Escape') setEdit(null);
                    }}
                    onBlur={(e) => {
                      if (e.target.value !== c.text!.text) setSubtitleText(c.id, e.target.value);
                      setEdit(null);
                    }}
                  />
                ) : (
                  <div className="cursor-text whitespace-pre-wrap text-[12px] leading-4" onDoubleClick={() => setEdit(c.id)} title={t('sub.editTip')}>
                    {c.text!.text}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
