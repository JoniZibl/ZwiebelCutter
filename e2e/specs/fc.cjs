const { OUT: S, MEDIA, ROOT, BASE } = require('../env.cjs');
const { chromium } = require('playwright');
const Z = (MEDIA + 'mc/');
const waitEval = async (page, fn, arg, timeout = 120000) => { const t = Date.now(); for (;;) { if (await page.evaluate(fn, arg)) return; if (Date.now() - t > timeout) throw new Error('timeout'); await page.waitForTimeout(300); } };
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  page.on('console', (m) => m.type() === 'warning' || m.type() === 'error' ? console.log('[console]', m.text().slice(0, 200)) : 0);
  await page.addInitScript(() => { delete window.showOpenFilePicker; localStorage.clear(); localStorage.setItem('zc.ui', JSON.stringify({ homeOnStart: false })); });
  await page.goto(BASE);
  await page.waitForTimeout(1500);
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /Importieren/ }).first().click()]);
  const files = [Z + 'camA.mp4', Z + 'person.mp4', MEDIA + 'mc/img_red.png', MEDIA + 'mc/img_blue.png', MEDIA + 'mc/music.wav'];
  await fc.setFiles(files);
  await waitEval(page, async (n) => { const { useProjectStore } = await import('/src/state/projectStore.ts'); return Object.values(useProjectStore.getState().project.media).filter((m) => m.status === 'ok').length === n; }, files.length);
  await page.waitForTimeout(800);
  const keep = page.getByText('Beibehalten'); if (await keep.count()) await keep.first().click().catch(() => {});
  await page.screenshot({ path: S + 'fc_stage.png' });
  await page.getByTestId('stage-firstcut').click();
  await page.waitForSelector('[data-testid=firstcut-dialog]'); await page.waitForTimeout(500);
  await page.screenshot({ path: S + 'fc_dialog.png' });
  console.log('music sel:', await page.getByTestId('firstcut-music').inputValue());
  const t0 = Date.now();
  await page.getByTestId('firstcut-go').click();
  await page.waitForTimeout(700);
  await page.screenshot({ path: S + 'fc_progress.png' });
  await page.waitForSelector('[data-testid=firstcut-dialog]', { state: 'detached', timeout: 120000 });
  console.log('took', Date.now() - t0, 'ms');
  await page.waitForTimeout(900);
  const r = await page.evaluate(async () => {
    const { useProjectStore } = await import('/src/state/projectStore.ts');
    const p = useProjectStore.getState().project; const tl = p.timelines[p.activeTimelineId];
    const tr = Object.fromEntries(tl.tracks.map((t) => [t.id, t.kind + t.index]));
    return Object.values(tl.clips).sort((a, b) => a.start - b.start).map((c) => [p.media[c.mediaId]?.name, tl.tracks.find(t=>t.id===c.trackId).kind, c.start, c.duration, +(c.sourceIn ?? 0).toFixed(2), c.fadeOut]);
  });
  console.log(JSON.stringify(r));
  await page.screenshot({ path: S + 'fc_done.png' });
  // Undo via toast
  await page.getByRole('button', { name: 'Rückgängig' }).first().click();
  await page.waitForTimeout(300);
  console.log('after undo clips:', await page.evaluate(async () => { const { useProjectStore } = await import('/src/state/projectStore.ts'); const p = useProjectStore.getState().project; return Object.keys(p.timelines[p.activeTimelineId].clips).length; }));
  // zweiter Lauf ohne Musik, ruhig, 15 s (Analyse aus Cache)
  await page.getByTestId('firstcut-open').click();
  await page.getByTestId('firstcut-music').selectOption('');
  await page.locator('[data-testid=firstcut-length] [data-value="15"]').click();
  await page.locator('[data-testid=firstcut-pace] [data-value="calm"]').click();
  const t1 = Date.now();
  await page.getByTestId('firstcut-go').click();
  await page.waitForSelector('[data-testid=firstcut-dialog]', { state: 'detached', timeout: 60000 });
  console.log('took2', Date.now() - t1);
  console.log(JSON.stringify(await page.evaluate(async () => {
    const { useProjectStore } = await import('/src/state/projectStore.ts');
    const p = useProjectStore.getState().project; const tl = p.timelines[p.activeTimelineId];
    return Object.values(tl.clips).sort((a, b) => a.start - b.start).map((c) => [p.media[c.mediaId]?.name, tl.tracks.find(t=>t.id===c.trackId).kind, c.start, c.duration, +(c.sourceIn ?? 0).toFixed(2)]);
  })));
  await browser.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
