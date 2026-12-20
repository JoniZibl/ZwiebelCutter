const { OUT: S, ROOT, BASE } = require('../env.cjs');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const ok = (c, m) => { console.log((c ? 'OK  ' : 'FAIL') + ' ' + m); if (!c) process.exitCode = 1; };
// Testschrift: eine OFL-Schrift aus den Abhängigkeiten (WOFF2), dazu eine TTF, falls das System eine hat
const WOFF2 = path.join(ROOT, 'node_modules/@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2');
const LIB = '/usr/share/fonts/truetype/liberation/';
const TTFS = ['LiberationSerif-Regular.ttf', 'LiberationSerif-Bold.ttf', 'LiberationSerif-Italic.ttf'].map((f) => LIB + f).filter((f) => fs.existsSync(f));
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.addInitScript(() => {
    if (sessionStorage.getItem('init')) return;
    sessionStorage.setItem('init', '1');
    localStorage.clear();
    indexedDB.deleteDatabase('zwiebelcutter');
    localStorage.setItem('zc.intro', '{"welcome":1,"tour":1}');
    localStorage.setItem('zc.ui', JSON.stringify({ homeOnStart: false }));
  });
  await page.goto(BASE);
  await page.waitForTimeout(2000);
  const own = () => page.evaluate(async () => (await import('/src/library/userFonts.ts')).useUserFonts.getState().list);
  const clipFonts = () => page.evaluate(async () => {
    const { getTimeline } = await import('/src/state/projectStore.ts');
    return Object.values(getTimeline().clips).filter((c) => c.text).map((c) => c.text.fontFamily);
  });

  // 1. über den Knopf in der Bibliothek hinzufügen
  await page.locator('button[title="Bibliothek"]').click();
  await page.getByTestId('lib-sec-fonts').click();
  await page.waitForTimeout(300);
  ok(await page.getByText('Noch keine. Füge eine Schriftdatei').isVisible().catch(() => false), 'empty hint shown');
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('lib-font-add').click()]);
  await fc.setFiles(WOFF2);
  await page.getByTestId('lib-font-own').first().waitFor({ timeout: 5000 });
  let list = await own();
  ok(list.length === 1 && list[0].family === 'Figtree' && list[0].weight === '100 900', 'woff2: family and variable weight guessed from the file name: ' + JSON.stringify(list.map((f) => f.label)));
  // dieselbe Datei nochmal → keine Dopplung
  const [fc2] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('lib-font-add').click()]);
  await fc2.setFiles(WOFF2);
  await page.waitForTimeout(800);
  ok((await own()).length === 1, 'same file twice → one font');

  // 2. ungültige Datei wird abgelehnt
  await page.evaluate(async () => {
    const A = await import('/src/state/actions.ts');
    await A.importFiles([{ file: new File([new Uint8Array(64)], 'kaputt.ttf', { type: 'font/ttf' }) }]);
  });
  await page.waitForTimeout(800);
  ok((await own()).length === 1, 'broken font file rejected');
  ok(await page.getByText(/kaputt\.ttf/).first().isVisible().catch(() => false), 'toast names the broken file');

  // 3. TTF über den normalen Import (wie Ablegen) – Familie und Schnitt aus der Datei
  if (TTFS.length === 3) {
    const files = TTFS.map((f) => ({ name: path.basename(f), b64: fs.readFileSync(f).toString('base64') }));
    await page.evaluate(async (files) => {
      const A = await import('/src/state/actions.ts');
      await A.importFiles(files.map((f) => ({ file: new File([Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))], f.name, { type: '' }) })));
    }, files);
    await page.waitForTimeout(1500);
    list = await own();
    const lib = list.filter((f) => f.family === 'Liberation Serif');
    ok(lib.length === 3 && new Set(lib.map((f) => f.famKey)).size === 1, 'three faces form one family: ' + JSON.stringify(lib.map((f) => [f.label, f.weight, f.style])));
    ok(lib.some((f) => f.weight === '700' && f.style === 'normal') && lib.some((f) => f.weight === '400' && f.style === 'italic'), 'weight and italic read from the files');
    ok((await page.getByTestId('lib-font-own').count()) === 2, 'library shows one row per family');
    await page.waitForTimeout(300);
    const faces = await page.getByTestId('lib-font-own').filter({ hasText: 'Liberation Serif' }).getByTestId('lib-font-faces').innerText();
    ok(faces === 'Regular · Italic · Bold', 'faces listed under the family in order: ' + faces);
    // Fett nimmt den echten Bold-Schnitt (andere Laufweite als nur verbreitert)
    const widths = await page.evaluate(async ({ key, reg }) => {
      const { loadUserFontsFor } = await import('/src/library/userFonts.ts');
      await loadUserFontsFor(`"ZCF-${key}"`);
      const c = new OffscreenCanvas(10, 10).getContext('2d');
      const w = (font) => { c.font = font; return c.measureText('Zwiebelschneider Wg').width; };
      return { regular: w(`400 40px "ZCF-${key}"`), bold: w(`700 40px "ZCF-${key}"`), italic: w(`italic 400 40px "ZCF-${key}"`), boldOnlyRegularFace: w(`700 40px "ZCU-${reg}"`) };
    }, { key: lib[0].famKey, reg: lib.find((f) => f.weight === '400' && f.style === 'normal').id });
    ok(Math.abs(widths.bold - widths.regular) > 3 && Math.abs(widths.bold - widths.boldOnlyRegularFace) > 3, 'bold uses the real bold face ' + JSON.stringify(widths));
    ok(Math.abs(widths.italic - widths.regular) > 1, 'italic uses the italic face');
  } else console.log('     (Liberation-Schriften nicht gefunden, Schritt übersprungen)');

  // 4. anwenden: neuer Text mit eigener Schrift
  const fig = (await own()).find((f) => /figtree/i.test(f.label));
  await page.getByTestId('lib-font-own').filter({ hasText: fig.label }).locator('button').first().click();
  await page.waitForTimeout(1200);
  let fonts = await clipFonts();
  ok(fonts.length === 1 && fonts[0].includes(`ZCF-${fig.famKey}`) && fonts[0].includes('"Figtree"'), 'text clip uses the own family: ' + fonts[0]);
  const loaded = await page.evaluate((id) => document.fonts.check(`32px "ZCF-${id}"`), fig.famKey);
  ok(loaded, 'own font loaded for the preview');
  // Pixel: eigene Schrift zeichnet anders als die Ersatzschrift
  const differs = await page.evaluate((id) => {
    const draw = (f) => { const c = new OffscreenCanvas(400, 80); const x = c.getContext('2d'); x.font = `48px ${f}`; x.fillText('Zwiebel Wg', 4, 60); return x.getImageData(0, 0, 400, 80).data; };
    const a = draw(`"ZCF-${id}", monospace`), b = draw('monospace');
    let d = 0; for (let i = 3; i < a.length; i += 4) if (a[i] !== b[i]) d++;
    return d;
  }, fig.famKey);
  ok(differs > 200, 'own font actually renders (' + differs + ' pixels differ)');
  await page.screenshot({ path: S + 'fonts_lib.png' });

  // 5. Inspector: eigene Schrift steht oben in der Auswahl
  const opts = await page.locator('select').evaluateAll((ss) => ss.flatMap((s) => [...s.options].map((o) => o.textContent)).filter((t) => t.startsWith('★')));
  ok(opts.some((o) => o.includes(fig.label)), 'inspector lists own fonts: ' + JSON.stringify(opts));
  ok(await page.getByTestId('font-add').isVisible(), 'inspector has an add button');

  // 6. Export-Worker kann die Schrift selbst laden (liest IndexedDB im Worker)
  const inWorker = await page.evaluate(async (id) => {
    const src = `import('${location.origin}/src/library/fonts.ts').then(async (m) => { const r = await m.loadFontsFor(['"ZCF-${id}", sans-serif']); postMessage({ r, ok: self.fonts.check('20px "ZCF-${id}"') && [...self.fonts].some((f) => f.family === 'ZCF-${id}') }); }).catch((e) => postMessage({ err: String(e) }));`;
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })), { type: 'module' });
    return await new Promise((res) => { w.onmessage = (e) => res(e.data); setTimeout(() => res({ err: 'timeout' }), 15000); });
  }, fig.famKey);
  ok(inWorker.ok === true, 'export worker loads own font: ' + JSON.stringify(inWorker));

  // 7. Paket nimmt die Schrift mit, auch wenn sie auf dem Zielgerät fehlt
  const pk = await page.evaluate(async (id) => {
    const A = await import('/src/state/actions.ts');
    A.renameProject('Schriftprobe');
    const P = await import('/src/project/persistence.ts');
    await P.saveToIdb();
    await new Promise((r) => setTimeout(r, 1500));
    const { getProject } = await import('/src/state/projectStore.ts');
    const K = await import('/src/project/package.ts');
    const U = await import('/src/library/userFonts.ts');
    const b = await K.buildPackage(getProject().id);
    await U.removeUserFont(id);
    const gone = !(await U.getUserFont(id));
    const opened = await K.openPackage(b.file);
    return { gone, opened, back: !!(await U.getUserFont(id)), size: b.file.size };
  }, fig.id);
  ok(pk.gone && pk.opened && pk.back, 'package roundtrip restores the font ' + JSON.stringify(pk));

  // 8. Löschen mit Rückgängig
  await page.locator('button[title="Bibliothek"]').click().catch(() => {});
  await page.getByTestId('lib-sec-fonts').click().catch(() => {});
  await page.waitForTimeout(500);
  const n0 = await page.getByTestId('lib-font-own').count();
  const row = page.getByTestId('lib-font-own').filter({ hasText: fig.label });
  await row.hover();
  await row.getByTestId('lib-font-del').click();
  await page.waitForTimeout(500);
  ok((await page.getByTestId('lib-font-own').count()) === n0 - 1, 'font removed from the list');
  await page.getByRole('button', { name: 'Rückgängig' }).last().click();
  await page.waitForTimeout(800);
  ok((await page.getByTestId('lib-font-own').count()) === n0, 'undo brings it back');

  // 9. nach Neuladen: Schrift noch da, Text zeigt sie
  const total = (await own()).length;
  await page.reload();
  await page.waitForTimeout(3000);
  ok((await own()).length === total, 'fonts survive reload');
  const after = await page.evaluate(async (id) => { await new Promise((r) => setTimeout(r, 1000)); return [...document.fonts].some((f) => f.family === `ZCF-${id}` && f.status === 'loaded'); }, fig.famKey);
  ok(after, 'font loaded again after reload (font watch)');

  // 9b. Schrift aus der vorigen Version (ohne Familie) wird beim Laden ergänzt, alte Texte (ZCU-…) gehen weiter
  const legacy = await page.evaluate(async (id) => {
    const { idbGet, idbPut } = await import('/src/project/idb.ts');
    const U = await import('/src/library/userFonts.ts');
    const f = await idbGet('fonts', id);
    const { family, famKey, weight, style, ...old } = f;
    await idbPut('fonts', id, old);
    await U.refreshUserFonts();
    const again = await idbGet('fonts', id);
    const faces = await U.facesFor(U.userFontValue({ id }));
    return { famKey: again.famKey === famKey, family: again.family, faces: faces.length };
  }, fig.id);
  ok(legacy.famKey && legacy.family === 'Figtree' && legacy.faces === 1, 'older font records are upgraded; single-face values still resolve ' + JSON.stringify(legacy));

  // 10. Englisch
  const en = await page.evaluate(async () => { const { t } = await import('/src/i18n/index.ts'); const { useUiStore } = await import('/src/state/uiStore.ts'); useUiStore.setState({ lang: 'en' }); return t('font.own'); });
  ok(/own|your/i.test(en), 'english label: ' + en);
  await browser.close();
})();
