import { APK_URL } from './platform/pwa';
import { useEffect, useRef, type DragEvent } from 'react';
import { useT } from './i18n';
import * as A from './state/actions';
import { getTimeline } from './state/projectStore';
import { useUiStore } from './state/uiStore';
import { DropHint } from './ui/common/DropHint';
import { Dialogs, FormatSuggestion, Toasts } from './ui/dialogs/Dialogs';
import { NumpadHost } from './ui/common/Numpad';
import { ExportMoment } from './ui/dialogs/ExportMoment';
import { Home } from './ui/home/Home';
import { RemoteCursors } from './ui/collab/CollabUi';
import { PageNav } from './ui/layout/PageNav';
import { TopBar } from './ui/layout/TopBar';
import { PageContent } from './ui/pages/Workspaces';
import { Tour, Welcome } from './ui/intro/Intro';
import { MobileApp } from './ui/mobile/MobileApp';
import { useDevice } from './ui/mobile/device';

/** Dateien, die keine Fläche selbst angenommen hat: importieren (und bei leerer Timeline anfügen) */
function onAppDrop(e: DragEvent) {
  if (e.defaultPrevented) return;
  e.preventDefault();
  if (!e.dataTransfer.files.length || e.dataTransfer.types.includes('application/x-zc-media')) return;
  const dt = e.dataTransfer;
  void (async () => {
    const items = await A.importFiles(await A.entriesFromDataTransfer(dt));
    if (items.length && !Object.keys(getTimeline().clips).length) A.appendMedia(items.map((m) => m.id));
  })();
}

/** Seitenwechsel: Inhalt gleitet weich herein (ohne neu aufzubauen) */
function usePageGlide() {
  const ref = useRef<HTMLDivElement>(null);
  const page = useUiStore((s) => s.page);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const el = ref.current;
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.animate([{ opacity: 0.35, transform: 'translateY(6px) scale(0.995)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
  }, [page]);
  return ref;
}

/** Ohne WebCodecs kann nichts dekodiert/exportiert werden – mit konkretem Ausweg je nach Gerät */
function NoCodecsBanner() {
  const t = useT();
  const ua = navigator.userAgent;
  const android = /Android/i.test(ua);
  const firefox = /Firefox|FxiOS/i.test(ua);
  const ios = /iPhone|iPad|iPod/i.test(ua);
  const msg = android && firefox ? t('boot.noWebcodecsFirefoxAndroid') : ios ? t('boot.noWebcodecsIos') : t('boot.noWebcodecs');
  const chrome = `intent://${location.host}${location.pathname}${location.search}#Intent;scheme=https;package=com.android.chrome;end`;
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 bg-danger/20 px-3 py-2 text-danger" data-testid="no-webcodecs">
      <span className="min-w-0 flex-1 basis-60">{msg}</span>
      {android && (
        <>
          <a className="zc-primary rounded-[9px] px-3 py-1.5 font-semibold" href={chrome}>
            {t('boot.openChrome')}
          </a>
          <a className="zc-raised rounded-[9px] px-3 py-1.5 font-semibold text-fg" href={APK_URL} target="_blank" rel="noopener">
            {t('native.download')}
          </a>
        </>
      )}
    </div>
  );
}

export function App({ caps }: { caps: { webcodecs: boolean; webgl2: boolean } }) {
  const t = useT();
  const { mobile } = useDevice();
  const glide = usePageGlide();
  const banner = (
    <>
      {!caps.webcodecs && <NoCodecsBanner />}
      {caps.webcodecs && !caps.webgl2 && <div className="shrink-0 bg-warn/15 px-3 py-1 text-warn">{t('boot.noWebgl')}</div>}
    </>
  );
  if (mobile)
    return (
      <div className="h-full" onDragOver={(e) => e.preventDefault()} onDrop={onAppDrop}>
        <MobileApp banner={banner} />
        <RemoteCursors />
        <Home />
        <Welcome />
        <Tour />
        <DropHint />
        <Dialogs />
        <ExportMoment />
        <FormatSuggestion />
        <Toasts />
        <NumpadHost />
      </div>
    );
  return (
    <div className="flex h-full flex-col" onDragOver={(e) => e.preventDefault()} onDrop={onAppDrop}>
      <TopBar />
      {banner}
      <div ref={glide} className="min-h-0 flex-1">
        <PageContent />
      </div>
      <PageNav />
      <RemoteCursors />
      <Home />
      <Welcome />
      <Tour />
      <DropHint />
      <Dialogs />
      <ExportMoment />
      <FormatSuggestion />
      <Toasts />
      <NumpadHost />
    </div>
  );
}
