/**
 * Reine Audio-DSP-Funktionen (ohne Web Audio, laufen im Hauptthread und im
 * Export-Worker): WSOLA-Zeitdehnung mit Tonhöhenerhalt und lineares Resampling.
 *
 * WSOLA (Waveform Similarity Overlap-Add): Das Ausgangssignal wird aus
 * Hann-gefensterten Blöcken mit festem Ausgabe-Hop zusammengesetzt. Jeder Block
 * wird an der idealen Eingangsposition (Ausgabeposition × Tempo) gelesen, aber
 * innerhalb ±Toleranz so verschoben, dass er der natürlichen Fortsetzung des
 * vorherigen Blocks am ähnlichsten ist → keine Phasensprünge, Tonhöhe bleibt.
 */

export interface WsolaParams {
  /** Blocklänge in Samples (gerade) */
  frame: number;
  /** Ausgabe-Hop = frame / 2 */
  hop: number;
  /** Suchtoleranz in Samples */
  tolerance: number;
}

export function wsolaParams(sampleRate: number): WsolaParams {
  const frame = Math.round((sampleRate * 0.042) / 2) * 2;
  return { frame, hop: frame / 2, tolerance: Math.round(sampleRate * 0.012) };
}

/** Alle ANCHOR Blöcke wird die Ausrichtung auf die Idealposition zurückgesetzt */
const ANCHOR = 32;

function firstBlock(n0: number, hop: number, preroll: number) {
  return Math.floor((Math.floor(n0 / hop) - 1 - preroll) / ANCHOR) * ANCHOR;
}

/** Eingangsbereich [uLo, uHi), den wsolaStretch für die Ausgabe [n0, n1) liest */
export function wsolaInputRange(n0: number, n1: number, tempo: number, p: WsolaParams, preroll = 3): [number, number] {
  const lo = Math.floor(firstBlock(n0, p.hop, preroll) * p.hop * tempo) - p.tolerance - 4;
  const hi = Math.ceil(Math.ceil(n1 / p.hop) * p.hop * tempo) + p.frame + p.tolerance + 4;
  return [lo, hi];
}

const windows = new Map<number, Float32Array>();
function hann(n: number): Float32Array {
  let w = windows.get(n);
  if (!w) {
    w = new Float32Array(n);
    // periodisches Hann-Fenster: bei 50 % Überlappung ergibt die Summe exakt 1
    for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
    windows.set(n, w);
  }
  return w;
}

/**
 * Zeitdehnung eines Signal-Ausschnitts.
 *
 * Eingabe `inL/inR` deckt die Eingangspositionen ab `inOffset` ab (Samples,
 * absolute Position im "Richtungs-Signal" des Clips). Ausgabe sind die Samples
 * [n0, n1) des gedehnten Signals (absolute Ausgabeposition, Rate unverändert):
 * Ausgabe n entspricht idealerweise Eingang n × tempo.
 *
 * Die Blockzerlegung hängt nur von absoluten Positionen ab – benachbarte Blöcke,
 * die unabhängig berechnet werden, passen daher exakt zusammen: An festen
 * Ankerblöcken wird die Suche zurückgesetzt, und jede Berechnung beginnt am
 * letzten Anker vor dem gewünschten Bereich.
 */
export function wsolaStretch(
  inL: Float32Array,
  inR: Float32Array,
  inOffset: number,
  tempo: number,
  n0: number,
  n1: number,
  p: WsolaParams,
  preroll = 3,
): { l: Float32Array<ArrayBuffer>; r: Float32Array<ArrayBuffer> } {
  const { frame: N, hop: H, tolerance: T } = p;
  const w = hann(N);
  const len = n1 - n0;
  const outL = new Float32Array(len);
  const outR = new Float32Array(len);
  const at = (buf: Float32Array, u: number) => {
    const i = u - inOffset;
    return i >= 0 && i < buf.length ? buf[i] : 0;
  };
  // Mono-Summe für die Ähnlichkeitssuche (einmal vorberechnet)
  const inLen = inL.length;
  const mono = new Float32Array(inLen);
  for (let i = 0; i < inLen; i++) mono[i] = inL[i] + inR[i];
  // Start an einem Ankerblock vor n0 (inkl. Vorlauf): ab dort ist das Ergebnis
  // unabhängig davon, wo die Berechnung beginnt
  const kFirst = firstBlock(n0, H, preroll);
  const kLast = Math.ceil(n1 / H);
  let prevPos = NaN;
  for (let k = kFirst; k <= kLast; k++) {
    const outPos = k * H;
    const ideal = Math.round(outPos * tempo);
    let best = ideal;
    if (k % ANCHOR !== 0 && !Number.isNaN(prevPos)) {
      // natürliche Fortsetzung des vorherigen Blocks
      const nat = prevPos + H;
      let bestScore = -Infinity;
      const cmpLen = H;
      // grob (Schritt 2), danach fein (±1)
      const ni = nat - inOffset;
      const score = (cand: number) => {
        const ci = cand - inOffset;
        let s = 0;
        if (ci >= 0 && ni >= 0 && ci + cmpLen <= inLen && ni + cmpLen <= inLen) {
          for (let j = 0; j < cmpLen; j += 4) s += mono[ci + j] * mono[ni + j];
        } else {
          for (let j = 0; j < cmpLen; j += 4) {
            const a = ci + j,
              b = ni + j;
            if (a >= 0 && a < inLen && b >= 0 && b < inLen) s += mono[a] * mono[b];
          }
        }
        return s;
      };
      for (let d = -T; d <= T; d += 2) {
        const sc = score(ideal + d);
        if (sc > bestScore) {
          bestScore = sc;
          best = ideal + d;
        }
      }
      for (const d of [-1, 1]) {
        const sc = score(best + d);
        if (sc > bestScore) {
          bestScore = sc;
          best += d;
        }
      }
    }
    prevPos = best;
    // Overlap-Add in den Ausgabebereich
    const j0 = Math.max(0, n0 - outPos),
      j1 = Math.min(N, n1 - outPos);
    for (let j = j0; j < j1; j++) {
      const o = outPos + j - n0;
      outL[o] += w[j] * at(inL, best + j);
      outR[o] += w[j] * at(inR, best + j);
    }
  }
  return { l: outL, r: outR };
}

/**
 * Lineares Resampling/Lesen: Ausgabe-Sample i liegt an Eingangsposition
 * `start + i * step` (in Eingangs-Samples, relativ zum Puffer).
 */
export function resampleLinear(inL: Float32Array, inR: Float32Array, start: number, step: number, count: number): { l: Float32Array<ArrayBuffer>; r: Float32Array<ArrayBuffer> } {
  const l = new Float32Array(count);
  const r = new Float32Array(count);
  const n = inL.length;
  for (let i = 0; i < count; i++) {
    const pos = start + i * step;
    const p0 = Math.floor(pos);
    if (p0 < 0 || p0 >= n) continue;
    const fr = pos - p0;
    const p1 = p0 + 1 < n ? p0 + 1 : p0;
    l[i] = inL[p0] + (inL[p1] - inL[p0]) * fr;
    r[i] = inR[p0] + (inR[p1] - inR[p0]) * fr;
  }
  return { l, r };
}

/** Kehrt Stereo-Daten in-place um */
export function reverseInPlace(l: Float32Array, r: Float32Array) {
  l.reverse();
  r.reverse();
}
