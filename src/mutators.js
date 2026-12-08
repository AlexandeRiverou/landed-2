// Run mutators (D17): opt-in twists picked on the title card (or the Game Over card, for the next flight) that make a
// free flight harder or stranger for a score bonus. The picks are saved locally and apply to every free flight until
// changed; a Daily Flight and a Boss Rush always fly without them (they're one fair try for everyone).
//
//   Gale          a steady crosswind that swings round slowly and gusts, pushing the plane off its line (Player.gale).
//   Swarm Season  regular enemies arrive twice as often, and more of them can be up at once (Enemies.maybeSpawn).
//   Night Flight  a moonlit night over every land (Sky.update) with enemies lit from within so they still show.
//
// The bonuses add up: points earned while mutators are on get that share on top (main.js step(), like Double Points).
// The picks are fixed when a run starts (arm()), so changing them on the Game Over card waits for the next flight.
// Not to be confused with src/mutations.js, the world changes after each objective.
import * as THREE from 'three';
import { mulberry32 } from './noise.js';

const STORE_KEY = 'landed-mutators';
// Its own dice: a Math.random call here would shift the land's rolls (and the smoke test's seeded worlds).
const rng = mulberry32((Date.now() ^ 0x5bd1e995) >>> 0);

export const MUTATORS = {
  gale: { name: 'Gale', icon: '🌬️', bonus: 0.2, desc: 'A steady crosswind keeps pushing you off your line. Hoops and landings get tricky.' },
  swarm: { name: 'Swarm Season', icon: '🐝', bonus: 0.25, desc: 'Enemies arrive twice as often, and more of them at once.' },
  night: { name: 'Night Flight', icon: '🌙', bonus: 0.2, desc: 'A moonlit night over every land. Enemies glow so you can still spot them.' },
};

export const GALE = {
  base: 9,          // m/s of steady push (cruise is 44 m/s)
  gust: 7,          // m/s more at the top of a gust
  gustRate: 0.7,    // rad/s of the gust wave (times a slower one, so gusts come in uneven sets)
  swing: 0.06,      // rad/s at most that the wind's heading wanders
  ease: 1.5,        // s for the push to build up after take-off, a crash or a lesson
};

export const SWARM = {
  every: 0.5,       // the regular 3-6 s between arrivals, times this
  cap: 3,           // more regular enemies allowed up at once
};

// Night Flight: the sky, light and fog are mixed this far toward these (keeping a hint of the land's own tint).
export const NIGHT = {
  mix: 0.85,
  ease: 0.6,        // per s, how fast night falls (or lifts)
  colors: { top: '#03050f', horizon: '#141c3c', bottom: '#080c1c', sun: '#9fb4ff', hemiSky: '#34447e', hemiGround: '#0c0c1a' },
  nums: { sunI: 0.45, hemiI: 0.5, stars: 1 },
  glow: 0.55,       // an enemy's emissive, as a share of its own colour
};

function load() {
  try { const a = JSON.parse(localStorage.getItem(STORE_KEY) || '[]'); return Array.isArray(a) ? a.filter((k) => MUTATORS[k]) : []; } catch { return []; }
}

export class Mutators {
  constructor(G) {
    this.G = G;
    this.picked = new Set(load()); // what the cards show and the next free flight flies with
    this.armed = new Set();        // what this run flies with (picked at its start)
    this.carry = 0;                // fractional bonus points not yet added
    this.galeYaw = rng() * Math.PI * 2;
    this.galeT = 0;
    this.galeOn = 0;               // 0..1, eases the push in
    this.night = 0;                // 0..1, how dark it is (Sky reads it)
    this.glowing = false;          // Night Flight is lighting enemies up
    this.badge = document.getElementById('mut-badge');
    document.querySelectorAll('.mut-row').forEach((row) => this.build(row));
    this.refresh();
  }

  // ---------- picks ----------

  toggle(id) {
    if (!MUTATORS[id]) return;
    if (this.picked.has(id)) this.picked.delete(id); else this.picked.add(id);
    try { localStorage.setItem(STORE_KEY, JSON.stringify([...this.picked])); } catch { /* no storage: picks last this session */ }
    this.refresh();
  }

  // The share of extra points a set of mutators is worth.
  static bonusOf(ids) { let b = 0; for (const id of ids) b += MUTATORS[id]?.bonus || 0; return b; }

  // Is this mutator on in the run being flown? Never in a Daily Flight or a Boss Rush.
  has(id) { return this.armed.has(id) && !this.G.daily?.on && !this.G.rush?.on; }
  get active() { return [...this.armed].filter((id) => this.has(id)); }
  get bonus() { return Mutators.bonusOf(this.active); }

  // A run starts: fly it with the current picks.
  arm() {
    this.armed = new Set(this.picked);
    this.carry = 0;
    this.galeOn = 0;
    this.galeYaw = rng() * Math.PI * 2;
    this.G.player?.gale?.set(0, 0, 0);
    this.showBadge();
  }

  // Points earned this frame (main.js): the bonus share on top, whole points only (the rest carries over).
  award(earned) {
    const b = this.bonus;
    if (!b || earned <= 0) return 0;
    this.carry += earned * b;
    const add = Math.floor(this.carry);
    this.carry -= add;
    this.G.score += add;
    return add;
  }

  // ---------- cards ----------

  build(row) {
    row.innerHTML = '';
    const head = document.createElement('span');
    head.className = 'mut-head';
    head.innerHTML = '🎲 MUTATORS <span class="mut-sub">opt-in twists for bonus points · free flights only</span>';
    const chips = document.createElement('span');
    chips.className = 'mut-chips';
    for (const [id, m] of Object.entries(MUTATORS)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mut-chip';
      b.dataset.mut = id;
      b.title = m.desc;
      b.innerHTML = `${m.icon} ${m.name.toUpperCase()} <b>+${Math.round(m.bonus * 100)}%</b>`;
      b.addEventListener('click', (e) => { this.toggle(id); if (e.detail) e.currentTarget.blur(); }); // a mouse click: Space must shoot later
      chips.append(b);
    }
    const total = document.createElement('span');
    total.className = 'mut-total small';
    row.append(head, chips, total);
  }

  refresh() {
    const b = Mutators.bonusOf(this.picked);
    document.querySelectorAll('.mut-chip').forEach((c) => {
      const on = this.picked.has(c.dataset.mut);
      c.classList.toggle('on', on);
      c.setAttribute('aria-pressed', String(on));
    });
    const names = [...this.picked].map((id) => MUTATORS[id].name).join(' · ');
    document.querySelectorAll('.mut-total').forEach((t) => {
      t.textContent = b ? `${names}: +${Math.round(b * 100)}% points` : 'None picked: a normal flight';
    });
  }

  // The Game Over card's line about this run, or null.
  summary() {
    const a = this.active;
    return a.length ? `🎲 ${a.map((id) => MUTATORS[id].name).join(' · ')}: +${Math.round(this.bonus * 100)}% points` : null;
  }

  showBadge() {
    if (!this.badge) return;
    const a = this.active;
    this.badge.classList.toggle('hidden', !a.length);
    if (!a.length) return;
    this.badge.innerHTML = a.map((id) => (id === 'gale' ? `${MUTATORS[id].icon}<span class="mut-arrow">↑</span>` : MUTATORS[id].icon)).join(' ') + ` +${Math.round(this.bonus * 100)}%`;
    this.arrow = this.badge.querySelector('.mut-arrow');
  }

  // ---------- each frame ----------

  update(dt) {
    const G = this.G, p = G.player;
    this.updateGale(dt, p);
    const dark = this.has('night') ? 1 : 0;
    this.night += (dark - this.night) * Math.min(1, dt * NIGHT.ease * 4);
    if (Math.abs(this.night - dark) < 0.002) this.night = dark;
    this.glow(dark > 0);
  }

  updateGale(dt, p) {
    const G = this.G;
    if (!p?.gale) return;
    const blowing = this.has('gale') && !p.dead && !p.landed && !G.relax && !G.objectives?.current?.calm;
    this.galeOn = blowing ? Math.min(1, this.galeOn + dt / GALE.ease) : 0;
    if (!this.galeOn) { p.gale.set(0, 0, 0); if (this.arrow) this.arrow.style.opacity = 0.35; return; }
    this.galeT += dt;
    const t = this.galeT;
    this.galeYaw += GALE.swing * Math.sin(t * 0.11) * dt;
    const gust = Math.max(0, Math.sin(t * GALE.gustRate) * (0.6 + 0.4 * Math.sin(t * 0.23)));
    const s = (GALE.base + GALE.gust * gust) * this.galeOn;
    p.gale.set(Math.sin(this.galeYaw) * s, 0, Math.cos(this.galeYaw) * s);
    if (this.arrow) {
      // The HUD arrow points where the wind pushes you, seen from the cockpit: up = from behind, right = to the right.
      const f = p.forward, wx = p.gale.x, wz = p.gale.z;
      const ahead = wx * f.x + wz * f.z, right = wx * -f.z + wz * f.x;
      this.arrow.style.transform = `rotate(${Math.atan2(right, ahead)}rad) scale(${0.85 + 0.35 * gust})`;
      this.arrow.style.opacity = 1;
    }
  }

  // Night Flight: enemies' lit materials glow with their own colour (each enemy builds its own materials, so nothing
  // shared lights up); put back on the enemies still up when the night lifts.
  glow(on) {
    const list = this.G.enemies?.list;
    if (!list || on === this.glowing && !on) return;
    this.glowing = on;
    for (const e of list) {
      if (!e.mesh || !!e.mesh.userData.nightLit === on) continue;
      e.mesh.userData.nightLit = on;
      e.mesh.traverse((o) => {
        const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
        for (const m of mats) {
          if (!m.emissive || !m.color) continue;
          const u = m.userData;
          if (on && !u.nightOrig) {
            u.nightOrig = { c: m.emissive.clone(), i: m.emissiveIntensity };
            m.emissive.copy(m.color).multiplyScalar(NIGHT.glow).add(u.nightOrig.c);
            m.emissiveIntensity = Math.max(1, m.emissiveIntensity);
          } else if (!on && u.nightOrig) {
            m.emissive.copy(u.nightOrig.c); m.emissiveIntensity = u.nightOrig.i; delete u.nightOrig;
          }
        }
      });
    }
  }

  // Sky.update: mix a shown colour or number toward the night by how dark it is.
  static nightColor(out, key, k) { return k > 0 ? out.lerp(_c.set(NIGHT.colors[key]), k * NIGHT.mix) : out; }
}

const _c = new THREE.Color();
