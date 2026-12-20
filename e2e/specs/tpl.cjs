const { OUT: S, MEDIA, ROOT, BASE } = require('../env.cjs');
const { chromium } = require('playwright');
const waitEval = async (page, fn, arg, timeout = 60000) => { const t = Date.now(); for (;;) { if (await page.evaluate(fn, arg)) return; if (Date.now() - t > timeout) throw new Error('timeout'); await page.waitForTimeout(300); } };
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.addInitScript(() => { delete window.showOpenFilePicker; localStorage.clear(); localStorage.setItem('zc.ui', JSON.stringify({ homeOnStart: false })); });
  await page.goto(BASE);
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Datei' }).first().click();
  await page.getByText('Neu aus Vorlage …').click();
  await page.screenshot({ path: S + 'tpl_dialog.png' });
  await page.getByTestId('tpl-reelFast').click();
  await page.waitForTimeout(1500);
  await page.evaluate(async () => { const { engine } = await import('/src/engine/playbackEngine.ts'); const { playback } = await import('/src/state/playbackStore.ts'); playback().set({ frame: 15 }); engine.requestRender(15, true); });
  await page.waitForTimeout(800);
  await page.screenshot({ path: S + 'tpl_empty.png' });
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /Importieren/ }).first().click()]);
  await fc.setFiles(['img_red.png', 'img_green.png', 'person.mp4', 'speech.mp4'].map((f) => MEDIA + 'mc/' + f));
  await waitEval(page, async () => { const { useProjectStore } = await import('/src/state/projectStore.ts'); return Object.values(useProjectStore.getState().project.media).filter((m) => m.status === 'ok').length === 4; });
  await page.waitForTimeout(800);
  console.log('banner:', await page.getByTestId('tpl-banner').textContent());
  await page.getByTestId('tpl-fill').click();
  await page.waitForTimeout(500);
  console.log(JSON.stringify(await page.evaluate(async () => { const { useProjectStore } = await import('/src/state/projectStore.ts'); const p = useProjectStore.getState().project; const tl = p.timelines[p.activeTimelineId];
    return { size: [p.settings.width, p.settings.height, p.settings.fps], tracks: tl.tracks.map((t) => t.kind), clips: Object.values(tl.clips).sort((a,b)=>a.start-b.start).map((c) => [c.kind, c.name, c.start, c.duration, c.placeholder ?? '', +(c.speed).toFixed(2), +c.props.scaleX.toFixed(2), c.transitionIn?.type ?? '']) }; })));
  console.log('banner after:', await page.getByTestId('tpl-banner').textContent().catch(() => 'none'));
  for (const f of [15, 75]) {
    await page.evaluate(async (f) => { const { engine } = await import('/src/engine/playbackEngine.ts'); const { playback } = await import('/src/state/playbackStore.ts'); playback().set({ frame: f }); engine.requestRender(f, true); }, f);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: S + `tpl_${f}.png` });
  }
  await browser.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
