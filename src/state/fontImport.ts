/** Eigene Schriften hinzufügen (Dateiauswahl, Drag & Drop, Import) – mit Rückmeldung */
import { t } from '../i18n';
import { addUserFont, FONT_EXT, userFontValue, type UserFontMeta } from '../library/userFonts';
import { toast } from './toastStore';

export const isFontFile = (f: { name: string }) => FONT_EXT.test(f.name);

export async function addFontFiles(files: File[]): Promise<UserFontMeta[]> {
  const out: UserFontMeta[] = [];
  for (const f of files) {
    try {
      out.push(await addUserFont(f));
    } catch {
      toast(t('font.invalid', { name: f.name }), 'error');
    }
  }
  if (out.length === 1) toast(t('font.added', { name: out[0].label }), 'info');
  else if (out.length > 1) toast(t('font.addedN', { n: out.length }), 'info');
  return out;
}

/** Dateiauswahl für Schriften */
export function pickFontFiles(): Promise<UserFontMeta[]> {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.multiple = true;
    inp.accept = '.ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2';
    inp.onchange = () => resolve(addFontFiles([...(inp.files ?? [])]));
    inp.click();
  });
}

export { userFontValue };
