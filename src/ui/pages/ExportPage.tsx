import { useDevice } from '../mobile/device';
import { useEffect, useState } from 'react';
import { formatBytes, formatTimecode } from '../../core/time';
import { timelineDuration } from '../../core/timelineOps';
import { cancelExport, codecSupport, saveLastExportAgain, startExport, useExportStore } from '../../export/exporter';
import { HOST_DOWNLOAD_EXT, inHostFrame } from '../../platform/host';
import { safeFileName } from '../../export/fileName';
import { CODECS_FOR_FORMAT, PRESETS, type ExportFormat, type ExportSettings, type QualityLevel, type VCodec } from '../../export/types';
import { useT } from '../../i18n';
import { addJob, clearFinished, pauseQueue, removeJob, runQueue, saveJob, useQueueStore } from '../../export/queue';
import { toast } from '../../state/toastStore';
import { useProjectStore, useSettings } from '../../state/projectStore';
import { mainTimelineId } from '../../core/timelineOps';
import { updateSettings } from '../../state/actions';
import { useUiStore } from '../../state/uiStore';
import { Badge, Button, Row, Select, Toggle } from '../common/controls';
import { Icon } from '../common/Icon';
import { OnionProgress } from '../common/Brand';
import { Viewer } from '../viewer/Viewer';
import { PlatformExport } from '../magic/PlatformExport';
import { TimelinePanel } from '../timeline/TimelinePanel';

const VLABEL: Record<VCodec, string> = { avc: 'H.264 (AVC)', hevc: 'H.265 (HEVC)', vp9: 'VP9', av1: 'AV1', vp8: 'VP8' };

export function ExportPage() {
  const t = useT();
  const { mobile } = useDevice();
  const ps = useSettings();
  const name = useProjectStore((s) => s.project.name);
  const tl = useProjectStore((st) => st.project.timelines[mainTimelineId(st.project)]);
  const easy = useUiStore((s) => s.mode === 'easy');
  const ex = useExportStore();
  const [preset, setPreset] = useState('youtube');
  const [s, setS] = useState<ExportSettings>({
    format: 'mp4',
    videoCodec: 'avc',
    audioCodec: 'aac',
    width: ps.width,
    height: ps.height,
    fps: ps.fps,
    bitrate: null,
    quality: 'high',
    audioBitrate: 192_000,
    includeAudio: true,
    range: 'all',
    hardware: 'no-preference',
    fit: 'contain',
    fileName: name,
  });
  const [support, setSupport] = useState<{ video: Record<string, boolean>; audio: Record<string, boolean> } | null>(null);
  const [useSave, setUseSave] = useState(true);
  useEffect(() => {
    let live = true;
    codecSupport(s.width, s.height, s.fps).then((r) => live && setSupport(r));
    return () => {
      live = false;
    };
  }, [s.width, s.height, s.fps]);
  useEffect(() => setS((x) => ({ ...x, fileName: name })), [name]);

  const set = (p: Partial<ExportSettings>) => {
    setPreset('custom');
    setS((x) => {
      const n = { ...x, ...p };
      const c = CODECS_FOR_FORMAT[n.format];
      if (c.video.length && !c.video.includes(n.videoCodec)) n.videoCodec = c.video[0];
      if (c.audio.length && !c.audio.includes(n.audioCodec)) n.audioCodec = c.audio[0];
      return n;
    });
  };
  const applyPreset = (id: string) => {
    setPreset(id);
    const p = PRESETS.find((x) => x.id === id)!;
    setS((x) => ({ ...x, fps: ps.fps, ...p.settings, ...(id === 'webm' ? { width: ps.width, height: ps.height } : {}) }));
  };

  const fps = ps.fps;
  const dur = s.range === 'inout' && tl.outPoint != null ? tl.outPoint - (tl.inPoint ?? 0) : timelineDuration(tl) - (s.range === 'inout' ? tl.inPoint ?? 0 : 0);
  const aspectMismatch = Math.abs(ps.width / ps.height - s.width / s.height) > 0.001;
  const vOk = support ? support.video[s.videoCodec] : true;
  const aOk = support ? support.audio[s.audioCodec] : true;
  const isVideo = s.format !== 'wav' && s.format !== 'png';
  const estBytes = isVideo && s.bitrate ? ((s.bitrate + (s.includeAudio ? s.audioBitrate : 0)) * (dur / fps)) / 8 : null;
  const canStart = dur > 0 && !ex.running && (!isVideo || (vOk && (!s.includeAudio || aOk)));
  // Erste funktionierende Kombination aus Container/Video-/Audiocodec als Ausweichvorschlag
  let fallback: Pick<ExportSettings, 'format' | 'videoCodec' | 'audioCodec'> | null = null;
  if (support && isVideo) {
    for (const f of ['mp4', 'webm', 'mkv', 'mov'] as ExportFormat[]) {
      const c = CODECS_FOR_FORMAT[f];
      const v = c.video.find((x) => support.video[x]);
      const a = c.audio.find((x) => support.audio[x]);
      if (v && (a || !s.includeAudio)) {
        fallback = { format: f, videoCodec: v, audioCodec: a ?? c.audio[0] };
        break;
      }
    }
  }
  const progress = ex.total ? ex.done / ex.total : 0;

  return (
    <div className={`flex h-full min-h-0 gap-2 ${mobile ? 'px-1.5 pb-2' : 'px-2 pb-1'}`}>
      <div className={`zc-card flex shrink-0 flex-col ${mobile ? 'w-full' : 'w-[28.8rem]'}`}>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          <PlatformExport base={s} durSec={dur / fps} disabled={dur <= 0} />
          <div className="mb-2 text-[0.96rem] font-semibold text-fg">{t('export.presets')}</div>
          <div className="mb-4 grid grid-cols-2 gap-1">
            {PRESETS.map((p) => (
              <button key={p.id} onClick={() => applyPreset(p.id)} className={`min-h-8 rounded-md border px-2 py-1 text-left leading-tight text-[0.88rem] ${preset === p.id ? 'border-accent bg-accent/15 text-fg' : 'border-line bg-bg2 text-fg2 hover:border-line2'}`}>
                {p.id === 'custom' ? t('export.custom') : p.name}
                {p.settings.width && <div className="text-[0.8rem] text-fg3">{p.settings.width}×{p.settings.height}</div>}
              </button>
            ))}
          </div>
          <Row label={t('export.fileName')}>
            <input className="zc-input flex-1" data-testid="export-name" value={s.fileName} onChange={(e) => setS({ ...s, fileName: e.target.value })} onKeyDown={(e) => e.stopPropagation()} />
            <span className="shrink-0 text-fg3" data-testid="export-ext" title={safeFileName(s.fileName, s.format)}>
              .{s.format}
            </span>
          </Row>
          <Row label={t('export.format')}>
            <Select<ExportFormat>
              value={s.format}
              className="flex-1"
              onChange={(v) => set({ format: v })}
              options={(
                [
                  { value: 'mp4', label: 'MP4' },
                  { value: 'webm', label: 'WebM' },
                  { value: 'mov', label: 'QuickTime (MOV)' },
                  { value: 'mkv', label: 'Matroska (MKV)' },
                  { value: 'wav', label: t('export.wav') },
                  { value: 'png', label: t('export.png') },
                ] as { value: ExportFormat; label: string }[]
              ).map((o) => (inHostFrame && !HOST_DOWNLOAD_EXT.has(o.value) ? { ...o, label: `${o.label} – ${t('export.localOnly')}`, disabled: true } : o))}
            />
          </Row>
          {isVideo && (
            <Row label={t('export.videoCodec')}>
              <Select<VCodec>
                value={s.videoCodec}
                className="flex-1"
                onChange={(v) => set({ videoCodec: v })}
                options={CODECS_FOR_FORMAT[s.format].video.map((c) => ({ value: c, label: VLABEL[c] + (support && !support.video[c] ? ` – ${t('export.unsupported')}` : ''), disabled: !!support && !support.video[c] }))}
              />
            </Row>
          )}
          {s.format !== 'wav' && (
            <>
              <Row label={t('export.resolution')}>
                <Select
                  value={`${s.width}x${s.height}`}
                  className="flex-1"
                  onChange={(v) => {
                    if (v === 'custom') return;
                    const [w, h] = v.split('x').map(Number);
                    set({ width: w, height: h });
                  }}
                  options={[
                    { value: `${ps.width}x${ps.height}`, label: `${t('export.projectRes')} (${ps.width}×${ps.height})` },
                    { value: '1280x720', label: '720p (1280×720)' },
                    { value: '1920x1080', label: '1080p (1920×1080)' },
                    { value: '2560x1440', label: '1440p (2560×1440)' },
                    { value: '3840x2160', label: '4K UHD (3840×2160)' },
                    { value: '1080x1920', label: '9:16 (1080×1920)' },
                    { value: '1080x1080', label: '1:1 (1080×1080)' },
                    { value: '1080x1350', label: '4:5 (1080×1350)' },
                    ...(![`${ps.width}x${ps.height}`, '1280x720', '1920x1080', '2560x1440', '3840x2160', '1080x1920', '1080x1080', '1080x1350'].includes(`${s.width}x${s.height}`) ? [{ value: `${s.width}x${s.height}`, label: `${s.width}×${s.height}` }] : []),
                  ]}
                />
              </Row>
              {!easy && (
                <Row label={t('export.custom')}>
                  <input type="number" className="zc-input w-20" value={s.width} onChange={(e) => set({ width: Math.max(16, Math.round(+e.target.value / 2) * 2) })} onKeyDown={(e) => e.stopPropagation()} />
                  ×
                  <input type="number" className="zc-input w-20" value={s.height} onChange={(e) => set({ height: Math.max(16, Math.round(+e.target.value / 2) * 2) })} onKeyDown={(e) => e.stopPropagation()} />
                </Row>
              )}
              {aspectMismatch && (
                <div className="mb-1 rounded-md bg-warn/10 p-1.5 text-[0.88rem] text-warn">
                  {t('export.aspectWarn')}
                  <div className="mt-1 flex gap-1">
                    <Select value={s.fit} onChange={(v) => setS({ ...s, fit: v })} options={[{ value: 'contain', label: t('export.fitContain') }, { value: 'cover', label: t('export.fitCover') }]} />
                    <button className="rounded-md bg-bg3 px-2 text-fg hover:bg-bg4" onClick={() => updateSettings({ width: s.width, height: s.height })}>
                      {t('export.adoptProject')}
                    </button>
                  </div>
                </div>
              )}
              <Row label={t('export.fps')}>
                <Select<number>
                  value={s.fps}
                  className="flex-1"
                  onChange={(v) => set({ fps: v })}
                  options={[...new Set([23.976, 24, 25, 29.97, 30, 50, 60, ps.fps, s.fps])].sort((a, b) => a - b).map((f) => ({ value: f, label: `${f} FPS${f === ps.fps ? ' (Projekt)' : ''}` }))}
                />
                {!easy && <input type="number" className="zc-input w-16" value={s.fps} step={0.001} onChange={(e) => set({ fps: Math.max(1, Math.min(240, +e.target.value)) })} onKeyDown={(e) => e.stopPropagation()} title={t('export.customFps')} />}
              </Row>
            </>
          )}
          {isVideo && (
            <>
              <Row label={t('export.quality')}>
                <Select<string>
                  value={s.bitrate ? 'bitrate' : s.quality}
                  className="flex-1"
                  onChange={(v) => (v === 'bitrate' ? set({ bitrate: 10_000_000 }) : set({ bitrate: null, quality: v as QualityLevel }))}
                  options={[
                    { value: 'very_high', label: t('q.veryHigh') },
                    { value: 'high', label: t('q.high') },
                    { value: 'medium', label: t('q.medium') },
                    { value: 'low', label: t('q.low') },
                    { value: 'bitrate', label: t('export.fixedBitrate') },
                  ]}
                />
              </Row>
              {s.bitrate != null && (
                <Row label={t('export.bitrate')}>
                  <input type="number" className="zc-input w-24" value={s.bitrate / 1e6} step={0.5} min={0.5} onChange={(e) => set({ bitrate: Math.max(0.2, +e.target.value) * 1e6 })} onKeyDown={(e) => e.stopPropagation()} />
                  <span className="text-fg3">Mbit/s</span>
                </Row>
              )}
              {!easy && (
                <Row label={t('export.hardware')}>
                  <Select
                    value={s.hardware}
                    className="flex-1"
                    onChange={(v) => set({ hardware: v })}
                    options={[
                      { value: 'no-preference', label: t('export.hwAuto') },
                      { value: 'prefer-hardware', label: t('export.hwPrefer') },
                      { value: 'prefer-software', label: t('export.hwSoftware') },
                    ]}
                  />
                </Row>
              )}
              <Row label={t('export.audio')}>
                <Toggle checked={s.includeAudio} onChange={(v) => setS({ ...s, includeAudio: v })} />
                {s.includeAudio && (
                  <>
                    <Select value={s.audioCodec} onChange={(v) => set({ audioCodec: v })} options={CODECS_FOR_FORMAT[s.format].audio.map((c) => ({ value: c, label: c.toUpperCase() + (support && !support.audio[c] ? ' ✕' : ''), disabled: !!support && !support.audio[c] }))} />
                    <Select<number> value={s.audioBitrate} onChange={(v) => set({ audioBitrate: v })} options={[96_000, 128_000, 192_000, 256_000, 320_000].map((b) => ({ value: b, label: `${b / 1000} kbit/s` }))} />
                  </>
                )}
              </Row>
            </>
          )}
          <Row label={t('export.range')}>
            <Select value={s.range} className="flex-1" onChange={(v) => setS({ ...s, range: v })} options={[{ value: 'all', label: t('export.rangeAll') }, { value: 'inout', label: t('export.rangeInOut'), disabled: tl.inPoint == null && tl.outPoint == null }]} />
          </Row>
          {!!(window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker && s.format !== 'png' && (
            <Row label={t('export.saveTarget')} title={t('export.saveTargetTip')}>
              <Toggle checked={useSave} onChange={setUseSave} label={useSave ? t('export.pickFile') : t('export.download')} />
            </Row>
          )}
          {isVideo && support && (!vOk || (s.includeAudio && !aOk)) && (
            <div className="mt-2 rounded-md bg-danger/10 p-2 text-danger">
              {t('export.codecUnavailable')}
              {fallback && (
                <button className="mt-2 block rounded-md border border-danger/50 px-2 py-1 text-fg hover:bg-danger/20" onClick={() => set(fallback)}>
                  {t('export.useFallback', { name: `${fallback.format.toUpperCase()} · ${VLABEL[fallback.videoCodec]}${s.includeAudio ? ' · ' + fallback.audioCodec.toUpperCase() : ''}` })}
                </button>
              )}
            </div>
          )}
        </div>
        <div className="shrink-0 border-t border-line p-3">
          <div className="mb-2 flex justify-between text-fg2">
            <span>
              {t('export.duration')}: <span className="tc text-fg">{formatTimecode(Math.max(0, dur), fps)}</span>
            </span>
            {estBytes && <span>≈ {formatBytes(estBytes)}</span>}
          </div>
          {ex.running ? (
            <div>
              <div className="mb-2 flex items-center gap-3">
                <OnionProgress p={progress} size={56} />
                <div className="min-w-0 flex-1">
                  <div className="zc-display text-[1.25rem] font-bold">{Math.floor(progress * 100)} %</div>
                  <div className="text-[0.86rem] text-fg3">{t('moment.layering')}</div>
                </div>
              </div>
              <div className="mb-1 h-1.5 overflow-hidden rounded-full bg-bg4">
                <div className="h-full bg-gradient-to-r from-accent2 to-accenthi transition-[width]" style={{ width: `${progress * 100}%` }} />
              </div>
              <div className="mb-2 flex justify-between text-[0.88rem] text-fg2">
                <span>
                  {ex.phase === 'finalize' ? t('export.finalizing') : `${ex.done} / ${ex.total}`} · {(progress * 100).toFixed(1)} %
                </span>
                <span>
                  {ex.speed > 0 && `${ex.speed.toFixed(1)} ${s.format === 'wav' ? 'S/s' : 'fps'} · `}
                  {ex.etaSec != null ? `${t('export.eta')} ${formatEta(ex.etaSec)}` : t('export.estimating')}
                </span>
              </div>
              <Button onClick={cancelExport} className="w-full justify-center">
                {t('export.cancel')}
              </Button>
            </div>
          ) : (
            <Button primary disabled={!canStart} onClick={() => startExport(useProjectStore.getState().project, s, useSave)} data-testid="export-start" className="h-9 w-full justify-center text-[1.04rem]">
              {t('export.start')}
            </Button>
          )}
          <Button
            disabled={dur <= 0 || s.format === 'png' || (isVideo && (!vOk || (s.includeAudio && !aOk)))}
            title={s.format === 'png' ? t('queue.noPng') : t('queue.addTip')}
            onClick={() => {
              const pr = PRESETS.find((x) => x.id === preset);
              addJob(useProjectStore.getState().project, s, `${pr && preset !== 'custom' ? pr.name : s.format.toUpperCase()} · ${s.width}×${s.height}`);
              toast(t('queue.added'));
            }}
            className="mt-1.5 w-full justify-center"
            data-testid="queue-add"
          >
            <Icon name="plus" size={12} /> {t('queue.add')}
          </Button>
          <QueueList />
          {ex.error && <div className="mt-2 rounded-md bg-danger/10 p-2 text-danger">{ex.error}</div>}
          {ex.phase === 'canceled' && !ex.running && <div className="mt-2 text-fg3">{t('export.canceled')}</div>}
          {ex.result && !ex.running && (
            <div className="mt-2 rounded-md bg-ok/10 p-2 text-ok">
              {t('export.done', { s: ex.result.seconds.toFixed(1) })} {ex.result.bytes > 0 && `(${formatBytes(ex.result.bytes)})`}
              {ex.result.url &&
                (inHostFrame ? (
                  <button className="ml-2 underline" onClick={() => saveLastExportAgain()}>
                    {t('export.downloadAgain')}
                  </button>
                ) : (
                  <a className="ml-2 underline" href={ex.result.url} download={ex.result.name}>
                    {t('export.downloadAgain')}
                  </a>
                ))}
            </div>
          )}
          <div className="mt-2 flex flex-wrap gap-1">
            <Badge>WebCodecs</Badge>
            <Badge>{t('export.noWatermark')}</Badge>
            <Badge>{t('export.local')}</Badge>
          </div>
        </div>
      </div>
      {!mobile && <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="zc-card min-h-0 flex-1">
          <Viewer />
        </div>
        <div className="zc-card h-[17.6rem] shrink-0">
          <TimelinePanel />
        </div>
      </div>}
    </div>
  );
}

function QueueList() {
  const t = useT();
  const { jobs, running, stopping } = useQueueStore();
  if (!jobs.length) return null;
  const waiting = jobs.filter((j) => j.status === 'waiting').length;
  const label = { waiting: t('queue.waiting'), running: '', done: t('queue.done'), error: t('queue.error'), canceled: t('queue.canceled') };
  return (
    <div className="mt-3 rounded-md border border-line bg-bg2 p-2" data-testid="queue">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="font-semibold">{t('queue.title')}</span>
        {jobs.some((j) => j.status !== 'waiting' && j.status !== 'running') && (
          <button className="text-[0.88rem] text-fg3 hover:text-fg" onClick={clearFinished}>
            {t('queue.clear')}
          </button>
        )}
      </div>
      <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto">
        {jobs.map((j) => (
          <li key={j.id} className="flex items-center gap-2 rounded bg-bg3 px-2 py-1" data-status={j.status}>
            <div className="min-w-0 flex-1">
              <div className="truncate">{j.settings.fileName}.{j.settings.format}</div>
              <div className="truncate text-[0.85rem] text-fg3">
                {j.label}
                {j.result && ` · ${formatBytes(j.result.bytes)}`}
              </div>
              {j.status === 'running' && (
                <div className="mt-0.5 h-1 overflow-hidden rounded-full bg-bg4">
                  <div className="h-full bg-accent" style={{ width: `${j.progress * 100}%` }} />
                </div>
              )}
              {j.error && <div className="text-[0.85rem] text-danger">{j.error}</div>}
            </div>
            {j.status === 'running' ? (
              <span className="tc text-[0.85rem] text-accenthi">{Math.round(j.progress * 100)} %</span>
            ) : (
              <span className={`text-[0.85rem] ${j.status === 'done' ? 'text-ok' : j.status === 'error' ? 'text-danger' : 'text-fg3'}`}>{label[j.status]}</span>
            )}
            {j.status === 'done' && (
              <button className="text-[0.85rem] underline" onClick={() => saveJob(j.id)}>
                {t('queue.save')}
              </button>
            )}
            {j.status !== 'running' && (
              <button className="text-fg3 hover:text-danger" title={t('queue.remove')} onClick={() => removeJob(j.id)}>
                <Icon name="close" size={10} />
              </button>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-2 flex gap-1.5">
        {running && !stopping ? (
          <Button className="flex-1 justify-center" onClick={pauseQueue}>
            {t('queue.pause')}
          </Button>
        ) : (
          <Button primary className="flex-1 justify-center" disabled={!waiting} onClick={() => void runQueue()} data-testid="queue-run">
            {t('queue.run', { n: waiting })}
          </Button>
        )}
      </div>
      <p className="mt-1.5 text-[0.85rem] text-fg3">{t('queue.bg')}</p>
    </div>
  );
}

function formatEta(s: number) {
  if (!isFinite(s)) return '–';
  const m = Math.floor(s / 60);
  const sec = Math.round(s % 60);
  return m ? `${m} min ${sec} s` : `${sec} s`;
}
