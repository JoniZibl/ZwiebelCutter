const { OUT: S, MEDIA, ROOT, BASE } = require('../env.cjs');
const { chromium, devices } = require('playwright');
const waitEval = async (page, fn, arg, timeout = 60000) => { const t = Date.now(); for (;;) { if (await page.evaluate(fn, arg)) return; if (Date.now() - t > timeout) throw new Error('timeout'); await page.waitForTimeout(300); } };
const st = (page) => page.evaluate(async () => { const { useProjectStore } = await import('/src/state/projectStore.ts'); const { ui } = await import('/src/state/uiStore.ts'); const p = useProjectStore.getState().project; const tl = p.timelines[p.activeTimelineId]; return { zoom: +ui().zoom.toFixed(3), sel: ui().selection.length, sheet: ui().mobileSheet, focus: ui().focusSection, clips: Object.values(tl.clips).filter(c=>tl.tracks.find(t=>t.id===c.trackId).kind==='video').map((c) => [c.name, c.start, c.duration]) }; });
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.addInitScript(() => { delete window.showOpenFilePicker; localStorage.clear(); localStorage.setItem('zc.ui', JSON.stringify({ homeOnStart: false, autoFullscreen: false })); });
  await page.goto(BASE);
  await page.waitForTimeout(2000);
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: i })) });
  const drag = async (from, to, steps = 10, holdMs = 0) => { await touch('touchStart', [from]); if (holdMs) await page.waitForTimeout(holdMs); for (let i = 1; i <= steps; i++) { await touch('touchMove', [[from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps]]); await page.waitForTimeout(16); } await touch('touchEnd', []); };
  await page.getByTestId('m-tool-media').tap();
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('m-sheet').getByRole('button', { name: /Importieren/ }).first().tap()]);
  await fc.setFiles(['img_red.png', 'img_green.png', 'img_blue.png'].map((f) => MEDIA + 'mc/' + f));
  await waitEval(page, async () => { const { useProjectStore } = await import('/src/state/projectStore.ts'); return Object.values(useProjectStore.getState().project.media).filter((m) => m.status === 'ok').length === 3; });
  for (const n of ['img_red.png', 'img_green.png', 'img_blue.png']) await page.getByText(n).first().tap();
  await page.getByTestId('m-media-insert').tap();
  await page.waitForTimeout(600);
  const box = await page.locator('canvas.touch-none').boundingBox();
  console.log('canvas', JSON.stringify(box));
  console.log('start', JSON.stringify(await st(page)));
  // V1-Zeile finden: Clips liegen auf V1 – y aus Layout
  const v1y = await page.evaluate(() => { const el = [...document.querySelectorAll('[data-testid^="track-"]')].find((e) => e.textContent.includes('V1')); const r = el.getBoundingClientRect(); return r.top + r.height / 2; });
  // zoom fit-ish: pinch out
  const cx = box.x + box.width / 2;
  await touch('touchStart', [[cx - 40, v1y], [cx + 40, v1y]]);
  for (let i = 1; i <= 8; i++) { await touch('touchMove', [[cx - 40 + i * -8, v1y], [cx + 40 + i * 8, v1y]]); await page.waitForTimeout(16); }
  await touch('touchEnd', []);
  console.log('after pinch', JSON.stringify(await st(page)));
  // Antippen erster Clip (nahe linkem Rand)
  await page.evaluate(async () => { const { ui } = await import('/src/state/uiStore.ts'); ui().set({ zoom: 2 }); });
  await page.waitForTimeout(200);
  await touch('touchStart', [[box.x + 40, v1y]]); await touch('touchEnd', []);
  await page.waitForTimeout(200);
  console.log('after tap', JSON.stringify(await st(page)));
  await page.screenshot({ path: S + 'm_sel.png' });
  // Langes Drücken auf zweitem Clip und verschieben nach rechts
  const x2 = box.x + (150 + 75) * 2 / 2; // frame 225 * zoom2 /k? approx
  await drag([box.x + 330, v1y], [box.x + 330 + 120, v1y], 10, 500);
  await page.waitForTimeout(300);
  console.log('after hold-move', JSON.stringify(await st(page)));
  // Wischen
  const sx0 = await page.evaluate(() => 0);
  await drag([box.x + 300, v1y + 60], [box.x + 100, v1y + 60], 8);
  await page.waitForTimeout(800);
  await page.screenshot({ path: S + 'm_swipe.png' });
  // Tempo-Werkzeug
  await page.evaluate(async () => { const { ui } = await import('/src/state/uiStore.ts'); const { useProjectStore } = await import('/src/state/projectStore.ts'); const p = useProjectStore.getState().project; ui().select([Object.keys(p.timelines[p.activeTimelineId].clips)[0]]); });
  await page.waitForTimeout(300);
  await page.screenshot({ path: S + 'm_cliptools.png' });
  await page.getByTestId('m-tool-speed').tap();
  await page.waitForTimeout(800);
  console.log('speed', JSON.stringify(await st(page)));
  await page.screenshot({ path: S + 'm_speed.png' });
  await page.setViewportSize({ width: 915, height: 412 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: S + 'm_land.png' });
  await browser.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
