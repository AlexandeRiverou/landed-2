// Achievements and the Trophy Room. 25 achievements, saved in this browser (localStorage `landed.achievements`), and a
// Trophy Room panel off the title card (and the Game Over card) that shows every one on its shelf.
//
// Steam: every achievement has a fixed Steamworks API name (`steam`, e.g. ACH_BUTTER). When the desktop build runs under
// Steam, its preload exposes `window.landedDesktop.steam = { unlock(apiName), sync(apiNames[]), stats({ name: n }) }`
// (electron/preload.js; off Steam, and in a browser, there is no `steam` and none of this runs). unlock is called on
// every new unlock, sync once at boot with everything already won here. Counted achievements also carry `stat` (the
// Steam stat name) and `goal`: their counts, plus the best scores (SCORE_STATS), go to Steam through stats whenever one
// of them moves. Every name must also be set up in Steamworks; the list is in docs/steam.md.
//
// How unlocks are found: `update()` runs every frame of flight (main.js, before the player's frame events are cleared)
// and watches the player's events and a few counters; objectives.js, powerups.js and hangar.js call `objective`,
// `lost`, `powerup` and `check` when those happen. Nothing here changes gameplay. Trophies count with the developer menu
// in use too (David, Nov 28: "dont disable the trophies while using the dev menu").
import { BOSSES } from './enemies.js';
import { POWERUPS } from './powerups.js';
import { ZONES } from './zones.js';
import { LORE } from './finds.js';
import { PLANES } from './hangar.js';
import { world, insideTunnel } from './world.js';

const KEY = 'landed.achievements';
const STUNTS = ['Immelmann', 'Split-S', 'Barrel roll'];
const BOSS_IDS = Object.keys(BOSSES);
const CATS = [
  { id: 'flying', name: 'Flying', icon: '✈️' },
  { id: 'combat', name: 'Dogfights', icon: '🎯' },
  { id: 'bosses', name: 'Bosses', icon: '👑' },
  { id: 'explore', name: 'Explorer', icon: '🧭' },
];
// tier: bronze, silver, gold, platinum. goal + count(): a counted one shows a progress bar. secret: hidden until won.
export const ACHIEVEMENTS = [
  { id: 'wheels_up', steam: 'ACH_WHEELS_UP', cat: 'flying', tier: 'bronze', icon: '🛫', name: 'Wheels Up', desc: 'Finish your first objective.' },
  { id: 'butter', steam: 'ACH_BUTTER', cat: 'flying', tier: 'bronze', icon: '🧈', name: 'Butter!', desc: 'Land so softly the grass doesn\'t notice.' },
  { id: 'dairy', steam: 'ACH_DAIRY_FARMER', stat: 'STAT_BUTTER_LANDINGS', cat: 'flying', tier: 'silver', icon: '🐄', name: 'Dairy Farmer', desc: 'Make 10 butter landings.', goal: 10, count: (s) => s.n.butter },
  { id: 'loop', steam: 'ACH_LOOP', cat: 'flying', tier: 'bronze', icon: '➰', name: 'Loop the Loop', desc: 'Fly a full loop.' },
  { id: 'airshow', steam: 'ACH_AIR_SHOW', stat: 'STAT_STUNTS', cat: 'flying', tier: 'silver', icon: '🎪', name: 'Air Show', desc: 'Pull off an Immelmann, a Split-S and a barrel roll.', goal: STUNTS.length, count: (s) => s.set.stunts.length },
  { id: 'par', steam: 'ACH_UNDER_PAR', stat: 'STAT_UNDER_PAR', cat: 'flying', tier: 'silver', icon: '⏱️', name: 'Under Par', desc: 'Beat the par time on 10 objectives.', goal: 10, count: (s) => s.n.par },
  { id: 'natural', steam: 'ACH_NATURAL_TALENT', cat: 'flying', tier: 'gold', icon: '🌟', name: 'Natural Talent', desc: 'Finish 5 objectives in a row in one flight, no hints needed.' },
  { id: 'hollow', steam: 'ACH_HOLLOW_MOUNTAIN', cat: 'flying', tier: 'silver', icon: '⛰️', name: 'Inside Job', desc: 'Fly inside a hollow mountain (Hollow Peaks) for 5 seconds.' },
  { id: 'splash', steam: 'ACH_SPLASH_ONE', cat: 'combat', tier: 'bronze', icon: '💥', name: 'Splash One', desc: 'Shoot down your first enemy.' },
  { id: 'ace', steam: 'ACH_ACE', stat: 'STAT_KILLS', cat: 'combat', tier: 'silver', icon: '🛩️', name: 'Ace', desc: 'Shoot down 100 enemies.', goal: 100, count: (s) => s.n.kills },
  { id: 'streak', steam: 'ACH_ON_A_ROLL', cat: 'combat', tier: 'silver', icon: '🔥', name: 'On a Roll', desc: 'Chain kills up to the top x3 streak.' },
  { id: 'candy', steam: 'ACH_CANDY_STORE', stat: 'STAT_POWERUPS', cat: 'combat', tier: 'gold', icon: '🍬', name: 'Kid in a Candy Store', desc: `Try all ${Object.keys(POWERUPS).length} power-ups.`, goal: Object.keys(POWERUPS).length, count: (s) => s.set.powerups.length },
  { id: 'meteor', steam: 'ACH_METEOR', cat: 'combat', tier: 'silver', icon: '☄️', name: 'Meteor Smasher', desc: 'Shoot down a falling meteor before it lands (the Moon and Mars).' },
  { id: 'crown', steam: 'ACH_CROWN_SNATCHER', cat: 'bosses', tier: 'bronze', icon: '👑', name: 'Crown Snatcher', desc: 'Beat your first boss.' },
  { id: 'hunter', steam: 'ACH_BIG_GAME_HUNTER', stat: 'STAT_BOSSES', cat: 'bosses', tier: 'gold', icon: '🏹', name: 'Big Game Hunter', desc: 'Beat 10 different bosses.', goal: 10, count: (s) => s.set.bosses.length },
  { id: 'every_boss', steam: 'ACH_NOTHING_LEFT', stat: 'STAT_ALL_BOSSES', cat: 'bosses', tier: 'platinum', icon: '🐉', name: 'Nothing Left to Fight', desc: `Kill every boss, all ${BOSS_IDS.length + 1} of them, Grumbleglobe included.`, goal: BOSS_IDS.length + 1, count: (s) => s.set.bosses.length + (s.won.planet ? 1 : 0) },
  { id: 'planet', steam: 'ACH_PLANET_POPPER', cat: 'bosses', tier: 'gold', icon: '🪐', name: 'Planet Popper', desc: 'Beat Grumbleglobe, the planet with opinions.' },
  { id: 'aboard', steam: 'ACH_WELCOME_ABOARD', cat: 'bosses', tier: 'gold', icon: '⚓', name: 'Welcome Aboard', desc: 'Land on HMS Overkill\'s flight deck, mid-fight.', secret: 'A secret. Some boats have runways.' },
  { id: 'long_haul', steam: 'ACH_LONG_HAUL', cat: 'explore', tier: 'silver', icon: '🗺️', name: 'Long Haul', desc: 'Fly through 10 lands in one flight.' },
  { id: 'globe', steam: 'ACH_GLOBETROTTER', stat: 'STAT_LANDS', cat: 'explore', tier: 'platinum', icon: '🌍', name: 'Globetrotter', desc: `Visit all ${ZONES.length} lands.`, goal: ZONES.length, count: (s) => s.set.lands.length },
  { id: 'coin', steam: 'ACH_FINDERS_KEEPERS', cat: 'explore', tier: 'bronze', icon: '🪙', name: 'Finders Keepers', desc: 'Find a hidden coin.' },
  { id: 'bookworm', steam: 'ACH_BOOKWORM', stat: 'STAT_LORE', cat: 'explore', tier: 'gold', icon: '📜', name: 'Bookworm', desc: `Read all ${LORE.length} lore notes.`, goal: LORE.length, count: (s, G) => G.finds?.lore?.size || 0 },
  { id: 'new_wings', steam: 'ACH_NEW_WINGS', cat: 'explore', tier: 'bronze', icon: '🔑', name: 'New Wings', desc: 'Buy a plane in the Hangar.' },
  { id: 'full_hangar', steam: 'ACH_FULL_HANGAR', stat: 'STAT_PLANES', cat: 'explore', tier: 'gold', icon: '🛩️', name: 'Full Hangar', desc: `Unlock all ${PLANES.length} planes in the Hangar.`, goal: PLANES.length, count: (s, G) => G.hangar?.owned?.size || 1 },
  { id: 'five_figures', steam: 'ACH_FIVE_FIGURES', cat: 'explore', tier: 'gold', icon: '💯', name: 'Five Figures', desc: 'Score 10,000 points in one flight.' },
];
const byId = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a]));
const known = (id) => Object.hasOwn(byId, id);
const SETS = { stunts: STUNTS, powerups: Object.keys(POWERUPS), bosses: BOSS_IDS, lands: ZONES.map((z) => z.name) }; // what each list may hold
const TIERS = { bronze: 'Bronze', silver: 'Silver', gold: 'Gold', platinum: 'Platinum' };
const HOLLOW_T = 5; // s inside a hollow mountain for Inside Job (David, Nov 28: 5, not 2)
const HOLLOW_GAP = 1; // s out of the bore (a gap in the roof, a wobble past a wall) before that time starts over
const TOAST_TIME = 4.2; // seconds a toast stays (real time), then the next one in the queue slides in
const steam = () => window.landedDesktop?.steam || null;
// Scores kept as Steam stats too (desktop build under Steam): the best run's score and level, and the best Daily Flight
// score of the days still kept (daily.js keeps 14; Steam keeps the highest ever, so an older, higher one stays there).
export const SCORE_STATS = [
  { stat: 'STAT_BEST_SCORE', get: (G) => G.progress?.best?.score || 0 },
  { stat: 'STAT_BEST_LEVEL', get: (G) => G.progress?.best?.level || 0 },
  { stat: 'STAT_DAILY_BEST', get: (G) => Math.max(0, ...Object.values(G.daily?.days || {}).map((d) => Number(d?.best) || 0)) },
];

export class Achievements {
  constructor(G) {
    this.G = G;
    this.state = load();
    this.listeners = [];
    this.queue = [];
    this.toastT = -1; // < -0.5: ready for the next toast
    this.pollT = 0;
    this.resetRun();
    this.buildButtons();
    this.buildPanel();
    this.buildToast();
    // Retroactive, quietly: coins, notes and planes found before achievements existed count.
    this.check(true);
    try { steam()?.sync?.(this.unlockedIds().map((id) => byId[id].steam)); } catch { /* bridge not ready */ }
    this.sendStats();
    this.refresh();
  }

  // ---------- public API (also G.achievements in the console and tests) ----------

  has(id) { return !!this.state.won[id]; }
  unlockedIds() { return ACHIEVEMENTS.filter((a) => this.has(a.id)).map((a) => a.id); }
  get count() { return this.unlockedIds().length; }
  get total() { return ACHIEVEMENTS.length; }
  onUnlock(fn) { this.listeners.push(fn); }
  progress(id) { const a = byId[id]; return a?.goal ? Math.min(a.goal, a.count(this.state, this.G)) : this.has(id) ? 1 : 0; }

  // The Steam stats as they stand: { STAT_NAME: whole number }. A stat two achievements share gets the higher count.
  steamStats() {
    const out = {};
    const put = (name, v) => { v = Math.max(0, Math.floor(Number(v) || 0)); out[name] = Math.max(out[name] || 0, v); };
    for (const a of ACHIEVEMENTS) if (a.stat) put(a.stat, a.count(this.state, this.G));
    for (const s of SCORE_STATS) put(s.stat, s.get(this.G));
    return out;
  }

  // Sends the stats to Steam when one moved since the last send (and once at boot). Nothing without the bridge.
  sendStats() {
    const s = steam();
    if (!s?.stats) return;
    const now = this.steamStats(), key = JSON.stringify(now);
    if (key === this.sentStats) return;
    this.sentStats = key;
    try { s.stats(now); } catch { /* the desktop bridge failed: the local counts still stand */ }
  }

  // Unlock one (quiet: no toast, for retroactive unlocks at boot). Returns true only the first time.
  unlock(id, quiet = false) {
    const a = byId[id];
    if (!a || this.has(id)) return false;
    this.state.won[id] = Date.now();
    this.save();
    // Steam: quiet (boot-time) unlocks reach it through sync instead.
    if (!quiet) try { steam()?.unlock?.(a.steam); } catch { /* the desktop bridge failed: the local unlock still stands */ }
    for (const fn of this.listeners) fn(a);
    if (!quiet) this.queue.push(a);
    this.refresh();
    return true;
  }

  // A run starts over (main.js flyAgain): the per-flight counters go back to zero.
  resetRun() { this.run = { clean: 0, lands: new Set(), kills: this.G.stats?.kills || 0, hollow: 0, hollowOut: 0 }; }


  // An objective failed or was put away (relax mode): the no-hints streak is over.
  lost() { this.run.clean = 0; }

  // An objective was completed (objectives.js complete). obj.boss: the regular boss's kind; obj.siege: Grumbleglobe.
  objective(obj, { forced = false, underPar = false, noHints = false } = {}) {
    if (forced) { this.run.clean = 0; return; }
    const s = this.state;
    this.unlock('wheels_up');
    if (underPar) { s.n.par++; this.save(); }
    this.run.clean = noHints ? this.run.clean + 1 : 0;
    if (this.run.clean >= 5) this.unlock('natural');
    if (obj.type === 'boss') {
      this.unlock('crown');
      if (obj.siege) { const fresh = !this.has('planet'); this.unlock('planet'); if (fresh) this.G.bossbook?.met('grumbleglobe'); }
      // A boss beaten for the first time fills a page of the Boss Book (bossbook.js). A Boss Rush only flies bosses
      // already in the book, so it never adds one.
      else if (obj.boss && BOSS_IDS.includes(obj.boss) && !this.G.rush?.on && this.add('bosses', obj.boss)) this.G.bossbook?.met(obj.boss);
    }
    this.check();
  }

  // A meteor was shot down (setpieces.js, the Moon and Mars).
  meteor() { this.unlock('meteor'); }

  // A power-up was picked up (powerups.js activate).
  powerup(id) { if (POWERUPS[id]) { this.add('powerups', id); this.check(); } }

  // Every frame of flight (main.js step), while the player's frame events are still there.
  update(dt) {
    const G = this.G, p = G.player;
    for (const ev of p.events) {
      if (ev === 'loop') this.unlock('loop');
      if (ev === 'landed' && p.lastLanding) {
        if (p.lastLanding.deck) this.unlock('aboard');
        // A butter hop pays nothing and counts nothing: fly a while first, as for the points.
        if (p.lastLanding.grade === 'butter' && p.lastLanding.points > 0) { this.state.n.butter++; this.save(); this.unlock('butter'); this.check(); }
      }
    }
    for (const name of p.maneuversSeen || []) if (STUNTS.includes(name)) this.add('stunts', name); // this flight's stunts
    this.pollT -= dt;
    if (this.pollT > 0) return;
    this.pollT = 0.25;
    // Inside a hollow mountain: anywhere in one of Hollow Peaks' tunnels, mouth to mouth, or with its rock over you,
    // flying (not parked), for HOLLOW_T seconds. A short spell out (HOLLOW_GAP) doesn't start the count over: a
    // boosted plane crosses the roofed stretch of a short tunnel in about 2 s, so "rock over you" alone often missed.
    // At 5 s, a pass at cruise speed makes it through nearly every tunnel; boosting all the way, only the longer ones.
    const r = this.run, at = p.pos;
    const inside = world.tunnels && !world.underwater && !p.dead && !p.landed &&
      (G.terrain.ceilingHeight(at.x, at.z, at.y) < Infinity || insideTunnel(at.x, at.z, at.y));
    if (inside) { r.hollow += 0.25; r.hollowOut = 0; } else if ((r.hollowOut += 0.25) > HOLLOW_GAP) r.hollow = 0;
    if (this.run.hollow >= HOLLOW_T) this.unlock('hollow');
    // Kills: G.stats.kills is this run's count (back to 0 on Fly again).
    const k = G.stats.kills;
    if (k < this.run.kills) this.run.kills = 0;
    if (k > this.run.kills) { this.state.n.kills += k - this.run.kills; this.run.kills = k; this.save(); this.unlock('splash'); }
    if ((G.enemies?.streak || 0) >= 3) this.unlock('streak');
    const land = G.zones?.current?.name;
    if (land) { this.run.lands.add(land); this.add('lands', land); }
    if (this.run.lands.size >= 10) this.unlock('long_haul');
    if (G.score >= 10000) this.unlock('five_figures');
    this.check();
  }

  // Unlock whatever the counters now reach. Also from hangar.js (a plane bought on the title card).
  check(quiet = false) {
    const G = this.G;
    for (const a of ACHIEVEMENTS) if (a.goal && !this.has(a.id) && a.count(this.state, G) >= a.goal) this.unlock(a.id, quiet);
    if ((G.finds?.coins || 0) > 0) this.unlock('coin', quiet);
    if ((G.hangar?.owned?.size || 0) > 1) this.unlock('new_wings', quiet);
    this.sendStats();
  }

  // Toasts run on real time, so they also leave while the game is paused behind a card.
  tick(realDt) {
    if (this.toastT > 0) { this.toastT -= realDt; if (this.toastT <= 0) this.toast.classList.remove('show'); return; }
    if (this.toastT > -0.5) { this.toastT -= realDt; return; } // a beat between two toasts
    if (!this.queue.length || document.getElementById('zone-card')?.classList.contains('show') || this.G.postcards?.isShowing()) return; // never over a new land's name or a postcard
    const a = this.queue.shift();
    if (a) this.showToast(a);
  }

  // ---------- saving ----------

  add(list, v) {
    const set = this.state.set[list];
    if (set.includes(v) || !SETS[list].includes(v)) return false;
    set.push(v);
    this.save();
    return true;
  }

  save() { try { localStorage.setItem(KEY, JSON.stringify(this.state)); } catch { /* storage unavailable: kept for this session */ } }

  // ---------- the toast ----------

  buildToast() {
    const t = (this.toast = document.createElement('div'));
    t.id = 'trophy-toast';
    t.setAttribute('role', 'status');
    t.innerHTML = '<div class="medal"><span></span></div><div class="tt-text"><div class="tt-kicker">ACHIEVEMENT UNLOCKED</div><b></b><span class="tt-desc"></span></div><div class="tt-shine"></div>';
    document.body.append(t);
  }

  showToast(a) {
    const t = this.toast;
    t.dataset.tier = a.tier;
    t.querySelector('.medal span').textContent = a.icon;
    t.querySelector('b').textContent = a.name;
    t.querySelector('.tt-desc').textContent = `${TIERS[a.tier]} · ${a.desc}`;
    t.classList.remove('show');
    void t.offsetWidth; // restart the slide-in
    t.classList.add('show');
    this.toastT = TOAST_TIME;
    const au = this.G.audio;
    [784, 988, 1175, 1568].forEach((f, i) => au?.tone?.(f, 0.3, { type: 'triangle', vol: 0.12, delay: i * 0.09 }));
    au?.tone?.(2093, 0.6, { type: 'sine', vol: 0.06, delay: 0.38 });
  }

  // ---------- the Trophy Room ----------

  buildButtons() {
    this.btns = [];
    for (const row of document.querySelectorAll('.menu-row')) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'menu-btn trophy-btn';
      b.addEventListener('click', () => this.open());
      row.append(b);
      this.btns.push(b);
    }
  }

  buildPanel() {
    const el = (this.panel = document.createElement('div'));
    el.id = 'trophies';
    el.className = 'overlay menu-panel hidden';
    el.innerHTML = `<div class="card trophy-card">
      <div class="tr-head">
        <div class="tr-ring"><div><b></b><span>won</span></div></div>
        <div class="tr-title"><h2>🏆 Trophy Room</h2><p class="panel-sub"></p><div class="tr-tiers"></div></div>
      </div>
      <div class="panel-list tr-shelves"></div>
      <button type="button" class="panel-back">BACK</button>
    </div>`;
    el.querySelector('.panel-back').addEventListener('click', () => this.close());
    el.addEventListener('click', (e) => { if (e.target === el) this.close(); });
    document.addEventListener('keydown', (e) => {
      if (el.classList.contains('hidden')) return;
      if (e.code === 'Escape') { this.close(); e.preventDefault(); }
      e.stopPropagation(); // the game's keys sleep while the room is open, as in the Hangar
    }, true);
    document.body.append(el);
  }

  isOpen() { return !this.panel.classList.contains('hidden'); }

  open() {
    this.G.hangar?.close?.();
    this.G.postcards?.close?.();
    this.G.bossbook?.close?.();
    this.opener = document.activeElement;
    this.fill();
    this.panel.classList.remove('hidden');
    this.panel.querySelector('.panel-list').scrollTop = 0;
    this.panel.querySelector('.panel-back').focus({ preventScroll: true });
    // Everything won so far has now been seen: the NEW ribbons go next time.
    this.state.seen = this.unlockedIds();
    this.save();
    this.refresh();
  }

  close() {
    this.panel.classList.add('hidden');
    this.opener?.focus?.({ preventScroll: true });
    this.opener?.blur?.(); // Space and Enter must not re-click a menu button
    this.opener = null;
  }

  refresh() {
    const fresh = this.unlockedIds().filter((id) => !this.state.seen.includes(id)).length;
    for (const b of this.btns) {
      b.textContent = `🏆 TROPHIES · ${this.count}/${this.total}`;
      b.classList.toggle('has-new', fresh > 0);
    }
  }

  fill() {
    const P = this.panel, n = this.count, pct = Math.round((n / this.total) * 100);
    P.querySelector('.tr-ring').style.setProperty('--pct', `${pct}%`);
    P.querySelector('.tr-ring b').textContent = `${n}/${this.total}`;
    P.querySelector('.panel-sub').textContent = n === this.total ? 'Every trophy won. The shelf is full and slightly smug.'
      : n === 0 ? 'An empty shelf, polished and waiting. Go fly.' : `${pct}% of the shelf filled · ${this.total - n} still out there`;
    P.querySelector('.tr-tiers').replaceChildren(...Object.keys(TIERS).map((t) => {
      const all = ACHIEVEMENTS.filter((a) => a.tier === t), won = all.filter((a) => this.has(a.id)).length;
      const c = document.createElement('span');
      c.className = `tr-tier ${t}`;
      c.innerHTML = '<i></i>';
      c.append(`${TIERS[t]} ${won}/${all.length}`);
      return c;
    }));
    P.querySelector('.tr-shelves').replaceChildren(...CATS.map((cat) => {
      const list = ACHIEVEMENTS.filter((a) => a.cat === cat.id);
      const shelf = document.createElement('section');
      shelf.className = 'tr-shelf';
      const h = document.createElement('h3');
      h.textContent = `${cat.icon} ${cat.name}`;
      const won = document.createElement('span');
      won.textContent = `${list.filter((a) => this.has(a.id)).length}/${list.length}`;
      h.append(won);
      const grid = document.createElement('div');
      grid.className = 'tr-grid';
      grid.append(...list.map((a) => this.tile(a)));
      const plank = document.createElement('div');
      plank.className = 'tr-plank';
      shelf.append(h, grid, plank);
      return shelf;
    }));
  }

  tile(a) {
    const won = this.has(a.id), hidden = a.secret && !won;
    const t = document.createElement('div');
    t.className = `trophy ${a.tier}${won ? ' won' : ' locked'}`;
    t.dataset.id = a.id;
    if (won && !this.state.seen.includes(a.id)) t.classList.add('new');
    const medal = document.createElement('div');
    medal.className = 'medal';
    const icon = document.createElement('span');
    icon.textContent = hidden ? '❔' : a.icon;
    medal.append(icon);
    const name = document.createElement('b');
    name.textContent = hidden ? 'Secret' : a.name;
    const desc = document.createElement('p');
    desc.textContent = hidden ? a.secret : a.desc;
    t.append(medal, name, desc);
    if (won) {
      const d = document.createElement('small');
      d.className = 'tr-date';
      d.textContent = `${TIERS[a.tier]} · won ${new Date(this.state.won[a.id]).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
      t.append(d);
    } else if (a.goal) {
      const have = this.progress(a.id);
      const bar = document.createElement('div');
      bar.className = 'tr-bar';
      const fillEl = document.createElement('div');
      fillEl.style.width = `${(have / a.goal) * 100}%`;
      bar.append(fillEl);
      const lbl = document.createElement('small');
      lbl.textContent = `${have}/${a.goal}`;
      t.append(bar, lbl);
    } else {
      const lbl = document.createElement('small');
      lbl.className = 'tr-date';
      lbl.textContent = `${TIERS[a.tier]} · not yet`;
      t.append(lbl);
    }
    return t;
  }
}

function load() {
  const s = { v: 1, won: {}, seen: [], n: { butter: 0, kills: 0, par: 0 }, set: { stunts: [], powerups: [], bosses: [], lands: [] } };
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (d && typeof d === 'object') {
      for (const [id, at] of Object.entries(d.won || {})) if (known(id) && Number.isFinite(at)) s.won[id] = at;
      if (Array.isArray(d.seen)) s.seen = [...new Set(d.seen.filter(known))];
      for (const k in s.n) if (Number.isFinite(d.n?.[k]) && d.n[k] >= 0) s.n[k] = Math.floor(d.n[k]);
      for (const k in s.set) if (Array.isArray(d.set?.[k])) s.set[k] = [...new Set(d.set[k].filter((v) => SETS[k].includes(v)))];
    }
  } catch { /* a broken save starts a fresh shelf */ }
  return s;
}
