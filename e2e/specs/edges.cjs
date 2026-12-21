const { OUT: S, MEDIA, BASE } = require('../env.cjs');
const { chromium } = require('playwright');
// Aneinanderliegende Clips: Die Seite der Fuge entscheidet, welcher Clip getrimmt wird.
// Roll (beide zugleich) nur mit Alt.
const ok = (c, m) => { console.log((c ? 'OK  ' : 'FAIL') + ' ' + m); if (!c) process.exitCode = 1; };
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.addInitScript(() => {
    if (sessionStorage.getItem('init')) return;
    sessionStorage.setItem('init', '1');
    delete window.showOpenFilePicker;
    localStorage.clear();
    indexedDB.deleteDatabase('zwiebelcutter');
    localStorage.setItem('zc.intro', '{"welcome":1,"tour":1}');
    localStorage.setItem('zc.ui', JSON.stringify({ homeOnStart: false, mode: 'pro' }));
  });
  await page.goto(BASE);
  await page.waitForTimeout(1500);
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /Importieren/ }).first().click()]);
  await fc.setFiles([MEDIA + 'mc/talk.mp4']);
  await page.waitForFunction(async () => Object.values((await import('/src/state/projectStore.ts')).getProject().media).some((m) => m.status === 'ok'), null, { timeout: 30000 });
  // Clip einfügen und bei Bild 120 teilen → zwei Clips liegen direkt aneinander (Bild und Ton)
  await page.evaluate(async () => {
    const { getProject, useProjectStore } = await import('/src/state/projectStore.ts');
    const { ui } = await import('/src/state/uiStore.ts');
    const A = await import('/src/state/actions.ts');
    const { bladeAt } = await import('/src/core/timelineOps.ts');
    ui().set({ mode: 'pro', dialog: null, matchMediaId: null, selection: [] });
    A.insertMedia([Object.keys(getProject().media)[0]], 0);
    useProjectStore.getState().commitTimeline('cut', (tl) => bladeAt(tl, 120, getProject().settings.fps).tl);
    ui().select([]);
  });
  await page.waitForTimeout(600);
  const clips = () => page.evaluate(async () => {
    const { getTimeline } = await import('/src/state/projectStore.ts');
    const tl = getTimeline();
    const v = tl.tracks.find((t) => t.kind === 'video').id;
    return Object.values(tl.clips).filter((c) => c.trackId === v).sort((a, b) => a.start - b.start).map((c) => ({ start: c.start, end: c.start + c.duration, track: c.trackId }));
  });
  const undo = () => page.evaluate(async () => (await import('/src/state/projectStore.ts')).useProjectStore.getState().undo());
  const at = (frame, trackId) => page.evaluate(async ([f, t]) => (await import('/src/ui/timeline/timelineView.ts')).activeTimelineView.timelineToClient(f, t, 0.5), [frame, trackId]);
  const drag = async (p, dx, alt = false) => {
    if (alt) await page.keyboard.down('Alt');
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(p.x + (dx * i) / 8, p.y);
    await page.mouse.up();
    if (alt) await page.keyboard.up('Alt');
    await page.waitForTimeout(300);
  };

  const c0 = await clips();
  ok(c0.length === 2 && c0[0].end === c0[1].start, `two adjacent clips (${JSON.stringify(c0.map((c) => [c.start, c.end]))})`);
  const j = await at(120, c0[0].track);

  // 1. knapp rechts der Fuge → rechter Clip wird vorn gekürzt, linker bleibt
  await drag({ x: j.x + 3, y: j.y }, 40);
  let c = await clips();
  ok(c[0].end === 120 && c[1].start > 120, `right of the seam trims the right clip (left ends ${c[0].end}, right starts ${c[1].start})`);
  await undo();

  // 2. knapp links der Fuge → linker Clip wird hinten gekürzt, rechter bleibt
  await drag({ x: j.x - 3, y: j.y }, -40);
  c = await clips();
  ok(c[0].end < 120 && c[1].start === 120, `left of the seam trims the left clip (left ends ${c[0].end}, right starts ${c[1].start})`);
  await undo();

  // 3. genau auf der Fuge ohne Alt → rechter Clip (Zeiger auf seiner Seite), kein Roll
  await drag({ x: j.x + 0.5, y: j.y }, 40);
  c = await clips();
  ok(c[0].end === 120 && c[1].start > 120, 'on the seam: no accidental roll');
  await undo();

  // 4. Alt auf der Fuge → Roll: beide Seiten bewegen sich gemeinsam
  await drag({ x: j.x + 2, y: j.y }, 40, true);
  c = await clips();
  ok(c[0].end === c[1].start && c[0].end > 120, `Alt on the seam rolls the cut (${c[0].end})`);
  await undo();

  // 5. Hervorhebung beim Überfahren
  await page.evaluate(async () => (await import('/src/state/uiStore.ts')).ui().select([]));
  await page.mouse.move(j.x + 3, j.y);
  await page.waitForTimeout(200);
  await page.screenshot({ path: S + 'edges_hover.png', clip: { x: j.x - 120, y: j.y - 60, width: 240, height: 160 } });
  ok(true, 'hover screenshot saved');

  await browser.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
