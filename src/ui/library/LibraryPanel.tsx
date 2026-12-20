/**
 * Inhalte-Bibliothek: Musik, Soundeffekte, Sticker und Schriften – alles frei
 * verwendbar (CC0 bzw. SIL OFL), lokal erzeugt, mit einem Tippen eingefügt.
 */
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { addLibraryItem, preview, SFX, SONGS, STICKER_ITEMS, stopPreview, type LibItem } from '../../library/catalog';
import { fontValue, LIB_FONTS, loadLibFont, type LibFont } from '../../library/fonts';
import { STICKERS, stickerSvg } from '../../library/stickers';
import * as A from '../../state/actions';
import { getTimeline } from '../../state/projectStore';
import { ui, useUiStore } from '../../state/uiStore';
import { Icon } from '../common/Icon';

type Sec = 'music' | 'sfx' | 'sticker' | 'fonts';

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

export function LibraryPanel() {
  const t = useT();
  const [sec, setSec] = useState<Sec>('music');
  const [playing, setPlaying] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => () => stopPreview(), []);

  const play = async (id: string) => {
    if (playing === id) {
      stopPreview();
      setPlaying(null);
      return;
    }
    setBusy(id);
    try {
      await preview(id, () => setPlaying((p) => (p === id ? null : p)));
      setPlaying(id);
    } finally {
      setBusy(null);
    }
  };
  const add = async (it: LibItem) => {
    setBusy(it.id);
    try {
      stopPreview();
      setPlaying(null);
      await addLibraryItem(it);
      if (useUiStore.getState().mobileSheet) ui().set({ mobileSheet: null });
    } finally {
      setBusy(null);
    }
  };

  const secs: [Sec, string][] = [
    ['music', t('lib.music')],
    ['sfx', t('lib.sfx')],
    ['sticker', t('lib.stickers')],
    ['fonts', t('lib.fonts')],
  ];
  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="library">
      <div className="mx-2 mt-2 flex shrink-0 gap-1 rounded-full bg-bg1/60 p-1">
        {secs.map(([k, l]) => (
          <button
            key={k}
            data-testid={`lib-sec-${k}`}
            className={`zc-display h-7 flex-1 rounded-full text-[0.86rem] font-semibold ${sec === k ? 'zc-raised text-fg' : 'text-fg3 hover:text-fg'}`}
            onClick={() => setSec(k)}
          >
            {l}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {sec === 'music' && (
          <div className="flex flex-col gap-1">
            {SONGS.map((s) => (
              <AudioRow key={s.id} it={s} playing={playing === s.id} busy={busy === s.id} onPlay={() => play(s.id)} onAdd={() => add(s)} />
            ))}
          </div>
        )}
        {sec === 'sfx' && (
          <div className="grid grid-cols-2 gap-1">
            {SFX.map((s) => (
              <AudioRow key={s.id} it={s} compact playing={playing === s.id} busy={busy === s.id} onPlay={() => play(s.id)} onAdd={() => add(s)} />
            ))}
          </div>
        )}
        {sec === 'sticker' && <StickerGrid busy={busy} onAdd={add} />}
        {sec === 'fonts' && <FontList />}
        <p className="mt-3 px-1 text-[0.8rem] leading-relaxed text-fg3">{sec === 'fonts' ? t('lib.fontsNote') : t('lib.note')}</p>
      </div>
    </div>
  );
}

function AudioRow({ it, playing, busy, compact, onPlay, onAdd }: { it: LibItem; playing: boolean; busy: boolean; compact?: boolean; onPlay: () => void; onAdd: () => void }) {
  const t = useT();
  const lang = useUiStore((s) => s.lang);
  return (
    <div data-testid={`lib-item-${it.id}`} className={`group flex items-center gap-2 rounded-xl px-1.5 ${compact ? 'h-11' : 'h-14'} hover:bg-bg3/60 ${playing ? 'bg-accent/10' : ''}`}>
      <button
        data-testid={`lib-play-${it.id}`}
        title={playing ? t('lib.stop') : t('lib.listen')}
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${playing ? 'zc-primary' : 'bg-bg3 text-fg2 hover:text-fg'}`}
        onClick={onPlay}
      >
        {busy ? <span className="zc-spin h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent" /> : <Icon name={playing ? 'stop' : 'play'} size={13} />}
      </button>
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold">{it.name[lang]}</div>
        {!compact && it.mood && <div className="truncate text-[0.8rem] text-fg3">{it.mood[lang]}</div>}
      </div>
      {!compact && it.seconds && <span className="tc text-[0.8rem] text-fg3">{mmss(it.seconds)}</span>}
      <button data-testid={`lib-add-${it.id}`} title={t('lib.add')} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-fg2 hover:bg-accent/20 hover:text-accenthi" onClick={onAdd} disabled={busy}>
        <Icon name="plus" size={15} />
      </button>
    </div>
  );
}

function StickerGrid({ busy, onAdd }: { busy: string | null; onAdd: (it: LibItem) => void }) {
  const lang = useUiStore((s) => s.lang);
  const urls = useMemo(() => STICKERS.map((s) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(stickerSvg(s))}`), [lang]);
  return (
    <div className="grid grid-cols-3 gap-2">
      {STICKER_ITEMS.map((it, i) => (
        <button
          key={it.id}
          data-testid={`lib-add-${it.id}`}
          title={it.name[lang]}
          className="checker relative flex aspect-square items-center justify-center rounded-xl border border-line p-2 transition-transform hover:-translate-y-0.5 hover:border-accent/60"
          onClick={() => onAdd(it)}
          disabled={!!busy}
        >
          <img src={urls[i]} alt={it.name[lang]} className="h-full w-full object-contain" draggable={false} />
          {busy === it.id && <span className="zc-spin absolute h-5 w-5 rounded-full border-2 border-white border-t-transparent" />}
        </button>
      ))}
    </div>
  );
}

function FontList() {
  const t = useT();
  const sel = useUiStore((s) => s.selection);
  const [ready, setReady] = useState<Set<string>>(new Set());
  useEffect(() => {
    let live = true;
    LIB_FONTS.forEach((f) => void loadLibFont(f).then(() => live && setReady((r) => new Set(r).add(f.family))));
    return () => {
      live = false;
    };
  }, []);
  const textIds = sel.filter((id) => getTimeline().clips[id]?.kind === 'text');
  const apply = (f: LibFont) => {
    if (textIds.length) {
      A.updateClips(textIds, t('undo.property'), (c) => ({ ...c, text: { ...c.text!, fontFamily: fontValue(f) } }));
      return;
    }
    const before = new Set(Object.keys(getTimeline().clips));
    A.addTextClip();
    const made = Object.keys(getTimeline().clips).filter((id) => !before.has(id));
    A.updateClips(made, t('undo.property'), (c) => ({ ...c, text: { ...c.text!, fontFamily: fontValue(f) } }));
  };
  return (
    <div className="flex flex-col gap-1">
      <p className="mb-1 px-1 text-[0.85rem] text-fg2">{textIds.length ? t('lib.fontApply') : t('lib.fontNew')}</p>
      {LIB_FONTS.map((f) => (
        <button
          key={f.family}
          data-testid={`lib-font-${f.label.split(' ')[0]}`}
          className="flex h-12 items-center justify-between rounded-xl px-3 text-left hover:bg-bg3/60"
          onClick={() => apply(f)}
        >
          <span className="truncate text-[1.35rem]" style={{ fontFamily: ready.has(f.family) ? fontValue(f) : undefined, opacity: ready.has(f.family) ? 1 : 0.4 }}>
            {f.label.replace(/ \(.*\)/, '')}
          </span>
          <span className="shrink-0 text-[0.75rem] text-fg3">OFL</span>
        </button>
      ))}
    </div>
  );
}
