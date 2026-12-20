const { OUT: S, MEDIA, ROOT, BASE } = require('../env.cjs');
const { chromium } = require('playwright');
const waitEval = async (page, fn, arg, timeout = 60000) => { const t = Date.now(); for (;;) { if (await page.evaluate(fn, arg)) return; if (Date.now() - t > timeout) throw new Error('timeout'); await page.waitForTimeout(300); } };
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok', m); };
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.addInitScript(() => { delete window.showOpenFilePicker; localStorage.clear(); localStorage.setItem('zc.ui', JSON.stringify({ homeOnStart: false,  mode: 'easy', uiSize: 'auto' })); });
  await page.goto(BASE);
  await page.waitForTimeout(2500);
  await page.evaluate(async (files) => {
    const A = await import('/src/state/actions.ts');
    const blobs = await Promise.all(files.map(async (f) => { const r = await fetch('/@fs' + f); const b = await r.blob(); return new File([b], f.split('/').pop(), { type: b.type }); }));
    const items = await A.importFiles(blobs.map((file) => ({ file })));
    window.__ids = items.map((m) => m.id);
  }, ['camA.mp4', 'person.mp4', 'img_red.png'].map((f) => (MEDIA + 'mc/') + f));
  await waitEval(page, async () => { const { useProjectStore } = await import('/src/state/projectStore.ts'); return Object.values(useProjectStore.getState().project.media).filter((m) => m.status === 'ok').length === 3; });
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Beibehalten' }).first().click({ timeout: 4000 }).catch(() => {});
  await page.evaluate(async () => { const A = await import('/src/state/actions.ts'); A.appendMedia(window.__ids); });
  await page.waitForTimeout(1200);
  const st = () => page.evaluate(async () => { const { getTimeline } = await import('/src/state/projectStore.ts'); const tl = getTimeline(); const v1 = tl.tracks.find((t) => t.kind === 'video'); return Object.values(tl.clips).filter((c) => c.trackId === v1.id).sort((a, b) => a.start - b.start).map((c) => ({ id: c.id, name: c.name, start: c.start, dur: c.duration })); });
  const before = await st();
  console.log(JSON.stringify(before));
  // Palette
  await page.keyboard.press('Control+k');
  await page.waitForTimeout(300);
  ok(await page.getByTestId('palette').isVisible(), 'palette opens with Ctrl+K');
  await page.keyboard.type('farbe');
  await page.waitForTimeout(200);
  await page.screenshot({ path: S + 'fl_palette.png' });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  ok((await page.evaluate(async () => (await import('/src/state/uiStore.ts')).ui().page)) === 'color', 'palette "farbe" → color page');
  await page.keyboard.press('Control+k');
  await page.keyboard.type('edit');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  // Clip-Rechtecke: Canvas finden
  const cv = await page.locator('canvas.touch-none').boundingBox();
  const rect = (id) => page.evaluate(async (id) => { const { activeTimelineView: v } = await import('/src/ui/timeline/timelineView.ts'); const r = v.clipRect(id); return r && { x: r.x * v.k, y: r.y * v.k, w: r.w * v.k, h: r.h * v.k }; }, id);
  const r0 = await rect(before[0].id);
  // Auswahl → Minileiste
  await page.mouse.click(cv.x + r0.x + r0.w / 2, cv.y + r0.y + r0.h / 2);
  await page.waitForTimeout(400);
  ok(await page.getByTestId('minibar').isVisible(), 'minibar on selected clip');
  await page.screenshot({ path: S + 'fl_minibar.png' });
  await page.getByTestId('mini-speed').click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: S + 'fl_speed.png' });
  await page.getByTestId('mini-speed-2').click();
  await page.waitForTimeout(400);
  const afterSpeed = await st();
  ok(afterSpeed[0].dur === Math.round(before[0].dur / 2) || Math.abs(afterSpeed[0].dur - before[0].dur / 2) <= 1, 'speed 2x halves duration ' + afterSpeed[0].dur);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
  // Magnetisch ziehen: Clip 0 hinter Clip 1
  const cur = await st();
  const a = await rect(cur[0].id), b = await rect(cur[1].id);
  const sx = cv.x + a.x + a.w / 2, sy = cv.y + a.y + a.h / 2;
  const tx = cv.x + b.x + b.w * 0.9;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) { await page.mouse.move(sx + ((tx - sx) * i) / 12, sy); await page.waitForTimeout(25); }
  await page.waitForTimeout(60);
  await page.screenshot({ path: S + 'fl_drag.png' });
  await page.mouse.up();
  await page.waitForTimeout(500);
  const moved = await st();
  console.log(JSON.stringify(moved));
  ok(moved[0].id === cur[1].id && moved[1].id === cur[0].id && moved[0].start === 0 && moved[1].start === moved[0].dur, 'magnetic reorder swaps clips without gap');
  // Löschen → Rückgängig-Toast
  await page.keyboard.press('Delete');
  await page.waitForTimeout(300);
  ok(await page.getByTestId('toast-action').isVisible(), 'undo toast after delete');
  await page.screenshot({ path: S + 'fl_toast.png' });
  await page.getByTestId('toast-action').click();
  await page.waitForTimeout(400);
  ok((await st()).length === moved.length, 'toast undo restores clip');
  // Überfliegen
  await page.mouse.move(cv.x + 400, cv.y + 120);
  await page.waitForTimeout(150);
  await page.mouse.move(cv.x + 420, cv.y + 120);
  await page.waitForTimeout(300);
  const sk = await page.evaluate(async () => { const { activeTimelineView: v } = await import('/src/ui/timeline/timelineView.ts'); const { playback } = await import('/src/state/playbackStore.ts'); return { skim: v.skimFrame, ph: playback().frame }; });
  ok(sk.skim !== null && sk.skim !== sk.ph, 'skimming tracks mouse, playhead stays ' + JSON.stringify(sk));
  await page.screenshot({ path: S + 'fl_skim.png' });
  // Fokus-Modus
  await page.mouse.move(800, 300);
  await page.locator('body').press('Tab');
  await page.waitForTimeout(500);
  const w = await page.getByTestId('panel-left').evaluate((e) => e.getBoundingClientRect().width);
  ok(w < 2, 'focus mode hides left panel (' + w + ')');
  await page.screenshot({ path: S + 'fl_focus.png' });
  await page.locator('body').press('Tab');
  await page.waitForTimeout(500);
  ok((await page.getByTestId('panel-left').evaluate((e) => e.getBoundingClientRect().width)) > 100, 'Tab brings panels back');
  await browser.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
