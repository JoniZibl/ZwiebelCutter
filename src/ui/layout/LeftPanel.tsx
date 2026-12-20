import { useT, type TKey } from '../../i18n';
import { addSolidClip, addTextClip } from '../../state/actions';
import { EFFECTS, TRANSITIONS, applyEffect, applyTransition } from '../../state/fxLibrary';
import { ui, useUiStore, type LeftTab } from '../../state/uiStore';
import { Badge, ComingSoon } from '../common/controls';
import type { ShapeType } from '../../core/types';
import { addLowerThird, addShape, LOWER_THIRDS, type LowerThirdId } from '../../state/templates';
import { SubtitlePanel } from './SubtitlePanel';
import { Icon, type IconName } from '../common/Icon';
import { MediaPool } from '../mediaPool/MediaPool';
import { LibraryPanel } from '../library/LibraryPanel';
import { TextCutPanel } from '../magic/TextCutPanel';

const TABS: { id: LeftTab; icon: IconName; label: 'tab.media' | 'tab.library' | 'tab.effects' | 'tab.transitions' | 'tab.titles' | 'tab.audio' | 'tab.favorites' | 'tab.script' }[] = [
  { id: 'media', icon: 'media', label: 'tab.media' },
  { id: 'library', icon: 'star', label: 'tab.library' },
  { id: 'effects', icon: 'fx', label: 'tab.effects' },
  { id: 'transitions', icon: 'transition', label: 'tab.transitions' },
  { id: 'titles', icon: 'text', label: 'tab.titles' },
  { id: 'audio', icon: 'audio', label: 'tab.audio' },
  { id: 'script', icon: 'script', label: 'tab.script' },
  { id: 'favorites', icon: 'star', label: 'tab.favorites' },
];

export function LeftPanel({ only }: { only?: LeftTab }) {
  const t = useT();
  const tab = useUiStore((s) => s.leftTab);
  const active = only ?? tab;
  return (
    <div className="flex h-full min-h-0 flex-col">
      {!only && (
        <div className="zc-well mx-2 mt-2 flex h-9 shrink-0 items-center gap-0.5 rounded-xl p-1">
          {TABS.map((x) => (
            <button
              key={x.id}
              title={t(x.label)}
              onClick={() => ui().set({ leftTab: x.id })}
              className={`flex h-7 items-center gap-1.5 rounded-lg px-2 ${active === x.id ? 'zc-raised' : 'text-fg2 hover:bg-bg3/70 hover:text-fg'}`}
            >
              <Icon name={x.icon} size={14} />
              {active === x.id && <span className="zc-display text-[0.94rem] font-semibold">{t(x.label)}</span>}
            </button>
          ))}
        </div>
      )}
      <div className="min-h-0 flex-1">
        {active === 'media' && <MediaPool />}
        {active === 'library' && <LibraryPanel />}
        {active === 'audio' && <MediaPool filter="audio" />}
        {active === 'favorites' && <MediaPool filter="favorites" />}
        {active === 'effects' && <FxList />}
        {active === 'transitions' && <TransitionList />}
        {active === 'titles' && <TitleList />}
        {active === 'script' && <TextCutPanel inSheet={!!only} />}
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
              <Icon name="fx" size={13} className="text-accenthi" />
              <span className="flex-1">{t(e.label)}</span>
              <button className="text-fg3 hover:text-accenthi" onClick={() => applyEffect(ui().selection, e.id)}>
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
              <span className="text-[0.88rem]">{t(x.label)}</span>
            </div>
          ),
        )}
      </div>
    </div>
  );
}

function TransitionGlyph({ id }: { id: string }) {
  const a = 'var(--zc-accenthi)',
    b = 'var(--zc-clip-audio-sel)';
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
    { label: t('titles.subtitle'), text: t('titles.subtitleText') },
  ];
  const head = (s: string) => <div className="mb-1 mt-2 px-0.5 text-[0.96rem] font-semibold text-fg2 first:mt-0">{s}</div>;
  const shapes: ShapeType[] = ['rect', 'ellipse', 'triangle', 'star', 'line', 'arrow'];
  return (
    <div className="flex h-full flex-col overflow-y-auto p-2">
      {head(t('titles.text'))}
      <div className="flex flex-col gap-1">
        {presets.map((p) => (
          <button key={p.label} className="flex h-9 items-center gap-2 rounded-md border border-line bg-bg2 px-2 text-left hover:border-accent" onClick={() => addTextClip(p.text)}>
            <Icon name="text" size={14} className="text-gold" />
            <span className="flex-1">{p.label}</span>
            <Badge>+</Badge>
          </button>
        ))}
        <button className="flex h-9 items-center gap-2 rounded-md border border-line bg-bg2 px-2 text-left hover:border-accent" onClick={() => addSolidClip()}>
          <span className="h-3.5 w-3.5 rounded bg-accent" />
          <span className="flex-1">{t('titles.solid')}</span>
          <Badge>+</Badge>
        </button>
      </div>
      {head(t('titles.lowerThirds'))}
      <div className="grid grid-cols-2 gap-1.5">
        {LOWER_THIRDS.map((id) => (
          <button key={id} className="flex flex-col items-stretch gap-1 rounded-md border border-line bg-bg2 p-1.5 text-left hover:border-accent" onClick={() => addLowerThird(id)} title={t(`lt.${id}` as TKey)}>
            <LowerThirdGlyph id={id} />
            <span className="text-[0.88rem]">{t(`lt.${id}` as TKey)}</span>
          </button>
        ))}
      </div>
      {head(t('titles.shapesHead'))}
      <div className="grid grid-cols-3 gap-1.5">
        {shapes.map((s) => (
          <button key={s} className="flex flex-col items-center gap-1 rounded-md border border-line bg-bg2 py-2 hover:border-accent" onClick={() => addShape(s)} title={t(`shape.${s}` as TKey)}>
            <ShapeGlyph type={s} />
            <span className="text-[0.8rem] text-fg2">{t(`shape.${s}` as TKey)}</span>
          </button>
        ))}
      </div>
      <SubtitlePanel />
    </div>
  );
}

function LowerThirdGlyph({ id }: { id: LowerThirdId }) {
  const a = 'var(--zc-accenthi)';
  return (
    <svg viewBox="0 0 96 54" className="w-full rounded bg-bg3">
      <rect width="96" height="54" fill="var(--zc-bg3)" />
      {id === 'classic' && (
        <>
          <rect x="8" y="34" width="52" height="13" rx="1.5" fill="#0c0d12" opacity="0.85" />
          <rect x="8" y="34" width="2" height="13" fill={a} />
          <rect x="13" y="37" width="24" height="3" rx="1" fill="#fff" />
          <rect x="13" y="42" width="16" height="2" rx="1" fill="#d6d3ff" />
        </>
      )}
      {id === 'modern' && (
        <>
          <rect x="8" y="34" width="1.5" height="12" fill={a} />
          <rect x="12" y="35" width="26" height="3.5" rx="1" fill="#fff" />
          <rect x="12" y="41" width="18" height="2" rx="1" fill="#fff" />
        </>
      )}
      {id === 'band' && (
        <>
          <rect x="0" y="36" width="96" height="13" fill={a} />
          <rect x="35" y="39" width="26" height="3" rx="1" fill="#fff" />
          <rect x="40" y="44" width="16" height="2" rx="1" fill="#efeaff" />
        </>
      )}
      {id === 'pill' && (
        <>
          <rect x="8" y="38" width="44" height="9" rx="4.5" fill="#fff" />
          <rect x="13" y="41.5" width="30" height="2.5" rx="1" fill="#14151b" />
        </>
      )}
    </svg>
  );
}

function ShapeGlyph({ type }: { type: ShapeType }) {
  const c = 'var(--zc-accenthi)';
  return (
    <svg width="28" height="20" viewBox="0 0 28 20">
      {type === 'rect' && <rect x="3" y="3" width="22" height="14" rx="3" fill={c} />}
      {type === 'ellipse' && <ellipse cx="14" cy="10" rx="11" ry="7.5" fill={c} />}
      {type === 'triangle' && <path d="M14 2l11 16H3z" fill={c} />}
      {type === 'star' && <path d="M14 1.5l2.6 5.6 6.1.6-4.6 4.1 1.3 6-5.4-3.1-5.4 3.1 1.3-6-4.6-4.1 6.1-.6z" fill={c} />}
      {type === 'line' && <path d="M3 10h22" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />}
      {type === 'arrow' && <path d="M3 10h17M16 5l6 5-6 5" stroke="#ffd23f" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}
