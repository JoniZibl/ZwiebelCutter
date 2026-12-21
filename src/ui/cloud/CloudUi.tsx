/**
 * Google Drive: Fenster zum An-/Abmelden und eine kleine Statusanzeige
 * (Startbildschirm, Editor). Ein Klick auf die Anzeige meldet neu an, wenn
 * die Anmeldung abgelaufen ist – das Google-Fenster braucht eine Nutzergeste.
 */
import { useState } from 'react';
import { useT } from '../../i18n';
import { formatBytes } from '../../core/time';
import { clientId, ownClientId, redirectUri, setOwnClientId } from '../../cloud/drive';
import { cloudConfigured, connect, disconnect, syncNow, useCloud, type Transfer } from '../../cloud/sync';
import { inHostFrame } from '../../platform/host';
import { inNativeShell } from '../../platform/pwa';
import { toast } from '../../state/toastStore';
import { ui } from '../../state/uiStore';
import { Button, Toggle } from '../common/controls';
import { Icon } from '../common/Icon';
import { SOURCE_URL } from '../../legal';

const GUIDE_URL = `${SOURCE_URL}/blob/main/docs/google-drive.md`;

export const openCloud = () => ui().set({ dialog: 'cloud' });

function useAgo() {
  const t = useT();
  return (ts: number) => {
    const m = Math.floor((Date.now() - ts) / 60000);
    if (m < 1) return t('home.now');
    if (m < 60) return t('home.minAgo', { n: m });
    const h = Math.floor(m / 60);
    return h < 24 ? t('home.hAgo', { n: h }) : t('home.dAgo', { n: Math.floor(h / 24) });
  };
}

function TransferBar({ tr }: { tr: Transfer }) {
  const t = useT();
  const pct = tr.total ? Math.min(100, (tr.done / tr.total) * 100) : 0;
  return (
    <div data-testid="cloud-transfer" className="rounded-[14px] bg-bg2 p-3">
      <div className="flex items-center gap-2 text-[0.9rem]">
        <Icon name={tr.dir === 'up' ? 'upload' : 'import'} size={13} className="text-accenthi" />
        <span className="min-w-0 flex-1 truncate">{t(tr.dir === 'up' ? 'cloud.up' : 'cloud.down', { name: tr.name })}</span>
        <span className="tc text-fg3">
          {formatBytes(tr.done)} / {formatBytes(tr.total)}
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-bg3">
        <div className="h-full rounded-full bg-[linear-gradient(90deg,#b3346a,#ff9dcb)] transition-[width] duration-300" style={{ width: `${pct}%` }} />
      </div>
      {tr.left > 0 && <div className="mt-1.5 text-[0.8rem] text-fg3">{t('cloud.left', { n: tr.left })}</div>}
    </div>
  );
}

export function CloudBody() {
  const t = useT();
  const ago = useAgo();
  const st = useCloud();
  const [busy, setBusy] = useState(false);
  const [own, setOwn] = useState(ownClientId());
  const [adv, setAdv] = useState(false);

  if (inHostFrame) return <p className="text-fg2">{t('cloud.hostFrame')}</p>;
  if (inNativeShell) return <p className="text-fg2">{t('cloud.native')}</p>;

  const advanced = (
    <div className="mt-5 border-t border-line pt-3 text-[0.88rem]">
      <button className="flex items-center gap-1.5 text-fg3 hover:text-fg2" onClick={() => setAdv(!adv)}>
        <Icon name={adv ? 'chevronDown' : 'chevronRight'} size={11} /> {t('cloud.ownClient')}
      </button>
      {adv && (
        <div className="mt-2 space-y-2">
          <p className="text-fg3">
            {t('cloud.ownClientHint')} <code className="select-all break-all text-fg2">{redirectUri()}</code>
          </p>
          <div className="flex gap-2">
            <input data-testid="cloud-client-id" className="zc-input min-w-0 flex-1" placeholder="123….apps.googleusercontent.com" value={own} onChange={(e) => setOwn(e.target.value)} />
            <Button small onClick={() => (setOwnClientId(own), toast(t('cloud.save'), 'info'), setOwn(ownClientId()), useCloud.getState().set({}))}>
              {t('cloud.save')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );

  if (!cloudConfigured())
    return (
      <div data-testid="cloud-dialog" className="space-y-3 text-[0.95rem]">
        <p className="text-fg2">{t('cloud.intro')}</p>
        <div className="rounded-[14px] border border-warn/40 bg-warn/10 p-3">
          <div className="font-semibold">{t('cloud.notConfigured')}</div>
          <div className="mt-1 text-fg2">{t('cloud.notConfiguredHint')}</div>
          <a className="mt-2 inline-block text-accenthi underline underline-offset-2" href={GUIDE_URL} target="_blank" rel="noopener">
            {t('cloud.guide')}
          </a>
        </div>
        {advanced}
      </div>
    );

  if (!st.enabled)
    return (
      <div data-testid="cloud-dialog" className="text-[0.95rem]">
        <p className="text-fg2">{t('cloud.intro')}</p>
        <ul className="mt-4 space-y-2.5">
          {(['cloud.p1', 'cloud.p2', 'cloud.p3', 'cloud.p4'] as const).map((k, i) => (
            <li key={k} className="flex gap-2.5">
              <Icon name={(['folder', 'lock', 'check', 'film'] as const)[i]} size={14} className="mt-0.5 shrink-0 text-accenthi" />
              <span>{t(k)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-5 flex justify-end">
          <Button
            primary
            data-testid="cloud-connect"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              if (await connect()) toast(t('cloud.connected'), 'info');
              setBusy(false);
            }}
          >
            <span className="flex items-center gap-2">
              <GoogleG /> {t('cloud.connect')}
            </span>
          </Button>
        </div>
        {advanced}
      </div>
    );

  const line =
    st.status === 'syncing'
      ? t('cloud.syncing')
      : st.status === 'offline'
        ? t('cloud.offline')
        : st.status === 'error'
          ? t('cloud.errorState', { msg: st.error ?? '' })
          : st.lastSync
            ? t('cloud.synced', { ago: ago(st.lastSync) })
            : t('cloud.never');

  return (
    <div data-testid="cloud-dialog" className="space-y-4 text-[0.95rem]">
      <div className="flex items-center gap-3 rounded-[16px] bg-bg2 p-3.5">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent/25 text-accenthi">
          <Icon name="cloud" size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <div data-testid="cloud-account" className="truncate font-semibold">
            {t('cloud.as', { name: st.account?.name || st.account?.email || '' })}
          </div>
          {st.account?.name && st.account.email && <div className="truncate text-[0.85rem] text-fg3">{st.account.email}</div>}
          <div data-testid="cloud-status" className={`mt-0.5 text-[0.85rem] ${st.status === 'error' ? 'text-danger' : 'text-fg2'}`}>
            {line}
          </div>
        </div>
      </div>

      {st.status === 'login' && (
        <div className="rounded-[14px] border border-warn/40 bg-warn/10 p-3">
          <div className="text-fg2">{t('cloud.loginExpired')}</div>
          <div className="mt-2 flex justify-end">
            <Button primary small data-testid="cloud-reconnect" onClick={() => void connect(true)}>
              {t('cloud.reconnect')}
            </Button>
          </div>
        </div>
      )}

      {st.transfer && <TransferBar tr={st.transfer} />}
      {st.waiting > 0 && !st.transfer && <p className="text-[0.88rem] text-warn">{t('cloud.waiting', { n: st.waiting })}</p>}

      {st.folder && (
        <a
          data-testid="cloud-folder"
          className="flex items-center gap-2 text-[0.9rem] text-accenthi hover:underline"
          href={`https://drive.google.com/drive/folders/${encodeURIComponent(st.folder)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          <Icon name="folderOpen" size={15} /> {t('cloud.openFolder')}
        </a>
      )}

      <div title={t('cloud.mediaTip')}>
        <Toggle checked={st.media} onChange={(v) => (st.set({ media: v }), v && void syncNow())} label={t('cloud.media')} />
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button
          data-testid="cloud-disconnect"
          title={t('cloud.disconnectTip')}
          onClick={async () => {
            await disconnect();
            toast(t('cloud.disconnected'), 'info');
          }}
        >
          {t('cloud.disconnect')}
        </Button>
        <div className="flex-1" />
        <Button primary data-testid="cloud-sync" disabled={st.status === 'syncing' || st.status === 'login'} onClick={() => void syncNow()}>
          {t('cloud.syncNow')}
        </Button>
      </div>
      <p className="text-[0.82rem] text-fg3">{t('cloud.disconnectTip')}</p>
      {clientId() && ownClientId() ? advanced : null}
    </div>
  );
}

/** Kleine Anzeige: Wolke + Zustand. Versteckt, solange Drive aus ist (außer `always`). */
export function CloudChip({ always = false, className = '' }: { always?: boolean; className?: string }) {
  const t = useT();
  const st = useCloud();
  if (inHostFrame && !always) return null;
  if (!st.enabled && !always) return null;
  const pct = st.transfer && st.transfer.total ? Math.round((st.transfer.done / st.transfer.total) * 100) : null;
  const tone = st.status === 'error' || st.status === 'login' ? 'text-warn' : st.enabled ? 'text-fg2' : 'text-fg3';
  const label = !st.enabled
    ? t('cloud.chip')
    : st.status === 'login'
      ? t('cloud.statusLogin')
      : pct != null
        ? `${pct} %`
        : st.status === 'syncing'
          ? '…'
          : '';
  return (
    <button
      data-testid="cloud-chip"
      data-cloud-login
      data-state={st.enabled ? st.status : 'off'}
      title={t('cloud.title')}
      className={`flex h-9 items-center gap-1.5 rounded-full px-3 text-[0.9rem] font-medium hover:bg-bg3 hover:text-fg ${tone} ${className}`}
      onClick={() => (st.enabled && st.status === 'login' ? void connect(true) : openCloud())}
    >
      <span className={`relative ${st.status === 'syncing' || st.transfer ? 'animate-pulse' : ''}`}>
        <Icon name="cloud" size={16} />
        {st.enabled && st.status === 'idle' && !st.transfer && <span className="absolute -bottom-0.5 -right-1 h-2 w-2 rounded-full bg-ok ring-2 ring-bg0" />}
      </span>
      {label && <span className={pct != null ? 'tc' : ''}>{label}</span>}
    </button>
  );
}

/** Google-„G“ (vereinfacht, in Markenfarben) für den Anmeldeknopf */
function GoogleG() {
  return (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.3 0-9.7-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
