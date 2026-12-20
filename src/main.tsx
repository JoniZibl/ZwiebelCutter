import './platform/host';
import { startFontWatch } from './library/fontWatch';
import { startBackupGuard } from './project/backup';
import { backupProject } from './project/package';
import { startClaudeBridge } from './mcp/bridge';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';
import { initCollabFromUrl, parseInvite } from './collab/session';
import { startAutosave, restoreLast } from './project/persistence';
import { installKeyboard } from './state/commands';
import { t } from './i18n';
import { installAppearance } from './ui/appearance';
import { applyProfile } from './engine/perf';
import { ui } from './state/uiStore';
import { installPwa, takeSharedFiles } from './platform/pwa';
import { installTouchScrub } from './ui/common/touchScrub';
import { installAutoFullscreen } from './platform/fullscreen';
import { installNativeBack } from './platform/save';
import { importFiles } from './state/actions';
import { installErrorLog } from './platform/diagnostics';
import { toast } from './state/toastStore';

declare global {
  interface Window {
    __zcLoader?: { set: (p: number, label?: string) => void; done: () => void };
  }
}

const loader = window.__zcLoader;

/** Start mit echten, sichtbaren Ladeschritten */
async function boot() {
  loader?.set(0.4, t('boot.checking'));
  const caps = {
    webcodecs: 'VideoDecoder' in window && 'VideoEncoder' in window,
    webgl2: !!document.createElement('canvas').getContext('webgl2'),
  };
  loader?.set(0.6, t('boot.restoring'));
  await restoreLast().catch(() => false);
  // Startbildschirm – außer beim Beitreten per Einladungslink
  if (ui().homeOnStart && !parseInvite()) ui().set({ home: true });
  startAutosave();
  void import('./cloud/sync').then((m) => m.startCloud());
  installKeyboard();
  installAutoFullscreen();
  applyProfile(ui().perfProfile);
  installAppearance();
  loader?.set(0.85, t('boot.ui'));
  createRoot(document.getElementById('root')!).render(<App caps={caps} />);
  initCollabFromUrl();
  installPwa();
  installTouchScrub();
  startFontWatch();
  void import('./media/proxySweep').then((m) => m.startProxySweep());
  startBackupGuard((id) => void backupProject(id));
  // Beim ersten unerwarteten Fehler einmal anbieten, ihn zu melden
  installErrorLog(() => toast(t('fb.crashed'), 'error', { label: t('fb.report'), run: () => ui().set({ dialog: 'feedback', feedbackKind: 'bug' }) }));
  startClaudeBridge();
  // Android-App: Zurück-Taste schließt erst Dialoge, Fenster und Auswahl
  void installNativeBack({
    close: () => {
      const u = ui();
      if (u.dialog) return u.set({ dialog: null }), true;
      if (u.mobileSheet) return u.set({ mobileSheet: null, focusSection: null }), true;
      if (u.selection.length) return u.select([]), true;
      return false;
    },
  });
  // Über „Teilen“ empfangene Videos/Bilder importieren
  takeSharedFiles()
    .then((files) => {
      if (!files.length) return;
      ui().set({ mobileSheet: 'media', home: false });
      return importFiles(files.map((file) => ({ file })));
    })
    .catch((e) => console.warn('Geteilte Dateien', e));
  // nach dem ersten Frame der Oberfläche ausblenden
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      loader?.set(1, t('boot.ready'));
      setTimeout(() => loader?.done(), 150);
    }),
  );
}

boot();
