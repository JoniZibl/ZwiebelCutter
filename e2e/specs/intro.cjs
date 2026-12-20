const { OUT: S, BASE, SLOW } = require('../env.cjs');
const { chromium, devices } = require('playwright');
// Einführung: Willkommen (Sprache, Modus), Beispielprojekt, Rundgang (Desktop + Handy), Wiederholen über Hilfe
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok', m); };
const fresh = () => { if (!sessionStorage.getItem('x')) { localStorage.clear(); indexedDB.deleteDatabase('zwiebelcutter'); sessionStorage.setItem('x', '1'); } };
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript(fresh);
  await page.goto(BASE);
  await page.getByTestId('welcome').waitFor({ timeout: 20000 * SLOW });
  ok(true, 'welcome on first start');
  await page.getByTestId('welcome-lang-en').click();
  ok(await page.getByText('Welcome to ZwiebelCutter').isVisible(), 'language switches to English');
  await page.getByTestId('welcome-lang-de').click();
  await page.getByTestId('welcome-next').click();
  await page.getByTestId('welcome-mode-easy').click();
  ok(await page.evaluate(async () => (await import('/src/state/uiStore.ts')).ui().mode === 'easy'), 'mode choice applied');
  await page.getByTestId('welcome-sample').click();
  await page.getByTestId('tour').waitFor({ timeout: 30000 * SLOW });
  ok(true, 'sample project opens with tour');
  const info = await page.evaluate(async () => {
    const { getTimeline, getProject } = await import('/src/state/projectStore.ts');
    const c = Object.values(getTimeline().clips);
    const imgs = c.filter((x) => x.kind === 'media').sort((a, b) => a.start - b.start).map((x) => x.name);
    return { name: getProject().name, imgs, texts: c.filter((x) => x.kind === 'text').length, kf: c.filter((x) => x.keyframes?.scaleX?.length === 2).length, undo: (await import('/src/state/projectStore.ts')).useProjectStore.getState().past.length };
  });
  ok(info.imgs.join() === 'Morgenrot,Am Meer,Stadt bei Nacht,Waldrand' && info.texts === 3 && info.kf === 4, 'sample: four scenes in order, three titles, camera moves');
  ok(info.undo === 0, 'creating the sample is not an undo step');
  const n = Number((await page.getByTestId('tour-count').textContent()).split('/')[1]);
  ok(n === 8, 'desktop tour has 8 steps');
  await page.screenshot({ path: S + 'intro_tour.png' });
  const r1 = await page.getByTestId('tour-hole').boundingBox();
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(500);
  const r2 = await page.getByTestId('tour-hole').boundingBox();
  ok((await page.getByTestId('tour-count').textContent()).startsWith('2') && r1 && r2 && Math.abs(r1.y - r2.y) > 50, 'arrow key moves to next highlighted area');
  for (let i = 1; i < n; i++) await page.getByTestId('tour-next').click();
  await page.waitForTimeout(300);
  ok((await page.getByTestId('tour').count()) === 0, 'tour ends after last step');
  // Musik kommt im Hintergrund dazu
  await page.waitForFunction(async () => Object.values((await import('/src/state/projectStore.ts')).getTimeline().clips).some((c) => /Sommerlaune/.test(c.name)), null, { timeout: 40000 * SLOW });
  ok(true, 'library music added to sample');
  ok(await page.evaluate(() => localStorage.getItem('zc.intro')) === '{"welcome":1,"tour":1}', 'intro remembered');
  // Neu laden: keine Einführung mehr
  await page.reload();
  await page.waitForTimeout(2500);
  ok((await page.getByTestId('welcome').count()) === 0 && (await page.getByTestId('tour').count()) === 0, 'no intro after reload');
  // Rundgang über Hilfe wiederholen
  if (await page.getByTestId('home').count()) await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Hilfe' }).click();
  await page.getByText('Rundgang durch den Editor').click();
  await page.getByTestId('tour').waitFor({ timeout: 3000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  ok((await page.getByTestId('tour').count()) === 0, 'tour from help menu, Esc ends it');
  ok(errs.length === 0, 'no page errors ' + errs.join(' | '));

  // Handy: Überspringen bzw. eigenes Video → Rundgang mit 4 Schritten
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const m = await ctx.newPage();
  await m.addInitScript(fresh);
  await m.goto(BASE);
  await m.getByTestId('welcome').waitFor({ timeout: 20000 * SLOW });
  await m.getByTestId('welcome-next').click();
  await m.getByTestId('welcome-mode-easy').click();
  await m.getByTestId('welcome-own').click();
  await m.getByTestId('home-new-portrait').click();
  await m.getByTestId('tour').waitFor({ timeout: 10000 * SLOW });
  ok((await m.getByTestId('tour-count').textContent()).trim().endsWith('4'), 'mobile tour after own project, 4 steps');
  await m.screenshot({ path: S + 'intro_mobile.png' });
  await m.getByTestId('tour-skip').click();
  ok((await m.getByTestId('tour').count()) === 0, 'mobile tour can be ended');
  await ctx.close();

  // Bestehende Nutzer (gespeicherte Oberfläche) sehen keine Einführung
  const p3 = await browser.newPage();
  await p3.addInitScript(() => { localStorage.clear(); localStorage.setItem('zc.ui', JSON.stringify({ homeOnStart: false })); });
  await p3.goto(BASE);
  await p3.waitForTimeout(3000);
  ok((await p3.getByTestId('welcome').count()) === 0 && (await p3.getByTestId('tour').count()) === 0, 'existing users are not interrupted');
  await browser.close();
})();
