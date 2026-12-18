import { describe, expect, it } from 'vitest';
import { applyProfile, perf, PROFILES, resolveProfile } from './perf';

describe('Leistungsprofile', () => {
  it('Automatisch wählt nach Gerät', () => {
    expect(resolveProfile('auto', { memoryGb: 4, cores: 8 })).toBe('eco');
    expect(resolveProfile('auto', { memoryGb: 8, cores: 8 })).toBe('balanced');
    expect(resolveProfile('auto', { memoryGb: 16, cores: 12 })).toBe('max');
    expect(resolveProfile('auto', { memoryGb: null, cores: null })).toBe('balanced');
    expect(resolveProfile('eco', { memoryGb: 32, cores: 32 })).toBe('eco');
  });
  it('übernimmt die Werte', () => {
    applyProfile('max');
    expect(perf).toEqual(PROFILES.max);
    applyProfile('eco');
    expect(perf.maxStreams).toBe(PROFILES.eco.maxStreams);
  });
});
