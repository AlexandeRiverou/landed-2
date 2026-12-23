// Pickup rewards (finds.js): what grabbing a hidden coin or a lore note feels like. David (Dec 23): picking one up
// didn't feel rewarding. So a coin now gets a ka-ching that climbs a step with each coin this flight, a gold
// shockwave ring where it hung, little coins that fly up into a tally under your score and roll it up one tick each,
// what the coins bring closer in the Hangar ("2 more for Twin Hornet", or "Enough for Dart!"), a soft gold glow at the
// screen edges and a tiny jolt. A lore note stays quiet (David: lore pickups subtle, lore vague): a paper rustle and a
// warm chord, paper scraps drifting, a small scroll that flies into its card, and the card unfolds and writes its
// words in like ink. Reduced motion: no flying icons, glow, jolt or ink; the sounds, tally and card still come.
import * as THREE from 'three';

export const REWARD = {
  fly: 0.55,      // s: a coin icon's flight to the tally (each one after the first leaves 0.09 s later)
  flyMax: 8,      // at most this many icons for one pickup (a vault clear can pay more)
  tally: 4,       // s: the tally stays open this long after the last coin lands
  ring: 0.55,     // s: the shockwave ring's life, growing to `ringR` m
  ringR: 26,
  ink: 0.022,     // s per letter as a lore card writes itself in (capped at `inkMax` s for the whole note)
  inkMax: 2.2,
};

const _v = new THREE.Vector3();

export class Rewards {
  constructor(G) {
    this.G = G;
    this.flying = []; // { el, x0, y0, t, delay, onLand }
    this.tallyTimer = 0;
    this.shown = 0;   // coins the tally shows (rolls up as icons land)
    this.inkTimer = null;
    this.buildUI();
  }

  buildUI() {
    // The tally sits under the score in the top-left panel, folded away until a coin comes in.
    const t = document.createElement('div');
    t.id = 'coin-tally';
    this.tallyNum = document.createElement('b');
    this.tallyGoal = document.createElement('span');
    t.append('🪙 ', this.tallyNum, this.tallyGoal);
    (document.getElementById('score-label') || document.getElementById('ui') || document.body).after(t);
    this.tally = t;
    const glow = document.createElement('div');
    glow.id = 'pickup-glow';
    (document.getElementById('ui') || document.body).append(glow);
    this.glow = glow;
  }

  get still() { return !!this.G.comfort?.reducedMotion; }

  // Where a world point lands on screen (null if behind the camera).
  screen(pos) {
    const cam = this.G.camera;
    _v.copy(pos).applyMatrix4(cam.matrixWorldInverse);
    if (_v.z > 0) return null;
    _v.copy(pos).project(cam);
    return { x: ((_v.x + 1) / 2) * innerWidth, y: ((1 - _v.y) / 2) * innerHeight };
  }

  // ---------- coins ----------

  // `n` coins just came in, from `at` (a world point) or the middle of the screen. `run`: coins this flight so far.
  coin(at, n = 1, run = 1) {
    const G = this.G;
    G.audio.coin?.(Math.max(0, run - n));
    this.flash('gold');
    if (at) this.ring(at);
    if (!this.still) G.shake?.(0.12, 0.12);
    const from = (at && this.screen(at)) || { x: innerWidth / 2, y: innerHeight / 2 };
    const wallet = G.hangar?.wallet ?? G.finds.coins;
    this.openTally(wallet - n);
    this.setGoal(wallet, n);
    const icons = Math.min(n, REWARD.flyMax);
    for (let i = 0; i < icons; i++) {
      const last = i === icons - 1, step = last ? n - (icons - 1) : 1; // the last icon carries any extra coins
      this.flyIcon('🪙', from, this.tally, i * 0.09, () => this.rollTally(step, i));
    }
  }

  openTally(start) {
    this.shown = Math.max(0, start);
    this.tallyNum.textContent = this.shown;
    this.tally.classList.add('open');
    this.tallyTimer = REWARD.tally + REWARD.fly + 0.5;
  }

  rollTally(step, i) {
    this.shown += step;
    this.tallyNum.textContent = this.shown;
    this.tally.classList.remove('bump');
    void this.tally.offsetWidth; // restart the bump
    this.tally.classList.add('bump');
    this.G.audio.coinTick?.(i);
    this.tallyTimer = Math.max(this.tallyTimer, REWARD.tally);
  }

  // What these coins brought closer in the Hangar.
  setGoal(wallet, n) {
    const want = this.G.hangar?.wishlist?.() || [];
    const now = want.find((x) => x.price <= wallet && x.price > wallet - n);
    const next = want.find((x) => x.price > wallet);
    this.tallyGoal.textContent = now ? ` · Enough for ${now.name}!` : next ? ` · ${next.price - wallet} more for ${next.name}` : '';
    this.tally.classList.toggle('ready', !!now);
  }

  // A gold ring that bursts out from where the coin hung, facing you.
  ring(at) {
    const G = this.G;
    const m = new THREE.Mesh(
      new THREE.RingGeometry(0.82, 1, 40),
      new THREE.MeshBasicMaterial({ color: '#ffe066', transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
    );
    m.position.copy(at);
    m.lookAt(G.camera.position);
    G.fx.addTimed(m, REWARD.ring, (o, k) => {
      const e = 1 - k * k;
      o.scale.setScalar(2 + REWARD.ringR * e);
      o.material.opacity = k * 0.9;
    });
  }

  // ---------- lore notes ----------

  // A note was picked up at `at`; its card (finds.js) is up. Quiet on purpose.
  note(at, card) {
    const G = this.G;
    G.audio.page?.();
    this.flash('paper');
    // Paper scraps drifting down and away, slow.
    G.fx.emit(at, 24, { colors: ['#fffaf0', '#f3e3bf', '#ffffff'], speed: 14, life: 2.2, size: 4, gravity: -6, drag: 1.2, up: 6 });
    const from = this.screen(at);
    if (from && card) this.flyIcon('📜', from, card, 0, null, 'note');
    if (card) {
      card.classList.remove('unfold');
      void card.offsetWidth;
      card.classList.add('unfold');
    }
  }

  // Write a lore card's words in like ink, a few letters at a time.
  ink(el, text) {
    clearInterval(this.inkTimer);
    if (this.still || !text) { el.textContent = text; return; }
    const per = Math.min(REWARD.ink, REWARD.inkMax / text.length), step = Math.max(1, Math.round(0.03 / per));
    let i = 0;
    el.textContent = '';
    this.inkTimer = setInterval(() => {
      i = Math.min(text.length, i + step);
      el.textContent = text.slice(0, i);
      if (i >= text.length) clearInterval(this.inkTimer);
    }, Math.max(16, per * step * 1000));
  }

  // ---------- shared ----------

  // A soft glow round the screen edges: gold for coins, warm paper for notes.
  flash(kind) {
    const g = this.glow;
    g.className = '';
    void g.offsetWidth;
    g.className = `${kind}${this.still ? ' still' : ''}`;
  }

  // An icon that flies from a screen point into `target` (an element) along a little arc, then calls onLand.
  flyIcon(icon, from, target, delay, onLand, kind = 'coin') {
    if (this.still) { setTimeout(() => onLand?.(), delay * 1000); return; }
    const el = document.createElement('div');
    el.className = `fly-icon ${kind}`;
    el.textContent = icon;
    el.style.opacity = '0';
    (document.getElementById('ui') || document.body).append(el);
    this.flying.push({ el, from, target, t: -delay, onLand });
  }

  update(dt) {
    if (this.tallyTimer > 0 && (this.tallyTimer -= dt) <= 0) this.tally.classList.remove('open', 'bump');
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i];
      f.t += dt;
      if (f.t < 0) continue;
      const k = Math.min(1, f.t / REWARD.fly), r = f.target.getBoundingClientRect();
      const tx = r.left + Math.min(r.width, 22), ty = r.top + r.height / 2;
      const e = k * k * (3 - 2 * k), lift = Math.sin(k * Math.PI) * 70;
      const x = f.from.x + (tx - f.from.x) * e, y = f.from.y + (ty - f.from.y) * e - lift;
      const s = 1.5 - 0.8 * k;
      f.el.style.opacity = '1';
      f.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) scale(${s.toFixed(2)}) rotate(${(k * 540).toFixed(0)}deg)`;
      if (k >= 1) { f.el.remove(); this.flying.splice(i, 1); f.onLand?.(); }
    }
  }

  // A new flight: put away anything still flying or open.
  reset() {
    this.flying.forEach((f) => f.el.remove());
    this.flying.length = 0;
    this.tallyTimer = 0;
    this.tally.classList.remove('open', 'bump', 'ready');
  }
}
