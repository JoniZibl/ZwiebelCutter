import { useT } from './i18n';
import { Dialogs, Toasts } from './ui/dialogs/Dialogs';
import { RemoteCursors } from './ui/collab/CollabUi';
import { PageNav } from './ui/layout/PageNav';
import { TopBar } from './ui/layout/TopBar';
import { PageContent } from './ui/pages/Workspaces';

export function App({ caps }: { caps: { webcodecs: boolean; webgl2: boolean } }) {
  const t = useT();
  return (
    <div className="flex h-full flex-col" onDragOver={(e) => e.preventDefault()} onDrop={(e) => e.preventDefault()}>
      <TopBar />
      {!caps.webcodecs && <div className="shrink-0 bg-danger/20 px-3 py-1.5 text-danger">{t('boot.noWebcodecs')}</div>}
      {caps.webcodecs && !caps.webgl2 && <div className="shrink-0 bg-warn/15 px-3 py-1 text-warn">{t('boot.noWebgl')}</div>}
      <div className="min-h-0 flex-1">
        <PageContent />
      </div>
      <PageNav />
      <RemoteCursors />
      <Dialogs />
      <Toasts />
    </div>
  );
}
