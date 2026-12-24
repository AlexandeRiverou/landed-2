// The World Map: a sketchbook page with every land on it, in journey order, joined by a winding flight path. Lands
// you have flown are doodled in their colours with their stamp; the rest are gray pencil outlines with a "?". The path
// between two flown lands is drawn in crayon (and marches along); the rest is dotted pencil. A little plane bobs over
// the land you are in (or the last one you flew). Tap a land and the strip under the map says what it is: its
// landmark, how often you have flown it, and what you found there (objectives, hidden coins, lore notes, bosses).
// A land you have cleared (its portal opened, or the journey has gone past it) has a 🛫 WARP button: mid-flight, in a
// free flight, it takes you straight there (David, Dec 24).
// Lore notes are only counted, never quoted.
//
// Opened from 🗺️ MAP on the pause card and 🗺️ WORLD MAP in the Postcards Album (no new title-card tile: David found the
// main menu had too many options). The log is kept in this browser (localStorage `landed.worldmap`). Lands with a
// postcard but no log (flown before the map existed) count as flown. A Boss Rush records nothing; dev-menu flights
// count, like postcards and trophies.
import { ZONES } from './zones.js';
import { recipeFor } from './postcards.js';
import { BOSSES } from './enemies.js';
import { BOOK } from './bossbook.js';

const KEY = 'landed.worldmap';
const NAMES = ZONES.map((z) => z.name);
export const MAP = {
  COLS: 4,     // lands per row (the path snakes back and forth)
  ROW: 124,    // px between rows
  TOP: 64,     // px from the page top to the first row
  X: [13, 38, 62, 87], // % across the page for the 4 columns
  SPACE: [21, 29], // journey indexes drawn on night-blue (Low Orbit to Alien World)
  SAVE: 5,     // s of flight a change waits before it's written to storage
};

// Each land's landmark (zones.js setPiece key → icon and name).
export const LANDMARKS = {
  barn: ['🌾', 'The Big Red Barn'],
  windmill: ['🌬️', 'The Great Windmill'],
  trestle: ['🚂', 'The Railway Trestle'],
  caravan: ['🐪', 'The Camel Caravan'],
  arches: ['🧊', 'The Ice Arches'],
  giant: ['🗿', 'The Sleeping Giant'],
  geode: ['💎', 'The Singing Geode'],
  geysers: ['🌋', 'The Fire Geysers'],
  whales: ['🐋', 'The Breaching Whales'],
  clock: ['🕰️', 'The Grand Clockworks'],
  wreck: ['⚓', 'The Shipwreck'],
  can: ['🚿', 'The Giant Watering Can'],
  mushrooms: ['🍄', 'The Bounce Mushrooms'],
  neon: ['🌀', 'The Neon Gate'],
  castle: ['🏰', 'The Princess Castle'],
  gumball: ['🍬', 'The Gumball Machine'],
  coaster: ['🎢', 'The Block Coaster'],
  flock: ['🦩', 'The Flamingo Flock'],
  gondola: ['🚡', 'The Sky Gondola'],
  harp: ['🎶', 'The Golden Harp'],
  balloon: ['🎈', 'The Research Balloon'],
  station: ['🛰️', 'The Space Station'],
  cafe: ['☕', 'The Comet Café'],
  jelly: ['🪼', 'The Sky Jellyfish'],
  bowl: ['🏟️', 'The Grumble Bowl'],
  meteors: ['☄️', 'The Falling Meteors'],
  carousel: ['🎠', 'The Pebble Carousel'],
  spinkeeper: ['💫', 'The Spinkeeper'],
  saucer: ['🛸', 'The Mothership'],
  lanternTree: ['🏮', 'The Lantern Tree'],
  temple: ['🛕', 'The Temple of Rolling Stones'],
};
export const landmarkOf = (i) => LANDMARKS[ZONES[i]?.setPiece] || ['📍', 'A landmark nobody has named yet'];

const fresh = () => ({ visits: 0, first: 0, last: 0, obj: 0, coins: 0, notes: 0, bosses: [], cleared: false });
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const day = (at) => new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const bossName = (id) => (id === 'grumbleglobe' ? 'Grumbleglobe' : BOSSES[id]?.short || BOSSES[id]?.name || 'a boss');
const bossIcon = (id) => (id === 'grumbleglobe' ? '😠' : BOOK[id]?.[0] || '👑');

// Where each land sits on the page: rows of COLS, snaking, nudged a little (seeded, so it never moves).
export function layout() {
  return NAMES.map((_, i) => {
    const row = Math.floor(i / MAP.COLS), k = i % MAP.COLS, col = row % 2 ? MAP.COLS - 1 - k : k;
    const j = Math.sin(i * 12.9898 + 4.1) * 43758.5453, r = j - Math.floor(j), s = Math.sin(i * 78.233) * 0.5;
    return { x: MAP.X[col] + (r - 0.5) * 5, y: MAP.TOP + row * MAP.ROW + s * 22, row };
  });
}

export class WorldMap {
  constructor(G) {
    this.G = G;
    this.state = load();
    this.here = null;          // the land this flight is in (a new name counts a visit)
    this.base = { coins: 0, notes: 0 }; // this flight's find counters, last seen
    this.sel = -1;
    this.spots = layout();
    this.dirty = false; // changes not saved yet: written a few seconds later, or on pause, map, game over and leaving
    this.saveT = 0;
    this.build();
    addEventListener('pagehide', () => this.flush());
  }

  // ---------- the log (also G.worldmap in the console and tests) ----------

  rec(name) { return this.state.lands[name]; }
  flown(name) { return !!this.state.lands[name]?.visits || !!this.G.postcards?.has?.(name); }
  get count() { return NAMES.filter((n) => this.flown(n)).length; }
  get total() { return NAMES.length; }
  recording() { return !this.G.rush?.on; }

  // A land you've finished (its portal opened), or one the journey has already gone past (furthest land reached).
  cleared(i) {
    const f = this.G.progress?.furthest;
    return !!this.rec(NAMES[i])?.cleared || !!(f && (f.lap > 1 || i < f.index));
  }

  // Warping works mid-flight in a free flight (not a Daily Flight, Boss Rush, campaign chapter or the Prism Vault).
  canWarp() {
    const G = this.G;
    return !!(G.started && !G.gameOver && !G.daily?.on && !G.rush?.on && !G.campaign?.on && !G.portals?.active && !G.photo?.active);
  }

  // Fly straight to a cleared land: the objective under way ends, the next one comes in the new land.
  warp(i) {
    const G = this.G;
    if (!this.canWarp() || !this.cleared(i) || i === G.zones.index) return false;
    this.close();
    if (G.paused) document.getElementById('resume')?.click();
    G.persuasion?.reset?.(null);
    if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; }
    G.objectives.dropHeld?.();
    G.objectives.cooldown = 4;
    G.ui?.setObjective?.(null);
    G.zones.enter(i);
    G.zones.sinceZone = 0; // a full land's worth of objectives before the journey moves on
    G.ui?.notify?.(`🛫 Warped to ${NAMES[i]}. Welcome back!`, 'good', 3, 2);
    G.audio?.tone?.(660, 0.18, { type: 'triangle', vol: 0.08 });
    G.audio?.tone?.(990, 0.25, { type: 'sine', vol: 0.06, delay: 0.12 });
    return true;
  }

  touch(name) {
    const r = (this.state.lands[name] ||= fresh());
    return r;
  }

  // A fresh flight (main.js resetRun): the next land counts as a new visit.
  resetRun() {
    this.flush();
    this.here = null;
    this.base = { coins: this.G.finds?.runCoins || 0, notes: this.G.finds?.runNotes || 0 };
  }

  // Every frame of flight (main.js step).
  update(dt = 0) {
    const G = this.G, z = G.zones?.current, f = G.finds;
    if (!z || !NAMES.includes(z.name)) return;
    const live = this.recording();
    let dirty = false;
    if (this.here !== z.name) {
      this.here = z.name;
      if (live) {
        const r = this.touch(z.name), now = Date.now();
        r.visits++;
        r.first ||= now;
        r.last = now;
        this.state.last = z.name;
        dirty = true;
      }
    }
    // Finds picked up this frame belong to the land you are in.
    const coins = f?.runCoins || 0, notes = f?.runNotes || 0;
    if (live && coins > this.base.coins) { this.touch(z.name).coins += coins - this.base.coins; dirty = true; }
    if (live && notes > this.base.notes) { this.touch(z.name).notes += notes - this.base.notes; dirty = true; }
    // Finishing a land opens the portal to the next one: the land counts as cleared, and you can warp back to it.
    if (live && G.nextPortal?.gate && !this.rec(z.name)?.cleared) { this.touch(z.name).cleared = true; dirty = true; }
    this.base = { coins, notes };
    if (dirty) this.mark();
    if (this.dirty && (this.saveT -= dt) <= 0) this.flush();
  }

  // A change to keep: saved within MAP.SAVE s (not on every land change, which a long flight does a lot).
  mark() { if (!this.dirty) { this.dirty = true; this.saveT = MAP.SAVE; } }
  flush() { if (this.dirty) { this.dirty = false; this.save(); } }

  // An objective was finished (objectives.js): counted for the land it was in, and a boss is noted by name.
  objective(obj, forced = false) {
    const z = this.G.zones?.current;
    if (forced || !this.recording() || !z || !NAMES.includes(z.name)) return;
    const r = this.touch(z.name);
    r.obj++;
    if (obj?.type === 'boss') {
      const id = obj.siege ? 'grumbleglobe' : obj.boss;
      if (id && !r.bosses.includes(id)) r.bosses.push(id);
    }
    this.mark();
  }

  // Forget the log (dev menu, tests).
  reset() {
    this.state = { v: 1, lands: {}, last: null };
    this.here = null;
    this.dirty = false;
    this.save();
    if (this.isOpen()) this.fill();
  }

  // Dev menu: mark every land flown once, so the whole map can be looked at.
  fillAll() {
    const now = Date.now();
    for (const n of NAMES) { const r = this.touch(n); if (!r.visits) { r.visits = 1; r.first = r.last = now; } }
    this.dirty = false;
    this.save();
    if (this.isOpen()) this.fill();
  }

  save() { try { localStorage.setItem(KEY, JSON.stringify(this.state)); } catch { /* storage unavailable: kept for this session */ } }

  // The land the plane marker sits on: the one you're flying in, else the last one flown.
  current() {
    const G = this.G;
    if (G.started && !G.gameOver && G.zones?.current) return G.zones.index;
    const i = NAMES.indexOf(this.state.last);
    return i >= 0 ? i : (G.zones?.index ?? 0);
  }

  // ---------- the panel ----------

  build() {
    const el = (this.panel = document.createElement('div'));
    el.id = 'worldmap';
    el.className = 'overlay menu-panel hidden';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'World map');
    el.innerHTML = `<div class="card map-card">
      <h2>🗺️ World Map</h2>
      <p class="panel-sub"></p>
      <div class="map-scroll"><div class="map-page"></div></div>
      <div class="map-info" aria-live="polite"></div>
      <button type="button" class="panel-back">BACK</button>
    </div>`;
    el.querySelector('.panel-back').addEventListener('click', () => this.close());
    el.addEventListener('click', (e) => { if (e.target === el) this.close(); });
    // On the window, ahead of the game's keys and the Album's: Escape closes the map only, the rest sleep.
    window.addEventListener('keydown', (e) => {
      if (el.classList.contains('hidden')) return;
      if (e.code === 'Escape') { this.close(); e.preventDefault(); }
      else if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') { this.pick(Math.max(0, Math.min(NAMES.length - 1, (this.sel < 0 ? this.current() : this.sel) + (e.code === 'ArrowRight' ? 1 : -1))), true); e.preventDefault(); }
      e.stopPropagation();
    }, true);
    document.body.append(el);
    // 🗺️ MAP on the pause card, beside Photo Mode and Controls.
    const pb = document.getElementById('photo-btn');
    if (pb) {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'photo-btn map-btn', textContent: '🗺️ MAP', title: 'The world map: every land you have flown and what you found there' });
      b.id = 'map-btn';
      b.addEventListener('click', (e) => { e.currentTarget.blur(); this.open(); });
      pb.parentElement.append(b);
    }
    // 🗺️ WORLD MAP in the Postcards Album, beside its BACK button.
    const back = document.querySelector('#postcards .panel-back');
    if (back) {
      const row = Object.assign(document.createElement('div'), { className: 'album-actions' });
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'panel-back map-from-album', textContent: '🗺️ WORLD MAP' });
      b.addEventListener('click', () => this.open());
      back.replaceWith(row);
      row.append(b, back);
    }
  }

  isOpen() { return !this.panel.classList.contains('hidden'); }

  open() {
    this.flush();
    this.opener = document.activeElement;
    this.panel.classList.toggle('still', !!this.G.comfort?.reducedMotion);
    this.fill();
    this.panel.classList.remove('hidden');
    const here = this.spots[this.current()], sc = this.panel.querySelector('.map-scroll');
    sc.scrollTop = Math.max(0, here.y - sc.clientHeight / 2);
    this.panel.querySelector(`.map-land[data-index="${this.current()}"]`)?.focus({ preventScroll: true });
  }

  close() {
    if (!this.isOpen()) return;
    this.panel.classList.add('hidden');
    this.opener?.focus?.({ preventScroll: true });
    this.opener?.blur?.(); // Space and Enter must not re-click the button that opened it
    this.opener = null;
  }

  fill() {
    const P = this.panel, n = this.count, total = this.total, cur = this.current();
    P.querySelector('.panel-sub').textContent = n === total ? `All ${total} lands flown. The sketchbook is full.`
      : n === 0 ? 'A blank page. Fly somewhere and it gets drawn in.' : `${n}/${total} lands flown · ${total - n} still blank`;
    const page = P.querySelector('.map-page'), S = this.spots;
    const H = S[S.length - 1].y + MAP.TOP;
    page.style.height = `${H}px`;
    // The flight path: one curve per hop, crayon between two flown lands, pencil dots otherwise.
    const svgNS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', 'map-path');
    svg.setAttribute('viewBox', `0 0 1000 ${H}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < S.length - 1; i++) {
      const a = S[i], b = S[i + 1], ax = a.x * 10, bx = b.x * 10;
      let d;
      if (a.row === b.row) d = `M${ax},${a.y} C${(ax * 2 + bx) / 3},${a.y - 26} ${(ax + bx * 2) / 3},${b.y + 26} ${bx},${b.y}`;
      else { const side = ax > 500 ? 1 : -1, out = side * 95; d = `M${ax},${a.y} C${ax + out},${a.y + 20} ${bx + out},${b.y - 20} ${bx},${b.y}`; }
      const p = document.createElementNS(svgNS, 'path');
      const lit = this.flown(NAMES[i]) && this.flown(NAMES[i + 1]);
      p.setAttribute('d', d);
      p.setAttribute('class', lit ? 'hop lit' : 'hop');
      p.setAttribute('vector-effect', 'non-scaling-stroke');
      if (lit) p.style.stroke = recipeFor(NAMES[i + 1]).title[1];
      svg.append(p);
    }
    const kids = [svg];
    NAMES.forEach((name, i) => {
      const s = S[i], got = this.flown(name), r = recipeFor(name), space = i >= MAP.SPACE[0] && i <= MAP.SPACE[1];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `map-land${got ? ' got' : ' blank'}${space ? ' space' : ''}${i === cur ? ' here' : ''}`;
      b.dataset.index = i;
      b.style.left = `${s.x}%`;
      b.style.top = `${s.y}px`;
      b.style.setProperty('--wob', `${(i * 0.37) % 2.6}s`);
      b.setAttribute('aria-label', got ? `${name}, zone ${i + 1}` : `Zone ${i + 1}: not flown yet`);
      const blob = document.createElement('span');
      blob.className = 'ml-blob';
      if (got) blob.style.background = `radial-gradient(circle at 35% 30%, ${r.sky[1]}, ${r.sky[0]} 75%)`;
      blob.append(Object.assign(document.createElement('span'), { className: 'ml-stamp', textContent: got ? r.stamp[0] : '?' }));
      const rec = this.rec(name);
      if (got && rec?.bosses?.length) blob.append(Object.assign(document.createElement('span'), { className: 'ml-crown', textContent: '👑' }));
      if (got && this.cleared(i)) b.classList.add('cleared');
      b.append(blob, Object.assign(document.createElement('span'), { className: 'ml-name', textContent: got ? name : `Zone ${i + 1}` }));
      b.addEventListener('click', () => this.pick(i));
      b.addEventListener('focus', () => this.pick(i));
      kids.push(b);
    });
    const plane = Object.assign(document.createElement('span'), { className: 'map-plane', textContent: '✈️' });
    plane.setAttribute('aria-hidden', 'true');
    const at = S[cur], next = S[Math.min(cur + 1, S.length - 1)];
    plane.style.left = `${at.x}%`;
    plane.style.top = `${at.y}px`;
    plane.classList.toggle('west', next.x < at.x - 1);
    kids.push(plane);
    page.replaceChildren(...kids);
    this.pick(this.sel >= 0 && this.isOpen() ? this.sel : cur);
  }

  // Show one land in the strip under the map (focus: also move keyboard focus to it).
  pick(i, focus = false) {
    this.sel = i;
    const P = this.panel, name = NAMES[i], got = this.flown(name), rec = this.rec(name), [lmIcon, lmName] = landmarkOf(i);
    for (const b of P.querySelectorAll('.map-land')) b.classList.toggle('sel', Number(b.dataset.index) === i);
    if (focus) P.querySelector(`.map-land[data-index="${i}"]`)?.focus({ preventScroll: false });
    const info = P.querySelector('.map-info');
    const head = document.createElement('div');
    head.className = 'mi-head';
    const lines = [];
    if (!got) {
      head.append(Object.assign(document.createElement('b'), { textContent: `Zone ${i + 1} of ${this.total}` }));
      lines.push(Object.assign(document.createElement('p'), { className: 'mi-blurb', textContent: 'Not flown yet. Its landmark is still a surprise.' }));
      info.replaceChildren(head, ...lines);
      info.classList.add('blank');
      return;
    }
    info.classList.remove('blank');
    head.append(
      Object.assign(document.createElement('span'), { className: 'mi-stamp', textContent: recipeFor(name).stamp[0] }),
      Object.assign(document.createElement('b'), { textContent: name }),
      Object.assign(document.createElement('span'), { className: 'mi-zone', textContent: `Zone ${i + 1} of ${this.total}` }),
    );
    lines.push(Object.assign(document.createElement('p'), { className: 'mi-landmark', textContent: `${lmIcon} ${lmName}` }));
    lines.push(Object.assign(document.createElement('p'), { className: 'mi-blurb', textContent: ZONES[i].blurb }));
    const when = Object.assign(document.createElement('p'), { className: 'mi-when' });
    when.textContent = rec?.visits ? `Flown ${plural(rec.visits, 'time')} · first on ${day(rec.first)}` : 'Flown on an earlier trip';
    lines.push(when);
    const chips = document.createElement('div');
    chips.className = 'mi-chips';
    const chip = (t, cls = '') => chips.append(Object.assign(document.createElement('span'), { className: `mi-chip ${cls}`.trim(), textContent: t }));
    if (rec) {
      chip(`🎯 ${plural(rec.obj, 'objective')}`);
      chip(`🪙 ${plural(rec.coins, 'coin')}`);
      chip(`📜 ${plural(rec.notes, 'note')}`);
      for (const id of rec.bosses) chip(`${bossIcon(id)} ${bossName(id)}`, 'boss');
    } else chip('Finds count from your next flight here', 'muted');
    lines.push(chips);
    // Warp: to a land you've cleared, mid-flight.
    const here = this.G.started && !this.G.gameOver && i === this.G.zones?.index;
    if (!here) {
      const w = document.createElement('div');
      w.className = 'mi-warp';
      if (!this.cleared(i)) w.textContent = '🔒 Clear this land to warp here';
      else if (!this.canWarp()) w.textContent = this.G.started && !this.G.gameOver ? '🛫 Warping works in a free flight' : '🛫 Warp here mid-flight: pause, then 🗺️ MAP';
      else {
        const b = Object.assign(document.createElement('button'), { type: 'button', className: 'map-warp', textContent: `🛫 WARP TO ${name.toUpperCase()}` });
        b.addEventListener('click', () => this.warp(i));
        w.append(b);
      }
      lines.push(w);
    }
    info.replaceChildren(head, ...lines);
  }
}

function load() {
  const s = { v: 1, lands: {}, last: null };
  const num = (v) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (d && typeof d === 'object' && d.lands && typeof d.lands === 'object') {
      for (const [name, r] of Object.entries(d.lands)) {
        if (!NAMES.includes(name) || !r || typeof r !== 'object') continue;
        const now = Date.now();
        s.lands[name] = {
          visits: num(r.visits), first: Math.min(num(r.first), now), last: Math.min(num(r.last), now),
          obj: num(r.obj), coins: num(r.coins), notes: num(r.notes), cleared: r.cleared === true,
          bosses: Array.isArray(r.bosses) ? [...new Set(r.bosses.filter((id) => id === 'grumbleglobe' || Object.hasOwn(BOSSES, id)))] : [],
        };
      }
      if (NAMES.includes(d.last)) s.last = d.last;
    }
  } catch { /* a broken save starts a fresh map */ }
  return s;
}
