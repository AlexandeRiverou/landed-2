// Run mutators (D17): opt-in twists picked in the 🎲 MUTATORS panel (a menu button on the title and Game Over cards,
// kept off the main menu itself) that make a free flight harder or stranger for a score bonus. The picks are saved locally and apply to every free flight until
// changed; a Daily Flight and a Boss Rush always fly without them (they're one fair try for everyone).
//
//   Gale          a strong crosswind that shifts direction without warning and gusts in bursts, pushing the plane off
//                 its line (Player.gale). Faint streaks drift with the air so you can read where it blows.
//   Swarm Season  regular enemies arrive twice as often, and more of them can be up at once (Enemies.maybeSpawn).
//   Night Flight  a moonlit night over every land (Sky.update) with enemies lit from within so they still show.
//   Glass Cannon  your shots hit twice as hard, but hits on you hurt half again as much (Player.fire, Player.damage).
//   One Life      a single plane: no spare lives, and beaten bosses give none (arm(), Objectives.complete).
//   Boss Fever    a boss every 2-3 objectives instead of 4-7 (Objectives.next).
//   Empty Tank    no boost (Player.throttle); free boosts from rings and power-ups still work.
//   Overdrive     the plane cruises 25% faster (arm() raises Player.baseSpeed).
//
// Each one is bought once with hangar coins (the Hangar wallet: buying here spends from it) and is yours for good.
//
// The bonuses add up: points earned while mutators are on get that share on top (main.js step(), like Double Points).
// The picks are fixed when a run starts (arm()), so changing them on the Game Over card waits for the next flight.
// Not to be confused with src/mutations.js, the world changes after each objective.
import * as THREE from 'three';
import { mulberry32 } from './noise.js';

const STORE_KEY = 'landed-mutators';
const OWN_KEY = 'landed-mutators-owned';
const FREE_KEY = 'landed-mutators-free'; // unlocked in the developer menu: owned, but no coins spent
// Its own dice: a Math.random call here would shift the land's rolls (and the smoke test's seeded worlds).
const rng = mulberry32((Date.now() ^ 0x5bd1e995) >>> 0);

export const MUTATORS = {
  gale: { name: 'Gale', icon: '🌬️', bonus: 0.2, price: 2, desc: 'A strong wind that shifts without warning and gusts in bursts. Watch the streaks in the air.' },
  swarm: { name: 'Swarm Season', icon: '🐝', bonus: 0.25, price: 2, desc: 'Enemies arrive twice as often, and more of them at once.' },
  night: { name: 'Night Flight', icon: '🌙', bonus: 0.2, price: 2, desc: 'A moonlit night over every land. Enemies glow so you can still spot them.' },
  glass: { name: 'Glass Cannon', icon: '💥', bonus: 0.25, price: 3, desc: 'Your shots hit twice as hard, but every hit on you hurts half again as much.' },
  onelife: { name: 'One Life', icon: '❤️', bonus: 0.5, price: 5, desc: 'A single plane. No spare lives, not even from bosses.' },
  fever: { name: 'Boss Fever', icon: '👑', bonus: 0.3, price: 4, desc: 'A boss every 2 or 3 objectives instead of every 4 to 7.' },
  empty: { name: 'Empty Tank', icon: '⛽', bonus: 0.15, price: 1, desc: 'No boost. Free boosts from rings and power-ups still kick in.' },
  overdrive: { name: 'Overdrive', icon: '⚡', bonus: 0.3, price: 3, desc: 'The plane cruises 25% faster. Everything comes at you sooner.' },
};

export const GLASS = { shot: 2, hurt: 1.5 };   // your shots' damage, and damage taken, times these
export const FEVER = [2, 3];                    // objectives between bosses (instead of BOSS_GAP's 4-7)
export const OVERDRIVE = 1.25;                  // cruise speed, times this

export const GALE = {
  base: [11, 17],   // m/s of steady push, rolled at each shift (cruise is 44 m/s)
  shiftEvery: [5, 12], // s between wind shifts
  shiftBy: [0.7, 2.6], // rad the wind swings round at a shift (either way)
  shiftTime: [1, 2.5], // s the swing takes
  gustEvery: [2, 6],   // s between gust bursts
  gust: [6, 13],    // m/s a burst adds at its peak
  gustLen: [0.8, 2.2], // s a burst lasts
  wobble: 0.25,     // rad the heading wobbles between shifts
  ease: 1.5,        // s for the push to build up after take-off, a crash or a lesson
};

// The streaks that show the wind: faint lines drifting with the air in a box around the plane.
export const STREAKS = {
  count: 70,
  box: [70, 28],    // m: half-width across, half-height
  len: [3, 0.45],   // m: a streak's length, plus this much per m/s of wind
  opacity: 0.3,     // at full strength (less in a lull)
  drift: 1.6,       // they move with the air at this many times its speed (so they read at a glance)
};

const span = ([a, b]) => a + (b - a) * rng();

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

function load(key) {
  try { const a = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(a) ? a.filter((k) => MUTATORS[k]) : []; } catch { return []; }
}
const save = (key, set) => { try { localStorage.setItem(key, JSON.stringify([...set])); } catch { /* no storage: lasts this session */ } };

export class Mutators {
  constructor(G) {
    this.G = G;
    this.owned = new Set(load(OWN_KEY)); // bought with hangar coins, for good
    this.free = new Set(load(FREE_KEY)); // of those, unlocked in the developer menu (cost nothing)
    this.picked = new Set(load(STORE_KEY).filter((id) => this.owned.has(id))); // what the next free flight flies with
    this.armed = new Set();        // what this run flies with (picked at its start)
    this.carry = 0;                // fractional bonus points not yet added
    this.galeYaw = rng() * Math.PI * 2;
    this.galeT = 0;
    this.resetWind();
    this.galeOn = 0;               // 0..1, eases the push in
    this.night = 0;                // 0..1, how dark it is (Sky reads it)
    this.glowing = false;          // Night Flight is lighting enemies up
    this.badge = document.getElementById('mut-badge');
    this.buildMenu();
    // The wind streaks are built on the first gale: a THREE object rolls Math.random for its id, which at load would
    // shift the land's rolls (and the smoke test's seeded worlds).
    this.refresh();
    if (this.owned.size) this.G.hangar?.refresh?.(); // the Hangar's wallet was counted before these were known
  }

  // ---------- picks ----------

  // A chip pressed: an owned mutator toggles; a locked one is bought (if the wallet covers it) and switched on.
  toggle(id) {
    if (!MUTATORS[id]) return;
    if (!this.owned.has(id)) { this.buy(id); return; }
    if (this.picked.has(id)) this.picked.delete(id); else this.picked.add(id);
    save(STORE_KEY, this.picked);
    this.refresh();
  }

  // Coins spent on mutators (the Hangar counts them out of its wallet).
  get spent() { let n = 0; for (const id of this.owned) if (!this.free.has(id)) n += MUTATORS[id]?.price || 0; return n; }
  get wallet() { return this.G.hangar?.wallet ?? 0; }

  buy(id) {
    const m = MUTATORS[id];
    if (!m || this.owned.has(id) || this.wallet < m.price) { this.refresh(); return false; }
    this.owned.add(id);
    this.picked.add(id);
    save(OWN_KEY, this.owned);
    save(STORE_KEY, this.picked);
    this.G.hangar?.refresh?.(); // its wallet just shrank
    this.refresh();
    return true;
  }

  // The share of extra points a set of mutators is worth.
  static bonusOf(ids) { let b = 0; for (const id of ids) b += MUTATORS[id]?.bonus || 0; return b; }

  // Is this mutator on in the run being flown? Never in a Daily Flight or a Boss Rush.
  has(id) { return this.armed.has(id) && !this.G.daily?.on && !this.G.rush?.on && !this.G.campaign?.on; }
  get active() { return [...this.armed].filter((id) => this.has(id)); }
  get bonus() { return Mutators.bonusOf(this.active); }

  // A run starts: fly it with the current picks.
  arm() {
    this.armed = new Set(this.picked);
    this.carry = 0;
    this.galeOn = 0;
    this.galeYaw = rng() * Math.PI * 2;
    this.resetWind();
    const G = this.G, p = G.player;
    p?.gale?.set(0, 0, 0);
    if (p && this.has('onelife')) p.lives = 1;
    if (p && this.has('overdrive')) { p.baseSpeed *= OVERDRIVE; p.speed = Math.max(p.speed, p.baseSpeed * 0.5); }
    const O = G.objectives;
    if (O && this.has('fever')) O.nextBossAt = Math.min(O.nextBossAt, O.completed + FEVER[1]);
    this.showBadge();
  }

  // ---------- developer menu (devmenu.js) ----------

  // Switch one on or off in the flight being flown, at once and free (and picked or not for the next flight). Its
  // effect starts or stops now: Overdrive's speed, One Life's single plane, Boss Fever's nearer boss.
  devToggle(id) {
    if (!MUTATORS[id]) return;
    const G = this.G, p = G.player, O = G.objectives, on = !this.armed.has(id);
    if (!this.owned.has(id)) { this.owned.add(id); this.free.add(id); save(FREE_KEY, this.free); }
    if (on) { this.armed.add(id); this.picked.add(id); } else { this.armed.delete(id); this.picked.delete(id); }
    save(OWN_KEY, this.owned);
    save(STORE_KEY, this.picked);
    if (id === 'overdrive' && p) p.baseSpeed *= on ? OVERDRIVE : 1 / OVERDRIVE;
    if (id === 'onelife' && on && p) p.lives = Math.min(p.lives, 1);
    if (id === 'fever' && on && O) O.nextBossAt = Math.min(O.nextBossAt, O.completed + FEVER[1]);
    if (id === 'gale' && on) { this.galeOn = 0; this.resetWind(); }
    if (G.daily?.on || G.rush?.on) G.ui?.notify?.('Mutators stay off in a Daily Flight or Boss Rush.', 'warn', 3, 2);
    this.showBadge();
    this.refresh();
    G.hangar?.refresh?.();
  }

  // Unlock every mutator for free, or forget the bought ones (their coins go back to the Hangar wallet).
  devUnlock(all) {
    if (all) { for (const id of Object.keys(MUTATORS)) if (!this.owned.has(id)) { this.owned.add(id); this.free.add(id); } }
    else { this.owned.clear(); this.free.clear(); this.picked.clear(); }
    save(OWN_KEY, this.owned);
    save(FREE_KEY, this.free);
    save(STORE_KEY, this.picked);
    this.refresh();
    this.G.hangar?.refresh?.();
  }

  // Boss Fever's gap to the next boss (objectives.js rolls it instead of its own when Boss Fever is on).
  static feverGap() { return FEVER[0] + Math.floor(Math.random() * (FEVER[1] - FEVER[0] + 1)); }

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

  // ---------- the panel ----------

  // A 🎲 MUTATORS menu button beside the others (Hangar, Trophies, Boss Book...) on the title and Game Over cards, and
  // a panel with a chip per mutator. Built after those menus, so it lands at the end of their rows.
  buildMenu() {
    this.btns = [];
    for (const row of document.querySelectorAll('.menu-row')) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'menu-btn mut-btn';
      b.addEventListener('click', () => this.open());
      row.append(b);
      this.btns.push(b);
    }
    const el = (this.el = document.createElement('div'));
    el.id = 'mut-panel';
    el.className = 'overlay menu-panel hidden';
    const card = document.createElement('div');
    card.className = 'card';
    const h = document.createElement('h2');
    h.textContent = '🎲 Mutators';
    const sub = document.createElement('p');
    sub.className = 'panel-sub';
    sub.textContent = 'Opt-in twists for bonus points. Buy each once with hangar coins; they stack, and apply to free flights (not Daily Flight or Boss Rush).';
    const list = document.createElement('div');
    list.className = 'mut-list';
    for (const [id, m] of Object.entries(MUTATORS)) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'mut-chip';
      b.dataset.mut = id;
      b.innerHTML = `<span class="mut-name">${m.icon} ${m.name.toUpperCase()} <b>+${Math.round(m.bonus * 100)}%</b> <i class="mut-price"></i></span><span class="mut-desc">${m.desc}</span>`;
      b.addEventListener('click', () => this.toggle(id));
      list.append(b);
    }
    this.total = document.createElement('p');
    this.total.className = 'mut-total';
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'panel-back';
    back.textContent = 'BACK';
    back.addEventListener('click', () => this.close());
    card.append(h, sub, list, this.total, back);
    el.append(card);
    el.addEventListener('click', (e) => { if (e.target === el) this.close(); });
    document.addEventListener('keydown', (e) => {
      if (el.classList.contains('hidden')) return;
      if (e.code === 'Escape') { this.close(); e.preventDefault(); }
      e.stopPropagation(); // the game's keys sleep while the panel is open; Enter and Space press the focused chip
    }, true);
    document.body.append(el);
  }

  isOpen() { return !!this.el && !this.el.classList.contains('hidden'); }

  open() {
    const G = this.G;
    G.hangar?.close?.(); G.achievements?.close?.(); G.bossbook?.close?.(); G.postcards?.close?.(); G.gallery?.close?.(); G.controls?.close?.();
    this.opener = document.activeElement;
    this.refresh();
    this.el.classList.remove('hidden');
    this.el.querySelector('.mut-chip').focus({ preventScroll: true });
  }

  close() {
    if (!this.el || this.el.classList.contains('hidden')) return;
    this.el.classList.add('hidden');
    this.opener?.focus?.({ preventScroll: true });
    this.opener?.blur?.(); // Space and Enter must not re-click a menu button
    this.opener = null;
  }

  refresh() {
    const b = Mutators.bonusOf(this.picked);
    for (const btn of this.btns || []) btn.textContent = b ? `🎲 MUTATORS · +${Math.round(b * 100)}%` : '🎲 MUTATORS';
    const w = this.wallet;
    document.querySelectorAll('.mut-chip').forEach((c) => {
      const id = c.dataset.mut, m = MUTATORS[id], own = this.owned.has(id), on = own && this.picked.has(id);
      c.classList.toggle('on', on);
      c.classList.toggle('locked', !own);
      c.classList.toggle('short', !own && w < m.price);
      c.setAttribute('aria-pressed', String(on));
      const tag = c.querySelector('.mut-price');
      if (tag) tag.textContent = own ? '' : w >= m.price ? `🔒 BUY · 🪙 ${m.price}` : `🔒 🪙 ${m.price} · NEED ${m.price - w} MORE`;
    });
    const names = [...this.picked].map((id) => MUTATORS[id].name).join(' · ');
    const coins = `🪙 ${w} coin${w === 1 ? '' : 's'} to spend`;
    if (this.total) this.total.textContent = (b ? `${names}: +${Math.round(b * 100)}% points on your next free flight` : 'None picked: a normal flight') + ` · ${coins}`;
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

  // A fresh wind for a new run: the next shift and gust come a while after take-off.
  resetWind() {
    this.galeBase = span(GALE.base);
    this.shiftIn = span(GALE.shiftEvery);
    this.shift = null;    // { from, to, t, T } while the wind swings round
    this.gustIn = span(GALE.gustEvery);
    this.burst = null;    // { peak, t, T } while a gust blows
  }

  updateGale(dt, p) {
    const G = this.G;
    if (!p?.gale) return;
    const blowing = this.has('gale') && !p.dead && !p.landed && !G.relax && !G.objectives?.current?.calm;
    this.galeOn = blowing ? Math.min(1, this.galeOn + dt / GALE.ease) : 0;
    this.galeT += dt;
    if (!this.galeOn) { p.gale.set(0, 0, 0); if (this.arrow) this.arrow.style.opacity = 0.35; this.drawStreaks(dt, p, 0); return; }
    // Shifts: every so often the wind swings round by a big, random angle, and settles at a new strength.
    if (this.shift) {
      const S = this.shift;
      S.t += dt;
      const u = Math.min(1, S.t / S.T), e = u * u * (3 - 2 * u);
      this.galeYaw = S.from + (S.to - S.from) * e;
      this.galeBase = S.b0 + (S.b1 - S.b0) * e;
      if (u >= 1) this.shift = null;
    } else if ((this.shiftIn -= dt) <= 0) {
      const by = span(GALE.shiftBy) * (rng() < 0.5 ? -1 : 1);
      this.shift = { from: this.galeYaw, to: this.galeYaw + by, t: 0, T: span(GALE.shiftTime), b0: this.galeBase, b1: span(GALE.base) };
      this.shiftIn = span(GALE.shiftEvery);
    }
    // Gusts: short bursts at random, rising and falling.
    let gust = 0;
    if (this.burst) {
      const B = this.burst;
      B.t += dt;
      gust = B.peak * Math.sin(Math.PI * Math.min(1, B.t / B.T));
      if (B.t >= B.T) { this.burst = null; this.gustIn = span(GALE.gustEvery); }
    } else if ((this.gustIn -= dt) <= 0) this.burst = { peak: span(GALE.gust), t: 0, T: span(GALE.gustLen) };
    const t = this.galeT, yaw = this.galeYaw + GALE.wobble * Math.sin(t * 0.37) * Math.sin(t * 0.13 + 1);
    const s = (this.galeBase + gust) * this.galeOn;
    p.gale.set(Math.sin(yaw) * s, 0, Math.cos(yaw) * s);
    if (this.arrow) {
      // The HUD arrow points where the wind pushes you, seen from the cockpit: up = from behind, right = to the right.
      const f = p.forward, wx = p.gale.x, wz = p.gale.z;
      const ahead = wx * f.x + wz * f.z, right = wx * -f.z + wz * f.x;
      this.arrow.style.transform = `rotate(${Math.atan2(right, ahead)}rad) scale(${0.8 + 0.5 * Math.min(1, gust / 10)})`;
      this.arrow.style.opacity = 1;
    }
    this.drawStreaks(dt, p, s);
  }

  // ---------- wind streaks ----------

  buildStreaks() {
    const n = STREAKS.count;
    this.streakPos = new Float32Array(n * 3); // each streak's head, in world space
    this.streakSpeed = new Float32Array(n);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3));
    this.streakMat = new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, fog: true });
    this.streaks = new THREE.LineSegments(geo, this.streakMat);
    this.streaks.frustumCulled = false;
    this.streaks.visible = false;
    this.streaks.renderOrder = 2;
    this.G.scene?.add(this.streaks);
    this.streaksPlaced = false;
  }

  // Streaks ride the air: they drift downwind and wrap round a box that follows the plane. `s` is the wind (m/s).
  drawStreaks(dt, p, s) {
    const want = s > 0 ? STREAKS.opacity * Math.min(1, 0.45 + s / 30) : 0;
    if (!this.streaks) { if (!want) return; this.buildStreaks(); }
    this.streakMat.opacity += (want - this.streakMat.opacity) * Math.min(1, dt * 2);
    this.streaks.visible = this.streakMat.opacity > 0.005;
    if (!this.streaks.visible) { this.streaksPlaced = false; return; }
    const [W, H] = STREAKS.box, P = this.streakPos, n = STREAKS.count, o = p.pos;
    if (!this.streaksPlaced) {
      for (let i = 0; i < n; i++) {
        P[i * 3] = o.x + (rng() * 2 - 1) * W; P[i * 3 + 1] = o.y + (rng() * 2 - 1) * H; P[i * 3 + 2] = o.z + (rng() * 2 - 1) * W;
        this.streakSpeed[i] = 0.75 + rng() * 0.5;
      }
      this.streaksPlaced = true;
    }
    const g = p.gale, len = Math.max(0.1, g.length()), dx = g.x / len, dz = g.z / len;
    const L = STREAKS.len[0] + STREAKS.len[1] * s, arr = this.streaks.geometry.attributes.position.array;
    const wrap = (v, c, r) => ((((v - c + r) % (2 * r)) + 2 * r) % (2 * r)) + c - r; // any distance, so a respawn can't strand them
    for (let i = 0; i < n; i++) {
      const k = i * 3, v = STREAKS.drift * this.streakSpeed[i] * dt;
      P[k] = wrap(P[k] + g.x * v, o.x, W);
      P[k + 1] = wrap(P[k + 1], o.y, H);
      P[k + 2] = wrap(P[k + 2] + g.z * v, o.z, W);
      const l = L * this.streakSpeed[i];
      arr[k * 2] = P[k]; arr[k * 2 + 1] = P[k + 1]; arr[k * 2 + 2] = P[k + 2];
      arr[k * 2 + 3] = P[k] - dx * l; arr[k * 2 + 4] = P[k + 1]; arr[k * 2 + 5] = P[k + 2] - dz * l;
    }
    this.streaks.geometry.attributes.position.needsUpdate = true;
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
