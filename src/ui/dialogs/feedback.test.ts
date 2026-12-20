import { describe, expect, it, vi } from 'vitest';

vi.mock('../../state/uiStore', () => ({ ui: () => ({ set: () => {} }), useUiStore: () => 'de' }));
vi.mock('../../state/toastStore', () => ({ toast: () => {} }));
vi.mock('../../platform/diagnostics', () => ({ collectDiagnostics: async () => [], diagnosticsText: () => '' }));
vi.mock('../../i18n', () => ({ useT: () => (k: string) => k }));

import { feedbackBody, issueUrl } from './FeedbackDialog';

describe('Rückmeldung', () => {
  it('baut den Meldungstext mit Abschnitten', () => {
    const b = feedbackBody('bug', 'Export hängt', '1. Export', '- **Version:** 1', true);
    expect(b).toContain('### Was ist passiert?');
    expect(b).toContain('### So kann man es nachstellen');
    expect(b).toContain('### Gerät');
    const idea = feedbackBody('idea', 'Mehr Sticker', 'egal', null, false);
    expect(idea).toContain('### Idea');
    expect(idea).not.toContain('Steps');
  });

  it('hält die GitHub-Adresse kurz genug', () => {
    const long = 'x'.repeat(20000);
    const url = issueUrl('Titel', long, 'bug');
    expect(url.length).toBeLessThanOrEqual(7500);
    expect(url).toContain('/issues/new?labels=bug&title=Titel&body=');
    expect(issueUrl('Ä & ?', 'kurz', 'idea')).toContain('labels=enhancement&title=%C3%84%20%26%20%3F');
  });
});
