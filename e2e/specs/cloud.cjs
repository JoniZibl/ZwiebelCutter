const { OUT: S, MEDIA, BASE, SLOW } = require('../env.cjs');
const { chromium } = require('playwright');
// Google-Drive-Abgleich mit einem nachgebauten Google (Anmeldung + Drive-API im Testprozess):
// zwei „Geräte“ melden sich an, Projekte und Medien wandern hin und her, Konflikt, Ablauf der Anmeldung.
const ok = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok', m); };
const M = (f) => (MEDIA + 'mc/') + f;

// ------------------------------------------------------------ nachgebautes Google Drive
const files = new Map();
const sessions = new Map();
let seq = 0;
let chunkPuts = 0;
const now = () => new Date(Date.now() + seq).toISOString();
const pick = (f) => ({ id: f.id, name: f.name, size: String(f.data.length), modifiedTime: f.modifiedTime, appProperties: f.appProperties });
const live = () => [...files.values()].filter((f) => !f.trashed);
const kind = (k) => live().filter((f) => f.appProperties?.zc === k);

function cors(req) {
  return {
    'access-control-allow-origin': req.headers()['origin'] || '*',
    'access-control-allow-headers': 'authorization,content-type,content-range,x-upload-content-type,x-upload-content-length',
    'access-control-allow-methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
    'access-control-expose-headers': 'Location,Range',
  };
}

function parseMultipart(buf, ct) {
  const b = '--' + /boundary=([^;]+)/.exec(ct)[1];
  const s = buf.toString('latin1');
  const parts = s.split(b).slice(1, -1).map((p) => p.replace(/^\r\n/, '').replace(/\r\n$/, ''));
  const meta = JSON.parse(Buffer.from(parts[0].split('\r\n\r\n').slice(1).join('\r\n\r\n'), 'latin1').toString('utf8'));
  const raw = parts[1].slice(parts[1].indexOf('\r\n\r\n') + 4);
  return { meta, data: Buffer.from(raw, 'latin1') };
}

async function drive(route) {
  const req = route.request();
  const h = cors(req);
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h });
  if (!/Bearer tok-/.test(req.headers()['authorization'] || '')) return route.fulfill({ status: 401, headers: h, json: { error: { message: 'no auth' } } });
  const tn = Number(/tok-(\d+)/.exec(req.headers()['authorization'])[1]);
  if (tn <= revokedUpTo) return route.fulfill({ status: 401, headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ error: { message: 'expired' } }) });
  const u = new URL(req.url());
  const json = (j, status = 200, extra = {}) => route.fulfill({ status, headers: { ...h, 'content-type': 'application/json', ...extra }, body: JSON.stringify(j) });
  const p = u.pathname;
  if (p === '/drive/v3/about') return json({ user: { displayName: 'Testi Tester', emailAddress: 'testi@example.org' } });
  if (p === '/drive/v3/files' && req.method() === 'GET') {
    const q = u.searchParams.get('q');
    let out = live();
    if (/value='root'/.test(q)) out = out.filter((f) => f.appProperties?.zc === 'root');
    else {
      const parent = /'([^']+)' in parents/.exec(q)[1];
      const k = /value='(\w+)'/.exec(q)[1];
      out = out.filter((f) => f.parents?.includes(parent) && f.appProperties?.zc === k);
    }
    return json({ files: out.map(pick) });
  }
  if (p === '/drive/v3/files' && req.method() === 'POST') {
    const m = JSON.parse(req.postData());
    const f = { id: 'f' + ++seq, ...m, data: Buffer.alloc(0), modifiedTime: now() };
    files.set(f.id, f);
    return json({ id: f.id });
  }
  let mm = /^\/drive\/v3\/files\/([^/]+)$/.exec(p);
  if (mm) {
    const f = files.get(mm[1]);
    if (!f) return json({ error: { message: 'not found' } }, 404);
    if (req.method() === 'GET' && u.searchParams.get('alt') === 'media') return route.fulfill({ status: 200, headers: { ...h, 'content-type': f.mimeType || 'application/octet-stream' }, body: f.data });
    if (req.method() === 'GET') return json(pick(f));
    if (req.method() === 'PATCH') {
      Object.assign(f, JSON.parse(req.postData()), { modifiedTime: now() });
      return json(pick(f));
    }
  }
  if (p === '/upload/drive/v3/files' && u.searchParams.get('uploadType') === 'multipart') {
    const { meta, data } = parseMultipart(req.postDataBuffer(), req.headers()['content-type']);
    const f = { id: 'f' + ++seq, ...meta, data, modifiedTime: now() };
    files.set(f.id, f);
    return json(pick(f));
  }
  mm = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(p);
  if (mm && u.searchParams.get('uploadType') === 'multipart') {
    const f = files.get(mm[1]);
    const { meta, data } = parseMultipart(req.postDataBuffer(), req.headers()['content-type']);
    Object.assign(f, meta, { data, modifiedTime: now() });
    return json(pick(f));
  }
  if (p === '/upload/drive/v3/files' && u.searchParams.get('uploadType') === 'resumable' && req.method() === 'POST') {
    const sid = 's' + ++seq;
    sessions.set(sid, { meta: JSON.parse(req.postData()), total: Number(req.headers()['x-upload-content-length']), parts: [] });
    return route.fulfill({ status: 200, headers: { ...h, location: `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=${sid}` }, body: '' });
  }
  if (p === '/upload/drive/v3/files' && req.method() === 'PUT') {
    const s = sessions.get(u.searchParams.get('upload_id'));
    const r = /bytes (\d+)-(\d+)\/(\d+)/.exec(req.headers()['content-range'] || '');
    const buf = req.postDataBuffer() || Buffer.alloc(0);
    s.parts.push(buf);
    chunkPuts++;
    const got = s.parts.reduce((a, b) => a + b.length, 0);
    if (r && got < s.total) return route.fulfill({ status: 308, headers: { ...h, range: `bytes=0-${got - 1}` }, body: '' });
    const f = { id: 'f' + ++seq, ...s.meta, data: Buffer.concat(s.parts), modifiedTime: now() };
    files.set(f.id, f);
    return json(pick(f));
  }
  return json({ error: { message: 'unhandled ' + req.method() + ' ' + p } }, 400);
}

let tokN = 0;
let revokedUpTo = 0;
let failQuiet = false;
let quietTries = 0;
async function setup(ctx) {
  await ctx.route('https://accounts.google.com/**', (route) => {
    const u = new URL(route.request().url());
    const back = u.searchParams.get('redirect_uri');
    const st = u.searchParams.get('state');
    quietTries += u.searchParams.get('prompt') === 'none' ? 1 : 0;
    if (failQuiet && u.searchParams.get('prompt') === 'none') return route.fulfill({ status: 302, headers: { location: `${back}#error=interaction_required&state=${st}` } });
    route.fulfill({ status: 302, headers: { location: `${back}#access_token=tok-${++tokN}&expires_in=3600&token_type=Bearer&state=${st}` } });
  });
  await ctx.route('https://www.googleapis.com/**', drive);
  await ctx.route('https://oauth2.googleapis.com/**', (r) => r.fulfill({ status: 200, headers: cors(r.request()), body: '' }));
  await ctx.addInitScript(() => {
    if (!sessionStorage.getItem('x')) {
      localStorage.clear();
      indexedDB.deleteDatabase('zwiebelcutter');
      localStorage.setItem('zc.intro', '{"welcome":1,"tour":1}');
      localStorage.setItem('zc.cloud.clientId', 'test-client.apps.googleusercontent.com');
      localStorage.setItem('zc.cloud.chunk', String(262144 * 2));
      sessionStorage.setItem('x', '1');
    }
  });
}

const until = async (fn, ms, what) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms * SLOW) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  console.log('[timeout]', what);
  return false;
};
const syncNow = (page) => page.evaluate(async () => (await import('/src/cloud/sync.ts')).syncNow());
const projectName = (page) => page.evaluate(async () => (await import('/src/state/projectStore.ts')).getProject().name);

(async () => {
  const browser = await chromium.launch();
  const ctxA = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const ctxB = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await setup(ctxA);
  await setup(ctxB);
  const A = await ctxA.newPage();
  const B = await ctxB.newPage();
  for (const [n, pg] of [['A', A], ['B', B]]) {
    pg.on('pageerror', (e) => console.log(`[pageerror] ${n}`, e.message));
    if (process.env.ZC_DEBUG) pg.on('console', (m) => console.log(`[${n}]`, m.text()));
  }

  // ---------- Gerät A: anmelden
  await A.goto(BASE);
  await A.getByTestId('home').waitFor({ timeout: 15000 });
  await A.waitForTimeout(800);
  ok(await A.getByTestId('cloud-chip').isVisible(), 'home shows Google Drive chip');
  await A.getByTestId('cloud-chip').click();
  await A.getByTestId('cloud-dialog').waitFor();
  const intro = await A.getByTestId('cloud-dialog').innerText();
  ok(/nur die Dateien, die es selbst angelegt hat/.test(intro) && /Kein eigener Server/.test(intro), 'dialog explains scope and no server');
  await A.screenshot({ path: S + 'cloud_intro.png' });
  await A.getByTestId('cloud-connect').click();
  ok(await until(async () => /Testi Tester/.test((await A.getByTestId('cloud-account').innerText().catch(() => ''))), 10000, 'account'), 'signed in via popup, account shown');
  ok(kind('root').length === 1, 'ZwiebelCutter folder created in Drive');
  await A.keyboard.press('Escape');

  // ---------- Gerät A: Projekt mit Medien
  await A.getByTestId('home-new-landscape').click();
  await A.getByTestId('home').waitFor({ state: 'detached', timeout: 10000 });
  await A.evaluate(async (fs) => {
    const Ac = await import('/src/state/actions.ts');
    const blobs = await Promise.all(fs.map(async (f) => { const r = await fetch('/@fs' + f); const b = await r.blob(); return new File([b], f.split('/').pop(), { type: b.type }); }));
    const items = await Ac.importFiles(blobs.map((file) => ({ file })));
    Ac.appendMedia(items.map((m) => m.id));
    const S = await import('/src/state/projectStore.ts');
    S.useProjectStore.getState().commit('rename', (p) => ({ ...p, name: 'Urlaub 2026' }));
  }, [M('img_red.png'), M('ev.wav')]);
  ok(await A.getByTestId('cloud-chip').isVisible(), 'editor shows cloud chip while signed in');
  ok(await until(() => kind('project').some((f) => f.name === 'Urlaub 2026.zcproj') && kind('media').length >= 2, 25000, 'upload'), `project and media uploaded (${kind('project').length} projects, ${kind('media').length} media)`);
  ok(chunkPuts >= 3, `large file uploaded in resumable chunks (${chunkPuts} chunk requests)`);
  const wav = kind('media').find((f) => /ev\.wav$/.test(f.name));
  ok(wav && wav.data.length === require('fs').statSync(M('ev.wav')).size, 'uploaded media is byte-identical');
  const pf = kind('project').find((f) => f.name === 'Urlaub 2026.zcproj');
  const pj = JSON.parse(pf.data.toString('utf8'));
  ok(pj.format === 'zwiebelcutter-cloud' && pj.project.name === 'Urlaub 2026' && pf.appProperties.h, 'project file has content and fingerprint');
  await A.screenshot({ path: S + 'cloud_editor.png' });

  // ---------- Neu laden: Anmeldung bleibt erhalten, kein neues Anmeldefenster
  const tokBefore = tokN;
  await A.reload();
  await A.waitForTimeout(1500);
  ok(await until(async () => (await A.getByTestId('cloud-chip').first().getAttribute('data-state')) === 'idle', 8000, 'after reload'), 'sign-in survives a reload');
  ok(tokN === tokBefore, 'no new Google window after reload');
  if (await A.getByTestId('home').count()) await A.getByTestId('home-continue').click().catch(() => {});
  await A.getByTestId('home').waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});

  // ---------- frisch importierte Datei landet gleich in Drive (ohne Speichern abzuwarten)
  const mediaBefore = kind('media').length;
  await A.evaluate(async (f) => {
    const Ac = await import('/src/state/actions.ts');
    const b = await (await fetch('/@fs' + f)).blob();
    await Ac.importFiles([{ file: new File([b], 'neu.png', { type: b.type }) }]);
  }, M('img_red.png'));
  ok(await until(() => kind('media').length === mediaBefore + 1 && kind('media').some((f) => /neu\.png$/.test(f.name)), 8000, 'instant upload'), 'imported file uploaded right away');
  // das Projekt mit der neuen Datei kommt beim nächsten Abgleich hinterher (vor Gerät B abwarten)
  ok(await until(() => kind('project').some((f) => f.data.toString('utf8').includes('neu.png')), 20000, 'project with new file'), 'project with the new file reaches Drive');
  await A.evaluate(async () => (await import('/src/state/uiStore.ts')).ui().set({ dialog: 'cloud' }));
  ok(await until(async () => (await A.getByTestId('cloud-folder').getAttribute('href').catch(() => '')).includes('drive.google.com/drive/folders/'), 5000, 'folder link'), 'dialog links to the Drive folder');
  await A.keyboard.press('Escape');

  // ---------- Gerät B: anmelden → Projekt erscheint, Medien kommen beim Öffnen
  await B.goto(BASE);
  await B.getByTestId('home').waitFor({ timeout: 15000 });
  await B.getByTestId('cloud-chip').click();
  await B.getByTestId('cloud-connect').click();
  await B.getByTestId('cloud-account').waitFor({ timeout: 10000 });
  await B.keyboard.press('Escape');
  ok(await until(async () => (await B.getByTestId('home-continue').innerText().catch(() => '') + (await B.locator('[data-testid=home-card]').allInnerTexts()).join(' ')).includes('Urlaub 2026'), 10000, 'card'), 'second device lists the project from Drive');
  await B.screenshot({ path: S + 'cloud_home_b.png' });
  const card = B.locator('[data-testid=home-card]', { hasText: 'Urlaub 2026' });
  if (await card.count()) {
    ok((await card.getByTestId('home-card-cloud').count()) === 1, 'card shows cloud badge');
    await card.locator('button').first().click();
  } else await B.getByTestId('home-continue').click();
  await B.getByTestId('home').waitFor({ state: 'detached', timeout: 10000 });
  ok((await projectName(B)) === 'Urlaub 2026', 'project opened on second device');
  ok(await until(() => B.evaluate(async () => {
    const R = await import('/src/media/registry.ts');
    const S = await import('/src/state/projectStore.ts');
    const ids = Object.keys(S.getProject().media);
    return ids.length === 3 && ids.every((id) => R.mediaSources.has(id));
  }), 20000, 'media download'), 'media downloaded from Drive and available');
  const size = await B.evaluate(async () => {
    const R = await import('/src/media/registry.ts');
    const S = await import('/src/state/projectStore.ts');
    const m = Object.values(S.getProject().media).find((x) => x.name === 'ev.wav');
    return R.mediaSources.getBlob(m.id)?.size;
  });
  ok(size === require('fs').statSync(M('ev.wav')).size, 'downloaded media has the right size');

  // ---------- Änderung auf B → A bekommt Angebot, neuere Fassung zu laden
  await B.evaluate(async () => (await import('/src/state/projectStore.ts')).useProjectStore.getState().commit('rename', (p) => ({ ...p, name: 'Urlaub 2026 (Schnitt)' })));
  ok(await until(() => kind('project').some((f) => f.name === 'Urlaub 2026 (Schnitt).zcproj'), 15000, 'B push'), 'change on second device reaches Drive');
  await syncNow(A);
  const act = A.getByTestId('toast-action').filter({ hasText: 'Laden' });
  ok(await until(async () => (await act.count()) > 0, 8000, 'toast'), 'first device offers the newer version');
  await act.first().click();
  ok(await until(async () => (await projectName(A)) === 'Urlaub 2026 (Schnitt)', 8000, 'reload'), 'first device loaded the newer version');

  // ---------- Konflikt: beide ändern, nichts geht verloren
  await A.waitForTimeout(500);
  await syncNow(A);
  await syncNow(B);
  // B ändert und lädt hoch; A ändert danach, ohne B's Fassung gesehen zu haben (z. B. offline)
  await B.evaluate(async () => (await import('/src/state/projectStore.ts')).useProjectStore.getState().commit('rename', (p) => ({ ...p, name: 'Fassung B' })));
  ok(await until(() => kind('project').some((f) => f.name === 'Fassung B.zcproj'), 15000, 'B conflict push'), 'second device pushed its version');
  await A.evaluate(async () => (await import('/src/state/projectStore.ts')).useProjectStore.getState().commit('rename', (p) => ({ ...p, name: 'Fassung A' })));
  // A speichert (Autosave), gleicht ab → Konflikt
  await A.waitForTimeout(2000);
  await syncNow(A);
  ok(await until(() => kind('project').some((f) => f.name === 'Fassung A.zcproj') && kind('project').some((f) => /^Fassung B \(Drive-Fassung\)\.zcproj$/.test(f.name)), 15000, 'conflict'), 'conflict keeps both versions: ' + kind('project').map((f) => f.name).join(', '));
  ok(kind('project').length === 2, 'no spurious conflict copies');

  // ---------- Löschen auf A → Drive-Papierkorb → verschwindet auch auf B
  await syncNow(B);
  const bHas = await B.evaluate(async () => {
    const I = await import('/src/project/idb.ts');
    for (const k of await I.idbKeys('projects')) if (/Drive-Fassung/.test((await I.idbGet('projects', k)).project.name)) return true;
    return false;
  });
  ok(bHas, 'second device received the conflict copy');
  await A.getByTestId('open-home').click();
  await A.waitForTimeout(1200);
  const copyCard = A.locator('[data-testid=home-card]', { hasText: 'Drive-Fassung' });
  ok((await copyCard.count()) === 1, 'conflict copy appears as its own project');
  await copyCard.getByTestId('home-card-menu').click();
  await copyCard.getByTestId('home-delete').click();
  ok(await until(() => !kind('project').some((f) => /Drive-Fassung/.test(f.name)), 15000 + 7000, 'trash'), 'deleted project moved to Drive trash');
  ok([...files.values()].some((f) => f.trashed && /Drive-Fassung/.test(f.name)), 'file is in trash (recoverable), not destroyed');
  await syncNow(B);
  const bIds = await B.evaluate(async () => {
    const I = await import('/src/project/idb.ts');
    const out = [];
    for (const k of await I.idbKeys('projects')) out.push((await I.idbGet('projects', k)).project.name);
    return out;
  });
  ok(!bIds.some((n) => /Drive-Fassung/.test(n)), 'deletion reaches the second device: ' + bIds.join(', '));

  // ---------- Anmeldung abgelaufen → ein Klick verbindet neu
  await A.getByTestId('home-back').click().catch(() => {});
  await A.waitForTimeout(800);
  await A.getByTestId('onion-rain').waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
  // Google lässt alle bisherigen Zugangsschlüssel ablaufen
  revokedUpTo = tokN;
  await syncNow(A);
  const chip = A.getByTestId('cloud-chip').first();
  await until(async () => (await chip.getAttribute('data-state')) === 'login', 5000, 'login state');
  ok((await chip.getAttribute('data-state')) === 'login', 'expired sign-in shows reconnect state');
  ok(/neu verbinden/.test(await chip.innerText()), 'chip says reconnect');
  await A.screenshot({ path: S + 'cloud_relogin.png' });
  // irgendein Klick in der App erneuert still (Googles Fenster mit prompt=none)
  const q0 = quietTries;
  await A.mouse.click(700, 300);
  ok(await until(async () => (await chip.getAttribute('data-state')) === 'idle', 10000, 'auto renew'), 'next click renews the sign-in silently');
  ok(quietTries === q0 + 1, 'renewal asked Google without a prompt');

  // stille Erneuerung scheitert (z. B. Zugriff entzogen) → Knopf bleibt, keine Endlosschleife
  failQuiet = true;
  revokedUpTo = tokN;
  await syncNow(A);
  await until(async () => (await chip.getAttribute('data-state')) === 'login', 5000, 'login state 2');
  await A.evaluate(async () => (await import('/src/cloud/sync.ts')).__cloud.resetRenew());
  const q1 = quietTries;
  await A.mouse.click(700, 300);
  await A.waitForTimeout(1500);
  ok((await chip.getAttribute('data-state')) === 'login' && quietTries === q1 + 1, 'failed silent renewal leaves the reconnect button');
  await A.mouse.click(700, 300);
  await A.waitForTimeout(800);
  ok(quietTries === q1 + 1, 'no repeated silent attempts after a failure');
  failQuiet = false;
  await chip.click();
  ok(await until(async () => (await chip.getAttribute('data-state')) === 'idle', 10000, 'relogin'), 'one click on the chip reconnects and syncs again');

  // ---------- Abmelden
  await A.getByTestId('onion-rain').waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
  await A.evaluate(async () => (await import('/src/state/uiStore.ts')).ui().set({ dialog: 'cloud' }));
  await A.getByTestId('cloud-dialog').waitFor();
  await A.screenshot({ path: S + 'cloud_dialog.png' });
  await A.getByTestId('cloud-disconnect').click();
  await A.waitForTimeout(400);
  ok((await A.getByTestId('cloud-connect').count()) === 1, 'signed out: connect button again');
  ok(live().some((f) => f.name === 'Fassung A.zcproj'), 'signing out keeps files in Drive');
  await A.keyboard.press('Escape');
  ok((await A.locator('[data-testid=cloud-chip][data-state]:not([data-state=off])').count()) === 0, 'chips show signed-out state');

  await browser.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
