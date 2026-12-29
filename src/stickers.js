// The Sticker Book (🌟 STICKERS on the pause card, 🌟 STICKER BOOK in the Boss Book): a sticker for every kind of
// regular enemy in TYPES (bosses have their own pages in the Boss Book). The first time you bring one down (your shots,
// a missile, a ram or your wingman: any kill that counts as yours), its sticker is slapped into the book with a silly
// caption; the ones you haven't beaten yet are dashed gaps with a "?" and a vague hint of where to look. Each sticker
// also counts how many of that kind you've beaten. Stickers you haven't looked at yet peel in when the book opens, and
// the pause button wears a dot until you do.
//
// Kept in this browser (localStorage `landed.stickers`). A kind of enemy with no entry in STICKERS (a new one) still
// gets a page, with its name and a plain caption, so the book never misses one. No new title-card tile: David found the
// main menu had too many options.
import { TYPES } from './enemies.js';
import { FOE_STICKERS } from './foes.js';

const KEY = 'landed.stickers';

// Enemies that aren't in TYPES but still count as a kind you can beat (their own systems call beat()).
export const EXTRA = {
  gremlin: { name: 'Eraser Gremlin' }, // gremlins.js: the story campaign's erasers
};

// Per kind of enemy: [icon, caption once beaten, hint while it's a gap].
export const STICKERS = {
  drone: ['🤖', 'Buzzed in angry. Left in pieces. Still angry.', 'Buzzes about almost everywhere.'],
  mine: ['🎈', 'A balloon that hates hugs. Popped before it could pop you.', 'Floats about, blinking.'],
  gull: ['🐦', 'Never travels alone. Never pays for chips.', 'Comes in gangs, out in the open sky.'],
  ufo: ['🛸', 'Came in peace. Left in a hurry.', 'Visits from somewhere far away.'],
  storm: ['🌩️', 'Grumbled, rumbled, tumbled.', 'Hangs about the sky, sulking.'],
  pigeon: ['🕊️', 'Works for the Godfeather. Got fired. Literally.', 'Keeps very bad company.'],
  bee: ['🐝', 'Bzzt. Bzzt. Bzzzzzz... zzz.', 'Hums in a crowd.'],
  blimp: ['📢', 'Today only: one free explosion. Offer has ended.', 'Drifts slowly, selling things.'],
  jelly: ['🪼', 'Wobbly, zappy, now very floppy.', 'Wobbles through the sky.'],
  cannon: ['💣', 'Shouted at the sky for years. The sky shouted back.', 'Sits on the ground, grumpy.'],
  rival: ['😤', 'Gary says he let you win. Gary is lying.', 'Thinks he is the best pilot ever.'],
  umbrella: ['☂️', 'Forecast: one goon, with a chance of falling.', 'Very proud of what it carries.'],
  grudgeRock: ['🪨', 'Held a grudge so hard it cracked.', 'Holds a grudge, and a lot of rock.'],
  pebble: ['🫘', 'Small, grumpy, and part of a bigger grudge.', 'Comes out of something bigger.'],
  grumbling: ['😠', 'A tiny grumble. Squeaked off in a huff.', 'Only found at the very end of the journey.'],
  sniperOwl: ['🦉', 'Had you in its sights. You had it in yours first.', 'Watches from a distance.'],
  kites: ['🪁', 'Two kites, one string, zero luck.', 'Always comes in a pair.'],
  fighter: ['🛩️', 'Launched with style. Landed without it.', 'Takes off from something big at sea.'],
  moth: ['🦋', 'Loved you too much. You did a loop. It\'s over.', 'Gets very attached.'],
  emberBat: ['🦇', 'Hot-headed. Now just a little warm.', 'Lives where the ground is very hot.'],
  magmaSpitter: ['🌋', 'Spat fire, got water. Well, bullets.', 'Hides under something hot.'],
  cometCharger: ['☄️', 'Charged ahead. Missed. Charged the bill to you.', 'Roams far above the clouds.'],
  flyingSquirrel: ['🐿️', 'Wanted your nuts. Got nothing. Told you.', 'Glides through leafy lands.'],
  hailSprite: ['🌨️', 'Weather, but personal. Now weather, but over.', 'Spins about where it\'s cold.'],
  crystalBat: ['🔮', 'Shiny, pointy, and now in several shiny pieces.', 'Flits through dark, glittery places.'],
  glitchBug: ['👾', 'Turned off and on again. Mostly off.', 'Flickers about bright, busy places.'],
  sporePopper: ['🍄', 'Achoo! Bless you. Got you.', 'Hides under the soft ground.'],
  sandNoodle: ['🍜', 'Not a real noodle. Did not taste good.', 'Hides under the sand.'],
  gumdropPopper: ['🍬', 'Sweet on the outside, spitty on the inside.', 'Hides somewhere sugary.'],
  icicleLancer: ['🧊', 'Pointy on purpose. Melted by accident.', 'Charges where it\'s icy.'],
  swordfish: ['🐟', 'Had one idea. It was pointy. It didn\'t work.', 'Charges over warm water.'],
  ace: ['🎖️', 'One of three. Flew in a V. Left in a U.', 'Flies in a V with two friends.'],
  dragonling: ['🐲', 'Tiny dragon, big feelings. Took a nap.', 'Lives where the castles are.'],
  gremlin: ['🩹', 'Rubbed out your colours. Got rubbed out back.', 'Scrubs at a picture you are painting.'],
  ...FOE_STICKERS, // the land enemies with move sets of their own (foes.js)
};

// A stable little tilt per sticker, so the page looks stuck in by hand (and never moves between visits).
const tilt = (i) => { const j = Math.sin(i * 91.17 + 2.3) * 43758.5453; return Math.round((j - Math.floor(j) - 0.5) * 16); };
const load = () => {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && typeof s === 'object' && s.got && typeof s.got === 'object') return { v: 1, got: s.got, seen: Array.isArray(s.seen) ? s.seen : [] };
  } catch { /* a broken save starts a fresh book */ }
  return { v: 1, got: {}, seen: [] };
};

export class StickerBook {
  constructor(G) {
    this.G = G;
    this.state = load();
    this.btns = [];
    this.build();
    this.refresh();
    addEventListener('pagehide', () => this.flush());
  }

  // ---------- the book (also G.stickers in the console and tests) ----------

  kinds() { return [...Object.keys(TYPES), ...Object.keys(EXTRA)]; }
  page(kind) {
    const s = STICKERS[kind], def = TYPES[kind] || EXTRA[kind];
    return { kind, name: def?.name || kind, icon: s?.[0] || '⭐', caption: s?.[1] || `Beaten! ${def?.name || 'This one'} is in the book now.`, hint: s?.[2] || 'Out there somewhere.' };
  }
  has(kind) { return (this.state.got[kind] | 0) > 0; }
  times(kind) { return this.state.got[kind] | 0; }
  get count() { return this.kinds().filter((k) => this.has(k)).length; }
  get total() { return this.kinds().length; }
  get fresh() { return this.kinds().filter((k) => this.has(k) && !this.state.seen.includes(k)); }

  // An enemy of this kind was brought down by you (enemies.js kill). The first one of a kind earns its sticker.
  beat(kind) {
    if (!TYPES[kind] && !EXTRA[kind]) return false;
    const first = !this.has(kind);
    this.state.got[kind] = this.times(kind) + 1;
    if (first) {
      const pg = this.page(kind);
      this.G.ui?.notify?.(`🌟 New sticker: ${pg.icon} ${pg.name}! ${this.count}/${this.total} in the Sticker Book`, 'good', 3.5, 1);
      this.G.audio?.tone?.(880, 0.08, { type: 'triangle', vol: 0.06 });
      this.G.audio?.tone?.(1320, 0.12, { type: 'triangle', vol: 0.05, delay: 0.08 });
      this.save();
      this.refresh();
    } else this.dirty = true; // a count only: written on pause, game over or when the page hides
    return first;
  }

  flush() { if (this.dirty) this.save(); }
  save() { this.dirty = false; try { localStorage.setItem(KEY, JSON.stringify(this.state)); } catch { /* storage unavailable: kept for this session */ } }

  // Dev menu: one of every kind beaten (so the whole book can be looked at), or a blank book again.
  fillAll() { for (const k of this.kinds()) if (!this.has(k)) this.state.got[k] = 1; this.save(); this.refresh(); }
  reset() { this.state = { v: 1, got: {}, seen: [] }; this.save(); this.refresh(); }

  // ---------- the panel ----------

  build() {
    const el = (this.panel = document.createElement('div'));
    el.id = 'stickers';
    el.className = 'overlay menu-panel hidden';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Sticker book');
    el.innerHTML = `<div class="card sticker-card">
      <h2>🌟 Sticker Book</h2>
      <p class="panel-sub"></p>
      <div class="sticker-page"></div>
      <button type="button" class="panel-back">BACK</button>
    </div>`;
    el.querySelector('.panel-back').addEventListener('click', () => this.close());
    el.addEventListener('click', (e) => { if (e.target === el) this.close(); });
    // On the window, ahead of the game's keys and the Boss Book's: Escape closes the stickers only, the rest sleep.
    window.addEventListener('keydown', (e) => {
      if (el.classList.contains('hidden')) return;
      if (e.code === 'Escape') { this.close(); e.preventDefault(); }
      e.stopPropagation();
    }, true);
    document.body.append(el);
    // 🌟 STICKERS on the pause card, after 🗺️ MAP (or Photo Mode).
    const pb = document.getElementById('map-btn') || document.getElementById('photo-btn');
    if (pb) {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'photo-btn sticker-btn', title: 'The Sticker Book: a sticker for every kind of enemy you have beaten' });
      b.id = 'sticker-btn';
      b.addEventListener('click', (e) => { e.currentTarget.blur(); this.open(); });
      pb.after(b);
      this.btns.push(b);
    }
    // 🌟 STICKER BOOK in the Boss Book, beside its BACK button (so it's on the title card's side too, with no new tile).
    const back = document.querySelector('#boss-book .panel-back');
    if (back) {
      const row = Object.assign(document.createElement('div'), { className: 'album-actions' });
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'sticker-from-book' });
      b.addEventListener('click', () => this.open());
      back.replaceWith(row);
      row.append(b, back);
      this.btns.push(b);
    }
  }

  isOpen() { return !this.panel.classList.contains('hidden'); }

  open() {
    this.flush();
    this.opener = document.activeElement;
    this.panel.classList.toggle('still', !!this.G.comfort?.reducedMotion);
    this.fill();
    const fresh = this.fresh;
    this.state.seen.push(...fresh); // looked at now: no peel-in next time, and the dot goes
    if (fresh.length) this.save();
    this.panel.classList.remove('hidden');
    this.panel.querySelector('.sticker-page').scrollTop = 0;
    this.refresh();
    this.panel.querySelector('.panel-back').focus({ preventScroll: true });
  }

  close() {
    if (!this.isOpen()) return;
    this.panel.classList.add('hidden');
    this.opener?.focus?.({ preventScroll: true });
    this.opener?.blur?.(); // Space and Enter must not re-click the button that opened it
    this.opener = null;
  }

  refresh() {
    const n = this.count, t = this.total, dot = this.fresh.length > 0;
    for (const b of this.btns) {
      b.textContent = b.classList.contains('sticker-btn') ? `🌟 STICKERS · ${n}/${t}` : `🌟 STICKER BOOK · ${n}/${t}`;
      b.classList.toggle('has-new', dot);
    }
  }

  fill() {
    const n = this.count, t = this.total, fresh = new Set(this.fresh);
    this.panel.querySelector('.panel-sub').textContent = n === t ? `All ${t} stickers! The book is full.`
      : n === 0 ? 'An empty book. Beat an enemy to stick in your first sticker.' : `${n}/${t} stickers · ${t - n} gaps still to fill`;
    const page = this.panel.querySelector('.sticker-page');
    page.replaceChildren(...this.kinds().map((kind, i) => {
      const pg = this.page(kind), got = this.has(kind);
      const cell = Object.assign(document.createElement('div'), { className: `sticker${got ? ' got' : ' gap'}${fresh.has(kind) ? ' fresh' : ''}` });
      cell.dataset.kind = kind;
      cell.style.setProperty('--tilt', `${tilt(i)}deg`);
      const art = Object.assign(document.createElement('div'), { className: 'st-art', textContent: got ? pg.icon : '?' });
      art.setAttribute('aria-hidden', 'true');
      const name = Object.assign(document.createElement('b'), { textContent: got ? pg.name : '???' });
      const cap = Object.assign(document.createElement('p'), { textContent: got ? pg.caption : pg.hint });
      cell.append(art, name, cap);
      if (got) cell.append(Object.assign(document.createElement('span'), { className: 'st-times', textContent: `×${this.times(kind)}` }));
      return cell;
    }));
  }
}
