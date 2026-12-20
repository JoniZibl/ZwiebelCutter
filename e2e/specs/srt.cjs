const { OUT: S, MEDIA, ROOT, BASE } = require('../env.cjs');
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const logs = [];
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  await page.addInitScript(() => { delete window.showOpenFilePicker; delete window.showSaveFilePicker; localStorage.clear(); localStorage.setItem('zc.ui', JSON.stringify({ homeOnStart: false })); });
  await page.goto(BASE);
  await page.waitForTimeout(1500);
  await page.locator('button[title="Titel"]').first().click();
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'SRT/VTT' }).click()]);
  await fc.setFiles([ROOT + 'test-media/subs.srt']);
  await page.waitForTimeout(800);
  // ersten Untertitel in der Liste anklicken, Schriftgröße ändern, Stil übertragen
  await page.getByText('Hallo und willkommen!').first().click();
  await page.waitForTimeout(300);
  await page.locator('button', { hasText: 'Stil auf alle Untertitel' }).click();
  // Text per Doppelklick bearbeiten
  await page.getByText('Tschüss 👋').first().dblclick();
  await page.keyboard.press('Control+a'); await page.keyboard.type('Bis bald!'); await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  await page.screenshot({ path: S + 'srt-panel.png', clip: { x: 0, y: 40, width: 320, height: 860 } });
  const dl = page.waitForEvent('download', { timeout: 10000 }).catch(() => null);
  await page.getByRole('button', { name: 'SRT', exact: true }).click();
  const d = await dl;
  if (d) { await d.saveAs(S + 'out.srt'); console.log(require('fs').readFileSync(S + 'out.srt', 'utf8')); }
  console.log(logs.join('\n'));
  await browser.close();
})();
