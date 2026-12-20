/**
 * Befehlssuche (Strg+K): ein Feld, das alles kann. Tippe, was du tun willst
 * („teilen“, „langsamer“, „Farbe“) – Pfeile wählen, Enter führt aus.
 * Zuletzt benutzte Einträge stehen oben (lokal gespeichert).
 */
import { backupProject } from '../../project/package';
import { useEffect, useMemo, useRef, useState } from 'react';
import { t, useT, type TKey } from '../../i18n';
import { safeStorage } from '../../platform/host';
import { newProject, saveProjectFile } from '../../project/persistence';
import * as A from '../../state/actions';
import { runCommand } from '../../state/commands';
import { COMMANDS, useShortcuts, type CommandId } from '../../state/shortcuts';
import { ui, type LeftTab, type Page } from '../../state/uiStore';
import { Icon } from '../common/Icon';
import { openHome } from '../home/Home';
import { getProject } from '../../state/projectStore';
import { toast } from '../../state/toastStore';
import { findMusicClip } from '../../state/beats';
import { openSample, startTour } from '../intro/Intro';
import { fitMusicToVideo, punchZooms } from '../../state/magic13';

interface Entry {
  id: string;
  label: string;
  group: 'commands' | 'pages' | 'more';
  keys?: string;
  words: string;
  run: () => void;
}

/** Zusätzliche Suchwörter, damit man findet, was man meint – nicht nur, wie es heißt. */
const SYN: Partial<Record<string, string>> = {
  backup: 'sicherung sichern backup paket zwiebel datei speichern',
  privacy: 'datenschutz dsgvo privacy daten',
  feedback: 'fehler melden bug problem absturz geht nicht kaputt hilfe support rückmeldung feedback report issue',
  tour: 'rundgang einführung tour hilfe erklärung anleitung tutorial lernen wie geht',
  cloud: 'google drive cloud synchronisieren sync anmelden konto login account geräte handy überall speichern online',
  sample: 'beispiel beispielprojekt demo ausprobieren testen probe sample example',
  idea: 'idee vorschlag wunsch feature verbesserung rückmeldung feedback suggestion',
  licenses: 'lizenz lizenzen gpl open source licenses',
  imprint: 'impressum kontakt anbieter imprint',
  'tab:script': 'text transkript abschrift füllwörter äh pausen schneiden über text script transcript filler words descript',
  punch: 'zoom sprung punch in reinzoomen heranzoomen sprechen dynamisch talking head jump zoom',
  musicFit: 'musik länge anpassen kürzen verlängern loop schleife takt song passend music fit length',
  platforms: 'plattformen tiktok reels shorts instagram youtube hochformat quadrat alle formate export social',
  claude: 'claude ki ai mcp steuerung assistent fernsteuern sprechen chat anthropic automatisch agent',
  layers3d: 'schichten ebenen 3d explosion aufgefächert spuren übereinander layers exploded stack',
  firstCut: 'automatisch rohschnitt highlights beste stellen montage musik takt auto edit magic zauber first cut',
  split: 'teilen schneiden trennen zerschneiden split cut razor',
  bladeTool: 'klinge messer rasierklinge schneiden blade razor',
  delete: 'löschen entfernen weg delete remove',
  rippleDelete: 'lücke schließen löschen ripple gap',
  undo: 'rückgängig zurück oops undo',
  redo: 'wiederholen vor redo',
  playPause: 'abspielen wiedergabe play pause start stop',
  marker: 'markierung merken marker',
  duplicate: 'kopieren verdoppeln duplizieren',
  addText: 'titel schrift text überschrift title',
  zoomFit: 'alles zeigen einpassen zoom fit',
  fullscreen: 'vollbild groß fullscreen',
  previewWindow: 'fenster eigenes fenster zweiter bildschirm monitor auslagern abdocken extern beamer kunde popout window second screen',
  import: 'importieren laden öffnen hinzufügen datei video foto import',
  snapping: 'magnet einrasten snap',
  nest: 'verschachteln zusammenfassen compound nest',
  focusMode: 'fokus ruhe aufgeräumt ausblenden panels focus zen',
  skimming: 'überfliegen skim vorschau maus',
  uiSounds: 'klänge töne geräusche sound leise stumm',
  scrubAudio: 'scrubben ton hören ziehen scrub audio',
  save: 'speichern sichern save',
  'page:color': 'farbe korrektur grading lut look color',
  'page:audio': 'ton lautstärke mixer audio sound',
  'page:effects': 'effekte übergänge filter effects',
  'page:export': 'export rendern speichern teilen video ausgeben mp4',
  'page:media': 'medien import dateien media',
  'page:cut': 'schnell schnitt cut',
  'page:edit': 'timeline edit schnittplatz',
  'tab:titles': 'titel text untertitel bauchbinde subtitles',
  'tab:audio': 'musik ton geräusche audio music',
  'tab:transitions': 'übergang blende transition',
  'tab:effects': 'effekt filter effect',
  settings: 'format auflösung fps hochformat projekt settings resolution',
  home: 'start startbildschirm projekte übersicht home zuhause',
  templates: 'vorlage reel shorts tiktok template',
  collab: 'zusammenarbeit einladen teilen live link collab invite',
  shortcuts: 'tastatur kürzel shortcuts keys',
  performance: 'leistung speicher langsam performance',
};

const PAGES: Page[] = ['media', 'cut', 'edit', 'effects', 'color', 'audio', 'export'];
const TABS: LeftTab[] = ['media', 'titles', 'effects', 'transitions', 'audio', 'script'];
const RECENT_KEY = 'zc.paletteRecent';

function norm(s: string) {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss');
}

/** Punktzahl: Wortanfang > Teilstring > Buchstabenfolge. 0 = kein Treffer. */
export function scoreEntry(q: string, label: string, words: string): number {
  const nq = norm(q.trim());
  if (!nq) return 1;
  const l = norm(label);
  const w = norm(words);
  let total = 0;
  for (const part of nq.split(/\s+/)) {
    let s = 0;
    if (l.startsWith(part)) s = 100;
    else if (new RegExp('(^|[\\s/(–-])' + part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(l)) s = 80;
    else if (l.includes(part)) s = 60;
    else if (w.split(/\s+/).some((x) => x.startsWith(part))) s = 50;
    else if (w.includes(part)) s = 30;
    else {
      // Buchstabenfolge im Namen („spl“ → „Clip teilen“ nicht, „tln“ → „teilen“)
      let i = 0;
      for (const c of l) if (c === part[i]) i++;
      s = i === part.length && part.length >= 2 ? 15 : 0;
    }
    if (!s) return 0;
    total += s;
  }
  return total - l.length * 0.05;
}

function loadRecent(): string[] {
  try {
    return JSON.parse(safeStorage.get(RECENT_KEY) || '[]');
  } catch {
    return [];
  }
}

export function CommandPalette({ onClose }: { onClose: () => void }) {
  const tt = useT();
  const bindings = useShortcuts((s) => s.bindings);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const recent = useMemo(loadRecent, []);

  const entries = useMemo<Entry[]>(() => {
    const out: Entry[] = [];
    const hidden = new Set<CommandId>(['palette', 'pause', 'shuttleBack', 'shuttleForward', 'prevFrame10', 'nextFrame10']);
    for (const c of COMMANDS) {
      if (hidden.has(c.id)) continue;
      out.push({ id: c.id, label: t(c.label), group: 'commands', keys: bindings[c.id]?.[0], words: SYN[c.id] ?? '', run: () => runCommand(c.id) });
    }
    for (const p of PAGES) {
      const name = t(`page.${p}` as TKey);
      out.push({ id: 'page:' + p, label: t('palette.goto', { name }), group: 'pages', words: (SYN['page:' + p] ?? '') + ' ' + t(`page.${p}Tip` as TKey), run: () => ui().set({ page: p }) });
    }
    for (const tab of TABS) {
      const name = t(`tab.${tab}` as TKey);
      out.push({
        id: 'tab:' + tab,
        label: t('palette.goto', { name }),
        group: 'pages',
        words: SYN['tab:' + tab] ?? '',
        run: () => ui().set({ leftTab: tab, panels: { ...ui().panels, left: true }, focusMode: false, page: ['edit', 'cut', 'effects'].includes(ui().page) ? ui().page : 'edit' }),
      });
    }
    const more: [string, string, () => void][] = [
      ['addVideoTrack', t('palette.addVideoTrack'), () => A.addTrack('video')],
      ['addAudioTrack', t('palette.addAudioTrack'), () => A.addTrack('audio')],
      ['firstCut', t('fc.cmd'), () => ui().set({ dialog: 'firstCut' })],
      ['punch', t('pz.cmd'), () => punchZooms({ strength: 0.12, smooth: false })],
      ['musicFit', t('mf.cmd'), () => { const p = getProject(); const tl = p.timelines[p.activeTimelineId]; const c = findMusicClip(tl, ui().selection); if (c) void fitMusicToVideo(c.id); else toast(t('mf.noMusic'), 'warn'); }],
      ['platforms', t('px.title'), () => ui().set({ page: 'export' })],
      ['claude', t('claude.menu'), () => ui().set({ dialog: 'claude' })],
      ['layers3d', t('l3.title'), () => ui().set({ layers3d: !ui().layers3d })],
      ['settings', t('menu.projectSettings'), () => ui().set({ dialog: 'settings' })],
      ['templates', t('menu.newFromTemplate'), () => ui().set({ dialog: 'templates' })],
      ['project', t('menu.projectManager'), () => ui().set({ dialog: 'project' })],
      ['home', t('home.startscreen'), () => void openHome()],
      ['newProject', t('menu.newProject'), () => void newProject()],
      ['saveAs', t('menu.saveAs'), () => void saveProjectFile(true)],
      ['backup', t('backup.menu'), () => void backupProject(getProject().id)],
      ['collab', t('collab.title'), () => ui().set({ dialog: 'collab' })],
      ['shortcuts', t('menu.shortcuts'), () => ui().set({ dialog: 'shortcuts' })],
      ['performance', t('menu.performance'), () => ui().set({ dialog: 'performance' })],
      ['mode', t('palette.toggleMode'), () => ui().set({ mode: ui().mode === 'easy' ? 'pro' : 'easy' })],
      ['lang', t('palette.toggleLang'), () => ui().set({ lang: ui().lang === 'de' ? 'en' : 'de' })],
      ['about', t('menu.about'), () => ui().set({ dialog: 'about' })],
      ['feedback', t('fb.menu'), () => ui().set({ dialog: 'feedback', feedbackKind: 'bug' })],
      ['idea', t('fb.menuIdea'), () => ui().set({ dialog: 'feedback', feedbackKind: 'idea' })],
      ['tour', t('tour.menu'), () => startTour()],
      ['sample', t('sample.menu'), () => void openSample(false)],
      ['cloud', t('cloud.title'), () => ui().set({ dialog: 'cloud' })],
      ['privacy', t('legal.privacy'), () => ui().set({ dialog: 'legal', legalTab: 'privacy' })],
      ['licenses', t('legal.licenses'), () => ui().set({ dialog: 'legal', legalTab: 'licenses' })],
      ['imprint', t('legal.imprint'), () => ui().set({ dialog: 'legal', legalTab: 'imprint' })],
    ];
    for (const [id, label, run] of more) out.push({ id, label, group: 'more', words: SYN[id] ?? '', run });
    return out;
    // Sprache wechselt Beschriftungen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bindings, tt]);

  const results = useMemo(() => {
    if (!q.trim()) {
      const byId = new Map(entries.map((e) => [e.id, e]));
      const rec = recent.map((id) => byId.get(id)).filter((e): e is Entry => !!e).slice(0, 5);
      const recIds = new Set(rec.map((e) => e.id));
      return [...rec.map((e) => ({ ...e, recent: true })), ...entries.filter((e) => !recIds.has(e.id)).map((e) => ({ ...e, recent: false }))];
    }
    return entries
      .map((e) => ({ e, s: scoreEntry(q, e.label, e.words) + (recent.includes(e.id) ? 8 : 0) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .map((x) => ({ ...x.e, recent: false }));
  }, [q, entries, recent]);

  useEffect(() => setSel(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${sel}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  const run = (e: Entry) => {
    safeStorage.set(RECENT_KEY, JSON.stringify([e.id, ...recent.filter((x) => x !== e.id)].slice(0, 8)));
    onClose();
    // Nach dem Schließen ausführen, damit Dialoge/Seiten sauber übernehmen
    requestAnimationFrame(() => e.run());
  };

  const onKey = (ev: React.KeyboardEvent) => {
    if (ev.key === 'ArrowDown') (ev.preventDefault(), setSel((s) => Math.min(results.length - 1, s + 1)));
    else if (ev.key === 'ArrowUp') (ev.preventDefault(), setSel((s) => Math.max(0, s - 1)));
    else if (ev.key === 'Enter' && results[sel]) (ev.preventDefault(), run(results[sel]));
    else if (ev.key === 'Escape') (ev.preventDefault(), onClose());
  };

  let lastGroup = '';
  return (
    <div className="zc-fade fixed inset-0 z-[100] flex justify-center bg-[rgb(10_2_10/0.55)] pt-[14vh] backdrop-blur-[5px]" onPointerDown={onClose}>
      <div
        data-testid="palette"
        className="zc-card zc-pop flex h-fit max-h-[62vh] w-[38rem] max-w-[94vw] flex-col overflow-hidden !rounded-[22px] !shadow-[0_30px_80px_-20px_rgb(0_0_0/0.85),inset_0_1px_0_rgb(var(--zc-skin-hi)/0.08)]"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-5">
          <Icon name="search" size={16} className="text-accenthi" />
          <input
            autoFocus
            data-testid="palette-input"
            className="h-full min-w-0 flex-1 bg-transparent text-[1.15rem] text-fg outline-none placeholder:text-fg3"
            placeholder={tt('palette.placeholder')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
          />
          <kbd className="rounded-md bg-bg3 px-1.5 py-0.5 font-mono text-[0.78rem] text-fg3">Esc</kbd>
        </div>
        <div ref={listRef} className="min-h-0 overflow-y-auto p-2">
          {results.length === 0 && <div className="px-3 py-6 text-center text-fg3">{tt('palette.empty')}</div>}
          {results.map((e, i) => {
            const g = e.recent ? 'recent' : q.trim() ? '' : e.group;
            const head = g && g !== lastGroup ? g : null;
            lastGroup = g;
            return (
              <div key={e.id}>
                {head && <div className="zc-display px-3 pb-1 pt-2.5 text-[0.82rem] font-semibold text-fg3">{tt(`palette.${head}` as TKey)}</div>}
                <button
                  data-idx={i}
                  data-nopress
                  data-testid={`palette-item-${e.id}`}
                  className={`flex h-10 w-full items-center gap-3 rounded-xl px-3 text-left text-[1rem] ${i === sel ? 'bg-accent/20 text-fg' : 'text-fg2'}`}
                  onPointerMove={() => i !== sel && setSel(i)}
                  onClick={() => run(e)}
                >
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${i === sel ? 'bg-accenthi shadow-[0_0_8px_rgb(var(--zc-glow))]' : 'bg-fg3/40'}`} />
                  <span className="min-w-0 flex-1 truncate">{e.label}</span>
                  {e.keys && <kbd className="rounded-md bg-bg3 px-1.5 py-0.5 font-mono text-[0.78rem] text-fg3">{e.keys}</kbd>}
                </button>
              </div>
            );
          })}
        </div>
        <div className="shrink-0 border-t border-line px-5 py-2 text-[0.8rem] text-fg3">{tt('palette.hint')}</div>
      </div>
    </div>
  );
}
