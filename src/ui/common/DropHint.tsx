/**
 * Ablagefläche für die ganze App: Zieht man Dateien vom Desktop herein, leuchtet
 * der Rand weich auf und ein Hinweis sagt, was beim Loslassen passiert.
 * Wo eine Fläche selbst Dateien annimmt (Medien, Timeline, leere Vorschau),
 * behandelt sie den Drop; überall sonst importiert die App die Dateien.
 */
import { useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { useUiStore } from '../../state/uiStore';
import { Icon } from './Icon';

export function DropHint() {
  const t = useT();
  const [on, setOn] = useState(false);
  useEffect(() => {
    let depth = 0;
    const isFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    const enter = (e: DragEvent) => {
      if (!isFiles(e)) return;
      depth++;
      setOn(true);
    };
    const leave = (e: DragEvent) => {
      if (!isFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setOn(false);
    };
    const end = () => {
      depth = 0;
      setOn(false);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', end, true);
    window.addEventListener('dragend', end);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', end, true);
      window.removeEventListener('dragend', end);
    };
  }, []);
  const home = useUiStore((s) => s.home);
  if (!on || home) return null;
  return (
    <div data-testid="drop-hint" className="zc-fade pointer-events-none fixed inset-0 z-[120]">
      <div className="absolute inset-2 rounded-[22px] border-2 border-dashed border-accent/60 shadow-[inset_0_0_80px_rgb(var(--zc-glow)/0.18)]" />
      <div className="zc-pop absolute bottom-10 left-1/2 flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-[rgb(var(--zc-skin-hi)/0.14)] bg-bg2/90 px-5 py-2.5 text-[1.02rem] text-fg shadow-[0_20px_50px_-15px_rgb(0_0_0/0.85)] backdrop-blur-md">
        <span className="text-accenthi">
          <Icon name="import" size={20} />
        </span>
        <span className="zc-display font-bold">{t('drop.title')}</span>
        <span className="text-fg3">{t('drop.hint')}</span>
      </div>
    </div>
  );
}
