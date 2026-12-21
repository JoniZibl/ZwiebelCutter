const { OUT: S, MEDIA, BASE } = require('../env.cjs');
const { chromium } = require('playwright');
// Neue Spuren beim Ziehen (über die oberste Video- / unter die unterste Audiospur)
// und Einfügen ohne Überschreiben (freie Spur suchen, sonst neue anlegen).
const ok = (c, m) => { console.log((c ? 'OK  ' : 'FAIL') + ' ' + m); if (!c) process.exitCode = 1; };
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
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
  await fc.setFiles([MEDIA + 'mc/talk.mp4', MEDIA + 'mc/ev.wav']);
  await page.waitForFunction(async () => {
    const { getProject } = await import('/src/state/projectStore.ts');
    const m = Object.values(getProject().media);
    return m.length === 2 && m.every((x) => x.status === 'ok');
  }, null, { timeout: 30000 });
  // talk auf V1/A1, ev.wav auf A2 – alle Audiospuren belegt
  await page.evaluate(async () => {
    const { getProject } = await import('/src/state/projectStore.ts');
    const { ui } = await import('/src/state/uiStore.ts');
    const A = await import('/src/state/actions.ts');
    ui().set({ mode: 'pro', dialog: null, matchMediaId: null });
    const ms = Object.values(getProject().media);
    A.insertMedia([ms.find((m) => m.name.startsWith('talk')).id], 0);
    A.insertMedia([ms.find((m) => m.name.startsWith('ev')).id], 0, { audioIndex: 1 });
  });
  await page.waitForTimeout(800);
  const state = () => page.evaluate(async () => {
    const { getTimeline, getProject } = await import('/src/state/projectStore.ts');
    const tl = getTimeline();
    const kinds = (k) => tl.tracks.filter((t) => t.kind === k).map((t) => t.id);
    const clips = Object.values(tl.clips).map((c) => ({ id: c.id, name: (getProject().media[c.mediaId]?.name ?? '').replace(/\.\w+$/, ''), track: c.trackId, kind: tl.tracks.find((t) => t.id === c.trackId).kind, start: c.start, end: c.start + c.duration }));
    return { v: kinds('video'), a: kinds('audio'), clips };
  });
  const pos = (frame, trackId, fy) => page.evaluate(async ([f, t, y]) => (await import('/src/ui/timeline/timelineView.ts')).activeTimelineView.timelineToClient(f, t, y), [frame, trackId, fy]);
  const canvasTop = () => page.evaluate(async () => (await import('/src/ui/timeline/timelineView.ts')).activeTimelineView.canvas.getBoundingClientRect().top);
  const drag = async (from, to) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 12, from.y + ((to.y - from.y) * i) / 12);
    await page.waitForTimeout(150);
    await page.mouse.up();
    await page.waitForTimeout(300);
  };
  const noOverlaps = (st) => st.clips.every((c) => !st.clips.some((o) => o.id !== c.id && o.track === c.track && o.start < c.end && o.end > c.start));

  let st = await state();
  ok(st.a.length === 2 && st.v.length === 2, `start: ${st.v.length} video, ${st.a.length} audio tracks`);

  // 1. Audioclip unter die unterste Audiospur ziehen → neue Audiospur
  const ev = st.clips.find((c) => c.name === 'ev');
  const lastA = st.a[st.a.length - 1];
  const from = await pos(ev.start + 20, ev.track, 0.5);
  const below = await pos(ev.start + 20, lastA, 1);
  await drag(from, { x: from.x, y: below.y + 22 });
  st = await state();
  const ev2 = st.clips.find((c) => c.name === 'ev');
  ok(st.a.length === 3 && ev2.track === st.a[2], `audio clip dragged below → new audio track A3 (${st.a.length} audio tracks)`);
  await page.screenshot({ path: S + 'newtrack_audio.png' });

  // 2. Videoclip ganz nach oben (ins Lineal) ziehen → neue Videospur oben
  const vc = st.clips.find((c) => c.name === 'talk' && c.kind === 'video');
  const vf = await pos(vc.start + 20, vc.track, 0.5);
  const top = await canvasTop();
  await drag(vf, { x: vf.x, y: top + 12 });
  st = await state();
  const vc2 = st.clips.find((c) => c.id === vc.id);
  ok(st.v.length === 3 && vc2.track === st.v[2], `video clip dragged to the top → new top video track (${st.v.length} video tracks)`);

  // 3. normal ziehen (auf vorhandene Spur) legt keine neue an
  const nBefore = st.v.length + st.a.length;
  const vf2 = await pos(vc2.start + 20, vc2.track, 0.5);
  const v1 = await pos(vc2.start + 20, st.v[0], 0.5);
  await drag(vf2, v1);
  st = await state();
  ok(st.v.length + st.a.length === nBefore && st.clips.find((c) => c.id === vc.id).track === st.v[0], 'dragging onto an existing track adds none');

  // 4. Kopieren und 1 s später einfügen → nichts überschrieben, freie oder neue Spuren
  const before = st.clips.length;
  await page.evaluate(async () => {
    const { getTimeline } = await import('/src/state/projectStore.ts');
    const { ui } = await import('/src/state/uiStore.ts');
    const { playback } = await import('/src/state/playbackStore.ts');
    const { engine } = await import('/src/engine/playbackEngine.ts');
    const tl = getTimeline();
    const v = Object.values(tl.clips).find((c) => tl.tracks.find((t) => t.id === c.trackId).kind === 'video');
    ui().select([v.id]);
    const A = await import('/src/state/actions.ts');
    A.copySelection();
    engine.seek(playback().frame + 30);
    A.paste();
    A.paste(); // ein zweites Mal an derselben Stelle
  });
  st = await state();
  ok(st.clips.length === before + 4, `two pastes added video+audio twice (${st.clips.length - before} clips)`);
  ok(noOverlaps(st), 'no clip overwritten or overlapping after pasting');
  const orig = st.clips.filter((c) => c.name === 'talk');
  ok(orig.length === 6 && orig.every((c) => c.end - c.start > 200), 'original clips kept their full length');
  await page.screenshot({ path: S + 'newtrack_paste.png' });

  // 5. Aus der Medienliste unter die Audiospuren ablegen → neue Audiospur
  const nA = st.a.length;
  // ganz nach unten scrollen, wie man es mit vielen Spuren tun würde
  await page.evaluate(async () => { const { activeTimelineView: tv } = await import('/src/ui/timeline/timelineView.ts'); tv.scrollY = 1e6; tv.clampScroll(); tv.invalidate(); });
  const last = await pos(10, st.a[st.a.length - 1], 1);
  await page.evaluate(async ([x, y]) => {
    const { getProject } = await import('/src/state/projectStore.ts');
    const { activeTimelineView: tv } = await import('/src/ui/timeline/timelineView.ts');
    const id = Object.values(getProject().media).find((m) => m.name.startsWith('ev')).id;
    window.__zcDragMedia = [id];
    const dt = new DataTransfer();
    dt.setData('application/x-zc-media', JSON.stringify([id]));
    for (const type of ['dragover', 'drop']) tv.canvas.dispatchEvent(new DragEvent(type, { clientX: x, clientY: y, dataTransfer: dt, bubbles: true, cancelable: true }));
  }, [last.x, last.y + 15]);
  await page.waitForTimeout(400);
  st = await state();
  ok(st.a.length === nA + 1 && st.clips.some((c) => c.name === 'ev' && c.track === st.a[nA]), 'media dropped below the audio tracks → new audio track');
  ok(noOverlaps(st), 'still no overlaps');

  await browser.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
