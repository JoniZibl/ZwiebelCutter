const { OUT: S, MEDIA, BASE } = require('../env.cjs');
const { chromium } = require('playwright');
// Vorschau als eigenes Fenster: öffnen, Bild, Tasten, zurückholen, Fenster schließen
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok', m); };
const M = (f) => (MEDIA + 'mc/') + f;
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 } });
  const page = await ctx.newPage();
  const errs = (p, tag) => p.on('pageerror', (e) => console.log('[pageerror]', tag, e.message));
  errs(page, 'main');
  await page.addInitScript(() => { if (!sessionStorage.getItem('x')) { localStorage.clear(); indexedDB.deleteDatabase('zwiebelcutter'); localStorage.setItem('zc.intro', '{"welcome":1,"tour":1}'); sessionStorage.setItem('x', '1'); } });
  await page.goto(BASE);
  await page.waitForTimeout(2500);
  await page.getByTestId('home-new-landscape').click();
  await page.getByTestId('home').waitFor({ state: 'detached', timeout: 10000 });
  await page.evaluate(async (files) => {
    const A = await import('/src/state/actions.ts');
    const blobs = await Promise.all(files.map(async (f) => { const r = await fetch('/@fs' + f); const b = await r.blob(); return new File([b], f.split('/').pop(), { type: b.type }); }));
    const items = await A.importFiles(blobs.map((file) => ({ file })));
    A.appendMedia(items.map((m) => m.id));
  }, [M('camA.mp4')]);
  await page.waitForTimeout(3000);
  await page.getByRole('button', { name: 'Beibehalten' }).first().click({ timeout: 1500 }).catch(() => {});
  await page.evaluate(async () => (await import('/src/engine/playbackEngine.ts')).engine.seek(45));
  await page.waitForTimeout(500);

  const lit = () => page.evaluate(async () => {
    const { engine } = await import('/src/engine/playbackEngine.ts');
    const c = document.createElement('canvas'); c.width = 64; c.height = 36;
    if (!(await engine.grab(c))) return -1;
    const d = c.getContext('2d').getImageData(0, 0, 64, 36).data; let s = 0;
    for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2];
    return s / (d.length / 4) / 3;
  });

  // Öffnen über den Knopf in der Vorschauleiste
  const btn = page.locator('button[title^="Vorschau als eigenes Fenster"]');
  ok((await btn.count()) === 1, 'popout button in viewer bar');
  const [pop] = await Promise.all([ctx.waitForEvent('page'), btn.click()]);
  errs(pop, 'popup');
  await pop.waitForSelector('[data-testid=pw-canvas]', { timeout: 5000 });
  await pop.setViewportSize({ width: 960, height: 600 });
  await page.waitForTimeout(800);
  ok(await page.getByTestId('pw-placeholder').isVisible(), 'main window shows placeholder');
  ok(await pop.evaluate(() => document.querySelectorAll('style, link[rel=stylesheet]').length > 0), 'styles copied into window');
  const l1 = await lit();
  ok(l1 > 5, 'picture rendered into the new window (brightness ' + l1.toFixed(1) + ')');
  const cw = await pop.evaluate(() => { const c = document.querySelector('[data-testid=pw-canvas]'); return [c.width, c.height, Math.round(c.getBoundingClientRect().width)]; });
  ok(cw[0] > 0 && cw[2] > 400, 'canvas sized in window ' + cw);
  await pop.screenshot({ path: S + 'pw_window.png' });
  await page.screenshot({ path: S + 'pw_main.png' });

  // Tasten im Fenster steuern die Wiedergabe
  const f0 = await page.evaluate(async () => (await import('/src/state/playbackStore.ts')).playback().frame);
  await pop.keyboard.press('ArrowRight');
  await page.waitForTimeout(200);
  const f1 = await page.evaluate(async () => (await import('/src/state/playbackStore.ts')).playback().frame);
  ok(f1 === f0 + 1, `arrow key in window steps a frame (${f0} → ${f1})`);
  await pop.getByTestId('pw-play').click();
  await page.waitForTimeout(1200);
  const st = await page.evaluate(async () => (await import('/src/state/playbackStore.ts')).playback());
  ok(st.playing && st.frame > f1 + 10, 'play button in window plays (frame ' + st.frame + ')');
  await pop.keyboard.press('Space');
  await page.waitForTimeout(300);
  ok(!(await page.evaluate(async () => (await import('/src/state/playbackStore.ts')).playback().playing)), 'space in window pauses');

  // Zurückholen
  await pop.getByTestId('pw-back').click();
  await page.waitForTimeout(800);
  ok(pop.isClosed(), 'window closed by "back" button');
  ok((await page.getByTestId('pw-placeholder').count()) === 0, 'placeholder gone');
  const l2 = await lit();
  ok(l2 > 5, 'picture back in main viewer (' + l2.toFixed(1) + ')');

  // Per Tastenkürzel öffnen und das Fenster einfach schließen
  await page.locator('body').click({ position: { x: 5, y: 400 } }).catch(() => {});
  const [pop2] = await Promise.all([ctx.waitForEvent('page'), page.keyboard.press('Shift+F')]);
  await pop2.waitForSelector('[data-testid=pw-canvas]', { timeout: 5000 });
  ok(await page.evaluate(async () => (await import('/src/state/uiStore.ts')).ui().previewWindow), 'Shift+F opens the window');
  await pop2.close();
  await page.waitForTimeout(1500);
  ok(!(await page.evaluate(async () => (await import('/src/state/uiStore.ts')).ui().previewWindow)), 'closing the window returns the preview');
  const l3 = await lit();
  ok(l3 > 5, 'picture back after closing window (' + l3.toFixed(1) + ')');
  await page.screenshot({ path: S + 'pw_back.png' });
  await browser.close();
})();
