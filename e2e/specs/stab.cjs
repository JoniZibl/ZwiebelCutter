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
  await fc.setFiles([MEDIA + 'shaky.mp4']);
  await waitEval(page, async () => { const { useProjectStore } = await import('/src/state/projectStore.ts'); return Object.values(useProjectStore.getState().project.media).some((m) => m.status === 'ok'); });
  const cid = await page.evaluate(async () => {
    const { useProjectStore } = await import('/src/state/projectStore.ts');
    const A = await import('/src/state/actions.ts');
    const { ui } = await import('/src/state/uiStore.ts');
    const m = Object.values(useProjectStore.getState().project.media)[0];
    A.insertMedia([m.id], 0);
    const p = useProjectStore.getState().project; const tl = p.timelines[p.activeTimelineId];
    const v = Object.values(tl.clips).find((c) => tl.tracks.find((t) => t.id === c.trackId).kind === 'video');
    ui().set({ selection: [v.id] });
    return v.id;
  });
  await page.waitForTimeout(800);
  const jitter = () => page.evaluate(async () => {
    const { engine } = await import('/src/engine/playbackEngine.ts');
    const frames = [];
    for (const f of [20, 21, 22, 23, 24, 25, 26, 27, 28, 40, 41, 42, 43, 44]) {
      engine.seek(f);
      const c = document.createElement('canvas'); c.width = 320; c.height = 180;
      await new Promise((r) => setTimeout(r, 120));
      await engine.grab(c);
      const d = c.getContext('2d').getImageData(80, 45, 160, 90).data; // Mitte (ohne Ränder)
      const g = new Float32Array(160 * 90); for (let i = 0; i < g.length; i++) g[i] = d[i * 4 + 1];
      frames.push(g);
    }
    let s = 0, n = 0;
    for (let k = 1; k < frames.length; k++) { if (k === 9) continue; for (let i = 0; i < frames[k].length; i++) { s += Math.abs(frames[k][i] - frames[k - 1][i]); n++; } }
    return s / n;
  });
  console.log('jitter ohne', (await jitter()).toFixed(2));
  // Inspector: Stabilisierung per Schalter
  const sec = page.getByText('Bildstabilisierung', { exact: true }).first();
  await sec.scrollIntoViewIfNeeded();
  await sec.locator('xpath=..').locator('button[role="switch"], input[type="checkbox"]').first().click().catch(async () => { await page.evaluate(async (id) => (await import('/src/state/stabilize.ts')).stabilizeClips([id]), cid); });
  await page.waitForTimeout(500);
  await page.screenshot({ path: S + 'stab-progress.png' });
  const t0 = Date.now();
  await waitEval(page, async (id) => { const { useProjectStore } = await import('/src/state/projectStore.ts'); const p = useProjectStore.getState().project; return p.timelines[p.activeTimelineId].clips[id].stab?.enabled; }, cid, 120000);
  console.log('Analyse fertig nach', Date.now() - t0, 'ms');
  console.log('jitter glätten', (await jitter()).toFixed(2));
  await page.evaluate(async (id) => (await import('/src/state/stabilize.ts')).updateStab([id], { mode: 'lock' }), cid);
  console.log('jitter stativ', (await jitter()).toFixed(2));
  const z = await page.evaluate(async (id) => { const { useProjectStore } = await import('/src/state/projectStore.ts'); const { stabAutoZoom } = await import('/src/core/motion.ts'); const p = useProjectStore.getState().project; const c = p.timelines[p.activeTimelineId].clips[id]; return stabAutoZoom(p.media[c.mediaId].motion, c.stab, 16/9); }, cid);
  console.log('auto zoom', z.toFixed(3));
  await page.screenshot({ path: S + 'stab-done.png' });
  // Export-Vergleich: ein Frame über den Export-Renderer? (gleicher frameRenderer) – hier nur Vorschau
  await browser.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
