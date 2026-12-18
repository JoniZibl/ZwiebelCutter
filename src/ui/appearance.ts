import { isMobileLayout } from './mobile/device';
/** Wendet Oberflächengröße und Farbthema an und hält sie aktuell. */
import { useUiStore } from '../state/uiStore';
import { applyUiSize } from './scale';

export function installAppearance() {
  const apply = () => {
    const s = useUiStore.getState();
    applyUiSize(s.uiSize, isMobileLayout(s.layoutPref));
    document.documentElement.dataset.mobile = isMobileLayout(s.layoutPref) ? '1' : '';
    document.documentElement.dataset.theme = s.theme;
  };
  apply();
  useUiStore.subscribe((s, p) => {
    if (s.uiSize !== p.uiSize || s.theme !== p.theme || s.layoutPref !== p.layoutPref) apply();
  });
  let raf = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(apply);
  });
}
