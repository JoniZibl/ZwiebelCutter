import { describe, expect, it } from 'vitest';
import { familyKey, familyValue, fontInfo, fontNameFromSfnt, groupFamilies, matchesRef, styleFromName, userFamilyOf, userFontOf, userFontRef, userFontValue, type UserFontMeta } from './userFonts';

type Name = { platform: number; id: number; text: string; lang?: number };

function nameTable(names: Name[]) {
  const enc = names.map((n) => {
    if (n.platform === 1) return Uint8Array.from([...n.text].map((c) => c.charCodeAt(0)));
    const b = new Uint8Array(n.text.length * 2);
    [...n.text].forEach((c, i) => { b[i * 2] = c.charCodeAt(0) >> 8; b[i * 2 + 1] = c.charCodeAt(0) & 255; });
    return b;
  });
  const strStart = 6 + names.length * 12;
  const out = new Uint8Array(strStart + enc.reduce((a, b) => a + b.length, 0));
  const v = new DataView(out.buffer);
  v.setUint16(2, names.length);
  v.setUint16(4, strStart);
  let o = 0;
  names.forEach((n, i) => {
    const r = 6 + i * 12;
    v.setUint16(r, n.platform);
    v.setUint16(r + 4, n.lang ?? (n.platform === 3 ? 0x409 : 0));
    v.setUint16(r + 6, n.id);
    v.setUint16(r + 8, enc[i].length);
    v.setUint16(r + 10, o);
    out.set(enc[i], strStart + o);
    o += enc[i].length;
  });
  return out;
}

function os2(weight: number, italic: boolean) {
  const b = new Uint8Array(96);
  const v = new DataView(b.buffer);
  v.setUint16(4, weight);
  v.setUint16(62, italic ? 1 : 0x40);
  return b;
}

function fvar(min: number, max: number) {
  const b = new Uint8Array(16 + 20);
  const v = new DataView(b.buffer);
  v.setUint16(4, 16);
  v.setUint16(8, 1);
  v.setUint16(10, 20);
  b.set([0x77, 0x67, 0x68, 0x74], 16); // 'wght'
  v.setInt32(20, min * 65536);
  v.setInt32(24, 400 * 65536);
  v.setInt32(28, max * 65536);
  return b;
}

/** Kleinste SFNT-Datei mit den gegebenen Tabellen */
function sfnt(tables: Record<string, Uint8Array>, tag = 0x00010000) {
  const tags = Object.keys(tables);
  let off = 12 + tags.length * 16;
  const total = off + tags.reduce((a, k) => a + tables[k].length, 0);
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  v.setUint32(0, tag);
  v.setUint16(4, tags.length);
  tags.forEach((k, i) => {
    const r = 12 + i * 16;
    for (let j = 0; j < 4; j++) out[r + j] = k.charCodeAt(j);
    v.setUint32(r + 8, off);
    v.setUint32(r + 12, tables[k].length);
    out.set(tables[k], off);
    off += tables[k].length;
  });
  return out.buffer;
}

describe('fontNameFromSfnt', () => {
  it('prefers the full name (ID 4) over the family (ID 1)', () => {
    expect(fontNameFromSfnt(sfnt({ name: nameTable([{ platform: 3, id: 1, text: 'Zwiebel' }, { platform: 3, id: 4, text: 'Zwiebel Bold' }]) }))).toBe('Zwiebel Bold');
  });
  it('reads Mac Roman names and OpenType/CFF files', () => {
    expect(fontNameFromSfnt(sfnt({ name: nameTable([{ platform: 1, id: 1, text: 'Knolle' }]) }, 0x4f54544f))).toBe('Knolle');
  });
  it('returns null for WOFF2 and garbage', () => {
    expect(fontNameFromSfnt(sfnt({ name: nameTable([{ platform: 3, id: 4, text: 'X' }]) }, 0x774f4632))).toBeNull();
    expect(fontNameFromSfnt(new ArrayBuffer(3))).toBeNull();
  });
});

describe('fontInfo', () => {
  it('reads family, weight and italic from name + OS/2', async () => {
    const buf = sfnt({
      name: nameTable([{ platform: 3, id: 1, text: 'Zwiebel Semibold' }, { platform: 3, id: 2, text: 'Italic' }, { platform: 3, id: 16, text: 'Zwiebel' }, { platform: 3, id: 17, text: 'SemiBold Italic' }, { platform: 3, id: 4, text: 'Zwiebel SemiBold Italic' }]),
      'OS/2': os2(600, true),
    });
    const i = await fontInfo(buf, 'whatever.ttf');
    expect(i).toMatchObject({ family: 'Zwiebel', weight: '600', style: 'italic', label: 'Zwiebel SemiBold Italic', famKey: familyKey('zwiebel') });
  });
  it('gives variable fonts their whole weight range', async () => {
    const i = await fontInfo(sfnt({ name: nameTable([{ platform: 3, id: 1, text: 'Knolle' }]), 'OS/2': os2(400, false), fvar: fvar(200, 800) }), 'k.ttf');
    expect(i.weight).toBe('200 800');
    expect(i.style).toBe('normal');
  });
  it('falls back to the file name for WOFF2', async () => {
    const i = await fontInfo(sfnt({}, 0x774f4632), 'Roboto-BoldItalic.woff2');
    expect(i).toMatchObject({ family: 'Roboto', weight: '700', style: 'italic', label: 'Roboto Bold Italic' });
  });
});

describe('styleFromName', () => {
  it.each([
    ['OpenSans-ExtraBold.ttf', 'Open Sans', '800', 'normal'],
    ['open_sans_light_italic.otf', 'Open Sans', '300', 'italic'],
    ['Inter-Regular.woff2', 'Inter', '400', 'normal'],
    ['figtree-latin-wght-normal.woff2', 'Figtree', '100 900', 'normal'],
    ['Lato Semi Bold.ttf', 'Lato', '600', 'normal'],
  ])('%s', (n, family, weight, style) => {
    expect(styleFromName(n)).toEqual({ family, weight, style });
  });
});

describe('references', () => {
  it('finds single faces and families and ignores others', () => {
    expect(userFontOf(userFontValue({ id: '0123456789abcdef' }))).toBe('0123456789abcdef');
    expect(userFontOf('"Inter", sans-serif')).toBeNull();
    const v = familyValue({ famKey: familyKey('Roboto'), family: 'Ro"boto' });
    expect(v).toBe(`"ZCF-${familyKey('roboto')}", "Roboto", sans-serif`);
    expect(userFamilyOf(v)).toBe(familyKey('Roboto'));
    expect(userFontRef(v)).toBe(`ZCF-${familyKey('Roboto')}`);
    const face = { id: 'aa', famKey: familyKey('Roboto') };
    expect(matchesRef(face, userFontRef(v)!)).toBe(true);
    expect(matchesRef(face, 'ZCU-aa')).toBe(true);
    expect(matchesRef(face, 'ZCU-bb')).toBe(false);
  });
  it('groups faces into families', () => {
    const f = (id: string, family: string, weight = '400'): UserFontMeta => ({ id, label: id, fileName: id, mime: '', size: 1, addedAt: 0, family, famKey: familyKey(family), weight, style: 'normal' });
    const g = groupFamilies([f('a', 'Roboto'), f('b', 'Lato'), f('c', 'roboto', '700')]);
    expect(g.map((x) => [x.family, x.faces.map((y) => y.id)])).toEqual([['Roboto', ['a', 'c']], ['Lato', ['b']]]);
  });
});
