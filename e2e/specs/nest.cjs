const { OUT: S, MEDIA, ROOT, BASE } = require('../env.cjs');
const { chromium } = require('playwright');
const M = MEDIA;
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const logs = [];
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && !/GL Driver/.test(m.text()))) logs.push(`[${m.type()}] ${m.text().slice(0, 300)}`); });
  await page.addInitScript(() => { delete window.showOpenFilePicker; localStorage.clear(); localStorage.setItem('zc.ui', JSON.stringify({ homeOnStart: false })); });
  await page.goto(BASE);
  await page.waitForTimeout(1500);
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /Importieren/ }).first().click()]);
  await fc.setFiles([M + 'clip_h264.mp4', M + 'clip_vp9.webm']);
  await page.waitForTimeout(3000);
  const tl = page.locator('canvas').last();
  await page.getByText('clip_h264.mp4').first().dragTo(tl, { targetPosition: { x: 2, y: 110 } });
  await page.getByText('clip_vp9.webm').first().dragTo(tl, { targetPosition: { x: 400, y: 50 } });
  await page.waitForTimeout(500);
  await page.mouse.click(800, 300);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+Alt+g');
  await page.waitForTimeout(800);
  // Playhead auf 5s: Klick ins Lineal
  const b = await tl.boundingBox();
  await page.mouse.click(b.x + 5 * 30 * 4 + 2, b.y + 8);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: S + 'n-nested.png' });
  // öffnen
  await page.mouse.dblclick(b.x + 200, b.y + 110);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: S + 'n-open.png' });
  await page.getByRole('button', { name: /Zurück/ }).click();
  await page.waitForTimeout(800);
  // abspielen 1.5 s
  await page.mouse.click(800, 300);
  await page.keyboard.press('Space'); await page.waitForTimeout(1500); await page.keyboard.press('Space');
  await page.waitForTimeout(800);
  await page.screenshot({ path: S + 'n-back.png' });
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(500);
  console.log('after undo clips:', await page.getByText(/\d+ Clips/).first().textContent());
  console.log(logs.join('\n'));
  await browser.close();
})();
