const { OUT: S, MEDIA, ROOT, BASE } = require('../env.cjs');
const { chromium } = require('playwright');
const waitEval = async (page, fn, arg, timeout = 60000) => { const t = Date.now(); for (;;) { if (await page.evaluate(fn, arg)) return; if (Date.now() - t > timeout) throw new Error('timeout'); await page.waitForTimeout(300); } };
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[console]', m.text().slice(0, 300)); });
  await page.addInitScript(() => { delete window.showOpenFilePicker; delete window.showSaveFilePicker; localStorage.clear(); localStorage.setItem('zc.ui', JSON.stringify({ homeOnStart: false })); });
  await page.goto(BASE);
  await page.waitForTimeout(1500);
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /Importieren/ }).first().click()]);
  await fc.setFiles([MEDIA + 'mc/camA.mp4', MEDIA + 'mc/camB.mp4']);
  await waitEval(page, async () => { const { useProjectStore } = await import('/src/state/projectStore.ts'); const m = Object.values(useProjectStore.getState().project.media); return m.length === 2 && m.every((x) => x.status === 'ok'); });
  // Kontextmenü im Medienpool: beide auswählen
  const ids = await page.evaluate(async () => { const { useProjectStore } = await import('/src/state/projectStore.ts'); return Object.values(useProjectStore.getState().project.media).sort((a, b) => a.name.localeCompare(b.name)).map((m) => m.id); });
  await page.evaluate(async (ids) => { const { ui } = await import('/src/state/uiStore.ts'); ui().set({ dialog: 'multicam', mcMedia: ids }); }, ids);
  await page.waitForTimeout(400);
  await page.screenshot({ path: S + 'mc-dialog.png' });
  const t0 = Date.now();
  await page.getByRole('button', { name: /Mehrkamera-Clip erstellen|Erstellen/ }).last().click();
  await waitEval(page, async () => { const { useProjectStore } = await import('/src/state/projectStore.ts'); return Object.values(useProjectStore.getState().project.timelines).some((t) => t.multicam); }, null, 60000);
  console.log('erstellt nach', Date.now() - t0, 'ms');
  const info = await page.evaluate(async () => {
    const { useProjectStore } = await import('/src/state/projectStore.ts');
    const p = useProjectStore.getState().project; const fps = p.settings.fps;
    const mc = Object.values(p.timelines).find((t) => t.multicam);
    const starts = mc.multicam.angles.map((a) => { const c = Object.values(mc.clips).find((c) => c.trackId === a.video); return [a.name, c.start / fps, p.media[c.mediaId].name]; });
    const main = p.timelines[p.activeTimelineId];
    return { starts, main: Object.values(main.clips).map((c) => [c.kind, c.start, c.duration, c.angle, c.audioAngle]) };
  });
  console.log(JSON.stringify(info));
  await page.waitForTimeout(800);
  // Rasteransicht
  await page.evaluate(async () => { const { engine } = await import('/src/engine/playbackEngine.ts'); engine.seek(120); });
  await page.waitForTimeout(800);
  const px = async (x, y) => page.evaluate(async ([x, y]) => { const { engine } = await import('/src/engine/playbackEngine.ts'); const c = document.createElement('canvas'); c.width = 320; c.height = 180; await engine.grab(c); return Array.from(c.getContext('2d').getImageData(x, y, 1, 1).data.slice(0, 3)); }, [x, y]);
  console.log('normal mitte', await px(160, 90));
  console.log('toggle sichtbar', await page.getByTestId('mc-toggle').count());
  console.log('ansicht an?', await page.evaluate(async () => (await import('/src/state/uiStore.ts')).ui().multicamView));
  console.log('raster links', await px(80, 90), 'mitte', await px(160,90), 'rechts', await px(240, 90), 'oben', await px(80, 10));
  await page.screenshot({ path: S + 'mc-grid.png' });
  // Klick auf Winkel 2 schneidet
  await page.locator('[data-testid="mc-overlay"] [data-angle="1"]').click();
  await page.waitForTimeout(300);
  await page.evaluate(async () => { const { engine } = await import('/src/engine/playbackEngine.ts'); engine.seek(200); });
  await page.keyboard.press('1');
  await page.waitForTimeout(300);
  const cuts = await page.evaluate(async () => { const { useProjectStore } = await import('/src/state/projectStore.ts'); const p = useProjectStore.getState().project; const main = p.timelines[p.activeTimelineId]; return Object.values(main.clips).sort((a, b) => a.start - b.start).map((c) => [main.tracks.find((t) => t.id === c.trackId).kind, c.start, c.duration, c.angle ?? 0]); });
  console.log('schnitte', JSON.stringify(cuts));
  await page.getByTestId('mc-toggle').click();
  await page.waitForTimeout(400);
  for (const f of [60, 150, 250]) { await page.evaluate(async (f) => { const { engine } = await import('/src/engine/playbackEngine.ts'); engine.seek(f); }, f); await page.waitForTimeout(400); console.log('frame', f, await px(160, 90)); }
  await page.screenshot({ path: S + 'mc-cut.png' });
  // Undo
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(200);
  console.log('nach undo', await page.evaluate(async () => { const { useProjectStore } = await import('/src/state/projectStore.ts'); const p = useProjectStore.getState().project; return Object.keys(p.timelines[p.activeTimelineId].clips).length; }));
  await browser.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
