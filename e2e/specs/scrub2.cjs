const { OUT: S, MEDIA, ROOT, BASE } = require('../env.cjs');
const { chromium, devices } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => { errs.push(e.message); console.log('[pageerror]', e.message); });
  await page.addInitScript(() => { localStorage.clear(); localStorage.setItem('zc.ui', JSON.stringify({ homeOnStart: false, autoFullscreen: false })); });
  await page.goto(BASE);
  await page.waitForTimeout(2500);
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: i })) });
  const drag = async (from, to, steps = 12, holdMs = 0, shot) => { await touch('touchStart', [from]); if (holdMs) await page.waitForTimeout(holdMs); for (let i = 1; i <= steps; i++) { await touch('touchMove', [[from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps]]); await page.waitForTimeout(16); } if (shot) await page.screenshot({ path: S + shot }); await touch('touchEnd', []); await page.waitForTimeout(150); };
  const tap = async (p) => { await touch('touchStart', [p]); await page.waitForTimeout(60); await touch('touchEnd', []); await page.waitForTimeout(250); };
  const ok = (c, m) => { console.log((c ? 'OK  ' : 'FAIL') + ' ' + m); if (!c) process.exitCode = 1; };
  await page.getByTestId('m-tool-mixer').tap();
  await page.waitForTimeout(900);
  const ranges = page.locator('[data-testid="m-sheet"] input.zc-range');
  console.log('ranges', await ranges.count());
  const vol = page.locator('[data-testid="m-sheet"] input.zc-range.zc-vert').first();
  const vb = await vol.boundingBox();
  const v0 = await vol.inputValue();
  await tap([vb.x + vb.width / 2, vb.y + 10]);
  ok((await vol.inputValue()) === v0, `fader tap does not jump (${v0})`);
  await drag([vb.x + vb.width / 2, vb.y + vb.height / 2], [vb.x + vb.width / 2, vb.y + vb.height / 2 - 50], 10, 0, 'scrub_fader.png');
  const v1 = await vol.inputValue();
  ok(parseFloat(v1) > parseFloat(v0), `fader drag up raises ${v0} -> ${v1}`);
  const trackVol = await page.evaluate(async () => { const { useProjectStore } = await import('/src/state/projectStore.ts'); const p = useProjectStore.getState().project; const tl = p.timelines[p.activeTimelineId]; return tl.tracks.map((t) => t.volume); });
  console.log('     track volumes', JSON.stringify(trackVol));
  const pan = page.locator('[data-testid="m-sheet"] input.zc-range:not(.zc-vert)').first();
  if (await pan.count()) {
    const pb = await pan.boundingBox(); const p0 = await pan.inputValue();
    await drag([pb.x + pb.width / 2, pb.y + pb.height / 2], [pb.x + pb.width / 2 + 40, pb.y + pb.height / 2], 10, 300);
    ok((await pan.inputValue()) !== p0, `pan hold+drag ${p0} -> ${await pan.inputValue()}`);
  }
  ok(errs.length === 0, 'no page errors');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
