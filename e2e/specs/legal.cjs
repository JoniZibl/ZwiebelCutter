const { OUT: S, MEDIA, BASE } = require('../env.cjs');
const { chromium } = require('playwright');
// Rechtliches (Datenschutz, Lizenzen, Impressum) und Schutz vor Datenverlust
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok', m); };
const M = (f) => (MEDIA + 'mc/') + f;
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.addInitScript(() => { if (!sessionStorage.getItem('x')) { localStorage.clear(); indexedDB.deleteDatabase('zwiebelcutter'); localStorage.setItem('zc.intro', '{"welcome":1,"tour":1}'); sessionStorage.setItem('x', '1'); } delete window.showSaveFilePicker; });
  await page.goto(BASE);
  await page.waitForTimeout(2500);

  // Startseite → Datenschutz
  ok(await page.getByTestId('home-legal').isVisible(), 'legal links on home');
  await page.getByTestId('home-legal').getByRole('button', { name: 'Datenschutz' }).click();
  await page.waitForTimeout(400);
  const privacy = await page.locator('[role=dialog], .zc-modal').last().innerText().catch(() => page.innerText('body'));
  ok(/lokal|Gerät/.test(privacy) && /GitHub/.test(privacy), 'privacy text explains local processing and hosting');
  await page.screenshot({ path: S + 'legal_privacy.png' });
  // Lizenzen
  await page.getByTestId('legal-tab-licenses').click();
  await page.getByTestId('licenses-text').waitFor({ timeout: 8000 });
  await page.waitForFunction(() => (document.querySelector('[data-testid=licenses-text]')?.textContent ?? '').length > 5000, null, { timeout: 8000 }).catch(() => {});
  const lic = await page.getByTestId('licenses-text').innerText();
  ok(/react/i.test(lic) && /MIT/.test(lic) && /mediabunny/i.test(lic), 'licenses list bundled packages (' + lic.length + ' chars)');
  ok(/Whisper/.test(lic) && /RNNoise/.test(lic), 'licenses list AI models');
  await page.screenshot({ path: S + 'legal_licenses.png' });
  // Impressum (noch nicht ausgefüllt → Hinweis)
  await page.getByTestId('legal-tab-imprint').click();
  await page.waitForTimeout(200);
  const imp = (await page.getByTestId('imprint').count()) + (await page.getByTestId('imprint-missing').count());
  ok(imp === 1, 'imprint tab shows imprint or fill-in hint');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // Projekt mit Medien → Sicherungsstatus auf der Projektkarte
  await page.getByTestId('home-new-landscape').click();
  await page.getByTestId('home').waitFor({ state: 'detached', timeout: 10000 });
  await page.evaluate(async (files) => {
    const A = await import('/src/state/actions.ts');
    const blobs = await Promise.all(files.map(async (f) => { const r = await fetch('/@fs' + f); const b = await r.blob(); return new File([b], f.split('/').pop(), { type: b.type }); }));
    const items = await A.importFiles(blobs.map((file) => ({ file })));
    A.appendMedia(items.map((m) => m.id));
  }, [M('img_red.png')]);
  await page.waitForTimeout(2500);
  const persistAsked = await page.evaluate(() => localStorage.getItem('zc.persistAsked'));
  ok(persistAsked != null, 'persistent storage requested after first media');
  await page.getByTestId('open-home').click();
  await page.waitForTimeout(1500);
  const before = await page.getByTestId('home-backup').first().innerText();
  ok(/Noch nicht gesichert/.test(before), 'card shows "not backed up": ' + before);
  const dl = page.waitForEvent('download', { timeout: 30000 });
  await page.getByTestId('home-backup').first().click();
  const file = await dl;
  ok(/\.zwiebel$/.test(file.suggestedFilename()), 'backup downloads a .zwiebel package: ' + file.suggestedFilename());
  await page.waitForTimeout(600);
  const after = await page.getByTestId('home-backup').first().innerText();
  ok(/Gesichert/.test(after), 'card shows backed up: ' + after);
  await page.screenshot({ path: S + 'legal_backup.png' });

  // Erinnerung: viele Änderungen ohne Sicherung → Hinweis mit Knopf
  const due = await page.evaluate(async () => {
    const B = await import('/src/project/backup.ts');
    const { getProject } = await import('/src/state/projectStore.ts');
    const id = getProject().id;
    const s = B.backupState(id);
    return [B.backupDue(s), B.backupDue({ ...s, at: Date.now() - 3 * 86400000, mins: 60 })];
  });
  ok(due[0] === false && due[1] === true, 'backup becomes due after days of editing ' + due);
  await browser.close();
})();
