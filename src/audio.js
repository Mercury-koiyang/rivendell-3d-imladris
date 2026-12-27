// Original Web Audio Elvish-inspired score + river ambience + optional local mp3 loop.
// Synthesizes harp arpeggios, formant choir pad, warm strings, breathy flute and river noise.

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
    this.musicBus.connect(this.dry);
    this.musicBus.connect(this.reverb);
    this.reverb.connect(this.wet);
    this.dry.connect(this.master);
    this.wet.connect(this.master);

    // River / waterfall ambience bus (separate gentle level)
    this.ambBus = ctx.createGain();
    this.ambBus.gain.value = 0.0;
    this.ambBus.connect(this.master);

    this.setupAmbience();
    this.setupPadVoices();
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

  schedule() {
    if (!this.enabled || this.mode !== 'synth' || !this.ctx) return;
    const ctx = this.ctx;
    const lookahead = ctx.currentTime + 0.9;
    while (this.nextBeatTime < lookahead) {
      const stepInChord = this.beatIndex % 8;
      const chordIdx = Math.floor(this.beatIndex / 8) % this.chords.length;
      const ch = this.chords[chordIdx];
      const t = this.nextBeatTime;
      const human = (Math.random() - 0.5) * 0.018;

      // Pad glide & breath envelope at chord boundaries
      if (stepInChord === 0) {
        for (let i = 0; i < 4; i++) {
          this.padOscs[i].frequency.setTargetAtTime(this.midiToFreq(ch.pad[i]), t, 0.35);
        }
        this.padGain.gain.setTargetAtTime(0.26, t, 0.7);
      }

      // Flowing harp pattern (skip some notes randomly for airiness)
      const harpNote = ch.arp[stepInChord];
      const accent = stepInChord === 0 ? 1.35 : stepInChord === 4 ? 1.15 : 0.85;
      this.playHarp(harpNote, t + human, 0.16 * accent * (0.85 + Math.random() * 0.3));
      if (stepInChord === 0) {
        // Bass pluck an octave below root
        this.playHarp(ch.pad[0], t, 0.19);
      } else if (stepInChord % 3 === 1) {
        this.playHarp(ch.arp[(stepInChord + 2) % 8] - 12, t + 0.23 + human, 0.075);
      }

      // Flute melody phrases on longer notes
      if (stepInChord === 1 || stepInChord === 4 || stepInChord === 6) {
        const m = ch.mel[stepInChord];
        const dur = stepInChord === 1 ? this.beatDur * 2.6 : stepInChord === 4 ? this.beatDur * 1.8 : this.beatDur * 1.4;
        this.playFlute(m, t + 0.02, dur, 0.075);
      }

      this.beatIndex++;
      this.nextBeatTime += this.beatDur;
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
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      this.mode = 'synth';
      this.enabled = true;
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.9);
      this.ambBus.gain.setTargetAtTime(this.waterProximityGain, this.ctx.currentTime, 1.4);
      this.nextBeatTime = this.ctx.currentTime + 0.15;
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
    this.mode = 'synth';
  }

  waterGainForDistance(distance) {
    const d = Number.isFinite(distance) ? Math.max(0, distance) : 40;
    const falloff = 0.12 + 0.88 / (1 + Math.pow(d / 22, 1.5));
    return 0.42 * falloff;
  }

  setWaterProximity(distance) {
    const d = Number.isFinite(distance) ? Math.max(0, distance) : 40;
    this.waterProximity = d;
    this.waterProximityGain = this.waterGainForDistance(d);
    // Only the river ambience bus, and only while enabled in built-in synth mode.
    // Never initialises or resumes Web Audio and never touches music, master or file playback.
    if (this.ctx && this.ambBus && this.enabled && this.mode === 'synth') {
      this.ambBus.gain.setTargetAtTime(this.waterProximityGain, this.ctx.currentTime, 0.35);
    }
    return this.waterProximityGain;
  }
}
