import { describe, expect, it } from 'vitest';
import { decide, fingerprint, safeName } from './plan';

describe('decide', () => {
  it('pushes new local projects and pulls new remote ones', () => {
    expect(decide('a', undefined, undefined)).toBe('push');
    expect(decide(undefined, 'a', undefined)).toBe('pull');
    expect(decide(undefined, undefined, undefined)).toBe('none');
  });
  it('does nothing when both sides match', () => {
    expect(decide('a', 'a', undefined)).toBe('same');
    expect(decide('b', 'b', 'a')).toBe('same');
  });
  it('pushes local changes, pulls remote changes', () => {
    expect(decide('b', 'a', 'a')).toBe('push');
    expect(decide('a', 'b', 'a')).toBe('pull');
  });
  it('reports a conflict when both changed or nothing is known', () => {
    expect(decide('b', 'c', 'a')).toBe('conflict');
    expect(decide('b', 'c', undefined)).toBe('conflict');
  });
});

describe('fingerprint', () => {
  it('is stable and changes with content', () => {
    expect(fingerprint('{"a":1}')).toBe(fingerprint('{"a":1}'));
    expect(fingerprint('{"a":1}')).not.toBe(fingerprint('{"a":2}'));
  });
});

describe('safeName', () => {
  it('removes characters that break file systems', () => {
    expect(safeName('Urlaub: Teil 1/2')).toBe('Urlaub_ Teil 1_2');
    expect(safeName('   ')).toBe('Projekt');
  });
});
