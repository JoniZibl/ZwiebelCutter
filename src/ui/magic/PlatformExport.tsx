import { useMemo, useState } from 'react';
import { canEncodeAudio, canEncodeVideo } from 'mediabunny';
import { useT } from '../../i18n';
import { cropShare, defaultTargets, overLimits, TARGETS, type TargetId } from '../../core/platforms';
import { addJob, runQueue } from '../../export/queue';
import type { ExportSettings } from '../../export/types';
import { useProjectStore } from '../../state/projectStore';
import { toast } from '../../state/toastStore';
import { Icon } from '../common/Icon';

/** Seitenverhältnis als kleines Rechteck */
function Shape({ w, h, on }: { w: number; h: number; on: boolean }) {
  const k = 22 / Math.max(w, h);
  return (
    <div className="flex h-6 w-6 items-center justify-center">
      <div className={`rounded-[3px] border-[1.5px] ${on ? 'border-accenthi bg-accent/25' : 'border-fg3'}`} style={{ width: w * k, height: h * k }} />
    </div>
  );
}

/** Mit einem Klick für mehrere Plattformen exportieren: je Seitenverhältnis eine Datei in der Warteschlange */
export function PlatformExport({ base, durSec, disabled }: { base: ExportSettings; durSec: number; disabled?: boolean }) {
  const t = useT();
  const settings = useProjectStore((s) => s.project.settings);
  const name = useProjectStore((s) => s.project.name);
  const initial = useMemo(() => defaultTargets(settings.width, settings.height), [settings.width, settings.height]);
  const [sel, setSel] = useState<TargetId[]>(initial);
  const toggle = (id: TargetId) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const go = async () => {
    const project = useProjectStore.getState().project;
    const fps = Math.min(60, project.settings.fps);
    // AAC fehlt in manchen Browsern (z. B. Chromium unter Linux) → Opus im MP4
    const aac = await canEncodeAudio('aac', { bitrate: 192_000, numberOfChannels: 2, sampleRate: 48_000 }).catch(() => false);
    for (const tg of TARGETS.filter((x) => sel.includes(x.id))) {
      let vc: ExportSettings['videoCodec'] = 'avc';
      for (const c of ['avc', 'vp9', 'av1'] as const) {
        if (await canEncodeVideo(c, { width: tg.width, height: tg.height, bitrate: tg.bitrate, frameRate: fps }).catch(() => false)) {
          vc = c;
          break;
        }
      }
      const st: ExportSettings = {
        ...base,
        format: 'mp4',
        videoCodec: vc,
        audioCodec: aac ? 'aac' : 'opus',
        width: tg.width,
        height: tg.height,
        fps,
        bitrate: tg.bitrate,
        audioBitrate: 192_000,
        includeAudio: true,
        range: 'all',
        fit: 'cover',
        fileName: `${name} ${tg.ratio.replace(':', 'x')}`,
      };
      addJob(project, st, `${tg.ratio} · ${tg.names.slice(0, 3).join(', ')}`);
    }
    toast(t('px.added', { n: sel.length }));
    void runQueue();
  };

  return (
    <div className="mb-4 rounded-2xl bg-accent/[0.07] p-3 shadow-[inset_0_0_0_1px_rgb(var(--zc-glow)/0.18)]" data-testid="platform-export">
      <div className="zc-display text-[1.08rem] font-bold">{t('px.title')}</div>
      <div className="mb-2 text-[0.88rem] leading-snug text-fg3">{t('px.hint')}</div>
      <div className="flex flex-col gap-1">
        {TARGETS.map((tg) => {
          const on = sel.includes(tg.id);
          const crop = cropShare(settings.width, settings.height, tg);
          const over = overLimits(tg, durSec);
          return (
            <button
              key={tg.id}
              data-testid={`px-${tg.id}`}
              data-on={on}
              onClick={() => toggle(tg.id)}
              className={`flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors ${on ? 'bg-bg2 shadow-[inset_0_0_0_1px_rgb(var(--zc-accent)/0.6)]' : 'hover:bg-bg2/60'}`}
            >
              <Shape w={tg.width} h={tg.height} on={on} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <span className="font-semibold">{tg.ratio}</span>
                  <span className="truncate text-[0.86rem] text-fg2">{tg.names.join(', ')}</span>
                </div>
                {on && (crop > 0.01 || over.length > 0) && (
                  <div className="text-[0.8rem] leading-snug text-gold">
                    {crop > 0.01 && t('px.crop', { p: Math.round(crop * 100) })}
                    {crop > 0.01 && over.length > 0 && ' · '}
                    {over.length > 0 && t('px.tooLong', { list: over.map(([n, s]) => `${n} ${s >= 60 ? `${s / 60} min` : `${s} s`}`).join(', ') })}
                  </div>
                )}
              </div>
              <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${on ? 'bg-accent text-white' : 'bg-bg3'}`}>{on && <Icon name="check" size={11} />}</span>
            </button>
          );
        })}
      </div>
      <button data-testid="px-go" disabled={disabled || !sel.length} onClick={() => void go()} className="zc-primary zc-display mt-2.5 flex h-10 w-full items-center justify-center gap-2 rounded-full font-bold disabled:opacity-40">
        <Icon name="export" size={14} /> {t('px.go', { n: sel.length })}
      </button>
    </div>
  );
}
