/**
 * Bilder für das Beispielprojekt: vier Landschaften, auf dem Gerät gezeichnet
 * (Canvas, fester Zufallsstartwert – jedes Mal dasselbe Bild). Keine Downloads,
 * keine fremden Rechte.
 */

export type SceneId = 'dawn' | 'sea' | 'city' | 'forest';
export const SCENES: SceneId[] = ['dawn', 'sea', 'city', 'forest'];

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Ctx = CanvasRenderingContext2D;

function sky(c: Ctx, w: number, h: number, stops: [number, string][]) {
  const g = c.createLinearGradient(0, 0, 0, h);
  for (const [o, col] of stops) g.addColorStop(o, col);
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
}

function glow(c: Ctx, x: number, y: number, r: number, inner: string, outer: string) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  c.fillStyle = g;
  c.fillRect(x - r, y - r, r * 2, r * 2);
}

function disc(c: Ctx, x: number, y: number, r: number, col: string) {
  c.fillStyle = col;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}

/** Bergkamm: zackige Linie von links nach rechts, darunter gefüllt */
function ridge(c: Ctx, w: number, h: number, base: number, amp: number, step: number, col: string | CanvasGradient, rand: () => number, smooth = 0) {
  c.fillStyle = col;
  c.beginPath();
  c.moveTo(0, h);
  let y = base;
  for (let x = 0; x <= w + step; x += step) {
    const target = base - rand() * amp;
    y = smooth ? y + (target - y) * (1 - smooth) : target;
    c.lineTo(x, y);
  }
  c.lineTo(w, h);
  c.closePath();
  c.fill();
}

function stars(c: Ctx, w: number, h: number, n: number, rand: () => number) {
  for (let i = 0; i < n; i++) {
    const a = 0.25 + rand() * 0.75;
    c.fillStyle = `rgba(255,255,255,${a})`;
    const s = rand() < 0.08 ? 2.4 : 1.3;
    c.fillRect(rand() * w, rand() * h, s, s);
  }
}

function drawDawn(c: Ctx, w: number, h: number) {
  const r = rng(11);
  sky(c, w, h, [
    [0, '#1c1745'],
    [0.38, '#7b3a86'],
    [0.62, '#e2638a'],
    [0.8, '#ffb46e'],
  ]);
  glow(c, w * 0.62, h * 0.66, h * 0.7, 'rgba(255,214,140,0.75)', 'rgba(255,170,120,0)');
  disc(c, w * 0.62, h * 0.66, h * 0.09, '#fff1c9');
  ridge(c, w, h, h * 0.66, h * 0.16, w / 26, '#9a4b86', r, 0.35);
  ridge(c, w, h, h * 0.74, h * 0.14, w / 34, '#5e2f6b', r, 0.3);
  ridge(c, w, h, h * 0.86, h * 0.12, w / 44, '#2b1840', r, 0.25);
  // Nebel über dem Tal
  const m = c.createLinearGradient(0, h * 0.7, 0, h * 0.9);
  m.addColorStop(0, 'rgba(255,200,210,0)');
  m.addColorStop(0.5, 'rgba(255,200,210,0.18)');
  m.addColorStop(1, 'rgba(255,200,210,0)');
  c.fillStyle = m;
  c.fillRect(0, h * 0.7, w, h * 0.2);
}

function drawSea(c: Ctx, w: number, h: number) {
  const r = rng(23);
  const hz = h * 0.58;
  sky(c, w, hz, [
    [0, '#0f2a5c'],
    [0.55, '#e0708a'],
    [1, '#ffc56f'],
  ]);
  glow(c, w * 0.35, hz, h * 0.6, 'rgba(255,220,150,0.7)', 'rgba(255,190,130,0)');
  c.save();
  c.beginPath();
  c.rect(0, 0, w, hz);
  c.clip();
  disc(c, w * 0.35, hz + h * 0.02, h * 0.12, '#fff0c4');
  c.restore();
  // Wolkenbänder
  for (let i = 0; i < 6; i++) {
    c.fillStyle = `rgba(255,${180 + r() * 40},${190 + r() * 30},${0.12 + r() * 0.14})`;
    const y = h * (0.12 + r() * 0.3);
    c.beginPath();
    c.ellipse(r() * w, y, w * (0.12 + r() * 0.2), h * (0.012 + r() * 0.02), 0, 0, Math.PI * 2);
    c.fill();
  }
  // Wasser
  const water = c.createLinearGradient(0, hz, 0, h);
  water.addColorStop(0, '#d06a7f');
  water.addColorStop(0.35, '#3d3b7a');
  water.addColorStop(1, '#10173a');
  c.fillStyle = water;
  c.fillRect(0, hz, w, h - hz);
  // Spiegelung der Sonne: kurze Wellenstriche
  for (let i = 0; i < 260; i++) {
    const t = r();
    const y = hz + (h - hz) * t * t;
    const spread = w * (0.03 + t * 0.16);
    const x = w * 0.35 + (r() - 0.5) * 2 * spread;
    c.fillStyle = `rgba(255,${200 + r() * 40},150,${0.55 * (1 - t)})`;
    c.fillRect(x, y, w * (0.01 + r() * 0.04) * (1 - t * 0.5), 2 + t * 3);
  }
  // Insel am Horizont
  ridge(c, w * 0.32, hz + 2, hz + 2, h * 0.04, w / 60, '#3a2350', r, 0.5);
}

function drawCity(c: Ctx, w: number, h: number) {
  const r = rng(37);
  sky(c, w, h, [
    [0, '#070b22'],
    [0.6, '#1d1f52'],
    [1, '#4a2a6b'],
  ]);
  stars(c, w, h * 0.6, 420, r);
  glow(c, w * 0.8, h * 0.2, h * 0.25, 'rgba(220,225,255,0.45)', 'rgba(200,210,255,0)');
  disc(c, w * 0.8, h * 0.2, h * 0.06, '#eef0ff');
  // zwei Häuserreihen: hinten blasser, vorne dunkler mit Fenstern
  const rows: { base: number; col: string; win: number }[] = [
    { base: h * 0.78, col: '#2a2458', win: 0.25 },
    { base: h * 1.0, col: '#120f2c', win: 0.55 },
  ];
  rows.forEach((row, ri) => {
    let x = -20;
    while (x < w) {
      const bw = w * (0.035 + r() * 0.05);
      const bh = h * (0.18 + r() * (ri ? 0.38 : 0.3));
      const top = row.base - bh;
      c.fillStyle = row.col;
      c.fillRect(x, top, bw, bh);
      const cell = Math.max(10, w * 0.009);
      for (let wy = top + cell; wy < row.base - cell; wy += cell * 1.7) {
        for (let wx = x + cell * 0.6; wx < x + bw - cell; wx += cell * 1.5) {
          if (r() < row.win) {
            c.fillStyle = r() < 0.75 ? `rgba(255,${200 + r() * 40},${120 + r() * 60},${0.55 + r() * 0.4})` : 'rgba(160,200,255,0.7)';
            c.fillRect(wx, wy, cell * 0.8, cell);
          }
        }
      }
      x += bw + w * 0.004;
    }
  });
  // Dunst über den Dächern
  const m = c.createLinearGradient(0, h * 0.55, 0, h);
  m.addColorStop(0, 'rgba(208,85,155,0)');
  m.addColorStop(1, 'rgba(208,85,155,0.22)');
  c.fillStyle = m;
  c.fillRect(0, h * 0.55, w, h * 0.45);
}

function pine(c: Ctx, x: number, base: number, ht: number, col: string) {
  c.fillStyle = col;
  c.beginPath();
  const tiers = 4;
  for (let i = 0; i < tiers; i++) {
    const y0 = base - (ht * i) / tiers;
    const half = ht * 0.24 * (1 - i / (tiers + 1));
    c.moveTo(x - half, y0);
    c.lineTo(x, y0 - ht * 0.42);
    c.lineTo(x + half, y0);
  }
  c.fill();
  c.fillRect(x - ht * 0.02, base - ht * 0.02, ht * 0.04, ht * 0.1);
}

function drawForest(c: Ctx, w: number, h: number) {
  const r = rng(53);
  sky(c, w, h, [
    [0, '#9fd6e8'],
    [0.5, '#dff0e2'],
    [0.75, '#f6e7c8'],
  ]);
  glow(c, w * 0.22, h * 0.25, h * 0.45, 'rgba(255,250,220,0.9)', 'rgba(255,245,210,0)');
  disc(c, w * 0.22, h * 0.25, h * 0.07, '#fffbe8');
  ridge(c, w, h, h * 0.55, h * 0.1, w / 18, '#9cc7b4', r, 0.6);
  ridge(c, w, h, h * 0.66, h * 0.08, w / 22, '#5f9d84', r, 0.6);
  const layers: [number, number, string, number][] = [
    [h * 0.68, h * 0.12, '#3f7a66', 70],
    [h * 0.82, h * 0.2, '#285a4b', 46],
    [h * 1.02, h * 0.34, '#143a33', 26],
  ];
  for (const [base, ht, col, n] of layers) {
    for (let i = 0; i < n; i++) pine(c, (i / n) * w + r() * (w / n), base + r() * h * 0.03, ht * (0.75 + r() * 0.5), col);
    c.fillStyle = col;
    c.fillRect(0, base, w, h - base);
  }
}

const DRAW: Record<SceneId, (c: Ctx, w: number, h: number) => void> = { dawn: drawDawn, sea: drawSea, city: drawCity, forest: drawForest };

/** Zeichnet eine Szene als PNG in der gewünschten Größe */
export async function sceneImage(id: SceneId, w: number, h: number): Promise<Blob> {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const c = cv.getContext('2d')!;
  DRAW[id](c, w, h);
  return await new Promise<Blob>((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('PNG'))), 'image/png'));
}
