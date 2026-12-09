// Procedural sound: every effect and the ambient music is synthesized with WebAudio.
export class Audio {
  constructor() {
    this.ctx = null;
    this.master = 0.8;
    this.musicVol = 0.5;
    this.sfxVol = 1;     // blocks, creatures, the player
    this.ambientVol = 1; // rain and thunder
    this.listener = { pos: [0, 0, 0], yaw: 0 };
    this.musicTimer = 20;
    this.rainLevel = 0;
  }

  // Must be called from a user gesture.
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.out = ctx.createGain();
    this.out.gain.value = this.master;
    this.out.connect(ctx.destination);
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.musicVol;
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = this.sfxVol;
    this.sfxBus.connect(this.out);
    this.ambientBus = ctx.createGain();
    this.ambientBus.gain.value = this.ambientVol;
    this.ambientBus.connect(this.out);
    // Simple echo for the music.
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.42;
    const fb = ctx.createGain();
    fb.gain.value = 0.35;
    this.musicBus.connect(this.out);
    this.musicBus.connect(delay);
    delay.connect(fb); fb.connect(delay);
    delay.connect(this.out);
    // White noise buffer
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // Rain loop
    const rs = ctx.createBufferSource();
    rs.buffer = this.noise; rs.loop = true;
    const rf = ctx.createBiquadFilter();
    rf.type = 'lowpass'; rf.frequency.value = 1400;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    rs.connect(rf); rf.connect(this.rainGain); this.rainGain.connect(this.ambientBus);
    rs.start();
  }

  setVolumes(master, music, sfx = this.sfxVol, ambient = this.ambientVol) {
    this.master = master; this.musicVol = music; this.sfxVol = sfx; this.ambientVol = ambient;
    if (!this.ctx) return;
    this.out.gain.value = master;
    this.musicBus.gain.value = music;
    this.sfxBus.gain.value = sfx;
    this.ambientBus.gain.value = ambient;
  }

  setListener(pos, yaw) { this.listener.pos = pos; this.listener.yaw = yaw; }

  setRain(level) {
    if (!this.ctx) return;
    this.rainGain.gain.setTargetAtTime(level * 0.22, this.ctx.currentTime, 0.5);
  }

  // Routing for a positional sound: returns the node to connect into.
  bus(vol, pos, out = this.sfxBus) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    let gain = vol;
    if (pos) {
      const l = this.listener.pos;
      const dx = pos[0] - l[0], dy = pos[1] - l[1], dz = pos[2] - l[2];
      const dist = Math.hypot(dx, dy, dz);
      gain *= Math.max(0, 1 - dist / 40);
      if (gain <= 0.001) return null;
      const p = ctx.createStereoPanner();
      const rx = Math.cos(this.listener.yaw), rz = -Math.sin(this.listener.yaw);
      p.pan.value = Math.max(-1, Math.min(1, (dx * rx + dz * rz) / (dist || 1)));
      g.connect(p); p.connect(out);
    } else g.connect(out);
    g.gain.value = gain;
    return g;
  }

  noiseBurst(dest, t, dur, type, freq, q = 1, vol = 1, attack = 0.002) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest);
    s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
    return f;
  }

  tone(dest, t, dur, type, f0, f1, vol = 1, attack = 0.005) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.05);
    return o;
  }

  play(name, opts = {}) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const p = opts.pitch ?? (0.9 + Math.random() * 0.2);
    const vol = opts.vol ?? 1;
    // Thunder belongs with the weather; everything else is a sound effect.
    const dest = this.bus(vol, opts.pos, name === 'thunder' ? this.ambientBus : this.sfxBus);
    if (!dest) return;
    // Block sounds by material. Each has a low body (a thump or knock, under about 400 Hz) and its
    // own texture on top, so materials sound apart: stone clacks, wood knocks hollow, glass rings,
    // dirt thuds, grass rustles, sand hisses and snow crunches softly.
    const mat = (m, dur, v) => {
      switch (m) {
        case 'stone':
          this.noiseBurst(dest, t, dur * 0.5, 'bandpass', 1100 * p, 1.4, v * 0.55);
          this.noiseBurst(dest, t, dur, 'lowpass', 340 * p, 1, v * 0.9);
          this.tone(dest, t, dur * 0.6, 'sine', 150 * p, 90 * p, v * 0.35, 0.002);
          break;
        case 'wood':
          this.noiseBurst(dest, t, dur * 0.7, 'bandpass', 430 * p, 6, v * 1.1);
          this.tone(dest, t, dur, 'triangle', 190 * p, 130 * p, v * 0.35, 0.003);
          this.tone(dest, t, dur * 0.5, 'sine', 360 * p, 330 * p, v * 0.12, 0.002);
          break;
        case 'glass':
          this.noiseBurst(dest, t, dur * 1.2, 'highpass', 2800, 0.7, v * 0.3);
          for (let i = 0; i < (dur > 0.15 ? 4 : 1); i++) {
            const f = (1300 + Math.random() * 1100) * p, d = i * 0.035 * Math.random();
            this.tone(dest, t + d, 0.18, 'sine', f, f * 0.94, v * 0.09);
          }
          this.tone(dest, t, dur * 0.5, 'sine', 210 * p, 150 * p, v * 0.15, 0.002);
          break;
        case 'sand':
          this.noiseBurst(dest, t, dur * 1.2, 'lowpass', 1100 * p, 0.7, v * 0.75, 0.02);
          this.noiseBurst(dest, t + dur * 0.15, dur, 'bandpass', 600 * p, 1, v * 0.45, 0.02);
          break;
        case 'snow':
          this.noiseBurst(dest, t, dur * 1.1, 'lowpass', 480 * p, 0.8, v * 1.0, 0.015);
          for (let i = 0; i < 3; i++) this.noiseBurst(dest, t + dur * (0.1 + i * 0.25), Math.max(0.02, dur * 0.18), 'bandpass', 1500 * p, 2.5, v * 0.3, 0.004);
          break;
        case 'grass':
          for (let i = 0; i < 3; i++) this.noiseBurst(dest, t + dur * i * 0.22, dur * 0.55, 'bandpass', (700 + i * 120) * p, 1.3, v * 0.7, 0.006);
          this.noiseBurst(dest, t, dur * 0.6, 'lowpass', 300 * p, 1, v * 0.5);
          break;
        default: // dirt
          this.noiseBurst(dest, t, dur, 'lowpass', 420 * p, 1, v * 0.85, 0.006);
          this.tone(dest, t, dur * 0.7, 'sine', 95 * p, 60 * p, v * 0.3, 0.004);
          break;
      }
    };
    switch (name) {
      case 'break': mat(opts.mat, 0.22, 1.2); break;
      case 'place': mat(opts.mat, 0.12, 0.9); break;
      case 'dig': mat(opts.mat, 0.07, 0.5); break;
      case 'step': mat(opts.mat, 0.07, 0.22); break;
      case 'hurt': this.tone(dest, t, 0.25, 'square', 320 * p, 140 * p, 0.25); this.noiseBurst(dest, t, 0.15, 'lowpass', 900, 1, 0.5); break;
      case 'eat': for (let i = 0; i < 3; i++) this.noiseBurst(dest, t + i * 0.09, 0.07, 'bandpass', 1400 + Math.random() * 800, 2, 0.5); break;
      case 'burp': this.tone(dest, t, 0.35, 'sawtooth', 120, 70, 0.25); break;
      case 'pop': this.tone(dest, t, 0.09, 'sine', 600 * p, 1400 * p, 0.25); break;
      case 'click': this.tone(dest, t, 0.05, 'square', 1200, 900, 0.08); break;
      case 'achievement': for (let i = 0; i < 3; i++) this.tone(dest, t + i * 0.1, 0.18, 'triangle', [660, 880, 1320][i], [660, 880, 1320][i], 0.2); break;
      case 'craft': this.tone(dest, t, 0.12, 'triangle', 520, 780, 0.2); this.tone(dest, t + 0.08, 0.16, 'triangle', 780, 1040, 0.18); break;
      case 'splash': this.noiseBurst(dest, t, 0.5, 'lowpass', 1200, 1, 0.8, 0.02); break;
      case 'swing': this.noiseBurst(dest, t, 0.12, 'bandpass', 1800 * p, 0.6, 0.25, 0.03); break;
      case 'door': {
        // A door swinging: wood knocks dull and low, iron rings; opening rises, closing falls and thuds.
        const [a, b] = opts.open ? [1, 1.25] : [1.2, 0.9];
        if (opts.mat === 'metal') {
          this.tone(dest, t, 0.3, 'square', 180 * p * a, 180 * p * b, 0.06, 0.01);
          this.noiseBurst(dest, t + (opts.open ? 0 : 0.06), 0.18, 'bandpass', 1900 * p, 4, 0.5);
          this.tone(dest, t + 0.05, 0.5, 'sine', 620 * p, 600 * p, 0.08);
        } else {
          this.noiseBurst(dest, t, 0.25, 'bandpass', 420 * p * a, 2, 0.5, 0.03);
          this.tone(dest, t, 0.22, 'triangle', 300 * p * a, 300 * p * b, 0.08, 0.02);
          if (!opts.open) this.noiseBurst(dest, t + 0.12, 0.12, 'lowpass', 500 * p, 1, 0.9);
        }
        break;
      }
      case 'hit': this.noiseBurst(dest, t, 0.1, 'lowpass', 1000, 1, 0.8); this.tone(dest, t, 0.1, 'sine', 160, 90, 0.4); break;
      case 'thunder': {
        const f = this.noiseBurst(dest, t, 4.5, 'lowpass', 400, 0.5, 1.6, 0.05);
        f.frequency.exponentialRampToValueAtTime(90, t + 4);
        this.noiseBurst(dest, t, 0.4, 'lowpass', 2500, 0.5, 0.8 * (opts.crack ?? 0.5));
        break;
      }
      case 'buckIdle': {
        const o = this.tone(dest, t, 0.45, 'sawtooth', 180 * p, 120 * p, 0.12, 0.05);
        const lfo = this.ctx.createOscillator(); const lg = this.ctx.createGain();
        lfo.frequency.value = 18; lg.gain.value = 20; lfo.connect(lg); lg.connect(o.frequency); lfo.start(t); lfo.stop(t + 0.5);
        break;
      }
      case 'buckHurt': this.tone(dest, t, 0.3, 'sawtooth', 340 * p, 200 * p, 0.18); break;
      case 'hollowIdle': {
        this.tone(dest, t, 1.4, 'sawtooth', 90 * p, 70 * p, 0.08, 0.4);
        this.tone(dest, t, 1.4, 'sawtooth', 93 * p, 71 * p, 0.08, 0.4);
        break;
      }
      case 'hollowHurt': this.tone(dest, t, 0.35, 'sawtooth', 160 * p, 80 * p, 0.2); break;
      case 'hollowAttack': this.noiseBurst(dest, t, 0.2, 'bandpass', 500, 2, 0.6); break;
      default: break;
    }
  }

  // Occasional generative ambient music (soft pentatonic phrases).
  update(dt) {
    if (!this.ctx || this.ctx.state !== 'running' || this.musicVol <= 0) return;
    this.musicTimer -= dt;
    if (this.musicTimer > 0) return;
    this.musicTimer = 70 + Math.random() * 90;
    const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
    const root = [196, 220, 174.6, 233.1][Math.floor(Math.random() * 4)];
    let t = this.ctx.currentTime + 0.5;
    const notes = 14 + Math.floor(Math.random() * 10);
    let step = Math.floor(Math.random() * 5);
    for (let i = 0; i < notes; i++) {
      step = Math.max(0, Math.min(scale.length - 1, step + Math.floor(Math.random() * 5) - 2));
      const f = root * Math.pow(2, scale[step] / 12);
      const dur = 1.6 + Math.random() * 1.6;
      this.tone(this.musicBus, t, dur, 'sine', f, f, 0.09, 0.04);
      this.tone(this.musicBus, t, dur * 0.6, 'triangle', f * 2, f * 2, 0.02, 0.02);
      if (i % 4 === 0) this.tone(this.musicBus, t, 4, 'sine', root / 2, root / 2, 0.05, 0.6);
      t += [0.5, 0.75, 1, 1, 1.5][Math.floor(Math.random() * 5)];
    }
  }
}
