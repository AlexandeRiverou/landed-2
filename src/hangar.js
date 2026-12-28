// The Hangar and the Lore shelf: two panels off the title card (and the Game Over card).
// Hangar: hidden coins (finds.js, a lifetime tally) buy planes. Your wallet is the coins you ever found minus the price
// of every plane you own, so it can never go wrong when a price changes. Planes are sidegrades: each trades a little
// of one thing for a little of another. The plane you pick flies from the next fresh run (at once on the title card)
// and is remembered.
// Paint Shop (top of the Hangar): liveries unlocked by your career-best rank (progression.js best.level), one per
// rank. A livery paints whichever plane you fly, at once, and is remembered; Factory Paint keeps each plane's own.
// Boss Decals (under the Paint Shop): every boss you beat in a normal flight (the Boss Book's list) earns its badge;
// pick one and it sits on top of both wings of whichever plane you fly, over any livery, and is remembered.
// Upgrades (under the planes): extras bought once with the same coins and kept for good, on every plane. The first
// is Lock-on Missiles (missiles.js): you have no missiles until you buy them here. The second is Engine Cut-off
// (engine.js): an engine you can switch off mid-flight to glide. Then the Boost line, three steps bought in order
// (each `needs` the one before): Bigger Tank (boost lasts longer), Quick Refill (refills faster), Afterburner (boosts
// faster, with an orange flame). Their `mods` multiply the boost numbers in player.js (upgradeMod).
// Lore: every note you've read, in order; the ones still out there show as "???", the last one stays sealed until
// the other eleven are found. All in-game coins only: nothing here costs money.
import { LORE } from './finds.js';
import { PLANE_KINDS, PLANE_SKINS } from './models.js';

const OWN_KEY = 'landed.hangar', PLANE_KEY = 'landed.plane', PAINT_KEY = 'landed.paint', PAY_KEY = 'landed.rushpay';
const DECAL_KEY = 'landed.decal';
const UPG_KEY = 'landed.upgrades', UPG_FREE_KEY = 'landed.upgrades-free'; // bought; of those, unlocked free in the developer menu

// mods multiply BASE_STATS (player.js); `speed` multiplies BASE_SPEED (the speed mutation still stacks on top),
// `hull` replaces BASE_HEALTH (perks still add to it).
export const PLANES = [
  { id: 'pup', name: 'Sky Pup', price: 0, look: 'The plane you know. Never lets you down, rarely shows off.', perks: 'Balanced: nothing up, nothing down.', mods: {} },
  { id: 'dart', name: 'Dart', price: 3, look: 'All wing, no patience. Swept delta, no tailplane.', perks: '+8% speed, boost refills 15% faster, 10% less hull.', mods: { speed: 1.08, boostRegen: 1.15, hull: 90 } },
  { id: 'bee', name: 'Bumblebee', price: 7, look: 'Two wings, one opinion, very sturdy.', perks: '+25% hull, mends 25% faster, 6% slower, boost drains 10% faster.', mods: { hull: 125, regen: 1.25, speed: 0.94, boostDrain: 1.1 } },
  { id: 'hornet', name: 'Twin Hornet', price: 12, look: 'Twice the tail, half the leg room.', perks: '+12% fire rate, boost lasts 10% longer, 10% less hull.', mods: { fireRate: 1.12, boostDrain: 0.9, hull: 90 } },
];
const byId = (id) => PLANES.find((p) => p.id === id);

// Upgrades: one-time buys that fit every plane.
export const UPGRADES = [
  { id: 'missiles', name: 'Lock-on Missiles', icon: '🚀', price: 8, look: 'One heavy homing missile under the belly. Reloads slowly, so save it for something big.',
    perks: 'Hold F (controller Y, touch 🚀) to lock on, let go to fire. 24 damage a hit (about 12 bursts of your guns); reloads in 50 s.' },
  { id: 'engine', name: 'Engine Cut-off', icon: '🔑', price: 6, look: 'An ignition key on a string. Turn it, and listen to the wind.',
    perks: 'Press G (controller B, touch 🔑) to cut the engine and glide; press again to restart. A dead-stick landing pays +150.' },
  // The Boost line: buy in order. Mods stack on top of the plane's own (a Dart with all three refills fastest of all).
  { id: 'tank', name: 'Bigger Tank', icon: '⛽', price: 5, mods: { boostDrain: 0.75 }, look: 'A fatter fuel tank, strapped on with confidence.',
    perks: 'Boost 1 of 3: a full tank of boost lasts 5.3 s instead of 4 s.' },
  { id: 'refill', name: 'Quick Refill', icon: '🔋', price: 9, needs: 'tank', mods: { boostRegen: 1.4 }, look: 'A second pump. It hums while it works.',
    perks: 'Boost 2 of 3: an empty tank refills in 3.6 s instead of 5 s.' },
  { id: 'afterburner', name: 'Afterburner', icon: '🔥', price: 14, needs: 'refill', mods: { boostSpeed: 1.09 }, look: 'Bolted on the tail. Leaves a long orange flame.',
    perks: 'Boost 3 of 3: boost goes 1.85× cruise instead of 1.7×, with an orange flame behind you.' },
];
const upgById = (id) => UPGRADES.find((u) => u.id === id);
const loadIds = (key) => { try { const a = JSON.parse(localStorage.getItem(key) || '[]'); return new Set(Array.isArray(a) ? a.filter(upgById) : []); } catch { return new Set(); } };
const saveIds = (key, set) => { try { localStorage.setItem(key, JSON.stringify([...set])); } catch { /* no storage: lasts this session */ } };

// One livery per rank (progression.js RANKS): `level` is the career-best level that unlocks it (a `story` one: the campaign's ending). Colours paint the
// plane's three materials (models.js makePlane); `glow` lights the accent trim from within (top tiers only).
export const LIVERIES = [
  { id: 'factory', level: 1, name: 'Factory Paint', line: 'Exactly as the brochure promised.' },
  { id: 'paper', level: 2, name: 'Paper Plane', body: '#f4f1e8', wing: '#ffffff', accent: '#3a6ad8', line: 'Folded from homework. Still not handed in.' },
  { id: 'mint', level: 3, name: 'Mint Choc Chip', body: '#8fe3c0', wing: '#f2fff8', accent: '#4a2a1a', line: 'Smells faintly of ice cream. No complaints.' },
  { id: 'storm', level: 4, name: 'Storm Chaser', body: '#3a4a6a', wing: '#a8b8d0', accent: '#ffe23a', line: 'Grey on purpose. Clouds find it intimidating.' },
  { id: 'sorbet', level: 5, name: 'Sunset Sorbet', body: '#ff7a4a', wing: '#ffc2a0', accent: '#7a2a8a', line: "Painted at golden hour by someone who wouldn't stop." },
  { id: 'cola', level: 6, name: 'Cherry Cola', body: '#8a1a2a', wing: '#f5e6c8', accent: '#ffd23a', line: 'Tastes like victory. Do not lick the plane.' },
  { id: 'tiger', level: 7, name: 'Tiger Stripe', body: '#ff8a1a', wing: '#2b2b2b', accent: '#fff3e0', line: 'Adds zero speed. Feels like ten.' },
  { id: 'brass', level: 8, name: "Captain's Brass", body: '#0f3a5a', wing: '#f5f2ea', accent: '#d4a72c', line: 'Polished daily by a very tired seagull.' },
  { id: 'punch', level: 9, name: 'Tropical Punch', body: '#ff3a8a', wing: '#3ae0d0', accent: '#ffd23a', line: 'Legally counts as a fruit salad.' },
  { id: 'neon', level: 10, name: 'Neon Night', body: '#2a1a5a', wing: '#3a2a7a', accent: '#3affe0', glow: '#3affe0', line: 'Visible from space. And from next door.' },
  { id: 'phoenix', level: 11, name: 'Phoenix', body: '#e8401a', wing: '#ffb21a', accent: '#fff06a', glow: '#ff7a1a', line: 'Rises from the ashes. Please stop testing this.' },
  { id: 'starlight', level: 12, name: 'Starlight Gold', body: '#1a1440', wing: '#e8c25a', accent: '#ffe680', glow: '#ffd84a', line: 'Woven from real stars. The stars have complained.' },
  // story: unlocked by finishing the 📖 campaign (campaign.js, the ending after chapter 8), not by rank.
  { id: 'rainbow', story: true, name: 'Rainbow Restorer', body: '#ff4a6a', wing: '#3ac8ff', accent: '#ffe23a', glow: '#7aff9a', line: 'Every colour Grumbleglobe gave back, all at once.' },
];
const paintById = (id) => LIVERIES.find((l) => l.id === id);

export class Hangar {
  constructor(G) {
    this.G = G;
    this.owned = loadOwned();
    this.upgrades = loadIds(UPG_KEY);    // upgrades bought, for good
    this.freeUpgrades = loadIds(UPG_FREE_KEY); // of those, unlocked in the developer menu (cost nothing)
    const sel = load(PLANE_KEY);
    this.selected = this.owned.has(sel) ? sel : 'pup';
    const paint = paintById(load(PAINT_KEY));
    this.livery = paint && this.unlocked(paint) ? paint.id : 'factory'; // a save from a wiped best run falls back
    this.decal = load(DECAL_KEY) || null; // checked against the bosses beaten once they load (wearDecal)
    this.panels = {};
    this.buildButtons();
    this.buildHangar();
    this.buildLore();
    document.addEventListener('keydown', (e) => {
      const open = this.openPanel();
      if (!open) return;
      if (e.code === 'Escape') { this.close(); e.preventDefault(); }
      e.stopPropagation(); // the game's keys sleep while a panel is open: Enter never takes off, Space never flies again
    }, true);
    if (this.selected !== 'pup') G.player.usePlane(byId(this.selected));
    this.wear(this.livery);
    this.refresh();
  }

  // ---------- public API (also G.hangar in the console and tests) ----------

  // Hidden coins found, plus what Boss Rush clears have paid (bossrush.js PAY).
  get coins() { return (this.G.finds?.coins || 0) + this.rushPay; }
  get rushPay() {
    if (this.pay === undefined) { const n = Number(load(PAY_KEY)); this.pay = Number.isInteger(n) && n > 0 && n < 1e6 ? n : 0; }
    return this.pay;
  }
  addRushPay(n) {
    if (!Number.isInteger(n) || n <= 0) return;
    this.pay = this.rushPay + n;
    save(PAY_KEY, String(this.pay));
    this.refresh();
  }
  get spent() { // mutators and upgrades are bought from the same wallet
    const upg = [...this.upgrades].reduce((a, id) => a + (this.freeUpgrades.has(id) ? 0 : upgById(id)?.price || 0), 0);
    return [...this.owned].reduce((a, id) => a + (byId(id)?.price || 0), 0) + upg + (this.G.mutators?.spent || 0);
  }
  get wallet() { return Math.max(0, this.coins - this.spent); }
  // Planes and upgrades not owned yet, cheapest first (a coin pickup says which one it brought closer, pickupfx.js).
  wishlist() {
    return [...PLANES.filter((p) => !this.owned.has(p.id)), ...UPGRADES.filter((u) => !this.upgrades.has(u.id) && this.canFit(u))]
      .filter((x) => x.price > 0).sort((a, b) => a.price - b.price);
  }
  get bestLevel() { return this.G.progress?.best?.level || 1; }
  unlocked(l) { return !!l && (l.story ? !!this.G.campaign?.finished : l.level <= this.bestLevel); }
  openPanel() { return Object.keys(this.panels).find((k) => !this.panels[k].el.classList.contains('hidden')) || null; }

  buy(id) {
    const p = byId(id);
    if (!p || this.owned.has(id) || this.wallet < p.price) return false;
    this.owned.add(id);
    save(OWN_KEY, JSON.stringify([...this.owned]));
    this.toast('Keys handed over. Mind the paint.');
    this.G.achievements?.check(); // New Wings
    this.fly(id);
    return true;
  }

  hasUpgrade(id) { return this.upgrades.has(id); }
  // An upgrade whose step before it (`needs`) isn't fitted yet can't be bought.
  canFit(u) { return !u.needs || this.upgrades.has(u.needs); }
  // The fitted upgrades' multiplier on one boost number (player.js): boostDrain, boostRegen or boostSpeed. 1 with none.
  upgradeMod(k) {
    let m = 1;
    for (const id of this.upgrades) m *= upgById(id)?.mods?.[k] || 1;
    return m;
  }

  buyUpgrade(id) {
    const u = upgById(id);
    if (!u || this.upgrades.has(id) || !this.canFit(u) || this.wallet < u.price) return false;
    this.upgrades.add(id);
    saveIds(UPG_KEY, this.upgrades);
    const tip = { missiles: 'Hold F (controller Y) in flight to lock on.', engine: 'Press G (controller B) in flight to cut the engine.' }[id] || (u.mods ? 'Works on every plane, from your next boost.' : '');
    this.toast(`${u.icon} ${u.name} fitted. ${tip}`.trim());
    this.G.missiles?.refresh?.();
    this.G.engine?.refresh?.();
    this.refresh();
    return true;
  }

  // Developer menu: fit an upgrade for free, or take it off (coins spent on it go back to the wallet).
  devUpgrade(id, on) {
    const u = upgById(id);
    if (!u) return;
    if (on && u.needs && !this.upgrades.has(u.needs)) this.devUpgrade(u.needs, true); // the steps before come too
    if (on && !this.upgrades.has(id)) { this.upgrades.add(id); this.freeUpgrades.add(id); }
    if (!on) {
      this.upgrades.delete(id); this.freeUpgrades.delete(id);
      for (const v of UPGRADES) if (v.needs === id && this.upgrades.has(v.id)) this.devUpgrade(v.id, false); // and the steps after go
    }
    saveIds(UPG_KEY, this.upgrades);
    saveIds(UPG_FREE_KEY, this.freeUpgrades);
    this.G.missiles?.refresh?.();
    this.G.engine?.refresh?.();
    this.refresh();
  }

  fly(id) {
    if (!this.owned.has(id) || !byId(id)) return false;
    this.selected = id;
    save(PLANE_KEY, id);
    this.G.player.usePlane(byId(id));
    if (this.G.started) this.toast(`${byId(id).name} is fuelled up for your next flight.`);
    this.refresh();
    return true;
  }

  // Paint the plane you fly (and every plane you switch to) with an unlocked livery, at once, and remember it.
  paint(id) {
    const l = paintById(id);
    if (!this.unlocked(l)) return false;
    this.livery = id;
    save(PAINT_KEY, id);
    this.wear(id);
    this.toast(l.id === 'factory' ? 'Factory paint back on. Classic.' : `Fresh coat of ${l.name}. ${l.line}`);
    this.refresh();
    return true;
  }

  wear(id) {
    const l = paintById(id), p = this.G.player;
    p.livery = l && l.id !== 'factory' ? l : null;
    p.setSkin(p.homeSkin());
  }

  // Boss decals: the badges earned so far (bossbook.js badges), and the one on your wings.
  get badges() { return this.G.bossbook?.badges?.() || []; }
  get badgeTotal() { return this.G.bossbook?.total || 0; }

  // Put an earned boss's badge on both wings (null or 'none' takes it off), at once, and remember it.
  decorate(id) {
    const b = id && id !== 'none' ? this.badges.find((x) => x.id === id) : null;
    if (id && id !== 'none' && !b) return false;
    this.decal = b ? b.id : null;
    save(DECAL_KEY, this.decal || '');
    this.G.player.setDecal(b?.icon);
    this.toast(b ? `${b.icon} ${b.name} on both wings. Show-off.` : 'Wings wiped clean.');
    this.refresh();
    return true;
  }

  // Boot: wear the saved decal if its boss is still beaten (a wiped Trophy Room takes it off).
  wearDecal() {
    const b = this.badges.find((x) => x.id === this.decal);
    if (!b) this.decal = null;
    this.G.player.setDecal(b?.icon);
  }

  // A promotion beat your career-best rank (progression.js levelUp): say so if it unlocks a livery.
  rankedUp(level) {
    const l = LIVERIES.find((x) => x.level === level);
    if (l) this.G.ui?.notify?.(`🎨 New paint in the Hangar: ${l.name}!`, 'good', 4);
  }

  open(which) {
    this.close();
    this.G.postcards?.close?.();
    this.G.bossbook?.close?.();
    this.opener = document.activeElement;
    this.refresh();
    this.panels[which].el.classList.remove('hidden');
    this.panels[which].el.querySelector('button:not(:disabled)')?.focus();
  }

  close() {
    for (const k in this.panels) this.panels[k].el.classList.add('hidden');
    if (this.opener?.focus) this.opener.focus({ preventScroll: true });
    this.opener?.blur?.(); // Space and Enter must not re-click a menu button
    this.opener = null;
  }

  // The menu buttons' counts, and the open panel's rows.
  refresh() {
    const n = this.G.finds?.lore?.size || 0;
    for (const b of this.hangarBtns || []) b.textContent = `🛩️ HANGAR · 🪙 ${this.wallet}`;
    for (const b of this.loreBtns || []) b.textContent = `📜 LORE · ${n}/${LORE.length}`;
    // The title card's finds line stays only as the nudge before your first find: after that the buttons say it all.
    document.getElementById('finds-count')?.classList.toggle('hidden', n > 0 || this.coins > 0);
    if (this.panels.hangar) this.fillHangar();
    if (this.panels.lore) this.fillLore();
  }

  // ---------- building ----------

  buildButtons() {
    this.hangarBtns = []; this.loreBtns = [];
    const row = (before) => {
      if (!before) return;
      const r = document.createElement('div');
      r.className = 'menu-row';
      const h = button('menu-btn', () => this.open('hangar'));
      const l = button('menu-btn', () => this.open('lore'));
      r.append(h, l);
      before.before(r);
      this.hangarBtns.push(h); this.loreBtns.push(l);
    };
    row(document.querySelector('#title .desktop-row'));
    row(document.querySelector('#gameover .go-actions') || document.getElementById('again')); // above the pinned FLY AGAIN row
  }

  panel(id, title) {
    const el = document.createElement('div');
    el.id = id;
    el.className = 'overlay menu-panel hidden';
    const card = document.createElement('div');
    card.className = 'card';
    const h = document.createElement('h2');
    h.textContent = title;
    const sub = document.createElement('p');
    sub.className = 'panel-sub';
    const list = document.createElement('div');
    list.className = 'panel-list';
    const back = button('panel-back', () => this.close());
    back.textContent = 'BACK';
    card.append(h, sub, list, back);
    el.append(card);
    el.addEventListener('click', (e) => { if (e.target === el) this.close(); });
    document.body.append(el);
    return { el, sub, list };
  }

  buildHangar() {
    this.panels.hangar = this.panel('hangar', '🛩️ Hangar');
    // The Paint Shop sits above the planes, inside the scrolling list so a phone can reach both.
    const P = this.panels.hangar;
    P.paint = document.createElement('section');
    P.paint.className = 'paint-shop';
    P.paintHead = document.createElement('h3');
    P.paintGrid = document.createElement('div');
    P.paintGrid.className = 'paint-grid';
    P.planesHead = document.createElement('h3');
    P.planesHead.textContent = '✈️ Planes';
    P.paintCaption = document.createElement('p');
    P.paintCaption.className = 'paint-caption';
    P.paintCaption.setAttribute('aria-live', 'polite');
    P.paint.append(P.paintHead, P.paintGrid, P.paintCaption);
    P.decalBox = document.createElement('section');
    P.decalBox.className = 'paint-shop decal-shop';
    P.decalHead = document.createElement('h3');
    P.decalGrid = document.createElement('div');
    P.decalGrid.className = 'decal-grid';
    P.decalCaption = document.createElement('p');
    P.decalCaption.className = 'paint-caption';
    P.decalCaption.setAttribute('aria-live', 'polite');
    P.decalBox.append(P.decalHead, P.decalGrid, P.decalCaption);
    P.planes = document.createElement('div');
    P.planes.className = 'plane-list';
    P.upgHead = document.createElement('h3');
    P.upgHead.textContent = '🛠️ Upgrades · fit every plane';
    P.upgs = document.createElement('div');
    P.upgs.className = 'plane-list upgrade-list';
    P.list.append(P.paint, P.decalBox, P.planesHead, P.planes, P.upgHead, P.upgs);
  }

  buildLore() { this.panels.lore = this.panel('lore-book', '📜 Lore'); }

  fillHangar() {
    const P = this.panels.hangar, a = document.activeElement;
    // The rows are rebuilt: keep keyboard focus on the same tile or plane button (or the next one that can take it).
    const had = P.el.contains(a) && (a.dataset.paint || a.dataset.decal || a.closest('.plane-row')?.dataset.plane || a.closest('.upgrade-row')?.dataset.upgrade);
    P.sub.textContent = `🪙 ${this.wallet} coin${this.wallet === 1 ? '' : 's'} to spend · hidden coins hide low, behind peaks and up high`;
    this.fillPaint();
    this.fillDecals();
    P.planes.replaceChildren(...PLANES.map((p) => {
      const row = document.createElement('div');
      row.className = 'plane-row';
      row.dataset.plane = p.id;
      const info = document.createElement('div');
      info.className = 'plane-info';
      const name = document.createElement('b');
      name.textContent = p.price ? `${p.name} · 🪙 ${p.price}` : `${p.name} · free`;
      const look = document.createElement('span');
      look.textContent = p.look;
      const perks = document.createElement('span');
      perks.className = 'plane-perks';
      perks.textContent = p.perks;
      info.append(name, look, perks);
      const own = this.owned.has(p.id), flying = this.selected === p.id;
      const b = button('plane-btn', () => (own ? this.fly(p.id) : this.buy(p.id)));
      if (flying) { b.textContent = 'FLYING'; b.disabled = true; b.classList.add('flying'); }
      else if (own) b.textContent = 'FLY THIS';
      else if (this.wallet >= p.price) b.textContent = 'BUY';
      else { b.textContent = `NEED ${p.price - this.wallet} MORE`; b.disabled = true; }
      row.append(info, b);
      return row;
    }));
    P.upgs.replaceChildren(...UPGRADES.map((u) => {
      const row = document.createElement('div');
      row.className = 'upgrade-row';
      row.dataset.upgrade = u.id;
      const info = document.createElement('div');
      info.className = 'plane-info';
      const name = document.createElement('b');
      name.textContent = `${u.icon} ${u.name} · 🪙 ${u.price}`;
      const look = document.createElement('span');
      look.textContent = u.look;
      const perks = document.createElement('span');
      perks.className = 'plane-perks';
      perks.textContent = u.perks;
      info.append(name, look, perks);
      const b = button('plane-btn', () => this.buyUpgrade(u.id));
      if (this.upgrades.has(u.id)) { b.textContent = 'FITTED'; b.disabled = true; b.classList.add('flying'); }
      else if (!this.canFit(u)) { b.textContent = `FIT ${upgById(u.needs).icon} FIRST`; b.disabled = true; }
      else if (this.wallet >= u.price) b.textContent = 'BUY';
      else { b.textContent = `NEED ${u.price - this.wallet} MORE`; b.disabled = true; }
      row.append(info, b);
      return row;
    }));
    if (had) (P.el.querySelector(`[data-paint="${had}"], [data-decal="${had}"], .plane-row[data-plane="${had}"] button:not(:disabled), .upgrade-row[data-upgrade="${had}"] button:not(:disabled)`)
      || P.el.querySelector('.panel-list button:not(:disabled)'))?.focus({ preventScroll: true });
  }

  fillPaint() {
    const P = this.panels.hangar;
    const n = LIVERIES.filter((l) => this.unlocked(l)).length;
    P.paintHead.textContent = `🎨 Paint Shop · ${n}/${LIVERIES.length} unlocked · fits every plane`;
    const ranks = this.G.progress?.ranks || [];
    const kind = this.selected;
    const say = (l) => {
      P.paintCaption.textContent = this.unlocked(l) ? `${l.name}: ${l.line}`
        : l.story ? `🔒 ${l.name}: finish the 📖 story campaign to unlock.`
        : `🔒 ${l.name}: reach Level ${l.level} (${ranks[l.level - 1] || 'a new rank'}) to unlock.`;
    };
    P.paintGrid.replaceChildren(...LIVERIES.map((l) => {
      const open = this.unlocked(l), on = this.livery === l.id;
      const b = button('paint-tile', () => this.paint(l.id));
      b.dataset.paint = l.id;
      b.classList.toggle('on', on);
      b.classList.toggle('locked', !open);
      b.classList.toggle('glows', open && !!l.glow);
      if (!open) b.setAttribute('aria-disabled', 'true'); // still focusable, so a keyboard can hear what unlocks it
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      const name = document.createElement('b');
      name.textContent = open ? l.name : `🔒 ${l.name}`;
      const sub = document.createElement('span');
      sub.textContent = on ? '✓ ON' : l.story ? 'Story' : `Lv ${l.level}`; // the caption names the rank (or the story)
      b.setAttribute('aria-label', open ? `${l.name}${on ? ', on your plane' : ''}` : `${l.name}, locked: ${l.story ? 'finish the story campaign' : `reach Level ${l.level}`}`);
      b.append(swatch(kind, open ? this.colours(l) : null), name, sub);
      // The caption under the grid says the livery's line for whatever you point at, tap or focus; on a locked
      // tile, what unlocks it (paint() refuses a locked livery).
      for (const ev of ['pointerenter', 'focus', 'pointerdown']) b.addEventListener(ev, () => say(l));
      // A finger lifting also "leaves": keep a tapped tile's line up until the next tap.
      b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') say(paintById(this.livery) || LIVERIES[0]); });
      return b;
    }));
    say(paintById(this.livery) || LIVERIES[0]);
  }

  // Boss Decals: a small tile per badge earned (and No Decal first); nothing at all until the first boss falls.
  fillDecals() {
    const P = this.panels.hangar, list = this.badges;
    P.decalHead.textContent = `🏅 Boss Decals · ${list.length}/${this.badgeTotal} earned`;
    const say = (b) => { P.decalCaption.textContent = b ? `${b.name}: on both wings.` : 'No decal: clean wings.'; };
    if (!list.length) {
      P.decalGrid.replaceChildren();
      P.decalCaption.textContent = 'Beat a boss to earn its badge for your wings.';
      return;
    }
    P.decalGrid.replaceChildren(...[null, ...list].map((x) => {
      const id = x ? x.id : 'none', on = (this.decal || 'none') === id;
      const b = button('decal-tile', () => this.decorate(id));
      b.dataset.decal = id;
      b.classList.toggle('on', on);
      b.classList.toggle('decal-none', !x);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.setAttribute('aria-label', x ? `${x.name} decal${on ? ', on your wings' : ''}` : `No decal${on ? ', chosen' : ''}`);
      b.textContent = x ? x.icon : 'NONE';
      for (const ev of ['pointerenter', 'focus', 'pointerdown']) b.addEventListener(ev, () => say(x));
      b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') say(list.find((y) => y.id === this.decal)); });
      return b;
    }));
    say(list.find((y) => y.id === this.decal));
  }

  // The three colours a tile shows: Factory Paint previews the plane you fly in its own paint.
  colours(l) { return l.id === 'factory' ? { ...(PLANE_KINDS[this.selected]?.skin || PLANE_SKINS[0]) } : l; }

  fillLore() {
    const P = this.panels.lore, read = this.G.finds?.lore || new Set();
    const others = LORE.filter((n) => !n.last);
    const allOthers = others.every((n) => read.has(n.id));
    P.sub.textContent = `${read.size}/${LORE.length} notes found${read.size === LORE.length ? ' · every note read!' : ''}`;
    P.list.replaceChildren(...LORE.map((n, i) => {
      const row = document.createElement('div');
      row.className = 'lore-row';
      row.dataset.note = n.id;
      const t = document.createElement('b');
      const p = document.createElement('p');
      if (read.has(n.id)) { t.textContent = `${i + 1}. ${n.title}`; p.textContent = n.text; }
      else if (n.last && !allOthers) { row.classList.add('locked'); t.textContent = `${i + 1}. 🔒 Sealed`; p.textContent = `Find the other ${others.length} first.`; }
      else { row.classList.add('locked'); t.textContent = `${i + 1}. ???`; p.textContent = 'Still out there.'; }
      row.append(t, p);
      return row;
    }));
  }

  toast(text) { this.G.ui?.notify?.(text, 'good', 3); }
}

// A little top-down plane (nose up) of the kind you fly, in a livery's colours: wings and tailplane in `wing`,
// fuselage, fins and booms in `body`, wingtips, prop and stripes in `accent` (class `trim`, which glows on the top
// tiers). Locked tiles get a grey silhouette. Built with DOM calls, never innerHTML.
const SVG = 'http://www.w3.org/2000/svg';
const LOCKED = { body: '#b8b4c4', wing: '#cdc9d8', accent: '#a29db2' };
function swatch(kind, c) {
  const k = c || LOCKED;
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 64 56');
  svg.setAttribute('class', 'paint-plane');
  svg.setAttribute('aria-hidden', 'true');
  const ink = { stroke: '#1d1d22', 'stroke-width': 1.6, 'stroke-linejoin': 'round' };
  const el = (tag, attrs, part) => {
    const e = document.createElementNS(SVG, tag);
    for (const a in attrs) e.setAttribute(a, attrs[a]);
    if (part) { e.setAttribute('fill', k[part]); for (const a in ink) e.setAttribute(a, ink[a]); }
    if (part === 'accent') e.setAttribute('class', 'trim');
    svg.append(e);
    return e;
  };
  const glass = (cy, ry) => {
    el('ellipse', { cx: 32, cy, rx: 3.2, ry, fill: c ? '#3a6aa8' : '#8f8a9e', stroke: '#1d1d22', 'stroke-width': 1.2 });
    el('ellipse', { cx: 30.9, cy: cy - 1.5, rx: 1, ry: 2, fill: '#ffffff', opacity: c ? 0.75 : 0.3 }); // glint
  };
  if (kind === 'dart') { // swept delta, needle nose, one fin, no tailplane
    el('path', { d: 'M32 15 L59 45 L36 42 L28 42 L5 45 Z' }, 'wing');
    el('path', { d: 'M52 37 L59 45 L54 44.4 Z' }, 'accent');
    el('path', { d: 'M12 37 L5 45 L10 44.4 Z' }, 'accent');
    el('ellipse', { cx: 32, cy: 30, rx: 4.2, ry: 23 }, 'body');
    el('path', { d: 'M30.8 40 L33.2 40 L33 54 L31 54 Z' }, 'accent');
    glass(22, 5);
    el('rect', { x: 23, y: 3, width: 18, height: 3, rx: 1.5 }, 'accent');
  } else if (kind === 'bee') { // chunky biplane: the lower wing peeks out behind the upper one, a striped round body
    el('rect', { x: 5, y: 27, width: 54, height: 7, rx: 2 }, 'wing');
    el('rect', { x: 4, y: 19, width: 56, height: 8, rx: 2 }, 'wing');
    el('rect', { x: 18, y: 45, width: 28, height: 5, rx: 2 }, 'wing');
    el('ellipse', { cx: 32, cy: 29, rx: 8, ry: 21 }, 'body');
    el('rect', { x: 24.4, y: 30, width: 15.2, height: 3.4, rx: 1.4 }, 'accent');
    el('rect', { x: 25.2, y: 38, width: 13.6, height: 3.4, rx: 1.4 }, 'accent');
    el('path', { d: 'M29.5 49 L34.5 49 L32 55 Z' }, 'accent'); // stinger
    glass(23, 4);
    el('rect', { x: 20, y: 3, width: 24, height: 3.2, rx: 1.6 }, 'accent');
  } else if (kind === 'hornet') { // twin booms off a short pod, one tailplane between them
    el('path', { d: 'M2 24 L62 24 L60 31 L4 31 Z' }, 'wing');
    el('path', { d: 'M2 24 L7 24 L7 31 L4 31 Z' }, 'accent');
    el('path', { d: 'M57 24 L62 24 L60 31 L57 31 Z' }, 'accent');
    for (const x of [19, 45]) {
      el('rect', { x: x - 2.4, y: 17, width: 4.8, height: 33, rx: 2.4 }, 'body');
      el('path', { d: `M${x - 2.6} 18 L${x} 12 L${x + 2.6} 18 Z` }, 'accent'); // intake cone
    }
    el('rect', { x: 17, y: 45, width: 30, height: 5, rx: 2 }, 'wing');
    el('ellipse', { cx: 32, cy: 22, rx: 5.6, ry: 14 }, 'body');
    glass(18, 4.5);
    el('rect', { x: 23, y: 3, width: 18, height: 3, rx: 1.5 }, 'accent');
  } else { // Sky Pup: straight wing, round nose, classic tail
    el('path', { d: 'M4 24 L60 24 L58 31 L6 31 Z' }, 'wing');
    el('path', { d: 'M4 24 L10 24 L10 31 L6 31 Z' }, 'accent');
    el('path', { d: 'M54 24 L60 24 L58 31 L54 31 Z' }, 'accent');
    el('path', { d: 'M20 45 L44 45 L42 50 L22 50 Z' }, 'wing');
    el('ellipse', { cx: 32, cy: 29, rx: 6, ry: 23 }, 'body');
    el('rect', { x: 30.6, y: 34, width: 2.8, height: 16, rx: 1.4 }, 'accent'); // spine stripe
    glass(20, 5);
    el('rect', { x: 22, y: 3, width: 20, height: 3.2, rx: 1.6 }, 'accent');
  }
  if (c?.glow) svg.style.setProperty('--glow', c.glow);
  return svg;
}

function button(cls, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.addEventListener('click', onClick);
  return b;
}
function load(key) { try { return localStorage.getItem(key); } catch { return null; } }
function save(key, v) { try { localStorage.setItem(key, v); } catch { /* storage unavailable */ } }
function loadOwned() {
  const set = new Set(['pup']);
  try {
    const ids = JSON.parse(load(OWN_KEY) || '[]');
    if (Array.isArray(ids)) for (const id of ids) if (byId(id)) set.add(id);
  } catch { /* broken save: start with the Sky Pup */ }
  return set;
}
