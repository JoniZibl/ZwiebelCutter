import { useT } from '../../i18n';
import { ui, useUiStore, type Page } from '../../state/uiStore';
import { Icon, type IconName } from '../common/Icon';

const PAGES: { id: Page; icon: IconName; label: 'page.media' | 'page.cut' | 'page.edit' | 'page.effects' | 'page.color' | 'page.audio' | 'page.export' }[] = [
  { id: 'media', icon: 'media', label: 'page.media' },
  { id: 'cut', icon: 'cut', label: 'page.cut' },
  { id: 'edit', icon: 'edit', label: 'page.edit' },
  { id: 'effects', icon: 'fx', label: 'page.effects' },
  { id: 'color', icon: 'color', label: 'page.color' },
  { id: 'audio', icon: 'mixer', label: 'page.audio' },
  { id: 'export', icon: 'deliver', label: 'page.export' },
];

export function PageNav() {
  const t = useT();
  const page = useUiStore((s) => s.page);
  return (
    <div className="flex h-14 shrink-0 items-center justify-center">
      <nav data-tour="pages" className="zc-card flex items-center gap-1 !rounded-full p-1.5">
        {PAGES.map((p) => {
          const on = page === p.id;
          return (
            <button
              key={p.id}
              onClick={() => ui().set({ page: p.id })}
              title={t(`${p.label}Tip` as never)}
              aria-current={on ? 'page' : undefined}
              className={`zc-display flex h-9 items-center gap-2 rounded-full px-3.5 text-[1rem] font-semibold ${on ? 'zc-primary' : 'text-fg2 hover:bg-bg3 hover:text-fg'}`}
            >
              <Icon name={p.icon} size={15} />
              <span>{t(p.label)}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
