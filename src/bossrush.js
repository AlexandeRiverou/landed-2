// Boss Rush (the title card's 💀 BOSS RUSH row, or the Game Over card's mode button during a rush): the bosses back to
// back, against the clock. SPRINT flies 10 (the two openers, then 8 more mixing sky, sea and land bosses), MARATHON
// every boss in BOSSES. The openers always come first, the rest are shuffled per run. Each land boss is fought in its own
// land and the sea bosses on open sea: during the breather between fights the game flies you there (the zone change
// and its fog hide the jump). No objectives, no zone progression and no regular enemies in a rush; the bosses bring
// their own company. The clock only runs while a boss is up; the best time per length is saved locally.
// Grumbleglobe (planetboss.js) isn't in it yet.
import { BOSSES } from './enemies.js';
import { ZONES } from './zones.js';
import { bossSpot, findOpenSea } from './objectives.js';
import { SERPENT } from './bossmoves.js';

const STORE_KEY = 'landed-bossrush';
const OPENERS = ['kingDrone', 'gooseQueen'];
// breather: s between fights (clock stopped); jump: s into it the zone changes (the next boss comes `breather - jump` s
// after); levelCap: the boss level (HP +20 a level) climbs one per fight up to this; retry: s between tries at a spot,
// reroll: s of failed tries before the land is rolled afresh; finish: s the last BOSS DEFEATED banner shows before the card.
export const RUSH = { breather: 6, jump: 2.5, levelCap: 6, retry: 0.5, reroll: 8, finish: 3.5 };
export const RUSH_LENGTHS = { sprint: { label: 'Sprint', count: 10 }, marathon: { label: 'Marathon', count: Object.keys(BOSSES).length } };

const shuffle = (list) => {
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
};
const isSea = (k) => !!(BOSSES[k].sea || BOSSES[k].swim);
const isLand = (k) => !!BOSSES[k].lands;
// m:ss
export const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// The run's bosses: the openers, then the rest shuffled. A sprint takes one sea boss, three land bosses and four more.
export function lineup(length) {
  const rest = shuffle(Object.keys(BOSSES).filter((k) => !OPENERS.includes(k)));
  if (length !== 'sprint') return [...OPENERS, ...rest];
  const n = RUSH_LENGTHS.sprint.count - OPENERS.length, take = [];
  const grab = (fits, max) => { for (const k of rest) if (take.length < n && max > 0 && !take.includes(k) && fits(k)) { take.push(k); max--; } };
  grab(isSea, 1);
  grab((k) => isLand(k) && !isSea(k), 3);
  grab(() => true, n);
  return [...OPENERS, ...shuffle(take)];
}

export class BossRush {
  constructor(G) {
    this.G = G;
    this.on = false;
    this.records = load(); // { sprint: { best, runs }, marathon: { best, runs } }
    this.el = { badge: document.getElementById('rush-badge'), best: document.getElementById('rush-best') };
    this.badgeT = 0;
    this.refresh();
  }

  // A fresh rush of `length` (called after the run reset: lives, score and zone are fresh).
  begin(length = 'sprint') {
    this.on = true;
    this.length = RUSH_LENGTHS[length] ? length : 'sprint';
    this.list = lineup(this.length);
    this.index = 0;     // the boss being fought (or next up)
    this.clock = 0;     // fight time so far (s)
    this.split = 0;     // this fight's time
    this.splits = [];
    this.won = false;
    this.phase = 'breather'; // 'breather' | 'fight' | 'done'
    this.wait = 0;      // s since the breather began
    this.finishT = 0;
    this.newBest = false;
    this.recorded = false;
    this.G.objectives.cooldown = RUSH.breather - RUSH.jump; // the first boss: a short breath after take-off
    this.wait = RUSH.jump;
    this.plan();
    this.prepare();
    this.badge(true);
  }

  end() { this.on = false; this.badge(true); }

  get total() { return this.list.length; }
  get kind() { return this.list[this.index]; }

  // Where the next boss is fought: its own land (staying put if you're already in one), open sea for the carrier
  // (the Tropical Archipelago if there's none round you), dry land for the fort, anywhere for the sky bosses.
  plan() {
    const G = this.G, def = BOSSES[this.kind], here = G.zones.current;
    const named = (names) => ZONES.map((z, i) => i).filter((i) => names.includes(ZONES[i].name) && !ZONES[i].siege);
    let zone = G.zones.index;
    if (def.lands) { const own = named(def.lands); if (own.length && !own.includes(zone)) zone = own[Math.floor(Math.random() * own.length)]; }
    // (Not Volcano Land: its sea is lava, and a carrier doesn't float on lava.)
    else if (def.sea && (here.noGround || here.name === 'Volcano Land' || !findOpenSea(G))) zone = named(['Tropical Archipelago'])[0] ?? zone;
    else if (def.ground && (here.noGround || here.siege)) zone = 0;
    else if (here.siege) zone = 0; // never the world boss's land: its own fight would start
    this.next = { kind: this.kind, zone, spot: null, tries: 0, prepared: false };
  }

  // The jump: into the boss's land, and for the sea bosses straight to a spot facing open water (as the developer menu).
  prepare() {
    const G = this.G, n = this.next, def = BOSSES[n.kind];
    if (n.zone !== G.zones.index) { G.zones.enter(n.zone); G.zones.sinceZone = 0; }
    n.prepared = true;
    if (!def.sea && !def.swim) return;
    const spot = findOpenSea(G, 6000, def.swim ? SERPENT.clear : undefined);
    if (!spot) return;
    const p = G.player, dx = spot.x - p.pos.x, dz = spot.z - p.pos.z, d = Math.max(1, Math.hypot(dx, dz)), back = Math.max(0, d - (def.swim ? 300 : 600));
    p.spawn(p.pos.x + (dx / d) * back, p.pos.z + (dz / d) * back, Math.atan2(-dx / d, -dz / d));
    n.spot = def.swim ? spot.setY(spot.y - 30) : spot; // Magmadora waits under the lava
  }

  // Objectives.update, every frame of a rush.
  update(dt) {
    const G = this.G;
    if (this.phase === 'fight') { this.clock += dt; this.split += dt; }
    else if (this.phase === 'breather') {
      this.wait += dt;
      if (!this.next.prepared && this.wait >= RUSH.jump && !G.player.dead) this.prepare(); // not mid-respawn: the jump moves you
    } else if (this.phase === 'done' && !G.gameOver) {
      this.finishT -= dt;
      if (this.finishT <= 0) { this.won = true; G.endRun(); }
    }
    this.badgeT -= dt;
    if (this.badgeT <= 0) this.badge();
  }

  // Objectives.next, once the breather is over: the next boss, as soon as there's a place for it. It never falls back
  // to another boss: no place yet means another try in a moment, and after a while a fresh roll of its land.
  start() {
    const G = this.G, o = G.objectives, n = this.next;
    if (this.phase !== 'breather' || !n) return;
    if (!n.prepared) this.prepare();
    const def = BOSSES[n.kind];
    let spot = n.spot;
    if (!spot && !def.sea && !def.swim) spot = bossSpot(G, def);
    if (!spot) {
      n.tries++;
      o.cooldown = RUSH.retry;
      if (n.tries * RUSH.retry >= RUSH.reroll) { // nowhere here: another of its lands if it has one, else a fresh landscape
        n.tries = 0;
        const own = def.lands ? ZONES.map((z, i) => i).filter((i) => def.lands.includes(ZONES[i].name) && !ZONES[i].siege && i !== n.zone) : [];
        if (own.length) n.zone = own[Math.floor(Math.random() * own.length)];
        G.zones.enter(n.zone); G.zones.sinceZone = 0;
        n.prepared = false;
        o.cooldown = RUSH.breather - RUSH.jump;
        this.wait = RUSH.jump - 0.01;
      }
      return;
    }
    o.bossLevel = Math.min(this.index, RUSH.levelCap);
    const obj = o.makeBoss(n.kind, { mod: null, duo: false, spot });
    o.start(obj, 'boss');
    this.phase = 'fight';
    this.split = 0;
    this.next = null;
  }

  // Objectives.complete, when a rush boss goes down (after it's gone): its split, the breather, and what comes next.
  // Returns the BOSS DEFEATED banner's lines.
  cleared() {
    const G = this.G;
    this.splits.push(this.split);
    const lines = [`💀 Boss ${this.index + 1}/${this.total} down in ${fmtTime(this.split)} · ${fmtTime(this.clock)} total`];
    G.enemies.clearAll(); // its minions and leftover shots go with it: a real breather
    G.audio.success();
    this.index++;
    if (this.index >= this.total) {
      this.phase = 'done';
      this.finishT = RUSH.finish;
      lines.push(`BOSS RUSH CLEAR in ${fmtTime(this.clock)}!`);
      return lines;
    }
    this.phase = 'breather';
    this.wait = 0;
    G.objectives.cooldown = RUSH.breather;
    this.plan();
    lines.push(`Next: ${BOSSES[this.kind].short}${this.next.zone !== G.zones.index ? ` in ${ZONES[this.next.zone].name}` : ''}`);
    return lines;
  }

  // The run is over (main.js endRun): a cleared rush may set a new best. Lines for the Game Over card.
  record() {
    if (!this.recorded) {
      this.recorded = true;
      const r = (this.records[this.length] ??= { best: 0, runs: 0 });
      r.runs++;
      if (this.won && (!r.best || this.clock < r.best)) { r.best = Math.round(this.clock * 10) / 10; this.newBest = true; }
      save(this.records);
      this.refresh();
    }
    const r = this.records[this.length], L = RUSH_LENGTHS[this.length].label;
    return {
      title: this.won ? 'Boss Rush Clear!' : 'Game Over',
      line: `💀 Boss Rush ${L}: ${this.won ? `all ${this.total} bosses in ${fmtTime(this.clock)}` : `reached boss ${Math.min(this.index + 1, this.total)}/${this.total} · ${fmtTime(this.clock)}`}`,
      best: this.newBest ? `🏆 New best ${L} time: ${fmtTime(this.clock)}!` : r.best ? `Best ${L} time: ${fmtTime(r.best)}` : `No ${L} cleared yet`,
    };
  }

  // The title card's best times, and the HUD pill while a rush runs ("💀 Boss 3/10 · 4:12").
  refresh() {
    if (!this.el.best) return;
    const t = (k) => (this.records[k]?.best ? fmtTime(this.records[k].best) : '—');
    this.el.best.textContent = `Best: Sprint ${t('sprint')} · Marathon ${t('marathon')}`;
  }

  badge(now) {
    this.badgeT = 0.25;
    const b = this.el.badge;
    if (!b) return;
    b.classList.toggle('hidden', !this.on);
    if (this.on) b.textContent = `💀 Boss ${Math.min(this.index + 1, this.total)}/${this.total} · ${fmtTime(this.clock)}`;
    else if (now) b.textContent = '';
  }
}

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
    const out = {};
    for (const k of Object.keys(RUSH_LENGTHS)) {
      const r = d && d[k];
      if (r && Number.isFinite(r.best) && r.best >= 0 && r.best < 86400) out[k] = { best: r.best, runs: Number.isFinite(r.runs) ? r.runs : 0 };
    }
    return out;
  } catch { return {}; }
}

function save(records) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(records)); } catch { /* private mode: the times just aren't kept */ }
}
