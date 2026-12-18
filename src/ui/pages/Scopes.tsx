/**
 * Videoscopes (Histogramm, Waveform, RGB-Parade, Vectorscope) – berechnet aus
 * dem tatsächlich gerenderten Vorschaubild (verkleinert auf 320 px Breite).
 */
import { useEffect, useRef, useState } from 'react';
import { engine } from '../../engine/playbackEngine';
import { playback } from '../../state/playbackStore';
import { useT } from '../../i18n';
import { Select } from '../common/controls';

type Scope = 'histogram' | 'waveform' | 'parade' | 'vector';
const SW = 320,
  SH = 180;

export function Scopes() {
  const t = useT();
  const [scope, setScope] = useState<Scope>('waveform');
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const src = new OffscreenCanvas(SW, SH);
    let pending = false;
    const draw = () => {
      if (pending) return;
      pending = true;
      // synchron im Render-Callback kopieren (WebGL-Puffer ist danach evtl. leer)
      const ok = engine.snapshot(src);
      requestAnimationFrame(() => {
        pending = false;
        if (!ok || !ref.current) return;
        const data = src.getContext('2d')!.getImageData(0, 0, SW, SH).data;
        render(ref.current, data, scope);
      });
    };
    engine.onRendered.add(draw);
    engine.requestRender(playback().frame, true);
    return () => void engine.onRendered.delete(draw);
  }, [scope]);
  return (
    <div className="flex h-full min-h-0 flex-col bg-bg1">
      <div className="flex h-7 shrink-0 items-center gap-2 border-b border-line px-2">
        <span className="text-fg2">{t('scope.title')}</span>
        <Select<Scope>
          value={scope}
          onChange={setScope}
          options={[
            { value: 'waveform', label: t('scope.waveform') },
            { value: 'parade', label: t('scope.parade') },
            { value: 'histogram', label: t('scope.histogram') },
            { value: 'vector', label: t('scope.vectorscope') },
          ]}
        />
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center p-2">
        <canvas ref={ref} width={512} height={256} className="max-h-full max-w-full bg-black" />
      </div>
    </div>
  );
}

function render(c: HTMLCanvasElement, d: Uint8ClampedArray, scope: Scope) {
  const ctx = c.getContext('2d')!;
  const W = c.width,
    H = c.height;
  const img = ctx.createImageData(W, H);
  const o = img.data;
  const acc = new Float32Array(W * H * 3);
  const add = (x: number, y: number, ch: number, v: number) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    acc[(y * W + x) * 3 + ch] += v;
  };
  if (scope === 'histogram') {
    const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
    for (let i = 0; i < d.length; i += 4) {
      hist[0][d[i]]++;
      hist[1][d[i + 1]]++;
      hist[2][d[i + 2]]++;
    }
    let max = 1;
    for (const h of hist) for (let i = 1; i < 255; i++) max = Math.max(max, h[i]);
    for (let ch = 0; ch < 3; ch++)
      for (let x = 0; x < W; x++) {
        const v = hist[ch][Math.floor((x / W) * 256)];
        const hh = Math.min(H, (v / max) * H);
        for (let y = H - Math.round(hh); y < H; y++) add(x, y, ch, 0.6);
      }
  } else if (scope === 'waveform' || scope === 'parade') {
    const parade = scope === 'parade';
    for (let y = 0; y < SH; y++)
      for (let x = 0; x < SW; x++) {
        const i = (y * SW + x) * 4;
        if (parade) {
          for (let ch = 0; ch < 3; ch++) {
            const px = Math.floor((ch * W) / 3 + (x / SW) * (W / 3));
            add(px, H - 1 - Math.floor((d[i + ch] / 255) * (H - 1)), ch, 0.25);
          }
        } else {
          const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
          const px = Math.floor((x / SW) * W);
          const py = H - 1 - Math.floor((l / 255) * (H - 1));
          add(px, py, 0, 0.18);
          add(px, py, 1, 0.25);
          add(px, py, 2, 0.18);
        }
      }
  } else {
    const cx = W / 2,
      cy = H / 2,
      R = H / 2 - 4;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i] / 255,
        g = d[i + 1] / 255,
        b = d[i + 2] / 255;
      const cb = -0.1146 * r - 0.3854 * g + 0.5 * b;
      const cr = 0.5 * r - 0.4542 * g - 0.0458 * b;
      const x = Math.round(cx + cb * 2 * R),
        y = Math.round(cy - cr * 2 * R);
      add(x, y, 0, 0.3 + r * 0.3);
      add(x, y, 1, 0.3 + g * 0.3);
      add(x, y, 2, 0.3 + b * 0.3);
    }
  }
  for (let i = 0, j = 0; i < acc.length; i += 3, j += 4) {
    o[j] = Math.min(255, acc[i] * 255);
    o[j + 1] = Math.min(255, acc[i + 1] * 255);
    o[j + 2] = Math.min(255, acc[i + 2] * 255);
    o[j + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // Raster
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.font = '9px monospace';
  if (scope === 'vector') {
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, H / 2 - 4, 0, Math.PI * 2);
    ctx.moveTo(W / 2 - 6, H / 2);
    ctx.lineTo(W / 2 + 6, H / 2);
    ctx.moveTo(W / 2, H / 2 - 6);
    ctx.lineTo(W / 2, H / 2 + 6);
    ctx.stroke();
  } else if (scope !== 'histogram') {
    for (const v of [0, 25, 50, 75, 100]) {
      const y = H - 1 - (v / 100) * (H - 1);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
      ctx.fillText(String(v), 2, Math.max(9, y - 2));
    }
  }
}
