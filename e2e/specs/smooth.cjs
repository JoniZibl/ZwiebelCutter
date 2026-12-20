const { OUT: S, MEDIA, ROOT, BASE } = require('../env.cjs');
const { chromium } = require('playwright');
const waitEval = async (page, fn, arg, timeout = 60000) => { const t = Date.now(); for (;;) { if (await page.evaluate(fn, arg)) return; if (Date.now() - t > timeout) throw new Error('timeout'); await page.waitForTimeout(300); } };
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok', m); };
(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.addInitScript(() => {
    delete window.showOpenFilePicker; localStorage.clear(); localStorage.setItem('zc.ui', JSON.stringify({ homeOnStart: false, mode: 'pro', uiSize: 'auto' }));
    window.__grains = 0; const o = AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start = function (...a) { if (this.buffer && this.buffer.duration < 0.2) window.__grains++; return o.apply(this, a); };
  });
  await page.goto(BASE);
  await page.waitForTimeout(2500);
  await page.evaluate(async (files) => {
    const A = await import('/src/state/actions.ts');
    const blobs = await Promise.all(files.map(async (f) => { const r = await fetch('/@fs' + f); const b = await r.blob(); return new File([b], f.split('/').pop(), { type: b.type }); }));
    const items = await A.importFiles(blobs.map((file) => ({ file })));
    window.__ids = items.map((m) => m.id);
  }, ['camA.mp4', 'person.mp4'].map((f) => (MEDIA + 'mc/') + f));
  await waitEval(page, async () => { const { useProjectStore } = await import('/src/state/projectStore.ts'); return Object.values(useProjectStore.getState().project.media).filter((m) => m.status === 'ok').length === 2; });
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Beibehalten' }).first().click({ timeout: 4000 }).catch(() => {});
  await page.evaluate(async () => { const A = await import('/src/state/actions.ts'); A.appendMedia(window.__ids); });
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Beibehalten' }).first().click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(500);
  const box = await page.evaluate(async () => { const m = await import('/src/ui/timeline/timelineView.ts'); const r = m.activeTimelineView.canvas.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; });
  console.log('box', JSON.stringify(box));
  const view = () => page.evaluate(async () => { const m = await import('/src/ui/timeline/timelineView.ts'); const v = m.activeTimelineView; return { zoom: v.zoom, sx: v.scrollX, k: v.k }; });
  console.log('hit', await page.evaluate(([x,y]) => { const e = document.elementFromPoint(x,y); return e.tagName + ' ' + e.className.toString().slice(0,80) + ' ' + (e.getAttribute('data-testid')||''); }, [box.x + box.width*0.6, box.y+80]));
  const v0 = await view();
  const mx = box.x + box.width * 0.6, my = box.y + 80;
  await page.mouse.move(mx, my);
  const frameUnder = async () => page.evaluate(async ([x]) => { const m = await import('/src/ui/timeline/timelineView.ts'); const v = m.activeTimelineView; const r = v.canvas.getBoundingClientRect(); return v.xToFrame((x - r.left) / v.k); }, [mx]);
  const f0 = await frameUnder();
  await page.keyboard.down('Control'); await page.mouse.wheel(0, -100); await page.keyboard.up('Control');
  await page.waitForTimeout(20);
  const mid = await view();
  await page.waitForTimeout(600);
  const v1 = await view();
  const f1 = await frameUnder();
  console.log(JSON.stringify({ v0, mid, v1, f0, f1 }));
  ok(v1.zoom > v0.zoom * 1.2, 'wheel zoom increases zoom');
  ok(mid.zoom < v1.zoom * 0.999, 'zoom glides (intermediate value)');
  ok(Math.abs(f1 - f0) < 1.5, 'anchor frame stays under cursor');
  // notched scroll glides
  const s0 = (await view()).sx;
  await page.mouse.wheel(0, 100);
  await page.waitForTimeout(10);
  const s1 = (await view()).sx;
  await page.waitForTimeout(600);
  const s2 = (await view()).sx;
  console.log({ s0, s1, s2 });
  ok(s2 - s0 > 90 && s1 < s2, 'wheel scroll glides to +100');
  // fit
  await page.keyboard.press('Shift+Z');
  await page.waitForTimeout(800);
  const vf = await view();
  ok(vf.sx === 0 && vf.zoom < v1.zoom, 'fit glides to whole timeline');
  // scrub audio: drag in ruler
  const g0 = await page.evaluate(() => window.__grains);
  await page.mouse.move(box.x + 100, box.y + 10);
  await page.mouse.down();
  for (let i = 0; i < 12; i++) { await page.mouse.move(box.x + 100 + i * 25, box.y + 10); await page.waitForTimeout(70); }
  await page.mouse.up();
  await page.waitForTimeout(500);
  const g1 = await page.evaluate(() => window.__grains);
  console.log('grains', g0, g1);
  ok(g1 - g0 >= 3, 'scrubbing plays short audio grains');
  // playhead frameF
  await page.evaluate(async () => { const { engine } = await import('/src/engine/playbackEngine.ts'); engine.seek(0); engine.togglePlay(); });
  await page.waitForTimeout(800);
  const ph = await page.evaluate(async () => { const { engine } = await import('/src/engine/playbackEngine.ts'); const { playback } = await import('/src/state/playbackStore.ts'); const r = { f: engine.frameF, pf: playback().frame }; engine.pause(); return r; });
  console.log(JSON.stringify(ph));
  ok(ph.f > 0 && Math.abs(ph.f - ph.pf) < 2 && ph.f !== Math.floor(ph.f), 'fractional playhead frame during playback');
  await page.screenshot({ path: S + 'sm.png' });
  await browser.close();
})();
