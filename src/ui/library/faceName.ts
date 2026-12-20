import { isVariable, WEIGHT_NAME, weightNum, type UserFontMeta } from '../../library/userFonts';

/** Kurzname eines Schnitts: „Bold Italic“, „Italic“, „Variabel“ … */
export function faceName(f: UserFontMeta, variable: string) {
  const w = isVariable(f) ? variable : WEIGHT_NAME[Math.round(weightNum(f.weight) / 100) * 100] ?? f.weight;
  if (f.style !== 'italic') return w;
  return w === 'Regular' ? 'Italic' : `${w} Italic`;
}
