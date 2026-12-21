const { OUT: S, MEDIA, BASE, SLOW } = require('../env.cjs');
const { chromium } = require('playwright');
const fs = require('fs');
// Export liefert immer eine echte MP4-Datei: richtige Endung, richtiger Typ, gültiger Inhalt –
// auch bei Projektnamen mit Sonderzeichen oder eingetippter Endung.
const ok = (c, m) => { console.log((c ? 'OK  ' : 'FAIL') + ' ' + m); if (!c) process.exitCode = 1; };
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.addInitScript(() => {
    delete window.showOpenFilePicker;
    delete window.showSaveFilePicker;
    if (sessionStorage.getItem('init')) return;
    sessionStorage.setItem('init', '1');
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
  await page.evaluate(async () => {
    const { getProject, useProjectStore } = await import('/src/state/projectStore.ts');
    const A = await import('/src/state/actions.ts');
    A.insertMedia([Object.keys(getProject().media)[0]], 0);
    const { getTimeline } = await import('/src/state/projectStore.ts');
    const tl = getTimeline();
    A.updateClips(Object.keys(tl.clips), 'x', (c) => ({ ...c, duration: Math.min(c.duration, 45) }));
    void useProjectStore;
    (await import('/src/state/uiStore.ts')).ui().set({ page: 'export', dialog: null });
  });
  await page.waitForTimeout(800);

  // Der Test-Chromium kann kein AAC kodieren → MP4 mit Opus-Ton (gleicher Speicherweg wie im echten Export)
  const run = async (name, label) => {
    const [dl] = await Promise.all([
      page.waitForEvent('download', { timeout: 120000 * SLOW }),
      page.evaluate(async (fileName) => {
        const { getProject } = await import('/src/state/projectStore.ts');
        const { startExport } = await import('/src/export/exporter.ts');
        const p = getProject();
        void startExport(p, { format: 'mp4', videoCodec: 'avc', audioCodec: 'opus', width: 640, height: 360, fps: 30, bitrate: null, quality: 'low', audioBitrate: 128000, includeAudio: true, range: 'all', hardware: 'no-preference', fit: 'contain', fileName }, false);
      }, name),
    ]);
    const file = S + 'exportfile_' + label;
    await dl.saveAs(file);
    const buf = fs.readFileSync(file);
    const ftyp = buf.subarray(4, 8).toString('latin1');
    const fn = dl.suggestedFilename();
    const type = await page.evaluate(async () => (await import('/src/export/exporter.ts')).lastExportBlob()?.type);
    console.log(label, JSON.stringify(fn), buf.length, ftyp, type);
    await page.waitForTimeout(500);
    return { fn, size: buf.length, ftyp, type };
  };

  const a = await run('Mein Video', 'plain');
  ok(a.fn === 'Mein Video.mp4', 'Name mit Endung .mp4');
  ok(a.ftyp === 'ftyp' && a.size > 10000, 'Inhalt ist ein MP4 (ftyp)');
  ok(a.type === 'video/mp4', 'Dateityp video/mp4');

  const b = await run('Teil 1/2: Urlaub...', 'special');
  ok(b.fn === 'Teil 1 2 Urlaub.mp4', 'Sonderzeichen und Punkte am Ende bereinigt');
  ok(b.ftyp === 'ftyp', 'Sonderzeichen-Export ist MP4');

  const c = await run('Clip.mp4', 'typed');
  ok(c.fn === 'Clip.mp4', 'Eingetippte Endung wird nicht verdoppelt');

  const d = await run('', 'empty');
  ok(d.fn === 'ZwiebelCutter-Export.mp4', 'Leerer Name bekommt einen Ersatznamen');

  await browser.close();
})();
