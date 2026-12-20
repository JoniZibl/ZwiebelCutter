const { OUT: S, MEDIA, ROOT, BASE } = require('../env.cjs');
const { chromium } = require('playwright');
const ok = (c, m) => { console.log((c ? 'OK  ' : 'FAIL') + ' ' + m); if (!c) process.exitCode = 1; };
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.addInitScript(() => { localStorage.clear(); localStorage.setItem('zc.ui', JSON.stringify({ homeOnStart: false })); });
  await page.goto(BASE);
  await page.waitForTimeout(2000);
  const st = () => page.evaluate(async () => {
    const { useProjectStore } = await import('/src/state/projectStore.ts');
    const p = useProjectStore.getState().project; const tl = p.timelines[p.activeTimelineId];
    return Object.values(tl.clips).map((c) => ({ kind: c.kind, track: tl.tracks.find((t) => t.id === c.trackId).name, start: c.start, dur: c.duration, font: c.text?.fontFamily, media: c.mediaId && p.media[c.mediaId]?.name }));
  });
  // Pegel aller Musikstücke und Sounds prüfen (Spitze, RMS) – ohne Abspielen
  const levels = await page.evaluate(async () => {
    const { SONGS, SFX, renderAudio } = await import('/src/library/catalog.ts');
    const out = [];
    for (const it of [...SONGS, ...SFX]) {
      const t0 = performance.now();
      const b = await renderAudio(it.id);
      let peak = 0, sum = 0; const d = b.getChannelData(0);
      for (let ch = 0; ch < b.numberOfChannels; ch++) for (const x of b.getChannelData(ch)) { const v = Math.abs(x); if (v > peak) peak = v; }
      for (let i = 0; i < d.length; i++) sum += d[i] * d[i];
      out.push([it.id, +b.duration.toFixed(1), +(20 * Math.log10(peak)).toFixed(1), +(10 * Math.log10(sum / d.length)).toFixed(1), Math.round(performance.now() - t0)]);
    }
    return out;
  });
  for (const l of levels) console.log('     ', l.join('  '));
  ok(levels.every((l) => l[2] <= 0.01 && l[2] > -4), 'all items normalized (peak −4…0 dBFS)');
  ok(levels.filter((l) => l[0].startsWith('m-')).every((l) => l[4] < 15000), 'music renders reasonably fast');
  ok(levels.filter((l) => l[0].startsWith('m-')).every((l) => l[3] > -32 && l[3] < -8), 'music RMS in a sensible range');
  const cached = await page.evaluate(async () => (await (await caches.open('zc-library-v1')).keys()).length);
  ok(cached === levels.length, `rendered sounds kept in device cache (${cached}/${levels.length})`);
  // Bibliothek öffnen
  await page.locator('button[title="Bibliothek"]').click();
  await page.waitForTimeout(300);
  await page.getByTestId('lib-play-m-sommer').click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: S + 'lib_music.png' });
  await page.getByTestId('lib-add-m-sommer').click();
  await page.waitForTimeout(2500);
  let c = await st();
  ok(c.some((x) => /Sommerlaune/.test(x.media || '') && /^A/.test(x.track) && x.start === 0), 'music added at 0 on an audio track: ' + JSON.stringify(c.map((x) => [x.kind, x.track, x.start])));
  await page.evaluate(async () => { const { engine } = await import('/src/engine/playbackEngine.ts'); engine.seek(60); });
  await page.getByTestId('lib-sec-sfx').click();
  await page.getByTestId('lib-add-s-whoosh').click();
  await page.waitForTimeout(2000);
  c = await st();
  ok(c.some((x) => /Wusch/.test(x.media || '') && x.start === 60), 'sfx at playhead on free audio track');
  await page.getByTestId('lib-sec-sticker').click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: S + 'lib_stickers.png' });
  await page.getByTestId('lib-add-k-new').click();
  await page.waitForTimeout(2500);
  c = await st();
  ok(c.some((x) => /NEU/.test(x.media || '') && x.start === 60), 'sticker added at playhead: ' + JSON.stringify(c.filter((x) => x.kind !== 'audio').map((x) => [x.kind, x.track, x.start, x.media])));
  await page.getByTestId('lib-sec-fonts').click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: S + 'lib_fonts.png' });
  await page.getByTestId('lib-font-Bangers').click();
  await page.waitForTimeout(1200);
  c = await st();
  const txt = c.find((x) => x.kind === 'text');
  ok(txt && /ZC Bangers/.test(txt.font), 'text in library font added: ' + (txt && txt.font));
  await page.screenshot({ path: S + 'lib_preview.png' });
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
