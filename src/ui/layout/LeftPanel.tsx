import { useT } from '../../i18n';
import { addSolidClip, addTextClip } from '../../state/actions';
import { EFFECTS, TRANSITIONS, applyEffect, applyTransition } from '../../state/fxLibrary';
import { ui, useUiStore, type LeftTab } from '../../state/uiStore';
import { Badge, ComingSoon } from '../common/controls';
import { Icon, type IconName } from '../common/Icon';
import { MediaPool } from '../mediaPool/MediaPool';

const TABS: { id: LeftTab; icon: IconName; label: 'tab.media' | 'tab.effects' | 'tab.transitions' | 'tab.titles' | 'tab.audio' | 'tab.favorites' }[] = [
  { id: 'media', icon: 'media', label: 'tab.media' },
  { id: 'effects', icon: 'fx', label: 'tab.effects' },
  { id: 'transitions', icon: 'transition', label: 'tab.transitions' },
  { id: 'titles', icon: 'text', label: 'tab.titles' },
  { id: 'audio', icon: 'audio', label: 'tab.audio' },
  { id: 'favorites', icon: 'star', label: 'tab.favorites' },
];

export function LeftPanel({ only }: { only?: LeftTab }) {
  const t = useT();
  const tab = useUiStore((s) => s.leftTab);
  const active = only ?? tab;
  return (
    <div className="flex h-full min-h-0 flex-col bg-bg1">
      {!only && (
        <div className="flex h-8 shrink-0 items-center gap-0.5 border-b border-line/70 px-1">
          {TABS.map((x) => (
            <button
              key={x.id}
              title={t(x.label)}
              onClick={() => ui().set({ leftTab: x.id })}
              className={`flex h-6 items-center gap-1 rounded-md px-1.5 ${active === x.id ? 'bg-bg4 text-fg' : 'text-fg2 hover:bg-bg3 hover:text-fg'}`}
            >
              <Icon name={x.icon} size={13} />
              {active === x.id && <span className="text-[11px]">{t(x.label)}</span>}
            </button>
          ))}
        </div>
      )}
      <div className="min-h-0 flex-1">
        {active === 'media' && <MediaPool />}
        {active === 'audio' && <MediaPool filter="audio" />}
        {active === 'favorites' && <MediaPool filter="favorites" />}
        {active === 'effects' && <FxList />}
        {active === 'transitions' && <TransitionList />}
        {active === 'titles' && <TitleList />}
      </div>
    </div>
  );
}

function FxList() {
  const t = useT();
  return (
    <div className="h-full overflow-y-auto p-2">
      <p className="mb-2 text-fg3">{t('fx.hint')}</p>
      <div className="flex flex-col gap-1">
        {EFFECTS.map((e) =>
          e.phase ? (
            <ComingSoon key={e.id} phase={e.phase}>
              {t(e.label)}
            </ComingSoon>
          ) : (
            <div
              key={e.id}
              draggable
              onDragStart={(ev) => ev.dataTransfer.setData('application/x-zc-fx', JSON.stringify({ kind: 'effect', id: e.id }))}
              onDoubleClick={() => applyEffect(ui().selection, e.id)}
              className="flex h-7 cursor-grab items-center gap-2 rounded-md border border-line bg-bg2 px-2 hover:border-accent"
              title={t('fx.dragTip')}
            >
              <Icon name="fx" size={13} className="text-accent" />
              <span className="flex-1">{t(e.label)}</span>
              <button className="text-fg3 hover:text-accent" onClick={() => applyEffect(ui().selection, e.id)}>
                {t('fx.apply')}
              </button>
            </div>
          ),
        )}
      </div>
    </div>
  );
}

function TransitionList() {
  const t = useT();
  return (
    <div className="h-full overflow-y-auto p-2">
      <p className="mb-2 text-fg3">{t('tr.hint')}</p>
      <div className="grid grid-cols-2 gap-1.5">
        {TRANSITIONS.map((x) =>
          x.phase ? (
            <div key={x.id} className="col-span-2">
              <ComingSoon phase={x.phase}>{t(x.label)}</ComingSoon>
            </div>
          ) : (
            <div
              key={x.id}
              draggable
              onDragStart={(ev) => ev.dataTransfer.setData('application/x-zc-fx', JSON.stringify({ kind: 'transition', id: x.id }))}
              onDoubleClick={() => applyTransition(ui().selection, x.id as never)}
              className="flex cursor-grab flex-col items-center gap-1 rounded-md border border-line bg-bg2 p-2 hover:border-accent"
              title={t('tr.dragTip')}
            >
              <TransitionGlyph id={x.id} />
              <span className="text-[11px]">{t(x.label)}</span>
            </div>
          ),
        )}
      </div>
    </div>
  );
}

function TransitionGlyph({ id }: { id: string }) {
  const a = '#7c6cff',
    b = '#2f6b55';
  return (
    <svg width="56" height="30" viewBox="0 0 56 30">
      {id === 'dissolve' && (
        <>
          <defs>
            <linearGradient id="g1">
              <stop offset="0" stopColor={a} />
              <stop offset="1" stopColor={b} />
            </linearGradient>
          </defs>
          <rect width="56" height="30" fill="url(#g1)" />
        </>
      )}
      {(id === 'fadeBlack' || id === 'fadeWhite') && (
        <>
          <rect width="20" height="30" fill={a} />
          <rect x="20" width="16" height="30" fill={id === 'fadeBlack' ? '#000' : '#eee'} />
          <rect x="36" width="20" height="30" fill={b} />
        </>
      )}
      {id === 'wipe' && (
        <>
          <rect width="56" height="30" fill={a} />
          <rect width="30" height="30" fill={b} />
          <line x1="30" y1="0" x2="30" y2="30" stroke="#fff" />
        </>
      )}
      {(id === 'slide' || id === 'push') && (
        <>
          <rect width="56" height="30" fill={a} />
          <rect x="22" width="34" height="30" fill={b} />
          <path d="M18 15h-10M12 11l-4 4 4 4" stroke="#fff" fill="none" />
        </>
      )}
      {id === 'zoom' && (
        <>
          <rect width="56" height="30" fill={a} />
          <rect x="14" y="7" width="28" height="16" fill={b} />
        </>
      )}
    </svg>
  );
}

function TitleList() {
  const t = useT();
  const presets = [
    { label: t('titles.title'), text: t('text.default') },
    { label: t('titles.lowerThird'), text: 'Name\nFunktion' },
    { label: t('titles.subtitle'), text: t('titles.subtitleText') },
  ];
  return (
    <div className="flex h-full flex-col gap-1 overflow-y-auto p-2">
      {presets.map((p) => (
        <button key={p.label} className="flex h-9 items-center gap-2 rounded-md border border-line bg-bg2 px-2 text-left hover:border-accent" onClick={() => addTextClip(p.text)}>
          <Icon name="text" size={14} className="text-[#a68be0]" />
          <span className="flex-1">{p.label}</span>
          <Badge>+</Badge>
        </button>
      ))}
      <button className="flex h-9 items-center gap-2 rounded-md border border-line bg-bg2 px-2 text-left hover:border-accent" onClick={() => addSolidClip()}>
        <span className="h-3.5 w-3.5 rounded bg-[#1d4ed8]" />
        <span className="flex-1">{t('titles.solid')}</span>
        <Badge>+</Badge>
      </button>
      <div className="mt-2 flex flex-col gap-1">
        <ComingSoon phase={3}>{t('titles.shapes')}</ComingSoon>
        <ComingSoon phase={3}>{t('titles.srt')}</ComingSoon>
        <ComingSoon phase={3}>{t('titles.textAnim')}</ComingSoon>
      </div>
    </div>
  );
}
