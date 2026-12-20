// Live teilen: Wer eine eigene Schrift nicht hat, bekommt sie automatisch vom Mitarbeitenden
const { OUT: S, ROOT, BASE } = require('../env.cjs');
const { startRelay } = require('../relay.cjs');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const ok = (c, m) => { console.log((c ? 'OK  ' : 'FAIL') + ' ' + m); if (!c) process.exitCode = 1; };
const waitEval = async (page, fn, arg, timeout = 60000) => { const t = Date.now(); for (;;) { const v = await page.evaluate(fn, arg).catch(() => false); if (v) return v; if (Date.now() - t > timeout) return false; await page.waitForTimeout(300); } };
const LIB = '/usr/share/fonts/truetype/liberation/';
const FILES = ['LiberationSerif-Regular.ttf', 'LiberationSerif-Bold.ttf', 'LiberationSerif-Italic.ttf'].map((f) => LIB + f).filter((f) => fs.existsSync(f));
if (!FILES.length) FILES.push(path.join(ROOT, 'node_modules/@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2'));
(async () => {
  const relay = process.env.ZC_RELAY ? { url: process.env.ZC_RELAY, close() {} } : await startRelay();
  const browser = await chromium.launch();
  const mk = async (name) => {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log(`[${name} pageerror]`, e.message));
    await page.addInitScript(({ nm, url }) => {
      if (!sessionStorage.getItem('init')) {
        localStorage.clear();
        indexedDB.deleteDatabase('zwiebelcutter');
        sessionStorage.setItem('init', '1');
      }
      localStorage.setItem('zc.intro', '{"welcome":1,"tour":1}');
      localStorage.setItem('zc.ui', JSON.stringify({ homeOnStart: false }));
      localStorage.setItem('zc.collab.relays', url);
      localStorage.setItem('zc.collab.name', nm);
    }, { nm: name, url: relay.url });
    return page;
  };
  const A = await mk('Anna');
  await A.goto(BASE);
  await A.waitForTimeout(2000);
  // Anna: Schriften hinzufügen, Text in der Familie
  const files = FILES.map((f) => ({ name: path.basename(f), b64: fs.readFileSync(f).toString('base64') }));
  const fam = await A.evaluate(async (files) => {
    const A_ = await import('/src/state/fontImport.ts');
    const list = await A_.addFontFiles(files.map((f) => new File([Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))], f.name)));
    const U = await import('/src/library/userFonts.ts');
    const Ac = await import('/src/state/actions.ts');
    const { getTimeline } = await import('/src/state/projectStore.ts');
    Ac.addTextClip('Zwiebel');
    const id = Object.keys(getTimeline().clips)[0];
    const value = U.familyValue(list[0]);
    Ac.updateClips([id], 'x', (c) => ({ ...c, text: { ...c.text, fontFamily: value, fontWeight: 700 } }));
    return { value, key: list[0].famKey, n: list.length, family: list[0].family };
  }, files);
  ok(fam.n === FILES.length, `Anna added ${fam.n} face(s) of ${fam.family}`);
  const link = await A.evaluate(async () => (await import('/src/collab/session.ts')).startSession());
  ok(/#/.test(link), 'invite link created');

  // Ben tritt bei – ohne die Schrift
  const B = await mk('Ben');
  await B.goto(link);
  await B.waitForTimeout(1500);
  await B.getByRole('button', { name: 'Beitreten' }).click();
  const live = await waitEval(B, async () => (await import('/src/state/collabStore.ts')).useCollabStore.getState().status === 'live', null, 60000);
  ok(live, 'Ben is live');
  const got = await waitEval(B, async (n) => {
    const U = await import('/src/library/userFonts.ts');
    return U.useUserFonts.getState().list.length >= n && U.useUserFonts.getState().list.length;
  }, fam.n, 30000);
  ok(got === fam.n, `Ben received all ${fam.n} face(s) automatically (${got})`);
  const loaded = await waitEval(B, (key) => document.fonts.check(`bold 30px "ZCF-${key}"`) && [...document.fonts].some((f) => f.family === `ZCF-${key}` && f.status === 'loaded'), fam.key, 15000);
  ok(loaded, 'font loaded on Ben’s side for the preview');
  ok(await B.getByText(/Schrift „.*“ empfangen/).first().isVisible().catch(() => false), 'toast on receive');
  const sameKey = await B.evaluate(async (key) => (await import('/src/library/userFonts.ts')).useUserFonts.getState().list.every((f) => f.famKey === key), fam.key);
  ok(sameKey, 'received faces form the same family');
  await B.screenshot({ path: S + 'fontcollab_B.png' });

  // Ben kann die Familie auch für neue Texte nutzen (steht in der Auswahl)
  const opt = await B.evaluate(async () => {
    const U = await import('/src/library/userFonts.ts');
    return U.groupFamilies(U.useUserFonts.getState().list).map((g) => g.family);
  });
  ok(opt.includes(fam.family), 'family available for Ben: ' + JSON.stringify(opt));

  await browser.close();
  relay.close();
})();
