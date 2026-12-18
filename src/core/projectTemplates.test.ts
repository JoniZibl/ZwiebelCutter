import { describe, expect, it } from 'vitest';
import { buildTemplateProject, placeholdersOf, TEMPLATE_IDS, templateInfo } from './projectTemplates';

describe('project templates', () => {
  it('builds every template with ordered placeholders and non-overlapping texts', () => {
    for (const id of TEMPLATE_IDS) {
      const p = buildTemplateProject(id, 'x', (k) => k);
      const tl = p.timelines[p.activeTimelineId];
      const info = templateInfo(id);
      expect(p.settings.width).toBe(info.width);
      const ph = placeholdersOf(tl.clips);
      expect(ph.map((c) => c.placeholder)).toEqual(Array.from({ length: info.slots }, (_, i) => i + 1));
      // Platzhalter lückenlos hintereinander
      for (let i = 1; i < ph.length; i++) expect(ph[i].start).toBe(ph[i - 1].start + ph[i - 1].duration);
      const all = Object.values(tl.clips);
      for (const a of all) for (const b of all) if (a !== b && a.trackId === b.trackId) expect(a.start + a.duration <= b.start || b.start + b.duration <= a.start).toBe(true);
      for (const c of all) expect(tl.tracks.some((t) => t.id === c.trackId)).toBe(true);
    }
  });
});
