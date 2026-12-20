import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { engine } from '../../engine/playbackEngine';
import { usePlaybackStore } from '../../state/playbackStore';
import { useProjectStore } from '../../state/projectStore';
import { deleteWords, removeFillers, shortenPauses, timelineWords, transcribeTimeline, useTextCut, type TlWord } from '../../state/textCut';
import { useAutoStore } from '../../state/autoEdit';
import { WHISPER_SIZES } from '../../state/transcribe';
import { Icon } from '../common/Icon';
import { clearPunchZooms, punchBusy, punchZooms } from '../../state/magic13';
import { toast } from '../../state/toastStore';

/** Pausen ab dieser Länge (Sekunden) werden im Text als Marke gezeigt */
const PAUSE_SHOW = 1;

export function TextCutPanel({ inSheet = false }: { inSheet?: boolean }) {
  const t = useT();
  const project = useProjectStore((s) => s.project);
  const tl = project.timelines[project.activeTimelineId];
  const fps = project.settings.fps;
  const segs = useMemo(() => timelineWords(tl, project), [tl, project]);
  const frame = usePlaybackStore((s) => s.frame);
  const busy = useTextCut((s) => s.busy);
  const stage = useTextCut((s) => s.stage);
  const progress = useTextCut((s) => s.progress);
  const model = useAutoStore((s) => s.subModel);
  const [sel, setSel] = useState<string[]>([]);
  const anchor = useRef<number | null>(null);
  const dragging = useRef(false);
  const box = useRef<HTMLDivElement>(null);

  const flat = useMemo(() => segs.flatMap((s) => s.words), [segs]);
  const order = useMemo(() => new Map(flat.map((w, i) => [w.key, i])), [flat]);
  const missing = segs.filter((s) => !s.media.transcript);
  const missingMedia = new Set(missing.map((s) => s.media.id)).size;
  const fillers = flat.filter((w) => w.filler).length;
  const current = flat.find((w) => frame >= w.f0 && frame < w.f1)?.key;
  const selSet = new Set(sel);

  // Auswahl verwerfen, wenn sich die Timeline ändert (Wörter haben neue Schlüssel)
  useEffect(() => setSel((s) => s.filter((k) => order.has(k))), [order]);
  // aktuelles Wort beim Abspielen sichtbar halten
  useEffect(() => {
    if (!current || !box.current) return;
    const el = box.current.querySelector(`[data-key="${current}"]`) as HTMLElement | null;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const b = box.current.getBoundingClientRect();
    if (r.top < b.top + 8 || r.bottom > b.bottom - 8) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [current]);
  useEffect(() => {
    const up = () => (dragging.current = false);
    window.addEventListener('pointerup', up);
    return () => window.removeEventListener('pointerup', up);
  }, []);

  const range = (a: number, b: number) => flat.slice(Math.min(a, b), Math.max(a, b) + 1).map((w) => w.key);
  const down = (w: TlWord, e: React.PointerEvent) => {
    const i = order.get(w.key)!;
    if (e.shiftKey && anchor.current != null) setSel(range(anchor.current, i));
    else {
      anchor.current = i;
      setSel([w.key]);
      engine.seek(w.f0);
    }
    dragging.current = true;
    box.current?.focus();
  };
  const enter = (w: TlWord) => {
    if (dragging.current && anchor.current != null) setSel(range(anchor.current, order.get(w.key)!));
  };
  const del = () => {
    if (!sel.length) return;
    deleteWords(sel);
    setSel([]);
  };

  if (!segs.length)
    return (
      <div className="p-4 text-fg3" data-testid="textcut-empty">
        {t('tc.empty')}
      </div>
    );

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="textcut">
      <div className="shrink-0 px-3 pb-2 pt-3">
        {!inSheet && <div className="zc-display text-[1.15rem] font-bold tracking-[-0.01em]">{t('tc.title')}</div>}
        <div className="text-[0.9rem] leading-snug text-fg3">{t('tc.hint')}</div>
      </div>

      {(missingMedia > 0 || busy) && (
        <div className="mx-3 mb-2 shrink-0 rounded-2xl bg-accent/10 p-3">
          {busy ? (
            <div data-testid="textcut-progress">
              <div className="mb-1.5 text-[0.92rem] font-semibold">{t(stage === 'download' ? 'subs.download' : stage === 'transcribe' ? 'subs.transcribe' : 'subs.decode', { p: Math.round(progress * 100) })}</div>
              <div className="h-1.5 overflow-hidden rounded-full bg-bg3">
                <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
              </div>
            </div>
          ) : (
            <>
              <div className="mb-2 text-[0.92rem] leading-snug text-fg2">{t('tc.need', { n: missingMedia, mb: WHISPER_SIZES[model] })}</div>
              <button data-testid="textcut-transcribe" className="zc-primary zc-display flex h-9 w-full items-center justify-center gap-2 rounded-full font-bold" onClick={() => void transcribeTimeline()}>
                <Icon name="text" size={14} /> {t('tc.transcribe')}
              </button>
            </>
          )}
        </div>
      )}

      {flat.length > 0 && (
        <div className="flex shrink-0 flex-wrap gap-1.5 px-3 pb-2">
          <button data-testid="textcut-fillers" disabled={!fillers} className="zc-raised h-8 rounded-full px-3 text-[0.9rem] font-semibold disabled:opacity-40" onClick={() => removeFillers()}>
            {t('tc.fillers', { n: fillers })}
          </button>
          <button data-testid="textcut-pauses" className="zc-raised h-8 rounded-full px-3 text-[0.9rem] font-semibold" onClick={() => shortenPauses(PAUSE_SHOW)}>
            {t('tc.pauses')}
          </button>
        </div>
      )}
      {flat.length > 0 && <ZoomRow />}

      <div
        ref={box}
        tabIndex={0}
        data-testid="textcut-text"
        className="relative min-h-0 flex-1 select-none overflow-y-auto px-3 pb-16 text-[1.06rem] leading-[1.9] outline-none"
        onKeyDown={(e) => {
          if ((e.key === 'Delete' || e.key === 'Backspace') && sel.length) {
            e.preventDefault();
            e.stopPropagation();
            del();
          } else if (e.key === 'Escape') setSel([]);
        }}
      >
        {segs.map((s) => (
          <div key={s.clip.id} className="mb-3">
            <div className="mb-0.5 truncate text-[0.78rem] font-semibold text-fg3">{s.clip.name}</div>
            {!s.words.length && <div className="text-[0.92rem] italic text-fg3">{s.media.transcript ? t('tc.noWords') : '…'}</div>}
            <p>
              {s.words.map((w, i) => {
                const prev = s.words[i - 1];
                const gap = prev ? (w.f0 - prev.f1) / fps : 0;
                const isSel = selSet.has(w.key);
                return (
                  <Fragment key={w.key}>
                    {gap >= PAUSE_SHOW && (
                      <span className="mx-0.5 inline-flex h-5 items-center rounded-full bg-bg3 px-1.5 align-middle text-[0.74rem] font-semibold text-fg3" title={t('tc.pause')}>
                        {gap.toFixed(1)} s
                      </span>
                    )}
                    <span
                      data-key={w.key}
                      onPointerDown={(e) => down(w, e)}
                      onPointerEnter={() => enter(w)}
                      className={`cursor-text rounded-[5px] px-[2px] py-[1px] transition-colors ${
                        isSel ? 'bg-accent text-white' : w.key === current ? 'bg-accent/25 text-fg' : w.filler ? 'text-fg3 underline decoration-wavy decoration-accent/60 underline-offset-4' : 'hover:bg-bg3'
                      }`}
                    >
                      {w.text}
                    </span>{' '}
                  </Fragment>
                );
              })}
            </p>
          </div>
        ))}
        {sel.length > 0 && (
          <div className="pointer-events-none sticky bottom-2 flex justify-center">
            <button data-testid="textcut-delete" className="zc-primary pointer-events-auto flex h-9 items-center gap-2 rounded-full px-4 text-[0.95rem] font-bold shadow-lg" onPointerDown={(e) => e.stopPropagation()} onClick={del}>
              <Icon name="trash" size={13} /> {t('tc.delete', { n: sel.length })}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** Sprung-Zooms: an Satzanfängen abwechselnd näher heran */
function ZoomRow() {
  const t = useT();
  const [strength, setStrength] = useState(0.12);
  const [smooth, setSmooth] = useState(false);
  const [faces, setFaces] = useState(true);
  const busy = punchBusy((st) => st.progress);
  const sel = 'h-8 rounded-full bg-bg3 px-2 text-[0.88rem] outline-none';
  return (
    <div className="mx-3 mb-2 flex shrink-0 flex-wrap items-center gap-1.5 rounded-2xl bg-bg2/70 p-2" data-testid="punch-row">
      <span className="mr-auto text-[0.9rem] font-semibold">{t('pz.title')}</span>
      <select data-testid="punch-strength" className={sel} value={strength} onChange={(e) => setStrength(+e.target.value)}>
        <option value={0.08}>{t('pz.light')}</option>
        <option value={0.12}>{t('pz.medium')}</option>
        <option value={0.18}>{t('pz.strong')}</option>
      </select>
      <select data-testid="punch-style" className={sel} value={smooth ? 'smooth' : 'cut'} onChange={(e) => setSmooth(e.target.value === 'smooth')}>
        <option value="cut">{t('pz.cut')}</option>
        <option value="smooth">{t('pz.smooth')}</option>
      </select>
      <label className="flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-bg3 px-2.5 text-[0.88rem]" title={t('pz.facesTip')}>
        <input data-testid="punch-faces" type="checkbox" className="accent-[rgb(var(--zc-accent))]" checked={faces} onChange={(e) => setFaces(e.target.checked)} />
        {t('pz.faces')}
      </label>
      <button
        data-testid="punch-go"
        disabled={busy !== null}
        className="zc-primary h-8 rounded-full px-3 text-[0.9rem] font-bold disabled:opacity-60"
        onClick={() => void punchZooms({ strength, smooth, faces })}
      >
        {busy !== null ? t('pz.searching', { p: Math.round(busy * 100) }) : t('pz.go')}
      </button>
      <button data-testid="punch-clear" className="h-8 rounded-full px-2 text-[0.86rem] text-fg3 hover:text-fg" title={t('pz.clearTip')} onClick={() => clearPunchZooms() && toast(t('pz.cleared'))}>
        {t('pz.clear')}
      </button>
    </div>
  );
}
