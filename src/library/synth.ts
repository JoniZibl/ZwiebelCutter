/**
 * Kleiner Synthesizer für die Inhalte-Bibliothek: Musikstücke und Soundeffekte
 * werden komplett im Browser erzeugt (OfflineAudioContext). Dadurch gibt es
 * keine Lizenzfragen – alles ist selbst gemacht und frei verwendbar (CC0) –,
 * keine Downloads und keinen Server.
 */

export const SR = 44100;

type Ctx = OfflineAudioContext;

// ───────────────────────────────────────── Grundbausteine

/** reproduzierbarer Zufall, damit ein Stück bei jedem Erzeugen gleich klingt */
export function rand(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
function noiseBuffer(ctx: Ctx): AudioBuffer {
  let b = noiseCache.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, SR * 2, SR);
    const d = b.getChannelData(0);
    const r = rand(7);
    for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
    noiseCache.set(ctx, b);
  }
  return b;
}

function noise(ctx: Ctx, t: number, dur: number, dest: AudioNode, loop = true) {
  const s = ctx.createBufferSource();
  s.buffer = noiseBuffer(ctx);
  s.loop = loop;
  s.connect(dest);
  s.start(t, Math.random() * 1.5);
  s.stop(t + dur + 0.05);
  return s;
}

function env(ctx: Ctx, t: number, a: number, d: number, peak: number, dest: AudioNode, sustain = 0, hold = 0) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + a);
  if (hold > 0) {
    g.gain.setTargetAtTime(Math.max(sustain, 0.0001), t + a, d / 3);
    g.gain.setValueAtTime(Math.max(sustain, 0.0001), t + a + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + d);
  } else g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  g.connect(dest);
  return g;
}

function filter(ctx: Ctx, type: BiquadFilterType, freq: number, q: number, dest: AudioNode) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  f.connect(dest);
  return f;
}

/** künstlicher Hall aus abklingendem Rauschen */
function reverb(ctx: Ctx, seconds: number, dest: AudioNode, wet = 0.3) {
  const c = ctx.createConvolver();
  const len = Math.floor(SR * seconds);
  const ir = ctx.createBuffer(2, len, SR);
  const r = rand(11);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (r() * 2 - 1) * Math.pow(1 - i / len, 3);
  }
  c.buffer = ir;
  const g = ctx.createGain();
  g.gain.value = wet;
  c.connect(g).connect(dest);
  return c;
}

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

// ───────────────────────────────────────── Instrumente

function kickSynth(ctx: Ctx, t: number, out: AudioNode, v = 1, low = 45) {
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(160, t);
  o.frequency.exponentialRampToValueAtTime(low, t + 0.11);
  o.connect(env(ctx, t, 0.002, 0.42, 0.95 * v, out));
  o.start(t);
  o.stop(t + 0.5);
  noise(ctx, t, 0.02, filter(ctx, 'highpass', 2500, 0.7, env(ctx, t, 0.001, 0.02, 0.25 * v, out)));
}

function snareSynth(ctx: Ctx, t: number, out: AudioNode, v = 1) {
  noise(ctx, t, 0.25, filter(ctx, 'bandpass', 1900, 0.8, env(ctx, t, 0.001, 0.2, 0.55 * v, out)));
  const o = ctx.createOscillator();
  o.type = 'triangle';
  o.frequency.setValueAtTime(220, t);
  o.frequency.exponentialRampToValueAtTime(160, t + 0.08);
  o.connect(env(ctx, t, 0.001, 0.12, 0.35 * v, out));
  o.start(t);
  o.stop(t + 0.2);
}

function clapSynth(ctx: Ctx, t: number, out: AudioNode, v = 1) {
  for (const k of [0, 0.011, 0.023]) noise(ctx, t + k, 0.2, filter(ctx, 'bandpass', 1300, 1.1, env(ctx, t + k, 0.001, k === 0.023 ? 0.18 : 0.03, 0.5 * v, out)));
}

function hatSynth(ctx: Ctx, t: number, out: AudioNode, v = 1, open = false) {
  noise(ctx, t, open ? 0.3 : 0.06, filter(ctx, 'highpass', 7500, 0.6, env(ctx, t, 0.001, open ? 0.25 : 0.045, 0.22 * v, out)));
}

// Schlagzeug wird einmal als Einzelklänge vorgerechnet und dann nur noch
// abgespielt – je Schlag 2 statt bis zu 9 Audio-Knoten, das macht das
// Erzeugen eines Stücks um ein Vielfaches schneller.
type DrumId = 'kick45' | 'kick40' | 'kick38' | 'snare' | 'clap' | 'hat' | 'hatOpen';
let drumKit: Promise<Record<DrumId, AudioBuffer>> | null = null;
function drumSamples() {
  drumKit ??= (async () => {
    const parts: [DrumId, (c: Ctx, t: number, o: AudioNode) => void][] = [
      ['kick45', (c, t, o) => kickSynth(c, t, o, 1, 45)],
      ['kick40', (c, t, o) => kickSynth(c, t, o, 1, 40)],
      ['kick38', (c, t, o) => kickSynth(c, t, o, 1, 38)],
      ['snare', (c, t, o) => snareSynth(c, t, o)],
      ['clap', (c, t, o) => clapSynth(c, t, o)],
      ['hat', (c, t, o) => hatSynth(c, t, o)],
      ['hatOpen', (c, t, o) => hatSynth(c, t, o, 1, true)],
    ];
    const slot = 0.6;
    const ctx = new OfflineAudioContext(1, Math.ceil(SR * slot * parts.length), SR);
    parts.forEach(([, fn], i) => fn(ctx, i * slot + 0.001, ctx.destination));
    const all = (await ctx.startRendering()).getChannelData(0);
    const kit = {} as Record<DrumId, AudioBuffer>;
    parts.forEach(([id], i) => {
      const b = new AudioBuffer({ length: Math.ceil(SR * slot), numberOfChannels: 1, sampleRate: SR });
      b.copyToChannel(all.slice(Math.round(i * slot * SR), Math.round(i * slot * SR) + b.length), 0);
      kit[id] = b;
    });
    return kit;
  })();
  return drumKit;
}

function hit(ctx: Ctx, kit: Record<DrumId, AudioBuffer>, id: DrumId, t: number, out: AudioNode, v: number) {
  const s = ctx.createBufferSource();
  s.buffer = kit[id];
  // kleine Tonhöhen-Schwankung, damit sich Wiederholungen nicht maschinell anhören
  s.playbackRate.value = 1 + (Math.random() - 0.5) * 0.03;
  const g = ctx.createGain();
  g.gain.value = v;
  s.connect(g).connect(out);
  s.start(Math.max(0, t));
}

type VoiceOpts = { type?: OscillatorType; detune?: number; voices?: number; cutoff?: number; cutoffEnd?: number; a?: number; r?: number; v?: number; q?: number };

/** Synth-Stimme: mehrere leicht verstimmte Oszillatoren durch einen Tiefpass */
function voice(
  ctx: Ctx,
  t: number,
  note: number,
  dur: number,
  out: AudioNode,
  o: VoiceOpts,
) {
  const { type = 'sawtooth', detune = 8, voices = 2, cutoff = 2000, cutoffEnd, a = 0.01, r = 0.2, v = 0.2, q = 0.7 } = o;
  // Filterfahrten kosten viel Rechenzeit (Koeffizienten pro Sample) – nur bei
  // langen Tönen; kurze Töne bekommen den mittleren Wert fest.
  const sweep = cutoffEnd != null && dur + r > 0.6;
  const f = filter(ctx, 'lowpass', cutoffEnd != null && !sweep ? Math.sqrt(cutoff * cutoffEnd) : cutoff, q, env(ctx, t, a, r, v, out, v * 0.75, Math.max(0, dur - a)));
  if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(40, cutoffEnd), t + dur + r);
  for (let i = 0; i < voices; i++) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = midi(note);
    osc.detune.value = voices > 1 ? (i / (voices - 1) - 0.5) * 2 * detune : 0;
    osc.connect(f);
    osc.start(t);
    osc.stop(t + dur + r + 0.05);
  }
}

/** Glockenartiger Ton (inharmonische Teiltöne) */
function bell(ctx: Ctx, t: number, note: number, out: AudioNode, v = 0.2, len = 1.6) {
  [
    [1, 1],
    [2.76, 0.45],
    [5.4, 0.25],
    [8.93, 0.12],
  ].forEach(([ratio, amp]) => {
    const o = ctx.createOscillator();
    o.frequency.value = midi(note) * ratio;
    o.connect(env(ctx, t, 0.002, len / ratio ** 0.5, v * amp, out));
    o.start(t);
    o.stop(t + len + 0.1);
  });
}

/** E-Piano-artiger Ton: Sinus mit leichtem Obertonanschlag */
function epiano(ctx: Ctx, t: number, note: number, dur: number, out: AudioNode, v = 0.16) {
  const o = ctx.createOscillator();
  o.frequency.value = midi(note);
  o.connect(env(ctx, t, 0.004, 0.9, v, out, v * 0.4, dur));
  o.start(t);
  o.stop(t + dur + 1);
  const o2 = ctx.createOscillator();
  o2.frequency.value = midi(note) * 2;
  o2.connect(env(ctx, t, 0.002, 0.25, v * 0.35, out));
  o2.start(t);
  o2.stop(t + 0.4);
}

// ───────────────────────────────────────── Musikstücke

export interface SongSpec {
  bpm: number;
  /** Akkorde je Takt als MIDI-Noten */
  chords: number[][];
  /** Grundton je Takt (Bass) */
  bass: number[];
  drums: 'four' | 'boombap' | 'trap' | 'pop' | 'none' | 'soft';
  chordStyle: 'pluck' | 'pad' | 'epiano' | 'stab' | 'arp';
  bassStyle: 'eighth' | 'root' | 'sub' | 'none' | 'pulse';
  swing?: number;
  lead?: 'bells' | 'arp' | 'none';
  vinyl?: boolean;
  seed: number;
  /** Anzahl Takte im Hauptteil (ohne Intro/Outro) */
  bars: number;
}

/** Ablauf: 4 Takte Intro, Hauptteil mit Pause in der Mitte, Schlussakkord */
export function songLength(s: SongSpec) {
  const bar = (60 / s.bpm) * 4;
  return (4 + s.bars + 1) * bar + 2.5;
}

interface NoteEv {
  key: string;
  len: number;
  make: (c: Ctx, t: number, o: AudioNode) => void;
  t: number;
  dest: AudioNode;
}

/** rechnet jeden unterschiedlichen Ton einmal und spielt ihn an allen Stellen ab */
async function playNotes(ctx: OfflineAudioContext, evs: NoteEv[]) {
  const uniq = new Map<string, { ev: NoteEv; off: number }>();
  let total = 0;
  for (const e of evs)
    if (!uniq.has(e.key)) {
      uniq.set(e.key, { ev: e, off: total });
      total += Math.ceil(e.len * SR) + 64;
    }
  if (!total) return;
  const pre = new OfflineAudioContext(1, total, SR);
  for (const { ev, off } of uniq.values()) ev.make(pre, off / SR, pre.destination);
  const all = (await pre.startRendering()).getChannelData(0);
  const bufs = new Map<string, AudioBuffer>();
  for (const [k, { ev, off }] of uniq) {
    const n = Math.ceil(ev.len * SR);
    const b = ctx.createBuffer(1, n, SR);
    b.copyToChannel(all.slice(off, off + n), 0);
    bufs.set(k, b);
  }
  for (const e of evs) {
    const src = ctx.createBufferSource();
    src.buffer = bufs.get(e.key)!;
    src.connect(e.dest);
    src.start(Math.max(0, e.t));
  }
}

export async function renderSong(s: SongSpec): Promise<AudioBuffer> {
  const len = songLength(s);
  const kitBufs = await drumSamples();
  const ctx = new OfflineAudioContext(2, Math.ceil(len * SR), SR);
  const kick = (_c: Ctx, t: number, out: AudioNode, v = 1, low = 45) => hit(ctx, kitBufs, low <= 38 ? 'kick38' : low <= 40 ? 'kick40' : 'kick45', t, out, v);
  const snare = (_c: Ctx, t: number, out: AudioNode, v = 1) => hit(ctx, kitBufs, 'snare', t, out, v);
  const clap = (_c: Ctx, t: number, out: AudioNode, v = 1) => hit(ctx, kitBufs, 'clap', t, out, v);
  // Töne werden erst gesammelt, jeder unterschiedliche Ton einmal berechnet
  // und dann nur noch abgespielt (Akkorde wiederholen sich ständig).
  const evs: NoteEv[] = [];
  const V = (_c: Ctx, t: number, note: number, dur: number, out: AudioNode, o: VoiceOpts) =>
    evs.push({ key: `v${note}|${dur.toFixed(4)}|${JSON.stringify(o)}`, len: dur + (o.r ?? 0.2) + 0.06, make: (c, tt, oo) => voice(c, tt, note, dur, oo, o), t, dest: out });
  const E = (_c: Ctx, t: number, note: number, dur: number, out: AudioNode, v = 0.16) =>
    evs.push({ key: `e${note}|${dur.toFixed(4)}|${v}`, len: dur + 1, make: (c, tt, oo) => epiano(c, tt, note, dur, oo, v), t, dest: out });
  const B = (_c: Ctx, t: number, note: number, out: AudioNode, v = 0.2, l = 1.6) =>
    evs.push({ key: `b${note}|${v}|${l}`, len: l + 0.1, make: (c, tt, oo) => bell(c, tt, note, oo, v, l), t, dest: out });
  const hat = (_c: Ctx, t: number, out: AudioNode, v = 1, open = false) => hit(ctx, kitBufs, open ? 'hatOpen' : 'hat', t, out, v);
  const master = ctx.createDynamicsCompressor();
  master.threshold.value = -14;
  master.ratio.value = 3;
  master.attack.value = 0.01;
  master.release.value = 0.2;
  const outGain = ctx.createGain();
  outGain.gain.value = 0.9;
  master.connect(outGain).connect(ctx.destination);
  const verb = reverb(ctx, 2.4, master, s.chordStyle === 'pad' ? 0.45 : 0.22);
  const beat = 60 / s.bpm;
  const bar = beat * 4;
  const r = rand(s.seed);
  const total = 4 + s.bars;
  const breakStart = 4 + Math.floor(s.bars / 2) - 2;

  // Bus je Gruppe; die Musik „atmet“ beim Kick (Sidechain-Gefühl) bei Tanzstilen
  const musicBus = ctx.createGain();
  musicBus.connect(master);
  musicBus.connect(verb);
  const drumBus = ctx.createGain();
  drumBus.gain.value = 0.9;
  drumBus.connect(master);
  const pan = (v: number) => {
    const p = ctx.createStereoPanner();
    p.pan.value = v;
    p.connect(musicBus);
    return p;
  };
  const left = pan(-0.35);
  const right = pan(0.35);

  // Intro: Filter öffnet sich langsam
  const introFilter = filter(ctx, 'lowpass', 600, 0.5, musicBus);
  introFilter.frequency.setValueAtTime(600, 0);
  introFilter.frequency.exponentialRampToValueAtTime(18000, 4 * bar);

  for (let b = 0; b <= total; b++) {
    const t0 = b * bar;
    const last = b === total;
    const ci = b % s.chords.length;
    const chord = s.chords[ci];
    const intro = b < 4;
    const inBreak = b >= breakStart && b < breakStart + 2;
    const dest = intro ? introFilter : musicBus;
    const sw = (i: number) => (i % 2 === 1 ? (s.swing ?? 0) * beat * 0.5 : 0);

    // Akkorde
    if (last) {
      chord.forEach((n) => V(ctx, t0, n, bar * 1.2, dest, { type: s.chordStyle === 'epiano' ? 'sine' : 'sawtooth', cutoff: 1800, cutoffEnd: 300, a: 0.02, r: 2, v: 0.08, voices: 2 }));
      if (s.bassStyle !== 'none') V(ctx, t0, s.bass[ci] - 12, bar, dest, { type: 'sine', voices: 1, cutoff: 400, r: 1.5, v: 0.35 });
      if (s.drums !== 'none') kick(ctx, t0, drumBus, 1, 38);
      break;
    }
    switch (s.chordStyle) {
      case 'pad':
        chord.forEach((n, i) => V(ctx, t0, n, bar, i % 2 ? left : right, { cutoff: Math.round(1400 + 600 * Math.sin(b)), a: 0.6, r: 1.2, v: 0.06, voices: 3, detune: 12 }));
        break;
      case 'epiano':
        [0, 1.5, 2.5].forEach((k, j) => chord.forEach((n) => E(ctx, t0 + k * beat + sw(j), n, beat * (j === 0 ? 1.4 : 0.9), dest, j === 0 ? 0.13 : 0.08)));
        break;
      case 'pluck':
        for (let i = 0; i < 8; i++) if ([0, 3, 6, 7].includes(i) || (i === 4 && r() > 0.4)) chord.forEach((n, k) => V(ctx, t0 + i * beat * 0.5, n + (k === 0 ? 12 : 0), 0.05, k % 2 ? left : right, { cutoff: 3500, cutoffEnd: 500, a: 0.003, r: 0.25, v: 0.07, voices: 2 }));
        break;
      case 'stab':
        for (let i = 0; i < 4; i++) chord.forEach((n) => V(ctx, t0 + i * beat + beat * 0.5, n, beat * 0.3, dest, { cutoff: 2600, cutoffEnd: 700, a: 0.005, r: 0.12, v: 0.07, voices: 3, detune: 14 }));
        break;
      case 'arp':
        for (let i = 0; i < 8; i++) E(ctx, t0 + i * beat * 0.5, chord[i % chord.length] + (i >= 4 ? 12 : 0), beat * 0.45, i % 2 ? left : right, 0.1);
        chord.forEach((n) => V(ctx, t0, n - 12, bar, dest, { type: 'triangle', voices: 1, cutoff: 900, a: 0.3, r: 0.6, v: 0.05 }));
        break;
    }

    // Bass
    if (!intro || b >= 2) {
      const root = s.bass[ci];
      switch (s.bassStyle) {
        case 'eighth':
          for (let i = 0; i < 8; i++) V(ctx, t0 + i * beat * 0.5, root - 12 + (i === 7 ? 7 : 0), beat * 0.4, musicBus, { cutoff: 700, a: 0.005, r: 0.08, v: 0.2, voices: 1 });
          break;
        case 'root':
          V(ctx, t0, root - 12, beat * 2.5, musicBus, { type: 'triangle', cutoff: 900, a: 0.01, r: 0.3, v: 0.28, voices: 1 });
          V(ctx, t0 + beat * 3, root - 12 + 7, beat * 0.8, musicBus, { type: 'triangle', cutoff: 900, a: 0.01, r: 0.2, v: 0.22, voices: 1 });
          break;
        case 'sub':
          if (!inBreak) for (const k of [0, 1.5, 2.75]) V(ctx, t0 + k * beat, root - 24, beat * (k === 0 ? 1.3 : 0.9), drumBus, { type: 'sine', cutoff: 300, a: 0.005, r: 0.25, v: 0.5, voices: 1 });
          break;
        case 'pulse':
          for (let i = 0; i < 16; i++) V(ctx, t0 + i * beat * 0.25, root - 12, beat * 0.15, musicBus, { cutoff: Math.round((500 + 300 * Math.sin((b * 16 + i) / 9)) / 25) * 25, a: 0.003, r: 0.06, v: 0.14, voices: 1 });
          break;
      }
    }

    // Melodie-Schmuck
    if (!intro && !inBreak) {
      if (s.lead === 'bells' && b % 2 === 0) for (let i = 0; i < 3; i++) B(ctx, t0 + Math.floor(r() * 8) * beat * 0.5, chord[Math.floor(r() * chord.length)] + 24, right, 0.06);
      if (s.lead === 'arp') for (let i = 0; i < 16; i++) V(ctx, t0 + i * beat * 0.25, chord[(i * 2) % chord.length] + 24, beat * 0.12, i % 2 ? left : right, { type: 'square', cutoff: 3000, a: 0.002, r: 0.08, v: 0.025, voices: 1 });
    }

    // Schlagzeug
    if (intro || inBreak || s.drums === 'none') {
      if (b === 3 || b === breakStart + 1) for (let i = 0; i < 8; i++) if (s.drums !== 'none') snare(ctx, t0 + 2 * beat + i * beat * 0.25, drumBus, 0.15 + i * 0.06);
      continue;
    }
    for (let i = 0; i < 16; i++) {
      const t = t0 + i * beat * 0.25 + (i % 2 ? (s.swing ?? 0) * beat * 0.25 : 0);
      const q = i % 4 === 0;
      switch (s.drums) {
        case 'four':
          if (q) kick(ctx, t, drumBus);
          if (i === 4 || i === 12) clap(ctx, t, drumBus, 0.8);
          if (i % 4 === 2) hat(ctx, t, drumBus, 0.9, true);
          else if (i % 2 === 1) hat(ctx, t, drumBus, 0.4);
          break;
        case 'pop':
          if (i === 0 || i === 8 || i === 10) kick(ctx, t, drumBus);
          if (i === 4 || i === 12) snare(ctx, t, drumBus, 0.9);
          if (i % 2 === 0) hat(ctx, t, drumBus, 0.55);
          break;
        case 'boombap':
          if (i === 0 || i === 7 || i === 10) kick(ctx, t, drumBus, 0.9);
          if (i === 4 || i === 12) snare(ctx, t, drumBus, 0.75);
          if (i % 2 === 0) hat(ctx, t, drumBus, 0.35 + r() * 0.2);
          break;
        case 'trap':
          if (i === 0 || i === 6 || (i === 11 && b % 2)) kick(ctx, t, drumBus, 1, 40);
          if (i === 8) clap(ctx, t, drumBus, 0.9);
          hat(ctx, t, drumBus, 0.3 + (i % 4 === 0 ? 0.2 : 0));
          if (b % 4 === 3 && i >= 12) hat(ctx, t + beat * 0.125, drumBus, 0.25);
          break;
        case 'soft':
          if (i === 0 || i === 8) kick(ctx, t, drumBus, 0.55);
          if (i === 4 || i === 12) clap(ctx, t, drumBus, 0.35);
          if (i % 4 === 2) hat(ctx, t, drumBus, 0.3);
          break;
      }
    }
  }

  await playNotes(ctx, evs);

  // Knistern wie von einer Schallplatte
  if (s.vinyl) {
    const crack = ctx.createGain();
    crack.gain.value = 0.025;
    noise(ctx, 0, len, filter(ctx, 'bandpass', 3000, 0.4, crack));
    crack.connect(master);
    for (let t = 0; t < len; t += 0.05 + r() * 0.4) noise(ctx, t, 0.004, env(ctx, t, 0.0005, 0.003, 0.15 * r(), master));
  }

  // weiches Ausblenden am Ende
  outGain.gain.setValueAtTime(0.9, len - 2.5);
  outGain.gain.linearRampToValueAtTime(0, len);
  return normalize(await ctx.startRendering(), -1);
}

// ───────────────────────────────────────── Soundeffekte

export type SfxId =
  | 'whoosh'
  | 'swoosh'
  | 'pop'
  | 'click'
  | 'ding'
  | 'notify'
  | 'impact'
  | 'riser'
  | 'downer'
  | 'glitch'
  | 'shutter'
  | 'typing'
  | 'success'
  | 'fail'
  | 'coin'
  | 'boing';

export const SFX_LENGTH: Record<SfxId, number> = {
  whoosh: 1.2,
  swoosh: 0.5,
  pop: 0.35,
  click: 0.15,
  ding: 2,
  notify: 1.3,
  impact: 3,
  riser: 4.5,
  downer: 3,
  glitch: 1,
  shutter: 0.5,
  typing: 2.2,
  success: 1.8,
  fail: 1.8,
  coin: 0.9,
  boing: 0.8,
};

export async function renderSfx(id: SfxId): Promise<AudioBuffer> {
  const len = SFX_LENGTH[id];
  const ctx = new OfflineAudioContext(2, Math.ceil(len * SR), SR);
  const out = ctx.createDynamicsCompressor();
  out.threshold.value = -8;
  out.connect(ctx.destination);
  const r = rand(id.length * 97 + id.charCodeAt(0));
  switch (id) {
    case 'whoosh':
    case 'swoosh': {
      const d = len * 0.9;
      const f = filter(ctx, 'bandpass', 300, 1.6, env(ctx, 0, d * 0.55, d * 0.45, 0.9, out));
      f.frequency.setValueAtTime(250, 0);
      f.frequency.exponentialRampToValueAtTime(id === 'whoosh' ? 2600 : 4200, d * 0.6);
      f.frequency.exponentialRampToValueAtTime(600, d);
      const p = ctx.createStereoPanner();
      p.pan.setValueAtTime(-0.8, 0);
      p.pan.linearRampToValueAtTime(0.8, d);
      noise(ctx, 0, d, p);
      p.connect(f);
      break;
    }
    case 'pop': {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(900, 0);
      o.frequency.exponentialRampToValueAtTime(180, 0.09);
      o.connect(env(ctx, 0, 0.002, 0.12, 0.8, out));
      o.start(0);
      o.stop(0.3);
      break;
    }
    case 'click':
      noise(ctx, 0, 0.01, filter(ctx, 'bandpass', 3200, 2, env(ctx, 0, 0.0005, 0.012, 1, out)));
      break;
    case 'ding':
      bell(ctx, 0, 88, reverb(ctx, 1.5, out, 0.25), 0.5, 1.8);
      bell(ctx, 0, 88, out, 0.4, 1.8);
      break;
    case 'notify':
      bell(ctx, 0, 84, out, 0.35, 0.9);
      bell(ctx, 0.14, 91, out, 0.35, 1.1);
      break;
    case 'impact': {
      const verb = reverb(ctx, 2.6, out, 0.5);
      kickSynth(ctx, 0, out, 1.2, 32);
      kickSynth(ctx, 0, verb, 1, 32);
      noise(ctx, 0, 1.2, filter(ctx, 'lowpass', 1800, 0.5, env(ctx, 0, 0.002, 1.1, 0.6, verb)));
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(55, 0);
      o.frequency.exponentialRampToValueAtTime(28, 2);
      o.connect(env(ctx, 0, 0.005, 2.4, 0.6, out));
      o.start(0);
      o.stop(2.8);
      break;
    }
    case 'riser':
    case 'downer': {
      const up = id === 'riser';
      const d = len - 0.3;
      const g = ctx.createGain();
      g.gain.setValueAtTime(up ? 0.02 : 0.7, 0);
      g.gain.linearRampToValueAtTime(up ? 0.7 : 0.001, d);
      g.connect(reverb(ctx, 1.2, out, 0.3));
      g.connect(out);
      const f = filter(ctx, 'bandpass', up ? 400 : 5000, 2, g);
      f.frequency.exponentialRampToValueAtTime(up ? 6000 : 200, d);
      noise(ctx, 0, d, f);
      for (const det of [-10, 0, 10]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.detune.value = det;
        o.frequency.setValueAtTime(up ? 110 : 880, 0);
        o.frequency.exponentialRampToValueAtTime(up ? 880 : 70, d);
        const og = ctx.createGain();
        og.gain.value = 0.05;
        o.connect(filter(ctx, 'lowpass', 3000, 0.5, og)).connect(g);
        og.connect(g);
        o.start(0);
        o.stop(d);
      }
      break;
    }
    case 'glitch':
      for (let t = 0; t < len - 0.1; t += 0.03 + r() * 0.08) {
        const o = ctx.createOscillator();
        o.type = r() > 0.5 ? 'square' : 'sawtooth';
        o.frequency.value = 80 + r() * 1800;
        o.connect(env(ctx, t, 0.001, 0.02 + r() * 0.05, 0.25, out));
        o.start(t);
        o.stop(t + 0.1);
        if (r() > 0.6) noise(ctx, t, 0.03, env(ctx, t, 0.001, 0.03, 0.3, out));
      }
      break;
    case 'shutter':
      for (const t of [0, 0.09]) {
        noise(ctx, t, 0.04, filter(ctx, 'bandpass', t ? 2200 : 3500, 1.5, env(ctx, t, 0.001, 0.04, 0.9, out)));
        kickSynth(ctx, t, out, 0.2, 300);
      }
      break;
    case 'typing':
      for (let t = 0.05; t < len - 0.2; t += 0.07 + r() * 0.12) {
        noise(ctx, t, 0.02, filter(ctx, 'bandpass', 2000 + r() * 2500, 3, env(ctx, t, 0.0008, 0.018, 0.6 + r() * 0.3, out)));
        if (r() > 0.85) t += 0.2;
      }
      break;
    case 'success':
      [72, 76, 79, 84].forEach((n, i) => bell(ctx, i * 0.1, n, out, 0.3, 1.2));
      break;
    case 'fail':
      [67, 66, 65, 62].forEach((n, i) => voice(ctx, i * 0.32, n - 12, i === 3 ? 0.7 : 0.25, out, { cutoff: 1100, a: 0.02, r: 0.2, v: 0.22, voices: 2, detune: 18 }));
      break;
    case 'coin':
      bell(ctx, 0, 83, out, 0.35, 0.3);
      bell(ctx, 0.08, 88, out, 0.4, 0.8);
      break;
    case 'boing': {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(140, 0);
      o.frequency.exponentialRampToValueAtTime(420, 0.12);
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 18;
      const lg = ctx.createGain();
      lg.gain.value = 40;
      lfo.connect(lg).connect(o.frequency);
      o.connect(env(ctx, 0, 0.003, 0.7, 0.6, out));
      o.start(0);
      lfo.start(0);
      o.stop(0.8);
      lfo.stop(0.8);
      break;
    }
  }
  return normalize(await ctx.startRendering(), -3);
}

/** Auf einheitlichen Spitzenpegel bringen (dBFS) */
export function normalize(buf: AudioBuffer, peakDb: number): AudioBuffer {
  let peak = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  }
  if (peak > 0) {
    const k = Math.pow(10, peakDb / 20) / peak;
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] *= k;
    }
  }
  return buf;
}

// ───────────────────────────────────────── WAV

/** AudioBuffer → 16-Bit-WAV */
export function toWav(buf: AudioBuffer): Blob {
  const ch = buf.numberOfChannels;
  const n = buf.length;
  const data = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const w = (o: number, s: string) => [...s].forEach((c, i) => data.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF');
  data.setUint32(4, 36 + n * ch * 2, true);
  w(8, 'WAVEfmt ');
  data.setUint32(16, 16, true);
  data.setUint16(20, 1, true);
  data.setUint16(22, ch, true);
  data.setUint32(24, buf.sampleRate, true);
  data.setUint32(28, buf.sampleRate * ch * 2, true);
  data.setUint16(32, ch * 2, true);
  data.setUint16(34, 16, true);
  w(36, 'data');
  data.setUint32(40, n * ch * 2, true);
  const chans = Array.from({ length: ch }, (_, i) => buf.getChannelData(i));
  let o = 44;
  for (let i = 0; i < n; i++)
    for (let c = 0; c < ch; c++) {
      const v = Math.max(-1, Math.min(1, chans[c][i]));
      data.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      o += 2;
    }
  return new Blob([data.buffer], { type: 'audio/wav' });
}
