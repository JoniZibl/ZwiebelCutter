import { describe, expect, it } from 'vitest';
import { extOf, mimeFor, safeFileName, typedBlob } from './fileName';

describe('safeFileName', () => {
  it('hängt die Endung an', () => {
    expect(safeFileName('Unbenanntes Projekt 2', 'mp4')).toBe('Unbenanntes Projekt 2.mp4');
  });
  it('verdoppelt eine eingetippte Endung nicht', () => {
    expect(safeFileName('Clip.mp4', 'mp4')).toBe('Clip.mp4');
    expect(safeFileName('Clip.MP4.mp4', 'mp4')).toBe('Clip.mp4');
  });
  it('entfernt verbotene Zeichen und Punkte am Ende', () => {
    expect(safeFileName('a/b:c*?"<>|d', 'mp4')).toBe('a b c d.mp4');
    expect(safeFileName('Urlaub 2026...', 'mp4')).toBe('Urlaub 2026.mp4');
    expect(safeFileName('Folge 1.2', 'mp4')).toBe('Folge 1.2.mp4');
  });
  it('ist nie leer', () => {
    expect(safeFileName('', 'mp4')).toBe('ZwiebelCutter-Export.mp4');
    expect(safeFileName('  ...  ', 'webm')).toBe('ZwiebelCutter-Export.webm');
    expect(safeFileName('CON', 'wav')).toBe('_CON.wav');
  });
  it('kennt Typen und Endungen', () => {
    expect(mimeFor('mp4')).toBe('video/mp4');
    expect(extOf('x.y.MOV')).toBe('mov');
    expect(typedBlob(new Blob(['x']), 'mp4').type).toBe('video/mp4');
  });
});
