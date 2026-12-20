import { describe, expect, it } from 'vitest';
import { fontNameFromSfnt, userFontOf, userFontValue } from './userFonts';

/** Kleinste SFNT-Datei mit nur einer „name“-Tabelle */
function sfnt(names: { platform: number; id: number; text: string }[], tag = 0x00010000) {
  const enc = names.map((n) => {
    if (n.platform === 1) return Uint8Array.from([...n.text].map((c) => c.charCodeAt(0)));
    const b = new Uint8Array(n.text.length * 2);
    [...n.text].forEach((c, i) => { b[i * 2] = c.charCodeAt(0) >> 8; b[i * 2 + 1] = c.charCodeAt(0) & 255; });
    return b;
  });
  const nameOff = 12 + 16;
  const strStart = 6 + names.length * 12;
  const total = nameOff + strStart + enc.reduce((a, b) => a + b.length, 0);
  const v = new DataView(new ArrayBuffer(total));
  v.setUint32(0, tag);
  v.setUint16(4, 1);
  v.setUint32(12, 0x6e616d65);
  v.setUint32(20, nameOff);
  v.setUint16(nameOff + 2, names.length);
  v.setUint16(nameOff + 4, strStart);
  let o = 0;
  names.forEach((n, i) => {
    const r = nameOff + 6 + i * 12;
    v.setUint16(r, n.platform);
    v.setUint16(r + 6, n.id);
    v.setUint16(r + 8, enc[i].length);
    v.setUint16(r + 10, o);
    new Uint8Array(v.buffer).set(enc[i], nameOff + strStart + o);
    o += enc[i].length;
  });
  return v.buffer;
}

describe('fontNameFromSfnt', () => {
  it('prefers the full name (ID 4) over the family (ID 1)', () => {
    expect(fontNameFromSfnt(sfnt([{ platform: 3, id: 1, text: 'Zwiebel' }, { platform: 3, id: 4, text: 'Zwiebel Bold' }]))).toBe('Zwiebel Bold');
  });
  it('reads Mac Roman names and OpenType/CFF files', () => {
    expect(fontNameFromSfnt(sfnt([{ platform: 1, id: 1, text: 'Knolle' }], 0x4f54544f))).toBe('Knolle');
  });
  it('returns null for WOFF and garbage', () => {
    expect(fontNameFromSfnt(sfnt([{ platform: 3, id: 4, text: 'X' }], 0x774f4632))).toBeNull();
    expect(fontNameFromSfnt(new ArrayBuffer(3))).toBeNull();
  });
});

describe('userFontOf', () => {
  it('finds the id of own fonts and ignores others', () => {
    const v = userFontValue({ id: '0123456789abcdef' });
    expect(userFontOf(v)).toBe('0123456789abcdef');
    expect(userFontOf('"Inter", sans-serif')).toBeNull();
  });
});
