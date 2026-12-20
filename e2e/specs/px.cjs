const { OUT: S, MEDIA, ROOT, BASE } = require('../env.cjs');
const { chromium } = require('playwright');
const Z = (MEDIA + 'mc/');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  page.on('console', (m) => m.type() === 'error' && console.log('[err]', m.text().slice(0, 300)));
  await page.addInitScript(() => { delete window.showOpenFilePicker; localStorage.clear(); localStorage.setItem('zc.ui', JSON.stringify({ homeOnStart: false })); });
  await page.goto(BASE);
  await page.waitForTimeout(1500);
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /Importieren/ }).first().click()]);
  await fc.setFiles([Z + 'camA.mp4']);
  await page.waitForTimeout(2500);
  await page.evaluate(async () => { const A = await import('/src/state/actions.ts'); const { getProject, useProjectStore } = await import('/src/state/projectStore.ts'); A.appendMedia(Object.keys(getProject().media)); const { ui } = await import('/src/state/uiStore.ts'); ui().set({ matchMediaId: null, page: 'export' }); const tl = getProject().timelines[getProject().activeTimelineId]; const c = Object.values(tl.clips); useProjectStore.getState().commitTimeline('x', (t) => ({ ...t, clips: Object.fromEntries(c.map((x) => [x.id, { ...x, duration: 60 }])) })); });
  await page.waitForTimeout(800);
  await page.getByTestId('px-go').click();
  for (let i = 0; i < 60; i++) {
    await page.waitForTimeout(5000);
    const st = await page.evaluate(async () => { const { useQueueStore } = await import('/src/export/queue.ts'); const { useExportStore } = await import('/src/export/exporter.ts'); const e = useExportStore.getState(); return { q: useQueueStore.getState().jobs.map((j) => [j.status, j.settings.videoCodec, j.settings.audioCodec, +j.progress.toFixed(2), j.error]), running: useQueueStore.getState().running, ex: [e.running, e.done, e.total, e.phase, e.error] }; });
    console.log(i, JSON.stringify(st));
    if (st.q.length && st.q.every((j) => j[0] === 'done' || j[0] === 'error')) break;
  }
  console.log('dims', JSON.stringify(await page.evaluate(async () => { const { useQueueStore } = await import('/src/export/queue.ts'); const out = []; for (const j of useQueueStore.getState().jobs) { if (!j.result) continue; const v = document.createElement('video'); v.src = URL.createObjectURL(j.result.blob); await Promise.race([new Promise((r) => (v.onloadedmetadata = r)), new Promise((r) => setTimeout(r, 5000))]); out.push([j.result.name, v.videoWidth, v.videoHeight, +v.duration.toFixed(2)]); } return out; })));
  await page.screenshot({ path: S + 'p13_queue.png' });
  await browser.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
