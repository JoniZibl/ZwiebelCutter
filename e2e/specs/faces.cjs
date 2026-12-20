const { MEDIA, BASE } = require('../env.cjs');
const { chromium } = require('playwright');
const Z = MEDIA + 'mc/';
const ok = (c, m) => { console.log((c ? 'OK  ' : 'FAIL') + ' ' + m); if (!c) process.exitCode = 1; };
// Gesichter statt Bildmitte: Plattform-Ausschnitt folgt dem Gesicht, Zooms beim Sprechen
// zielen aufs Gesicht, Proxies ungenutzter Medien werden gelöscht.
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.addInitScript(() => {
    if (sessionStorage.getItem('init')) return;
    sessionStorage.setItem('init', '1');
    delete window.showOpenFilePicker;
    localStorage.clear();
    indexedDB.deleteDatabase('zwiebelcutter');
    localStorage.setItem('zc.intro', '{"welcome":1,"tour":1}');
    localStorage.setItem('zc.ui', JSON.stringify({ homeOnStart: false }));
  });
  await page.goto(BASE);
  await page.waitForTimeout(2000);
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: /Importieren/ }).first().click()]);
  await fc.setFiles([Z + 'person.mp4', Z + 'talk.mp4']);
  await page.waitForFunction(async () => {
    const { getProject } = await import('/src/state/projectStore.ts');
    const m = Object.values(getProject().media);
    return m.length === 2 && m.every((x) => x.width > 0);
  }, null, { timeout: 20000 });

  // 1. echte Gesichtssuche: das Porträt wandert in person.mp4 nach rechts
  const path = await page.evaluate(async () => {
    const A = await import('/src/state/actions.ts');
    const { getProject } = await import('/src/state/projectStore.ts');
    const person = Object.values(getProject().media).find((m) => m.name.startsWith('person'));
    A.appendMedia([person.id]);
    const { faceCropPath } = await import('/src/state/platformCrop.ts');
    return faceCropPath();
  });
  ok(Array.isArray(path) && path.length >= 2, 'faces found in person.mp4: ' + (path ? path.length : 'null') + ' keys');
  if (path) {
    const first = path[0].u, last = path[path.length - 1].u;
    ok(last > first + 0.05, `crop moves right with the face: u ${first.toFixed(2)} → ${last.toFixed(2)}`);
  }

  // 2. Export 9:16 mit und ohne Gesicht folgen: mit Gesicht weniger grüner Hintergrund
  const green = await page.evaluate(async (path) => {
    const { getProject } = await import('/src/state/projectStore.ts');
    const q = await import('/src/export/queue.ts');
    const p = getProject();
    const mk = (extra) => ({ format: 'webm', videoCodec: 'vp9', audioCodec: 'opus', width: 270, height: 480, fps: p.settings.fps, bitrate: 2e6, quality: 'high', audioBitrate: 128000, includeAudio: false, range: 'all', hardware: 'no-preference', fit: 'cover', fileName: 'x', ...extra });
    q.useQueueStore.setState({ jobs: [] });
    q.addJob(p, mk({}), 'mittig');
    q.addJob(p, mk({ cropPath: path }), 'gesicht');
    await q.runQueue();
    const out = [];
    for (const j of q.useQueueStore.getState().jobs) {
      if (!j.result) { out.push({ err: j.error || j.status }); continue; }
      const v = document.createElement('video');
      v.muted = true;
      v.src = URL.createObjectURL(j.result.blob);
      await new Promise((r) => (v.onloadeddata = r));
      // Anfang und Ende: dort steht das Gesicht links bzw. rechts, mittig zeigt Hintergrund
      let n = 0;
      for (const at of [0.2, 3.7]) {
        v.currentTime = at;
        await new Promise((r) => (v.onseeked = r));
        const c = document.createElement('canvas');
        c.width = 90; c.height = 160;
        const g = c.getContext('2d');
        g.drawImage(v, 0, 0, 90, 160);
        const d = g.getImageData(0, 0, 90, 160).data;
        for (let i = 0; i < d.length; i += 4) if (d[i + 1] > 100 && d[i + 1] > d[i] * 1.6 && d[i + 1] > d[i + 2] * 1.4) n++;
      }
      out.push({ w: v.videoWidth, h: v.videoHeight, green: n / (2 * 90 * 160) });
    }
    return out;
  }, path);
  console.log('   export', JSON.stringify(green));
  ok(green.length === 2 && green.every((g) => g.w === 270 && g.h === 480), 'both 9:16 exports finished');
  if (green.length === 2 && green[0].green !== undefined) ok(green[1].green < green[0].green - 0.1, `face crop shows less background (${green[1].green.toFixed(2)} < ${green[0].green.toFixed(2)})`);

  // 3. Zooms beim Sprechen mit festgelegten Gesichtspunkten (rechts oben)
  const pz = await page.evaluate(async () => {
    const { getProject, useProjectStore, getTimeline } = await import('/src/state/projectStore.ts');
    const V = await import('/src/state/vision.ts');
    V.setFaceProvider(async (_id, _b, t0, t1) => {
      const pts = [];
      for (let t = t0; t <= t1; t += 0.2) pts.push({ t, x: 0.8, y: 0.35, w: 0.1, h: 0.15 });
      return pts;
    });
    const talk = Object.values(getProject().media).find((m) => m.name.startsWith('talk'));
    const words = [];
    const say = (txt, t) => txt.split(' ').forEach((w, i) => words.push([w, t + i * 0.3, t + i * 0.3 + 0.25]));
    say('Das ist der erste Satz.', 0.2);
    say('Hier kommt ein zweiter Satz.', 2.5);
    say('Und noch ein dritter Satz!', 5.2);
    useProjectStore.getState().commit('w', (pr) => ({ ...pr, media: { ...pr.media, [talk.id]: { ...pr.media[talk.id], transcript: { words, lang: 'de', model: 'test' } } } }));
    // nur talk auf der Zeitleiste
    useProjectStore.getState().commitTimeline('clear', (t) => ({ ...t, clips: {} }));
    const A = await import('/src/state/actions.ts');
    A.appendMedia([talk.id]);
    const M = await import('/src/state/magic13.ts');
    const clipOf = () => Object.values(getTimeline().clips).find((c) => c.mediaId === talk.id && c.kind === 'media' && getTimeline().tracks.find((t) => t.id === c.trackId)?.kind === 'video');
    await M.punchZooms({ strength: 0.12, smooth: false, faces: true });
    const c = clipOf();
    const kf = c.keyframes || {};
    const W = getProject().settings.width, H = getProject().settings.height;
    const sw = talk.width * Math.min(W / talk.width, H / talk.height) * c.props.scaleX;
    const sx = (kf.scaleX || kf.scale || []);
    const xs = kf.x || [];
    // Gesicht bleibt an derselben Stelle: x + (0.8 - 0.5) * sw * z ist konstant
    const fixed = xs.map((k) => {
      const z = (sx.find((s) => s.frame === k.frame) || { value: 1 }).value / c.props.scaleX;
      return k.value + 0.3 * sw * z;
    });
    const res = { scaleKeys: sx.length, xKeys: xs.length, yKeys: (kf.y || []).length, fixed };
    M.clearPunchZooms();
    const c2 = clipOf();
    res.afterClear = { x: (c2.keyframes?.x || []).length, scale: (c2.keyframes?.scaleX || c2.keyframes?.scale || []).length };
    await M.punchZooms({ strength: 0.12, smooth: false, faces: false });
    res.noFaceX = (clipOf().keyframes?.x || []).length;
    res.noFaceScale = (clipOf().keyframes?.scaleX || clipOf().keyframes?.scale || []).length;
    M.clearPunchZooms();
    V.setFaceProvider(null);
    return res;
  });
  console.log('   zooms', JSON.stringify({ ...pz, fixed: pz.fixed.map((v) => Math.round(v)) }));
  ok(pz.scaleKeys > 0 && pz.xKeys > 0 && pz.yKeys > 0, 'face zooms write scale and x/y keyframes');
  const spread = pz.fixed.length ? Math.max(...pz.fixed) - Math.min(...pz.fixed) : 999;
  ok(spread < 3, 'face stays in place while zooming (spread ' + spread.toFixed(1) + ' px)');
  ok(pz.afterClear.x === 0 && pz.afterClear.scale === 0, 'clearing zooms removes x/y keys too');
  ok(pz.noFaceScale > 0 && pz.noFaceX === 0, 'without faces: only scale keys (centre zoom)');

  // 4. Proxies ungenutzter Medien werden gelöscht, genutzte bleiben
  const sweep = await page.evaluate(async () => {
    const P = await import('/src/media/proxies.ts');
    const S = await import('/src/media/proxySweep.ts');
    const { getProject } = await import('/src/state/projectStore.ts');
    const d = await P.proxyDir();
    const used = Object.keys(getProject().media)[0];
    for (const id of ['verwaist-123', used]) {
      const h = await d.getFileHandle(id + '.mp4', { create: true });
      const w = await h.createWritable();
      await w.write(new Uint8Array(16));
      await w.close();
    }
    const n = await S.sweepProxies();
    const names = [];
    for await (const k of d.keys()) names.push(k);
    return { n, names, used };
  });
  ok(sweep.n >= 1 && !sweep.names.includes('verwaist-123.mp4'), 'orphaned proxy deleted');
  ok(sweep.names.includes(sweep.used + '.mp4'), 'proxy of used media kept');

  await browser.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
