// Secret developer menu for testing: hold 1 and 0 together for 3 seconds mid-flight (on touch screens: one finger
// in each top corner). Jump to any zone, boss or objective, grab power-ups, and cheat. The game pauses while it's open.
import { ZONES } from './zones.js';
import { TRIALS } from './portals.js';
import { BOSSES, BOSS_MODS } from './enemies.js';
import { FOES, FOE_SWARMS, FOE_STICKERS } from './foes.js';
import { OBJECTIVE_TYPES, findOpenSea } from './objectives.js';
import { POWERUPS } from './powerups.js';
import { SERPENT } from './bossmoves.js';
import { FINAL } from './finalform.js';
import { xpForLevel } from './progression.js';
import { SECRETS } from './secrets.js';
import { MUTATORS } from './mutators.js';

const HOLD_MS = 3000;
const BOOST_LINE = ['tank', 'refill', 'afterburner']; // hangar.js UPGRADES, in the order they're bought
const ONE = ['Digit1', 'Numpad1'], ZERO = ['Digit0', 'Numpad0'];
const CHORD_KEYS = new Set([...ONE, ...ZERO]); // the only keys the game still tracks while the menu is open
// Touch chord: a finger in each top corner. Corner size is 15% of the width, kept between 60 and 120 px.
const cornerSize = () => Math.max(60, Math.min(120, innerWidth * 0.15));
function cornersHeld(touches) {
  const c = cornerSize();
  let left = false, right = false;
  for (const t of touches) {
    if (t.clientY > c) continue;
    if (t.clientX <= c) left = true;
    else if (t.clientX >= innerWidth - c) right = true;
  }
  return left && right;
}

// Tiny DOM helper: text always goes in through textContent.
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export class DevMenu {
  constructor(G) {
    this.G = G;
    this.isOpen = false;
    this.since = null;   // performance.now() when the chord started (drives the hint pill)
    this.timer = null;   // fires HOLD_MS after the chord is complete; key events, not frames, so slow devices still get it
    this.down = new Set(); // chord keys held right now (tracked here: Input clears its keys on blur and while locked)
    this.corners = false;  // both top corners touched right now
    this.objButtons = new Map();
    this.build();
    addEventListener('keydown', (e) => {
      // Esc closes the menu. Input (whose listener was added first) ignores every key but the chord while it's
      // open, so Esc doesn't also reach the pause toggle.
      if (this.isOpen && e.code === 'Escape') { e.preventDefault(); this.close(); }
      // Auto-repeat is ignored, so after the chord toggles the menu you have to let go before it can again.
      if (CHORD_KEYS.has(e.code) && !e.repeat) { this.down.add(e.code); this.arm(); }
    });
    addEventListener('keyup', (e) => { if (CHORD_KEYS.has(e.code)) { this.down.delete(e.code); this.disarm(); } });
    // Touches are recounted from e.touches on every event, so a finger sliding out of its corner cancels too.
    // Passive and on window: Input's canvas and button handlers still get every touch, and it works over the menu.
    const touch = (e) => { this.corners = cornersHeld(e.touches); if (this.corners) this.arm(); else this.disarm(); };
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) addEventListener(type, touch, { passive: true });
    addEventListener('blur', () => { this.down.clear(); this.corners = false; this.disarm(); });
  }

  chordHeld() { return this.corners || (ONE.some((c) => this.down.has(c)) && ZERO.some((c) => this.down.has(c))); }

  arm() {
    if (this.timer || !this.G.started || !this.chordHeld()) return;
    this.since = performance.now();
    this.timer = setTimeout(() => {
      this.timer = null;
      this.since = null;
      this.hint.classList.add('hidden');
      if (this.isOpen) this.close(); else this.open();
    }, HOLD_MS);
  }

  disarm() {
    if (this.chordHeld()) return;
    clearTimeout(this.timer);
    this.timer = null;
    this.since = null;
    this.hint.classList.add('hidden');
  }

  // ---------- DOM ----------

  build() {
    const G = this.G;
    this.hint = el('div', 'hidden');
    this.hint.id = 'dev-hint';
    this.hintText = el('div');
    const track = el('div', 'track');
    this.hintFill = el('div');
    track.append(this.hintFill);
    this.hint.append(this.hintText, track);

    this.root = el('div', 'overlay hidden');
    this.root.id = 'devmenu';
    const card = el('div', 'card');
    const head = el('div', 'dev-head');
    const close = el('button', 'dev-close', '✕');
    close.title = 'Close (Esc)';
    close.addEventListener('click', () => this.close());
    head.append(el('h1', null, '🛠️ Developer menu'), close);
    card.append(head);

    const section = (title) => {
      const grid = el('div', 'dev-grid');
      card.append(el('h2', null, title), grid);
      return grid;
    };
    const button = (grid, label, fn, title) => {
      const b = el('button', null, label);
      if (title) b.title = title;
      b.addEventListener('click', () => fn(b));
      grid.append(b);
      return b;
    };

    const zones = section('Zones');
    ZONES.forEach((z, i) => { button(zones, `${i + 1}. ${z.name}`, () => this.enterZone(i), z.blurb).dataset.zone = i; });

    const bosses = section('Bosses');
    const opts = el('div', 'dev-opts');
    const modLabel = el('label', null, 'Modifier ');
    this.mod = el('select');
    this.mod.append(el('option', null, 'none'));
    this.mod.options[0].value = '';
    for (const [id, m] of Object.entries(BOSS_MODS)) { const o = el('option', null, m.prefix); o.value = id; this.mod.append(o); }
    modLabel.append(this.mod);
    const duoLabel = el('label');
    this.duo = el('input');
    this.duo.type = 'checkbox';
    duoLabel.append(this.duo, document.createTextNode(' Twins'));
    opts.append(modLabel, duoLabel);
    bosses.before(opts);
    for (const [kind, def] of Object.entries(BOSSES)) button(bosses, def.short, () => this.startBoss(kind), def.desc).dataset.boss = kind;
    // The world boss: its own zone, its own fight (no modifiers, no twins).
    button(bosses, 'Grumbleglobe', () => this.startSiege(), 'Jump to its zone and start the planet fight').dataset.boss = 'grumbleglobe';
    // Final forms (finalform.js): every boss up drops just under a quarter hull, so it transforms on its next update.
    button(bosses, '🔥 Final form now', () => {
      const up = G.enemies.list.filter((e) => e.boss && !e.dead && !e.planet && !e.final);
      for (const e of up) e.hp = Math.min(e.hp, e.maxHp * FINAL.at * 0.96);
      G.ui.notify(up.length ? 'Final form coming up. Close the menu to watch.' : 'No boss up to transform. Start one first.', up.length ? 'info' : 'warn', 3, 2);
    }, 'Every boss up drops under a quarter hull and transforms into its final form').dataset.final = '1';
    // The Sour Kestrels (aces.js): their next visit now, behind you, without waiting for three new lands.
    button(bosses, '🛩️ Ace squadron now', () => {
      G.aces.start();
      G.ui.notify(`The Sour Kestrels, visit ${G.aces.visit}, are behind you. Close the menu.`, 'info', 3, 2);
    }, 'The three enemy aces arrive now (their next visit, a little tougher each time)').dataset.aces = '1';
    // The Boss Book and Boss Rush unlock from the bosses beaten (achievements.js): fill or empty it for testing.
    const book = (kinds, text) => {
      G.achievements.state.set.bosses = kinds;
      G.achievements.save();
      G.achievements.check(true);
      G.bossbook.refresh(); G.rush.refresh(); G.achievements.refresh();
      G.ui.notify(text, 'info', 3, 2);
    };
    button(bosses, '📖 Book: first 10 beaten', () => book(Object.keys(BOSSES).slice(0, 10), 'Boss Book: 10 pages filled. Boss Rush Sprint unlocked.'), 'Marks the first 10 bosses beaten (unlocks Sprint)');
    button(bosses, '📖 Book: all beaten', () => book(Object.keys(BOSSES), 'Boss Book: every page filled.'), 'Marks every boss beaten (unlocks Marathon, top rush pay)');
    button(bosses, '📖 Forget the Boss Book', () => book([], 'Boss Book emptied. Go beat them again.'), 'Bosses beaten forgotten (trophies won stay won)');

    // The story campaign (campaign.js): wake a chapter's boss, open every built chapter, or forget the stars.
    const camp = section('Campaign');
    const campSave = (stars, text) => { G.campaign.save.stars = stars; try { localStorage.setItem('landed-campaign', JSON.stringify(G.campaign.save)); } catch { /* not kept */ } G.campaign.refresh(); G.ui.notify(text, 'info', 3, 2); };
    button(camp, '💀 Wake the boss', () => { if (G.campaign.on && G.campaign.phase === 'paint') { G.campaign.addPaint(G.campaign.goal); G.campaign.done = 4; G.campaign.wake(); } else G.ui.notify('Not painting a campaign chapter.', 'warn', 3, 2); }, 'Mid chapter: full meter, objectives done, the land\'s boss wakes up');
    button(camp, '📄 Page flip', () => { this.close(); G.pageflip.play(); }, 'Turns the screen over like a sketchbook page, as between campaign lands').dataset.pageflip = '1';
    // Eraser gremlins (gremlins.js): a pack right ahead, on a patch painted for them.
    button(camp, '✏️ Eraser gremlins', () => { const C = G.campaign; if (C.on && C.phase === 'paint' && !C.chapter.siege) { C.gremlins.spawnPack(true); this.close(); } else G.ui.notify('Not painting a campaign chapter.', 'warn', 3, 2); }, 'Mid chapter: a pack of eraser gremlins pops up 220 m ahead, scrubbing a freshly painted patch');
    button(camp, '📖 Open all chapters', () => campSave(Object.fromEntries(G.campaign.chapters.slice(0, -1).map((c) => [c.id, 1])), `Chapters 1 to ${G.campaign.chapters.length - 1} marked cleared (1 star each).`), 'Marks every chapter but the last cleared with 1 star, so all of them open');
    button(camp, '🌈 Play the ending', () => {
      const c = G.campaign;
      if (!c.on || !c.finale || c.phase === 'credits') { G.ui.notify('Fly chapter 8 first (Open all chapters, then pick it on the map).', 'warn', 3, 2); return; }
      this.clearObjective();
      Object.assign(c, { won: true, crashes: G.stats.crashes });
      c.credits();
    }, 'Mid chapter 8: skips the planet and plays the flight home, the credits and THE END');
    button(camp, '📖 Forget the campaign', () => { G.campaign.save.finished = false; G.campaign.save.played = {}; campSave({}, 'Campaign stars and the ending forgotten.'); G.hangar?.refresh?.(); }, 'Back to chapter 1 only (and the Rainbow Restorer paint locked again)');

    // The land enemies with move sets of their own (foes.js): one (or its pack) 140 m ahead of you, in any land.
    const foes = section('New enemies');
    for (const [type, def] of Object.entries(FOES)) button(foes, `${FOE_STICKERS[type]?.[0] || ''} ${def.name}`, () => this.spawnFoe(type), `${def.name}, 140 m ahead (it lives in ${def.lands.join(', ')})`).dataset.foe = type;

    const objectives = section('Objectives');
    for (const type of OBJECTIVE_TYPES) {
      const b = button(objectives, type, () => this.startObjective(type));
      b.dataset.objective = type;
      this.objButtons.set(type, b);
    }

    const powerups = section('Power-ups');
    for (const [id, p] of Object.entries(POWERUPS)) button(powerups, `${p.icon} ${p.name}`, () => G.powerups.activate(id), p.text);

    // Hangar upgrades (hangar.js UPGRADES): fit Lock-on Missiles or Engine Cut-off for free, take them off, or reload a missile now.
    const upg = section('Upgrades');
    this.missileBtn = button(upg, '', () => { G.hangar.devUpgrade('missiles', !G.hangar.hasUpgrade('missiles')); this.refresh(); }, 'Fitted free here; taking it off gives back any coins spent');
    button(upg, '🚀 Reload missile now', () => { G.missiles.charge = 1; });
    this.engineBtn = button(upg, '', () => { G.hangar.devUpgrade('engine', !G.hangar.hasUpgrade('engine')); this.refresh(); }, 'Fitted free here; taking it off gives back any coins spent');
    // The Boost line: each press fits the next step free (Bigger Tank, Quick Refill, Afterburner); after the third, all off.
    this.boostBtn = button(upg, '', () => {
      const next = BOOST_LINE.find((id) => !G.hangar.hasUpgrade(id));
      if (next) G.hangar.devUpgrade(next, true); else G.hangar.devUpgrade(BOOST_LINE[0], false);
      this.refresh();
    }, 'Fits the next boost step free; after the third, takes all three off (coins spent come back)');

    // Visible damage (damage.js): set the hull to each stage's level to see its smoke and sputter. Mending waits a minute.
    const hull = section('Hull damage');
    for (const [label, f, tip] of [['❤️ Full hull', 1, 'No smoke'], ['💨 Light (65%)', 0.65, 'Thin grey smoke'], ['🌫 Heavy (35%)', 0.35, 'Thick smoke, a sputter now and then'], ['🔥 Critical (12%)', 0.12, 'Black smoke, flames, frequent sputters']]) {
      button(hull, label, () => this.setHull(f), `${tip}. The hull holds there for a minute before mending`);
    }

    // Secret portals (portals.js): open one straight ahead, or jump into the Prism Vault at once.
    const portal = section('Secret portal');
    button(portal, '🌀 Open a portal ahead', () => { const p = G.player; G.portals.open(p.pos.clone().addScaledVector(p.forward, 150)); this.close(); }, 'A portal 150 m ahead, facing you. Uses this flight\'s portal');
    button(portal, '💎 Prism Vault now', () => { this.close(); G.portals.enter(); }, 'Straight into the bonus course (this flight\'s current trial)');
    TRIALS.forEach((T, i) => button(portal, `💎 ${T.name} (${T.coin} coins)`, () => { this.close(); G.portals.enter(T); }, `Straight into secret portal ${i + 1}'s trial`));

    // Switch gates (switchgates.js): raise one ahead now (wherever the ground is), or flip its switch.
    const sg = section('Switch gate');
    button(sg, '🗝️ Switch gate ahead', () => { G.zones.gates.drop(); G.zones.gates.place(600); this.close(); }, 'A sealed gate 600 m ahead, facing you (any ground, even steep)');
    button(sg, '🔓 Open it', () => { const c = G.zones.gates.gate; if (c) G.zones.gates.flip(c); this.close(); }, 'As if you shot its switch');

    // Lost baby planes (babies.js): one sitting just ahead, or one already following you with its nest close by.
    const bb = section('Lost baby plane');
    button(bb, '🐣 Baby plane nearby', () => { G.zones.babies.hide(120, 25); this.close(); }, 'A lost baby plane 120 m ahead, a little to the right: fly close to pick it up');
    button(bb, '🏠 Baby + nest ahead', () => { const B = G.zones.babies; B.join(B.hide(5, 0), 450); this.close(); }, 'A baby already following you, its nest 450 m ahead');

    const cheats = section('Cheats & tools');
    this.godBtn = button(cheats, '', () => this.toggleGod(), 'No damage, no crashing');
    this.relaxBtn = button(cheats, '', () => { G.setRelax(!G.relax); this.refresh(); });
    button(cheats, 'Complete objective', () => this.completeObjective());
    button(cheats, '🎓 Flight School', () => { this.clearObjective(); G.objectives.startLesson(); this.close(); }, 'Replay the first-flight lesson');
    button(cheats, 'Level up', () => this.levelUp(), 'Same as a real promotion: a perk and +50 hull');
    button(cheats, 'Lose a life', () => this.loseLife(), 'Crash on the spot (costs a life even in god mode)');
    button(cheats, 'Clear enemies', () => this.clearEnemies());
    button(cheats, '🌪 Twister ahead', () => this.twister(), 'Jumps to the Dune Sea if needed, then a full-grown twister spins up just ahead');
    button(cheats, "📮 Show this land's postcard", () => { this.close(); G.postcards.preview(); }, 'Slides the card in; saves nothing');
    button(cheats, 'Forget postcards', () => { G.postcards.reset(); G.ui.notify('Postcards forgotten. Go collect them again.', 'info', 3, 2); });
    button(cheats, '🗺️ Fill the world map', () => { G.worldmap.fillAll(); G.ui.notify('Every land on the world map is drawn in.', 'info', 3, 2); }, 'Marks every land flown once, to look at the whole map');
    button(cheats, '🌟 Fill the sticker book', () => { G.stickers.fillAll(); G.ui.notify('One of every enemy beaten: the sticker book is full.', 'info', 3, 2); }, 'Marks one of every kind of enemy beaten, to look at the whole book');
    button(cheats, 'Forget the sticker book', () => { G.stickers.reset(); G.ui.notify('Sticker book wiped. Every page is a gap again.', 'info', 3, 2); });
    button(cheats, 'Forget the world map', () => { G.worldmap.reset(); G.ui.notify('World map wiped. A blank page again.', 'info', 3, 2); });

    // Each secret's effect, recorded as found like the real trigger would.
    const secrets = section('Secrets');
    for (const s of SECRETS) button(secrets, `🥚 ${s.name}`, () => { this.close(); G.secrets.trigger(s.id); }, s.hint).dataset.secret = s.id;
    button(secrets, 'Forget found secrets', () => { G.secrets.reset(); G.ui.notify('Secrets forgotten. Go find them again.', 'info', 3, 2); });

    // Hidden finds (finds.js): drop one in a real hiding spot ahead, or right in front of the nose.
    const finds = section('Hidden finds');
    button(finds, '🪙 Hide a coin ahead', () => { this.close(); G.finds.drop('coin'); }, 'Low over the ground, behind a peak or up high, off your line');
    button(finds, '📜 Hide a lore note ahead', () => { this.close(); G.finds.drop('note'); }, 'A paper plane with an unread note (a coin once all are read)');
    button(finds, '🪙 Coin in front of me', () => { this.close(); G.finds.drop('coin', G.player.pos.clone().addScaledVector(G.player.forward, 90), 'here'); });
    button(finds, '📜 Note in front of me', () => { this.close(); G.finds.drop('note', G.player.pos.clone().addScaledVector(G.player.forward, 90), 'here'); });
    button(finds, 'Forget lore and coins', () => { G.finds.reset(); G.ui.notify('Lore and coins forgotten. Go find them again.', 'info', 3, 2); });

    // Run mutators (mutators.js): switch one on or off in this flight right away (no coins), and unlock or forget them.
    const muts = section('Mutators');
    this.mutButtons = Object.entries(MUTATORS).map(([id, m]) => {
      const b = button(muts, '', () => { G.mutators.devToggle(id); this.refresh(); }, `${m.desc} (this flight, free; also picked for the next)`);
      b.dataset.mut = id;
      return [id, b];
    });
    button(muts, '🔓 Unlock all mutators', () => { G.mutators.devUnlock(true); G.ui.notify('Every mutator unlocked, no coins spent.', 'info', 3, 2); this.refresh(); });
    button(muts, 'Forget bought mutators', () => { G.mutators.devUnlock(false); G.ui.notify('Mutators locked again and coins back in the Hangar.', 'info', 3, 2); this.refresh(); });

    this.root.append(card);
    document.body.append(this.hint, this.root);
  }

  // Labels and enabled states that depend on the game right now.
  refresh() {
    const G = this.G;
    this.godBtn.textContent = `😇 God mode: ${G.player.god ? 'ON' : 'off'}`;
    this.godBtn.classList.toggle('on', G.player.god);
    this.missileBtn.textContent = `🚀 Lock-on Missiles: ${G.hangar.hasUpgrade('missiles') ? 'FITTED' : 'off'}`;
    this.missileBtn.classList.toggle('on', G.hangar.hasUpgrade('missiles'));
    this.engineBtn.textContent = `🔑 Engine Cut-off: ${G.hangar.hasUpgrade('engine') ? 'FITTED' : 'off'}`;
    this.engineBtn.classList.toggle('on', G.hangar.hasUpgrade('engine'));
    const steps = BOOST_LINE.filter((id) => G.hangar.hasUpgrade(id)).length;
    this.boostBtn.textContent = `⛽ Boost upgrades: ${steps} of 3`;
    this.boostBtn.classList.toggle('on', steps > 0);
    this.relaxBtn.textContent = `☁️ Relax Mode: ${G.relax ? 'ON' : 'off'}`;
    this.relaxBtn.classList.toggle('on', G.relax);
    for (const [id, b] of this.mutButtons || []) {
      const on = G.mutators.has(id), m = MUTATORS[id];
      b.textContent = `${m.icon} ${m.name}: ${on ? 'ON' : 'off'}`;
      b.classList.toggle('on', on);
    }
    for (const [type, b] of this.objButtons) {
      const ok = G.zones.allowsObjective(type);
      b.disabled = !ok;
      b.title = ok ? '' : `${G.zones.current.name} doesn't offer this objective`;
    }
  }

  // ---------- open / close ----------

  // Called every frame (paused or not). Real time, so a slow frame rate can't stretch the hold.
  // Per frame: only the hint pill. Opening and closing run on the timer from arm().
  update() {
    if (this.since === null) return;
    const t = Math.min(HOLD_MS, Math.max(0, performance.now() - this.since));
    this.hint.classList.remove('hidden');
    this.hintText.textContent = `${this.isOpen ? 'Closing' : 'Developer menu'}… ${Math.ceil((HOLD_MS - t) / 1000)}s`;
    this.hintFill.style.width = `${(t / HOLD_MS) * 100}%`;
  }

  open() {
    const G = this.G;
    if (this.isOpen || !G.started || G.photo?.active) return; // photo mode holds the keyboard
    this.isOpen = true;
    G.paused = true;
    G.input.lock = CHORD_KEYS;
    G.audio.setEngine(0, false);
    G.audio.music?.duck(true);
    this.refresh();
    this.root.classList.remove('hidden');
  }

  close() {
    const G = this.G;
    if (!this.isOpen) return;
    this.isOpen = false;
    this.root.classList.add('hidden');
    G.input.lock = null;
    document.activeElement?.blur(); // Space must shoot, not click the last menu button again
    // Back to whatever the pause card says: if the menu was opened over the Pause card, stay paused.
    G.paused = G.gameOver || !document.getElementById('pause').classList.contains('hidden'); // the Game Over card too
    if (!G.paused) G.audio.music?.duck(false);
  }

  // ---------- actions ----------

  enterZone(i) {
    if (ZONES[i].siege) { this.clearObjective(); this.G.objectives.cooldown = 4; } // its world boss comes first, as on arrival
    this.G.zones.enter(i);
    this.G.zones.sinceZone = 0; // a full zone's worth of objectives before the journey moves on
    this.close();
  }

  twister() {
    const G = this.G, dune = ZONES.findIndex((z) => z.twisters);
    if (!G.zones.current.twisters && dune >= 0) this.enterZone(dune);
    while (G.zones.twisters.list.length) G.zones.twisters.drop(0);
    G.zones.twisters.summon();
    this.close();
  }

  // The current objective makes way; relax mode would only suspend the new one, so it ends too.
  clearObjective() {
    const G = this.G;
    if (G.relax) G.setRelax(false);
    if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; }
    G.objectives.dropHeld();
  }

  startBoss(kind) {
    const G = this.G, def = BOSSES[kind];
    this.clearObjective();
    const duo = this.duo.checked && !def.ground; // the fort never comes as twins
    const spot = def.swim ? this.toLava(def) : def.sea ? this.toOpenSea() : null;
    const obj = G.objectives.makeBoss(kind, { mod: this.mod.value || null, duo, spot });
    G.objectives.start(obj, 'boss');
    if (obj.boss !== kind) G.ui.notify(`No room for ${def.short} here (it needs ${def.swim ? 'a lava sea' : def.sea ? 'open sea' : 'flat land'}), so ${BOSSES[obj.boss].short} came instead.`, 'warn', 4, 2);
    else if (this.duo.checked && !duo) G.ui.notify(`${def.short} doesn't do twins. Just the one.`, 'info', 3, 2);
    this.close();
  }

  // The carrier needs open sea: find some round you (or, with none in this zone, fly to the Tropical Archipelago and
  // look there), and put you 600 m off it, facing it. Returns where it goes, or null (then King Drone stands in).
  toOpenSea() {
    const G = this.G, p = G.player;
    let spot = G.zones.current.noGround ? null : findOpenSea(G);
    if (!spot) {
      const i = ZONES.findIndex((z) => z.name === 'Tropical Archipelago');
      if (i >= 0 && i !== G.zones.index) { G.zones.enter(i); G.zones.sinceZone = 0; spot = findOpenSea(G); }
    }
    if (!spot) return null;
    const dx = spot.x - p.pos.x, dz = spot.z - p.pos.z, d = Math.hypot(dx, dz), back = Math.max(0, d - 600);
    p.spawn(p.pos.x + (dx / d) * back, p.pos.z + (dz / d) * back, Math.atan2(-dx / d, -dz / d));
    return spot;
  }

  // Magmadora lives in her own land's lava: go there (Volcano Land), find a lava sea round you, and put you 300 m off it,
  // facing it. Returns where she waits (under the lava), or null (then King Drone stands in).
  toLava(def) {
    const G = this.G, p = G.player, i = ZONES.findIndex((z) => def.lands.includes(z.name));
    if (i >= 0 && i !== G.zones.index) { G.zones.enter(i); G.zones.sinceZone = 0; }
    const spot = findOpenSea(G, 6000, SERPENT.clear);
    if (!spot) return null;
    const dx = spot.x - p.pos.x, dz = spot.z - p.pos.z, d = Math.hypot(dx, dz), back = Math.max(0, d - 300);
    p.spawn(p.pos.x + (dx / d) * back, p.pos.z + (dz / d) * back, Math.atan2(-dx / d, -dz / d));
    return spot.setY(spot.y - 30);
  }

  startSiege() {
    const G = this.G, i = ZONES.findIndex((z) => z.siege);
    this.clearObjective();
    if (G.zones.index !== i) { G.zones.enter(i); G.zones.sinceZone = 0; }
    G.objectives.startSiege();
    if (this.mod.value || this.duo.checked) G.ui.notify('Grumbleglobe doesn\'t do modifiers or twins. It\'s a planet.', 'info', 3, 2);
    this.close();
  }

  startObjective(type) {
    const G = this.G;
    if (!G.zones.allowsObjective(type)) return;
    this.clearObjective();
    G.objectives.startType(type);
    this.close();
  }

  toggleGod() {
    const p = this.G.player;
    p.god = !p.god;
    this.G.ui.notify(p.god ? '😇 God mode on. Nothing can touch you.' : 'God mode off. Mortal again.', 'info', 3, 2);
    this.refresh();
  }

  completeObjective() {
    const G = this.G;
    if (!G.objectives.current) { G.ui.notify('No objective to complete right now.', 'info', 3, 2); return; }
    G.objectives.complete(false);
  }

  levelUp() {
    const G = this.G;
    G.score = Math.max(G.score, xpForLevel(G.progress.level + 1));
    G.progress.update(0);
  }

  // The hull at fraction `f` of its max, held there for a minute (the usual mending waits that long), to see a
  // damage stage (damage.js). Works in god mode too, which only stops new hits.
  setHull(f) {
    const p = this.G.player;
    this.close(); // so you see it straight away
    if (p.dead) return;
    p.health = Math.max(1, p.maxHealth * f);
    p.sinceHit = f < 1 ? -60 : 99;
    this.G.ui.notify(f < 1 ? `Hull set to ${Math.round(f * 100)}%. It holds for a minute, then mends as usual.` : 'Hull patched to full.', 'info', 3, 2);
  }

  // A crash right here, as if for real: costs a life (the last one ends the run), even with god mode on.
  loseLife() {
    const p = this.G.player;
    this.close();
    if (p.dead) return;
    const god = p.god;
    p.god = false;
    p.crash('ground');
    p.god = god;
  }

  // Everything hostile goes, except what an objective needs (bosses, hunt targets...).
  // One of the foes.js kinds (its whole pack for Dust Bunnies) 140 m ahead, at your height (a Pogo Cactus on the ground).
  spawnFoe(type) {
    const G = this.G, E = G.enemies, p = G.player, def = FOES[type];
    if (!G.started || p.dead) { G.ui.notify('Take off first.', 'warn', 2, 2); return; }
    const f = p.forward.clone().setY(0);
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    const at = p.pos.clone().addScaledVector(f, 140);
    const g = Math.max(G.terrain.surfaceHeight(at.x, at.z), G.world.underwater ? -Infinity : G.world.seaLevel);
    at.y = def.vent ? g : Math.max(p.pos.y, g + 30);
    const n = FOE_SWARMS[type] || 1;
    for (let k = 0; k < n; k++) E.spawn(type, at.clone().add(f.clone().set(-f.z, 0, f.x).multiplyScalar((k - (n - 1) / 2) * 12)));
    this.close();
    G.ui.notify(`${def.name} ahead.`, 'info', 2, 2);
  }

  clearEnemies() {
    const G = this.G, E = G.enemies;
    E.list.filter((e) => !e.quest).forEach((e) => E.removeEnemy(e));
    for (const s of E.shots) G.scene.remove(s.mesh);
    E.shots.length = 0;
    G.ui.notify('Sky swept clean.', 'info', 2, 2);
  }
}
