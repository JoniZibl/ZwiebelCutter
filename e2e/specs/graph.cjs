const { OUT: S, MEDIA, ROOT, BASE } = require('../env.cjs');
const { chromium } = require('playwright');
const M = MEDIA;
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const logs = [];
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') logs.push(`[${m.type()}] ${m.text().slice(0, 300)}`); });
  await page.addInitScript(() => { delete window.showOpenFilePicker; localStorage.clear(); localStorage.setItem('zc.ui', JSON.stringify({ homeOnStart: false })); });
  await page.goto(BASE);
  await page.waitForTimeout(1500);
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /Importieren/ }).first().click()]);
  await fc.setFiles([M + 'clip_h264.mp4']);
  await page.waitForTimeout(2500);
  const tl = page.locator('canvas').last();
  await page.getByText('clip_h264.mp4').first().dragTo(tl, { targetPosition: { x: 2, y: 110 } });
  await page.waitForTimeout(500);
  const b = await tl.boundingBox();
  await page.mouse.click(b.x + 300, b.y + 110); // select clip
  await page.waitForTimeout(300);
  await page.evaluate(async () => {
    const m = await import('/src/state/projectStore.ts');
    const st = m.useProjectStore.getState();
    const p = st.project; const tl = p.timelines[p.activeTimelineId];
    const clips = Object.fromEntries(Object.entries(tl.clips).map(([id, c]) => [id, { ...c, keyframes: { ...c.keyframes, scaleX: [{ frame: 0, value: 1, easing: 'linear' }, { frame: 200, value: 1.5, easing: 'linear' }] } }]));
    m.useProjectStore.setState({ project: { ...p, timelines: { ...p.timelines, [tl.id]: { ...tl, clips } } } });
  });
  await page.waitForTimeout(400);
  await page.mouse.click(b.x + 600, b.y + 300); await page.waitForTimeout(200);
  await page.mouse.click(b.x + 300, b.y + 110); await page.waitForTimeout(400);
  const svg = page.locator('svg.touch-none');
  await svg.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const sb = await svg.boundingBox();
  await page.screenshot({ path: S + 'g-2.png', clip: { x: sb.x - 20, y: sb.y - 60, width: sb.width + 40, height: sb.height + 120 } });
  // ersten Keyframe anklicken (links) -> Griffe
  const pts = await svg.locator('path.cursor-pointer').all();
  const p0 = await pts[0].boundingBox();
  await page.mouse.click(p0.x + p0.width / 2, p0.y + p0.height / 2);
  await page.waitForTimeout(300);
  const hs = await svg.locator('circle').all();
  console.log('handles:', hs.length);
  if (hs.length) {
    const h = await hs[0].boundingBox();
    await page.mouse.move(h.x + 4, h.y + 4); await page.mouse.down(); await page.mouse.move(h.x + 4, h.y - 60, { steps: 5 }); await page.mouse.up();
  }
  await page.waitForTimeout(300);
  await page.screenshot({ path: S + 'g-3.png', clip: { x: sb.x - 20, y: sb.y - 60, width: sb.width + 40, height: sb.height + 120 } });
  console.log(logs.join('\n'));
  await browser.close();
})();
