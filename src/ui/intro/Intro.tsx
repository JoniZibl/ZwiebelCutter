/**
 * Einführung beim ersten Start:
 * 1. Willkommen – was ZwiebelCutter verspricht, Sprache, Arbeitsweise (Einfach/Profi)
 *    und wie es losgeht (Beispielprojekt oder eigenes Video).
 * 2. Rundgang – hebt nacheinander die wichtigsten Bereiche des Editors hervor.
 */
import { useEffect, useLayoutEffect, useState } from 'react';
import { useT, type TKey } from '../../i18n';
import { openSampleProject } from '../../state/sampleProject';
import { toast } from '../../state/toastStore';
import { ui, useUiStore } from '../../state/uiStore';
import { Aurora, BrandMark, Wordmark } from '../common/Brand';
import { Icon, type IconName } from '../common/Icon';
import { useDevice } from '../mobile/device';
import { playOnionRain, rainActive } from '../common/onionRain';
import { endTour, finishWelcome, skipIntro, startTour, useIntroStore } from './introStore';

export { startTour } from './introStore';

/** Beispielprojekt öffnen (Startbildschirm schließen) und danach den Rundgang zeigen */
export async function openSample(withTour: boolean) {
  let ok = true;
  const work = openSampleProject().catch((e) => {
    ok = false;
    toast((e as Error).message, 'error');
  });
  // Zwiebelregen deckt Willkommen bzw. Startbildschirm zu, darunter öffnet sich das Beispiel
  await playOnionRain(work, () => {
    finishWelcome();
    if (ok) ui().set({ home: false, dialog: null, mobileSheet: null, page: 'edit' });
  }).catch(() => {});
  // nur, wenn der Rundgang nicht schon (automatisch) gezeigt wird oder wurde
  const st = useIntroStore.getState();
  if (ok && withTour && !st.tour && !st.tourSeen) startTour();
}

// ------------------------------------------------------------------ Willkommen

export function Welcome() {
  const show = useIntroStore((s) => s.welcome);
  if (!show) return null;
  return <WelcomeScreen />;
}

function WelcomeScreen() {
  const t = useT();
  const { mobile } = useDevice();
  const lang = useUiStore((s) => s.lang);
  const mode = useUiStore((s) => s.mode);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const last = 2;

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        skipIntro();
      }
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, []);

  const own = () => finishWelcome();
  const sample = async () => {
    setBusy(true);
    await openSample(true);
    setBusy(false);
  };

  return (
    <div data-testid="welcome" className="fixed inset-0 z-[120] overflow-y-auto bg-bg0" role="dialog" aria-modal="true" aria-label={t('intro.title')}>
      <div className="pointer-events-none fixed inset-0">
        <Aurora />
      </div>
      <div className={`relative mx-auto flex min-h-full max-w-[52rem] flex-col ${mobile ? 'px-5 pb-6 pt-5' : 'px-10 pb-10 pt-8'}`}>
        <header className="flex items-center gap-3">
          <BrandMark size={mobile ? 28 : 32} />
          <Wordmark className="text-[1.3rem]" />
          <div className="flex-1" />
          <button data-testid="welcome-skip" className="h-9 rounded-full px-3 text-[0.95rem] text-fg3 hover:bg-bg3 hover:text-fg" onClick={skipIntro}>
            {t('intro.skip')}
          </button>
        </header>

        <div key={step} className="zc-rise flex flex-1 flex-col justify-center py-8">
          {step === 0 && (
            <>
              <h1 className={`zc-display font-extrabold tracking-[-0.03em] ${mobile ? 'text-[2.1rem] leading-[1.05]' : 'text-[3.2rem] leading-[1]'}`}>{t('intro.title')}</h1>
              <p className="mt-4 max-w-[34rem] text-[1.12rem] leading-relaxed text-fg2">{t('intro.lead')}</p>
              <ul className="mt-8 space-y-4">
                {(
                  [
                    ['lock', 'intro.p1', 'intro.p1Text'],
                    ['check', 'intro.p2', 'intro.p2Text'],
                    ['film', 'intro.p3', 'intro.p3Text'],
                  ] as [IconName, TKey, TKey][]
                ).map(([icon, title, text]) => (
                  <li key={title} className="flex gap-4">
                    <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent/20 text-accenthi">
                      <Icon name={icon} size={16} />
                    </span>
                    <div>
                      <div className="zc-display text-[1.08rem] font-bold">{t(title)}</div>
                      <div className="text-[0.98rem] text-fg2">{t(text)}</div>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="mt-9 flex items-center gap-2" role="radiogroup" aria-label={t('intro.lang')}>
                <span className="mr-1 text-fg3">{t('intro.lang')}</span>
                {(
                  [
                    ['de', 'Deutsch'],
                    ['en', 'English'],
                  ] as const
                ).map(([l, name]) => (
                  <button
                    key={l}
                    role="radio"
                    aria-checked={lang === l}
                    data-testid={`welcome-lang-${l}`}
                    className={`h-9 rounded-full px-4 font-semibold ${lang === l ? 'zc-raised text-fg' : 'text-fg3 hover:bg-bg3 hover:text-fg'}`}
                    onClick={() => ui().set({ lang: l })}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <h1 className={`zc-display font-extrabold tracking-[-0.03em] ${mobile ? 'text-[2rem] leading-[1.05]' : 'text-[2.8rem] leading-[1.02]'}`}>{t('intro.modeTitle')}</h1>
              <p className="mt-3 text-[1.05rem] text-fg2">{t('intro.modeLead')}</p>
              <div className={`mt-7 grid gap-4 ${mobile ? 'grid-cols-1' : 'grid-cols-2'}`} role="radiogroup">
                {(['easy', 'pro'] as const).map((m) => (
                  <button
                    key={m}
                    role="radio"
                    aria-checked={mode === m}
                    data-testid={`welcome-mode-${m}`}
                    className={`zc-card flex flex-col items-start gap-2 !rounded-[22px] p-5 text-left transition-[border-color,box-shadow] ${mode === m ? '!border-accenthi shadow-[0_0_0_2px_rgb(var(--zc-glow)/0.55)]' : 'hover:!border-accent/50'}`}
                    onClick={() => {
                      ui().set({ mode: m });
                      setStep(2);
                    }}
                  >
                    <ModePreview pro={m === 'pro'} />
                    <div className="zc-display mt-2 text-[1.3rem] font-extrabold">{t(m === 'easy' ? 'mode.easy' : 'mode.pro')}</div>
                    <div className="text-[0.98rem] leading-snug text-fg2">{t(m === 'easy' ? 'intro.easyText' : 'intro.proText')}</div>
                  </button>
                ))}
              </div>
              <p className="mt-4 text-[0.92rem] text-fg3">{t('intro.modeLater')}</p>
            </>
          )}

          {step === 2 && (
            <>
              <h1 className={`zc-display font-extrabold tracking-[-0.03em] ${mobile ? 'text-[2rem] leading-[1.05]' : 'text-[2.8rem] leading-[1.02]'}`}>{t('intro.startTitle')}</h1>
              <div className={`mt-7 grid gap-4 ${mobile ? 'grid-cols-1' : 'grid-cols-2'}`}>
                <button data-testid="welcome-sample" disabled={busy} className="zc-card group flex flex-col items-start gap-2 !rounded-[22px] p-5 text-left hover:!border-accent/50 disabled:opacity-70" onClick={() => void sample()}>
                  <span className="zc-primary flex h-11 w-11 items-center justify-center rounded-full">
                    {busy ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <Icon name="play" size={15} />}
                  </span>
                  <div className="zc-display mt-1 text-[1.25rem] font-extrabold">{t(busy ? 'intro.sampleBusy' : 'intro.sample')}</div>
                  <div className="text-[0.98rem] leading-snug text-fg2">{t('intro.sampleText')}</div>
                </button>
                <button data-testid="welcome-own" disabled={busy} className="zc-card flex flex-col items-start gap-2 !rounded-[22px] p-5 text-left hover:!border-accent/50" onClick={own}>
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-accent/20 text-accenthi">
                    <Icon name="plus" size={15} />
                  </span>
                  <div className="zc-display mt-1 text-[1.25rem] font-extrabold">{t('intro.own')}</div>
                  <div className="text-[0.98rem] leading-snug text-fg2">{t('intro.ownText')}</div>
                </button>
              </div>
            </>
          )}
        </div>

        <footer className="flex items-center gap-3">
          <div className="flex gap-1.5" aria-hidden>
            {[0, 1, 2].map((i) => (
              <span key={i} className={`h-2 rounded-full transition-all ${i === step ? 'w-6 bg-accenthi' : 'w-2 bg-fg3/40'}`} />
            ))}
          </div>
          <div className="flex-1" />
          {step > 0 && (
            <button className="h-10 rounded-full px-4 font-semibold text-fg2 hover:bg-bg3" onClick={() => setStep(step - 1)}>
              {t('intro.back')}
            </button>
          )}
          {step < last && (
            <button data-testid="welcome-next" className="zc-primary zc-display flex h-10 items-center gap-2 rounded-full px-6 font-bold" onClick={() => setStep(step + 1)}>
              {t('intro.next')} <Icon name="chevronRight" size={12} />
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}

/** Kleine Skizze der Oberfläche: Einfach = wenige große Knöpfe, Profi = viele Spuren */
function ModePreview({ pro }: { pro: boolean }) {
  return (
    <div className="flex h-[5.5rem] w-full flex-col gap-1.5 rounded-[14px] bg-bg0/70 p-2.5" aria-hidden>
      <div className="flex flex-1 gap-1.5">
        {pro && <div className="w-[22%] rounded-md bg-fg3/15" />}
        <div className="flex-1 rounded-md bg-[linear-gradient(135deg,rgb(var(--zc-glow)/0.45),rgb(var(--zc-glow)/0.12))]" />
        {pro && <div className="w-[22%] rounded-md bg-fg3/15" />}
      </div>
      {pro ? (
        <div className="flex flex-col gap-[3px]">
          {[0.7, 0.45, 0.85, 0.6].map((w, i) => (
            <div key={i} className="h-[5px] rounded-full bg-accent/60" style={{ width: `${w * 100}%`, marginLeft: `${i * 6}%`, opacity: 1 - i * 0.15 }} />
          ))}
        </div>
      ) : (
        <div className="flex gap-1.5">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-5 flex-1 rounded-md bg-accent/55" />
          ))}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Rundgang

interface Step {
  /** CSS-Selektoren; der erste sichtbare wird hervorgehoben */
  sel: string[];
  title: TKey;
  text: TKey;
}

const DESKTOP: Step[] = [
  { sel: ['[data-tour="viewer"]', '[data-collab="center"]'], title: 'tour.viewer', text: 'tour.viewerText' },
  { sel: ['[data-collab="timeline"]'], title: 'tour.timeline', text: 'tour.timelineText' },
  { sel: ['[data-collab="left"]'], title: 'tour.media', text: 'tour.mediaText' },
  { sel: ['[data-collab="right"]'], title: 'tour.inspector', text: 'tour.inspectorText' },
  { sel: ['[data-tour="pages"]'], title: 'tour.pages', text: 'tour.pagesText' },
  { sel: ['[data-tour="mode"]'], title: 'tour.mode', text: 'tour.modeText' },
  { sel: ['[data-testid="palette-open"]'], title: 'tour.palette', text: 'tour.paletteText' },
  { sel: ['[data-tour="export"]'], title: 'tour.export', text: 'tour.exportText' },
];

const MOBILE: Step[] = [
  { sel: ['[data-tour="m-viewer"]'], title: 'tour.viewer', text: 'tour.mViewerText' },
  { sel: ['[data-tour="m-timeline"]'], title: 'tour.timeline', text: 'tour.mTimelineText' },
  { sel: ['[data-testid="m-toolbar"]'], title: 'tour.mTools', text: 'tour.mToolsText' },
  { sel: ['[data-testid="m-export"]'], title: 'tour.export', text: 'tour.exportText' },
];

function visibleRect(sel: string[]): DOMRect | null {
  for (const s of sel) {
    const el = document.querySelector(s);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 4 && r.height > 4) return r;
  }
  return null;
}

/** Startet den Rundgang beim ersten Betreten des Editors und zeichnet ihn */
export function Tour() {
  const active = useIntroStore((s) => s.tour);
  const seen = useIntroStore((s) => s.tourSeen);
  const welcome = useIntroStore((s) => s.welcome);
  const home = useUiStore((s) => s.home);
  const dialog = useUiStore((s) => s.dialog);
  useEffect(() => {
    if (active || seen || welcome || home || dialog) return;
    // erst nach dem Zwiebelregen
    const id = setInterval(() => {
      if (rainActive()) return;
      clearInterval(id);
      startTour();
    }, 700);
    return () => clearInterval(id);
  }, [active, seen, welcome, home, dialog]);
  if (!active || home) return null;
  return <TourOverlay />;
}

function TourOverlay() {
  const t = useT();
  const { mobile } = useDevice();
  const steps = mobile ? MOBILE : DESKTOP;
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [vw, setVw] = useState({ w: window.innerWidth, h: window.innerHeight });

  // Schritte ohne sichtbares Ziel (z. B. ausgeblendete Leiste) überspringen
  const avail = steps.filter((s) => visibleRect(s.sel));
  const step = avail[Math.min(i, avail.length - 1)];

  useEffect(() => {
    ui().set({ dialog: null, mobileSheet: null, focusMode: false });
  }, []);

  useLayoutEffect(() => {
    let raf = 0;
    const tick = () => {
      const r = step ? visibleRect(step.sel) : null;
      setRect((o) => (o && r && o.x === r.x && o.y === r.y && o.width === r.width && o.height === r.height ? o : r));
      setVw((o) => (o.w === window.innerWidth && o.h === window.innerHeight ? o : { w: window.innerWidth, h: window.innerHeight }));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [step]);

  const next = () => (i >= avail.length - 1 ? endTour() : setI(i + 1));
  const back = () => setI(Math.max(0, i - 1));

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const k = e.key;
      if (!['Escape', 'ArrowRight', 'ArrowLeft', 'Enter', ' '].includes(k)) return;
      e.preventDefault();
      e.stopPropagation();
      if (k === 'Escape') endTour();
      else if (k === 'ArrowLeft') back();
      else next();
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  });

  useEffect(() => {
    if (!step) endTour();
  }, [step]);
  if (!step) return null;

  const pad = 6;
  const hole = rect ? { x: rect.x - pad, y: rect.y - pad, w: rect.width + pad * 2, h: rect.height + pad * 2 } : null;
  // Sprechblase: neben das Ziel, wo am meisten Platz ist
  const bw = Math.min(vw.w - 24, mobile ? 360 : 380);
  let pos: { left: number; top: number } = { left: (vw.w - bw) / 2, top: vw.h / 2 - 90 };
  if (hole) {
    const below = vw.h - (hole.y + hole.h);
    const above = hole.y;
    const right = vw.w - (hole.x + hole.w);
    const left = hole.x;
    const est = 200;
    const cx = Math.min(vw.w - bw - 12, Math.max(12, hole.x + hole.w / 2 - bw / 2));
    if (below >= est + 16) pos = { left: cx, top: hole.y + hole.h + 14 };
    else if (above >= est + 16) pos = { left: cx, top: hole.y - est - 14 };
    else if (right >= bw + 28) pos = { left: hole.x + hole.w + 14, top: Math.min(vw.h - est - 12, Math.max(12, hole.y + hole.h / 2 - est / 2)) };
    else if (left >= bw + 28) pos = { left: hole.x - bw - 14, top: Math.min(vw.h - est - 12, Math.max(12, hole.y + hole.h / 2 - est / 2)) };
    else pos = { left: cx, top: Math.max(12, Math.min(vw.h - est - 12, hole.y + hole.h / 2 - est / 2)) };
  }

  return (
    <div data-testid="tour" className="fixed inset-0 z-[110]" role="dialog" aria-modal="true" aria-label={t(step.title)}>
      {/* Abdunkeln mit Loch um das Ziel; Klick daneben geht weiter */}
      <div className="absolute inset-0" onClick={next} />
      {hole && (
        <div
          data-testid="tour-hole"
          className="pointer-events-none absolute rounded-[18px] border-2 border-accenthi/80"
          style={{
            left: hole.x,
            top: hole.y,
            width: hole.w,
            height: hole.h,
            boxShadow: '0 0 0 9999px rgb(8 4 12 / 0.66), 0 0 28px 2px rgb(var(--zc-glow) / 0.55)',
            transition: 'left .32s var(--zc-ease), top .32s var(--zc-ease), width .32s var(--zc-ease), height .32s var(--zc-ease)',
          }}
        />
      )}
      <div
        key={i}
        data-testid="tour-card"
        className="zc-card zc-pop absolute !rounded-[20px] p-5 shadow-[0_24px_60px_-16px_rgb(0_0_0/0.9)]"
        style={{ left: pos.left, top: pos.top, width: bw, transition: 'left .32s var(--zc-ease), top .32s var(--zc-ease)' }}
      >
        <div className="flex items-baseline gap-2">
          <div className="zc-display flex-1 text-[1.2rem] font-extrabold leading-tight">{t(step.title)}</div>
          <span className="tc shrink-0 text-[0.85rem] text-fg3" data-testid="tour-count">
            {Math.min(i, avail.length - 1) + 1} / {avail.length}
          </span>
        </div>
        <p className="mt-2 text-[0.98rem] leading-relaxed text-fg2">{t(step.text)}</p>
        <div className="mt-4 flex items-center gap-2">
          <button data-testid="tour-skip" className="h-9 rounded-full px-3 text-[0.92rem] text-fg3 hover:bg-bg3 hover:text-fg" onClick={() => endTour()}>
            {t('tour.end')}
          </button>
          <div className="flex-1" />
          {i > 0 && (
            <button className="h-9 rounded-full px-3.5 font-semibold text-fg2 hover:bg-bg3" onClick={back}>
              {t('intro.back')}
            </button>
          )}
          <button data-testid="tour-next" autoFocus className="zc-primary zc-display h-9 rounded-full px-5 font-bold" onClick={next}>
            {i >= avail.length - 1 ? t('tour.done') : t('intro.next')}
          </button>
        </div>
      </div>
    </div>
  );
}
