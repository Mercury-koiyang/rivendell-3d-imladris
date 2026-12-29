// Original Web Audio Elvish-inspired score + Mordor dual-region score + river ambience + optional local mp3 loop.
// Synthesizes harp arpeggios, formant choir pad, warm strings, breathy flute and river noise.
// Mordor layer (original composition, Howard Shore score concepts cited in corpus synthesis notes — no Shore melody):
// - 5-beat pattern on war drums / anvil / chain rattle: Isengard-derived 5-beat pattern migrating to Mordor (not "Mordor is 5/4").
// - Evil of the Ring texture: original chromatic 5-note ostinato (D3-Db3-Ab2-A2-D2), low brass overtonal fog,
//   close-spaced minor-second dark choir cluster block shifts, nasal rhaita double-reed timbre, non-resolving loop.
// - Revelation texture / Footsteps motive rhythmic contour homage: quarter + eighth + 2.5 beats rest (1 + 0.5 + 2.5 = 4-beat cycle).

const MUSIC_MODES = new Set(['auto', 'elven', 'mordor', 'gondor']);
const MORDOR_BEAT_SEC = 0.56; // 5-beat bar = 2.8s (independent clock from Elven this.beatDur)
const MORDOR_PADS = [
  [38, 45, 50, 51], // D Phrygian minor-second rub (D2 A2 D3 Eb3)
  [34, 41, 46, 52], // Bb dark colour (Bb1 F2 Bb2 E3 tritone tint)
  [31, 38, 43, 49], // Gm / Ab colour
  [32, 39, 44, 51], // Eb Phrygian dark return (non-cadential)
];
const MORDOR_OSTINATO = [50, 49, 44, 45, 38]; // original 5-note chromatic cell: D3 Db3 Ab2 A2 D2
const GONDOR_BEAT_SEC = 0.62;
const GONDOR_CHORDS = [
  { root: 50, pad: [50, 57, 62], horn: [62, 69, 66, 69] },
  { root: 47, pad: [47, 54, 59], horn: [59, 62, 66, 69] },
  { root: 43, pad: [43, 50, 55], horn: [62, 67, 71, 69] },
  { root: 45, pad: [45, 52, 57], horn: [64, 69, 66, 64] },
];

export class RivendellAudio {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.volume = 0.65;
    this.mode = 'synth'; // 'synth' | 'file'
    this.timer = null;
    this.nextBeatTime = 0;
    this.beatIndex = 0;
    this.beatDur = 0.46; // ~65 BPM eighth-ish pulse
    this.audioEl = new Audio();
    this.audioEl.loop = true;
    this.fileName = '';
    this.waterProximity = null;
    this.waterProximityGain = 0.42;

    // Mordor dual-region state (pure JS state — safe before init, never auto-starts audio)
    this.musicMode = 'auto'; // 'auto' | 'elven' | 'mordor'
    this.mordorMix = 0; // external biome target 0..1 (used when musicMode === 'auto')
    this._mixSmooth = 0; // smoothed crossfade mix (~2.8s time-to-target)
    this._lastTickMs = 0;
    this._mNextBeat = 0;
    this._mBeatIndex = 0;
    this._mFootTime = 0;
    this._lastTerrorDrop = -Infinity;
    this._terrorActive = false;
    this._lastAmbMix = -1;
    this.gondorMix = 0;
    this._gondorSmooth = 0;
    this._gNextBeat = 0;
    this._gBeatIndex = 0;

    // Original modal progression (Dadd9 - Bm7 - Gmaj7 - D/F# - Em7 - Gadd9 - Asus4 - A)
    // MIDI numbers
    this.chords = [
      { pad: [50, 57, 64, 66], arp: [62, 66, 69, 76, 74, 69, 66, 64], mel: [74, 76, 78, 81, 78, 76, 74, 69] },
      { pad: [47, 54, 62, 66], arp: [59, 62, 66, 74, 69, 66, 62, 59], mel: [71, 74, 78, 76, 74, 71, 69, 66] },
      { pad: [43, 50, 59, 66], arp: [55, 59, 62, 71, 69, 66, 62, 59], mel: [71, 74, 79, 78, 74, 71, 69, 71] },
      { pad: [42, 50, 57, 64], arp: [54, 57, 62, 69, 74, 69, 66, 62], mel: [69, 74, 76, 78, 76, 74, 69, 66] },
      { pad: [40, 47, 55, 66], arp: [52, 59, 64, 71, 67, 64, 59, 55], mel: [67, 71, 76, 74, 71, 67, 64, 67] },
      { pad: [43, 50, 59, 69], arp: [55, 59, 62, 74, 69, 62, 59, 57], mel: [67, 69, 74, 71, 69, 67, 62, 67] },
      { pad: [45, 52, 57, 62], arp: [57, 62, 64, 69, 76, 69, 64, 62], mel: [69, 72, 76, 74, 72, 69, 64, 69] },
      { pad: [45, 52, 57, 61], arp: [57, 61, 64, 69, 73, 69, 64, 61], mel: [73, 71, 69, 64, 61, 64, 69, 61] },
    ];
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AC();
    const ctx = this.ctx;

    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);

    // Lush hall reverb
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(4.6, 2.4);
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.52;
    this.dry = ctx.createGain();
    this.dry.gain.value = 0.72;
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.85;
    // musicDuck sits between musicBus and its dry/wet sends for terror silence drops
    this.musicDuck = ctx.createGain();
    this.musicDuck.gain.value = 1;
    this.musicBus.connect(this.musicDuck);
    this.musicDuck.connect(this.dry);
    this.musicDuck.connect(this.reverb);
    this.reverb.connect(this.wet);
    this.dry.connect(this.master);
    this.wet.connect(this.master);

    // River / waterfall ambience bus (separate gentle level)
    this.ambBus = ctx.createGain();
    this.ambBus.gain.value = 0.0;
    this.ambBus.connect(this.master);

    // Mordor volcanic wind / earth rumble bus — separate from river ambBus (which setWaterProximity overwrites)
    this.mordorAmbBus = ctx.createGain();
    this.mordorAmbBus.gain.value = 0.0;
    this.mordorAmbBus.connect(this.master);

    this.setupAmbience();
    this.setupPadVoices();
    this.setupMordorAmbience();
    this.setupMordorVoices();
    this.setupGondorVoices();
  }

  makeImpulse(seconds, decay) {
    const ctx = this.ctx;
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const n = (Math.random() * 2 - 1) * Math.pow(1 - t, decay);
        lp = lp * 0.72 + n * 0.28; // warm dark tail
        d[i] = lp * (1 - Math.exp(-i / 300));
      }
    }
    return buf;
  }

  setupAmbience() {
    const ctx = this.ctx;
    const len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      d[i] = (b0 + b1 + b2 + white * 0.1848) * 0.12;
    }
    // Crossfade loop edges
    const fade = 2048;
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      d[i] = d[i] * t + d[len - fade + i] * (1 - t);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 620;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 90;
    src.connect(hp);
    hp.connect(lp);
    lp.connect(this.ambBus);
    src.start();

    // LFO gently modulating river sound like shifting water
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.13;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 120;
    lfo.connect(lfoG);
    lfoG.connect(lp.frequency);
    lfo.start();
  }

  setupMordorAmbience() {
    const ctx = this.ctx;
    const len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.025 * white) / 1.025; // brown noise for deep earth rumble
      d[i] = last * 3.2;
    }
    const fade = 2048;
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      d[i] = d[i] * t + d[len - fade + i] * (1 - t);
    }

    this.mordorWindGain = ctx.createGain();
    this.mordorWindGain.gain.value = 0.5;
    this.mordorWindGain.connect(this.mordorAmbBus);

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    // Low rumble + ash wind bed through lowpass 240 Hz with 0.07 Hz LFO sweeping 160–320 Hz
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 240;
    lp.Q.value = 0.8;
    src.connect(lp);
    lp.connect(this.mordorWindGain);

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.07;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 80;
    lfo.connect(lfoG);
    lfoG.connect(lp.frequency);

    // Narrow ash-wind moan bandpass (~520 Hz, Q 2.5)
    const moanBp = ctx.createBiquadFilter();
    moanBp.type = 'bandpass';
    moanBp.frequency.value = 520;
    moanBp.Q.value = 2.5;
    const moanG = ctx.createGain();
    moanG.gain.value = 0.22;
    src.connect(moanBp);
    moanBp.connect(moanG);
    moanG.connect(this.mordorWindGain);

    src.start();
    lfo.start();
  }

  setupMordorVoices() {
    const ctx = this.ctx;
    // Persistent low Mordor drone pad for click-free crossfade with Elven padGain
    this.mordorPadGain = ctx.createGain();
    this.mordorPadGain.gain.value = 0;
    const padLP = ctx.createBiquadFilter();
    padLP.type = 'lowpass';
    padLP.frequency.value = 240;
    padLP.Q.value = 1.1;
    padLP.connect(this.mordorPadGain);
    this.mordorPadGain.connect(this.musicBus);

    this.mordorPadOscs = [];
    const detunes = [-6, 5, 0];
    const gains = [0.11, 0.09, 0.08];
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator();
      o.type = i === 1 ? 'triangle' : 'sawtooth';
      o.frequency.value = this.midiToFreq([38, 45, 50][i]);
      o.detune.value = detunes[i];
      const g = ctx.createGain();
      g.gain.value = gains[i];
      o.connect(g);
      g.connect(padLP);
      o.start();
      this.mordorPadOscs.push(o);
    }

    // Reusable 1s white noise buffer for one-shot war-drum thumps and chain rattles
    const nLen = ctx.sampleRate;
    this._noiseBuf = ctx.createBuffer(1, nLen, ctx.sampleRate);
    const nd = this._noiseBuf.getChannelData(0);
    for (let i = 0; i < nLen; i++) nd[i] = Math.random() * 2 - 1;
  }

  setupPadVoices() {
    const ctx = this.ctx;
    this.padGain = ctx.createGain();
    this.padGain.gain.value = 0.0;
    // Choir formant chain: parallel bandpass "ah"/"oh" resonances
    const formants = [
      { f: 520, q: 7, g: 0.5 },
      { f: 880, q: 9, g: 0.38 },
      { f: 1220, q: 11, g: 0.18 },
    ];
    this.padFilterSum = ctx.createGain();
    this.padFilterSum.gain.value = 1;
    for (const fm of formants) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = fm.f;
      bp.Q.value = fm.q;
      const g = ctx.createGain();
      g.gain.value = fm.g;
      this.padFilterSum.connect(bp);
      bp.connect(g);
      g.connect(this.padGain);
    }
    // Warm strings lowpass parallel
    const strLP = ctx.createBiquadFilter();
    strLP.type = 'lowpass';
    strLP.frequency.value = 620;
    this.strGain = ctx.createGain();
    this.strGain.gain.value = 0.45;
    this.padFilterSum.connect(strLP);
    strLP.connect(this.strGain);
    this.strGain.connect(this.padGain);

    this.padGain.connect(this.musicBus);

    this.padOscs = [];
    for (let i = 0; i < 4; i++) {
      const o = ctx.createOscillator();
      o.type = i % 2 === 0 ? 'sawtooth' : 'triangle';
      o.frequency.value = this.midiToFreq(this.chords[0].pad[i]);
      o.detune.value = (i - 1.5) * 5;
      const g = ctx.createGain();
      g.gain.value = 0.12;
      o.connect(g);
      g.connect(this.padFilterSum);
      o.start();
      this.padOscs.push(o);
    }
  }

  midiToFreq(m) {
    return 440 * Math.pow(2, (m - 69) / 12);
  }

  playHarp(midi, time, vel = 0.2) {
    const ctx = this.ctx;
    const f = this.midiToFreq(midi);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(vel, time + 0.012);
    g.gain.exponentialRampToValueAtTime(vel * 0.28, time + 0.45);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 3.4);

    const o1 = ctx.createOscillator();
    o1.type = 'triangle';
    o1.frequency.value = f;
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = f * 2.003;
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(vel * 0.45, time);
    g2.gain.exponentialRampToValueAtTime(0.0005, time + 0.8);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3200, time);
    lp.frequency.exponentialRampToValueAtTime(680, time + 1.4);

    o1.connect(lp);
    o2.connect(g2);
    g2.connect(lp);
    lp.connect(g);
    g.connect(this.musicBus);

    o1.start(time);
    o2.start(time);
    o1.stop(time + 3.6);
    o2.stop(time + 3.6);
  }

  playFlute(midi, time, dur, vel = 0.11) {
    const ctx = this.ctx;
    const f = this.midiToFreq(midi);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(vel, time + Math.min(0.22, dur * 0.3));
    g.gain.setValueAtTime(vel * 0.85, time + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur + 0.18);

    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f * 0.985, time);
    o.frequency.exponentialRampToValueAtTime(f, time + 0.12);

    const vib = ctx.createOscillator();
    vib.frequency.value = 5.1;
    const vibG = ctx.createGain();
    vibG.gain.setValueAtTime(0, time);
    vibG.gain.linearRampToValueAtTime(f * 0.007, time + dur * 0.6);
    vib.connect(vibG);
    vibG.connect(o.frequency);

    // Soft harmonic breath
    const o2 = ctx.createOscillator();
    o2.type = 'triangle';
    o2.frequency.value = f * 2;
    const g2 = ctx.createGain();
    g2.gain.value = 0.06;

    o.connect(g);
    o2.connect(g2);
    g2.connect(g);
    g.connect(this.musicBus);

    o.start(time); o2.start(time);
    vib.start(time);
    o.stop(time + dur + 0.25); o2.stop(time + dur + 0.25);
    vib.stop(time + dur + 0.25);
  }

  // ---------------- Mordor one-shot instruments (all sources stopped & unreferenced -> GC-reclaimed) ----------------

  playWarDrum(time, vel) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(105, time);
    o.frequency.exponentialRampToValueAtTime(36, time + 0.32);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(vel, time + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.42);
    o.connect(g);
    g.connect(this.musicBus);
    o.start(time);
    o.stop(time + 0.48);

    const n = ctx.createBufferSource();
    n.buffer = this._noiseBuf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, time);
    ng.gain.linearRampToValueAtTime(vel * 0.45, time + 0.006);
    ng.gain.exponentialRampToValueAtTime(0.0001, time + 0.13);
    n.connect(lp);
    lp.connect(ng);
    ng.connect(this.musicBus);
    n.start(time);
    n.stop(time + 0.15);
  }

  playAnvil(time, mGain) {
    const ctx = this.ctx;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 600;
    bp.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.12 * mGain, time + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.35);
    bp.connect(g);
    g.connect(this.musicBus);

    const partials = [210, 317, 509];
    const types = ['square', 'triangle', 'square'];
    const weights = [0.5, 0.32, 0.2];
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator();
      o.type = types[i];
      o.frequency.value = partials[i];
      const pg = ctx.createGain();
      pg.gain.value = weights[i];
      o.connect(pg);
      pg.connect(bp);
      o.start(time);
      o.stop(time + 0.4);
    }
  }

  playChainRattle(time, mGain) {
    const ctx = this.ctx;
    const n = ctx.createBufferSource();
    n.buffer = this._noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 3200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.04 * mGain, time + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.12);
    n.connect(hp);
    hp.connect(g);
    g.connect(this.musicBus);
    n.start(time);
    n.stop(time + 0.15);
  }

  playMordorBrass(rootMidi, time, mGain) {
    const ctx = this.ctx;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 1.2;
    lp.frequency.setValueAtTime(160, time);
    lp.frequency.linearRampToValueAtTime(520, time + 1.2);
    lp.frequency.exponentialRampToValueAtTime(140, time + 2.6);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.11 * mGain, time + 1.2);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 2.65);
    lp.connect(g);
    g.connect(this.musicBus);

    const intervals = [0, 7, 12];
    const detunes = [-6, 5, 6];
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = this.midiToFreq(rootMidi + intervals[i]);
      o.detune.value = detunes[i];
      const og = ctx.createGain();
      og.gain.value = 0.34;
      o.connect(og);
      og.connect(lp);
      o.start(time);
      o.stop(time + 2.75);
    }
  }

  playMordorOstinato(midi, time, vel) {
    const ctx = this.ctx;
    const f = this.midiToFreq(midi);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 380;
    lp.Q.value = 1.5;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(vel, time + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.26);
    lp.connect(g);
    g.connect(this.musicBus);

    const o1 = ctx.createOscillator();
    o1.type = 'sawtooth';
    o1.frequency.setValueAtTime(f, time);
    const o2 = ctx.createOscillator();
    o2.type = 'triangle';
    o2.frequency.setValueAtTime(f, time);
    const g2 = ctx.createGain();
    g2.gain.value = 0.7;
    o1.connect(lp);
    o2.connect(g2);
    g2.connect(lp);
    o1.start(time);
    o2.start(time);
    o1.stop(time + 0.3);
    o2.stop(time + 0.3);
  }

  playMordorChoirCluster(rootMidi, barIndex, time, mGain) {
    const ctx = this.ctx;
    // Mono-rhythmic contourless block declamation: semitone-cluster block shifts per appearance
    const shifts = [0, -1, 2, -1];
    const shift = shifts[barIndex % shifts.length];
    const notes = [rootMidi + 12, rootMidi + 13, rootMidi + 19, rootMidi + 20];

    const sum = ctx.createGain();
    sum.gain.value = 0.28;
    const formants = [
      { f: 360, q: 5, g: 0.55 },
      { f: 720, q: 7, g: 0.34 },
      { f: 1180, q: 9, g: 0.18 },
    ];
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(0.05 * mGain, time + 0.8);
    env.gain.setValueAtTime(0.05 * mGain, time + 1.5);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 3.0);

    for (const fm of formants) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = fm.f;
      bp.Q.value = fm.q;
      const bg = ctx.createGain();
      bg.gain.value = fm.g;
      sum.connect(bp);
      bp.connect(bg);
      bg.connect(env);
    }
    env.connect(this.musicBus);

    for (const m of notes) {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = this.midiToFreq(m + shift);
      o.connect(sum);
      o.start(time);
      o.stop(time + 3.1);
    }
  }

  playRhaita(midiA, midiB, time, mGain) {
    const ctx = this.ctx;
    const fA = this.midiToFreq(midiA);
    const fB = this.midiToFreq(midiB);
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    // Nasal double-reed pitch inflection (~3% bend) stepping to ornament note
    o.frequency.setValueAtTime(fA * 0.97, time);
    o.frequency.exponentialRampToValueAtTime(fA * 1.03, time + 0.06);
    o.frequency.setValueAtTime(fA, time + 0.15);
    o.frequency.exponentialRampToValueAtTime(fB, time + 0.21);

    const env = ctx.createGain();
    const peak = 0.045 * mGain;
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(peak, time + 0.02);
    env.gain.setValueAtTime(peak * 0.85, time + 0.26);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.35);

    const bps = [
      { f: 1150, q: 7, g: 0.75 },
      { f: 2100, q: 6, g: 0.42 },
    ];
    for (const b of bps) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = b.f;
      bp.Q.value = b.q;
      const bg = ctx.createGain();
      bg.gain.value = b.g;
      o.connect(bp);
      bp.connect(bg);
      bg.connect(env);
    }
    env.connect(this.musicBus);
    o.start(time);
    o.stop(time + 0.4);
  }

  playFootstep(time, vel) {
    // Footsteps motive rhythmic contour homage: quarter (0) + eighth (+1.0 beat) + 2.5 beats rest = 4 beats
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(72, time);
    o.frequency.exponentialRampToValueAtTime(31, time + 0.14);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(vel, time + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.2);
    o.connect(g);
    g.connect(this.musicBus);
    o.start(time);
    o.stop(time + 0.24);
  }

  scheduleMordorBeat(beatIndex, t, mGain) {
    const pos = ((beatIndex % 5) + 5) % 5;
    const barIndex = Math.floor(beatIndex / 5);
    const chord = MORDOR_PADS[barIndex % MORDOR_PADS.length];
    const root = chord[0];

    // Isengard-derived five-beat pattern migrating to Mordor: drums on 0 & 3 (3+2 feel), anvil on 4, chains on 2
    if (pos === 0 || pos === 3) this.playWarDrum(t, (pos === 0 ? 0.55 : 0.42) * mGain);
    if (pos === 4) this.playAnvil(t, mGain);
    if (pos === 2) this.playChainRattle(t, mGain);

    if (pos === 0) {
      this.playMordorBrass(root, t, mGain);
      if (this.mordorPadOscs) {
        const roots = [root, root + 7, root + 12];
        for (let i = 0; i < 3; i++) {
          this.mordorPadOscs[i].frequency.setTargetAtTime(this.midiToFreq(roots[i]), t, 0.45);
        }
      }
      // Close-spaced dark choir cluster block swell on alternating bars
      if (barIndex % 2 === 0) this.playMordorChoirCluster(root, Math.floor(barIndex / 2), t, mGain);
    }

    if (pos === 2) {
      // Rhaita nasal reed ornament (two pitches from upper ostinato register)
      this.playRhaita(MORDOR_OSTINATO[(pos + barIndex) % 5] + 7, MORDOR_OSTINATO[(pos + barIndex + 1) % 5] + 5, t, mGain);
    }

    // Original chromatic 5-note ostinato in steady non-cadential eighth pulses across the bar
    for (let sub = 0; sub < 2; sub++) {
      const idx = (beatIndex * 2 + sub) % MORDOR_OSTINATO.length;
      const st = t + sub * (MORDOR_BEAT_SEC / 2);
      this.playMordorOstinato(MORDOR_OSTINATO[idx], st, (sub === 0 ? 0.095 : 0.072) * mGain);
    }
  }

  setupGondorVoices() {
    const ctx = this.ctx;
    this.gondorPadGain = ctx.createGain();
    this.gondorPadGain.gain.value = 0;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 720;
    lp.Q.value = 0.7;
    lp.connect(this.gondorPadGain);
    this.gondorPadGain.connect(this.musicBus);
    this.gondorPadOscs = [];
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator();
      o.type = i === 1 ? 'triangle' : 'sawtooth';
      o.frequency.value = this.midiToFreq(GONDOR_CHORDS[0].pad[i]);
      o.detune.value = [-4, 4, 0][i];
      const g = ctx.createGain();
      g.gain.value = [0.05, 0.06, 0.045][i];
      o.connect(g); g.connect(lp); o.start();
      this.gondorPadOscs.push(o);
    }
  }

  playGondorHorn(rootMidi, time, gain, dur = 2.3, intervals = [0, 7, 12]) {
    if (gain < 0.001) return;
    const ctx = this.ctx;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 1.4;
    lp.frequency.setValueAtTime(240, time);
    lp.frequency.linearRampToValueAtTime(1350, time + 0.35);
    lp.frequency.exponentialRampToValueAtTime(720, time + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.085 * gain, time + 0.13);
    g.gain.setValueAtTime(0.07 * gain, time + dur * 0.65);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    lp.connect(g); g.connect(this.musicBus);
    for (let i = 0; i < intervals.length; i++) {
      const f = this.midiToFreq(rootMidi + intervals[i]);
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f * 0.965, time);
      o.frequency.exponentialRampToValueAtTime(f, time + 0.11);
      o.detune.value = [-4, 3, 5][i] || 0;
      const og = ctx.createGain();
      og.gain.value = i === 0 ? 0.42 : 0.3;
      o.connect(og); og.connect(lp);
      o.start(time); o.stop(time + dur + 0.05);
    }
  }

  playGondorDrum(time, vel, low = true) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(low ? 108 : 175, time);
    o.frequency.exponentialRampToValueAtTime(low ? 46 : 88, time + 0.16);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(vel, time + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, time + (low ? 0.38 : 0.24));
    o.connect(g); g.connect(this.musicBus);
    o.start(time); o.stop(time + 0.42);
    if (!low && this._noiseBuf) {
      const n = ctx.createBufferSource();
      n.buffer = this._noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 0.9;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(vel * 0.45, time);
      ng.gain.exponentialRampToValueAtTime(0.0001, time + 0.12);
      n.connect(bp); bp.connect(ng); ng.connect(this.musicBus);
      n.start(time); n.stop(time + 0.14);
    }
  }

  scheduleGondorBeat(beatIndex, t, gGain) {
    const pos = beatIndex % 4;
    const barIdx = Math.floor(beatIndex / 4) % GONDOR_CHORDS.length;
    const ch = GONDOR_CHORDS[barIdx];
    if (pos === 0) {
      if (this.gondorPadOscs) {
        for (let i = 0; i < 3; i++) this.gondorPadOscs[i].frequency.setTargetAtTime(this.midiToFreq(ch.pad[i]), t, 0.3);
      }
      this.playGondorHorn(ch.root + 12, t, gGain * 0.9, 2.35, [0, 7, 12]);
      this.playGondorDrum(t, 0.16 * gGain, true);
    } else if (pos === 2) {
      this.playGondorDrum(t, 0.14 * gGain, true);
      this.playGondorDrum(t + GONDOR_BEAT_SEC * 0.5, 0.08 * gGain, false);
    } else {
      this.playGondorDrum(t, 0.11 * gGain, false);
      if (pos === 3) this.playGondorDrum(t + GONDOR_BEAT_SEC * 0.5, 0.065 * gGain, false);
    }
    const note = ch.horn[pos];
    const intervals = pos === 0 ? [0, 7] : pos === 2 ? [0, -5] : [0];
    this.playGondorHorn(note, t + 0.03, gGain * (pos === 0 ? 0.85 : 0.65), pos === 0 ? 1.5 : 0.92, intervals);
  }

  getEffectiveGondorMix() {
    return this.musicMode === 'gondor' ? 1 : (this.musicMode === 'elven' || this.musicMode === 'mordor') ? 0 : this._gondorSmooth;
  }

  _targetGondorMix() {
    if (this.musicMode === 'gondor') return 1;
    if (this.musicMode === 'elven' || this.musicMode === 'mordor') return 0;
    const mM = Math.max(0, Math.min(1, Number(this.mordorMix) || 0));
    return Math.max(0, Math.min(1, Number(this.gondorMix) || 0)) * (1 - mM * 0.8);
  }

  getEffectiveMordorMix() {
    return this.musicMode === 'mordor' ? 1 : (this.musicMode === 'elven' || this.musicMode === 'gondor') ? 0 : this._mixSmooth;
  }

  _targetMordorMix() {
    if (this.musicMode === 'mordor') return 1;
    if (this.musicMode === 'elven' || this.musicMode === 'gondor') return 0;
    const gM = Math.max(0, Math.min(1, Number(this.gondorMix) || 0));
    return Math.max(0, Math.min(1, Number(this.mordorMix) || 0)) * (1 - gM * 0.9);
  }

  _updateMordorSmooth(dt) {
    const target = this._targetMordorMix();
    const step = Math.max(0, dt) / 2.8; // ~2.8s crossfade to target
    const diff = target - this._mixSmooth;
    this._mixSmooth = Math.abs(diff) <= step ? target : this._mixSmooth + Math.sign(diff) * step;
    const gTarget = this._targetGondorMix();
    const gDiff = gTarget - this._gondorSmooth;
    this._gondorSmooth = Math.abs(gDiff) <= step ? gTarget : this._gondorSmooth + Math.sign(gDiff) * step;
    if (this.ctx) {
      this._terrorActive = (this.ctx.currentTime - this._lastTerrorDrop) < 1.3;
    }
  }

  schedule() {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dt = this._lastTickMs ? Math.min(0.5, Math.max(0.001, (nowMs - this._lastTickMs) / 1000)) : 0.18;
    this._lastTickMs = nowMs;
    this._updateMordorSmooth(dt);

    const mix = this._mixSmooth;
    const gMix = this._gondorSmooth;
    const elGain = Math.max(0, 1 - Math.max(mix, gMix));
    const mGain = mix;
    const ctx = this.ctx;

    // Ambience & drone buses follow smooth mix even during fade tails (zero outside active synth mode)
    if (ctx && this.mordorAmbBus) {
      const now = ctx.currentTime;
      const ambTarget = this.enabled && this.mode === 'synth' ? 0.36 * mGain * (this._terrorActive ? 1.2 : 1) : 0;
      this.mordorAmbBus.gain.setTargetAtTime(ambTarget, now, 0.45);
      if (this.mordorPadGain) this.mordorPadGain.gain.setTargetAtTime(this.enabled && this.mode === 'synth' ? 0.22 * mGain : 0, now, 0.6);
      if (this.gondorPadGain) this.gondorPadGain.gain.setTargetAtTime(this.enabled && this.mode === 'synth' ? 0.2 * gMix : 0, now, 0.6);
      if (this.ambBus && this.enabled && this.mode === 'synth' && Math.abs(mix - this._lastAmbMix) > 0.003) {
        this.ambBus.gain.setTargetAtTime(this.waterProximityGain * (1 - 0.85 * mix), now, 0.4);
        this._lastAmbMix = mix;
      }
    }

    if (!this.enabled || this.mode !== 'synth' || !ctx) return;
    const now = ctx.currentTime;
    const lookahead = now + 0.9;

    // Elven scheduler (phase kept advancing continuously; notes skipped when inaudible to save CPU)
    while (this.nextBeatTime < lookahead) {
      const t = this.nextBeatTime;
      const stepInChord = this.beatIndex % 8;

      // Keep Elven pad bus smoothly scaled even when skipping per-note creation
      this.padGain.gain.setTargetAtTime(0.26 * elGain, t, 0.35);

      if (elGain >= 0.02) {
        const chordIdx = Math.floor(this.beatIndex / 8) % this.chords.length;
        const ch = this.chords[chordIdx];
        const human = (Math.random() - 0.5) * 0.018;

        // Pad glide & breath envelope at chord boundaries
        if (stepInChord === 0) {
          for (let i = 0; i < 4; i++) {
            this.padOscs[i].frequency.setTargetAtTime(this.midiToFreq(ch.pad[i]), t, 0.35);
          }
        }

        // Flowing harp pattern (skip some notes randomly for airiness)
        const harpNote = ch.arp[stepInChord];
        const accent = stepInChord === 0 ? 1.35 : stepInChord === 4 ? 1.15 : 0.85;
        this.playHarp(harpNote, t + human, 0.16 * accent * (0.85 + Math.random() * 0.3) * elGain);
        if (stepInChord === 0) {
          // Bass pluck an octave below root
          this.playHarp(ch.pad[0], t, 0.19 * elGain);
        } else if (stepInChord % 3 === 1) {
          this.playHarp(ch.arp[(stepInChord + 2) % 8] - 12, t + 0.23 + human, 0.075 * elGain);
        }

        // Flute melody phrases on longer notes
        if (stepInChord === 1 || stepInChord === 4 || stepInChord === 6) {
          const m = ch.mel[stepInChord];
          const dur = stepInChord === 1 ? this.beatDur * 2.6 : stepInChord === 4 ? this.beatDur * 1.8 : this.beatDur * 1.4;
          this.playFlute(m, t + 0.02, dur, 0.075 * elGain);
        }
      }

      this.beatIndex++;
      this.nextBeatTime += this.beatDur;
    }

    // Mordor independent 5-beat clock (0.56s per beat) — leaves Elven beatDur untouched
    if (mGain >= 0.02) {
      if (this._mNextBeat < now) this._mNextBeat = now + 0.08;
      while (this._mNextBeat < lookahead) {
        this.scheduleMordorBeat(this._mBeatIndex, this._mNextBeat, mGain);
        this._mBeatIndex++;
        this._mNextBeat += MORDOR_BEAT_SEC;
      }

      // Footsteps rhythmic contour cycle: 4 beats of 0.56s = 2.24s; onsets at 0 and +1.0 beat (+0.56s)
      if (this._mFootTime < now) this._mFootTime = now + 0.08;
      while (this._mFootTime < lookahead) {
        this.playFootstep(this._mFootTime, 0.12 * mGain);
        this.playFootstep(this._mFootTime + MORDOR_BEAT_SEC, 0.085 * mGain);
        this._mFootTime += 4 * MORDOR_BEAT_SEC;
      }
    } else {
      // Prevent catch-up burst of overdue Mordor beats when mix rises from silence
      if (this._mNextBeat < now) {
        this._mNextBeat = now + 0.08;
        this._mFootTime = now + 0.08;
      }
    }

    if (gMix >= 0.02) {
      if (this._gNextBeat < now) this._gNextBeat = now + 0.1;
      while (this._gNextBeat < lookahead) {
        this.scheduleGondorBeat(this._gBeatIndex, this._gNextBeat, gMix);
        this._gBeatIndex++;
        this._gNextBeat += GONDOR_BEAT_SEC;
      }
    } else if (this._gNextBeat < now) {
      this._gNextBeat = now + 0.1;
    }
  }

  async setEnabled(on) {
    if (on) {
      if (this.mode === 'file' && this.fileName) {
        this.stopSynth();
        this.audioEl.volume = this.volume;
        try { await this.audioEl.play(); } catch (e) { console.warn(e); }
        this.enabled = true;
        return true;
      }
      this.init();
      this.audioEl.pause();
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      this.mode = 'synth';
      this.enabled = true;
      // Snap crossfade mix on enable so Mordor starts with Mordor mix immediately (no 3s Elven bleed-in)
      this._mixSmooth = this._targetMordorMix();
      this._gondorSmooth = this._targetGondorMix();
      this._lastTickMs = 0;
      this._lastAmbMix = this._mixSmooth;
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.9);
      this.ambBus.gain.setTargetAtTime(this.waterProximityGain * (1 - 0.85 * this._mixSmooth), this.ctx.currentTime, 1.4);
      this.nextBeatTime = this.ctx.currentTime + 0.15;
      this._mNextBeat = this.ctx.currentTime + 0.15;
      this._mBeatIndex = 0;
      this._mFootTime = this.ctx.currentTime + 0.15;
      this._gNextBeat = this.ctx.currentTime + 0.15;
      this._gBeatIndex = 0;
      if (!this.timer) this.timer = setInterval(() => this.schedule(), 180);
      this.schedule();
      return true;
    } else {
      this.enabled = false;
      this.stopSynth();
      this.audioEl.pause();
      return false;
    }
  }

  stopSynth() {
    if (this.ctx && this.master) {
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(0, t, 0.45);
      this.ambBus.gain.setTargetAtTime(0, t, 0.4);
      if (this.mordorAmbBus) this.mordorAmbBus.gain.setTargetAtTime(0, t, 0.4);
      if (this.mordorPadGain) this.mordorPadGain.gain.setTargetAtTime(0, t, 0.4);
      if (this.gondorPadGain) this.gondorPadGain.gain.setTargetAtTime(0, t, 0.4);
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  toggle() {
    return this.setEnabled(!this.enabled);
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.mode === 'file') this.audioEl.volume = this.volume;
    else if (this.ctx && this.enabled) this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.15);
  }

  async loadLocalFile(file) {
    if (!file) return;
    this.init();
    const url = URL.createObjectURL(file);
    this.audioEl.src = url;
    this.fileName = file.name;
    this.mode = 'file';
    this.stopSynth();
    this.enabled = true;
    this.audioEl.volume = this.volume;
    await this.audioEl.play();
    return this.fileName;
  }

  setBuiltinMode() {
    this.audioEl.pause();
    this.mode = 'synth';
    if (this.enabled && this.ctx) {
      this.nextBeatTime = this.ctx.currentTime + 0.15;
      this._mNextBeat = this.ctx.currentTime + 0.15;
      this._mFootTime = this.ctx.currentTime + 0.15;
      this._gNextBeat = this.ctx.currentTime + 0.15;
      this._gBeatIndex = 0;
      if (!this.timer) this.timer = setInterval(() => this.schedule(), 180);
      this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.35);
    }
  }

  setGondorMix(w) {
    this.gondorMix = Math.max(0, Math.min(1, Number(w) || 0));
    return this.gondorMix;
  }

  setMordorMix(w) {
    // Pure state setter — NEVER initializes/resumes AudioContext, never touches master.gain or enabled.
    this.mordorMix = Math.max(0, Math.min(1, Number(w) || 0));
    return this.mordorMix;
  }

  setMusicMode(mode) {
    if (!MUSIC_MODES.has(mode)) return this.musicMode;
    this.musicMode = mode;
    if (this.enabled && this.mode === 'synth' && this.ctx && !this.timer) {
      this.timer = setInterval(() => this.schedule(), 180);
    }
    return this.musicMode;
  }

  triggerTerrorDrop() {
    // Peak-dread signature silence (Shore/Reymore program-note observation): abrupt cut, ~1.1s hold, slow swell.
    if (!this.ctx || !this.enabled || this.mode !== 'synth' || !this.musicDuck) return false;
    const now = this.ctx.currentTime;
    if (now - this._lastTerrorDrop < 22) return false;
    this._lastTerrorDrop = now;
    const g = this.musicDuck.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(1, now);
    g.linearRampToValueAtTime(0.05, now + 0.18);
    g.setValueAtTime(0.05, now + 0.18 + 1.1);
    g.linearRampToValueAtTime(1.0, now + 0.18 + 1.1 + 2.2);
    this._terrorActive = true;
    return true;
  }

  waterGainForDistance(distance, mixOverride) {
    const d = Number.isFinite(distance) ? Math.max(0, distance) : 40;
    const falloff = 0.12 + 0.88 / (1 + Math.pow(d / 22, 1.5));
    const mix = mixOverride === undefined
      ? this.getEffectiveMordorMix()
      : Math.max(0, Math.min(1, Number(mixOverride) || 0));
    return 0.42 * falloff * (1 - 0.85 * mix);
  }

  setWaterProximity(distance) {
    const d = Number.isFinite(distance) ? Math.max(0, distance) : 40;
    this.waterProximity = d;
    this.waterProximityGain = this.waterGainForDistance(d, 0);
    const mix = this.mode === 'synth' ? this.getEffectiveMordorMix() : 0;
    const targetGain = this.waterProximityGain * (1 - 0.85 * mix);
    // Only the river ambience bus, and only while enabled in built-in synth mode.
    // Never initialises or resumes Web Audio and never touches music, master or file playback.
    if (this.ctx && this.ambBus && this.enabled && this.mode === 'synth') {
      this.ambBus.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.35);
      this._lastAmbMix = this.getEffectiveMordorMix();
    }
    return targetGain;
  }
}
