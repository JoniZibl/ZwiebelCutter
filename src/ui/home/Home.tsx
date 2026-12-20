/**
 * Startbildschirm: ruhig, mit nur drei Fragen – Neues Projekt (welches Format?),
 * weiter am letzten arbeiten, oder ein älteres Projekt öffnen. Alles Weitere
 * (Vorlagen, Dateien, Live-Sitzung) steht leise am Rand.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { listProjects, newProject, openProjectById, openProjectFile, openProjectFromFile, renameStoredProject, saveToIdb, deleteProject, type ProjectSummary } from '../../project/persistence';
import { backupProject, isPackage, openPackage, shareProject } from '../../project/package';
import { backupDue, backupState, type BackupState } from '../../project/backup';
import * as A from '../../state/actions';
import { getProject, useProjectStore } from '../../state/projectStore';
import { toast } from '../../state/toastStore';
import { ui, useUiStore } from '../../state/uiStore';
import { Aurora, BrandMark, Wordmark } from '../common/Brand';
import { Icon } from '../common/Icon';
import { useDevice } from '../mobile/device';
import { openSample } from '../intro/Intro';
import { playOnionRain, reducedMotion } from '../common/onionRain';
import { CloudChip } from '../cloud/CloudUi';
import { useCloud } from '../../cloud/sync';
import { projectEvents } from '../../project/persistence';

const FORMATS = [
  { id: 'landscape', w: 1920, h: 1080 },
  { id: 'portrait', w: 1080, h: 1920 },
  { id: 'square', w: 1080, h: 1080 },
] as const;

/** Startbildschirm öffnen (aktuelles Projekt vorher sichern, damit die Karte aktuell ist) */
export async function openHome() {
  await saveToIdb({ thumb: true }).catch(() => {});
  ui().set({ home: true, dialog: null, mobileSheet: null });
}

function closeHome() {
  ui().set({ home: false });
}

function useAgo() {
  const t = useT();
  return (ts: number) => {
    const m = Math.floor((Date.now() - ts) / 60000);
    if (m < 1) return t('home.now');
    if (m < 60) return t('home.minAgo', { n: m });
    const h = Math.floor(m / 60);
    if (h < 24) return t('home.hAgo', { n: h });
    const d = Math.floor(h / 24);
    return d === 1 ? t('home.yesterday') : t('home.dAgo', { n: d });
  };
}

const dur = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function Home() {
  const open = useUiStore((s) => s.home);
  if (!open) return null;
  return <HomeScreen />;
}

function HomeScreen() {
  const t = useT();
  const ago = useAgo();
  const { mobile } = useDevice();
  const currentId = useProjectStore((s) => s.project.id);
  const showOnStart = useUiStore((s) => s.homeOnStart);
  const lang = useUiStore((s) => s.lang);
  const [list, setList] = useState<ProjectSummary[] | null>(null);
  const [q, setQ] = useState('');
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [drag, setDrag] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const refresh = () => listProjects().then(setList);
  useEffect(() => {
    void refresh();
  }, [currentId]);
  // Projekte, die aus Google Drive dazukommen
  useEffect(() => {
    const f = () => void refresh();
    projectEvents.changed.add(f);
    return () => void projectEvents.changed.delete(f);
  }, []);

  const leave = (then?: () => unknown) => {
    setLeaving(true);
    setTimeout(async () => {
      await then?.();
      closeHome();
    }, 200);
  };
  /** In ein Projekt wechseln: mit Zwiebelregen (Projekt lädt schon, während es regnet) */
  const go = (then?: () => unknown) => {
    if (reducedMotion()) return leave(then);
    setBusy(true);
    void playOnionRain(Promise.resolve().then(() => then?.()), closeHome)
      .catch((e) => toast((e as Error).message, 'error'))
      .finally(() => setBusy(false));
  };

  // Leere Projekte (nicht das geöffnete) blenden wir aus – sie entstehen nebenbei
  const projects = useMemo(() => (list ?? []).filter((p) => !hidden.has(p.id) && (p.id === currentId || p.clipCount > 0 || p.mediaCount > 0)), [list, hidden, currentId]);
  const cur = projects.find((p) => p.id === currentId);
  const resume = cur && (cur.clipCount > 0 || cur.mediaCount > 0) ? cur : projects.find((p) => p.clipCount > 0);
  const rest = projects.filter((p) => p.id !== resume?.id);
  const shown = q.trim() ? rest.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase())) : rest;

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (ui().dialog) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT') return;
      if (e.key === 'Escape' || (e.key === 'Enter' && resume)) {
        e.preventDefault();
        e.stopPropagation();
        (e.key === 'Enter' ? go : leave)(resume && resume.id !== getProject().id ? () => openProjectById(resume.id) : undefined);
      }
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  });

  const start = (f: (typeof FORMATS)[number]) =>
    go(async () => {
      await newProject(undefined, { width: f.w, height: f.h });
      A.formatChoice.projectId = getProject().id;
    });
  const openP = (id: string) => go(() => openProjectById(id));
  const remove = (p: ProjectSummary) => {
    setHidden((s) => new Set(s).add(p.id));
    let undone = false;
    const timer = window.setTimeout(() => {
      if (!undone) void deleteProject(p.id).then(refresh);
    }, 6500);
    toast(t('home.deleted', { name: p.name }), 'info', {
      label: t('cmd.undo'),
      run: () => {
        undone = true;
        clearTimeout(timer);
        setHidden((s) => {
          const n = new Set(s);
          n.delete(p.id);
          return n;
        });
      },
    });
  };

  const onDrop = async (dt: DataTransfer) => {
    const entries = await A.entriesFromDataTransfer(dt);
    if (!entries.length) return;
    const first = entries[0].file;
    if (entries.length === 1 && (await isPackage(first))) return go(() => openPackage(first));
    if (entries.length === 1 && /\.(zcproj|json)$/i.test(first.name)) return go(() => openProjectFromFile(first));
    go(async () => {
      await newProject();
      const items = await A.importFiles(entries);
      if (items.length) A.appendMedia(items.map((m) => m.id));
    });
  };

  return (
    <div
      data-testid="home"
      className={`fixed inset-0 z-[95] overflow-y-auto bg-bg0 ${leaving || busy ? 'pointer-events-none' : ''}`}
      style={{ transition: 'opacity .2s var(--zc-ease), transform .2s var(--zc-ease)', opacity: leaving ? 0 : 1, transform: leaving ? 'scale(1.015)' : undefined }}
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        void onDrop(e.dataTransfer);
      }}
    >
      {/* Fließende Farbverläufe im Hintergrund */}
      <div className="pointer-events-none fixed inset-0">
        <Aurora />
      </div>

      <div className={`zc-fade relative mx-auto flex min-h-full max-w-[72rem] flex-col ${mobile ? 'px-4 pb-8 pt-4' : 'px-10 pb-10 pt-7'}`}>
        {/* Kopf */}
        <header className="flex items-center gap-3">
          <BrandMark size={mobile ? 30 : 36} className="drop-shadow-[0_4px_12px_rgb(208_67_127/0.5)]" />
          <div className="flex flex-col leading-none">
            <Wordmark className={mobile ? 'text-[1.35rem]' : 'text-[1.6rem]'} />
            <span className="zc-display mt-1 text-[0.8rem] font-medium text-gold/80">{t('app.by')}</span>
          </div>
          <div className="flex-1" />
          <CloudChip always />
          <button className="h-9 rounded-full px-3 text-[0.95rem] font-medium text-fg3 hover:bg-bg3 hover:text-fg" onClick={() => ui().set({ lang: lang === 'de' ? 'en' : 'de' })}>
            {lang.toUpperCase()}
          </button>
          {cur && (
            <button data-testid="home-back" className="zc-raised zc-display flex h-9 items-center gap-2 rounded-full px-4 text-[0.98rem] font-semibold" onClick={() => go()}>
              {t('home.back')} <Icon name="chevronRight" size={12} />
            </button>
          )}
        </header>

        <h1 className={`zc-display font-extrabold tracking-[-0.03em] ${mobile ? 'mt-7 text-[2rem] leading-[1.05]' : 'mt-12 text-[3.1rem] leading-[1]'}`}>{t('home.title')}</h1>

        {/* Neues Projekt + Weiter */}
        <div className={`mt-7 grid gap-4 ${mobile || !resume ? 'grid-cols-1' : 'grid-cols-[1.15fr_1fr]'}`}>
          <section className="zc-card !rounded-[24px] p-5">
            <div className="zc-display mb-4 flex items-center gap-2 text-[1.15rem] font-bold">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-accent/25 text-accenthi">
                <Icon name="plus" size={13} />
              </span>
              {t('home.new')}
            </div>
            <div className="grid grid-cols-3 gap-3">
              {FORMATS.map((f) => (
                <button
                  key={f.id}
                  data-testid={`home-new-${f.id}`}
                  className="group flex flex-col items-center gap-2.5 rounded-[18px] p-3 transition-colors hover:bg-bg3"
                  onClick={() => start(f)}
                >
                  <div className="flex h-[5.6rem] items-center justify-center">
                    <div
                      className="rounded-[10px] border-2 border-fg3/40 bg-bg2 transition-all group-hover:border-accenthi group-hover:bg-accent/20 group-hover:shadow-[0_0_24px_-4px_rgb(var(--zc-glow)/0.7)]"
                      style={{ width: `${(f.w / Math.max(f.w, f.h)) * 5.2}rem`, height: `${(f.h / Math.max(f.w, f.h)) * 5.2}rem` }}
                    />
                  </div>
                  <div className="text-center leading-tight">
                    <div className="zc-display text-[1rem] font-bold">{t(`home.${f.id}`)}</div>
                    {!mobile && <div className="mt-0.5 text-[0.82rem] text-fg3">{t(`home.${f.id}Hint`)}</div>}
                  </div>
                </button>
              ))}
            </div>
          </section>

          {resume && (
            <div className="relative">
            <button
              data-testid="home-continue"
              className="zc-card group relative flex min-h-[12rem] flex-col justify-end overflow-hidden !rounded-[24px] p-5 text-left"
              onClick={() => (resume.id === currentId ? go() : openP(resume.id))}
            >
              {resume.thumb ? (
                <img src={resume.thumb} alt="" className="absolute inset-0 h-full w-full object-cover opacity-70 transition-transform duration-500 group-hover:scale-[1.03]" />
              ) : (
                <div className="absolute inset-0 bg-[linear-gradient(135deg,rgb(var(--zc-glow)/0.25),transparent_70%)]" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-bg0 via-bg0/60 to-transparent" />
              <div className="relative">
                <div className="zc-display text-[0.92rem] font-semibold text-accenthi">{t('home.continue')}</div>
                <div className="zc-display mt-0.5 truncate text-[1.5rem] font-extrabold tracking-[-0.02em]">{resume.name}</div>
                <div className="mt-1 text-[0.88rem] text-fg2">
                  {ago(resume.modifiedAt)} · {dur(resume.duration)} · {t('home.clips', { n: resume.clipCount })}
                </div>
              </div>
              <span className="zc-primary absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full opacity-90 transition-transform group-hover:scale-110">
                <Icon name="play" size={15} />
              </span>
            </button>
            {resume.mediaCount > 0 && (
              <div className="absolute left-4 top-4 rounded-full bg-bg0/75 px-2.5 py-1 backdrop-blur-md">
                <BackupStatus id={resume.id} />
              </div>
            )}
            </div>
          )}
        </div>

        {/* Ältere Projekte */}
        {rest.length > 0 ? (
          <section className="mt-10">
            <div className="mb-3 flex items-center gap-3">
              <h2 className="zc-display text-[1.25rem] font-bold">{t('home.projects')}</h2>
              <span className="text-fg3">{rest.length}</span>
              <div className="flex-1" />
              {rest.length > 8 && (
                <div className="flex h-9 w-60 items-center gap-2 rounded-full border border-line px-3 focus-within:border-accent/60">
                  <Icon name="search" size={13} className="text-fg3" />
                  <input className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-fg3" placeholder={t('home.search')} value={q} onChange={(e) => setQ(e.target.value)} />
                </div>
              )}
            </div>
            {shown.length === 0 && <div className="py-6 text-fg3">{t('home.noMatch')}</div>}
            <div className={`grid gap-4 ${mobile ? 'grid-cols-2' : 'grid-cols-[repeat(auto-fill,minmax(15rem,1fr))]'}`}>
              {shown.map((p) => (
                <ProjectCard key={p.id} p={p} current={p.id === currentId} ago={ago(p.modifiedAt)} onOpen={() => (p.id === currentId ? go() : openP(p.id))} onDelete={() => remove(p)} onRenamed={refresh} />
              ))}
            </div>
          </section>
        ) : (
          !resume && list && <p className="mt-8 max-w-[36rem] text-[1.05rem] text-fg2">{t('home.welcome')}</p>
        )}

        <div className="flex-1" />
        {/* Leise Fußzeile: alles Weitere */}
        <footer className={`mt-12 flex flex-wrap items-center gap-x-1 gap-y-2 text-[0.95rem] text-fg3`}>
          <FootLink icon="play" testid="home-sample" onClick={() => void openSample(false)}>
            {t('sample.menu')}
          </FootLink>
          <FootLink icon="star" onClick={() => leave(() => ui().set({ dialog: 'templates' }))}>
            {t('home.template')}
          </FootLink>
          <FootLink icon="folderOpen" title={t('home.openTip')} onClick={() => leave(() => openProjectFile())}>
            {t('home.open')}
          </FootLink>
          <FootLink icon="users" onClick={() => leave(() => ui().set({ dialog: 'join' }))}>
            {t('home.join')}
          </FootLink>
          <div className="flex-1" />
          <label className="flex cursor-pointer items-center gap-2 px-2 py-1">
            <input type="checkbox" checked={showOnStart} onChange={(e) => ui().set({ homeOnStart: e.target.checked })} />
            {t('home.showOnStart')}
          </label>
        </footer>
        <nav className="mt-3 flex flex-wrap gap-x-4 px-2 text-[0.82rem] text-fg3" data-testid="home-legal">
          <button className="hover:text-fg2" onClick={() => ui().set({ dialog: 'legal', legalTab: 'privacy' })}>{t('legal.privacy')}</button>
          <button className="hover:text-fg2" onClick={() => ui().set({ dialog: 'legal', legalTab: 'licenses' })}>{t('legal.licenses')}</button>
          <button className="hover:text-fg2" onClick={() => ui().set({ dialog: 'legal', legalTab: 'imprint' })}>{t('legal.imprint')}</button>
        </nav>
      </div>

      {drag && (
        <div className="pointer-events-none fixed inset-4 z-10 flex items-center justify-center rounded-[28px] border-2 border-dashed border-accenthi/70 bg-accent/10 backdrop-blur-sm">
          <div className="zc-display zc-pop max-w-[28rem] text-center text-[1.4rem] font-bold">{t('home.drop')}</div>
        </div>
      )}
    </div>
  );
}

function FootLink({ icon, children, onClick, title, testid }: { icon: 'star' | 'folderOpen' | 'users' | 'play'; children: string; onClick: () => void; title?: string; testid?: string }) {
  return (
    <button data-testid={testid} className="flex h-9 items-center gap-2 rounded-full px-3 hover:bg-bg3 hover:text-fg" onClick={onClick} title={title}>
      <Icon name={icon} size={14} /> {children}
    </button>
  );
}

/** Zeigt, wann das Projekt zuletzt gesichert wurde; Klick sichert sofort */
function BackupStatus({ id, bk: given, onDone }: { id: string; bk?: BackupState; onDone?: (s: BackupState) => void }) {
  const t = useT();
  const agoFn = useAgo();
  const [own, setOwn] = useState(() => backupState(id));
  const bk = given ?? own;
  return (
    <button
      data-testid="home-backup"
      title={t('backup.cardTip')}
      className={`flex items-center gap-1 text-[0.8rem] ${backupDue(bk) || !bk.at ? 'text-warn hover:text-fg' : 'text-fg3 hover:text-fg2'}`}
      onClick={async (e) => {
        e.stopPropagation();
        await backupProject(id);
        const s = backupState(id);
        setOwn(s);
        onDone?.(s);
      }}
    >
      <Icon name={bk.at && !backupDue(bk) ? 'check' : 'warning'} size={12} />
      {bk.at ? t('backup.cardAt', { ago: agoFn(bk.at) }) : t('backup.cardNever')}
    </button>
  );
}

function ProjectCard({ p, current, ago, onOpen, onDelete, onRenamed }: { p: ProjectSummary; current: boolean; ago: string; onOpen: () => void; onDelete: () => void; onRenamed: () => void }) {
  const t = useT();
  const [bk, setBk] = useState(() => backupState(p.id));
  const inDrive = useCloud((s) => s.enabled && !!s.synced[p.id]);
  const [menu, setMenu] = useState(false);
  const [editing, setEditing] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const h = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setMenu(false);
    window.addEventListener('pointerdown', h);
    return () => window.removeEventListener('pointerdown', h);
  }, [menu]);
  const portrait = p.height > p.width;
  return (
    <div ref={ref} data-testid="home-card" className="group relative">
      <button className="block w-full text-left" onClick={onOpen}>
        <div className="relative aspect-video overflow-hidden rounded-[18px] border border-[rgb(var(--zc-skin-hi)/0.07)] bg-bg2 transition-all group-hover:-translate-y-0.5 group-hover:border-accent/50 group-hover:shadow-[0_14px_30px_-12px_rgb(var(--zc-glow)/0.5)]">
          {p.thumb ? (
            <img src={p.thumb} alt="" className={`absolute inset-0 h-full w-full ${portrait ? 'object-contain' : 'object-cover'}`} />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center bg-[linear-gradient(135deg,rgb(var(--zc-glow)/0.18),transparent_75%)]">
              <BrandMark size={34} className="opacity-40 grayscale-[0.4]" />
            </div>
          )}
          {p.duration > 0 && <span className="tc absolute bottom-2 right-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[0.78rem] text-white/90">{dur(p.duration)}</span>}
          {current && <span className="zc-display absolute left-2 top-2 rounded-full bg-accent/80 px-2 py-0.5 text-[0.75rem] font-semibold">{t('home.current')}</span>}
          {inDrive && (
            <span data-testid="home-card-cloud" title={t('cloud.cardSynced')} className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white/90">
              <Icon name="cloud" size={13} />
            </span>
          )}
        </div>
      </button>
      <div className="mt-2 flex items-start gap-1 px-1">
        <div className="min-w-0 flex-1">
          {editing ? (
            <input
              autoFocus
              className="zc-input w-full"
              defaultValue={p.name}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') setEditing(false);
              }}
              onBlur={async (e) => {
                const v = e.target.value.trim();
                setEditing(false);
                if (v && v !== p.name) {
                  await renameStoredProject(p.id, v);
                  onRenamed();
                }
              }}
            />
          ) : (
            <div className="zc-display truncate text-[1.02rem] font-semibold">{p.name}</div>
          )}
          <div className="text-[0.84rem] text-fg3">{ago}</div>
          {p.mediaCount > 0 && <BackupStatus id={p.id} bk={bk} onDone={setBk} />}
        </div>
        <button
          data-testid="home-card-menu"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-fg3 opacity-60 hover:bg-bg3 hover:text-fg group-hover:opacity-100"
          onClick={() => setMenu(!menu)}
        >
          <Icon name="more" size={16} style={{ strokeWidth: 2.6 }} />
        </button>
      </div>
      {menu && (
        <div className="zc-card zc-pop absolute right-0 top-[calc(100%-0.25rem)] z-20 flex w-48 flex-col !rounded-[16px] p-1.5 shadow-[0_18px_40px_-12px_rgb(0_0_0/0.85)]">
          <MenuItem icon="upload" testid="home-share" onClick={() => (setMenu(false), void shareProject(p.id))}>
            {t('home.share')}
          </MenuItem>
          <MenuItem icon="deliver" testid="home-backup-menu" onClick={async () => (setMenu(false), await backupProject(p.id), setBk(backupState(p.id)))}>
            {t('backup.menu')}
          </MenuItem>
          <MenuItem icon="edit" onClick={() => (setMenu(false), setEditing(true))}>
            {t('home.rename')}
          </MenuItem>
          {!current && (
            <MenuItem icon="trash" danger testid="home-delete" onClick={() => (setMenu(false), onDelete())}>
              {t('home.delete')}
            </MenuItem>
          )}
        </div>
      )}
    </div>
  );
}

function MenuItem({ icon, children, onClick, danger, testid }: { icon: 'upload' | 'edit' | 'trash' | 'deliver'; children: string; onClick: () => void; danger?: boolean; testid?: string }) {
  return (
    <button data-nopress data-testid={testid} className={`flex h-9 items-center gap-2.5 rounded-[11px] px-2.5 text-left ${danger ? 'text-danger hover:bg-danger/15' : 'hover:bg-bg3'}`} onClick={onClick}>
      <Icon name={icon} size={14} /> {children}
    </button>
  );
}
