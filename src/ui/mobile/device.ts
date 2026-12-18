/** Geräteerkennung: Handy-Oberfläche (Hoch-/Querformat) oder Desktop */
import { useEffect, useState } from 'react';
import { useUiStore, type LayoutPref } from '../../state/uiStore';

export function isMobileLayout(pref: LayoutPref = useUiStore.getState().layoutPref, w = window.innerWidth, h = window.innerHeight) {
  if (pref === 'desktop') return false;
  if (pref === 'mobile') return true;
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  // Handys (auch quer) und kleine Tablets; schmale Desktop-Fenster ebenfalls
  return Math.min(w, h) <= 560 || (coarse && Math.min(w, h) < 820) || w < 700;
}

export interface Device {
  mobile: boolean;
  landscape: boolean;
}

function read(pref: LayoutPref): Device {
  return { mobile: isMobileLayout(pref), landscape: window.innerWidth > window.innerHeight };
}

export function useDevice(): Device {
  const pref = useUiStore((s) => s.layoutPref);
  const [d, setD] = useState(() => read(pref));
  useEffect(() => {
    const on = () => setD((o) => {
      const n = read(pref);
      return n.mobile === o.mobile && n.landscape === o.landscape ? o : n;
    });
    on();
    window.addEventListener('resize', on);
    window.addEventListener('orientationchange', on);
    return () => {
      window.removeEventListener('resize', on);
      window.removeEventListener('orientationchange', on);
    };
  }, [pref]);
  return d;
}
