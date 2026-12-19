/**
 * Export-Moment: Während des Exports wächst eine Zwiebel Schicht für Schicht
 * (schwebende Karte, wenn man nicht auf der Export-Seite ist). Danach eine kleine
 * Feier mit dem fertigen Video, Teilen und erneutem Speichern.
 */
import { useEffect, useState } from 'react';
import { formatBytes } from '../../core/time';
import { cancelExport, downloadLastExport, lastExportBlob, useExportStore } from '../../export/exporter';
import { useT } from '../../i18n';
import { inNativeShell } from '../../platform/pwa';
import { toast } from '../../state/toastStore';
import { ui, useUiStore } from '../../state/uiStore';
import { BrandMark, OnionProgress } from '../common/Brand';
import { Icon } from '../common/Icon';

function formatEta(s: number) {
  if (s < 60) return `${Math.max(1, Math.round(s))} s`;
  return `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')} min`;
}

export function ExportMoment() {
  const running = useExportStore((s) => s.running);
  const celebrate = useExportStore((s) => s.celebrate && !!s.result);
  const page = useUiStore((s) => s.page);
  if (celebrate) return <Celebration />;
  if (running && page !== 'export') return <FloatingProgress />;
  return null;
}

function FloatingProgress() {
  const t = useT();
  const ex = useExportStore();
  const p = ex.total ? ex.done / ex.total : 0;
  return (
    <div
      data-testid="export-float"
      className="zc-card zc-pop fixed bottom-20 left-4 z-[85] flex items-center gap-3 !rounded-[20px] py-2.5 pl-2.5 pr-4 shadow-[0_20px_50px_-15px_rgb(0_0_0/0.85)]"
    >
      <button className="contents" onClick={() => ui().set({ page: 'export' })} title={t('page.exportTip')}>
        <OnionProgress p={p} size={52} />
        <div className="flex flex-col text-left">
          <span className="zc-display text-[1.02rem] font-bold">
            {Math.floor(p * 100)} % <span className="font-medium text-fg3">· {t('moment.layering')}</span>
          </span>
          <span className="text-[0.84rem] text-fg3">{ex.phase === 'finalize' ? t('export.finalizing') : ex.etaSec != null ? `${t('export.eta')} ${formatEta(ex.etaSec)}` : t('export.estimating')}</span>
        </div>
      </button>
      <button className="ml-1 flex h-7 w-7 items-center justify-center rounded-full text-fg3 hover:bg-bg3 hover:text-fg" title={t('export.cancel')} onClick={cancelExport}>
        <Icon name="close" size={12} />
      </button>
    </div>
  );
}

function Celebration() {
  const t = useT();
  const r = useExportStore((s) => s.result)!;
  const close = () => useExportStore.getState().set({ celebrate: false });
  const ext = r.name.split('.').pop()?.toLowerCase() ?? '';
  const isVideo = ['mp4', 'webm', 'mov', 'mkv'].includes(ext) && !!r.url;
  const isImage = ext === 'png' && !!r.url;
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    const b = lastExportBlob();
    if (!b || !navigator.canShare) return;
    try {
      setCanShare(navigator.canShare({ files: [new File([b], r.name, { type: b.type })] }));
    } catch {
      setCanShare(false);
    }
  }, [r.name]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
  const share = async () => {
    const b = lastExportBlob();
    if (!b) return;
    try {
      await navigator.share({ files: [new File([b], r.name, { type: b.type })], title: r.name });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast(t('moment.shareFail', { msg: (e as Error).message }), 'error');
    }
  };
  return (
    <div data-testid="export-moment" className="zc-fade fixed inset-0 z-[110] flex items-center justify-center bg-[rgb(10_2_10/0.66)] backdrop-blur-[8px]" onPointerDown={close}>
      {/* Ringe lösen sich nach außen */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden" aria-hidden>
        {[0, 1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="absolute rounded-[50%] border-2 border-accenthi/70"
            style={{ width: '34rem', height: '31rem', opacity: 0, animation: `zc-burst 1.6s var(--zc-ease) ${i * 0.16}s both` }}
          />
        ))}
      </div>
      <div
        className="zc-card relative flex w-[30rem] max-w-[94vw] flex-col items-center !rounded-[26px] px-6 pb-5 pt-6 text-center shadow-[0_40px_100px_-20px_rgb(0_0_0/0.9)]"
        style={{ animation: 'zc-bloom .55s var(--zc-spring) both' }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <BrandMark size={42} className="mb-2 drop-shadow-[0_6px_18px_rgb(208_67_127/0.6)]" />
        <div className="zc-display text-[1.7rem] font-extrabold leading-tight tracking-[-0.02em]">{t('moment.title')}</div>
        <div className="mt-1 text-[0.95rem] text-fg3">
          {r.bytes > 0 ? t('moment.sub', { size: formatBytes(r.bytes), s: r.seconds.toFixed(1) }) : t('moment.subSaved', { s: r.seconds.toFixed(1) })}
        </div>
        {isVideo && (
          <video data-testid="moment-video" src={r.url} className="mt-4 max-h-[42vh] w-full rounded-2xl bg-black object-contain" controls autoPlay muted loop playsInline />
        )}
        {isImage && <img src={r.url} alt="" className="mt-4 max-h-[42vh] w-full rounded-2xl bg-black object-contain" />}
        {r.url && <div className="mt-3 text-[0.86rem] text-fg3">{inNativeShell ? t('moment.whereApp') : t('moment.where')}</div>}
        <div className="mt-4 flex w-full flex-wrap justify-center gap-2">
          {canShare && (
            <button data-testid="moment-share" className="zc-primary zc-display flex h-10 items-center gap-2 rounded-full px-5 text-[1rem] font-bold" onClick={share}>
              <Icon name="upload" size={14} /> {t('moment.share')}
            </button>
          )}
          {r.url && (
            <button data-testid="moment-save" className={`${canShare ? 'zc-raised' : 'zc-primary'} zc-display flex h-10 items-center gap-2 rounded-full px-5 text-[1rem] font-bold`} onClick={() => void downloadLastExport()}>
              <Icon name="save" size={14} /> {t('moment.save')}
            </button>
          )}
          <button data-testid="moment-close" className="zc-display flex h-10 items-center rounded-full px-5 text-[1rem] font-semibold text-fg2 hover:bg-bg3 hover:text-fg" onClick={close}>
            {t('moment.back')}
          </button>
        </div>
      </div>
    </div>
  );
}
