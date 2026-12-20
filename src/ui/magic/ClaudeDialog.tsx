/**
 * Claude-Steuerung: einschalten, Helfer einrichten, sehen was Claude gerade tut.
 */
import { useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { retryClaude, setClaudeEnabled, useClaude } from '../../mcp/bridge';
import { inHostFrame } from '../../platform/host';
import { toast } from '../../state/toastStore';
import { Icon } from '../common/Icon';
import { rem } from '../scale';

export const SITE = 'https://jonizibl.github.io/ZwiebelCutter/';
export const MCPB_URL = SITE + 'claude/zwiebelcutter.mcpb';
export const SCRIPT_URL = SITE + 'claude/zwiebelcutter-mcp.mjs';
export const CODE_CMDS = [`curl -fsSL ${SCRIPT_URL} -o ~/.zwiebelcutter-mcp.mjs`, 'claude mcp add zwiebelcutter -- node ~/.zwiebelcutter-mcp.mjs'];

function Cmd({ text }: { text: string }) {
  const t = useT();
  return (
    <div className="group flex items-start gap-2 rounded-xl bg-bg0/70 px-3 py-2 font-mono text-[0.8rem] leading-snug text-fg2">
      <span className="min-w-0 flex-1 break-all">{text}</span>
      <button
        className="shrink-0 rounded-md p-1 text-fg3 hover:bg-bg3 hover:text-fg"
        title={t('claude.copy')}
        onClick={() => {
          void navigator.clipboard?.writeText(text).then(
            () => toast(t('claude.copied')),
            () => toast(t('claude.copyFail'), 'warn'),
          );
        }}
      >
        <Icon name="copy" size={13} />
      </button>
    </div>
  );
}

function StatusDot({ status }: { status: 'off' | 'searching' | 'connected' }) {
  const cls = status === 'connected' ? 'bg-ok shadow-[0_0_10px_var(--zc-ok)]' : status === 'searching' ? 'animate-pulse bg-gold' : 'bg-fg3/50';
  return <span className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${cls}`} />;
}

export function ClaudeDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const enabled = useClaude((s) => s.enabled);
  const status = useClaude((s) => s.status);
  const client = useClaude((s) => s.client);
  const log = useClaude((s) => s.log);
  const activity = useClaude((s) => s.activity);
  const [tab, setTab] = useState<'desktop' | 'code'>('desktop');
  const [setupOpen, setSetupOpen] = useState(status !== 'connected');

  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);

  const statusText = status === 'connected' ? t('claude.statusOn', { client: client || 'Claude' }) : status === 'searching' ? t('claude.statusSearch') : t('claude.statusOff');

  return (
    <div className="zc-fade fixed inset-0 z-[100] flex items-center justify-center bg-[rgb(10_2_10/0.6)] backdrop-blur-[6px]" onPointerDown={onClose}>
      <div
        data-testid="claude-dialog"
        className="zc-card zc-pop flex max-h-[88vh] flex-col overflow-hidden !rounded-[24px] !shadow-[0_30px_80px_-20px_rgb(0_0_0/0.85),inset_0_1px_0_rgb(var(--zc-skin-hi)/0.08)]"
        style={{ width: rem(520), maxWidth: '94vw' }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="relative px-6 pb-3 pt-6">
          <button className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full text-fg3 hover:bg-bg3 hover:text-fg" onClick={onClose}>
            <Icon name="close" />
          </button>
          <div className="zc-display text-[1.6rem] font-bold tracking-[-0.02em]">{t('claude.title')}</div>
          <p className="mt-1 text-[0.98rem] leading-snug text-fg2">{t('claude.intro')}</p>
        </div>

        <div className="min-h-0 overflow-y-auto px-6 pb-6">
          {/* Schalter + Status */}
          <div className="flex items-center gap-3 rounded-2xl bg-bg2 px-4 py-3">
            <StatusDot status={status} />
            <div className="min-w-0 flex-1">
              <div className="font-semibold" data-testid="claude-status" data-status={status}>
                {statusText}
              </div>
              {status === 'searching' && <div className="text-[0.86rem] text-fg3">{t('claude.searchHint')}</div>}
            </div>
            {status === 'searching' && (
              <button className="rounded-full px-3 py-1 text-[0.88rem] text-fg2 hover:bg-bg3" onClick={retryClaude}>
                {t('claude.retry')}
              </button>
            )}
            <button
              data-testid="claude-toggle"
              role="switch"
              aria-checked={enabled}
              onClick={() => setClaudeEnabled(!enabled)}
              className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${enabled ? 'bg-accent' : 'bg-bg3'}`}
              title={t('claude.toggle')}
            >
              <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-[left] ${enabled ? 'left-6' : 'left-1'}`} />
            </button>
          </div>

          {inHostFrame && <div className="mt-2 rounded-xl bg-gold/10 px-3 py-2 text-[0.88rem] leading-snug text-gold">{t('claude.hostFrame')}</div>}

          {/* Gerade läuft */}
          {activity.length > 0 && (
            <div className="mt-3 rounded-2xl bg-accent/10 px-4 py-3 shadow-[inset_0_0_0_1px_rgb(var(--zc-glow)/0.25)]">
              {activity.map((a) => (
                <div key={a.id} className="flex items-center gap-2 text-[0.95rem]">
                  <Icon name="magic" size={14} className="text-accenthi" />
                  <span className="flex-1">{a.label}</span>
                  {a.progress != null && <span className="font-mono text-[0.82rem] text-fg3">{Math.round(a.progress * 100)} %</span>}
                </div>
              ))}
            </div>
          )}

          {/* Einrichten */}
          <button className="mt-4 flex w-full items-center gap-2 text-left" onClick={() => setSetupOpen(!setupOpen)}>
            <Icon name={setupOpen ? 'chevronDown' : 'chevronRight'} size={14} className="text-fg3" />
            <span className="zc-display text-[1.1rem] font-bold">{t('claude.setup')}</span>
            <span className="text-[0.86rem] text-fg3">{t('claude.setupOnce')}</span>
          </button>
          {setupOpen && (
            <div className="mt-2">
              <div className="flex rounded-full bg-bg3 p-1">
                {(['desktop', 'code'] as const).map((k) => (
                  <button key={k} data-testid={`claude-tab-${k}`} className={`h-8 flex-1 rounded-full text-[0.95rem] font-semibold ${tab === k ? 'zc-primary' : 'text-fg2 hover:text-fg'}`} onClick={() => setTab(k)}>
                    {k === 'desktop' ? 'Claude Desktop' : 'Claude Code'}
                  </button>
                ))}
              </div>
              {tab === 'desktop' ? (
                <ol className="mt-3 flex flex-col gap-2.5 text-[0.95rem] leading-snug">
                  <li className="flex gap-3">
                    <Step n={1} />
                    <div className="flex-1">
                      <div>{t('claude.d1')}</div>
                      <a data-testid="claude-download" href={MCPB_URL} download="zwiebelcutter.mcpb" className="zc-primary zc-display mt-1.5 inline-flex h-9 items-center gap-2 rounded-full px-4 text-[0.95rem] font-bold">
                        <Icon name="import" size={13} /> zwiebelcutter.mcpb
                      </a>
                    </div>
                  </li>
                  <li className="flex gap-3">
                    <Step n={2} />
                    <div className="flex-1">{t('claude.d2')}</div>
                  </li>
                  <li className="flex gap-3">
                    <Step n={3} />
                    <div className="flex-1">{t('claude.d3')}</div>
                  </li>
                </ol>
              ) : (
                <div className="mt-3 flex flex-col gap-2 text-[0.95rem] leading-snug">
                  <div>{t('claude.c1')}</div>
                  {CODE_CMDS.map((c) => (
                    <Cmd key={c} text={c} />
                  ))}
                  <div className="text-[0.86rem] text-fg3">{t('claude.c2')}</div>
                </div>
              )}
              <div className="mt-3 text-[0.86rem] leading-snug text-fg3">{t('claude.browserHint')}</div>
            </div>
          )}

          {/* Ausprobieren */}
          <div className="zc-display mt-4 text-[1.1rem] font-bold">{t('claude.try')}</div>
          <div className="mt-1.5 flex flex-col gap-1.5">
            {(['claude.ex1', 'claude.ex2', 'claude.ex3'] as const).map((k) => (
              <div key={k} className="rounded-xl bg-bg2 px-3 py-2 text-[0.93rem] italic text-fg2">
                „{t(k)}“
              </div>
            ))}
          </div>

          {/* Verlauf */}
          {log.length > 0 && (
            <>
              <div className="zc-display mt-4 text-[1.1rem] font-bold">{t('claude.log')}</div>
              <div className="mt-1.5 flex flex-col gap-1" data-testid="claude-log">
                {log.slice(0, 12).map((l, i) => (
                  <div key={i} className="flex items-start gap-2 text-[0.9rem]">
                    <span className={`mt-0.5 ${l.ok ? 'text-ok' : 'text-warn'}`}>
                      <Icon name={l.ok ? 'check' : 'warning'} size={12} />
                    </span>
                    <span className="font-semibold">{l.label}</span>
                    <span className="min-w-0 flex-1 truncate text-fg3" title={l.text}>
                      {l.text}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
          <div className="mt-4 text-[0.82rem] leading-snug text-fg3">{t('claude.privacy')}</div>
        </div>
      </div>
    </div>
  );
}

function Step({ n }: { n: number }) {
  return <span className="zc-display flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent/25 text-[0.85rem] font-bold text-accenthi">{n}</span>;
}

/** Kleine Anzeige in der Kopfzeile: verbunden / Claude arbeitet gerade */
export function ClaudeBadge() {
  const t = useT();
  const enabled = useClaude((s) => s.enabled);
  const status = useClaude((s) => s.status);
  const act = useClaude((s) => s.activity[s.activity.length - 1]);
  if (!enabled) return null;
  return (
    <button
      data-testid="claude-badge"
      data-status={status}
      onClick={() => import('../../state/uiStore').then((m) => m.ui().set({ dialog: 'claude' }))}
      title={t('claude.title')}
      className={`mr-1 flex h-8 max-w-64 items-center gap-2 rounded-full px-3 text-[0.9rem] transition-colors ${act ? 'bg-accent/20 text-fg shadow-[0_0_16px_-4px_rgb(var(--zc-glow))]' : 'border border-line text-fg3 hover:text-fg'}`}
    >
      {act ? <Icon name="magic" size={13} className="animate-pulse text-accenthi" /> : <StatusDot status={status} />}
      <span className="truncate">{act ? `${act.label}${act.progress != null ? ` ${Math.round(act.progress * 100)} %` : ''}` : 'Claude'}</span>
    </button>
  );
}
