const { OUT: S, BASE } = require('../env.cjs');
const { chromium } = require('playwright');
// „Fehler melden“: Dialog, Gerätedaten, vorausgefüllte GitHub-Adresse, Angebot nach einem Fehler
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok', m); };
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('x')) { localStorage.clear(); indexedDB.deleteDatabase('zwiebelcutter'); localStorage.setItem('zc.intro', '{"welcome":1,"tour":1}'); sessionStorage.setItem('x', '1'); }
    window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null; };
  });
  await page.goto(BASE);
  await page.waitForTimeout(2500);
  await page.getByTestId('home-new-landscape').click();
  await page.getByTestId('home').waitFor({ state: 'detached', timeout: 10000 });
  await page.waitForTimeout(300);

  // Unerwarteter Fehler → Meldung mit „Melden“
  await page.evaluate(() => setTimeout(() => { throw new Error('Testfehler aus https://example.org/assets/x-1.js'); }, 0));
  await page.waitForTimeout(500);
  const report = page.getByRole('button', { name: 'Melden' });
  ok(await report.isVisible(), 'error toast offers to report');
  await report.click();
  await page.getByTestId('feedback').waitFor({ timeout: 3000 });
  ok(true, 'feedback dialog opens from toast');
  await page.locator('button', { hasText: 'Anzeigen' }).click();
  await page.waitForFunction(() => (document.querySelector('[data-testid=fb-diag-text]')?.textContent ?? '').includes('Codecs'), null, { timeout: 8000 });
  const diag = await page.getByTestId('fb-diag-text').innerText();
  ok(/Version:/.test(diag) && /Browser:/.test(diag) && /Projekt:/.test(diag), 'diagnostics list version, browser, project');
  ok(/Testfehler/.test(diag) && !/example\.org/.test(diag), 'recent error included without address');
  ok(await page.getByTestId('fb-github').isDisabled(), 'send disabled without text');
  await page.getByTestId('fb-title').fill('Export bleibt hängen');
  await page.getByTestId('fb-text').fill('Beim Export auf 80 % passiert nichts mehr.');
  await page.waitForTimeout(300);
  ok(!(await page.getByTestId('fb-github').isDisabled()), 'send enabled with text');
  await page.screenshot({ path: S + 'fb_dialog.png' });
  await page.getByTestId('fb-github').click();
  const url = (await page.evaluate(() => window.__opened))[0] || '';
  const u = new URL(url);
  ok(u.host === 'github.com' && u.pathname.endsWith('/issues/new'), 'opens GitHub new issue: ' + u.pathname);
  ok(u.searchParams.get('title') === 'Export bleibt hängen' && u.searchParams.get('labels') === 'bug', 'title and label prefilled');
  const body = u.searchParams.get('body');
  ok(body.includes('80 %') && body.includes('### Gerät') && body.includes('Version:'), 'body has text and device info');
  // ohne Gerätedaten, als Idee, kopieren
  await page.getByTestId('fb-kind-idea').click();
  await page.getByTestId('fb-diag').uncheck();
  await page.getByTestId('fb-copy').click();
  await page.waitForTimeout(300);
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  ok(clip.startsWith('Export bleibt hängen') && clip.includes('### Idee') && !clip.includes('### Gerät'), 'copy as idea without device info');
  await page.keyboard.press('Escape');
  // Hilfe-Menü
  await page.getByRole('button', { name: 'Hilfe' }).click();
  await page.getByText('Idee vorschlagen …').click();
  ok(await page.getByTestId('feedback').isVisible(), 'help menu opens feedback');
  ok(await page.evaluate(async () => (await import('/src/state/uiStore.ts')).ui().feedbackKind === 'idea'), 'idea preselected');
  await browser.close();
})();
