// Stunt combos and the style meter. Barrel rolls, Immelmanns, Split-S, full loops and low passes are tricks; tricks
// less than STYLE.window s apart chain into a combo. The STYLE bar (under BOOST) shows the chain's multiplier and drains
// over the window; when it runs dry the combo cashes in: the chain's trick points times the multiplier. A lone trick
// pays nothing extra, and a crash drops the combo unpaid. The same trick twice in a row adds its points but doesn't
// raise the multiplier, so mashing one stunt can't farm it: mix them up.
//
// main.js calls resetRun() on every fresh run and update(dt) every frame of flight, before the frame's player events
// are cleared: the plane pushes 'stunt' (a double-tap manoeuvre starting, with its name in p.lastStunt) and 'loop'.
// Low passes are spotted here: under STYLE.low.height m above the ground or sea for STYLE.low.time s, at speed. Climb
// back over STYLE.low.rearm m for the next one to count.
import { waterLine } from './world.js';

export const STYLE = {
  window: 4,                 // s: the next trick must come within this to keep the chain going
  minChain: 2,               // tricks in a chain before it pays
  multStep: 0.5, maxMult: 3, // ×1 for the first trick, +0.5 per new trick, up to ×3
  points: { 'Barrel roll': 10, Immelmann: 20, 'Split-S': 20, Loop: 30, 'Low pass': 20 },
  low: { height: 10, time: 1.2, rearm: 18, speed: 30 },
};

export class StyleMeter {
  constructor(G) {
    this.G = G;
    this.el = typeof document !== 'undefined' ? { bar: document.getElementById('style-bar'), fill: document.getElementById('style-fill'), mult: document.getElementById('style-mult') } : {};
    this.resetRun();
  }

  resetRun() {
    this.combo = null;      // { tricks: [names], pts, mult, left (s), last }
    this.lowT = 0;          // s spent low on this pass
    this.lowArmed = true;   // a low pass can count (you've climbed back up since the last)
    this.best = 0;          // biggest combo paid this run (tests read it)
    this.paid = 0;          // style points paid this run
    this.render();
  }

  update(dt) {
    const G = this.G, p = G.player;
    if (!p) return;
    if (p.dead) { if (this.combo) this.drop(); this.lowT = 0; return; }
    for (const ev of p.events) {
      if (ev === 'stunt') this.trick(p.lastStunt || 'Barrel roll');
      else if (ev === 'loop') this.trick('Loop');
    }
    this.lowPass(dt, p);
    if (this.combo && !p.maneuver && (this.combo.left -= dt) <= 0) this.cash();
    this.render();
  }

  // Skimming the ground or the sea, fast, for long enough: a Low pass. Not while landed or landing.
  lowPass(dt, p) {
    const L = STYLE.low;
    if (p.landed) { this.lowT = 0; this.lowArmed = false; return; }
    const ground = Math.max(this.G.terrain.surfaceHeight(p.pos.x, p.pos.z, p.pos.y), waterLine());
    const h = p.pos.y - ground;
    if (h > L.rearm) { this.lowArmed = true; this.lowT = 0; return; }
    if (!this.lowArmed || h > L.height || (p.speed || 0) < L.speed) { this.lowT = 0; return; }
    if ((this.lowT += dt) >= L.time) { this.lowArmed = false; this.lowT = 0; this.trick('Low pass'); }
  }

  trick(name) {
    const pts = STYLE.points[name] ?? 10;
    let c = this.combo;
    if (!c) c = this.combo = { tricks: [], pts: 0, mult: 1, left: 0, last: null };
    else if (name !== c.last) c.mult = Math.min(STYLE.maxMult, c.mult + STYLE.multStep);
    c.tricks.push(name);
    c.pts += name === c.last ? Math.round(pts / 2) : pts; // a repeat counts half
    c.last = name;
    c.left = STYLE.window;
    if (c.tricks.length >= STYLE.minChain) this.G.audio?.tone?.(420 + 90 * c.tricks.length, 0.12, { type: 'triangle', vol: 0.04 });
  }

  // The window ran out: pay the combo (if it's a chain).
  cash() {
    const G = this.G, c = this.combo;
    this.combo = null;
    if (!c || c.tricks.length < STYLE.minChain) return 0;
    const bonus = Math.round(c.pts * c.mult);
    const names = [...new Set(c.tricks)].join(', ');
    if (G.relax) { G.ui?.notify(`Stunt combo ×${c.mult}! ${names}. Bragging rights only (Relax Mode).`, 'good', 3, 0); return 0; }
    G.score += bonus;
    this.paid += bonus;
    this.best = Math.max(this.best, bonus);
    G.ui?.notify(`Stunt combo ×${c.mult}! ${names} +${bonus}`, 'good', 3, 1);
    if (G.player?.pos) G.fx?.popText?.(G.player.pos, `+${bonus} STYLE`);
    G.audio?.tone?.(660, 0.3, { type: 'sine', vol: 0.06, slide: 990 });
    return bonus;
  }

  drop() {
    const c = this.combo;
    this.combo = null;
    if (c && c.tricks.length >= STYLE.minChain) this.G.ui?.notify('Combo dropped! Style points need a plane to land on.', 'warn', 2.5, 0);
  }

  render() {
    const { bar, fill, mult } = this.el, c = this.combo;
    if (!bar) return;
    const on = !!c && c.tricks.length >= STYLE.minChain;
    bar.classList.toggle('hidden', !on);
    if (!on) return;
    fill.style.width = `${Math.max(0, c.left / STYLE.window) * 100}%`;
    const txt = `×${c.mult}`;
    if (mult.textContent !== txt) mult.textContent = txt;
  }
}
