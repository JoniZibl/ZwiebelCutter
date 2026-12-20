const { OUT: S, MEDIA, ROOT, BASE } = require('../env.cjs');
const { chromium, devices } = require('playwright');
const waitEval = async (page, fn, arg, timeout = 60000) => { const t = Date.now(); for (;;) { if (await page.evaluate(fn, arg)) return; if (Date.now() - t > timeout) throw new Error('timeout'); await page.waitForTimeout(250); } };
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok', m); };
const M = (f) => (MEDIA + 'mc/') + f;
async function addMedia(page, files) {
  await page.evaluate(async (files) => {
    const A = await import('/src/state/actions.ts');
    const blobs = await Promise.all(files.map(async (f) => { const r = await fetch('/@fs' + f); const b = await r.blob(); return new File([b], f.split('/').pop(), { type: b.type }); }));
    const items = await A.importFiles(blobs.map((file) => ({ file })));
    A.appendMedia(items.map((m) => m.id));
  }, files);
  await page.waitForTimeout(2500);
}
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.addInitScript(() => { if (!sessionStorage.getItem('x')) { localStorage.clear(); indexedDB.deleteDatabase('zwiebelcutter'); localStorage.setItem('zc.intro', '{"welcome":1,"tour":1}'); sessionStorage.setItem('x', '1'); } delete window.showOpenFilePicker; });
  await page.goto(BASE);
  await page.waitForTimeout(2500);
  ok(await page.getByTestId('home').isVisible(), 'home shows on first start');
  await page.screenshot({ path: S + 'h_first.png' });
  await page.getByTestId('home-new-portrait').click();
  await page.waitForTimeout(120);
  ok((await page.locator('canvas[data-testid=onion-rain]').count()) === 1, 'onion rain plays when opening a project');
  await page.getByTestId('home').waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
  ok(!(await page.getByTestId('home').isVisible().catch(() => false)), 'home closes after choosing format');
  const fmt = await page.evaluate(async () => { const { getProject } = await import('/src/state/projectStore.ts'); const s = getProject().settings; return [s.width, s.height]; });
  ok(fmt[0] === 1080 && fmt[1] === 1920, 'portrait project ' + fmt);
  await addMedia(page, [M('camA.mp4'), M('person.mp4')]);
  const dlg = await page.evaluate(async () => (await import('/src/state/uiStore.ts')).ui().dialog);
  ok(dlg !== 'matchMedia', 'no format question after explicit choice');
  await page.evaluate(async () => { const A = await import('/src/state/actions.ts'); A.renameProject('Urlaub Italien'); });
  await page.waitForTimeout(300);
  // zweites Projekt
  await page.getByTestId('open-home').click();
  await page.waitForTimeout(1200);
  ok(await page.getByTestId('home-continue').isVisible(), 'continue card');
  await page.getByTestId('home-new-landscape').click();
  await page.getByTestId('home').waitFor({ state: 'detached', timeout: 10000 });
  await addMedia(page, [M('img_red.png'), M('camA.mp4')]);
  await page.getByRole('button', { name: 'Beibehalten' }).first().click({ timeout: 1500 }).catch(() => {});
  await page.evaluate(async () => { const A = await import('/src/state/actions.ts'); A.renameProject('Produktvideo'); });
  await page.getByTestId('open-home').click();
  await page.waitForTimeout(1500);
  const cards = await page.getByTestId('home-card').count();
  ok(cards === 1, 'one older project card (' + cards + ')');
  await page.screenshot({ path: S + 'h_home.png' });
  // Paket: bauen und wieder öffnen
  const res = await page.evaluate(async () => {
    const P = await import('/src/project/persistence.ts');
    const K = await import('/src/project/package.ts');
    const list = await P.listProjects();
    const it = list.find((p) => p.name === 'Produktvideo');
    const b = await K.buildPackage(it.id);
    const okOpen = await K.openPackage(b.file);
    const { getProject } = await import('/src/state/projectStore.ts');
    const { mediaSources } = await import('/src/media/registry.ts');
    const p = getProject();
    return { size: b.file.size, missing: b.missing, okOpen, name: p.name, loaded: Object.keys(p.media).filter((id) => mediaSources.has(id)).length, total: Object.keys(p.media).length };
  });
  console.log(JSON.stringify(res));
  ok(res.okOpen && res.loaded === res.total && res.total === 2 && res.name.includes('geteilt'), 'package roundtrip with media');
  // Nach Neuladen sind die Paket-Medien noch da (OPFS)
  await page.reload();
  await page.waitForTimeout(3000);
  const after = await page.evaluate(async () => { const { getProject } = await import('/src/state/projectStore.ts'); const { mediaSources } = await import('/src/media/registry.ts'); const p = getProject(); return { name: p.name, loaded: Object.keys(p.media).filter((id) => mediaSources.has(id)).length }; });
  ok(after.loaded === 2, 'package media survive reload ' + JSON.stringify(after));
  ok(await page.getByTestId('home').isVisible(), 'home on reload');
  await page.waitForTimeout(800);
  await page.screenshot({ path: S + 'h_home2.png' });
  // Löschen mit Rückgängig
  const n0 = await page.getByTestId('home-card').count();
  await page.getByTestId('home-card-menu').first().click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: S + 'h_menu.png' });
  await page.getByTestId('home-delete').click();
  await page.waitForTimeout(300);
  ok((await page.getByTestId('home-card').count()) === n0 - 1, 'card hidden on delete');
  await page.getByTestId('toast-action').click();
  await page.waitForTimeout(300);
  ok((await page.getByTestId('home-card').count()) === n0, 'undo restores card');
  // Enter = weiter
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500); // Zwiebelregen deckt erst zu, dann schließt der Startbildschirm
  ok(!(await page.getByTestId('home').isVisible().catch(() => false)), 'Enter continues');
  // Handy
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const m = await ctx.newPage();
  await m.addInitScript(() => localStorage.setItem('zc.intro', '{"welcome":1,"tour":1}'));
  m.on('pageerror', (e) => console.log('[m pageerror]', e.message));
  await m.goto(BASE);
  await m.waitForTimeout(2500);
  await m.screenshot({ path: S + 'h_phone_first.png' });
  await m.getByTestId('home-new-landscape').tap();
  await m.getByTestId('home').waitFor({ state: 'detached', timeout: 10000 });
  await addMedia(m, [M('camA.mp4')]);
  await m.evaluate(async () => (await import('/src/state/uiStore.ts')).ui().set({ dialog: null }));
  await m.getByTestId('m-open-home').tap();
  await m.waitForTimeout(1500);
  await m.screenshot({ path: S + 'h_phone.png' });
  await browser.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
