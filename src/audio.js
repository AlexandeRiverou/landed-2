// Tiny WebAudio synth: no audio files, just beeps with ambition (plus a calm soundtrack, see music.js).
import { Music } from './music.js';
export class Sfx {
  constructor() { this.ctx = null; this.muted = false; this.nextThump = 0; this.nextTick = 0; }

  // Wakes the audio inside a touch, click or key press. iPhones only let sound start in the input itself (not a moment
  // later), so this just makes and resumes the context and plays one silent sample; init() builds the rest.
  // It also runs again on later inputs while the sound is stopped: iOS stops it on a call or an app switch ('interrupted').
  unlock() {
    this.playThroughSilentSwitch();
    if (!this.ctx) try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { this.ctx = null; return; }
    if (this.ctx.state === 'running') return;
    this.ctx.resume?.();
    try { const s = this.ctx.createBufferSource(); s.buffer = this.ctx.createBuffer(1, 1, 22050); s.connect(this.ctx.destination); s.start(0); } catch { /* not needed here */ }
  }

  // iPhone and iPad: Safari plays Web Audio as "ambient" sound, which the ring / silent switch mutes, so in Safari on a
  // phone set to silent the game had no music or sounds at all (the Claude app's preview plays them anyway). Asking for
  // 'playback' makes the game sound like a video does. iOS 17+ has navigator.audioSession for that; an older iPhone gets
  // the same from a silent looping <audio> element started inside the touch. Desktop browsers are left as they are.
  playThroughSilentSwitch() {
    if (this.sessionSet) return;
    const nav = window.navigator;
    if (nav.audioSession) {
      this.sessionSet = true;
      try { nav.audioSession.type = 'playback'; } catch { /* older Safari: no session types */ }
      return;
    }
    const ios = /iP(hone|ad|od)/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
    if (!ios || typeof Audio === 'undefined') { this.sessionSet = true; return; }
    if (!this.keepAwake) {
      // A quarter second of 8-bit silence as a tiny WAV (44-byte header + samples at the 128 midpoint).
      const n = 2000, b = new DataView(new ArrayBuffer(44 + n)), str = (o, t) => { for (let i = 0; i < t.length; i++) b.setUint8(o + i, t.charCodeAt(i)); };
      str(0, 'RIFF'); b.setUint32(4, 36 + n, true); str(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true);
      b.setUint16(22, 1, true); b.setUint32(24, 8000, true); b.setUint32(28, 8000, true); b.setUint16(32, 1, true);
      b.setUint16(34, 8, true); str(36, 'data'); b.setUint32(40, n, true);
      for (let i = 0; i < n; i++) b.setUint8(44 + i, 128);
      const el = new Audio(URL.createObjectURL(new Blob([b.buffer], { type: 'audio/wav' })));
      el.loop = true; el.setAttribute('playsinline', ''); el.setAttribute('x-webkit-airplay', 'deny');
      this.keepAwake = el;
    }
    const p = this.keepAwake.play();
    if (p?.then) p.then(() => { this.sessionSet = true; }, () => {}); // refused: try again on the next touch
    else this.sessionSet = true;
  }

  init() {
    if (this.master) { this.ctx.resume?.(); return; }
    if (!this.ctx) try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { this.ctx = null; return; }
    this.ctx.resume?.();
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5; // a saved "sound off" holds from the first frame
    this.master.connect(c.destination);

    this.engFilter = c.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.frequency.value = 150;
    this.engGain = c.createGain();
    this.engGain.gain.value = 0;
    this.eng = c.createOscillator(); this.eng.type = 'sawtooth'; this.eng.frequency.value = 70;
    this.eng2 = c.createOscillator(); this.eng2.type = 'square'; this.eng2.frequency.value = 35;
    this.eng.connect(this.engFilter); this.eng2.connect(this.engFilter);
    this.engFilter.connect(this.engGain); this.engGain.connect(this.master);
    this.eng.start(); this.eng2.start();

    const len = c.sampleRate;
    this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // Wind: looping noise through a soft bandpass, louder the faster you go (see setEngine).
    this.windGain = c.createGain();
    this.windGain.gain.value = 0;
    const wind = c.createBufferSource(); wind.buffer = this.noiseBuf; wind.loop = true;
    const wf = c.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 900; wf.Q.value = 0.7;
    wind.connect(wf); wf.connect(this.windGain); this.windGain.connect(this.master);
    wind.start();
    this.music = new Music(c, this.master);
  }

  update() { this.music?.update(); }

  // wind01: 0 at cruise, 1 at full boost (main.js step).
  setEngine(ratio, on, wind01 = 0, windOn = on) { // windOn: the wind can blow with the engine cut (engine.js)
    if (!this.master) return;
    const t = this.ctx.currentTime;
    this.eng.frequency.setTargetAtTime(50 + ratio * 30, t, 0.3);
    this.eng2.frequency.setTargetAtTime(25 + ratio * 15, t, 0.3);
    this.engFilter.frequency.setTargetAtTime(120 + ratio * 160, t, 0.3);
    this.engGain.gain.setTargetAtTime(on ? 0.015 : 0, t, 0.4); // quiet: no droning
    this.windGain.gain.setTargetAtTime(windOn ? 0.09 * wind01 : 0, t, 0.3);
  }

  tone(freq, dur, { type = 'sine', vol = 0.2, slide = 0, delay = 0, pan = 0 } = {}) {
    if (!this.master || this.muted) return;
    const c = this.ctx, t = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(this.master); }
    else g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  noise(dur, { vol = 0.3, freq = 1200, delay = 0 } = {}) {
    if (!this.master || this.muted) return;
    const c = this.ctx, t = c.currentTime + delay;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(80, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master);
    s.start(t); s.stop(t + dur + 0.05);
  }

  success() { [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.25, { type: 'triangle', vol: 0.18, delay: i * 0.08 })); }
  ding(p = 1) { this.tone(880 * p, 0.3, { type: 'triangle', vol: 0.15 }); this.tone(1320 * p, 0.3, { type: 'sine', vol: 0.08, delay: 0.05 }); }
  pop() { this.tone(600, 0.12, { type: 'square', vol: 0.08, slide: 600 }); this.noise(0.08, { vol: 0.15, freq: 3000 }); }
  // A gallery target taking a bullet: a tinny carnival clank (played with pop()).
  clank() { this.tone(1100, 0.1, { type: 'square', vol: 0.06, slide: -400 }); this.noise(0.05, { vol: 0.12, freq: 4000 }); }
  shoot() { this.tone(700, 0.06, { type: 'triangle', vol: 0.018, slide: -350 }); }
  hit() { this.noise(0.15, { vol: 0.25, freq: 2000 }); this.tone(160, 0.15, { type: 'sawtooth', vol: 0.1, slide: -80 }); }
  // A bullet hitting the ground: a soft low thud. At most one per 70 ms, so a burst rumbles instead of clipping.
  thump() {
    if (!this.master || this.ctx.currentTime < this.nextThump) return;
    this.nextThump = this.ctx.currentTime + 0.07;
    this.noise(0.18, { vol: 0.12, freq: 500 }); this.tone(110, 0.16, { type: 'sine', vol: 0.12, slide: -60 });
  }
  // Your bullet hitting an enemy: a bright little tick, so hitting sounds nothing like being hit. At most one per 60 ms.
  tick() {
    if (!this.master || this.ctx.currentTime < this.nextTick) return;
    this.nextTick = this.ctx.currentTime + 0.06;
    this.tone(1800, 0.05, { type: 'triangle', vol: 0.05 }); this.tone(2400, 0.04, { type: 'sine', vol: 0.03, delay: 0.02 });
  }
  nearMiss() { this.noise(0.22, { vol: 0.1, freq: 2600 }); this.tone(900, 0.22, { type: 'triangle', vol: 0.05, slide: -500 }); } // something zipped past
  whoosh() { this.noise(0.45, { vol: 0.14, freq: 1600 }); this.tone(300, 0.45, { type: 'triangle', vol: 0.04, slide: 300 }); }
  // The pull-up warning (pullup.js): a soft two-note beep, a touch higher when it's urgent.
  pullUp(urgent = false) {
    const k = urgent ? 1.2 : 1;
    this.tone(988 * k, 0.07, { type: 'triangle', vol: 0.05 }); this.tone(740 * k, 0.07, { type: 'triangle', vol: 0.05, delay: 0.07 });
  }
  // A hurt engine coughing (damage.js): two dull pops and a sagging growl.
  sputter() {
    this.noise(0.09, { vol: 0.22, freq: 420 }); this.noise(0.08, { vol: 0.18, freq: 360, delay: 0.14 });
    this.tone(70, 0.3, { type: 'square', vol: 0.05, slide: -30 });
  }
  explode() { this.noise(1.0, { vol: 0.5, freq: 900 }); this.tone(90, 0.8, { type: 'sawtooth', vol: 0.15, slide: -60 }); }
  firework() { this.noise(0.5, { vol: 0.12, freq: 2500 }); }
  zap() { this.tone(1400, 0.2, { type: 'sawtooth', vol: 0.08, slide: -1200 }); this.noise(0.2, { vol: 0.2, freq: 5000 }); }
  ping(pan = 0, pitch = 1, vol = 0.12) { this.tone(1200 * pitch, 0.18, { type: 'sine', vol, pan }); }
  honk(p = 1, delay = 0) { this.tone(330 * p, 0.22, { type: 'sawtooth', vol: 0.12, slide: -60, delay }); this.tone(320 * p, 0.22, { type: 'square', vol: 0.05, slide: -60, delay }); }
  quack() { this.tone(640, 0.09, { type: 'sawtooth', vol: 0.09, slide: -280 }); this.tone(600, 0.14, { type: 'sawtooth', vol: 0.09, slide: -300, delay: 0.13 }); }
  // A hidden coin: a bright two-note ka-ching and a shimmer, a whole step higher for each coin already found this flight.
  coin(step = 0) {
    const k = 2 ** ((Math.min(step, 7) * 2) / 12);
    this.tone(988 * k, 0.08, { type: 'square', vol: 0.05 });
    this.tone(1319 * k, 0.4, { type: 'square', vol: 0.05, delay: 0.07 });
    this.tone(2637 * k, 0.45, { type: 'sine', vol: 0.05, delay: 0.07 });
    [1568, 2093, 2637, 3136].forEach((f, i) => this.tone(f * k, 0.18, { type: 'sine', vol: 0.035, delay: 0.18 + i * 0.05 }));
  }
  // A coin landing in the tally under the score: a soft tick, climbing.
  coinTick(i = 0) { this.tone(1760 * 2 ** (Math.min(i, 8) / 12), 0.07, { type: 'triangle', vol: 0.05 }); }
  // A lore note: paper rustling, then a soft warm chord. Quiet on purpose.
  page() {
    this.noise(0.12, { vol: 0.07, freq: 5000 }); this.noise(0.16, { vol: 0.05, freq: 3500, delay: 0.1 });
    [392, 494, 587, 784].forEach((f, i) => this.tone(f, 0.9, { type: 'sine', vol: 0.045, delay: 0.2 + i * 0.09 }));
  }
  sparkle() { [1568, 2093, 2637, 3136].forEach((f, i) => this.tone(f, 0.2, { type: 'sine', vol: 0.07, delay: i * 0.07 })); }
  nag() { this.tone(520, 0.12, { type: 'triangle', vol: 0.1 }); this.tone(390, 0.18, { type: 'triangle', vol: 0.1, delay: 0.12 }); }
  // A tiny crowd: a patter of noise claps and a rising "wooo".
  cheer() {
    for (let i = 0; i < 16; i++) this.noise(0.05, { vol: 0.1, freq: 2000 + Math.random() * 2500, delay: i * 0.045 + Math.random() * 0.03 });
    this.tone(500, 0.6, { type: 'triangle', vol: 0.06, slide: 300 });
  }
  // Menu buttons: a soft tick when one is pointed at or focused, a gentle two-note press when it's chosen.
  hover() { this.tone(1568, 0.05, { type: 'triangle', vol: 0.025 }); }
  press() { this.tone(784, 0.09, { type: 'triangle', vol: 0.06, slide: 200 }); this.tone(1175, 0.14, { type: 'sine', vol: 0.035, delay: 0.035 }); }
  sad() { [392, 370, 349, 330].forEach((f, i) => this.tone(f, i === 3 ? 0.7 : 0.3, { type: 'sawtooth', vol: 0.07, delay: i * 0.3, slide: i === 3 ? -40 : 0 })); }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }
}
