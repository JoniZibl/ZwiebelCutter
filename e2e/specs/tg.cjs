const { OUT: S, MEDIA, ROOT, BASE } = require('../env.cjs');
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.addInitScript(() => { localStorage.clear(); localStorage.setItem('zc.ui', JSON.stringify({ homeOnStart: false })); });
  await page.goto(BASE);
  await page.waitForTimeout(1500);
  const ids = await page.evaluate(async () => { const { getTimeline } = await import('/src/state/projectStore.ts'); return getTimeline().tracks.filter((t) => t.kind === 'audio').map((t) => t.id); });
  for (const id of ids) {
    await page.getByTestId('track-' + id).click({ button: 'right' });
    await page.getByRole('button', { name: 'Gruppe 2' }).click();
  }
  await page.getByTestId('track-' + ids[0]).locator('button[title="Stumm"], button[title*="tumm"]').first().click();
  const r = await page.evaluate(async () => { const { getTimeline } = await import('/src/state/projectStore.ts'); return getTimeline().tracks.map((t) => [t.kind, t.group, t.muted]); });
  console.log(JSON.stringify(r));
  await page.screenshot({ path: S + 'tg.png', clip: { x: 0, y: 580, width: 600, height: 380 } });
  await browser.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
