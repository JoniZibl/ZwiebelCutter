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
  await page.getByTestId('m-tool-text').tap();
  await page.waitForTimeout(500);
  await page.getByTestId('m-tool-transform').tap();
  await page.waitForTimeout(900);
  const clipProp = (p) => page.evaluate(async (p) => { const { useProjectStore } = await import('/src/state/projectStore.ts'); const pr = useProjectStore.getState().project; const tl = pr.timelines[pr.activeTimelineId]; return Object.values(tl.clips)[0].props[p] ?? Object.values(tl.clips)[0][p]; }, p);
  const undoLen = () => page.evaluate(async () => { const { useProjectStore } = await import('/src/state/projectStore.ts'); const s = useProjectStore.getState(); return (s.past ?? s.undoStack ?? []).length; });
  const sc = page.locator('[data-zc-scrub]').first();
  await sc.scrollIntoViewIfNeeded();
  const label = await page.evaluate(() => document.querySelector('[data-zc-scrub]').closest('[data-zc-row]')?.querySelector('[data-zc-label]')?.textContent);
  let b = await sc.boundingBox();
  const c = [b.x + b.width / 2, b.y + b.height / 2];
  const txt = () => sc.textContent();
  const t0 = await txt(); const u0 = await undoLen();
  console.log('field', label, t0, 'undo', u0);
  // 1) halten + ziehen
  await drag(c, [c[0] + 100, c[1]], 12, 320, 'scrub_drag.png');
  const t1 = await txt(); const u1 = await undoLen();
  ok(t1 !== t0, `hold+drag changes value ${t0} -> ${t1}`);
  ok(u1 === u0 + 1, `one undo step (${u0} -> ${u1})`);
  // 2) direkt seitlich ziehen
  await drag(c, [c[0] - 60, c[1]], 10);
  const t2 = await txt();
  ok(t2 !== t1, `quick horizontal drag changes ${t1} -> ${t2}`);
  // 3) Fein-Modus: gleiche Strecke, Finger 140px nach oben gewandert
  const before = parseFloat(t2.replace(',', '.'));
  await touch('touchStart', [c]); await page.waitForTimeout(320);
  for (let i = 1; i <= 8; i++) { await touch('touchMove', [[c[0], c[1] - i * 18]]); await page.waitForTimeout(16); }
  for (let i = 1; i <= 10; i++) { await touch('touchMove', [[c[0] + i * 10, c[1] - 144]]); await page.waitForTimeout(16); }
  await touch('touchEnd', []); await page.waitForTimeout(150);
  const fineD = parseFloat((await txt()).replace(',', '.')) - before;
  const coarseD = parseFloat(t1.replace(',', '.')) - parseFloat(t0.replace(',', '.'));
  ok(fineD > 0 && fineD < coarseD * 0.5, `fine mode smaller: fine ${fineD.toFixed(2)} vs normal ${coarseD.toFixed(2)}`);
  // 4) senkrecht wischen = scrollen, kein Wert
  const t3 = await txt();
  const scrollBefore = await page.evaluate(() => { const el = document.querySelector('[data-zc-scrub]'); let p = el.parentElement; while (p && !(p.scrollHeight > p.clientHeight + 4 && getComputedStyle(p).overflowY !== 'visible')) p = p.parentElement; window.__sp = p; return p ? p.scrollTop : -1; });
  await drag([c[0], c[1]], [c[0] + 3, c[1] - 120], 10);
  await page.waitForTimeout(400);
  const scrollAfter = await page.evaluate(() => (window.__sp ? window.__sp.scrollTop : -1));
  ok((await txt()) === t3, `vertical swipe keeps value (${t3})`);
  console.log('     scroll', scrollBefore, '->', scrollAfter);
  // 5) Antippen → Zahlenfeld
  await sc.scrollIntoViewIfNeeded(); b = await sc.boundingBox();
  await tap([b.x + b.width / 2, b.y + b.height / 2]);
  ok(await page.getByTestId('numpad').isVisible(), 'tap opens ZwiebelCutter numpad');
  ok((await page.evaluate(() => document.activeElement?.tagName)) !== 'INPUT', 'no system keyboard (no input focused)');
  await page.screenshot({ path: S + 'numpad.png' });
  for (const k of ['1', '2', '5']) await page.getByTestId('np-' + k).tap();
  await page.getByTestId('np-ok').tap();
  await page.waitForTimeout(250);
  ok(!(await page.getByTestId('numpad').isVisible()), 'numpad closed');
  ok((await txt()).startsWith('125'), `value typed = ${await txt()}`);
  // Nudge
  await tap([b.x + b.width / 2, b.y + b.height / 2]);
  await page.getByTestId('np-nudge10').tap(); await page.getByTestId('np-ok').tap(); await page.waitForTimeout(200);
  console.log('     after +10 nudge', await txt());
  // 6) Range-Regler im Sheet
  const rg = page.locator('[data-testid="m-sheet"] input.zc-range').first();
  if (await rg.count()) {
    await rg.scrollIntoViewIfNeeded();
    const rb = await rg.boundingBox();
    const v0 = await rg.inputValue();
    await tap([rb.x + rb.width * 0.9, rb.y + rb.height / 2]);
    ok((await rg.inputValue()) === v0, `slider tap does not jump (${v0})`);
    await drag([rb.x + rb.width * 0.3, rb.y + rb.height / 2], [rb.x + rb.width * 0.3 + 60, rb.y + rb.height / 2], 10, 300, 'scrub_slider.png');
    ok((await rg.inputValue()) !== v0, `slider hold+drag ${v0} -> ${await rg.inputValue()}`);
  } else console.log('     (kein Range-Regler im Sheet)');
  ok(errs.length === 0, 'no page errors');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
