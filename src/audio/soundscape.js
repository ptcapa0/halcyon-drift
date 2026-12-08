function createPinkNoiseBuffer(ctx, seconds = 4) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
    b6 = white * 0.115926;
  }
  return buffer;
}

export class Soundscape {
  constructor(world) {
    this.world = world;
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.unlocked = false;

    this.windFilter = null;
    this.windGain = null;
    this.waterFilter = null;
    this.waterGain = null;
    this.padGain = null;
    this.noiseBuffer = null;

    this._chimeTimer = 2.0;
    this._padOsc1 = null;
    this._padOsc2 = null;
  }

  setWorld(world) {
    this.world = world;
    if (this._padOsc1 && this._padOsc2 && this.ctx) {
      const now = this.ctx.currentTime;
      this._padOsc1.frequency.setTargetAtTime(world.genome.rootHz * 0.5, now, 0.8);
      this._padOsc2.frequency.setTargetAtTime(world.genome.rootHz * 0.75, now, 0.8);
    }
  }

  unlock() {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended' && !this.muted) {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.72;
    this.master.connect(this.ctx.destination);

    this.noiseBuffer = createPinkNoiseBuffer(this.ctx, 4);

    // Continuous Wind / Jetstream layer
    const windSrc = this.ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;
    this.windFilter = this.ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 320;
    this.windFilter.Q.value = 0.85;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0.04;
    windSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    windSrc.start();

    // Continuous Surf / Underwater Hydrophone layer
    const waterSrc = this.ctx.createBufferSource();
    waterSrc.buffer = this.noiseBuffer;
    waterSrc.loop = true;
    this.waterFilter = this.ctx.createBiquadFilter();
    this.waterFilter.type = 'lowpass';
    this.waterFilter.frequency.value = 360;
    this.waterGain = this.ctx.createGain();
    this.waterGain.gain.value = 0.02;
    waterSrc.connect(this.waterFilter);
    this.waterFilter.connect(this.waterGain);
    this.waterGain.connect(this.master);
    waterSrc.start();

    // Subtle serene harmonic drone
    this._padOsc1 = this.ctx.createOscillator();
    this._padOsc2 = this.ctx.createOscillator();
    this._padOsc1.type = 'sine';
    this._padOsc2.type = 'triangle';
    this._padOsc1.frequency.value = this.world.genome.rootHz * 0.5;
    this._padOsc2.frequency.value = this.world.genome.rootHz * 0.75;

    const padFilter = this.ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 420;
    this.padGain = this.ctx.createGain();
    this.padGain.gain.value = 0.028;

    this._padOsc1.connect(padFilter);
    this._padOsc2.connect(padFilter);
    padFilter.connect(this.padGain);
    this.padGain.connect(this.master);
    this._padOsc1.start();
    this._padOsc2.start();

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.unlocked = true;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.72, this.ctx.currentTime, 0.08);
    }
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended' && !this.muted) {
      this.ctx.resume().catch(() => {});
    }
  }

  playNote(semitones, duration = 2.6, volume = 0.06) {
    if (!this.unlocked || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const freq = this.world.genome.rootHz * Math.pow(2, semitones / 12);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + duration + 0.05);
  }

  playFootstep(surface, speed) {
    if (!this.unlocked || this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = surface === 'stone' ? 950 : surface === 'sand' ? 680 : 420;
    filter.Q.value = 1.4;

    const gain = this.ctx.createGain();
    const vol = Math.min(0.14, 0.04 + speed * 0.006);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(now, Math.random() * 2.0, 0.11);
  }

  playSplash(speed) {
    if (!this.unlocked || this.muted || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1600, now);
    filter.frequency.exponentialRampToValueAtTime(260, now + 0.65);

    const gain = this.ctx.createGain();
    const vol = Math.min(0.32, 0.10 + speed * 0.006);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(now, Math.random() * 1.5, 0.75);
  }

  playBeaconChime() {
    if (!this.unlocked || this.muted || !this.ctx) return;
    const intervals = this.world.genome.scale.intervals;
    [0, 2, 4].forEach((idx, step) => {
      const semi = intervals[idx % intervals.length] + (step === 2 ? 12 : 0);
      setTimeout(() => this.playNote(semi, 3.2, 0.07), step * 140);
    });
  }

  update(dt, state, events) {
    if (!this.unlocked || !this.ctx) return;
    const now = this.ctx.currentTime;

    const underwater = Math.min(1, Math.max(0, state.eyeDepth > 0.02 ? 1 : 0));
    const speed = state.speed;

    // Sculpt wind layer by speed & altitude
    const windFreq = 220 + Math.min(3200, speed * 5.8 + (state.mach > 0.8 ? 900 : 0));
    const windVol = underwater > 0.5
      ? 0.005
      : Math.min(0.26, 0.025 + Math.pow(Math.min(1, speed / 350), 0.75) * 0.22);
    this.windFilter.frequency.setTargetAtTime(windFreq, now, 0.08);
    this.windGain.gain.setTargetAtTime(windVol, now, 0.08);

    // Sculpt ocean surf & underwater layer
    const seaProx = Math.max(0, 1 - Math.abs(state.altitudeASL) / 45);
    const surfGain = underwater > 0.5
      ? 0.14 + Math.min(0.12, speed * 0.006)
      : seaProx * 0.075;
    const surfFreq = underwater > 0.5 ? 190 + speed * 8 : 380;
    this.waterFilter.frequency.setTargetAtTime(surfFreq, now, 0.1);
    this.waterGain.gain.setTargetAtTime(surfGain, now, 0.1);

    // Process physics foley events
    for (const ev of events) {
      if (ev.type === 'footstep') this.playFootstep(ev.surface, ev.speed);
      else if (ev.type === 'splash') this.playSplash(ev.speed);
      else if (ev.type === 'breach') {
        this.playSplash(8);
        this.playNote(12, 2.2, 0.05);
      } else if (ev.type === 'takeoff') {
        this.playNote(7, 2.0, 0.045);
      } else if (ev.type === 'sonicBloom') {
        this.playNote(12, 3.0, 0.065);
        this.playNote(19, 3.4, 0.045);
      } else if (ev.type === 'beaconChime') {
        this.playBeaconChime();
      }
    }

    // Gentle generative wind-chime ambience
    this._chimeTimer -= dt;
    if (this._chimeTimer <= 0) {
      this._chimeTimer = 3.5 + Math.random() * 5.0;
      const intervals = this.world.genome.scale.intervals;
      const note = intervals[Math.floor(Math.random() * intervals.length)] + (Math.random() > 0.65 ? 12 : 0);
      this.playNote(note, 3.2, 0.032);
    }
  }
}
