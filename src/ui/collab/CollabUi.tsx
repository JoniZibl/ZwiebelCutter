/** Oberfläche der Live-Zusammenarbeit: Teilen-Knopf, Dialoge, Mauszeiger der anderen */
import { useEffect, useReducer, useState, type ReactNode } from 'react';
import { joinFromInvite, leaveSession, parseInvite, peerWith, refreshPresence, relayStatus, requestAllMissing, startSession } from '../../collab/session';
import { useT } from '../../i18n';
import { mediaSources } from '../../media/registry';
import { collab, myColor, myName, PEER_COLORS, setMyColor, setMyName, useCollabStore, type Presence } from '../../state/collabStore';
import { useMediaRuntime } from '../../state/mediaStore';
import { useProjectStore } from '../../state/projectStore';
import { toast } from '../../state/toastStore';
import { ui, useUiStore } from '../../state/uiStore';
import { Button } from '../common/controls';
import { Icon } from '../common/Icon';
import { activeTimelineView } from '../timeline/timelineView';

const initial = (n: string) => (n.trim()[0] ?? '?').toUpperCase();

function Avatar({ name, color, size = 26, ring }: { name: string; color: string; size?: number; ring?: boolean }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, background: color, fontSize: size * 0.46, boxShadow: ring ? '0 0 0 2px var(--color-bg0, #111)' : undefined }}
      title={name}
    >
      {initial(name)}
    </span>
  );
}

// ------------------------------------------------------------------ Kopfleiste

/** Knopf „Live teilen“ bzw. Teilnehmer-Avatare in der Kopfleiste */
export function CollabButton() {
  const t = useT();
  const status = useCollabStore((s) => s.status);
  const peers = useCollabStore((s) => s.peers);
  const open = () => ui().set({ dialog: 'collab' });
  if (status === 'off')
    return (
      <button className="flex h-8 items-center gap-1.5 rounded-lg border border-white/10 px-2.5 text-fg2 hover:border-accent/60 hover:text-fg" title={t('collab.shareTip')} onClick={open}>
        <Icon name="users" size={14} />
        <span className="hidden lg:inline">{t('collab.share')}</span>
      </button>
    );
  const list = Object.values(peers);
  const dot = status === 'live' ? 'bg-ok' : 'bg-warn animate-pulse';
  return (
    <button className="flex h-8 items-center gap-2 rounded-lg bg-white/5 pl-2 pr-2.5 hover:bg-white/10" onClick={open} title={t('collab.title')}>
      <span className={`h-2 w-2 rounded-full ${dot}`} />
      <span className="flex -space-x-1.5">
        <Avatar name={myName() || t('collab.anon')} color={myColor()} size={22} ring />
        {list.slice(0, 4).map((p, i) => (
          <Avatar key={i} name={p.name} color={p.color} size={22} ring />
        ))}
      </span>
      {list.length > 4 && <span className="text-fg3">+{list.length - 4}</span>}
      <span className="hidden text-[0.88rem] text-fg2 lg:inline">{status === 'live' ? t('collab.live') : status === 'waiting' ? t('collab.waiting') : t('collab.connecting')}</span>
    </button>
  );
}

// ------------------------------------------------------------------ Dialoge

function NameAndColor() {
  const t = useT();
  const [name, setName] = useState(myName());
  const [color, setColor] = useState(myColor());
  return (
    <div className="mb-4 flex flex-col gap-3">
      <label className="flex items-center gap-3">
        <span className="w-24 shrink-0 text-fg2">{t('collab.yourName')}</span>
        <input
          className="zc-input flex-1"
          value={name}
          maxLength={32}
          placeholder={t('collab.anon')}
          onChange={(e) => {
            setName(e.target.value);
            setMyName(e.target.value);
            refreshPresence();
          }}
          onKeyDown={(e) => e.stopPropagation()}
          data-testid="collab-name"
        />
      </label>
      <div className="flex items-center gap-3">
        <span className="w-24 shrink-0 text-fg2">{t('collab.color')}</span>
        <div className="flex gap-1.5">
          {PEER_COLORS.map((c) => (
            <button
              key={c}
              className={`h-6 w-6 rounded-full ${c === color ? 'ring-2 ring-white ring-offset-2 ring-offset-bg1' : 'opacity-80 hover:opacity-100'}`}
              style={{ background: c }}
              onClick={() => {
                setColor(c);
                setMyColor(c);
                refreshPresence();
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function Shell({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 backdrop-blur-[2px]" onPointerDown={onClose}>
      <div className="flex max-h-[85vh] w-[min(34rem,94vw)] flex-col overflow-hidden rounded-2xl border border-white/5 bg-bg1 shadow-2xl shadow-black/70" onPointerDown={(e) => e.stopPropagation()}>
        <div className="flex h-12 shrink-0 items-center px-4 text-[1.12rem]">
          <span className="flex-1 font-semibold">{title}</span>
          <button className="text-fg3 hover:text-fg" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto px-4 pb-4">{children}</div>
      </div>
    </div>
  );
}

export function CollabDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { status, link, host, peers, transfers } = useCollabStore();
  const media = useProjectStore((s) => s.project.media);
  useMediaRuntime((s) => s.version);
  const page = useUiStore((s) => s.page);

  if (status === 'off')
    return (
      <Shell title={t('collab.title')} onClose={onClose}>
        <p className="mb-4 leading-relaxed text-fg2">{t('collab.intro')}</p>
        <NameAndColor />
        <Button primary onClick={() => startSession()}>
          <Icon name="users" size={13} /> {t('collab.start')}
        </Button>
        <p className="mt-4 text-[0.88rem] leading-relaxed text-fg3">{t('collab.privacy')}</p>
      </Shell>
    );

  const missing = Object.values(media).filter((m) => !mediaSources.has(m.id) && m.status !== 'unsupported');
  const loadable = missing.filter((m) => peerWith(m.id));
  const tr = Object.values(transfers);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast(t('collab.copied'));
    } catch {
      const el = document.getElementById('zc-collab-link') as HTMLInputElement | null;
      el?.select();
    }
  };
  const wsName = (ws: string) => t(('page.' + ws) as never) || ws;

  return (
    <Shell title={t('collab.title')} onClose={onClose}>
      <div className="mb-4 flex gap-2">
        <input id="zc-collab-link" readOnly className="zc-input flex-1 font-mono text-[0.85rem]" value={link} onFocus={(e) => e.target.select()} data-testid="collab-link" />
        <Button primary onClick={copy}>
          {t('collab.copy')}
        </Button>
      </div>
      <NameAndColor />

      <div className="mb-1 text-fg2">{t('collab.participants')}</div>
      <ul className="mb-4 flex flex-col gap-1.5">
        <PeerRow p={{ name: myName() || t('collab.anon'), color: myColor(), ws: page } as Presence} you wsName={wsName} />
        {Object.entries(peers).map(([id, p]) => (
          <PeerRow key={id} p={p} wsName={wsName} />
        ))}
        {!Object.keys(peers).length && <li className="pl-9 text-fg3">{status === 'connecting' ? t('collab.notFound') : t('collab.waiting')}</li>}
      </ul>

      {(missing.length > 0 || tr.length > 0) && (
        <div className="mb-4 rounded-xl bg-white/[0.03] p-3">
          <div className="mb-1 flex items-center gap-2">
            <span className="flex-1 font-medium">{t('collab.media')}</span>
            {loadable.length > 0 && (
              <Button small onClick={() => void requestAllMissing()}>
                {t('collab.loadAll')}
              </Button>
            )}
          </div>
          {missing.length > 0 && <div className="text-warn">{t('collab.missing', { n: missing.length })}</div>}
          <p className="mb-2 text-[0.88rem] leading-relaxed text-fg3">{t('collab.mediaHint')}</p>
          {tr.map((x, i) => (
            <div key={i} className="mb-1.5">
              <div className="flex text-[0.88rem] text-fg2">
                <span className="flex-1 truncate">{x.dir === 'in' ? t('collab.receiving', { name: x.name, peer: x.peer }) : t('collab.sending', { name: x.name, peer: x.peer })}</span>
                <span>{Math.round(x.pct * 100)} %</span>
              </div>
              <div className="h-1 overflow-hidden rounded bg-white/10">
                <div className="h-full bg-accent transition-[width]" style={{ width: `${x.pct * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}

      <RelayInfo />
      <p className="mb-2 text-[0.88rem] text-fg3">{t('collab.undoOwn')}</p>
      <p className="mb-4 text-[0.88rem] leading-relaxed text-fg3">{t('collab.privacy')}</p>
      <Button
        onClick={() => {
          leaveSession();
          onClose();
        }}
      >
        {host ? t('collab.end') : t('collab.leave')}
      </Button>
    </Shell>
  );
}

/** Verbindung zu den Vermittlungs-Servern – hilft bei der Fehlersuche */
function RelayInfo() {
  const t = useT();
  const [r, setR] = useState(relayStatus());
  useEffect(() => {
    const id = window.setInterval(() => setR(relayStatus()), 1000);
    return () => clearInterval(id);
  }, []);
  const bad = r.total > 0 && r.open === 0;
  return (
    <p className={`mb-2 text-[0.88rem] ${bad ? 'text-danger' : 'text-fg3'}`} data-testid="relay-info">
      {t('collab.relays', { open: r.open, total: r.total })}
      {bad && ' ' + t('collab.relaysBlocked')}
    </p>
  );
}

function PeerRow({ p, you, wsName }: { p: Presence; you?: boolean; wsName: (ws: string) => string }) {
  const t = useT();
  return (
    <li className="flex items-center gap-2.5">
      <Avatar name={p.name} color={p.color} />
      <span className="flex-1 truncate">
        {p.name}
        {you && <span className="text-fg3"> ({t('collab.you')})</span>}
      </span>
      <span className="text-[0.88rem] text-fg3">{wsName(p.ws)}</span>
    </li>
  );
}

export function JoinDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const inv = parseInvite();
  const cancel = () => {
    history.replaceState(null, '', location.pathname + location.search);
    onClose();
  };
  if (!inv) return null;
  return (
    <Shell title={t('collab.joinTitle')} onClose={cancel}>
      <p className="mb-4 leading-relaxed text-fg2">{t('collab.joinText')}</p>
      <NameAndColor />
      <div className="flex gap-2">
        <Button
          primary
          onClick={() => {
            joinFromInvite(inv);
            ui().set({ dialog: 'collab' });
          }}
        >
          {t('collab.join')}
        </Button>
        <Button onClick={cancel}>{t('common.cancel')}</Button>
      </div>
      <p className="mt-4 text-[0.88rem] leading-relaxed text-fg3">{t('collab.privacy')}</p>
    </Shell>
  );
}

// ------------------------------------------------------------------ Mauszeiger der anderen

/** Bildschirmposition eines entfernten Mauszeigers in meiner Ansicht (oder null, wenn dort nicht sichtbar) */
function screenPos(p: Presence, myPage: string, myTl: string): { x: number; y: number } | null {
  const c = p.cur;
  if (!c) return null;
  if (c.a === 'tl') {
    const tv = activeTimelineView;
    if (!tv || p.tl !== myTl) return null;
    const pt = tv.timelineToClient(c.x, c.t ?? '', c.y);
    if (!pt) return null;
    const r = tv.canvas.getBoundingClientRect();
    if (pt.x < r.left || pt.x > r.right || pt.y < r.top || pt.y > r.bottom) return null;
    return pt;
  }
  if (c.a === 'win') return p.ws === myPage ? { x: c.x * innerWidth, y: c.y * innerHeight } : null;
  if (p.ws !== myPage) return null;
  const el = document.querySelector(`[data-collab="${c.a}"]`);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left + c.x * r.width, y: r.top + c.y * r.height };
}

export function RemoteCursors() {
  const peers = useCollabStore((s) => s.peers);
  const page = useUiStore((s) => s.page);
  const tl = useProjectStore((s) => s.project.activeTimelineId);
  // bei Größenänderung/Scrollen der Timeline neu positionieren
  const [, force] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    if (!Object.keys(peers).length) return;
    let raf = 0;
    const loop = () => {
      force();
      raf = window.setTimeout(loop, 100);
    };
    loop();
    return () => clearTimeout(raf);
  }, [peers]);
  return (
    <div className="pointer-events-none fixed inset-0 z-[90] overflow-hidden" data-testid="remote-cursors">
      {Object.entries(peers).map(([id, p]) => {
        const pos = screenPos(p, page, tl);
        if (!pos) return null;
        return (
          <div key={id} className="absolute left-0 top-0 transition-transform duration-75 ease-linear" style={{ transform: `translate(${pos.x}px, ${pos.y}px)` }} data-peer={p.name}>
            <svg width="18" height="20" viewBox="0 0 18 20" className="drop-shadow">
              <path d="M1 1 L1 16 L5 12 L8 19 L11 18 L8 11 L14 11 Z" fill={p.color} stroke="white" strokeWidth="1.3" strokeLinejoin="round" />
            </svg>
            <span className="absolute left-3.5 top-4 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[0.8rem] font-medium text-white shadow" style={{ background: p.color }}>
              {p.name}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Für Komponenten außerhalb: ist gerade eine Sitzung aktiv? */
export const collabActive = () => collab().status !== 'off';
