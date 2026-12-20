const { OUT: S, MEDIA, ROOT, BASE } = require('../env.cjs');
const { chromium } = require('playwright');
const waitEval = async (page, fn, arg, timeout = 30000) => { const t = Date.now(); for (;;) { if (await page.evaluate(fn, arg)) return; if (Date.now() - t > timeout) throw new Error('timeout'); await page.waitForTimeout(250); } };
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text().slice(0, 300)); });
  await page.addInitScript(() => { delete window.showOpenFilePicker; delete window.showSaveFilePicker; localStorage.clear(); localStorage.setItem('zc.ui', JSON.stringify({ homeOnStart: false })); });
  await page.goto(BASE);
  await page.waitForTimeout(1500);
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /Importieren/ }).first().click()]);
  await fc.setFiles([MEDIA + 'a.mp4']);
  await waitEval(page, async () => { const { useProjectStore } = await import('/src/state/projectStore.ts'); return Object.values(useProjectStore.getState().project.media).some((m) => m.status === 'ok'); });
  const cid = await page.evaluate(async () => {
    const { useProjectStore } = await import('/src/state/projectStore.ts');
    const A = await import('/src/state/actions.ts');
    const { ui } = await import('/src/state/uiStore.ts');
    const { engine } = await import('/src/engine/playbackEngine.ts');
    const m = Object.values(useProjectStore.getState().project.media)[0];
    A.insertMedia([m.id], 0);
    const p = useProjectStore.getState().project; const tl = p.timelines[p.activeTimelineId];
    const v = Object.values(tl.clips).find((c) => tl.tracks.find((t) => t.id === c.trackId).kind === 'video');
    ui().set({ selection: [v.id], page: 'color' });
    engine.seek(5);
    return v.id;
  });
  await page.waitForTimeout(1000);
  // Pixel an den Balken lesen (Viewer-Canvas)
  const sample = () => page.evaluate(async () => {
    const { engine } = await import('/src/engine/playbackEngine.ts');
    const c = document.createElement('canvas'); c.width = 700; c.height = 400; await engine.grab(c);
    const ctx = c.getContext('2d'); const at = (x) => Array.from(ctx.getImageData(x, 150, 1, 1).data.slice(0, 3));
    return { red: at(50), green: at(170), blue: at(400), magenta: at(500) };
  });
  console.log('before', JSON.stringify(await sample()));
  // Node hinzufügen per UI
  await page.getByRole('button', { name: /^Node$/ }).click();
  await page.waitForTimeout(300);
  // Pipette auf den grünen Balken
  await page.getByTestId('qual-pick').click();
  const vb = await page.getByTestId('color-picker').boundingBox();
  await page.mouse.click(vb.x + vb.width * (170 / 700), vb.y + vb.height * (150 / 400));
  await page.waitForTimeout(400);
  const g = await page.evaluate(async (id) => { const { useProjectStore } = await import('/src/state/projectStore.ts'); const p = useProjectStore.getState().project; return p.timelines[p.activeTimelineId].clips[id].grade; }, cid);
  console.log('qual', JSON.stringify(g.nodes[0].qual));
  // Sättigung der Node auf 0 über Store
  await page.evaluate(async (id) => { const { updateNode } = await import('/src/state/color.ts'); updateNode([id], 1, (n) => ({ ...n, sat: 0 })); }, cid);
  await page.waitForTimeout(600);
  console.log('after', JSON.stringify(await sample()));
  await page.screenshot({ path: S + 'nodes-1.png' });
  await page.getByTestId('qual-show').click();
  await page.waitForTimeout(600);
  console.log('mask', JSON.stringify(await sample()));
  await page.screenshot({ path: S + 'nodes-2.png' });
  await browser.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
