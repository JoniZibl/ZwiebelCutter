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
    <div className="flex h-12 shrink-0 items-center justify-center">
      <div className="flex items-center gap-0.5 rounded-xl border border-white/5 bg-bg1 p-1 shadow-lg shadow-black/30">
        {PAGES.map((p) => (
          <button
            key={p.id}
            onClick={() => ui().set({ page: p.id })}
            title={t(`${p.label}Tip` as never)}
            className={`flex h-8 items-center gap-1.5 rounded-lg px-3 text-[0.96rem] font-medium transition-colors ${page === p.id ? 'bg-accent text-white shadow-sm shadow-accent/30' : 'text-fg2 hover:bg-bg3 hover:text-fg'}`}
          >
            <Icon name={p.icon} size={14} />
            <span>{t(p.label)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
