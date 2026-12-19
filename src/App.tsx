import { useT } from './i18n';
import { Dialogs, Toasts } from './ui/dialogs/Dialogs';
import { ExportMoment } from './ui/dialogs/ExportMoment';
import { Home } from './ui/home/Home';
import { RemoteCursors } from './ui/collab/CollabUi';
import { PageNav } from './ui/layout/PageNav';
import { TopBar } from './ui/layout/TopBar';
import { PageContent } from './ui/pages/Workspaces';
import { MobileApp } from './ui/mobile/MobileApp';
import { useDevice } from './ui/mobile/device';

export function App({ caps }: { caps: { webcodecs: boolean; webgl2: boolean } }) {
  const t = useT();
  const { mobile } = useDevice();
  const banner = (
    <>
      {!caps.webcodecs && <div className="shrink-0 bg-danger/20 px-3 py-1.5 text-danger">{t('boot.noWebcodecs')}</div>}
      {caps.webcodecs && !caps.webgl2 && <div className="shrink-0 bg-warn/15 px-3 py-1 text-warn">{t('boot.noWebgl')}</div>}
    </>
  );
  if (mobile)
    return (
      <div className="h-full" onDragOver={(e) => e.preventDefault()} onDrop={(e) => e.preventDefault()}>
        <MobileApp banner={banner} />
        <RemoteCursors />
        <Home />
        <Dialogs />
        <ExportMoment />
        <Toasts />
      </div>
    );
  return (
    <div className="flex h-full flex-col" onDragOver={(e) => e.preventDefault()} onDrop={(e) => e.preventDefault()}>
      <TopBar />
      {banner}
      <div className="min-h-0 flex-1">
        <PageContent />
      </div>
      <PageNav />
      <RemoteCursors />
      <Home />
      <Dialogs />
      <ExportMoment />
      <Toasts />
    </div>
  );
}
