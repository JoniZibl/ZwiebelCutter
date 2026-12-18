import './platform/host';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';
import { initCollabFromUrl } from './collab/session';
import { startAutosave, restoreLast } from './project/persistence';
import { installKeyboard } from './state/commands';
import { t } from './i18n';
import { installAppearance } from './ui/appearance';
import { applyProfile } from './engine/perf';
import { ui } from './state/uiStore';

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
  startAutosave();
  installKeyboard();
  applyProfile(ui().perfProfile);
  installAppearance();
  loader?.set(0.85, t('boot.ui'));
  createRoot(document.getElementById('root')!).render(<App caps={caps} />);
  initCollabFromUrl();
  // nach dem ersten Frame der Oberfläche ausblenden
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      loader?.set(1, t('boot.ready'));
      setTimeout(() => loader?.done(), 150);
    }),
  );
}

boot();
