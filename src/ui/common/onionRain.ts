/**
 * Zwiebelregen: Übergang wie der Zeichenregen aus „Matrix“ – nur mit Zwiebeln.
 * Spalten aus fallenden Zwiebeln decken den Bildschirm zu; sobald darunter alles
 * bereit ist, regnet es weiter und die Spalten geben von oben die neue Seite frei,
 * mit nachleuchtenden Zwiebel-Spuren über der neuen Seite.
 *
 * Reines Canvas über allem (keine Klicks abgefangen). Bei „Bewegung reduzieren“
 * entfällt der Regen.
 */

const COVER_MS = 750; // bis alles bedeckt ist
const REVEAL_MS = 1150; // Freigeben, je Spalte
const STAGGER = 320; // Versatz zwischen Spalten
const BG = '#120b12';

// Formen aus dem Markenzeichen (Hälften, Ringe, Trieb) im Raster −52…52 × −66…56
const HALF_L = 'M0 -38C-6 -28-46-10-46 18c0 22 20 34 46 34Z';
const HALF_R = 'M0 -38C6 -28 46-10 46 18c0 22-20 34-46 34Z';
const RING_L = 'M0-24c-5 7-32 19-32 41 0 15 14 26 32 26M0-8c-4 5-18 13-18 27 0 9 8 17 18 17';
const RING_R = 'M0-24c5 7 32 19 32 41 0 15-14 26-32 26M0-8c4 5 18 13 18 27 0 9-8 17-18 17';
const SPROUT_L = 'M0-38c2-8-2-16-6-22';
const SPROUT_R = 'M0-38c3-10 8-16 12-20';

interface Tint {
  l: string;
  r: string;
  ring: string;
  sprout: string;
  glow?: string;
}

const TINTS: Tint[] = [
  { l: '#fff4fa', r: '#ffd6ec', ring: '#ff9fd0', sprout: '#d9ffe2', glow: 'rgba(255,150,210,0.95)' }, // leuchtender Kopf
  { l: '#e05aa2', r: '#c2448a', ring: '#ffb3dc', sprout: '#8fd6a0' },
  { l: '#a8417f', r: '#8a3164', ring: '#e59bc4', sprout: '#7fc08f' },
  { l: '#7a2c62', r: '#5f2150', ring: '#b56a98', sprout: '#5d9a6c' },
];

function sprite(size: number, tint: Tint, dpr: number): HTMLCanvasElement {
  const pad = tint.glow ? size * 0.5 : 0;
  const c = document.createElement('canvas');
  c.width = c.height = Math.ceil((size + pad * 2) * dpr);
  const g = c.getContext('2d')!;
  g.scale(dpr, dpr);
  g.translate(pad + size / 2, pad + size / 2 + size * 0.04);
  const k = size / 124;
  g.scale(k, k);
  if (tint.glow) {
    g.shadowColor = tint.glow;
    g.shadowBlur = 46;
  }
  const half = (dx: number, rot: number, body: string, ring: string, sprout: string, fill: string) => {
    g.save();
    g.translate(dx, 0);
    g.translate(0, 50);
    g.rotate((rot * Math.PI) / 180);
    g.translate(0, -50);
    g.fillStyle = fill;
    g.fill(new Path2D(body));
    g.shadowBlur = 0;
    g.lineWidth = 4;
    g.strokeStyle = tint.ring;
    g.stroke(new Path2D(ring));
    g.lineWidth = 6;
    g.lineCap = 'round';
    g.strokeStyle = tint.sprout;
    g.stroke(new Path2D(sprout));
    g.restore();
  };
  half(-4, -5, HALF_L, RING_L, SPROUT_L, tint.l);
  if (tint.glow) g.shadowBlur = 46;
  half(4, 5, HALF_R, RING_R, SPROUT_R, tint.r);
  return c;
}

const ease = (p: number) => (p <= 0 ? 0 : p >= 1 ? 1 : p * p * (1.6 - 0.6 * p)); // fällt schneller werdend
const hash = (a: number, b: number, c: number) => {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

let running = false;

/** Läuft gerade ein Zwiebelregen? */
export const rainActive = () => running;

export function reducedMotion() {
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Spielt den Zwiebelregen. `work` beginnt sofort; `covered` läuft, sobald der
 * Bildschirm bedeckt UND `work` fertig ist (hier die Seite wechseln). Das
 * Versprechen erfüllt sich am Ende der Animation.
 */
export async function playOnionRain(work: Promise<unknown> | null, covered: () => void): Promise<void> {
  if (running || reducedMotion() || typeof document === 'undefined') {
    await work?.catch(() => {});
    covered();
    return;
  }
  running = true;
  const W = window.innerWidth;
  const H = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cs = Math.max(17, Math.min(28, W / 52)); // Zellgröße
  const cols = Math.ceil(W / cs);
  const rows = Math.ceil(H / cs) + 1;
  const trail = Math.max(10, Math.round(rows * 0.6));

  const cv = document.createElement('canvas');
  cv.width = Math.round(W * dpr);
  cv.height = Math.round(H * dpr);
  cv.setAttribute('aria-hidden', 'true');
  cv.dataset.testid = 'onion-rain';
  Object.assign(cv.style, { position: 'fixed', inset: '0', width: W + 'px', height: H + 'px', zIndex: '140', pointerEvents: 'none' });
  document.body.appendChild(cv);
  const g = cv.getContext('2d')!;
  g.scale(dpr, dpr);
  const sprites = TINTS.map((tn) => sprite(cs * 0.86, tn, dpr));
  const headPad = cs * 0.86 * 0.5;

  // pro Spalte: Start und Tempo beim Zudecken und beim Freigeben
  const col = Array.from({ length: cols }, (_, i) => {
    const r = hash(i, 7, 1);
    const r2 = hash(i, 9, 2);
    // alle Köpfe sind spätestens bei COVER_MS unten
    return {
      a: r * STAGGER,
      d: COVER_MS - r * STAGGER,
      b: r2 * STAGGER * 1.3,
      d2: REVEAL_MS * (0.8 + hash(i, 5, 4) * 0.45),
      // zweiter Tropfenstrom je Spalte: später, anderes Tempo
      e: 120 + hash(i, 11, 5) * 380,
      d3: REVEAL_MS * (0.7 + hash(i, 13, 6) * 0.6),
    };
  });
  const revealSpan = Math.max(...col.map((c) => Math.max(c.b + c.d2, c.b + c.e + c.d3)));

  let done = false;
  let workErr: unknown = null;
  void (work ?? Promise.resolve()).then(
    () => (done = true),
    (e) => ((workErr = e), (done = true)),
  );

  const t0 = performance.now();
  let tCover = -1; // Zeitpunkt des Seitenwechsels
  let finished!: () => void;
  const end = new Promise<void>((r) => (finished = r));

  const glyph = (x: number, y: number, kind: number, alpha: number) => {
    if (alpha <= 0.02 || y < -cs || y > H + cs) return;
    g.globalAlpha = Math.min(1, alpha);
    if (kind === 0) g.drawImage(sprites[0], x + cs / 2 - headPad - cs * 0.43, y - headPad - cs * 0.43, cs * 0.86 + headPad * 2, cs * 0.86 + headPad * 2);
    else g.drawImage(sprites[kind], x + cs * 0.07, y - cs * 0.43, cs * 0.86, cs * 0.86);
  };

  /** Spur: Zwiebeln auf dem Raster oberhalb des Kopfes, nach oben verblassend */
  const stream = (seed: number, x: number, head: number, t: number, strength: number) => {
    if (head <= 0) return;
    const hr = Math.floor(head / cs);
    for (let k = 1; k <= trail; k++) {
      const r = hr - k;
      if (r < 0) break;
      const fade = 1 - k / (trail + 1);
      const f = hash(seed, r, Math.floor(t / 80) + k);
      const kind = k <= 2 ? 1 : f < 0.55 ? 2 : 3;
      glyph(x, r * cs + cs / 2, kind, fade * (0.55 + f * 0.45) * strength);
    }
    glyph(x, head, 0, strength);
  };

  const frame = (now: number) => {
    const t = now - t0;
    g.globalAlpha = 1;
    g.clearRect(0, 0, W, H);
    // Wechsel, sobald bedeckt und bereit
    if (tCover < 0 && t >= COVER_MS && done) {
      tCover = t;
      try {
        covered();
      } catch (e) {
        workErr ??= e;
      }
    }
    for (let i = 0; i < cols; i++) {
      const c = col[i];
      const x = i * cs;
      let top: number; // dunkle Fläche von top … bottom
      let bottom: number;
      let head: number; // Position der leuchtenden Kopf-Zwiebel
      if (tCover < 0) {
        const p = ease((t - c.a) / c.d);
        head = p * (H + cs * 1.5);
        top = 0;
        bottom = head;
      } else {
        const p = ease((t - tCover - c.b) / c.d2);
        head = p * (H + cs * (trail + 2));
        top = head;
        bottom = H;
      }
      // Vorhang
      if (bottom > top) {
        g.globalAlpha = 1;
        g.fillStyle = BG;
        g.fillRect(x, top, cs + 0.5, Math.min(H, bottom) - top);
        // leise flackernde Zwiebeln im Dunkeln
        const r0 = Math.max(0, Math.floor(top / cs));
        const r1 = Math.min(rows, Math.ceil(bottom / cs));
        for (let r = r0; r < r1; r++) {
          const f = hash(i, r, Math.floor(t / 110));
          if (f < 0.7) glyph(x, r * cs + cs / 2, f < 0.12 ? 2 : 3, 0.2 + f * 0.35);
        }
      }
      stream(i, x, head, t, 1);
      // zweiter Strom: zusätzliche Tropfen über der Spalte
      const p2 = tCover < 0 ? ease((t - c.a - c.e * 0.5) / (c.d * 1.25)) : ease((t - tCover - c.b - c.e) / c.d3);
      if (p2 > 0 && p2 < 1) stream(i + 1000, x, p2 * (H + cs * (trail + 2)), t, 0.75);
    }
    g.globalAlpha = 1;
    if (tCover >= 0 && t - tCover > revealSpan + 60) {
      cv.remove();
      running = false;
      finished();
      return;
    }
    // Sicherheitsnetz: nie länger als 12 s
    if (t > 12000) {
      if (tCover < 0) covered();
      cv.remove();
      running = false;
      finished();
      return;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  await end;
  if (workErr) throw workErr;
}
