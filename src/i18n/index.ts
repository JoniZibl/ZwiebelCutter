import { useUiStore } from '../state/uiStore';
import { de } from './de';
import { en } from './en';

export type Lang = 'de' | 'en';
export type TKey = keyof typeof de;

const dicts: Record<Lang, Record<string, string>> = { de, en };

/** Übersetzung außerhalb von React (liest aktuelle Sprache aus dem Store) */
export function t(key: TKey, vars?: Record<string, string | number>): string {
  const lang = useUiStore.getState().lang;
  let s = dicts[lang][key] ?? de[key] ?? key;
  if (vars) for (const k in vars) s = s.replace(`{${k}}`, String(vars[k]));
  return s;
}

/** React-Hook: rendert bei Sprachwechsel neu */
export function useT() {
  useUiStore((s) => s.lang);
  return t;
}
