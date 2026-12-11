// Run recap: the Game Over card's tally of the flight just flown. Eight tiles (kills, bosses, best kill streak, near
// misses, butter landings, lands visited, coins, distance) pop in one after another and count up from 0, and any
// stat that beats your best run for it gets a gold BEST! badge. A tap on the tiles (or any key on the card) jumps
// straight to the final numbers; with reduced motion they show at once. The per-stat bests are saved locally.
//
// main.js calls resetRun() on every fresh run, update(dt) every frame of flight (before the frame's player events are
// cleared), objective() from objectives.js when one is done, and show() when the run ends.

export const RECAP_KEY = 'landed.recap.best';

// Timing (real seconds): each tile pops in STAGGER after the last, then counts up over COUNT.
export const RECAP = { stagger: 0.09, count: 0.9 };

// The tiles, in order. `get(r, G)` reads this run's value; `fmt` formats it (the count-up formats each step the same way).
export const STATS = [
  { id: 'kills', icon: '🎯', label: 'Kills', get: (r, G) => G.stats.kills },
  { id: 'bosses', icon: '👑', label: 'Bosses', get: (r) => r.bosses },
  { id: 'streak', icon: '🔥', label: 'Best streak', get: (r) => r.streak },
  { id: 'near', icon: '💨', label: 'Close calls', get: (r, G) => Math.max(0, (G.enemies?.nearMisses || 0) - r.near0) },
  { id: 'butter', icon: '🧈', label: 'Butters', get: (r) => r.butter },
  { id: 'lands', icon: '🗺️', label: 'Lands', get: (r) => r.lands.size },
  { id: 'coins', icon: '🪙', label: 'Coins', get: (r, G) => G.finds?.runCoins || 0 },
  { id: 'km', icon: '✈️', label: 'Flown', get: (r) => Math.round(r.metres / 100) / 10, fmt: (v) => `${v.toFixed(1)} km` },
];

const fmtOf = (s) => s.fmt || ((v) => String(Math.round(v)));

export class Recap {
  constructor(G) {
    this.G = G;
    this.best = load();
    this.last = null;   // the last card's numbers, { id: value } (tests read it)
    this.pbs = [];      // which of them beat the old best
    this.anim = null;
    this.resetRun();
  }

  resetRun() {
    this.run = { bosses: 0, streak: 0, butter: 0, metres: 0, lands: new Set(), near0: this.G.enemies?.nearMisses || 0 };
  }

  // Every frame of flight.
  update(dt) {
    const G = this.G, p = G.player, r = this.run;
    if (!p) return;
    if (!p.dead && !p.landed) r.metres += (p.speed || 0) * dt;
    for (const ev of p.events) {
      if (ev === 'landed' && p.lastLanding?.grade === 'butter' && p.lastLanding.points > 0) r.butter++; // no hops
    }
    // G.enemies.streak is 0 on a chain's first kill, 1 on its second...: a chain of streak + 1 kills.
    if (G.stats.kills > 0) r.streak = Math.max(r.streak, (G.enemies?.streak || 0) + 1);
    const land = G.zones?.current?.name;
    if (land) r.lands.add(land);
  }

  // An objective was completed (objectives.js complete): a boss counts unless the dev menu forced it.
  objective(obj, forced) { if (obj?.type === 'boss' && !forced) this.run.bosses++; }

  // The run is over: fill the Game Over card's tiles and start the count-up. Saves the new bests.
  show() {
    const G = this.G, el = document.getElementById('go-recap');
    const vals = Object.fromEntries(STATS.map((s) => [s.id, s.get(this.run, G)]));
    // Bests are free-flight records: a Boss Rush (bosses back to back) or a Daily Flight neither sets nor beats them.
    const free = !G.rush?.on && !G.daily?.on && !G.campaign?.on; // nor a campaign chapter
    const hadBest = Object.keys(this.best).length > 0; // a first-ever run sets the bests quietly: no badge on every tile
    const beat = STATS.filter((s) => vals[s.id] > 0 && vals[s.id] > (Number(this.best[s.id]) || 0)).map((s) => s.id);
    if (free) for (const s of STATS) this.best[s.id] = Math.max(Number(this.best[s.id]) || 0, vals[s.id]);
    const shownPbs = this.pbs = free && hadBest ? beat : [];
    this.last = vals;
    if (free) save(this.best);
    if (!el) return;
    el.replaceChildren(...STATS.map((s, i) => {
      const tile = document.createElement('div');
      tile.className = `rc-tile${vals[s.id] ? '' : ' zero'}${shownPbs.includes(s.id) ? ' pb' : ''}`;
      tile.style.setProperty('--i', i);
      tile.dataset.stat = s.id;
      tile.innerHTML = '<span class="rc-icon"></span><b class="rc-num"></b><span class="rc-label"></span>';
      tile.querySelector('.rc-icon').textContent = s.icon;
      tile.querySelector('.rc-num').textContent = fmtOf(s)(0);
      tile.querySelector('.rc-label').textContent = s.label;
      if (shownPbs.includes(s.id)) { const b = document.createElement('i'); b.className = 'rc-pb'; b.textContent = 'BEST!'; tile.append(b); }
      return tile;
    }));
    el.classList.remove('done');
    el.classList.add('counting');
    if (G.comfort?.reducedMotion) return this.finish();
    const t0 = performance.now();
    const step = (now) => {
      if (this.anim?.t0 !== t0) return;
      let busy = false;
      STATS.forEach((s, i) => {
        const k = Math.min(1, Math.max(0, ((now - t0) / 1000 - i * RECAP.stagger) / RECAP.count));
        if (k < 1) busy = true;
        const eased = 1 - (1 - k) ** 3;
        const v = vals[s.id] * eased;
        el.children[i].querySelector('.rc-num').textContent = fmtOf(s)(s.fmt ? Math.round(v * 10) / 10 : v);
      });
      if (busy) this.anim.raf = requestAnimationFrame(step);
      else this.finish();
    };
    this.anim = { t0, raf: requestAnimationFrame(step) };
  }

  // Jump to the final numbers (a tap on the tiles, a key on the card, reduced motion, tests).
  finish() {
    const el = document.getElementById('go-recap');
    if (this.anim) cancelAnimationFrame(this.anim.raf);
    const wasCounting = !!this.anim;
    this.anim = null;
    if (!el || !this.last) return;
    STATS.forEach((s, i) => { const n = el.children[i]?.querySelector('.rc-num'); if (n) n.textContent = fmtOf(s)(this.last[s.id]); });
    el.classList.remove('counting');
    el.classList.add('done');
    if (wasCounting && this.pbs.length) this.G.audio?.sparkle?.();
  }

  // Forget the saved bests (developer menu, tests).
  reset() { this.best = {}; save(this.best); }
}

function load() {
  let b = null;
  try { b = JSON.parse(localStorage.getItem(RECAP_KEY)); } catch { /* storage unavailable or garbled */ }
  const best = {};
  if (b && typeof b === 'object') for (const s of STATS) if (Number.isFinite(b[s.id]) && b[s.id] >= 0) best[s.id] = b[s.id]; // only known stats, plain numbers
  return best;
}
function save(best) {
  try { localStorage.setItem(RECAP_KEY, JSON.stringify(best)); } catch { /* storage unavailable */ }
}
