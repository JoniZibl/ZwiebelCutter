/** Karaoke-Untertitel: wie viele Zeichen sind zur Zeit t schon gesprochen? */

/**
 * Anzahl hervorgehobener Zeichen (ohne Zeilenumbrüche, wie bei renderText) bis einschließlich des letzten Wortes,
 * das zur Zeit t begonnen hat. Wörter = durch Leerraum getrennte Teile des Textes, in Reihenfolge von `words`.
 */
export function karaokeChars(text: string, words: [number, number][], t: number): number {
  let count = 0; // Zeichen ohne \n
  let hi = 0;
  let w = 0;
  let inWord = false;
  for (const ch of Array.from(text)) {
    const space = /\s/.test(ch);
    if (!space && !inWord) {
      inWord = true;
      if (w >= words.length || words[w][0] > t) return hi;
      w++;
    } else if (space) inWord = false;
    if (ch !== '\n') count++;
    if (inWord) hi = count;
  }
  return hi;
}
