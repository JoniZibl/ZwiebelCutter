const { OUT: S, MEDIA, ROOT, BASE } = require('../env.cjs');
const { chromium } = require('playwright');
const waitEval = async (page, fn, arg, timeout = 60000) => { const t = Date.now(); for (;;) { if (await page.evaluate(fn, arg)) return; if (Date.now() - t > timeout) throw new Error('timeout'); await page.waitForTimeout(300); } };
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok', m); };
(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.addInitScript(() => {
    delete window.showOpenFilePicker; localStorage.clear(); localStorage.setItem('zc.ui', JSON.stringify({ homeOnStart: false, mode: 'pro', uiSize: 'auto' }));
    window.__osc = 0; const o = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function (...a) { window.__osc++; return o.apply(this, a); };
  });
  await page.goto(BASE);
  await page.waitForTimeout(2500);
  // Global drop on top bar: files imported + appended (timeline empty)
  await page.evaluate(async (f) => {
    const r = await fetch('/@fs' + f); const b = await r.blob();
    const file = new File([b], 'camA.mp4', { type: 'video/mp4' });
    const dt = new DataTransfer(); dt.items.add(file);
    const el = document.querySelector('[data-testid=open-home]');
    el.dispatchEvent(new DragEvent('dragenter', { bubbles: true, dataTransfer: dt }));
    window.__hint = !!document.querySelector('[data-testid=drop-hint]');
    await new Promise((r) => setTimeout(r, 100));
    window.__hint = !!document.querySelector('[data-testid=drop-hint]');
    el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, ROOT + 'node_modules/.zcshots/camA.mp4');
  ok(await page.evaluate(() => window.__hint), 'drop hint appears while dragging files');
  await waitEval(page, async () => { const { getTimeline } = await import('/src/state/projectStore.ts'); return Object.keys(getTimeline().clips).length > 0; }, null, 30000).then(() => ok(true, 'drop anywhere imports and appends to empty timeline'), () => ok(false, 'drop anywhere imports'));
  ok((await page.locator('[data-testid=drop-hint]').count()) === 0, 'drop hint gone after drop');
  await page.waitForTimeout(800);
  // Format suggestion (camA is landscape 1920x1080? ) – check whatever
  const sug = await page.locator('[data-testid=format-suggestion]').count();
  console.log('suggestion shown:', sug);
  // Make a portrait project to force suggestion
  await page.evaluate(async () => { const A = await import('/src/state/actions.ts'); A.updateSettings({ width: 1080, height: 1920 }); const { useProjectStore } = await import('/src/state/projectStore.ts'); const st = useProjectStore.getState(); st.commitTimeline('clear', (tl) => ({ ...tl, clips: {} })); A.appendMedia(Object.keys(st.project.media)); });
  await page.waitForTimeout(600);
  console.log(JSON.stringify(await page.evaluate(async () => { const u = (await import('/src/state/uiStore.ts')).ui(); const p = (await import('/src/state/projectStore.ts')).useProjectStore.getState().project; return { id: u.matchMediaId, home: u.home, s: p.settings, m: Object.values(p.media).map((m) => [m.kind, m.width, m.height, m.fps]), n: Object.keys(p.timelines[p.activeTimelineId].clips).length }; })));
  ok(await page.getByTestId('format-suggestion').isVisible(), 'format suggestion card appears (no modal)');
  ok((await page.locator('.fixed.inset-0.z-\\[100\\]').count()) === 0, 'no blocking modal backdrop');
  // keyboard still works while suggestion is shown
  await page.locator('canvas').last().click({ position: { x: 300, y: 10 } }).catch(() => {});
  const f0 = await page.evaluate(async () => (await import('/src/state/playbackStore.ts')).playback().frame);
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
  const f1 = await page.evaluate(async () => (await import('/src/state/playbackStore.ts')).playback().frame);
  ok(f1 === f0 + 2, 'keyboard works while suggestion visible');
  await page.screenshot({ path: S + 'f11_suggest.png' });
  await page.getByRole('button', { name: 'Format übernehmen' }).click();
  await page.waitForTimeout(300);
  const st = await page.evaluate(async () => (await import('/src/state/projectStore.ts')).useProjectStore.getState().project.settings);
  console.log(st.width, st.height); ok(st.width > st.height && (await page.getByTestId('format-suggestion').count()) === 0, 'apply → project landscape, card gone');
  // Flash on new clip (duplicate) + pop sound
  const osc0 = await page.evaluate(() => window.__osc);
  await page.evaluate(async () => { const A = await import('/src/state/actions.ts'); A.addTextClip(); });
  await page.waitForTimeout(80);
  const fl = await page.evaluate(async () => { const m = await import('/src/ui/timeline/timelineView.ts'); return m.activeTimelineView.flash.size; });
  ok(fl >= 1, 'new clip flashes');
  await page.screenshot({ path: S + 'f11_flash.png' });
  ok((await page.evaluate(() => window.__osc)) > osc0, 'pop sound plays');
  // Split → no flash for split part, cut sound
  await page.waitForTimeout(1000);
  await page.evaluate(async () => { const { engine } = await import('/src/engine/playbackEngine.ts'); engine.seek(20); });
  await page.waitForTimeout(100);
  const osc1 = await page.evaluate(() => window.__osc);
  await page.evaluate(async () => { const { runCommand } = await import('/src/state/commands.ts'); const ui = (await import('/src/state/uiStore.ts')).ui; ui().select([]); runCommand('split'); });
  await page.waitForTimeout(60);
  const fl2 = await page.evaluate(async () => { const m = await import('/src/ui/timeline/timelineView.ts'); return m.activeTimelineView.flash.size; });
  ok(fl2 === 0, 'split parts do not flash');
  ok((await page.evaluate(() => window.__osc)) > osc1, 'cut sound plays');
  // sounds off
  await page.evaluate(async () => { const { runCommand } = await import('/src/state/commands.ts'); runCommand('uiSounds'); });
  await page.waitForTimeout(200);
  const osc2 = await page.evaluate(() => window.__osc);
  await page.evaluate(async () => { const A = await import('/src/state/actions.ts'); A.addTextClip(); });
  await page.waitForTimeout(200);
  ok((await page.evaluate(() => window.__osc)) === osc2, 'sounds off → silent');
  // page glide: switch pages no error
  await page.evaluate(async () => { const { ui } = await import('/src/state/uiStore.ts'); ui().set({ page: 'color' }); });
  await page.waitForTimeout(100);
  const anim = await page.evaluate(() => document.getAnimations().filter((a) => a.effect && a.effect.getKeyframes && a.effect.getKeyframes().some((k) => k.transform && String(k.transform).includes('translateY(6px)'))).length);
  ok(anim >= 1, 'page switch glides');
  await browser.close();
})();
