/**
 * „Fehler melden / Idee vorschlagen“: füllt ein GitHub-Issue vor (Titel,
 * Beschreibung, Gerätedaten). Abgeschickt wird erst auf GitHub, von der
 * Person selbst – ZwiebelCutter sendet nichts. Ohne GitHub-Konto lässt sich
 * der Text kopieren.
 */
import { useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { IMPRINT, ISSUES_URL } from '../../legal';
import { collectDiagnostics, diagnosticsText } from '../../platform/diagnostics';
import { toast } from '../../state/toastStore';
import { ui, useUiStore } from '../../state/uiStore';

/** GitHub nimmt lange Adressen an, Browser schneiden aber bei ~8000 Zeichen ab */
const MAX_URL = 7500;

export function feedbackBody(kind: 'bug' | 'idea', text: string, steps: string, diag: string | null, de: boolean) {
  const h = de
    ? { what: kind === 'bug' ? 'Was ist passiert?' : 'Idee', steps: 'So kann man es nachstellen', dev: 'Gerät' }
    : { what: kind === 'bug' ? 'What happened?' : 'Idea', steps: 'Steps to reproduce', dev: 'Device' };
  let body = `### ${h.what}\n\n${text.trim() || '…'}\n`;
  if (kind === 'bug' && steps.trim()) body += `\n### ${h.steps}\n\n${steps.trim()}\n`;
  if (diag) body += `\n### ${h.dev}\n\n${diag}\n`;
  return body;
}

export function issueUrl(title: string, body: string, kind: 'bug' | 'idea') {
  const make = (b: string) => `${ISSUES_URL}/new?labels=${kind === 'bug' ? 'bug' : 'enhancement'}&title=${encodeURIComponent(title)}&body=${encodeURIComponent(b)}`;
  let url = make(body);
  // zu lang (z. B. viele Fehlermeldungen): Text von hinten kürzen
  let b = body;
  while (url.length > MAX_URL && b.length > 200) {
    b = b.slice(0, Math.floor(b.length * 0.85)) + '\n\n…';
    url = make(b);
  }
  return url;
}

export function openFeedback(kind: 'bug' | 'idea' = 'bug') {
  ui().set({ dialog: 'feedback', feedbackKind: kind });
}

export function FeedbackBody() {
  const t = useT();
  const de = useUiStore((s) => s.lang) === 'de';
  const initialKind = useUiStore((s) => s.feedbackKind);
  const [kind, setKind] = useState<'bug' | 'idea'>(initialKind);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [steps, setSteps] = useState('');
  const [withDiag, setWithDiag] = useState(true);
  const [diag, setDiag] = useState<string | null>(null);
  const [showDiag, setShowDiag] = useState(false);

  useEffect(() => {
    void collectDiagnostics().then((d) => setDiag(diagnosticsText(d)));
  }, []);

  const body = feedbackBody(kind, text, steps, withDiag ? diag : null, de);
  const fullTitle = title.trim() || (kind === 'bug' ? t('fb.defaultBug') : t('fb.defaultIdea'));
  const ready = text.trim().length >= 3;

  const toGithub = () => {
    window.open(issueUrl(fullTitle, body, kind), '_blank', 'noopener');
    toast(t('fb.opened'));
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${fullTitle}\n\n${body}`);
      toast(t('fb.copied'));
    } catch {
      toast(t('fb.copyFailed'), 'error');
    }
  };

  const tab = (k: 'bug' | 'idea', label: string) => (
    <button
      data-testid={`fb-kind-${k}`}
      onClick={() => setKind(k)}
      className={`h-9 flex-1 rounded-full text-[0.95rem] font-semibold transition-colors ${kind === k ? 'zc-raised text-fg' : 'text-fg3 hover:text-fg2'}`}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-3" data-testid="feedback">
      <div className="zc-well flex gap-1 rounded-full p-1">
        {tab('bug', t('fb.bug'))}
        {tab('idea', t('fb.idea'))}
      </div>
      <label className="flex flex-col gap-1">
        <span className="text-[0.9rem] text-fg2">{t('fb.title')}</span>
        <input data-testid="fb-title" className="zc-input h-10" value={title} placeholder={kind === 'bug' ? t('fb.titlePhBug') : t('fb.titlePhIdea')} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-[0.9rem] text-fg2">{kind === 'bug' ? t('fb.what') : t('fb.ideaWhat')}</span>
        <textarea data-testid="fb-text" className="zc-input min-h-[6.5rem] py-2 leading-relaxed" value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      {kind === 'bug' && (
        <label className="flex flex-col gap-1">
          <span className="text-[0.9rem] text-fg2">{t('fb.steps')}</span>
          <textarea className="zc-input min-h-[4rem] py-2 leading-relaxed" value={steps} placeholder={t('fb.stepsPh')} onChange={(e) => setSteps(e.target.value)} />
        </label>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.92rem]">
        <label className="flex items-center gap-2">
          <input type="checkbox" data-testid="fb-diag" checked={withDiag} onChange={(e) => setWithDiag(e.target.checked)} />
          {t('fb.withDiag')}
        </label>
        <button className="text-accenthi hover:underline" onClick={() => setShowDiag(!showDiag)}>
          {showDiag ? t('fb.hideDiag') : t('fb.showDiag')}
        </button>
      </div>
      {showDiag && (
        <pre data-testid="fb-diag-text" className="zc-well max-h-48 overflow-auto whitespace-pre-wrap rounded-xl p-3 font-mono text-[0.75rem] leading-snug text-fg2">
          {diag ?? '…'}
        </pre>
      )}
      <p className="text-[0.86rem] leading-relaxed text-fg3">
        {t('fb.privacy')} {IMPRINT.email ? t('fb.noAccountMail', { mail: IMPRINT.email }) : t('fb.noAccount')}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <button data-testid="fb-copy" className="zc-raised zc-display h-10 rounded-full px-5 font-semibold disabled:opacity-40" disabled={!ready} onClick={() => void copy()}>
          {t('fb.copy')}
        </button>
        <button data-testid="fb-github" className="zc-primary zc-display h-10 rounded-full px-5 font-bold disabled:opacity-40" disabled={!ready} onClick={toGithub}>
          {t('fb.github')}
        </button>
      </div>
    </div>
  );
}
