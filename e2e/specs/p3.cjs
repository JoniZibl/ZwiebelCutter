const { OUT: S, MEDIA, ROOT, BASE } = require('../env.cjs');
const { chromium } = require('playwright');
const M = MEDIA;
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const logs = [];
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') logs.push(`[error] ${m.text().slice(0, 300)}`); });
  await page.addInitScript(() => { delete window.showOpenFilePicker; delete window.showSaveFilePicker; localStorage.clear(); localStorage.setItem('zc.ui', JSON.stringify({ homeOnStart: false })); });
  await page.goto(BASE);
  await page.waitForTimeout(1500);
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /Importieren/ }).first().click()]);
  await fc.setFiles([M + 'clip_h264.mp4', M + 'subs.srt']);
  await page.waitForTimeout(2500);
  const tl = page.locator('canvas').last();
  await page.getByText('clip_h264.mp4').first().dragTo(tl, { targetPosition: { x: 2, y: 200 } });
  await page.waitForTimeout(500);
  const viewer = page.locator('canvas').first();
  const vb = await viewer.boundingBox();
  const seek = async (sec) => { await page.evaluate(async (s) => { const { engine } = await import('/src/engine/playbackEngine.ts'); engine.seek(Math.round(s * 30)); }, sec); await page.waitForTimeout(700); };
  // Titel-Tab
  await page.locator('button[title="Titel"]').first().click().catch(async () => { await page.getByTitle(/Titel/).first().click(); });
  await page.waitForTimeout(300);
  await page.screenshot({ path: S + 'p3-panel.png', clip: { x: 0, y: 40, width: 320, height: 600 } });
  await seek(1);
  await page.getByRole('button', { name: /Klassisch/ }).click();
  await page.waitForTimeout(300);
  await seek(0.5);
  await page.screenshot({ path: S + 'p3-a.png', clip: vb });
  await seek(2.5);
  await page.screenshot({ path: S + 'p3-b.png', clip: vb });
  // Stern
  await seek(3);
  await page.getByRole('button', { name: /Stern/ }).click();
  await page.waitForTimeout(300);
  await seek(4);
  await page.screenshot({ path: S + 'p3-c.png', clip: vb });
  await page.screenshot({ path: S + 'p3-full.png' });
  // Titel mit Schreibmaschine
  await seek(6.5);
  await page.locator('div.overflow-y-auto button', { hasText: 'Titel' }).first().click();
  await page.waitForTimeout(300);
  await page.locator('select').filter({ has: page.locator('option[value="typewriter"]') }).first().selectOption('typewriter');
  await page.waitForTimeout(300);
  await seek(6.6);
  await page.screenshot({ path: S + 'p3-d.png', clip: vb });
  // Bild im Bild: Videoclip auf V1 wählen
  await seek(8);
  const state0 = await page.evaluate(async () => {
    const { useProjectStore } = await import('/src/state/projectStore.ts');
    const { ui } = await import('/src/state/uiStore.ts');
    const p = useProjectStore.getState().project; const tl = p.timelines[p.activeTimelineId];
    const v = Object.values(tl.clips).find((c) => c.kind === 'media' && tl.tracks.find((t) => t.id === c.trackId).kind === 'video');
    ui().select([v.id]);
    return v.id;
  });
  await page.waitForTimeout(300);
  await page.locator('button[title="Oben rechts"]').click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: S + 'p3-e.png', clip: vb });
  await page.screenshot({ path: S + 'p3-full2.png' });
  const state = await page.evaluate(async () => {
    const { useProjectStore } = await import('/src/state/projectStore.ts');
    const p = useProjectStore.getState().project; const tl = p.timelines[p.activeTimelineId];
    return { tracks: tl.tracks.map((t) => t.name + (t.subtitle ? '*' : '')), clips: Object.values(tl.clips).map((c) => [c.kind, c.name, c.start, tl.tracks.find((t) => t.id === c.trackId).name]) };
  });
  console.log(JSON.stringify(state));
  // Export
  await page.getByText('Export', { exact: true }).last().click();
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: /Stattdessen/ }).click().catch(()=>{}); await page.waitForTimeout(300);
  const dl = page.waitForEvent('download', { timeout: 180000 }).catch(() => null);
  await page.getByRole('button', { name: /Export starten/ }).click();
  const d = await dl;
  if (d) { await d.saveAs(S + 'p3.mp4'); console.log('saved'); }
  console.log(logs.join('\n'));
  await browser.close();
})();
