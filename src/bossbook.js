// The Boss Book (📖 BOSS BOOK on the title and Game Over cards): Boss Rush's buttons on top, then a page for every boss
// in BOSSES. A page stays a locked
// "???" until you beat that boss in a normal flight (a free flight or a Daily Flight; the Trophy Room's list of bosses
// beaten, achievements.js, is the one record), then it shows the boss's name, where it lives, what it does, a line of
// lore and one of its taunts. The last page is Grumbleglobe, the world boss (its own fight, not in BOSSES or a rush),
// filled once Planet Popper is won. Boss Rush (bossrush.js) only flies bosses already in the book, so it never spoils one,
// and it unlocks, and pays more, as the book fills.
import { BOSSES } from './enemies.js';
import { RUSH_UNLOCK, rushTier, nextTier } from './bossrush.js';

// An icon and a line of lore per boss (the description is the boss's own `desc`).
export const BOOK = {
  kingDrone: ['👑', 'Crowned himself after winning a vote nobody else was told about. His minions are paid in batteries.'],
  gooseQueen: ['🪿', 'Rules the lake from a nest of stolen picnic baskets. The goose you caught on your first flight? Her favourite son.'],
  megaUfo: ['🛸', 'Came to Earth for the beaches and found the Wi-Fi unacceptable. She files her complaints by laser.'],
  thunder: ['⛈️', 'The oldest cloud in the sky, and the grumpiest. Rained on his own birthday party and blamed you.'],
  blimpBaron: ['🎈', 'Sells timeshares in the sky. None of them have floors. Every deal comes with a free bomb.'],
  jellyEmpress: ['🪼', 'Floated up from the sea one foggy morning and declared the sky her ballroom. Nobody has dared to dance since.'],
  garyPrime: ['✈️', 'Taught Gary everything he knows, which explains a lot. Still holds the record for rude gestures per loop.'],
  hiveQueen: ['🐝', 'Won the bee election by a landslide: every other candidate was also her. Hums the anthem all day long.'],
  pigeonDon: ['🎩', 'Runs every crumb racket from the park to the harbour. You don\'t see the Godfeather. The Godfeather sees you.'],
  seagullSteven: ['🍟', 'Has stolen chips on every beach in the world. He is not sorry. He is never sorry.'],
  mineMother: ['💥', 'Every spiky balloon in the sky calls her Mum. She knits them tiny new spikes every winter.'],
  fortGrump: ['🏰', 'Built to guard a valley nobody wanted, and it has been sulking about it for four hundred years.'],
  carrier: ['🚢', 'Its captain has never once used his indoor voice. The ship is named after his favourite amount of anything.'],
  lavaSerpent: ['🐍', 'Sleeps under Volcano Land and wakes up hungry. The volcano only erupts when she snores.'],
  auroraRay: ['🧊', 'Paints the northern lights with her tail every night, and sees every plane as a smudge on her canvas.'],
  sunBeetle: ['🪲', 'Has rolled the desert sun across the sky since the first sunrise. Takes no lunch breaks and resents anyone who does.'],
  harvestOwl: ['🦉', 'Keeps the autumn woods\' records: every leaf, every acorn, every pilot who flew too close. You\'re on page nine.'],
  toadBaron: ['🍄', 'Insists on being called Count, though nobody remembers him counting anything. His monocle is a dewdrop.'],
  castleDragon: ['🐉', 'Guards the castle mostly because she likes the view from the top. Her fire tastes of burnt sugar.'],
  islandTurtle: ['🐢', 'So old the islands are named after her naps. Do not wake Grandma. Somebody always wakes Grandma.'],
  crystalSpider: ['💎', 'Grew her crystal garden one glittering year at a time, and she will not have it scratched.'],
  boomboxMech: ['📻', 'Built for the biggest party Neon Grid ever threw. The party ended. He didn\'t.'],
  hermitKing: ['🐚', 'Has moved house eleven times and kept every stick of furniture. Calls the sunken chest his pension.'],
  cloudRam: ['🐏', 'Lord of the floating islands by birth, by fleece and, he will tell you, by sheer magnificence.'],
  moonWalrus: ['🌕', 'Hit a hole in one on the Moon decades ago and has been insufferable about it ever since.'],
  octopus: ['🐙', 'Ran away to the sky to dodge a family reunion. Eight arms, eight grudges.'],
  crab: ['🦀', 'Learned to fly purely to pinch things that used to be out of reach. Still a bit sideways about it.'],
  puffer: ['🐡', 'Was knighted for puffing up at a shark. The shark tells the story rather differently.'],
};

// Grumbleglobe's page (planetboss.js has the fight).
const GLOBE_PAGE = {
  name: 'Grumbleglobe, the Planet With Opinions', where: 'Grumbleglobe, at the end of the journey', icon: '🪐',
  desc: 'The whole planet is the boss. Pop its 3 moons to drop the shield, then hit its eye when it opens. Bare rock does nothing.',
  lore: 'A tiny planet with a big frown, three clingy moons and one very angry eye. It has opinions about you. All of them are bad.',
  hint: 'Waits at the far end of the journey.',
};

// Where a boss lives, as a page says it once beaten; a locked page only gets the vague half.
const where = (def) => (def.lands ? def.lands.join(', ') : def.sea ? 'the open sea' : def.ground ? 'dry land, anywhere' : 'the open sky');
const hint = (def) => (def.lands ? 'Rules a land of its own.' : def.sea ? 'Lurks out on the open sea.' : def.ground ? 'Sits on dry land somewhere.' : 'Prowls the open sky.');

export class BossBook {
  constructor(G) {
    this.G = G;
    this.btns = [];
    for (const row of document.querySelectorAll('.menu-row')) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'menu-btn book-btn';
      b.addEventListener('click', () => this.open());
      row.append(b);
      this.btns.push(b);
    }
    const el = (this.el = document.createElement('div'));
    el.id = 'boss-book';
    el.className = 'overlay menu-panel hidden';
    const card = document.createElement('div');
    card.className = 'card';
    const h = document.createElement('h2');
    h.textContent = '📖 Boss Book';
    this.sub = document.createElement('p');
    this.sub.className = 'panel-sub';
    this.list = document.createElement('div');
    this.list.className = 'panel-list';
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'panel-back';
    back.textContent = 'BACK';
    back.addEventListener('click', () => this.close());
    // Boss Rush lives in the book, not on the title card (David, Nov 30: keep the main menu simple). The row keeps its ids,
    // so bossrush.js and main.js still find its buttons; flying a rush from here closes the book.
    const rush = document.getElementById('rush');
    card.append(h, this.sub, ...(rush ? [rush] : []), this.list, back);
    el.append(card);
    el.addEventListener('click', (e) => { if (e.target === el) this.close(); });
    document.addEventListener('keydown', (e) => {
      if (el.classList.contains('hidden')) return;
      if (e.code === 'Escape') { this.close(); e.preventDefault(); }
      e.stopPropagation(); // the game's keys sleep while the book is open, as in the Hangar
    }, true);
    document.body.append(el);
    this.refresh();
  }

  // The bosses beaten in normal flights, in BOSSES order.
  get beaten() {
    const set = this.G.achievements?.state?.set?.bosses || [];
    return Object.keys(BOSSES).filter((k) => set.includes(k));
  }

  get globe() { return !!this.G.achievements?.has?.('planet'); }
  get count() { return this.beaten.length + (this.globe ? 1 : 0); }
  get total() { return Object.keys(BOSSES).length + 1; } // + Grumbleglobe
  has(kind) { return kind === 'grumbleglobe' ? this.globe : this.beaten.includes(kind); }
  // The boss decals you've earned for the Hangar (hangar.js decorate): one badge per boss beaten, Grumbleglobe last.
  badges() {
    const out = this.beaten.map((k) => ({ id: k, name: BOSSES[k].short || BOSSES[k].name, icon: BOOK[k]?.[0] || '🏅' }));
    if (this.globe) out.push({ id: 'grumbleglobe', name: 'Grumbleglobe', icon: GLOBE_PAGE.icon });
    return out;
  }
  isOpen() { return !this.el.classList.contains('hidden'); }

  // A boss was beaten for the first time in a normal flight (achievements.js objective).
  met(kind) {
    const def = kind === 'grumbleglobe' ? { short: 'Grumbleglobe' } : BOSSES[kind];
    if (!def) return;
    const n = this.beaten.length;
    this.G.ui?.notify?.(`📖 New page in the Boss Book: ${def.short}! ${this.count}/${this.total} · 🏅 New Hangar decal${n === RUSH_UNLOCK.sprint ? ' · 💀 Boss Rush unlocked!' : n === RUSH_UNLOCK.marathon ? ' · 💀 Boss Rush Marathon unlocked!' : ''}`, 'good', 4.5, 2);
    this.refresh();
    this.G.rush?.refresh();
  }

  open() {
    this.G.hangar?.close?.();
    this.G.achievements?.close?.();
    this.G.postcards?.close?.();
    this.opener = document.activeElement;
    this.fill();
    this.el.classList.remove('hidden');
    this.list.scrollTop = 0;
    this.G.rush?.refresh();
    this.el.querySelector('.panel-back').focus({ preventScroll: true });
  }

  close() {
    this.el.classList.add('hidden');
    this.opener?.focus?.({ preventScroll: true });
    this.opener?.blur?.(); // Space and Enter must not re-click a menu button
    this.opener = null;
  }

  refresh() {
    for (const b of this.btns) b.textContent = `📖 BOSS BOOK · ${this.count}/${this.total}`;
    if (this.isOpen?.()) this.fill();
  }

  fill() {
    const n = this.beaten.length, tier = rushTier(n), up = nextTier(n);
    const rush = n < RUSH_UNLOCK.sprint ? `Beat ${RUSH_UNLOCK.sprint - n} more to unlock Boss Rush.`
      : `Boss Rush bounty: ${tier.name}${up ? `; beat ${up.at - n} more for ${up.name}` : ''}.`;
    this.sub.textContent = `${this.count}/${this.total} bosses beaten · ${this.count === this.total ? 'every page filled! ' : ''}${rush}`;
    const pages = [...Object.entries(BOSSES).map(([kind, def]) => {
      const [icon, lore] = BOOK[kind] || ['💀', ''];
      return { kind, icon, lore, name: def.name, desc: def.desc, where: where(def), hint: hint(def), quote: def.taunts?.[0] };
    }), { kind: 'grumbleglobe', ...GLOBE_PAGE }];
    this.list.replaceChildren(...pages.map((pg, i) => {
      const row = document.createElement('div');
      row.className = 'lore-row boss-page';
      row.dataset.boss = pg.kind;
      const t = document.createElement('b');
      const p = document.createElement('p');
      if (this.has(pg.kind)) {
        t.textContent = `${i + 1}. ${pg.icon} ${pg.name}`;
        const at = document.createElement('span');
        at.className = 'boss-where';
        at.textContent = `Found in: ${pg.where}`;
        const l = document.createElement('p');
        l.className = 'boss-lore';
        l.textContent = pg.lore;
        p.textContent = `How to beat it: ${pg.desc}`;
        row.append(t, at, l, p); // the lore first, the tips under it
        if (pg.quote) {
          const q = document.createElement('p');
          q.className = 'boss-quote';
          q.textContent = pg.quote;
          row.append(q);
        }
        return row;
      }
      row.classList.add('locked');
      t.textContent = `${i + 1}. ❔ ???`;
      p.textContent = `${pg.hint} Beat it in a normal flight to fill this page.`;
      row.append(t, p);
      return row;
    }));
  }
}
