// Story campaign (the title card's 📖 CAMPAIGN button): Grumbleglobe is draining the colour out of the lands, one at a
// time, and you fly from the Autumn Woods out to space to take it back. Eight chapters, each one land:
//   - the land starts washed out (paint.js). Flying over it paints a wide band of colour back, just ahead of the plane,
//     at any normal height, all chapter long (the brush never stops, not even at a full meter or in the boss fight).
//     The 🎨 meter fills with the paint laid down.
//   - painting opens the objectives: one at 25%, 50%, 75% and 100% of the meter (CAMPAIGN.gates). Each one done
//     throws a big splash of paint.
//   - with every objective done the land's boss wakes. Beat it and the colour washes back over the whole land:
//     CHAPTER CLEAR.
//   - up to 3 stars a chapter: ⭐ for the clear, ⭐ under the chapter's par time, ⭐ without losing a plane. The next
//     chapter opens with the clear. Stars and clears are kept on this device.
//   - chapter 8 is Grumbleglobe itself: no paint and no objectives, the planet comes straight away (its world boss
//     fight, planetboss.js). Beat it and the ending plays: a calm flight home to the Meadowlands under the credits
//     (no enemies, no planes lost), then THE END, and the Rainbow Restorer paint in the Hangar (hangar.js `story`).
// Hard mode (unlocks once the ending has played): the 🔥 HARD MODE switch on the chapter map flies the chapters again,
// in order, against smarter enemies (HARD below: their shots lead you, more of them, tougher, the late-game ones from
// the start) and stronger bosses. A hard clear keeps its own stars; three of them is the chapter's 🥇 gold rank.
// No zone changes, no random bosses and no mutators in a chapter (objectives.js, zones.js, mutators.js check `on`);
// objectives, enemies and power-ups come as in a free flight. A chapter marked `soon` would show as coming soon on the
// chapter map (all eight are built).
import { BOSSES } from './enemies.js';
import { ZONES } from './zones.js';
import { bossSpot, findOpenSea } from './objectives.js';
import { SERPENT } from './bossmoves.js';
import { Paint, PAINT, WASH } from './paint.js';
import { waterLine } from './world.js';

const STORE_KEY = 'landed-campaign';

// land: the zone it's flown in; boss: its BOSSES key; paint: m² of paint that wakes the boss; par: s for the time star;
// page: the story page (a diary entry from the sketchbook, finds.js lore) a clear gives you, in the order the kid
// lived them (age: how old they were, youngest in chapter 1, oldest at the end): its card shows once the
// CHAPTER CLEAR banner is done (CAMPAIGN.page), and it's kept on the Lore shelf for every chapter cleared (hangar.js).
export const CHAPTERS = [
  {
    id: 'woods', land: 'Autumn Woods', boss: 'harvestOwl', title: 'The Gray Leaves', paint: 700000, par: 300,
    intro: ['Grumbleglobe has sucked the colour out of the Autumn Woods. The leaves are gray. The pumpkins are gray. Everyone is upset.', 'Fly over the land to paint it back. Lady Hootrude is guarding the stolen colour.'],
    outro: 'The woods are orange again. Lady Hootrude says it was a misunderstanding. It was not.',
    page: { id: 'page-woods', age: 6, title: 'Inside The Lines', text: 'My first drawing at school got a frowny sticker because I went outside the lines. At home I drew a big owl to watch the lines for me. She is very strict. I still go outside them sometimes.' },
  },
  {
    id: 'peaks', land: 'Frozen Peaks', boss: 'auroraRay', title: 'Colourless Cold', paint: 800000, par: 330,
    intro: ['Next stop: the Frozen Peaks. The snow is still white, but the sky lost its blue and the snowmen lost their scarves.', 'Paint the peaks back and Glacierra will come out to complain.'],
    outro: 'The aurora is back. The snowmen are still judgmental, but now in colour.',
    page: { id: 'page-peaks', age: 7, title: 'Snow Day', text: 'Winter break, and all my friends were away. I drew the coldest mountains I could, with one ray gliding alone under the lights. Then the kid next door knocked and asked if I wanted to build a snowman. I said yes way too fast.' },
  },
  {
    id: 'volcano', land: 'Volcano Land', boss: 'lavaSerpent', title: 'Gray Lava', paint: 900000, par: 360,
    intro: ['Volcano Land without colour is just a big gray barbecue. Grumbleglobe took the glow right out of the lava.', 'Paint it hot again. Magmadora lives in that lava, and she wants her orange back too. Just not from you.'],
    outro: 'The lava glows again. Grumbleglobe felt that one. It is looking at you from very far away.',
    page: { id: 'page-volcano', age: 8, title: 'The Hot Feeling', text: 'I get a hot feeling in my chest when things are not fair. I drew it as a lava lady so I could look at it from high up. It is easier to fly over it than to be stuck inside it.' },
  },
  {
    id: 'islands', land: 'Tropical Archipelago', boss: 'islandTurtle', title: 'Faded Islands', paint: 900000, par: 360,
    intro: ['The Tropical Archipelago has gone the colour of old dishwater. The sea is gray. The parrots are furious.', 'Paint the islands back. Grandma Atolla is napping somewhere out there, and one of those islands is her.'],
    outro: 'The sea is blue again. Grandma Atolla says she was only resting her eyes. For three chapters.',
    page: { id: 'page-islands', age: 9, title: 'Floating', text: 'Grandma says the sea is only scary until you float. Today I floated. She did not clap. She just smiled like she knew all along, then dozed off in her chair with her hat over her face.' },
  },
  {
    id: 'neon', land: 'Neon Grid', boss: 'boomboxMech', title: 'Unplugged', paint: 950000, par: 380,
    intro: ['Somebody pulled the plug on the Neon Grid. No glow, no stripes, no synth. Just a very sad 1986.', 'Paint it bright again. DJ Gigawatt hates the silence, and he will blame you for it.'],
    outro: 'The Grid is glowing again. DJ Gigawatt drops one last beat and calls it a remix.',
    page: { id: 'page-neon', age: 11, title: 'The School Dance', text: 'At the school dance the music was so loud I could not hear myself think, so I stood by the wall all night. Then my song came on and I danced anyway, badly. Nobody laughed. Two kids joined in.' },
  },
  {
    id: 'sky', land: 'Sky Islands', boss: 'cloudRam', title: 'Gray Skies', paint: 900000, par: 390,
    intro: ['Up in the Sky Islands even the waterfalls went gray. The islands float about looking embarrassed.', 'Paint them back as you fly between them. Lord Thundermutton thinks gray is very distinguished. He is wrong.'],
    outro: 'The islands are green again. Lord Thundermutton insists he preferred it before. His fleece disagrees.',
    page: { id: 'page-sky', age: 12, title: 'The Sulk Cloud', text: 'Twelve is a cloudy age. When I sulk I go gray and puffy and say I like it that way. Dad just sits with me and never pushes. By dinner the cloud has blown away and I am starving.' },
  },
  {
    id: 'moon', land: 'The Moon', boss: 'moonWalrus', title: 'Dark Side', paint: 1000000, par: 420,
    intro: ['Grumbleglobe drained the Moon too. Yes, the Moon was already gray. Now it is grayer. That takes effort.', 'Paint the craters back to silver. Commodore Tuskworth is out on his course and does not want to be disturbed.'],
    outro: 'The Moon shines again. Commodore Tuskworth points at a tiny frowning planet nearby. Grumbleglobe. Go.',
    page: { id: 'page-moon', age: 14, title: 'Laps', text: 'All summer I practised on the empty court after dinner, lap after lap, like going round and round the Moon. Nobody watched except the Moon, and it never tells anyone how many shots you missed.' },
  },
  {
    id: 'globe', land: 'Grumbleglobe', boss: 'grumbleglobe', siege: true, title: 'The Big Frown', paint: 1, par: 420,
    intro: ['Here it is: Grumbleglobe, the little planet with a big frown, holding all the colour it stole.', 'No painting this time. Pop its moons, hit its eye, and give everyone their colour back.'],
    outro: 'Grumbleglobe lets go of every colour at once. For the first time in a very long time, it smiles.',
    page: { id: 'page-globe', age: 16, title: 'Letting Go', text: 'I held on to being angry for so long that I forgot what it was about. Tonight I tried to remember and could not. So I opened my hand and let it go, like a balloon. The sky did not mind. It just got a little brighter.' },
  },
];
// The chapter's boss by name (chapter 8's is the world boss, not in BOSSES).
const bossShort = (c) => c.siege ? 'Grumbleglobe' : c.soon ? c.bossName : BOSSES[c.boss].short;

// The ending after chapter 8 (Campaign.credits): each card shows for `gap` s, then THE END.
export const CREDITS = {
  gap: 5,
  cards: [
    ['HOME AGAIN', ['Every land has its colour back.', 'Take the long way home over the Meadowlands. Nothing out here wants to fight you any more.']],
    ['STARRING', ['You, a small plane with very big opinions', 'Lady Hootrude · Glacierra · Magmadora']],
    ['ALSO STARRING', ['Grandma Atolla · DJ Gigawatt · Lord Thundermutton', 'Commodore Tuskworth, and Grumbleglobe as itself']],
    ['PAINT BY', ['Everyone who ever flew over a gray field and thought: no.']],
    ['THANKS FOR FLYING', ['🎨 New paint in the Hangar: Rainbow Restorer', 'The story is done. The sky is still open.']],
  ],
};
export const PLAYABLE = CHAPTERS.filter((c) => !c.soon).length;

// gates: objectives a chapter opens, evenly up the meter (4: at 25, 50, 75 and 100%); none come before the first
// gate, and once the last is done the boss comes. splash: m radius of the paint an objective
// throws down; wake: s from a full meter to the boss; retry/reroll: s between
// tries at a spot for the boss and before its land is rolled afresh; finish: s the CHAPTER CLEAR banner shows before
// the card; page: s after the clear its story page shows (the banner is gone by then); level: boss level (HP +20 a level) is the chapter number plus this; siegeIn: s more before chapter 8's
// planet comes (its intro banner shows first).
export const CAMPAIGN = { gates: 4, splash: 160, wake: 3, retry: 0.5, reroll: 8, finish: 6, level: 0, siegeIn: 5, page: 4 };
// Hard mode (enemies.js reads it through Campaign.tough): lead: how far ahead of you regulars aim (× your speed × the
// orb's flight time; a normal flight's is 0.5, so weaving matters); hp: × a regular's hit points; every: × the time
// between spawns; cap: more regulars at once; unlock: points added to the score the enemy unlocks check (the
// tougher types from the first minute); boss: levels added to the chapter's boss (HP +20 a level).
export const HARD = { lead: 0.9, hp: 1.5, every: 0.7, cap: 2, unlock: 800, boss: 3 };

export const zoneOf = (ch) => ZONES.findIndex((z) => z.name === ch.land);
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export class Campaign {
  constructor(G) {
    this.G = G;
    this.on = false;
    this.paint = new Paint();
    this.save = load(); // { stars: { woods: 3, ... }, hard: { woods: 3, ... }, played: { woods: ['hoop', ...] }, finished: true once the ending has played }
    this.hard = false;     // this chapter is flown in hard mode
    this.hardPick = false; // the chapter map's 🔥 HARD MODE switch
    this.badgeT = 0;
    this.buildMenu();
  }

  get chapter() { return CHAPTERS[this.index]; }
  get chapters() { return CHAPTERS; }
  stars(id, hard = false) { return (hard ? this.save.hard : this.save.stars)[id] || 0; }
  // A chapter opens once the one before it is cleared (and it's built); in hard mode, cleared on hard, and only once the
  // ending has played.
  unlocked(i, hard = false) { return (!hard || this.finished) && i >= 0 && i < PLAYABLE && (i === 0 || this.stars(CHAPTERS[i - 1].id, hard) > 0); }
  get totalStars() { return CHAPTERS.reduce((n, c) => n + this.stars(c.id), 0); }
  // Chapters with the 🥇 gold rank: all three stars on hard.
  get golds() { return CHAPTERS.filter((c) => this.stars(c.id, true) === 3).length; }
  // The hard-mode numbers while a hard chapter is flown, else null (enemies.js).
  get tough() { return this.on && this.hard ? HARD : null; }

  // A fresh chapter (main.js flyCampaign calls this after the run reset, already in the chapter's land).
  begin(i, hard = false) {
    if (!this.unlocked(i, hard)) return false;
    this.on = true;
    this.hard = !!hard;
    this.index = i;
    this.phase = 'paint'; // 'paint' | 'wake' | 'boss' | 'done' | 'credits' (after chapter 8 only)
    this.painted = 0;
    this.clock = 0;
    this.wait = 0;
    this.tries = 0;
    this.won = false;
    this.pageT = 0;
    this.recorded = false;
    this.done = 0;     // objectives done (each gate opens the next)
    this.told = 0;     // gates announced
    this.save.played[this.chapter.id] = []; // this try's objectives (later chapters skip them: pool())
    this.crashes = null; // planes lost by the clear (the banner and the ending after it don't count)
    this.paint.start();
    if (this.chapter.siege) { this.phase = 'wake'; this.wait = -CAMPAIGN.siegeIn; this.done = CAMPAIGN.gates; this.painted = this.goal; } // no paint: the planet comes after the intro
    this.badge(true);
    return true;
  }

  // Out of the campaign: full colour again.
  end() {
    this.on = false;
    this.hard = false;
    this.paint.off();
    this.badge(true);
  }

  get goal() { return this.chapter.paint; }
  // The chapter after this one when it isn't built yet (this is the last playable one): the story so far ends here.
  get soonNext() { const c = CHAPTERS[this.index + 1]; return c?.soon ? c : null; }
  // The last chapter: its clear plays the ending.
  get finale() { return this.index === CHAPTERS.length - 1; }
  // The ending has played once on this device (the Rainbow Restorer paint).
  get finished() { return !!this.save.finished; }
  get fill() { return Math.min(1, this.painted / this.goal); }
  // The meter share the next objective opens at.
  get gate() { return Math.min(this.done + 1, CAMPAIGN.gates) / CAMPAIGN.gates; }

  // Paint counts all chapter long (the meter stops at 100%, the brush doesn't).
  addPaint(m2) {
    if (this.phase === 'done') return;
    this.painted += m2;
    if (this.phase !== 'paint') return;
    // A gate reached: the next objective is on its way (next() lets it come).
    const g = Math.min(CAMPAIGN.gates, Math.floor(this.fill * CAMPAIGN.gates + 1e-9));
    if (g > this.told) {
      this.told = g;
      if (this.done < g && !this.G.objectives.current) { this.G.ui.notify(`🎨 ${Math.round(this.fill * 100)}% painted: an objective is on its way!`, 'good', 3, 1); this.G.audio.ding?.(0.6 + g * 0.1); }
    }
  }

  // Objectives.next in a chapter: no plain hoop after chapter 1, and none of the types the chapters before this one
  // played, so each chapter brings objectives you haven't flown in the story yet (all of them again if the land has
  // nothing new left). `list` is objectives.js TYPES rows ([type, weight, maker]).
  pool(list) {
    const used = new Set(CHAPTERS.slice(0, this.index).flatMap((c) => this.save.played[c.id] || []));
    if (this.index > 0) used.add('hoop');
    const fresh = list.filter((t) => !used.has(t[0]));
    return fresh.length ? fresh : list.filter((t) => t[0] !== 'hoop').length ? list.filter((t) => t[0] !== 'hoop') : list;
  }

  // Objectives.start: an objective type this chapter played (kept on this device for pool()).
  played(type) {
    const l = (this.save.played[this.chapter.id] ||= []);
    if (!l.includes(type)) { l.push(type); store(this.save); }
  }

  // Every objective done: the boss wakes up (after a short warning).
  wake() {
    const G = this.G;
    this.phase = 'wake';
    this.wait = 0;
    G.ui.notify(`🎨 The land remembers its colour. ${bossShort(this.chapter)} wakes up!`, 'warn', 4, 2);
    G.audio.success();
    this.badge(true);
  }

  // Every frame of a chapter (objectives.update): the brush under the plane, the clock, the boss's wake-up.
  update(dt) {
    const G = this.G, p = G.player;
    this.paint.update(dt);
    if (this.phase === 'done') {
      this.finishT -= dt;
      if (this.pageT > 0 && (this.pageT -= dt) <= 0) this.givePage();
      if (this.finishT <= 0 && !G.gameOver) { if (this.finale && !this.hard) this.credits(); else G.endRun(); } // the ending plays once, after the story run
      return;
    }
    if (this.phase === 'credits') {
      G.enemies.calm(5); // nothing spawns on the way home
      this.creditT -= dt;
      if (this.creditT <= 0 && !G.gameOver) {
        const card = CREDITS.cards[this.card++];
        if (card) { G.ui.banner(card[0], card[1], CREDITS.gap - 0.5); this.creditT = CREDITS.gap; }
        else G.endRun();
      }
      return;
    }
    this.clock += dt;
    if (!p.dead) {
      const alt = p.pos.y - Math.max(G.terrain.surfaceHeight(p.pos.x, p.pos.z, p.pos.y), waterLine()); // lava and sea paint too
      if (alt < PAINT.reach) {
        const r = PAINT.rMax + (PAINT.rMin - PAINT.rMax) * Math.max(0, alt) / PAINT.reach;
        const fx = p.forward.x, fz = p.forward.z, f = Math.hypot(fx, fz) || 1; // ahead along the heading, flat
        this.addPaint(this.paint.stamp(p.pos.x + (fx / f) * PAINT.ahead, p.pos.z + (fz / f) * PAINT.ahead, r));
      }
    }
    if (this.phase === 'wake') this.wait += dt; // next() brings the boss once this is up and no objective is running
    this.badgeT -= dt;
    if (this.badgeT <= 0) this.badge();
  }

  // Objectives.next during a chapter: true when the campaign took this turn (its boss, or waiting for paint or for the
  // boss). False lets a regular objective come (never a random boss: objectives.js skips those in a chapter): only
  // once the meter has reached the next gate.
  next() {
    if (this.phase === 'paint') {
      if (this.done < CAMPAIGN.gates && this.fill >= this.gate) return false;
      this.G.objectives.cooldown = CAMPAIGN.retry;
      return true;
    }
    // (In 'boss' with no boss up: it left without being beaten, so it comes again.)
    if ((this.phase === 'wake' && this.wait >= CAMPAIGN.wake) || this.phase === 'boss') this.startBoss();
    else this.G.objectives.cooldown = CAMPAIGN.retry;
    return true;
  }

  // The land's boss, as soon as there's a place for it: Magmadora needs open lava (the plane is flown there, as in a
  // Boss Rush), the others a spot ahead. After a while with no place, the land is rolled afresh.
  startBoss() {
    const G = this.G, o = G.objectives, kind = this.chapter.boss;
    if (o.current) return; // an objective under way finishes first
    if (this.chapter.siege) { o.bossLevel = this.bossLevel; o.startSiege(); this.phase = 'boss'; return; } // the planet itself
    const def = BOSSES[kind];
    let spot = bossSpot(G, def);
    if (!spot && (def.swim || def.sea) && this.tries * CAMPAIGN.retry >= 2) {
      const sea = findOpenSea(G, 6000, def.swim ? SERPENT.clear : undefined), p = G.player;
      if (sea) {
        const dx = sea.x - p.pos.x, dz = sea.z - p.pos.z, d = Math.max(1, Math.hypot(dx, dz)), back = Math.max(0, d - (def.swim ? 300 : 600));
        p.spawn(p.pos.x + (dx / d) * back, p.pos.z + (dz / d) * back, Math.atan2(-dx / d, -dz / d));
        spot = def.swim ? sea.setY(sea.y - 30) : sea;
      }
    }
    if (!spot) {
      this.tries++;
      o.cooldown = CAMPAIGN.retry;
      if (this.tries * CAMPAIGN.retry >= CAMPAIGN.reroll) { this.tries = 0; G.zones.enter(G.zones.index); G.zones.sinceZone = 0; }
      return;
    }
    this.tries = 0;
    o.bossLevel = this.bossLevel;
    o.start(o.makeBoss(kind, { mod: null, duo: false, spot }), 'boss');
    this.phase = 'boss';
  }

  // The chapter's boss level: its number, more in hard mode.
  get bossLevel() { return this.index + CAMPAIGN.level + (this.hard ? HARD.boss : 0); }

  // A regular objective done in a chapter: a big splash of paint round the plane. Returns the banner line.
  objective(forced) {
    if (this.phase !== 'paint') return null;
    this.done++;
    let line = null;
    if (!forced) {
      const p = this.G.player, before = this.fill;
      this.addPaint(this.paint.stamp(p.pos.x, p.pos.z, CAMPAIGN.splash));
      this.G.fx.confetti?.(p.pos.clone());
      const gain = Math.round((this.fill - before) * 100);
      if (gain > 0) line = `🎨 Paint splash +${gain}%`;
    }
    if (this.done >= CAMPAIGN.gates) this.wake();
    return line;
  }

  // Objectives.complete, when the chapter's boss goes down: the colour comes back and the chapter is won. Banner lines.
  cleared() {
    const G = this.G, p = G.player;
    this.phase = 'done';
    this.won = true; // won now: a crash in the lava while the banner shows can't take the clear away
    this.crashes = G.stats.crashes; // and the no-planes-lost star counts up to now
    this.finishT = CAMPAIGN.finish;
    this.pageT = CAMPAIGN.page; // the story page comes once the banner is done
    this.paint.restore(p.pos.x, p.pos.z);
    G.enemies.clearAll();
    G.audio.success();
    const soon = this.soonNext;
    return ['🌈 The colour is back!', this.chapter.outro, ...(soon ? [`That's the story so far: chapter ${this.index + 2}, ${soon.land}, is coming soon!`] : [])];
  }

  // Every clear ends with a story page: a diary entry from the sketchbook, shown on the lore card (no pause).
  givePage() {
    this.pageT = 0;
    const n = this.index + 1;
    this.G.finds?.showNote?.(this.chapter.page, `📖 Story page ${n}/${CHAPTERS.length} · age ${this.chapter.page.age}`);
    this.G.audio?.sparkle?.();
  }
  // Story pages you have: one for each chapter cleared, normal or hard (the Lore shelf).
  hasPage(c) { return this.stars(c.id) > 0 || this.stars(c.id, true) > 0; }

  // Chapter 8 won and its banner done: the ending. Home to the Meadowlands in full colour (the zone shift as in a free
  // flight), no enemies and no planes lost (player.js `free`), the credit cards, then THE END (update() calls endRun).
  credits() {
    const G = this.G;
    this.phase = 'credits';
    this.card = 0;
    this.creditT = 4; // the first card once the new land is forming
    this.paint.off();
    G.enemies.clearAll();
    G.enemies.calm(5);
    if (G.zones.index !== 0) G.zones.enter(0);
    const fresh = !this.save.finished;
    this.save.finished = true;
    store(this.save);
    if (fresh) G.hangar?.refresh?.();
    G.audio.cheer?.();
    this.badge(true);
  }

  // The run is over (main.js endRun): a won chapter keeps its stars. Lines for the Game Over card.
  record() {
    const ch = this.chapter, n = this.index + 1;
    if (!this.recorded) {
      this.recorded = true;
      this.got = this.won ? 1 + (this.clock <= ch.par ? 1 : 0) + ((this.crashes ?? this.G.stats.crashes) === 0 ? 1 : 0) : 0;
      this.newBest = this.got > this.stars(ch.id, this.hard);
      if (this.newBest) { (this.hard ? this.save.hard : this.save.stars)[ch.id] = this.got; store(this.save); }
      this.refresh();
    }
    const stars = '⭐'.repeat(this.got) + '☆'.repeat(3 - this.got);
    const hard = this.hard, nextOpen = this.won && this.unlocked(this.index + 1, hard), end = this.won && this.finale && !hard;
    const gold = hard && this.won && this.got === 3;
    return {
      title: end ? 'The End' : gold ? 'Gold Rank!' : this.won ? 'Chapter Clear!' : 'Game Over',
      line: `${hard ? '🔥 Hard · ' : ''}📖 Chapter ${n}: ${ch.title} · ${this.won ? `${stars} in ${fmt(this.clock)}` : `${Math.round(this.fill * 100)}% painted`}`,
      best: this.won ? `⭐ clear · ⭐ under ${fmt(ch.par)} · ⭐ no planes lost${hard ? ' · all 3 on hard: 🥇 gold' : ''}${this.newBest ? ' · new best!' : ''}`
        : `Best: ${'⭐'.repeat(this.stars(ch.id, hard)) || 'not cleared yet'}`,
      soon: end ? `🌈 Story complete! ⭐ ${this.totalStars} / ${PLAYABLE * 3} stars. 🔥 Hard mode is open on the chapter map.`
        : hard && this.won && this.finale ? `🔥 Hard run complete! 🥇 ${this.golds} / ${PLAYABLE} chapters at gold rank.`
        : this.won && this.soonNext ? `📖 The story so far ends here: chapter ${n + 1}, ${this.soonNext.land}, is coming soon!` : null,
      again: this.won ? (nextOpen ? 'NEXT CHAPTER' : 'PLAY AGAIN') : 'RETRY CHAPTER',
      nextIndex: this.won && nextOpen ? this.index + 1 : this.index,
      finale: end,
      hard,
    };
  }

  // ---------- the chapter map ----------

  buildMenu() {
    const btn = document.getElementById('campaign');
    btn?.addEventListener('click', () => this.open());
    const el = (this.el = document.createElement('div'));
    el.id = 'camp-panel';
    el.className = 'overlay menu-panel hidden';
    const card = document.createElement('div');
    card.className = 'card';
    const h = document.createElement('h2');
    h.textContent = '📖 Campaign';
    const sub = document.createElement('p');
    sub.className = 'panel-sub';
    sub.textContent = 'Grumbleglobe is stealing the colour from the lands. Fly over each land to paint it back: painting opens its objectives, and finishing them brings its boss.';
    this.list = document.createElement('div');
    this.list.className = 'camp-list';
    CHAPTERS.forEach((c, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'camp-chip';
      b.dataset.chapter = String(i);
      b.innerHTML = `<span class="camp-name">${i + 1}. ${c.title.toUpperCase()} <i class="camp-stars"></i></span><span class="camp-desc">${c.land} · ${bossShort(c)}</span>`;
      b.addEventListener('click', () => { if (this.unlocked(i, this.hardPick)) { this.close(); this.G.flyCampaign?.(i, this.hardPick); } });
      this.list.append(b);
    });
    this.total = document.createElement('p');
    this.total.className = 'mut-total';
    // Hard mode's switch: only once the story is complete (refresh shows it), so the map stays as it was until then.
    const hard = (this.hardBtn = document.createElement('button'));
    hard.type = 'button';
    hard.className = 'camp-hard hidden';
    hard.addEventListener('click', () => { this.hardPick = !this.hardPick; this.refresh(); });
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'panel-back';
    back.textContent = 'BACK';
    back.addEventListener('click', () => this.close());
    card.append(h, sub, hard, this.list, this.total, back);
    el.append(card);
    el.addEventListener('click', (e) => { if (e.target === el) this.close(); });
    document.addEventListener('keydown', (e) => {
      if (el.classList.contains('hidden')) return;
      if (e.code === 'Escape') { this.close(); e.preventDefault(); }
      e.stopPropagation(); // the game's keys sleep while the map is open; Enter and Space press the focused chapter
    }, true);
    document.body.append(el);
    this.refresh();
  }

  isOpen() { return !!this.el && !this.el.classList.contains('hidden'); }

  open() {
    const G = this.G;
    G.hangar?.close?.(); G.achievements?.close?.(); G.bossbook?.close?.(); G.postcards?.close?.(); G.gallery?.close?.(); G.controls?.close?.(); G.mutators?.close?.();
    this.opener = document.activeElement;
    this.refresh();
    this.el.classList.remove('hidden');
    const first = [...this.el.querySelectorAll('.camp-chip')].filter((c) => !c.disabled).pop();
    first?.focus({ preventScroll: true });
  }

  close() {
    if (!this.el || this.el.classList.contains('hidden')) return;
    this.el.classList.add('hidden');
    this.opener?.focus?.({ preventScroll: true });
    this.opener?.blur?.();
    this.opener = null;
  }

  refresh() {
    if (!this.finished) this.hardPick = false;
    const hard = this.hardPick;
    if (this.hardBtn) {
      this.hardBtn.classList.toggle('hidden', !this.finished);
      this.hardBtn.classList.toggle('on', hard);
      this.hardBtn.setAttribute('aria-pressed', String(hard));
      this.hardBtn.textContent = hard ? '🔥 HARD MODE: ON · smarter enemies, tougher bosses' : '🔥 HARD MODE: OFF';
    }
    this.el?.classList.toggle('hard', hard);
    this.el?.querySelectorAll('.camp-chip').forEach((b) => {
      const i = Number(b.dataset.chapter), c = CHAPTERS[i], s = this.stars(c.id, hard), open = this.unlocked(i, hard);
      b.disabled = !open;
      b.classList.toggle('soon', !!c.soon);
      b.classList.toggle('done', s > 0);
      b.querySelector('.camp-stars').textContent = c.soon ? 'COMING SOON' : !open ? '🔒' : hard && s === 3 ? '🥇 GOLD' : s ? '⭐'.repeat(s) + '☆'.repeat(3 - s) : 'NEW';
    });
    if (this.total) this.total.textContent = hard ? `🔥 Hard mode · 🥇 ${this.golds} / ${PLAYABLE} gold · three stars on hard is gold rank`
      : `⭐ ${this.totalStars} / ${PLAYABLE * 3} stars · ${PLAYABLE < CHAPTERS.length ? `${PLAYABLE} of ${CHAPTERS.length} chapters ready` : this.finished ? '🌈 story complete' : `${CHAPTERS.length} chapters`}`;
    const btn = document.getElementById('campaign');
    if (btn) btn.textContent = this.totalStars ? `📖 CAMPAIGN · ⭐ ${this.totalStars}` : '📖 CAMPAIGN';
  }

  // The HUD pill: "📖 Ch 1 · 🎨 12% · 🎯 1/4 at 25%" (the next objective), then the boss, then the win.
  badge(now) {
    this.badgeT = 0.25;
    const b = document.getElementById('camp-badge');
    if (!b) return;
    b.classList.toggle('hidden', !this.on);
    if (!this.on) { if (now) b.textContent = ''; return; }
    const ch = `${this.hard ? '🔥 ' : ''}📖 Ch ${this.index + 1}`;
    const k = `🎯 ${Math.min(this.done + 1, CAMPAIGN.gates)}/${CAMPAIGN.gates}`;
    const next = this.fill >= this.gate ? `${k} now` : `${k} at ${Math.round(this.gate * 100)}%`;
    b.textContent = this.phase === 'paint' ? `${ch} · 🎨 ${Math.floor(this.fill * 100)}% · ${next}`
      : this.phase === 'credits' ? '🌈 The End' : this.phase === 'done' ? `${ch} · 🌈 clear!` : `${ch} · 💀 ${bossShort(this.chapter)}`;
  }
}

// The wash is on only in a chapter (a stray value after a reload would gray out a free flight).
WASH.value = 0;

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(STORE_KEY) || '{}'), stars = {};
    for (const c of CHAPTERS) { const s = d?.stars?.[c.id]; if (Number.isInteger(s) && s >= 1 && s <= 3) stars[c.id] = s; }
    const hard = {};
    for (const c of CHAPTERS) { const s = d?.hard?.[c.id]; if (Number.isInteger(s) && s >= 1 && s <= 3) hard[c.id] = s; }
    const played = {};
    for (const c of CHAPTERS) { const l = d?.played?.[c.id]; if (Array.isArray(l)) played[c.id] = l.filter((t) => typeof t === 'string').slice(0, 12); }
    return { stars, hard, played, finished: d?.finished === true };
  } catch { return { stars: {}, hard: {}, played: {}, finished: false }; }
}

function store(save) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(save)); } catch { /* private mode: the stars just aren't kept */ }
}
