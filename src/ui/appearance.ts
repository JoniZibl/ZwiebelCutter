/** Wendet Oberflächengröße und Farbthema an und hält sie aktuell. */
import { useUiStore } from '../state/uiStore';
import { applyUiSize } from './scale';

export function installAppearance() {
  const apply = () => {
    const s = useUiStore.getState();
    applyUiSize(s.uiSize);
    document.documentElement.dataset.theme = s.theme;
  };
  apply();
  useUiStore.subscribe((s, p) => {
    if (s.uiSize !== p.uiSize || s.theme !== p.theme) apply();
  });
  let raf = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => applyUiSize(useUiStore.getState().uiSize));
  });
}
