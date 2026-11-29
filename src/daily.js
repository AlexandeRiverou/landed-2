// Daily Flight: one flight a day that is the same for everyone on the same calendar date. The date (the player's own
// local day) seeds where the flight starts (today's land, a different one every day of a 29-day cycle), every zone's
// landscape and sky, the order of objective types, the boss pacing and deck, the world mutations and the objective
// layouts. Enemies and power-ups stay random: they react to how you fly. Today's best score, the number of tries and a
// streak of days flown are saved locally, for the last 14 days. `record()` is the one place a result lands, so a Steam
// leaderboard can hook in there later (key = the date, score = the run's points).
//
// How the seeding works: `roll(name, fn)` runs `fn` with Math.random swapped for a generator seeded from the day and
// `name`, then puts Math.random back. Each call site names its own stream (`zone:6:1`, `pick:3`...), fresh on every
// call, so what happens in one place (a boss spot that needs a second try, an enemy roll) never shifts another.
// Outside a daily run `roll` just calls `fn`.
import { mulberry32 } from './noise.js';
import { ZONES } from './zones.js';
import { ZONE_PALETTES, PALETTES } from './world.js';

const STORE_KEY = 'landed-daily';
export const DAILY_KEEP_DAYS = 14;
const DAY_MS = 86400000;
// Today's land: any zone but a world boss's (it would open the flight with the planet fight).
export const DAILY_LANDS = ZONES.map((z, i) => i).filter((i) => !ZONES[i].siege);

// FNV-1a: a string to a 32-bit seed.
export function hashString(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

const pad = (n) => String(n).padStart(2, '0');
// The local calendar day as YYYY-MM-DD: everyone on the same date gets the same flight.
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayNumber = (key) => Math.round(Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10)) / DAY_MS);
const keyOfDay = (n) => new Date(n * DAY_MS).toISOString().slice(0, 10);
const validKey = (k) => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k);

// Today's land: the lands are shuffled once per 29-day cycle, and each day takes the next, so no land repeats within a
// cycle and every player on the same date starts in the same one.
export function landFor(key) {
  const day = dayNumber(key), n = DAILY_LANDS.length, cycle = Math.floor(day / n);
  const order = [...DAILY_LANDS], r = mulberry32(hashString(`landed-cycle-${cycle}`));
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  return order[((day % n) + n) % n];
}

export class Daily {
  constructor(G) {
    this.G = G;
    this.on = false;   // this run is a Daily Flight
    this.key = null;   // the date it's for (fixed at take-off: a flight that runs past midnight still counts for its day)
    this.seed = 0;
    this.days = load(); // { 'YYYY-MM-DD': { best, level, runs } }
    this.el = { pass: document.getElementById('daily'), badge: document.getElementById('daily-badge') };
    this.refresh();
    // The title card's countdown ticks while it shows.
    setInterval(() => { if (!G.started || G.gameOver) this.refresh(); }, 30000);
  }

  // ---------- seeding ----------

  begin(key = dayKey()) {
    this.on = true;
    this.key = key;
    this.seed = hashString(`landed-daily-${key}`);
    this.land = landFor(key);
    const d = (this.days[key] ??= { best: 0, level: 1, runs: 0 });
    this.bestBefore = d.best; // the record this try is out to beat
    d.runs++;
    this.save();
    this.badge();
  }

  end() { this.on = false; this.badge(); }

  // A fresh generator for this day and `name` (the same name always gives the same numbers on the same day).
  stream(name) { return mulberry32(hashString(`${this.seed}:${name}`)); }

  roll(name, fn) {
    if (!this.on) return fn();
    const main = Math.random;
    Math.random = this.stream(name);
    try { return fn(); } finally { Math.random = main; }
  }

  // ---------- results ----------

  // A run's points so far (autosaves) or at its end. Keeps the day's best and level; true when the best moved.
  record(score, level) {
    if (!this.on) return false;
    const d = (this.days[this.key] ??= { best: 0, level: 1, runs: 1 });
    const beat = score > d.best, up = level > d.level;
    if (beat) d.best = Math.floor(score);
    if (up) d.level = level;
    if (beat || up) this.save();
    return beat;
  }

  // The run beat the day's best from before it (a first try of the day just sets it).
  get newBest() { return this.on && this.bestBefore > 0 && this.best() > this.bestBefore; }

  today() { return this.days[dayKey()] || null; }
  best(key = this.key || dayKey()) { return this.days[key]?.best || 0; }

  // Days in a row with a Daily Flight flown, up to today (or up to yesterday, while today's isn't flown yet).
  streak(key = dayKey()) {
    let n = dayNumber(key), s = 0;
    if (!this.days[key]?.runs) n--;
    while (this.days[keyOfDay(n)]?.runs) { s++; n--; }
    return s;
  }

  save() {
    const today = dayKey(); // a day from the future (a clock that moved back) can't push today's out
    const keys = Object.keys(this.days).filter((k) => validKey(k) && k <= today).sort().slice(-DAILY_KEEP_DAYS);
    this.days = Object.fromEntries(keys.map((k) => [k, this.days[k]]));
    try { localStorage.setItem(STORE_KEY, JSON.stringify(this.days)); } catch { /* private mode: today's best is forgotten */ }
  }

  // ---------- the title card's boarding pass and the HUD pill ----------

  refresh() {
    const el = this.el.pass;
    if (!el) return;
    const key = dayKey(), z = ZONES[landFor(key)], d = this.days[key], streak = this.streak(key);
    const [c1, c2, c3] = landColours(z);
    el.style.setProperty('--dp-a', c1);
    el.style.setProperty('--dp-b', c2);
    el.style.setProperty('--dp-c', c3);
    const date = new Date();
    el.querySelector('.dp-day').textContent = date.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase();
    el.querySelector('.dp-num').textContent = date.getDate();
    el.querySelector('.dp-mon').textContent = date.toLocaleDateString('en-US', { month: 'short' }).toUpperCase();
    el.querySelector('.dp-land').textContent = z.name;
    el.querySelector('.dp-best').textContent = d?.runs ? `Today's best: ${d.best} pts · ${plural(d.runs, 'try', 'tries')}` : 'Not flown yet today';
    el.querySelector('.dp-streak').textContent = streak > 0 ? `🔥 ${plural(streak, 'day')} in a row` : '';
    const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1) - date;
    const h = Math.floor(next / 3600000), m = Math.floor((next % 3600000) / 60000);
    el.querySelector('.dp-next').textContent = `New flight in ${h}h ${pad(m)}m`;
    el.setAttribute('aria-label', `Daily Flight, ${date.toDateString()}, today's land ${z.name}. ${el.querySelector('.dp-best').textContent}`);
  }

  badge() {
    const b = this.el.badge;
    if (!b) return;
    b.classList.toggle('hidden', !this.on);
    if (!this.on) return;
    const d = new Date(+this.key.slice(0, 4), +this.key.slice(5, 7) - 1, +this.key.slice(8, 10));
    b.textContent = `📅 DAILY · ${d.getDate()} ${d.toLocaleDateString('en-US', { month: 'short' }).toUpperCase()}`;
  }

  // The Game Over card's lines for a daily run.
  summary() {
    const d = new Date(+this.key.slice(0, 4), +this.key.slice(5, 7) - 1, +this.key.slice(8, 10));
    const day = this.days[this.key];
    return {
      title: `📅 Daily Flight · ${d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' })}`,
      best: this.newBest ? '🏆 New best today!' : `Today's best: ${day?.best || 0} points · ${plural(day?.runs || 1, 'try', 'tries')}`,
    };
  }
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Three colours from the land's palette for the pass's tint (sky-ish band, ground, accent).
function landColours(z) {
  const name = z.world.palette, p = ZONE_PALETTES[name] || PALETTES.find((q) => q.name === name) || PALETTES[0];
  const pick = (k, f) => (typeof p[k] === 'string' ? p[k] : f);
  const bands = Array.isArray(p.bands) ? p.bands : [];
  return [bands[0] || pick('grass', '#8ac85a'), pick('water', '#3a8ab8'), bands[2] || pick('sand', '#e8d8a0')];
}

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (!s || typeof s !== 'object') return {};
    const out = {};
    for (const [k, v] of Object.entries(s)) {
      if (!validKey(k) || !v || typeof v !== 'object') continue;
      const num = (x, min) => (Number.isFinite(x) ? Math.max(min, Math.floor(x)) : min);
      out[k] = { best: num(v.best, 0), level: num(v.level, 1), runs: num(v.runs, 0) };
    }
    return out;
  } catch { return {}; /* storage unavailable */ }
}
