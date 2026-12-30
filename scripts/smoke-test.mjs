// Smoke test for the built game: serves dist/ (with no network access), boots it in headless
// Chromium, then fast-forwards the simulation through objectives, persuasion, world mutations
// and a boss fight. Fails on any page error or console error.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const dist = new URL('../dist/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.txt': 'text/plain' };

const server = createServer(async (req, res) => {
  let path = normalize(join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!path.startsWith(dist)) { res.writeHead(403).end(); return; }
  if (path.endsWith('/')) path = join(path, 'index.html');
  try {
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

const launch = () => chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const browser = await launch();
// The short-lived side contexts (phones, the desktop bridge, the trophy room, the album...) run in a browser of their
// own. In headless Chromium every frame is drawn on the CPU (SwiftShader) in one GPU process per browser, so while the
// main page flew live frames each side page's boot queued its WebGL setup behind them: one 15-19 s stall per load
// (0.7 s when the main page was held), 16-25 s per goto or reload, one past the 30 s limit on #188. A second browser
// has its own GPU process. Contexts are separate either way (storage, clock, viewport), so the checks see the same pages.
const sideBrowser = await launch();
const errors = [];
let failed = false;

// Repeatable randomness. The game rolls Math.random for everything: the world seed at boot, every zone's new landscape,
// enemy spawns, objective picks, power-ups. With real randomness each run flew a different world, so a check that
// needs, say, a cave dome ahead or dry land under the X failed now and then, a different one each run. In the test,
// Math.random is a seeded generator instead, and it is seeded again at the start of every page.evaluate (a different
// seed each call, worked out from the run's seed, the page and the call's number), so frames that run between two
// calls in real time can't shift the rolls the next check sees. SMOKE_SEED=<n> flies another world; SMOKE_SEED=random
// picks one and prints it, so a failure it finds can be replayed.
const SEED = process.env.SMOKE_SEED === 'random' ? (Math.random() * 2 ** 32) >>> 0 : (Number(process.env.SMOKE_SEED) || 20261124) >>> 0;
console.log(`Smoke test seed: ${SEED} (replay with SMOKE_SEED=${SEED})`);
const mix = (...xs) => { let h = 0x811c9dc5; for (const x of xs) { h = Math.imul(h ^ (x >>> 0), 0x01000193); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; } return h >>> 0; };
let pages = 0;
// Timings: every Playwright call a check makes (evaluate, waits, navigation, clicks) is timed and added up by the line of
// the test that made it, so a slow or timed-out run says where its minutes went (printed at the end, pass or fail).
const T0 = Date.now();
const prof = new Map();
let PROF_FROM = Infinity; // lines above the first check are the harness (seeding, guard): set where the checks start
const callerLine = () => {
  for (const l of new Error().stack.split('\n')) {
    const m = l.match(/smoke-test\.mjs:(\d+):\d+/);
    if (m && +m[1] >= PROF_FROM) return +m[1];
  }
  return 0;
};
const timed = (obj, name) => {
  const f = obj[name].bind(obj);
  obj[name] = async (...args) => {
    const line = callerLine(), t = Date.now();
    try { return await f(...args); } finally {
      const e = prof.get(line) || { ms: 0, n: 0, name };
      e.ms += Date.now() - t; e.n++; prof.set(line, e);
    }
  };
};
const printTimings = () => {
  const total = Date.now() - T0, rows = [...prof].sort((a, b) => b[1].ms - a[1].ms);
  const inCalls = rows.reduce((s, [, e]) => s + e.ms, 0);
  console.log(`Smoke test time: ${(total / 1000).toFixed(1)} s (${(inCalls / 1000).toFixed(1)} s in page calls). Slowest lines:`);
  for (const [line, e] of rows.slice(0, 25)) console.log(`  ${(e.ms / 1000).toFixed(1).padStart(7)} s  line ${line}  ${e.name} x${e.n}`);
};
const seedRandom = async (page) => {
  const pageNo = ++pages;
  await page.addInitScript((s) => {
    let a = s >>> 0;
    const rand = () => { // mulberry32
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    Object.defineProperty(Math, 'random', { value: rand, writable: true, configurable: true });
    // Flight School (tutorial.js) opens a first-ever flight; the checks fly as a returning player. Its own check
    // (LESSON, below) clears this and runs the lesson on purpose.
    try { localStorage.setItem('landed.lesson', '1'); } catch { /* no storage: no lesson anyway */ }
    Object.defineProperty(window, '__smokeSeed', { value: (n) => { a = n >>> 0; } });
    // A page's own seed, so a check can start its own stream from it (see the boss loop) without rolling from this one.
    Object.defineProperty(window, '__smokeBase', { value: s >>> 0 });
    // Side streams for code whose rolls are paced by a real clock (the music picks its next notes by the audio clock,
    // timers fire on real time): wrapped with __smokeAside, it rolls from its own stream, so how fast the machine ran
    // can't shift the main stream. Each wrapped function gets a stream of its own, keyed by its name, so the real-time
    // rolls of the music and the timers can't shift the rolls of the set pieces either (they share one stream before,
    // and a set piece's spot or a gumball's bounce changed from run to run).
    const stream = (seed) => {
      let b = seed >>> 0;
      return () => {
        b = (b + 0x6d2b79f5) | 0;
        let t = Math.imul(b ^ (b >>> 15), 1 | b);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    };
    const keyed = (name) => { let h = (s ^ 0x9e3779b9) >>> 0; for (const ch of name) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0; return stream(h); };
    const asideCall = (f, self, args, gen) => { const main = Math.random; Math.random = gen; try { return f.apply(self, args); } finally { Math.random = main; } };
    Object.defineProperty(window, '__smokeAside', {
      value: (obj, name) => { const f = obj[name], gen = keyed(name); obj[name] = function (...args) { return asideCall(f, this, args, gen); }; },
    });
    // Timers fire on real time too (a boss's follow-up orbs, firework bursts, the opening tips): they roll aside.
    const setT = window.setTimeout.bind(window);
    const timerGen = keyed('setTimeout');
    window.setTimeout = (cb, ms, ...rest) => (typeof cb === 'function' ? setT((...x) => asideCall(cb, window, x, timerGen), ms, ...rest) : setT(cb, ms, ...rest));
    // Held frames: while F.hold is set, the game's requestAnimationFrame callbacks wait (no real-time step or render),
    // so only the test's own G.step calls move the world. F.onStart (a seed) holds them from the Fly click on, and
    // reseeds just before the game's own click handler rolls the first flight.
    const F = { hold: false, onStart: null };
    Object.defineProperty(window, '__smokeFrames', { value: F });
    const raf = window.requestAnimationFrame.bind(window);
    // Real-time frames step the game by however much time passed, so whatever they roll comes from the side stream.
    const frameGen = keyed('requestAnimationFrame');
    window.requestAnimationFrame = (cb) => raf(function tick(t) { if (F.hold) raf(tick); else asideCall(cb, window, [t], frameGen); });
    document.addEventListener('click', (e) => {
      if (F.onStart === null || !e.target?.closest?.('#start')) return;
      a = F.onStart >>> 0;
      F.onStart = null;
      F.hold = true;
    }, true);
  }, mix(SEED, pageNo, 0));
  // page.evaluate(fn, arg) runs `async (arg) => { reseed; return fn(arg) }` instead: one call, so no frame can come
  // between the reseed and the check. Playwright sends String(fn) to the page, so the wrapper only needs its text.
  const evaluate = page.evaluate.bind(page);
  let call = 0;
  page.evaluate = (fn, arg) => {
    if (typeof fn !== 'function') return evaluate(fn, arg);
    const src = `async (arg) => { window.__smokeSeed?.(${mix(SEED, pageNo, ++call)}); return (${fn.toString()})(arg); }`;
    const wrapped = () => {};
    wrapped.toString = () => src;
    return evaluate(wrapped, arg);
  };
};

try {
  // Every page records page and console errors, and gets no network beyond the local server.
  const guard = async (page) => {
    await seedRandom(page);
    // Sky traffic (traffic.js), wind rivers (windrivers.js), switch gates (switchgates.js) and the foes.js enemies roam every land (or theirs): off while other systems are measured;
    // their own checks turn them on. Boot on a plain day: on Dec 24-26 the Christmas snow day (secrets.js) changed the
    // first flight's weather, and every check after it flew another world. The date checks pass their own dates, and the
    // reload check below (sessionStorage smokeRealDate) boots on the page clock's date.
    await page.addInitScript(() => { window.__smokeNoTraffic = true; window.__smokeNoRivers = true; window.__smokeNoGates = true; window.__smokeNoBabies = true; window.__smokeNoFoes = true;
      try { if (!sessionStorage.getItem('smokeRealDate')) window.__smokeBootDate = '2026-07-14T12:00:00'; } catch { /* no storage */ } });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      // External requests are blocked on purpose (see below); only local failures count.
      if (m.text().startsWith('Failed to load resource') && !(m.location().url || '').startsWith(origin)) return;
      errors.push(`console: ${m.text()}`);
    });
    // The release must not depend on the network (the web font is optional and has a fallback).
    await page.route('**/*', (route) => (route.request().url().startsWith(origin) ? route.continue() : route.abort()));
    // Loads under a busy CPU can be slow: a 60 s navigation limit, so a slow runner fails on a check, not on a reload.
    page.setDefaultNavigationTimeout(60000);
    for (const m of ['evaluate', 'waitForFunction', 'goto', 'reload', 'waitForTimeout', 'click', 'isVisible']) timed(page, m);
    return page;
  };
  PROF_FROM = +new Error().stack.match(/smoke-test\.mjs:(\d+)/)[1];
  const page = await guard(await browser.newPage({ viewport: { width: 1024, height: 640 } }));
  // Every context after the main page's comes from sideBrowser (see there). While one is open, the main page's live
  // frames are held, so how far the main flight gets in real time doesn't hang on how fast the side checks ran: the
  // checks after them (thermals, set pieces, baby planes) were tuned on the world the main page is in, and with the
  // side pages faster the main page flew further and they saw another one. Its hold goes back as it was when the last
  // side context closes. A string evaluate, so it isn't a check's call and shifts no reseed.
  {
    // Neither call is waited on: the main page runs them in order after the frame it's drawing (up to 2-3 s each), the
    // same frame either way, and no other call reaches the main page until the side context is closed.
    let open = 0, held = Promise.resolve(false);
    const fail = (e) => { errors.push(`test: main page frame hold: ${e.message}`); return false; };
    browser.newContext = async (...a) => {
      if (open++ === 0) held = page.evaluate('(() => { const F = window.__smokeFrames, h = F.hold; F.hold = true; return h; })()').catch(fail);
      const ctx = await sideBrowser.newContext(...a);
      const close = ctx.close.bind(ctx);
      ctx.close = async (...b) => {
        try { return await close(...b); } finally {
          if (--open === 0) { const h = await held; page.evaluate(`window.__smokeFrames.hold = ${h}`).catch(fail); }
        }
      };
      return ctx;
    };
  }

  await page.goto(origin + '/');
  await page.waitForFunction(() => window.G && window.G.terrain.chunks.size > 20, null, { timeout: 30000 });
  // No surprise hidden finds while other systems are measured. Sky islands are solid, but the checks below were tuned
  // flying through where they float: they pass through them, and the sky island check (last) turns them back on. (One
  // call: each page.evaluate reseeds from its call number, so an extra call would shift every check after it.)
  await page.evaluate(() => { window.G.finds.off = true; window.G.terrain.solidIslands = false; });
  // Crater and runway-pad rebuilds stop once DIRTY_MS of wall-clock time is spent in a pass (terrain.js update), and the
  // ground height checks read comes from the rebuilt chunks. So a slow or busy CI machine rebuilt fewer chunks per step
  // and the same simulated flight met different ground ("runways that end flatten no ground for good" and anything
  // that shot the ground first). In the test, the clock stands still during terrain.update, so each pass rebuilds its
  // full DIRTY_MAX chunks whatever the machine's speed; the cap on chunks per pass is the game's own. Likewise the
  // music, which rolls Math.random whenever the audio clock (real time) says the next note is due, rolls from a side
  // stream, so it can't shift the rolls the simulation sees.
  await page.evaluate(() => {
    const T = window.G.terrain, update = T.update.bind(T);
    T.update = (...args) => {
      // Whatever performance.now is right now (Playwright's fake clock replaces it later on), put back afterwards.
      const had = Object.getOwnPropertyDescriptor(performance, 'now'), t = performance.now();
      try { Object.defineProperty(performance, 'now', { value: () => t, configurable: true, writable: true }); } catch { return update(...args); }
      try { return update(...args); } finally { if (had) Object.defineProperty(performance, 'now', had); else delete performance.now; }
    };
    window.__smokeAside(window.G.audio, 'update'); // the music rolls its notes when the audio clock says it's time
    // The Autumn Woods' windmill (land 2, flown through by many early checks) stays out of them until its own check sets
    // __smokeMill, like the hidden finds above: no tower in the way of a boss fight, no rolls taken from the stream those
    // checks were tuned on. Once on, it rolls its spot and its leaves aside.
    // Canyon Country's trestle (land 3) does the same with __smokeTrestle, and the Candy Kingdom's gumball machine with
    // __smokeGumball (its gumballs' colours and the chute's aim roll aside too), the Dune Sea's caravan with
    // __smokeCaravan, the Meadowlands' barn (land 0, flown by nearly every check) with __smokeBarn, and the Giant's
    // Garden watering can with __smokeCan, the Salt Mirror's flamingos with __smokeFlock, the Cloud Kingdom's harp with __smokeHarp,
    // Low Orbit's space station with __smokeStation, the Neon Grid's gate with __smokeNeon and the Stratosphere's balloon
    // with __smokeBalloon, the Gas Giant's jellyfish with __smokeJelly, the Sunken Reef's wreck with __smokeWreck and the Alien
    // World's mothership with __smokeSaucer, Blockland's roller coaster with __smokeCoaster, the Sky Islands' gondola with
    // __smokeGondola, the Hollow Peaks' sleeping giant with __smokeGiant, the Crystal Caverns' singing geode with
    // __smokeGeode, Metropolis' clock tower with __smokeClock, the Meteor Belt's café with __smokeCafe, Grumbleglobe's
    // stadium with __smokeBowl, Planet Pebble's carousel with __smokeCarousel and Ringworld's gyroscope with __smokeSpinkeeper.
    const SP = window.G.zones.setPieces;
    for (const [up, place, flag] of [['updateMill', 'placeMill', '__smokeMill'], ['updateTrestle', 'placeTrestle', '__smokeTrestle'], ['updateGumball', 'placeGumball', '__smokeGumball'], ['updateCaravan', 'placeCaravan', '__smokeCaravan'], ['updateBarn', 'placeBarn', '__smokeBarn'], ['updateCan', 'placeCan', '__smokeCan'], ['updateFlock', 'placeFlock', '__smokeFlock'], ['updateHarp', 'placeHarp', '__smokeHarp'], ['updateStation', 'placeStation', '__smokeStation'], ['updateNeon', 'placeNeon', '__smokeNeon'], ['updateBalloon', 'placeBalloon', '__smokeBalloon'], ['updateJelly', 'placeJelly', '__smokeJelly'], ['updateWreck', 'placeWreck', '__smokeWreck'], ['updateSaucer', 'placeSaucer', '__smokeSaucer'], ['updateCoaster', 'placeCoaster', '__smokeCoaster'], ['updateGondola', 'placeGondola', '__smokeGondola'], ['updateGiant', 'placeGiant', '__smokeGiant'], ['updateGeode', 'placeGeode', '__smokeGeode'], ['updateClock', 'placeClock', '__smokeClock'], ['updateCafe', 'placeCafe', '__smokeCafe'], ['updateBowl', 'placeBowl', '__smokeBowl'], ['updateCarousel', 'placeCarousel', '__smokeCarousel'], ['updateSpinkeeper', 'placeSpinkeeper', '__smokeSpinkeeper']]) {
      const f = SP[up];
      SP[up] = function (dt) { if (window[flag]) return f.call(this, dt); };
      for (const k of [place, up]) window.__smokeAside(SP, k);
    }
    window.__smokeAside(SP, 'spawnGumball');
    // The two newest lands' landmarks (hollowtemple.js: the Haunted Hollow's Lantern Tree, the Lost Temple's rolling
    // stones) stay out of the checks the same way, until their own check sets __smokeHollow and __smokeTemple.
    const HT = window.G.zones.hollowTemple;
    for (const [up, place, flag] of [['updateTree', 'placeTree', '__smokeHollow'], ['updateTemple', 'placeTemple', '__smokeTemple']]) {
      const f = HT[up];
      HT[up] = function (dt) { if (window[flag]) return f.call(this, dt); };
      for (const k of [place, up]) window.__smokeAside(HT, k);
    }
  });
  // The first gift shows up within 25 s of a fresh flight (was 40 s), so new players meet power-ups early.
  const firstPowerupTimer = await page.evaluate(() => {
    const t = window.G.powerups.timer;
    window.G.powerups.timer = 40; // the checks below were timed with the old 40 s first gift; keep them measuring what they did
    return t;
  });
  // In a browser (no desktop bridge) the desktop-only Quit / Fullscreen buttons stay hidden.
  const desktopShown = () => [...document.querySelectorAll('.desktop-row, .desktop-quit, .desktop-fs')].filter((el) => el.getClientRects().length).length;
  const browserDesktop = { count: await page.evaluate(() => document.querySelectorAll('.desktop-quit').length), shown: await page.evaluate(desktopShown) };
  // Controls: keyboard rows with a mouse, touch rows on a phone (the phone side is in the phone HUD context below), in the
  // Controls menu and in the title card's one-line tip. Read from the styles, since the menu itself starts closed.
  const titleRows = () => {
    const shown = (el) => !!el && getComputedStyle(el).display !== 'none';
    const secs = [...document.querySelectorAll('#controls-panel .ctl-section')];
    return {
      touch: shown(secs.find((d) => d.classList.contains('touch-rows'))) && shown(document.querySelector('#title .ctl-tip.touch-rows')),
      keys: secs.some((d) => d.classList.contains('key-rows') && d.textContent.includes('climb') && shown(d)) && shown(document.querySelector('#title .ctl-tip.key-rows')),
    };
  };
  // The Controls menu: 🎮 CONTROLS on the title card opens it with every section, Escape closes it without taking off.
  // It rolls no dice, so it runs as a plain expression: a function would take the next seed (see page.evaluate above)
  // and move every later check on this page onto new rolls.
  const ctlMenu = await page.evaluate(`(${() => {
    const G = window.G, btn = [...document.querySelectorAll('#title .menu-btn')].find((b) => b.textContent.includes('CONTROLS'));
    btn?.click();
    const P = document.getElementById('controls-panel'), open = !!P && P.checkVisibility();
    const heads = [...P.querySelectorAll('h3')].map((h) => h.textContent);
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
    return { btn: !!btn, open, heads: heads.length, photo: heads.some((h) => h.includes('Photo Mode')), closed: !P.checkVisibility(), started: G.started,
      pauseBtn: !!document.querySelector('#pause .controls-btn'), oldRows: document.querySelectorAll('#title .controls').length };
  }})()`);
  const desktopTitleRows = await page.evaluate(titleRows);
  // Secrets, part 1 (the rest is at the end): click the title 7 times before take-off. Six isn't enough.
  const secretsReport = {};
  await page.evaluate(() => window.G.secrets.reset()); // a clean slate, whatever today's date found at boot
  // Real click events, sent in-page: Playwright's own clicks can stall for seconds while the terrain builds, and the
  // clicks have to come within 1.5 s of each other.
  // All seven in one call: six, a look (not found yet), then the seventh. Two calls let a busy runner stretch the gap
  // between the sixth and seventh click past the 1.5 s the title allows, and the streak started again.
  secretsReport.sixClicks = await page.evaluate(() => {
    const logo = document.getElementById('logo');
    for (let i = 0; i < 6; i++) logo.click();
    const six = window.G.secrets.found.has('tinkerer');
    logo.click();
    return six;
  });
  // (Two spare calls: the clicks were three calls before, and each call's seed comes from its number, see above.)
  await page.evaluate(() => 0);
  await page.evaluate(() => 0);
  secretsReport.title = await page.evaluate(() => ({
    found: window.G.secrets.found.has('tinkerer'), rolled: document.getElementById('logo').classList.contains('roll'),
    toast: document.getElementById('secret-toast').classList.contains('show') && document.getElementById('secret-toast').textContent,
    count: document.getElementById('secrets-count').textContent,
  }));
  // From the Fly click until the long simulated report below is done, real-time frames are held: how many ran between
  // the click and the report changed where the plane was, and so what ground lay under each check (a drone placed
  // 120 m ahead sometimes sat inside a hill). The report steps the simulation itself.
  await page.evaluate((s) => { window.__smokeFrames.onStart = s; }, mix(SEED, 0xf1, 0));
  await page.click('#start');
  await page.evaluate(async () => {
    window.POWERUPS_FOR_TEST = (await import('./src/powerups.js')).POWERUPS;
    window.OBJ_FOR_TEST = await import('./src/objectives.js');
    window.BOSSES_FOR_TEST = (await import('./src/enemies.js')).BOSSES;
    window.PACE_FOR_TEST = (await import('./src/enemies.js')).PACE;
    window.BOSS_MOVES_FOR_TEST = (await import('./src/bossmoves.js')).MOVES;
    window.MINE_FOR_TEST = (await import('./src/enemies.js')).MINE;
    window.TOAD_FEET_FOR_TEST = (await import('./src/models.js')).TOAD_FEET;
    window.DRAGON_FEET_FOR_TEST = (await import('./src/models.js')).DRAGON_FEET;
    window.SPIDER_FEET_FOR_TEST = (await import('./src/models.js')).SPIDER_FEET;
    window.MECH_FEET_FOR_TEST = (await import('./src/models.js')).MECH_FEET;
    window.HERMIT_FEET_FOR_TEST = (await import('./src/models.js')).HERMIT_FEET;
    window.BOUND_FOR_TEST = (await import('./src/bossmoves.js')).BOUND;
    window.DRIVE_FOR_TEST = (await import('./src/bossmoves.js')).DRIVE;
    window.QUESTS_FOR_TEST = await import('./src/quests.js');
    window.WORLD_FOR_TEST = await import('./src/world.js');
  });

  // A run starts with three lives, shown as hearts on the HUD.
  const livesAtStart = await page.evaluate(() => { window.G.step(1 / 30); return { lives: window.G.player.lives, hearts: document.getElementById('lives').textContent, over: window.G.gameOver }; });

  const report = await page.evaluate(async () => {
    const G = window.G;
    const step = (n) => { for (let i = 0; i < n; i++) { G.player.invuln = 99; G.step(1 / 30); } };
    const out = {};
    // Lives aren't what these checks are about (several crash on purpose): spare planes until the lives checks near the end.
    G.player.lives = 1e6;
    step(150);
    out.firstObjective = G.objectives.current?.type;
    out.musicPlaying = !!G.audio.music && G.audio.music.chordIndex > 0;
    out.engineGain = G.audio.engGain ? G.audio.engGain.gain.value : 0;
    out.musicSection = G.audio.music?.section && { ...G.audio.music.section, motif: undefined };

    // Music variation: every zone's mood exists, each mood has 3+ four-chord progressions, and rolling 300
    // sections never repeats a progression back to back, uses 3+ textures, and keys stay one small step from home.
    {
      const { MOODS, PADS, pickSection } = await import('./src/music.js');
      const { ZONES } = await import('./src/zones.js');
      const res = (out.music = { missing: ZONES.filter((z) => !MOODS[z.mood]).map((z) => z.name), moods: Object.keys(MOODS).length, bad: [] });
      for (const [name, m] of Object.entries(MOODS)) {
        if (m.progs.length < 3 || m.progs.some((p) => p.length !== 4 || p.some((c) => c.length !== 4))) res.bad.push(`${name}: progressions`);
        if (m.pads.length < 2 || m.pads.some((p) => !PADS[p])) res.bad.push(`${name}: pads`);
        let s = pickSection(name, null);
        if (s.progression !== 0 || s.shift !== 0 || s.pad !== 'home') res.bad.push(`${name}: signature section`);
        const textures = new Set([s.texture]);
        let keyChanges = 0;
        for (let i = 0; i < 300; i++) {
          const n = pickSection(name, s);
          if (n.progression === s.progression) res.bad.push(`${name}: progression repeated`);
          if (![0, 2, -2, 5, -5].includes(n.shift) || (s.shift && n.shift && n.shift !== s.shift)) res.bad.push(`${name}: key wandered ${s.shift} -> ${n.shift}`);
          if (n.root !== m.root + n.shift) res.bad.push(`${name}: root`);
          if (n.shift !== s.shift) keyChanges++;
          textures.add(n.texture);
          s = n;
        }
        if (textures.size < 3) res.bad.push(`${name}: only ${textures.size} textures`);
        if (!keyChanges) res.bad.push(`${name}: never changed key`);
      }
      res.bad = [...new Set(res.bad)];
    }

    // Persuasion pacing: however much neglect piles up, tactics come at least 15 s of real time apart.
    {
      const s0 = G.persuasion.stage;
      for (let k = 0; k < 150; k++) { G.persuasion.neglect = 1e4; step(1); } // 5 s
      out.persuasionPaced = G.persuasion.stage - s0;
    }

    // New players get longer before the first nudge: 26 s of neglect during the first 3 objectives, 20 s after.
    {
      const O = G.objectives, done = O.completed;
      out.persuasionFirst = [0, 2, 3, 7].map((n) => { O.completed = n; return G.persuasion.firstNeglect(); });
      O.completed = done;
    }

    // Ignore the objective until persuasion gives up and awards the participation trophy (skipping the cooldown).
    let stages = 0;
    for (let k = 0; k < 40 && G.objectives.completed === 0; k++) { G.persuasion.neglect = 1e4; G.persuasion.lastEscalate = -1e4; step(2); stages = Math.max(stages, G.persuasion.stage); }
    out.persuasionStages = stages;
    out.completedAfterTrophy = G.objectives.completed;

    // Persuasion, every tactic: applied to a live hoop, run for a bit, then cleaned up by reset(). Nothing it put in
    // the scene or on the objective card may stay behind, and the camera, wind and edge arrow go back to normal.
    {
      const { TACTICS } = await import('./src/persuasion.js');
      const P = G.persuasion, p = G.player, card = document.getElementById('objective');
      const hoop = () => {
        if (G.objectives.current) G.objectives.current.dispose(G);
        G.objectives.current = null;
        G.objectives.startType('hoop');
        return G.objectives.current;
      };
      let obj = hoop();
      const cardKids = card.childElementCount, added = [], add = G.scene.add;
      const res = (out.tactics = { total: TACTICS.length, applied: 0, skipped: [], errors: [], peeked: false, hudLine: false });
      for (const t of TACTICS) {
        if (G.objectives.current !== obj) obj = hoop(); // a teleported hoop may have been flown through
        P.reset(obj);
        if (!t.can(obj, P)) { res.skipped.push(t.id); continue; } // e.g. hints: the hoop has none
        p.pos.y = p.prevPos.y = Math.max(G.terrain.surfaceHeight(p.pos.x, p.pos.z), G.world.seaLevel) + 200;
        try {
          G.scene.add = function (...o) { added.push(...o); return add.apply(this, o); };
          const r = t.apply(G, obj, P) || null;
          delete G.scene.add;
          if (r && (r.update || r.dispose)) P.effects.push(r);
          for (let i = 0; i < 20; i++) {
            step(1);
            if (G.camPeek?.w > 0) res.peeked = true;
            if (card.childElementCount > cardKids) res.hudLine = true;
          }
          P.reset(obj);
          res.applied++;
        } catch (e) { delete G.scene.add; res.errors.push(`${t.id}: ${e.message}`); }
      }
      // The light pillar stands on the ground and reaches an objective floating far above it (cloud and island lands put
      // the ground hundreds of metres down): its full-strength part (below the top 30% fade) passes the objective.
      {
        const beamT = TACTICS.find((t) => t.id === 'beam'), at = p.pos.clone();
        const ground = Math.max(G.terrain.surfaceHeight(at.x, at.z), G.world.seaLevel);
        at.y = ground + 1500;
        const mark = [], add0 = G.scene.add;
        G.scene.add = function (...o) { mark.push(...o); return add0.apply(this, o); };
        const r = beamT.apply(G, { target: () => at }, P);
        delete G.scene.add;
        r.update(0.1);
        const m = mark[0];
        res.pillar = { onGround: Math.abs(m.position.y - ground) < 0.5, solidTop: Math.round(m.position.y + m.scale.y * 0.7), target: Math.round(at.y), faded: !!m.material.alphaMap };
        r.dispose();
      }
      res.leftovers = added.filter((o) => o.parent).map((o) => o.type);
      res.clean = card.childElementCount === cardKids && G.camPeek == null && G.ui.edgeArrow === 0 && p.wind.lengthSq() === 0;
      P.reset(null);
      G.objectives.current?.dispose(G);
      G.objectives.current = null;
    }

    // Guidance and the success card: the first hoop sits ahead, a faint arrow points at an off-screen objective, the
    // first objectives charge no hint fee, par times, the 4-line banner, and a spare plane for beating a boss.
    {
      const O = G.objectives, p = G.player, celebrate = G.mutations.celebrate, has = G.powerups.has, cooldown = O.cooldown;
      const res = (out.guide = { firstHoop: [], markerSeen: 0 });
      const drop = () => { if (O.current) { O.current.dispose(G); O.current = null; } G.persuasion.reset(null); };
      const start = (type, completed = 1) => { drop(); O.completed = completed; O.startType(type); return O.current; };
      const lines = () => [...document.querySelectorAll('#banner li')].map((l) => l.textContent);
      const finish = (obj, { t = 30, stage = 0, completed = O.completed, forced = false } = {}) => {
        obj.t = t; G.persuasion.stage = stage; O.completed = completed; G.zones.sinceZone = 1;
        const s0 = G.score;
        O.complete(forced);
        return { gain: G.score - s0, lines: lines(), title: document.querySelector('#banner h1').textContent };
      };
      O.cooldown = 1e9;
      G.mutations.celebrate = () => []; // no world changes (and no zone change) unless a check asks for them
      // 20 first hoops: within 20° of straight ahead, 300-450 m away, and on screen.
      for (let k = 0; k < 20; k++) {
        const ring = start('hoop', 0).target();
        const f = p.forward.clone().setY(0).normalize(), d = ring.clone().sub(p.pos).setY(0);
        res.firstHoop.push({ deg: +(f.angleTo(d) * 180 / Math.PI).toFixed(1), dist: Math.round(d.length()) });
        G.step(1 / 30);
        if (document.getElementById('marker').style.display === 'block') res.markerSeen++;
      }
      // Off screen behind the plane with no arrow unlocked: a faint arrow, no label. Persuasion steps make it normal, then big.
      G.powerups.has = () => false; // no power-up changes the arrow
      const arrowAt = (level) => {
        G.ui.edgeArrow = level; G.ui.showDistance = true;
        O.current.target().copy(p.pos).addScaledVector(p.forward, -300);
        p.invuln = 99; G.step(1 / 30);
        const a = document.getElementById('edge-arrow');
        return { shown: a.style.display === 'block', faint: a.classList.contains('faint'), big: a.classList.contains('big'), label: a.querySelector('span').textContent };
      };
      start('hoop');
      res.arrow = [0, 1, 2].map(arrowAt);
      G.ui.edgeArrow = 0; G.ui.showDistance = false;
      G.powerups.has = has;
      // Hint fee: waived for the first 3 objectives of a run, charged from then on.
      res.feeFree = finish(start('hoop'), { stage: 2, completed: 0 });
      res.feeFree2 = finish(start('hoop'), { stage: 2, completed: 2 });
      res.feePaid = finish(start('hoop'), { stage: 2, completed: 3 });
      // Par: the hoop's card shows "Par 12 s" until 12 s pass; done at 10 s earns the bonus, at 14 s not.
      let obj = start('hoop');
      G.step(1 / 30);
      res.par = { card: document.getElementById('obj-par').textContent, hoop: obj.par };
      // Counts down in whole seconds, rounded up; red (hurry) only in the last 3 s.
      const parEl = document.getElementById('obj-par');
      res.par.hurryEarly = parEl.classList.contains('hurry');
      obj.t = 10.5; G.step(1 / 30);
      res.par.late = { card: parEl.textContent, hurry: parEl.classList.contains('hurry') };
      obj.t = 12.5; G.step(1 / 30);
      res.par.cardAfter = parEl.textContent;
      // Beating par: "UNDER PAR!" on a gold-framed banner; missing it, the usual banner with no frame.
      const gold = () => document.getElementById('banner').classList.contains('gold');
      res.par.at10 = finish(obj, { t: 10 });
      res.par.at10.gold = gold();
      res.par.at14 = finish(start('hoop'), { t: 14 });
      res.par.at14.gold = gold();
      res.par.timed = start('timed').par;
      // Hold The Line runs on its wave clocks: no par line on its card, and no speed bonus however it ends.
      obj = start('survive');
      G.step(1 / 30);
      res.par.survive = { par: obj.par, card: document.getElementById('obj-par').textContent, done: finish(obj, { t: 1 }).lines.join() };
      // The banner: 4 world changes show the first and "+3 more", and it leaves within 3.6 s (still up at 3 s).
      G.mutations.celebrate = () => ['The trees are blue now.', 'Gravity is optional.', 'Clouds got bigger.', 'Sheep learned to fly.'];
      res.four = finish(start('hoop'));
      for (let i = 0; i < 90; i++) { p.invuln = 99; G.step(1 / 30); }
      res.four.showAt3s = document.getElementById('banner').classList.contains('show');
      for (let i = 0; i < 18; i++) { p.invuln = 99; G.step(1 / 30); }
      res.four.showAt36s = document.getElementById('banner').classList.contains('show');
      G.mutations.celebrate = () => [];
      // 200 hoops never say LOOP-TASTIC!; the loop objective does, about half the time.
      res.loopTasticHoops = 0; res.loopTasticLoops = 0;
      for (let k = 0; k < 200; k++) if (finish(start('hoop')).title === 'LOOP-TASTIC!') res.loopTasticHoops++;
      for (let k = 0; k < 30; k++) if (finish(start('loop')).title === 'LOOP-TASTIC!') res.loopTasticLoops++;
      // Spare plane: beating a boss adds a life, up to 5; never lowers a big stack; not for a forced finish.
      const level = O.bossLevel;
      const boss = (lives, forced = false) => {
        drop(); p.lives = lives;
        O.start(O.makeBoss('kingDrone'), 'boss');
        const par = O.current.par, r = finish(O.current, { forced });
        return { lives: p.lives, par, detail: r.lines[1] || '' };
      };
      res.spare = { from2: boss(2), from5: boss(5), big: boss(1e6), forced: boss(2, true) };
      O.bossLevel = level;
      p.lives = 4; G.ui.renderLives();
      res.spare.hearts4 = document.getElementById('lives').textContent;
      p.lives = 1e6;
      G.mutations.celebrate = celebrate;
      O.completed = 1;
      O.cooldown = cooldown;
    }

    // Every objective type once, run for a bit, then completed normally (each triggers world mutations).
    // Stay in the first zone: space zones don't offer the ground objectives.
    const { OBJECTIVE_TYPES: types, BOSS_GAP } = window.OBJ_FOR_TEST;
    const stockSpeed = G.player.baseSpeed; // before any win has sped the plane up (the boss loop starts from it)
    out.objectiveTypes = types.length;
    out.noHerd = !types.includes('herd') && types.includes('treasure');
    out.bannerMaxLines = 0;
    for (const t of types) {
      step(60);
      if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; }
      G.objectives.completed = 1;
      G.zones.sinceZone = 0;
      G.objectives.recent = types.filter((x) => x !== t);
      G.objectives.next();
      if (G.objectives.current.type !== t) throw new Error(`expected objective ${t}, got ${G.objectives.current.type}`);
      step(90);
      G.objectives.complete(false);
      out.bannerMaxLines = Math.max(out.bannerMaxLines, document.querySelectorAll('#banner li').length);
    }
    step(150);

    // No repeats (B1): 400 picks in a row never bring back one of the last 6 types, nor the last one's family.
    {
      const { pickType, familyOf } = window.OBJ_FOR_TEST, eligible = types.map((t) => [t, 1]);
      let recent = [], repeats = 0;
      for (let i = 0; i < 400; i++) {
        const [t] = pickType(eligible, recent);
        if (recent.includes(t) || (recent.length && familyOf(recent[0]) === familyOf(t))) repeats++;
        recent = [t, ...recent].slice(0, 6);
      }
      out.objectiveRepeats = repeats;
      out.objectiveFallback = pickType([['hoop', 1]], ['hoop'])?.[0]; // nothing else allowed: still picks
    }

    // Shoot it vs fly into it: the gallery's bullseye targets face the player, count bullets only (ramming gets a
    // quip, once); the popper's balloons glow, and count the plane only (bullets go through).
    {
      const O = G.objectives, p = G.player, cooldown = O.cooldown, notify = G.ui.notify, clank = G.audio.clank;
      const V = p.pos.constructor;
      const res = (out.shootOrFly = {});
      const drop = () => { if (O.current) { O.current.dispose(G); O.current = null; } G.persuasion.reset(null); };
      const ours = (test) => G.scene.children.filter(test);
      const shootAt = (m) => { p.fire(); for (const b of p.bullets) { b.pos.copy(m.position).add(new V(0, 1, 0)); b.vel.set(0, 0, 0); } };
      const ram = (m) => { p.pos.copy(m.position); p.prevPos.copy(m.position); step(1); };
      let quips = 0, clanks = 0;
      G.ui.notify = function (text, ...a) { if (text === "Shoot it, don't hug it!") quips++; return notify.call(this, text, ...a); };
      G.audio.clank = function () { clanks++; return clank.call(this); };
      O.cooldown = 1e9;
      drop(); O.startType('gallery');
      const targets = ours((o) => o.userData.body);
      res.gallery = { count: targets.length, balloons: targets.filter((m) => m.userData.halo).length };
      // Circle a target: it turns to face the plane (its face is +Z), wherever the plane is.
      const m0 = targets[0], fwd = new V();
      res.gallery.facing = [0, 1, 2, 3].map((k) => {
        const a = k * Math.PI / 2;
        p.pos.copy(m0.position).add(new V(Math.cos(a) * 150, 0, Math.sin(a) * 150)); p.prevPos.copy(p.pos);
        step(1);
        m0.getWorldDirection(fwd).setY(0).normalize();
        return +fwd.dot(new V().subVectors(p.pos, m0.position).setY(0).normalize()).toFixed(3);
      });
      ram(targets[1]); ram(targets[2]); step(1); // progress is written at the start of a frame: one more to see it
      res.gallery.afterRam = O.current.progress;
      shootAt(targets[1]); step(9);
      res.gallery.afterShot = O.current.progress;
      res.gallery.hidden = !targets[1].visible;
      res.gallery.quips = quips; res.gallery.clanks = clanks;
      drop(); O.startType('balloons');
      const balloons = ours((o) => o.userData.halo);
      res.popper = { count: balloons.length, haloR: balloons[0]?.userData.halo.geometry.parameters.radius };
      shootAt(balloons[0]); step(2);
      res.popper.afterShot = O.current.progress;
      ram(balloons[0]); step(1);
      res.popper.afterRam = O.current.progress;
      drop();
      G.ui.notify = notify; G.audio.clank = clank;
      O.cooldown = cooldown;
    }

    // Quests finished through play (stunts, or the plane moved onto each target), never by complete():
    // what's checked is that each one notices what the player did.
    out.quests = {};
    {
      const p = G.player, cooldown = G.objectives.cooldown, puTimer = G.powerups.timer;
      G.powerups.timer = 1e9; // no power-up (Magnet, Mega Plane...) gets grabbed and changes the rules
      G.powerups.pickups.splice(0).forEach((k) => G.scene.remove(k.mesh));
      G.powerups.active.clear();
      const fresh = (type) => {
        if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; }
        G.objectives.cooldown = 1e9; // nothing new starts after it's done
        G.zones.sinceZone = 0;
        // A win just before reshapes the world (celebrate → rebuildAll), but surfaceHeight reads the old chunks
        // until each is rebuilt, a couple a frame. Play has a 4 s cooldown before the next objective; here wait for
        // the rebuild, or a quest placed now sits on the old ground and the risen mountains swallow its targets.
        for (let i = 0; i < 600 && G.terrain.stale; i++) step(1);
        if (G.terrain.stale) throw new Error('terrain still rebuilding after 20 s');
        G.objectives.startType(type);
        return G.objectives.current;
      };
      const visit = (v) => { p.pos.copy(v); p.prevPos.copy(v); step(1); };
      // Barrel roll: an Immelmann's half roll doesn't count; real barrel rolls (double-tap stunts) do.
      const roll = fresh('roll');
      let done0 = G.objectives.completed;
      p.maneuver = null;
      p.quat.setFromAxisAngle(p.up.set(0, 1, 0), Math.atan2(-p.forward.x, -p.forward.z));
      p.updateAxes();
      p.pos.y = Math.max(G.terrain.surfaceHeight(p.pos.x, p.pos.z), G.world.seaLevel) + 250;
      p.maneuverCd = 0;
      p.startManeuver('up');
      step(75);
      out.quests.halfRollIgnored = /Rolls 0\//.test(roll.progress);
      for (let k = 0; k < 6 && G.objectives.current === roll; k++) { p.maneuverCd = 0; p.startManeuver(k % 2 ? 'left' : 'right'); step(40); }
      out.quests.roll = G.objectives.current !== roll && G.objectives.completed === done0 + 1;
      // Frame timing doesn't matter: each real roll counts once, whatever the dt (odd ones leave a tiny last step).
      const roll2 = fresh('roll');
      step(1);
      done0 = G.objectives.completed;
      const need = +roll2.progress.match(/Rolls 0\/(\d)/)[1];
      out.quests.rollAnyDt = true;
      [0.0349, 1 / 60, 0.0371].slice(0, need).forEach((dt, k) => {
        p.maneuverCd = 0;
        p.startManeuver(k % 2 ? 'left' : 'right');
        for (let i = 0; i < Math.ceil(2 / dt); i++) { p.invuln = 99; G.step(dt); }
        const counted = k + 1 < need ? new RegExp(`Rolls ${k + 1}/`).test(roll2.progress) : G.objectives.current !== roll2;
        if (!counted) out.quests.rollAnyDt = false;
      });
      out.quests.rollAnyDt &&= G.objectives.completed === done0 + 1;
      // Pizza delivery: fly into the box, the target switches to the drop-off, the pizza cools, deliver it.
      const del = fresh('delivery');
      done0 = G.objectives.completed;
      const pizzaAt = del.target().clone();
      visit(pizzaAt);
      step(1);
      const padAt = del.target().clone();
      step(30);
      const warmth = +(del.progress.match(/Warmth (\d+)%/) || [0, 100])[1];
      out.quests.deliveryStages = padAt.distanceTo(pizzaAt) > 200 && warmth < 100;
      visit(del.target());
      step(1);
      out.quests.delivery = G.objectives.current !== del && G.objectives.completed === done0 + 1;
      // Constellation: touching a star out of order does nothing; flying through them in order draws it.
      const con = fresh('constellation');
      done0 = G.objectives.completed;
      visit(con.starAt(con.stars - 1));
      out.quests.constellationOrder = /Star 1 \//.test(con.progress) && G.objectives.current === con;
      for (let k = 0; k < con.stars; k++) visit(con.target().clone());
      step(45); // a moment to admire the drawing
      out.quests.constellation = G.objectives.current !== con && G.objectives.completed === done0 + 1;
      // Chains: within range of the next link the plane eases down so it can turn into it (boost still overrides);
      // far from it, cruise speed comes back. The ring time trial is a race, so it keeps full speed.
      {
        const mel = fresh('melody'), at = mel.target().clone();
        const hold = (spot, frames, boost = false) => {
          if (boost) G.input.keys.add('ShiftLeft');
          for (let k = 0; k < frames; k++) {
            p.maneuver = null; p.invuln = 5; p.freeBoost = 0; if (boost) p.boost = 1; p.quat.setFromAxisAngle(p.up.set(0, 1, 0), 0); p.updateAxes();
            p.pos.copy(spot); p.prevPos.copy(spot); step(1);
          }
          G.input.keys.delete('ShiftLeft');
          return { on: p.onChain, speed: Math.round(p.speed) };
        };
        p.speed = p.baseSpeed;
        const near = hold(at.clone().add(new p.pos.constructor(150, 0, 0)), 90);
        const boost = hold(at.clone().add(new p.pos.constructor(150, 0, 0)), 60, true);
        const far = hold(at.clone().add(new p.pos.constructor(900, 0, 0)), 150);
        out.chainSlow = { near, boost, far, base: p.baseSpeed, open: G.objectives.current === mel };
        const tr = fresh('trial');
        out.chainSlow.trial = tr.chainSlow;
        tr.dispose(G); G.objectives.current = null; // back to no objective, as after the constellation
      }
      // A falling star never starts inside the ground: aimed at a valley floor with a wall 400 m over you all around
      // it, it starts over the wall (offset sideways, it would otherwise be born inside a hill and fizzle uncatchably).
      {
        const surface = G.terrain.surfaceHeight, wall = p.pos.y + 400;
        let aim = null; // the first height asked for is the spot it aims at
        G.terrain.surfaceHeight = (x, z) => { aim ||= { x, z }; return Math.hypot(x - aim.x, z - aim.z) < 30 ? 0 : wall; };
        const s = window.QUESTS_FOR_TEST.mkMeteors(G), sp = s.target().clone();
        out.quests.starClear = sp.y > G.terrain.surfaceHeight(sp.x, sp.z) + 2;
        G.terrain.surfaceHeight = surface;
        s.dispose(G);
      }
      // Falling stars: each one caught in mid-air counts.
      const met = fresh('meteors');
      done0 = G.objectives.completed;
      for (let k = 0; k < 5 && G.objectives.current === met; k++) {
        for (let i = 0; i < 60 && !met.target(); i++) step(1); // the next one is on its way
        visit(met.target().clone());
      }
      out.quests.meteors = G.objectives.current !== met && G.objectives.completed === done0 + 1;
      // Photo safari: nose on the whale, close enough, long enough, three times (it bolts after each one).
      const photo = fresh('photo');
      done0 = G.objectives.completed;
      for (let i = 0; i < 30 * 20 && G.objectives.current === photo; i++) {
        const w = photo.target();
        p.nudgeToward(w, 1e9, 1);
        p.updateAxes();
        p.pos.copy(w).addScaledVector(p.forward, -110);
        p.prevPos.copy(p.pos);
        step(1);
      }
      out.quests.photo = G.objectives.current !== photo && G.objectives.completed === done0 + 1;
      // X marks the spot: real bullets fired from a hover above the X dig it out; the chest pops up and it's done.
      // The X sits on dry land, and digging shows as progress on the way. (The world doesn't reshape itself after
      // these wins, as in the landing check below: that's not what's checked, and it would only add noise.)
      const cheer = G.mutations.celebrate;
      G.mutations.celebrate = () => [];
      {
        const tr = fresh('treasure');
        done0 = G.objectives.completed;
        const t = tr.target().clone(), V = p.pos.constructor;
        const X = new V(t.x, G.terrain.surfaceHeight(t.x, t.z), t.z);
        const W = window.WORLD_FOR_TEST;
        out.quests.treasureDry = W.heightAt(X.x, X.z) > W.waterLine(); // the world itself: a mutation may still be rebuilding the chunks
        // Almost straight over it, and clear of the land under the plane (a hover inside a hill would shoot the hill).
        const hover = X.clone().add(new V(0, 0, 25));
        hover.y = Math.max(X.y + 120, G.terrain.surfaceHeight(hover.x, hover.z) + 60);
        let dugSeen = 0;
        for (let i = 0; i < 30 * 40 && G.objectives.current === tr; i++) {
          p.pos.copy(hover); p.prevPos.copy(hover); p.speed = 44;
          X.y = G.terrain.surfaceHeight(X.x, X.z);
          p.nudgeToward(X, 1e9, 1);
          p.updateAxes();
          if (p.shootCd <= 0) p.fire();
          step(1);
          dugSeen = Math.max(dugSeen, +(tr.progress.match(/Dug ([\d.]+)/) || [0, 0])[1]);
        }
        out.quests.treasure = G.objectives.current !== tr && G.objectives.completed === done0 + 1 && dugSeen > 3;
        out.quests.treasureLog = `${tr.progress} · max seen ${dugSeen} m`;
      }
      // Searchlights: two lamps; hanging about at the hoop gets you spotted twice (mission over), but waiting out of
      // reach for a beam to pass the hoop, then boosting straight in, makes it.
      {
        const sl = fresh('searchlight');
        const hoop = sl.target().clone(), V = p.pos.constructor;
        const back = p.pos.clone().sub(hoop).setY(0).normalize();
        const done1 = G.objectives.completed;
        const loiter = hoop.clone().addScaledVector(back, 30);
        for (let i = 0; i < 30 * 25 && G.objectives.current === sl; i++) { p.pos.copy(loiter); p.prevPos.copy(loiter); step(1); }
        out.quests.searchlightCaught = sl.lamps.length === 2 && G.objectives.current !== sl && G.objectives.completed === done1;
        const sl2 = fresh('searchlight');
        const h2 = sl2.target().clone(), b2 = p.pos.clone().sub(h2).setY(0).normalize();
        const park = () => { p.pos.copy(h2).addScaledVector(b2, 900); p.pos.y += 150; p.prevPos.copy(p.pos); p.boost = 1; };
        let was = false;
        for (let i = 0; i < 30 * 12; i++) { park(); step(1); const s = sl2.lamps.some((l) => l.userData.sees(h2, 0.24)); if (was && !s) break; was = s; }
        const done2 = G.objectives.completed;
        p.pos.copy(h2).addScaledVector(b2, 420); p.prevPos.copy(p.pos); p.maneuver = null;
        p.nudgeToward(h2, 1e9, 1); p.updateAxes(); p.speed = 75;
        G.input.keys.add('ShiftLeft');
        for (let i = 0; i < 30 * 15 && G.objectives.current === sl2; i++) { p.nudgeToward(h2, 4, 1 / 30); p.updateAxes(); step(1); }
        G.input.keys.delete('ShiftLeft');
        out.quests.searchlightDash = G.objectives.current !== sl2 && G.objectives.completed === done2 + 1;
        out.quests.searchlightLog = sl2.progress;
      }
      G.mutations.celebrate = cheer;
      // Landing, on the runway objective's strip (its ground is flattened, so this never depends on the terrain roll):
      // a gentle, level descent lands and rolling along the strip completes it; pulling up takes off; hopping straight
      // back down scores nothing; a steep dive onto the same flat ground still crashes, settling onto water too, and
      // Ghost Mode skims instead of landing. No safety net (invuln / grace) on any of these.
      {
        const V = p.pos.constructor, Q = p.quat.constructor, UP = new V(0, 1, 0), hp = p.health;
        G.enemies.spawnTimer = 1e9;
        G.enemies.list.filter((e) => !e.quest).forEach((e) => G.enemies.removeEnemy(e));
        p.health = 1e6; // enemies aren't what this checks
        const celebrate = G.mutations.celebrate;
        G.mutations.celebrate = () => []; // nor is the world reshaping itself after the win
        const run = fresh('landing');
        done0 = G.objectives.completed;
        const S = run.strip;
        step(60); // the chunks under the flattened strip rebuild
        const at = (lz, up) => new V(S.c.x + lz * Math.sin(S.yaw), S.c.y + up, S.c.z + lz * Math.cos(S.yaw)); // strip-local z: + is the near end
        const nose = (pitch) => new Q().setFromAxisAngle(UP, S.yaw).multiply(new Q().setFromAxisAngle(new V(1, 0, 0), pitch));
        const glide = nose(-Math.asin(0.06)); // sinking about 2.6 m/s
        let reason = null;
        const crash = p.crash.bind(p);
        p.crash = (r) => { reason ||= r; crash(r); };
        const fly = (from, q, frames, until = () => false) => {
          p.pos.copy(from); p.prevPos.copy(from); p.maneuver = null; p.landed = null;
          p.dead = false; p.model.group.visible = true; p.health = 1e6; p.speed = p.baseSpeed; p.freeBoost = 0; // cruising, no boost
          for (let k = 0; k < frames && !p.dead && !until(); k++) { p.invuln = 0; p.grace = 0; p.quat.copy(q); p.updateAxes(); G.step(1 / 30); }
        };
        const free = (frames, until = () => false) => { for (let k = 0; k < frames && !p.dead && !until(); k++) { p.invuln = 0; p.grace = 0; G.step(1 / 30); } }; // hands off the stick
        // Flying the wrong way along the strip is no approach: no glide-path assist, cruise speed kept.
        fly(at(0, 20), new Q().setFromAxisAngle(UP, S.yaw + Math.PI), 45);
        const wrongWay = { glide: p.onGlide, speed: p.speed };
        const pullUps = G.pullup.shows; // a landing approach is not a reason to PULL UP!
        fly(at(85, 4.5), glide, 150, () => p.landed);
        const L = out.landing = { landed: !!p.landed, dead: p.dead, ...p.lastLanding, pullUps: G.pullup.shows - pullUps };
        Object.assign(L, { glide: p.onGlide, touchSpeed: p.speed, base: p.baseSpeed, wrongWay });
        free(150, () => G.objectives.current !== run);
        Object.assign(L, { done: G.objectives.current !== run && G.objectives.completed === done0 + 1, rollSpeed: Math.round(p.speed), stillLanded: !!p.landed });
        G.objectives.cooldown = 1e9; // completing it re-armed the cooldown: nothing new (a boss!) starts mid-check
        const before = p.lastLanding;
        fly(at(85, 4.5), glide, 150, () => p.landed);
        out.hop = { landed: !!p.landed && p.lastLanding !== before, points: p.lastLanding.points };
        free(20);
        G.input.keys.add('KeyW'); // from that hop: roll a moment, pull up for 1.5 s, then let go
        const y0 = p.pos.y;
        free(45);
        G.input.keys.delete('KeyW');
        const y1 = p.pos.y;
        free(60);
        out.takeoff = { airborne: !p.landed && !p.dead, lifted: Math.round(y1 - y0), climb: Math.round(p.pos.y - y1) };
        reason = null;
        fly(at(-40, 40), nose(-0.7), 90);
        out.diveCrash = reason;
        p.spawn(p.pos.x, p.pos.z, S.yaw);
        reason = null;
        const sea = G.world.seaLevel;
        G.world.seaLevel = S.c.y + 10; // a flood over the strip, just for this
        fly(at(85, 14.5), glide, 150, () => p.landed);
        out.waterCrash = { reason, landed: !!p.landed };
        G.world.seaLevel = sea;
        p.spawn(p.pos.x, p.pos.z, S.yaw);
        G.powerups.active.set('ghost', 10);
        fly(at(85, 4.5), glide, 90);
        out.ghostLanded = !!p.landed || p.dead;
        G.powerups.active.clear();
        // Back on the (ended) runway's strip: taxiing isn't crop dusting, and runways that end keep their flattened
        // ground only while you're rolling on it. Starting and dropping runways (dev-menu jumps, Relax) never piles up
        // pads, and the ground under the wheels never moves.
        {
          const W = window.WORLD_FOR_TEST;
          p.spawn(p.pos.x, p.pos.z, S.yaw);
          fly(at(85, 4.5), glide, 150, () => p.landed);
          const pads = { landed: !!p.landed };
          const dust = fresh('lowfly');
          free(30);
          pads.dusting = dust.progress;
          const g0 = G.terrain.surfaceHeight(p.pos.x, p.pos.z, p.pos.y);
          for (let k = 0; k < 4; k++) { fresh('landing'); free(2); } // each dropped as the next starts
          fresh('lowfly');
          pads.whileRolling = W.padCount();
          pads.groundKept = !!p.landed && Math.abs(G.terrain.surfaceHeight(p.pos.x, p.pos.z, p.pos.y) - g0) < 0.01;
          p.spawn(p.pos.x + 900, p.pos.z, S.yaw); // took off and flew away
          for (let k = 0; k < 6; k++) { fresh('landing'); step(2); }
          pads.max = W.padCount();
          fresh('lowfly');
          pads.after = W.padCount();
          out.pads = pads;
        }
        p.crash = crash;
        p.spawn(p.pos.x, p.pos.z, S.yaw);
        p.health = hp;
        G.mutations.celebrate = celebrate;
        G.enemies.spawnTimer = 5;
      }
      G.objectives.cooldown = cooldown;
      G.powerups.timer = puTimer;
    }

    // A boss fight: fly at the boss with guns blazing until it falls.
    if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; }
    out.firstBossGap = G.objectives.nextBossAt;
    G.objectives.completed = G.objectives.nextBossAt;
    G.objectives.bossDeck = ['kingDrone'];
    G.objectives.next();
    out.nextBossGap = G.objectives.nextBossAt - G.objectives.completed;
    const boss = G.enemies.list.find((e) => e.boss);
    if (!boss) throw new Error('boss did not spawn');
    // Count drops directly: the plane is usually close enough to grab the drop the moment the boss dies.
    // Regular power-up spawns go through drop() too: hold them off so only the boss's drop is counted.
    const puTimer = G.powerups.timer;
    G.powerups.timer = 1e9;
    let drops = 0;
    const drop = G.powerups.drop.bind(G.powerups);
    G.powerups.drop = (...args) => { drops++; return drop(...args); };
    G.input.keys.add('Space');
    for (let i = 0; i < 30 * 120 && !boss.dead; i++) { G.player.grace = 1; G.player.nudgeToward(boss.pos, 6, 1 / 30); step(1); }
    G.input.keys.delete('Space');
    out.bossDefeated = boss.dead;
    out.bossDroppedPowerup = drops === 1;
    out.bossDrops = drops;
    G.powerups.drop = drop;
    G.powerups.timer = puTimer;
    step(30);

    // Every boss: spawns, fights for a while (attacks, summons, dashes), then falls and completes the objective.
    out.bosses = {};
    // Flood calm land under 200 m of sea, the plane well above it (the carrier's turns). Callers restore amp and seaLevel.
    const seaUp = () => {
      const p = G.player;
      Object.assign(G.world, { amp: 0.15, seaLevel: 200 });
      G.terrain.rebuildAll();
      p.pos.y = p.prevPos.y = 330;
      step(30);
    };
    // HMS Overkill: a long bar; a bullet on the hull 90 m from its middle hits it (the hull boxes, not a sphere); a plane
    // flown into the hull is lifted out over the deck; a deck gun shot off costs it 4% of its hull.
    // Fort Grumpington: its hull boxes take hits on a tower 30 m+ from its middle, a tower cannon takes a few plain hits
    // (no boss x6), costs it 3% and leaves a wreck, its damage shows in two stages (the breached wall top falls), and
    // ducking sinks only its mortar (the fort itself stays put).
    const fortChecks = (e) => {
      const p = G.player, V = p.pos.constructor, u = e.mesh.userData, r = { spawned: true, maxHp: e.maxHp };
      e.mesh.updateMatrixWorld();
      const tower = e.mesh.localToWorld(new V(8.4, 4, 6.6));
      r.towerDist = Math.round(tower.distanceTo(e.pos));
      // (A plane that bumped into the walls, or a fort mid-duck, would make this about the run-up, not the hull.)
      r.wasDead = p.dead;
      if (p.dead) { p.spawn(e.pos.x + 300, e.pos.z); p.invuln = 99; }
      for (let i = 0; i < 30 * 10 && (e.shield ?? 1) < 1; i++) step(1);
      r.shieldAt = e.shield ?? 1;
      while (p.bullets.length) p.removeBullet(0);
      const hp0 = e.hp;
      p.shootCd = 0; p.fire();
      for (const b of p.bullets) { b.pos.copy(tower); b.vel.set(0, 0, 0); }
      // Straight to the hit test (a full frame would first let the ground under a tower on a slope eat the bullets).
      G.enemies.update(0);
      r.hullHit = e.hp < hp0;
      const c = u.parts.find((x) => x.name === 'cannon' && !x.broken), at = c.obj.getWorldPosition(new V()), hp1 = e.hp;
      let hits = 0;
      while (!c.broken && hits < 50) { G.enemies.damagePart(e, c, 1, at); hits++; }
      Object.assign(r, { cannonHits: hits, cannonCost: +((hp1 - e.hp - hits) / e.maxHp).toFixed(3), wreck: !!c.wreck?.visible });
      e.hp = e.maxHp * 0.3;
      step(2);
      r.stages = u.damage.filter((st) => st.on).length;
      r.breached = !u.damage[1].hide[0].visible;
      e.mv.up = false; e.mv.t = 0;
      step(15);
      r.mortarDown = +(8.4 - u.mortar.position.y).toFixed(1);
      r.fortStill = Math.abs(e.mesh.children[0].position.y) < 0.01;
      return r;
    };
    const carrierChecks = (e, afloat) => {
      const p = G.player, V = p.pos.constructor, s = e.mesh.scale.x, r = { spawned: true, afloat, maxHp: e.maxHp };
      r.longBar = document.getElementById('boss-bar').classList.contains('long');
      e.mesh.updateMatrixWorld();
      const stern = e.mesh.localToWorld(new V(-2, 3, -26));
      r.sternDist = Math.round(stern.distanceTo(e.pos));
      while (p.bullets.length) p.removeBullet(0);
      const hp0 = e.hp;
      p.shootCd = 0; p.fire();
      r.shots = p.bullets.length;
      for (const b of p.bullets) { b.pos.copy(stern); b.vel.set(0, 0, 0); }
      step(1);
      r.hullHit = e.hp < hp0;
      const deckY = e.pos.y + 5.6 * s;
      p.pos.copy(e.mesh.localToWorld(new V(-2, 3, -10))); p.prevPos.copy(p.pos);
      step(1);
      r.bumpedAbove = +(p.pos.y - deckY).toFixed(1);
      p.pos.y = p.prevPos.y = deckY + 150;
      const gun = e.mesh.userData.parts.find((x) => x.name === 'gun'), hp1 = e.hp;
      G.enemies.breakPart(e, gun);
      r.gunCost = +((hp1 - e.hp) / e.maxHp).toFixed(3);
      r.gunHidden = !gun.obj.visible;
      // Another gun takes a few plain hits (no boss ×6) and leaves a wreck; the catapults launch two fighters that shoot
      // out ahead of the bow and climb.
      const gun2 = e.mesh.userData.parts.filter((x) => x.name === 'gun' && !x.broken)[0], at = gun2.obj.getWorldPosition(new V());
      let hits = 0;
      while (!gun2.broken && hits < 50) { G.enemies.damagePart(e, gun2, 1, at); hits++; }
      Object.assign(r, { gunHits: hits, wreck: !!gun2.wreck?.visible });
      G.enemies.list.filter((x) => x.type === 'fighter').forEach((x) => G.enemies.removeEnemy(x));
      r.launched = G.enemies.launchFighters(e);
      const jets = G.enemies.list.filter((x) => x.type === 'fighter'), y0 = jets.map((x) => x.pos.y);
      step(15);
      r.climbed = jets.length > 0 && jets.every((x, k) => x.pos.y > y0[k] + 2 && !x.dead);
      // The secret: a gentle, level approach over the stern lands on the deck (hull patched, a bonus, the secret found),
      // the deck carries you along as it steams and its guns hold fire; pulling up takes off without a bump. A steep dive
      // onto the deck doesn't land.
      G.enemies.list.filter((x) => x.type === 'fighter').forEach((x) => G.enemies.removeEnemy(x));
      const D = e.def.deck, top = e.pos.y + D.y * s, nose = e.mesh.rotation.y + Math.PI; // the plane flies along -Z, the bow is +Z
      const approach = (lz, pitch) => {
        e.mesh.updateMatrixWorld();
        p.pos.copy(e.mesh.localToWorld(new V(-1, D.y, lz))); p.pos.y = top + 5; p.prevPos.copy(p.pos);
        p.quat.setFromAxisAngle(new V(0, 1, 0), nose).multiply(new p.quat.constructor().setFromAxisAngle(new V(1, 0, 0), pitch)); p.updateAxes();
        Object.assign(p, { landed: null, maneuver: null, airTime: 20, grace: 0, invuln: 0, speed: p.baseSpeed });
      };
      G.secrets.found.delete('aboard');
      approach(-20, -0.7);
      let dived = false;
      for (let k = 0; k < 8; k++) { step(1); if (p.landed) dived = true; }
      r.diveLanded = dived;
      approach(-22, 0);
      p.health = p.maxHealth / 2;
      const score0 = G.score;
      step(1);
      const L = p.landed;
      r.deck = { landed: L?.deck === e, secret: G.secrets.found.has('aboard'), patched: p.health === p.maxHealth, bonus: G.score - score0, onTop: L ? +(p.pos.y - top).toFixed(2) : null };
      if (L?.deck === e) {
        e.burst = 0; // a rattle already under way
        const z0 = L.local.z, at0 = e.pos.clone(), shots0 = G.enemies.shots.length;
        step(60);
        r.deck.rode = p.landed?.deck === e && e.pos.distanceTo(at0) > 3 && L.local.z > z0 && L.local.z < 33 && Math.abs(p.pos.y - top - 2.5 * p.sizeScale) < 0.01;
        r.deck.held = G.enemies.shots.length <= shots0;
        e.contactCd = 0;
        p.invuln = 5; // only the hull's bump is being checked here, not a shot on the way up
        p.speed = p.baseSpeed; p.liftoff();
        step(20);
        r.deck.tookOff = !p.landed && !p.dead && p.pos.y > top + 3 && e.contactCd === 0;
      }
      p.pos.y = p.prevPos.y = top + 150;
      return r;
    };
    // Magmadora: out of reach under the lava; a ring on the lava 1.8 s+ before she breaks, well ahead of you (140 m+ off),
    // and her head breaks the lava at it; she rears 4 s+ (up and shootable all along) at least 100 m from you, throwing
    // a 3-fireball fan from her mouth and 3 lava bombs; then a loop the loop well over where she reared, and under again
    // (out of reach); her body hurts (and can be hit) while it's up; two frills shot off leave one fireball a spit.
    const serpentChecks = (e) => {
      const p = G.player, V = p.pos.constructor, WL = G.world.seaLevel, r = { spawned: true, maxHp: e.maxHp, segs: e.mesh.userData.segs.length };
      const fly = (n, until = () => false) => { for (let i = 0; i < n; i++) { p.grace = 1; p.health = p.maxHealth; e.hp = e.maxHp; p.pos.y = p.prevPos.y = WL + 90; step(1); if (until()) return true; } return false; };
      const shoot = (at) => { while (p.bullets.length) p.removeBullet(0); const hp0 = e.hp; p.shootCd = 0; p.fire(); for (const b of p.bullets) { b.pos.copy(at); b.vel.set(0, 0, 0); } G.enemies.update(0); return hp0 - e.hp; };
      fly(30 * 20, () => e.mv?.phase === 'under' && !e.mv.plan && !e.mv.visible);
      r.shieldUnder = e.shield;
      r.hitUnder = +shoot(e.pos.clone()).toFixed(2);
      const hz0 = G.enemies.hazards.list.filter((h) => h.owner === e).length;
      fly(30 * 8, () => !!e.mv.plan);
      const plan = e.mv.plan, ringAt = G.time;
      r.rings = G.enemies.hazards.list.filter((h) => h.owner === e).length - hz0;
      if (plan) {
        const f = new V(p.forward.x, 0, p.forward.z).normalize(), to = plan.R.clone().sub(p.pos).setY(0);
        r.ringDist = Math.round(to.length());
        r.ringAhead = Math.round(to.dot(f));
      }
      let up = null, mouthOff = -1, spat = 0, seg = -1, rearAt = -1, rearY = 0, rearShield = 1;
      const shots0 = new Set(G.enemies.shots);
      const watch = () => {
        if (!up && e.mv.phase !== 'under' && e.mesh.userData.head.visible) up = { warned: +(G.time - ringAt).toFixed(2), fromRing: Math.round(Math.hypot(e.pos.x - plan.R.x, e.pos.z - plan.R.z)) };
        if (e.mv.phase === 'rear') {
          if (rearAt < 0) { rearAt = G.time; rearY = e.pos.y; r.rearDist = Math.round(e.pos.distanceTo(p.pos)); }
          rearShield = Math.min(rearShield, e.shield);
          r.rear = +(G.time - rearAt).toFixed(2);
        }
      };
      fly(30 * 10, () => {
        watch();
        const fresh = G.enemies.shots.filter((x) => !shots0.has(x) && x.owner === e);
        if (fresh.length && mouthOff < 0) {
          const m = e.mesh.userData.mouth.getWorldPosition(new V());
          // How far past one frame of flight from the mouth (closer than that is 0: it left the mouth this frame).
          mouthOff = Math.max(0, Math.round(Math.min(...fresh.map((x) => x.pos.distanceTo(m) - x.vel.length() / 30))));
          spat = fresh.length;
          seg = e.mesh.userData.segs.findIndex((x) => x.visible);
        }
        return spat > 0 && seg >= 0;
      });
      Object.assign(r, { up, mouthOff, spat, shieldUp: e.shield });
      if (seg >= 0) {
        const at = e.mesh.userData.segs[seg].getWorldPosition(new V());
        r.bodyHit = shoot(at) > 0;
        r.touches = window.BOSS_MOVES_FOR_TEST.breach.touches(e, at, 4);
      }
      const hzs0 = new Set(G.enemies.hazards.list);
      let bombs = 0, loopTop = -Infinity;
      fly(30 * 16, () => {
        watch();
        bombs = Math.max(bombs, G.enemies.hazards.list.filter((h) => !hzs0.has(h) && h.owner === e && h.shell).length);
        if (e.mv.phase === 'loop') loopTop = Math.max(loopTop, e.pos.y);
        return rearAt >= 0 && e.mv.phase === 'under';
      });
      Object.assign(r, { bombs, rearShield, loopUp: Math.round(loopTop - rearY), hides: e.mv.phase === 'under' && e.shield === 0 });
      for (const fr of e.mesh.userData.parts.filter((x) => x.name === 'frill')) { let n = 0; while (!fr.broken && n < 60) { G.enemies.damagePart(e, fr, 1, fr.obj.getWorldPosition(new V())); n++; } r.frillHits = n; }
      const shots1 = new Set(G.enemies.shots);
      let spat2 = 0;
      fly(30 * 16, () => (spat2 = G.enemies.shots.filter((x) => !shots1.has(x) && x.owner === e).length) > 0);
      r.spatNoFrills = spat2;
      return r;
    };
    // Glacierra: each shard fan comes 1 s+ after she starts lining her wings up, 7 shards wide; a flat fan when her wings
    // are level (shards spread sideways), an upright fan when they're on edge (spread up and down); a shard that hits
    // costs hull and frosts a third of the boost tank; with both wingtip crystals shot off, a fan is 3 shards.
    const rayChecks = (e) => {
      const p = G.player, V = p.pos.constructor, r = { fans: [] };
      const fly = (n, until = () => false) => { for (let i = 0; i < n; i++) { p.grace = 1; p.health = p.maxHealth; e.hp = e.maxHp; step(1); if (until()) return true; } return false; };
      const fan = () => {
        if (!fly(30 * 12, () => e.mv?.wind > 0)) return null;
        const at = G.time, plane = e.mv.plane, shots0 = new Set(G.enemies.shots);
        let fresh = [];
        fly(30 * 4, () => (fresh = G.enemies.shots.filter((x) => !shots0.has(x) && x.owner === e)).length > 0);
        if (!fresh.length) return { plane, shards: 0 };
        const a = fresh[0].vel.clone().normalize(), b = fresh.at(-1).vel.clone().normalize(), spread = b.sub(a).normalize();
        return { plane, shards: fresh.length, wound: +(G.time - at).toFixed(2), spreadY: +Math.abs(spread.y).toFixed(2), roll: +Math.abs(e.mv.roll).toFixed(2), frost: fresh[0].frost, shots: fresh };
      };
      for (let k = 0; k < 4 && !(r.fans.some((f) => f.plane === 'h') && r.fans.some((f) => f.plane === 'v')); k++) {
        const f = fan();
        if (!f) break;
        r.fans.push(f);
      }
      // A shard on the player: hull and a chunk of boost.
      const shard = r.fans.at(-1)?.shots?.find((x) => G.enemies.shots.includes(x));
      if (shard) {
        p.health = p.maxHealth; p.boost = 1; p.invuln = 0; p.dodging = false;
        shard.pos.copy(p.pos);
        G.enemies.updateShots(0);
        r.hit = { hull: +(p.maxHealth - p.health).toFixed(1), boost: +p.boost.toFixed(2) };
        p.health = p.maxHealth; p.invuln = 99;
      }
      for (const f of r.fans) delete f.shots;
      for (const c of e.mesh.userData.parts.filter((x) => x.name === 'crystal')) { let n = 0; while (!c.broken && n < 60) { G.enemies.damagePart(e, c, 1, c.obj.getWorldPosition(new V())); n++; } r.crystalHits = n; }
      e.mv.queue = 0;
      r.noCrystals = fan()?.shards ?? 0;
      return r;
    };
    // Pharaoh Scarabus: every 3rd attack two mirages shimmer in, well apart from it; only the real one has a shadow, flat on
    // the ground under it; a mirage's orb is harmless, a real one hurts; a hit on the real one pops the mirages; with its
    // horn shot off a volley is 3 orbs.
    const beetleChecks = (e) => {
      const p = G.player, V = p.pos.constructor, u = e.mesh.userData, r = { deaths: 0 };
      // Kept near it (as the boss loop flies), and back in the air if the plane crashed: a dead plane draws no attacks.
      const fly = (n, until = () => false) => {
        for (let i = 0; i < n; i++) {
          if (p.dead) { r.deaths++; p.spawn(e.pos.x + 150, e.pos.z); p.invuln = 99; }
          p.grace = 1; p.health = p.maxHealth; e.hp = e.maxHp; p.nudgeToward(e.pos, 2, 1 / 30); step(1);
          if (until()) return true;
        }
        return false;
      };
      const volley = () => { const shots0 = new Set(G.enemies.shots); let fresh = []; fly(30 * 10, () => (fresh = G.enemies.shots.filter((x) => !shots0.has(x) && x.src === e)).some((x) => !x.fake)); return fresh; };
      r.up = fly(30 * 15, () => u.mirages.every((x) => x.visible));
      if (!r.up) return r;
      fly(14); // past the fade-in
      // Measured from a fair range: the loop flies you straight at it, and from right on top of it its mirages (its spot
      // turned round you) can't be far from it either.
      { const d = new V(p.pos.x - e.pos.x, 0, p.pos.z - e.pos.z); if (d.lengthSq() < 1) d.set(1, 0, 0); p.pos.copy(e.pos).addScaledVector(d.normalize(), 150); p.prevPos.copy(p.pos); }
      fly(1);
      r.mirages = u.mirages.filter((x) => x.visible).length;
      r.gap = Math.round(Math.min(...u.mirages.map((x) => x.position.distanceTo(e.pos))));
      r.away = Math.round(e.pos.distanceTo(p.pos));
      const ground = Math.max(G.terrain.surfaceHeight(e.pos.x, e.pos.z, e.pos.y), G.world.underwater ? -Infinity : G.world.seaLevel);
      r.shadow = { on: u.shadow.visible, off: +Math.hypot(u.shadow.position.x - e.pos.x, u.shadow.position.z - e.pos.z).toFixed(1), above: +(u.shadow.position.y - ground).toFixed(1) };
      const v = volley();
      r.fake = v.filter((x) => x.fake).length; r.real = v.filter((x) => !x.fake).length;
      const onYou = (shot) => {
        if (!shot || !G.enemies.shots.includes(shot)) return null;
        p.health = p.maxHealth; p.invuln = 0; p.dodging = false;
        shot.pos.copy(p.pos);
        G.enemies.updateShots(0);
        const lost = +(p.maxHealth - p.health).toFixed(1);
        p.health = p.maxHealth; p.invuln = 99;
        return lost;
      };
      r.fakeHurt = onYou(v.find((x) => x.fake));
      r.realHurt = onYou(v.find((x) => !x.fake));
      // A hit on the real one (its hull): the mirages pop.
      if (!u.mirages.some((x) => x.visible)) fly(30 * 15, () => u.mirages.every((x) => x.visible));
      r.before = u.mirages.filter((x) => x.visible).length;
      e.hp = e.maxHp - 3; p.grace = 1; step(2);
      r.after = u.mirages.filter((x) => x.visible).length;
      for (const h of u.parts.filter((x) => x.name === 'horn')) { let n = 0; while (!h.broken && n < 60) { G.enemies.damagePart(e, h, 1, h.obj.getWorldPosition(new V())); n++; } r.hornHits = n; }
      { const d = new V(p.pos.x - e.pos.x, 0, p.pos.z - e.pos.z); if (d.lengthSq() < 1) d.set(1, 0, 0); p.pos.copy(e.pos).addScaledVector(d.normalize(), 150); p.prevPos.copy(p.pos); }
      const a0 = e.attacks, t0 = G.time;
      r.noHorn = volley().filter((x) => !x.fake).length;
      if (r.noHorn !== 3) r.dbg = { attacks: e.attacks - a0, s: +(G.time - t0).toFixed(1), chase: e.chase?.state ?? !!e.chase, cd: +(e.cd || 0).toFixed(1), dist: Math.round(e.pos.distanceTo(p.pos)), dazed: +(e.dazed || 0).toFixed(1), mir: +(e.mv?.mir || 0).toFixed(1), dead: p.dead, landed: !!p.landed, alive: G.enemies.list.includes(e), shots: G.enemies.shots.filter((x) => x.src === e).length, horn: e.broken?.horn || 0, behind: e.behind };
      return r;
    };
    // Lady Hootrude: her first attacks are 5-acorn volleys; every 3rd she hovers and rears up (1 s+, 1.8 s the first
    // time), then beats a band of leaves. A band that reaches you shoves you flat along its travel (up to 45 m/s, fading
    // within a second) and costs some speed, once a gust, and leaves the tailwind vector alone; low over the ground it
    // doesn't shove at all. With both ear tufts shot off a gust is 42 m wide, shoves 22 m/s and costs no speed.
    const owlChecks = (e) => {
      const p = G.player, V = p.pos.constructor, r = { deaths: 0 };
      const fly = (n, until = () => false) => {
        for (let i = 0; i < n; i++) {
          if (p.dead) { r.deaths++; p.spawn(e.pos.x + 150, e.pos.z); p.invuln = 99; }
          p.grace = 1; p.health = p.maxHealth; e.hp = e.maxHp; p.nudgeToward(e.pos, 2, 1 / 30); step(1);
          if (until()) return true;
        }
        return false;
      };
      const shots0 = new Set(G.enemies.shots);
      let fresh = [];
      fly(30 * 20, () => (fresh = G.enemies.shots.filter((x) => !shots0.has(x) && x.src === e)).length > 0); // her first attack may be a gust
      r.acorns = fresh.length;
      // The next band, with the player put just ahead of it at `lift` m over the ground: what it did to them.
      const gust = (lift) => {
        if (!fly(30 * 20, () => e.mv?.tell > 0)) return null;
        const g = { tell: +e.mv.tell0.toFixed(2) };
        fly(20);
        g.hover = Math.round(e.vel.length());
        if (!fly(30 * 4, () => !!e.mv?.band)) return g;
        const b = e.mv.band, hits = e.mv.hits;
        g.w = b.w; g.pushK = b.push; g.slowK = b.slow;
        // (Heights are asked at your altitude, as the band does: settle on the ground under the height the plane is put at.)
        const under = (y) => Math.max(G.terrain.surfaceHeight(p.pos.x, p.pos.z, y), G.world.underwater ? -Infinity : G.world.seaLevel);
        let ground = under(p.pos.y);
        for (let k = 0; k < 3; k++) ground = under(ground + lift);
        p.pos.y = p.prevPos.y = ground + lift;
        if (lift < 15) p.speed = Math.min(p.speed, 30); // (low: one frame's flight can't carry it off a cliff edge into more room)
        p.gust.set(0, 0, 0); p.wind.set(1, 0, 2); p.invuln = 0;
        const put = () => b.at.copy(p.pos).addScaledVector(b.dir, -(b.dist + 3)); // the band's middle 3 m behind them
        g.pre = b.hit; b.hit = false; b.prev = Infinity; // a fresh band (it may have brushed the plane as it came out)
        put();
        const speed0 = p.speed;
        p.grace = 1; G.step(1 / 30); // not step(): it makes the plane invulnerable, and a gust leaves an invulnerable plane alone
        g.hit = e.mv.hits - hits;
        g.clear = +(p.pos.y - under(p.pos.y)).toFixed(1);
        g.dead = p.dead;
        g.push = +p.gust.length().toFixed(1);
        g.flatY = +Math.abs(p.gust.y).toFixed(2);
        g.slowed = +(speed0 - p.speed).toFixed(1);
        g.wind = p.wind.x === 1 && p.wind.z === 2;
        p.wind.set(0, 0, 0);
        if (e.mv.band) { put(); p.grace = 1; step(1); }
        g.once = e.mv.hits - hits === 1;
        for (let i = 0; i < 30; i++) { p.grace = 1; step(1); }
        g.after = +p.gust.length().toFixed(1);
        p.invuln = 99;
        return g;
      };
      r.high = gust(120);
      r.low = gust(8);
      for (const t of e.mesh.userData.parts.filter((x) => x.name === 'tuft')) { let n = 0; while (!t.broken && n < 60) { G.enemies.damagePart(e, t, 1, t.obj.getWorldPosition(new V())); n++; } r.tuftHits = n; }
      const k = gust(120);
      r.tufts = k && { w: k.w, push: k.pushK, slow: k.slowK };
      return r;
    };
    // Count Ribbiton: spore volleys (4 puffs; 2 with both crests popped), and his tongue lash: a tell of 1.2 s+ with his
    // throat swelling, then a tongue along the pink line that hits a plane on it (18 hull, some speed) and misses one
    // 40 m off it. Parked 120 m off him and 40 m up, so a lash is in reach.
    const toadChecks = (e) => {
      const p = G.player, V = p.pos.constructor, r = { volleys: [] }, mv = () => e.mv || {};
      const park = () => {
        const d = new V(p.pos.x - e.pos.x, 0, p.pos.z - e.pos.z);
        if (d.lengthSq() < 1) d.set(1, 0, 0);
        p.pos.copy(e.pos).addScaledVector(d.normalize(), 120).setY(e.pos.y + 40); p.prevPos.copy(p.pos);
      };
      const fly = (n, until = () => false) => {
        for (let i = 0; i < n; i++) {
          const shots0 = new Set(G.enemies.shots), v0 = mv().sporeVolleys;
          p.grace = 1; p.health = p.maxHealth; e.hp = e.maxHp; park(); step(1);
          if (mv().sporeVolleys > v0) r.volleys.push(G.enemies.shots.filter((x) => !shots0.has(x) && x.src === e).length);
          if (until()) return true;
        }
        return false;
      };
      // The next lash, with the plane put `off` m to the side of its line (`off` 0: right on it) while it's out.
      const lash = (off) => {
        if (!fly(30 * 30, () => mv().tell > 0)) return null;
        const l = { tell: +mv().tell0.toFixed(2) };
        fly(Math.round(mv().tell0 * 15));
        l.swell = +e.mesh.userData.sac.scale.x.toFixed(2);
        if (!fly(30 * 3, () => !!mv().lash)) return l;
        const L = mv().lash, hits = mv().hits, hull = p.health, speed0 = p.speed;
        const side = new V().crossVectors(L.dir, new V(0, 1, 0)).normalize();
        let nibbled = 0; // (a Clingy Moth that latched on meanwhile nibbles 2 hull/s: not the tongue's doing)
        for (let i = 0; i < 6 && mv().lash === L; i++) {
          p.pos.copy(L.from).addScaledVector(L.dir, 120).addScaledVector(side, off); p.prevPos.copy(p.pos);
          nibbled += G.enemies.list.filter((x) => x.latched && !x.dead).length * 2 * (1 / 30) / window.PACE_FOR_TEST;
          p.invuln = 0; p.grace = 1; G.step(1 / 30); // not step(): it makes the plane invulnerable, and a tongue leaves an invulnerable plane alone
        }
        l.hit = mv().hits - hits;
        l.hull = +Math.max(0, hull - p.health - nibbled).toFixed(1);
        l.slowed = +(speed0 - p.speed).toFixed(1);
        p.invuln = 99; p.health = p.maxHealth;
        return l;
      };
      r.on = lash(0);
      r.off = lash(40);
      for (const c of e.mesh.userData.parts.filter((x) => x.name === 'crest')) { let n = 0; while (!c.broken && n < 60) { G.enemies.damagePart(e, c, 1, c.obj.getWorldPosition(new V())); n++; } r.crestHits = n; }
      const n0 = r.volleys.length;
      fly(30 * 20, () => r.volleys.length > n0);
      r.popped = r.volleys[n0] ?? null;
      r.volleys = r.volleys.slice(0, n0);
      return r;
    };
    // Duchess Brûlée: 5-bonbon volleys; a 1.3 s+ sparkle line, then a sweep of fire along it that burns a plane sat on
    // the line and spares one 30 m above it (a dodge: she's dazed after it); with both horns snapped the curtain is
    // short (90 m) and doesn't linger.
    const dragonChecks = (e) => {
      const p = G.player, V = p.pos.constructor, r = { volleys: [] }, mv = () => e.mv || {};
      const park = () => {
        const d = new V(p.pos.x - e.pos.x, 0, p.pos.z - e.pos.z);
        if (d.lengthSq() < 1) d.set(1, 0, 0);
        p.pos.copy(e.pos).addScaledVector(d.normalize(), 150).setY(e.pos.y); p.prevPos.copy(p.pos);
      };
      const fly = (n, until = () => false) => {
        for (let i = 0; i < n; i++) {
          const shots0 = new Set(G.enemies.shots), v0 = mv().volleys;
          p.grace = 1; p.health = p.maxHealth; e.hp = e.maxHp; park(); step(1);
          if (mv().volleys > v0) r.volleys.push(G.enemies.shots.filter((x) => !shots0.has(x) && x.src === e).length);
          if (until()) return true;
        }
        return false;
      };
      // The next Rake, with the plane put `up` m over its line (`up` 0: right on it), a quarter of the way along.
      const rake = (up) => {
        if (!fly(30 * 40, () => mv().tell > 0)) return null;
        const l = { tell: +mv().tell0.toFixed(2) };
        if (!fly(30 * 4, () => !!mv().fire)) return l;
        const m = mv(), F = m.fire, hits = m.hits, hull = p.health;
        Object.assign(l, { len: F.len, linger: F.linger });
        for (let i = 0; i < 30 * 4 && m.fire === F; i++) {
          p.pos.copy(m.mid).addScaledVector(m.side, F.len * 0.25 - F.len / 2).add(new V(0, up, 0)); p.prevPos.copy(p.pos);
          p.quat.setFromUnitVectors(new V(0, 0, -1), new V(e.pos.x - p.pos.x, 0, e.pos.z - p.pos.z).normalize()); p.updateAxes(); // facing her: not flying off
          // Only her fire can touch it here: no bonbon, minion or hazard of the land in the way of the dodge.
          G.enemies.shots.splice(0).forEach((x) => G.scene.remove(x.mesh));
          G.enemies.list.filter((x) => !x.boss).forEach((x) => G.enemies.removeEnemy(x));
          p.invuln = 0; p.grace = 1; G.step(1 / 30); // not step(): it makes the plane invulnerable
        }
        l.hit = m.hits - hits;
        l.hull = +(hull - p.health).toFixed(1);
        l.dazed = +(e.dazed || 0).toFixed(1);
        l.chase = e.chase || null;
        p.invuln = 99; p.health = p.maxHealth;
        return l;
      };
      r.on = rake(0);
      r.over = rake(30);
      for (const c of e.mesh.userData.parts.filter((x) => x.name === 'dragonHorn')) { let n = 0; while (!c.broken && n < 60) { G.enemies.damagePart(e, c, 1, c.obj.getWorldPosition(new V())); n++; } r.hornHits = n; }
      r.horns = rake(0);
      r.volleys = r.volleys.slice(0, 4);
      return r;
    };
    // Grandma Atolla: asleep at first (an island: low in the water, gulls round her palms), awake once you're near, afloat
    // and paddling; coconut volleys (5, then 2 with her three palms down); and her Whirlpool, with the plane held inside
    // its ring at a height: pulled at 30 m (and out unhurt: a dodge), splashed at the water line, untouched up at 100 m.
    const turtleChecks = (e, n0) => {
      const p = G.player, V = p.pos.constructor, u = e.mesh.userData, sea = () => G.world.seaLevel, r = { volleys: [], nap: !!n0?.nap, gulls: !!n0?.gulls, flip: [9, -9] }, mv = () => e.mv || {};
      const park = () => {
        const d = new V(p.pos.x - e.pos.x, 0, p.pos.z - e.pos.z);
        if (d.lengthSq() < 1) d.set(1, 0, 0);
        p.pos.copy(e.pos).addScaledVector(d.normalize(), 150).setY(sea() + 40); p.prevPos.copy(p.pos);
      };
      const fly = (n, until = () => false) => {
        for (let i = 0; i < n; i++) {
          const shots0 = new Set(G.enemies.shots), v0 = mv().volleys;
          p.grace = 1; p.health = p.maxHealth; e.hp = e.maxHp; park(); step(1);
          r.afloat = Math.abs(e.pos.y - sea()) < 0.01;
          if (!u.nap) { const z = u.flippers[0].rotation.z; r.flip = [Math.min(r.flip[0], z), Math.max(r.flip[1], z)]; }
          if (mv().volleys > v0) r.volleys.push(G.enemies.shots.filter((x) => !shots0.has(x) && x.src === e).length);
          if (until()) return true;
        }
        return false;
      };
      r.woke = fly(30 * 4, () => !u.nap);
      // The next Whirlpool, with the plane held `up` m over the sea, 40 m from its middle, while it spins.
      const whirl = (up) => {
        if (!fly(30 * 40, () => mv().tell > 0)) return null;
        const l = { tell: +mv().tell0.toFixed(2), gust: 0 };
        if (!fly(30 * 4, () => mv().pool?.phase === 'spin')) return l;
        const m = mv(), P = m.pool, c = m.catches, sp = m.splashes, hull = p.health;
        l.under = !u.rig.visible && e.shield === 0;
        for (let i = 0; i < 30 * 6 && m.pool === P && P.phase === 'spin'; i++) {
          const out = new V(1, 0, 0);
          p.pos.set(P.at.x + 40, sea() + up, P.at.z); p.prevPos.copy(p.pos);
          p.quat.setFromUnitVectors(new V(0, 0, -1), out); p.updateAxes(); // flying out of it
          G.enemies.shots.splice(0).forEach((x) => G.scene.remove(x.mesh)); // only the whirlpool can touch it here
          G.enemies.list.filter((x) => !x.boss).forEach((x) => G.enemies.removeEnemy(x));
          p.invuln = 0; p.grace = 1; G.step(1 / 30); // not step(): it makes the plane invulnerable
          l.gust = Math.max(l.gust, Math.round(p.gust.length()));
        }
        Object.assign(l, { why: P.why, caught: m.catches - c, splash: m.splashes - sp, hull: +(hull - p.health).toFixed(1), dazed: +(e.dazed || 0).toFixed(1) });
        for (let i = 0; i < 30 * 2 && m.pool === P; i++) { p.invuln = 99; park(); G.step(1 / 30); } // she bursts up
        l.back = u.rig.visible && e.shield === 1;
        p.invuln = 99; p.health = p.maxHealth;
        return l;
      };
      r.mid = whirl(30);
      r.low = whirl(7.9);
      r.high = whirl(100);
      for (const c of u.parts.filter((x) => x.name === 'palm')) { let n = 0; while (!c.broken && n < 60) { G.enemies.damagePart(e, c, 1, c.obj.getWorldPosition(new V())); n++; } r.palmHits = n; }
      const v0 = r.volleys.length;
      fly(30 * 12, () => r.volleys.length > v0);
      r.after = r.volleys[v0] ?? null;
      r.volleys = r.volleys.slice(0, 3);
      return r;
    };
    // Queen Quartzelle: in a cave she hangs upside down from the roof, feet on the rock, and walks along it (her legs
    // swing); 5-shard volleys; a 1.3 s+ rear-up while a web spins up across your path, then the web: flying through its
    // middle snares you (hull and speed lost, it tears), flying past its edge is a dodge (she's dazed); with her three
    // back crystals shattered the web is 12 m round.
    const spiderChecks = (e) => {
      const p = G.player, V = p.pos.constructor, u = e.mesh.userData, T = G.terrain, mv = () => e.mv || {};
      const r = { volleys: [], roofed: !!mv().roof, flip: +(e.flipK || 0).toFixed(2), onRock: 0, frames: 0, walked: 0, swing: [9, -9] };
      const feet = () => window.SPIDER_FEET_FOR_TEST * e.mesh.scale.x, leg = u.spiderLegs[1];
      const park = () => {
        const d = new V(p.pos.x - e.pos.x, 0, p.pos.z - e.pos.z);
        if (d.lengthSq() < 1) d.set(1, 0, 0);
        p.pos.copy(e.pos).addScaledVector(d.normalize(), 150);
        p.pos.y = Math.max(T.surfaceHeight(p.pos.x, p.pos.z) + 20, e.pos.y - 60); p.prevPos.copy(p.pos);
      };
      const fly = (n, until = () => false) => {
        for (let i = 0; i < n; i++) {
          const shots0 = new Set(G.enemies.shots), v0 = mv().volleys, at = e.pos.clone();
          p.grace = 1; p.health = p.maxHealth; e.hp = e.maxHp; park(); step(1);
          if (mv().volleys > v0) r.volleys.push(G.enemies.shots.filter((x) => !shots0.has(x) && x.src === e).length);
          if (mv().roof) { r.frames++; const dy = e.pos.y + feet() - T.ceilingHeight(e.pos.x, e.pos.z, e.pos.y); if (Math.abs(dy) < 3) r.onRock++; else { const D = (r.offRock ||= { dy: [1e9, -1e9], scale: [9, 0], n: {} }); D.dy = [Math.min(D.dy[0], Math.round(dy)), Math.max(D.dy[1], Math.round(dy))]; D.scale = [Math.min(D.scale[0], +e.mesh.scale.x.toFixed(2)), Math.max(D.scale[1], +e.mesh.scale.x.toFixed(2))]; const k = `${mv().phase}/${mv().tell > 0 ? 'tell' : '-'}/${Math.round(mv().moving || 0) > 20 ? 'fast' : 'slow'}`; D.n[k] = (D.n[k] || 0) + 1; D.zone = G.zones.current.name; } }
          r.walked += Math.hypot(e.pos.x - at.x, e.pos.z - at.z);
          const s = leg.rotation.y - leg.userData.base;
          r.swing = [Math.min(r.swing[0], +s.toFixed(2)), Math.max(r.swing[1], +s.toFixed(2))];
          if (until()) return true;
        }
        return false;
      };
      fly(30 * 6);
      r.walked = Math.round(r.walked);
      // A straight run along the cave with her starting 60 m behind you: she trails (a plane outruns her), but now and
      // then dashes past and keeps pace ahead of you, turned round to face you; every 2nd time she drops to the floor.
      {
        const m = mv(), f0 = new V(p.forward.x, 0, p.forward.z);
        if (f0.lengthSq() < 0.01) f0.set(0, 0, -1);
        f0.normalize();
        Object.assign(m, { phase: 'trail', clock: 3, dashes: 1, floorT: 0 }); // (her next dash ends in a drop to the floor)
        const at = e.pos.clone().addScaledVector(f0, 60), dashes0 = m.dashes;
        const midY = (x, z) => { const fl = T.surfaceHeight(x, z, e.pos.y), ro = T.ceilingHeight(x, z, fl + 5); return Number.isFinite(ro) ? (fl + ro) / 2 : fl + 40; };
        const R = { frames: 0, ahead: 0, shown: 0, aheadShown: 0, facing: 0, start: 0, floor: 0, line: 0, back: 0 }, drops0 = m.drops;
        for (let i = 0; i < 30 * 40; i++) {
          at.addScaledVector(f0, p.speed / 30);
          p.pos.set(at.x, midY(at.x, at.z), at.z); p.prevPos.copy(p.pos);
          p.quat.setFromUnitVectors(new V(0, 0, -1), f0); p.updateAxes();
          p.grace = 1; p.health = p.maxHealth; e.hp = e.maxHp; step(1);
          const lead = (e.pos.x - p.pos.x) * f0.x + (e.pos.z - p.pos.z) * f0.z;
          if (i === 0) R.start = Math.round(lead);
          R.frames++;
          if (lead > 0) R.ahead++;
          if (!m.roof && Math.abs(e.pos.y - feet() - T.surfaceHeight(e.pos.x, e.pos.z, e.pos.y)) < 3) R.floor++; // walking the cave floor
          if (u.dragFx?.visible) R.line = 1;
          if (R.floor && m.roof && Math.abs(e.pos.y + feet() - T.ceilingHeight(e.pos.x, e.pos.z, e.pos.y)) < 3) R.back = 1; // up on the roof again
          if (m.phase === 'show') {
            R.shown++;
            if (lead > 0) R.aheadShown++;
            const to = new V(p.pos.x - e.pos.x, 0, p.pos.z - e.pos.z).normalize();
            if (to.x * Math.sin(e.yaw) + to.z * Math.cos(e.yaw) > 0.7) R.facing++;
          }
        }
        r.race = { base: Math.round(p.baseSpeed), start: R.start, dashes: m.dashes - dashes0, ahead: +(R.ahead / R.frames).toFixed(2), shown: +(R.shown / 30).toFixed(1), aheadShown: R.shown ? +(R.aheadShown / R.shown).toFixed(2) : 0, facing: R.shown ? +(R.facing / R.shown).toFixed(2) : 0, drops: m.drops - drops0, floor: +(R.floor / 30).toFixed(1), line: R.line, back: R.back };
      }
      // The next Web Wall, with the plane flown through its plane `off` m from its middle (`off` 'edge': 25 m past its edge).
      const web = (off) => {
        if (!fly(30 * 40, () => mv().tell > 0)) return null;
        const l = { tell: +mv().tell0.toFixed(2), rear: 0, spun: 0 };
        if (!fly(30 * 4, () => { l.rear = Math.max(l.rear, +u.spiderLegs[0].children[0].rotation.z.toFixed(2)); l.spun = Math.max(l.spun, u.webFx?.group.visible ? 1 : 0); return !!mv().web; })) return l;
        const m = mv(), W = m.web, sn = m.snares, ps = m.passes, hull = p.health, speed0 = p.speed;
        Object.assign(l, { R: W.R, drawn: +u.webFx.disc.scale.x.toFixed(1) });
        const side = new V(-W.n.z, 0, W.n.x), d = off === 'edge' ? W.R + 25 : off;
        for (let i = 0; i < 4 && m.web === W && m.snares === sn; i++) {
          // Just in front of it, flying straight at it: the plane's own move this frame takes it through.
          p.pos.copy(W.c).addScaledVector(side, d).addScaledVector(W.n, -0.5); p.prevPos.copy(p.pos);
          p.quat.setFromUnitVectors(new V(0, 0, -1), W.n); p.updateAxes();
          G.enemies.shots.splice(0).forEach((x) => G.scene.remove(x.mesh)); // only her web can touch it here
          G.enemies.list.filter((x) => !x.boss).forEach((x) => G.enemies.removeEnemy(x));
          p.invuln = 0; p.grace = 1; G.step(1 / 30); // not step(): it makes the plane invulnerable
          if (W.n.dot(new V().subVectors(p.pos, W.c)) > 0) break; // through (or past) it
        }
        Object.assign(l, { snared: m.snares - sn, torn: m.web !== W, hull: +(hull - p.health).toFixed(1), slowed: +(speed0 - p.speed).toFixed(1) });
        for (let i = 0; i < 30 * 5 && m.web === W; i++) { p.pos.copy(W.c).addScaledVector(W.n, 40 + i * 0.5); p.prevPos.copy(p.pos); p.invuln = 99; G.step(1 / 30); }
        Object.assign(l, { passed: m.passes - ps, dazed: +(e.dazed || 0).toFixed(1), gone: !u.webFx.group.visible });
        p.invuln = 99; p.health = p.maxHealth;
        return l;
      };
      r.on = web(0);
      r.edge = web('edge');
      for (const c of u.parts.filter((x) => x.name === 'gem')) { let n = 0; while (!c.broken && n < 60) { G.enemies.damagePart(e, c, 1, c.obj.getWorldPosition(new V())); n++; } r.gemHits = n; }
      r.small = web(0)?.R ?? null;
      r.volleys = r.volleys.slice(0, 4);
      r.onRock = r.frames ? +(r.onRock / r.frames).toFixed(2) : 0;
      delete r.frames;
      return r;
    };
    // DJ Gigawatt: feet on the ground as he stomps along, legs swinging; a straight run with him behind you (he trails, but
    // skates ahead now and then and keeps pace facing you); 4-note volleys; a crouch, then a Bass Drop wall that rattles
    // a plane held low in its way and lets one held just over its top go (a dodge); with his speakers busted it's lower.
    const mechChecks = (e) => {
      const p = G.player, V = p.pos.constructor, u = e.mesh.userData, T = G.terrain, mv = () => e.mv || {};
      const r = { volleys: [], onGround: 0, frames: 0, walked: 0, swing: [9, -9] };
      const feet = () => window.MECH_FEET_FOR_TEST * e.mesh.scale.x, leg = u.mechLegs[0];
      let up = 60; // how high park() holds the plane over the ground
      // 150 m from him, facing him (his Bass Drop only comes from in front of you).
      const park = () => {
        const d = new V(p.pos.x - e.pos.x, 0, p.pos.z - e.pos.z);
        if (d.lengthSq() < 1) d.set(1, 0, 0);
        d.normalize();
        // (round him to a spot whose ground is near his: the land here may have deep pits, which he stays out of)
        const g0 = e.pos.y - feet();
        for (let k = 0; k < 12; k++) {
          p.pos.copy(e.pos).addScaledVector(d, 150);
          if (Math.abs(T.surfaceHeight(p.pos.x, p.pos.z) - g0) < 25) break;
          d.applyAxisAngle(new V(0, 1, 0), Math.PI / 6);
        }
        p.pos.y = T.surfaceHeight(p.pos.x, p.pos.z) + up; p.prevPos.copy(p.pos);
        p.quat.setFromUnitVectors(new V(0, 0, -1), d.negate()); p.updateAxes();
      };
      const clear = () => { G.enemies.shots.splice(0).forEach((x) => G.scene.remove(x.mesh)); G.enemies.list.filter((x) => !x.boss).forEach((x) => G.enemies.removeEnemy(x)); };
      const fly = (n, until = () => false) => {
        for (let i = 0; i < n; i++) {
          const shots0 = new Set(G.enemies.shots), v0 = mv().volleys, at = e.pos.clone();
          p.grace = 1; p.health = p.maxHealth; e.hp = e.maxHp; park(); step(1);
          if (mv().volleys > v0) r.volleys.push(G.enemies.shots.filter((x) => !shots0.has(x) && x.src === e).length);
          r.frames++;
          const dy = e.pos.y - feet() - T.surfaceHeight(e.pos.x, e.pos.z, e.pos.y);
          if (Math.abs(dy) < 3) r.onGround++;
          else { const O = (r.offGround ||= {}); const k = `${mv().phase}/${mv().tell > 0 ? 'tell' : mv().slam > 0 ? 'slam' : e.dazed > 0 ? 'dazed' : '-'}/${Math.round(mv().moving || 0) > 20 ? 'fast' : 'slow'}`; O[k] = (O[k] || 0) + 1; }
          // (what the fight looked like, for a failure's report)
          const D = (r.dbg ||= { dy: [1e9, -1e9], gone: 0, landed: 0, dead: 0, front: 0, phase: {}, far: 0, ring: 0, due: 0 });
          D.dy = [Math.min(D.dy[0], Math.round(dy)), Math.max(D.dy[1], Math.round(dy))];
          if (!G.enemies.list.includes(e)) { D.gone++; D.goneAt ??= r.frames; }
          if (p.landed) D.landed++;
          if (p.dead) D.dead++;
          const tx = e.pos.x - p.pos.x, tz = e.pos.z - p.pos.z;
          if ((p.forward.x * tx + p.forward.z * tz) / (Math.hypot(p.forward.x, p.forward.z) * Math.hypot(tx, tz) || 1) > 0.3) D.front++;
          D.phase[mv().phase] = (D.phase[mv().phase] || 0) + 1;
          if (Math.hypot(tx, tz) > 280) D.far++;
          if (mv().ring) D.ring++;
          if (mv().due) D.due++;
          D.cd = +(e.cd || 0).toFixed(1); D.att = e.attacks; D.bosses = G.enemies.list.filter((x) => x.boss).map((x) => x.kind).join();
          if (Math.abs(dy) >= 3) { const wet = (G.world.underwater ? -Infinity : G.world.seaLevel) - T.surfaceHeight(e.pos.x, e.pos.z, e.pos.y); D.wet = Math.max(D.wet ?? -1e9, Math.round(wet)); D.gy = Math.max(D.gy ?? -1e9, Math.round(T.surfaceHeight(e.pos.x, e.pos.z) - T.surfaceHeight(e.pos.x, e.pos.z, e.pos.y))); }
          D.scale = [Math.min(D.scale?.[0] ?? 9, +e.mesh.scale.x.toFixed(2)), Math.max(D.scale?.[1] ?? 0, +e.mesh.scale.x.toFixed(2))];
          D.zone = G.zones.current.name; D.sea = G.world.seaLevel; D.amp = G.world.amp; D.ver = G.terrain.version; D.rebuildAt = G.terrain.rebuildAt;
          r.walked += Math.hypot(e.pos.x - at.x, e.pos.z - at.z);
          const s = leg.rotation.x;
          r.swing = [Math.min(r.swing[0], +s.toFixed(2)), Math.max(r.swing[1], +s.toFixed(2))];
          if (until()) return true;
        }
        return false;
      };
      fly(30 * 6);
      r.walked = Math.round(r.walked);
      {
        const m = mv(), f0 = new V(p.forward.x, 0, p.forward.z);
        if (f0.lengthSq() < 0.01) f0.set(0, 0, -1);
        f0.normalize();
        // Fly the way whose ground stays nearest his for 3 km (he never walks down a cliff or into a deep pit, which a
        // straight line here might cross).
        {
          const g0 = e.pos.y - feet(), best = { k: 0, v: Infinity }, f = f0.clone();
          for (let k = 0; k < 12; k++, f.applyAxisAngle(new V(0, 1, 0), Math.PI / 6)) {
            let v = 0;
            for (let t = 100; t <= 3000; t += 50) v = Math.max(v, Math.abs(T.surfaceHeight(e.pos.x + f.x * t, e.pos.z + f.z * t) - g0));
            if (v < best.v) Object.assign(best, { k, v });
          }
          f0.applyAxisAngle(new V(0, 1, 0), (best.k * Math.PI) / 6);
        }
        Object.assign(m, { phase: 'trail', clock: 3 });
        const at = e.pos.clone().addScaledVector(f0, 60), dashes0 = m.dashes;
        const R = { frames: 0, ahead: 0, shown: 0, aheadShown: 0, facing: 0, start: 0 };
        for (let i = 0; i < 30 * 40; i++) {
          at.addScaledVector(f0, p.speed / 30);
          p.pos.set(at.x, T.surfaceHeight(at.x, at.z) + 70, at.z); p.prevPos.copy(p.pos);
          p.quat.setFromUnitVectors(new V(0, 0, -1), f0); p.updateAxes();
          p.grace = 1; p.health = p.maxHealth; e.hp = e.maxHp; step(1);
          const lead = (e.pos.x - p.pos.x) * f0.x + (e.pos.z - p.pos.z) * f0.z;
          if (i === 0) R.start = Math.round(lead);
          R.frames++;
          if (lead > 0) R.ahead++;
          if (m.phase === 'show') {
            R.shown++;
            if (lead > 0) R.aheadShown++;
            const to = new V(p.pos.x - e.pos.x, 0, p.pos.z - e.pos.z).normalize();
            if (to.x * Math.sin(e.yaw) + to.z * Math.cos(e.yaw) > 0.7) R.facing++;
          }
        }
        r.race = { start: R.start, dashes: m.dashes - dashes0, ahead: +(R.ahead / R.frames).toFixed(2), shown: +(R.shown / 30).toFixed(1), aheadShown: R.shown ? +(R.aheadShown / R.shown).toFixed(2) : 0, facing: R.shown ? +(R.facing / R.shown).toFixed(2) : 0 };
      }
      // The next Bass Drop, the plane parked `at0` m up when he stomps (the wall rises 12 m over that, at least 28 m,
      // at most 60), then held still in the wall's way ('low': 10 m over the ground; 'high': 15 m over the wall's top).
      const drop = (over, at0 = 10) => {
        up = at0;
        const done = (l) => { up = 60; return l; };
        if (!fly(30 * 40, () => mv().tell > 0)) return done(null);
        const l = { tell: +mv().tell0.toFixed(2), crouch: 0, arms: 0 };
        if (!fly(30 * 4, () => { l.crouch = Math.max(l.crouch, +(-u.rig.position.y).toFixed(2)); l.arms = Math.min(l.arms, +u.arms[0].rotation.x.toFixed(2)); return !!mv().ring; })) return done(l);
        up = 60;
        const m = mv(), W = m.ring, h0 = m.hits, ps = m.passes, hull = p.health, speed0 = p.speed;
        l.H = W.H;
        l.h0 = Math.round(W.h0);
        const a = Math.atan2(p.pos.z - W.z, p.pos.x - W.x), at = new V(W.x + Math.cos(a) * (W.r + 20), 0, W.z + Math.sin(a) * (W.r + 20));
        at.y = T.surfaceHeight(at.x, at.z) + (over === 'low' ? 10 : W.H + 15); // (heights count from the ground under the plane)
        let slowed = 0;
        for (let i = 0; i < 30 * 3 && m.ring === W && !W.past; i++) {
          p.pos.copy(at); p.prevPos.copy(at);
          clear();
          p.invuln = 0; p.grace = 1; const sp = p.speed; G.step(1 / 30); // not step(): it makes the plane invulnerable
          if (W.past) slowed = +(sp - p.speed).toFixed(1);
          if (i === 0 && u.wallFx?.group.visible) {
            // Its top band drawn at its height over the ground, all round the ring.
            const tp = u.wallFx.top.geometry.attributes.position;
            let worst = 0;
            for (let j = 0; j < tp.count; j += 2) worst = Math.max(worst, Math.abs((tp.getY(j) + tp.getY(j + 1)) / 2 - W.H - T.surfaceHeight(tp.getX(j), tp.getZ(j))));
            l.drawn = worst < 0.5 ? W.H : -1;
          }
        }
        Object.assign(l, { hits: m.hits - h0, hull: +(hull - p.health).toFixed(1), slowed, passed: m.passes - ps, dazed: +(e.dazed || 0).toFixed(1) });
        for (let i = 0; i < 30 * 5 && m.ring; i++) { park(); p.invuln = 99; G.step(1 / 30); }
        l.gone = !m.ring && !u.wallFx.group.visible;
        p.invuln = 99; p.health = p.maxHealth; p.speed = speed0;
        return done(l);
      };
      r.low = drop('low');
      r.high = drop('high');
      r.tall = drop('high', 40); // 40 m up when he stomps: a 52 m wall, still a climb
      r.aloft = drop('high', 100); // already high: a 60 m wall you were never under, so no dodge
      for (const c of u.parts.filter((x) => x.name === 'speaker')) { let n = 0; while (!c.broken && n < 60) { G.enemies.damagePart(e, c, 1, c.obj.getWorldPosition(new V())); n++; } r.speakerHits = n; }
      r.small = drop('high', 4); // low enough that the wall stays at its least (16 m with both speakers out)
      r.volleys = r.volleys.slice(0, 4);
      r.onGround = r.frames ? +(r.onGround / r.frames).toFixed(2) : 0;
      delete r.frames;
      return r;
    };
    // Baron Barnacle: feet on the seabed (here, the ground) as he scuttles, legs stepping, side-on with his face your way
    // while he trails; 4-bubble volleys; a drum with both claws up, then a Geyser Row across your path: 12 columns (3
    // gaps, one a small nudge off your line), a column flown into costs hull and speed and bobs you up, a gap flown
    // through is a dodge; with both claws off, 7 gaps.
    const hermitChecks = (e) => {
      const p = G.player, V = p.pos.constructor, u = e.mesh.userData, T = G.terrain, mv = () => e.mv || {};
      const r = { volleys: [], onGround: 0, frames: 0, walked: 0, lift: [9, -9], trail: 0, sideOn: 0, faceYou: 0 };
      const feet = () => window.HERMIT_FEET_FOR_TEST * e.mesh.scale.x, leg = u.crabLegs[1];
      const made = [], fireOrb = G.enemies.fireOrb, ownFO = Object.hasOwn(G.enemies, 'fireOrb');
      G.enemies.fireOrb = function (...a) { const o = fireOrb.apply(this, a); made.push(o); return o; };
      // 150 m from him, 40 m up, facing him (his Geyser Row only comes from in front of you).
      const park = () => {
        const d = new V(p.pos.x - e.pos.x, 0, p.pos.z - e.pos.z);
        if (d.lengthSq() < 1) d.set(1, 0, 0);
        d.normalize();
        const g0 = e.pos.y - feet();
        for (let k = 0; k < 12; k++) {
          p.pos.copy(e.pos).addScaledVector(d, 150);
          if (Math.abs(T.surfaceHeight(p.pos.x, p.pos.z) - g0) < 25) break;
          d.applyAxisAngle(new V(0, 1, 0), Math.PI / 6);
        }
        p.pos.y = T.surfaceHeight(p.pos.x, p.pos.z) + 40; p.prevPos.copy(p.pos);
        p.quat.setFromUnitVectors(new V(0, 0, -1), d.negate()); p.updateAxes();
      };
      const clear = () => { G.enemies.shots.splice(0).forEach((x) => G.scene.remove(x.mesh)); G.enemies.list.filter((x) => !x.boss).forEach((x) => G.enemies.removeEnemy(x)); };
      const fly = (n, until = () => false) => {
        for (let i = 0; i < n; i++) {
          const v0 = mv().volleys, at = e.pos.clone();
          made.length = 0;
          p.grace = 1; p.health = p.maxHealth; e.hp = e.maxHp; park(); step(1);
          // A volley is the bubbles he fires, counted as they leave him: one that bursts on a bump of the seabed in
          // the same frame still came out in the volley (`burst` counts those).
          if (mv().volleys > v0) { const mine = made.filter((x) => x.src === e); r.volleys.push(mine.length); r.burst = (r.burst || 0) + mine.filter((x) => !G.enemies.shots.includes(x)).length; }
          r.frames++;
          if (Math.abs(e.pos.y - feet() - T.surfaceHeight(e.pos.x, e.pos.z, e.pos.y)) < 3) r.onGround++;
          r.walked += Math.hypot(e.pos.x - at.x, e.pos.z - at.z);
          r.lift = [Math.min(r.lift[0], +leg.rotation.z.toFixed(2)), Math.max(r.lift[1], +leg.rotation.z.toFixed(2))];
          if (until()) return true;
        }
        return false;
      };
      fly(30 * 8);
      r.walked = Math.round(r.walked);
      // Flying straight on past him with him trailing (no dash): he scuttles side-on along your way, face toward you.
      {
        const m = mv(), f0 = new V(p.forward.x, 0, p.forward.z);
        if (f0.lengthSq() < 0.01) f0.set(0, 0, -1);
        f0.normalize();
        const g0 = e.pos.y - feet(), best = { k: 0, v: Infinity }, f = f0.clone();
        for (let k = 0; k < 12; k++, f.applyAxisAngle(new V(0, 1, 0), Math.PI / 6)) {
          let v = 0;
          for (let t = 100; t <= 1500; t += 50) v = Math.max(v, Math.abs(T.surfaceHeight(e.pos.x + f.x * t, e.pos.z + f.z * t) - g0));
          if (v < best.v) Object.assign(best, { k, v });
        }
        f0.applyAxisAngle(new V(0, 1, 0), (best.k * Math.PI) / 6);
        const at = e.pos.clone().addScaledVector(f0, 40), clock0 = m.clock;
        for (let i = 0; i < 30 * 8; i++) {
          m.phase = 'trail'; m.clock = 99;
          at.addScaledVector(f0, p.speed / 30);
          p.pos.set(at.x, T.surfaceHeight(at.x, at.z) + 60, at.z); p.prevPos.copy(p.pos);
          p.quat.setFromUnitVectors(new V(0, 0, -1), f0); p.updateAxes();
          p.grace = 1; p.health = p.maxHealth; e.hp = e.maxHp; step(1);
          const D = (r.raceDbg ||= { maxMoving: 0, swaps: 0, tells: 0, dazed: 0, blocked0: m.blocked || 0, phases: {}, dEnd: 0, lead: [1e9, -1e9] });
          D.maxMoving = Math.max(D.maxMoving, Math.round(m.moving || 0)); if (m.clock < 99) D.stepped = (D.stepped || 0) + 1; D.slam = Math.max(D.slam || 0, +(m.slam || 0).toFixed(2)); D.calm = Math.max(D.calm || 0, +G.enemies.calmTimer.toFixed(1)); D.state = e.state; D.quest = !!e.quest; if (e.mv !== m) D.swaps++; if (m.tell > 0) D.tells++; if (e.dazed > 0) D.dazed++;
          D.phases[m.phase] = (D.phases[m.phase] || 0) + 1; D.blocked = (m.blocked || 0) - D.blocked0; D.dEnd = Math.round(Math.hypot(p.pos.x - e.pos.x, p.pos.z - e.pos.z));
          const ld = Math.round((e.pos.x - p.pos.x) * f0.x + (e.pos.z - p.pos.z) * f0.z); D.lead = [Math.min(D.lead[0], ld), Math.max(D.lead[1], ld)];
          if (i < 60 || !(m.moving > 10)) continue; // (once he's turned side-on and under way)
          r.trail++;
          if (Math.abs(Math.cos(e.yaw - m.head)) < 0.5) r.sideOn++;
          const to = new V(p.pos.x - e.pos.x, 0, p.pos.z - e.pos.z).normalize();
          if (to.x * Math.sin(e.yaw) + to.z * Math.cos(e.yaw) > 0) r.faceYou++;
        }
        m.clock = clock0;
      }
      r.sideOn = r.trail ? +(r.sideOn / r.trail).toFixed(2) : 0;
      r.faceYou = r.trail ? +(r.faceYou / r.trail).toFixed(2) : 0;
      // The next Geyser Row: wait for the drum, then for the columns, then fly the plane into a column ('hit') or
      // across the row through a gap ('gap').
      const row = (how) => {
        if (!fly(30 * 40, () => mv().tell > 0)) return null;
        const l = { tell: +mv().tell0.toFixed(2), claws: 0 };
        if (!fly(30 * 4, () => { l.claws = Math.min(l.claws, +u.claws[0].rotation.x.toFixed(2)); return mv().row?.t >= 0.3; })) return l;
        const m = mv(), R = m.row, h0 = m.hits, ps = m.passes, hull = p.health, speed0 = p.speed, dazed0 = e.dazed || 0;
        Object.assign(l, { cols: R.cols.length, gaps: R.open.length, near: R.open.some((o) => Math.abs(o) >= 15 && Math.abs(o) <= 40) ? 1 : 0, ahead: R.open.includes(0) ? 1 : 0, drawn: u.rowFx?.core.visible ? u.rowFx.core.count : 0 });
        const f = new V(R.fx, 0, R.fz), side = new V(-R.fz, 0, R.fx), o = how === 'hit' ? R.cols[0].o : R.open[0];
        let slowed = 0, bob = 0;
        for (let i = 0; i < 40 && m.row === R; i++) {
          const along = how === 'hit' ? 0.5 : -15 + i;
          const at = new V(R.x, 0, R.z).addScaledVector(side, o).addScaledVector(f, along);
          at.y = T.surfaceHeight(at.x, at.z) + 20;
          p.pos.copy(at); p.prevPos.copy(at);
          p.quat.setFromUnitVectors(new V(0, 0, -1), f); p.updateAxes();
          clear();
          p.invuln = 0; p.grace = 1; const sp = p.speed, gy = p.gust.y; G.step(1 / 30); // not step(): it makes the plane invulnerable
          if (m.hits > h0 && !slowed) { slowed = +(sp - p.speed).toFixed(1); bob = +(p.gust.y - gy).toFixed(1); }
          if (how === 'hit' && i > 5) break;
          if (how === 'gap' && along > 15) break;
        }
        Object.assign(l, { hits: m.hits - h0, hull: +(hull - p.health).toFixed(1), slowed, bob, passed: m.passes - ps, dazed: +((e.dazed || 0) - dazed0).toFixed(1) });
        for (let i = 0; i < 30 * 6 && m.row; i++) { park(); p.invuln = 99; G.step(1 / 30); }
        l.gone = !m.row && !u.rowFx.group.visible;
        p.invuln = 99; p.health = p.maxHealth; p.speed = speed0; p.gust.set(0, 0, 0);
        return l;
      };
      r.hit = row('hit');
      r.gap = row('gap');
      for (const c of u.parts.filter((x) => x.name === 'pincer')) { let n = 0; while (!c.broken && n < 60) { G.enemies.damagePart(e, c, 1, c.obj.getWorldPosition(new V())); n++; } r.clawHits = n; }
      r.bare = row('gap');
      r.volleys = r.volleys.slice(0, 4);
      if (ownFO) G.enemies.fireOrb = fireOrb; else delete G.enemies.fireOrb;
      r.onGround = r.frames ? +(r.onGround / r.frames).toFixed(2) : 0;
      delete r.frames;
      return r;
    };
    // Lord Thundermutton: his model (two horns, a bell, roots, a waterfall, all moving), then straight flight with him
    // trailing and bounding ahead, then three Island Clonks: flown into, turned out of, and with both horns off.
    const ramChecks = (e) => {
      const p = G.player, V = p.pos.constructor, u = e.mesh.userData, T = G.terrain, mv = () => e.mv || {};
      const r = { parts: { horns: u.parts.filter((x) => x.name === 'ramHorn').length, bell: u.parts.filter((x) => x.mult >= 2 && x.name !== 'crown').length, roots: u.roots.length, fall: !!u.fall }, volleys: [], frames: 0, ahead: 0, behindNear: 0, show: 0, faceYou: 0, bounds: 0, dropsMax: 0, dropAge: 0, behindTells: 0 };
      const clear = () => { G.enemies.shots.splice(0).forEach((x) => G.scene.remove(x.mesh)); G.enemies.list.filter((x) => !x.boss).forEach((x) => G.enemies.removeEnemy(x)); };
      // Flying straight on along f at a steady height (clear of the ground ahead), `side` m to the right of the line.
      const f = new V(p.forward.x, 0, p.forward.z);
      if (f.lengthSq() < 0.01) f.set(0, 0, -1);
      f.normalize();
      const line = p.pos.clone();
      let y = p.pos.y, travelled = 0;
      const fly = (n, { until = () => false, side = 0, hurt = false } = {}) => {
        for (let i = 0; i < n; i++) {
          const shots0 = new Set(G.enemies.shots), v0 = mv().volleys, tell0 = mv().tell > 0;
          travelled += p.speed / 30;
          const at = line.clone().addScaledVector(f, travelled).add(new V(-f.z, 0, f.x).multiplyScalar(typeof side === 'function' ? side() : side));
          y = Math.max(y, T.surfaceHeight(at.x + f.x * 200, at.z + f.z * 200) + 90, T.surfaceHeight(at.x, at.z) + 90);
          at.y = y;
          p.pos.copy(at); p.prevPos.copy(at); p.quat.setFromUnitVectors(new V(0, 0, -1), f); p.updateAxes();
          p.health = p.maxHealth; e.hp = e.maxHp; e.dazed = 0;
          if (hurt) { clear(); p.invuln = 0; p.grace = 1; G.step(1 / 30); } else { p.grace = 1; step(1); }
          if (mv().volleys > v0) r.volleys.push(G.enemies.shots.filter((x) => !shots0.has(x) && x.src === e).length);
          if (!tell0 && mv().tell > 0) { const to = new V(e.pos.x - p.pos.x, 0, e.pos.z - p.pos.z).normalize(); if (to.dot(f) <= 0.3) r.behindTells++; }
          r.dropsMax = Math.max(r.dropsMax, u.drops?.length || 0);
          for (const d of u.drops || []) r.dropAge = Math.max(r.dropAge, +d.userData.t.toFixed(1));
          if (until()) return true;
        }
        return false;
      };
      // The model moves: fleece breathing, roots swaying, the waterfall's bands sliding.
      const snap = () => [u.puffs[1].scale.x, u.roots[0].rotation.x, u.bands[0].position.y].map((v) => +v.toFixed(3));
      const s0 = snap();
      fly(60);
      const s1 = snap();
      r.moving = s0.map((v, k) => v !== s1[k]);
      // 45 s on, straight: he stays ahead (90-260 m, in front), never right behind you, and turns to face you once landed.
      const bounds0 = mv().bounds || 0;
      fly(30 * 45, {
        until: () => {
          const to = new V().subVectors(e.pos, p.pos), d = to.length(), fwd = to.dot(f);
          r.frames++;
          if (fwd > 0.3 * d && d > 90 && d < 260) r.ahead++;
          if (fwd < 0 && d < 40) r.behindNear++;
          if (mv().phase === 'show' && mv().t > 0.5 && !(mv().tell > 0)) {
            r.show++;
            const back = Math.atan2(p.pos.x - e.pos.x, p.pos.z - e.pos.z), dyaw = Math.abs(Math.atan2(Math.sin(back - e.yaw), Math.cos(back - e.yaw)));
            if (dyaw < Math.PI / 6) r.faceYou++;
          }
          if (r.frames === 30 * 30) r.bounds30 = (mv().bounds || 0) - bounds0;
          return false;
        },
      });
      r.bounds = (mv().bounds || 0) - bounds0;
      r.ahead = r.frames ? +(r.ahead / r.frames).toFixed(2) : 0;
      r.faceYou = r.show ? +(r.faceYou / r.show).toFixed(2) : 0;
      r.raft = +u.raft.scale.x.toFixed(2);
      // The next Island Clonk: wait for the rear-up, look at the islands once they lock, then fly into them ('hit') or
      // turn out from between them ('turn').
      const clonk = (how) => {
        if (!fly(30 * 40, { until: () => mv().tell > 0 && mv().slab })) return null;
        // Level flight from here on: high enough over the next kilometre (and its sides) that the plane never has to climb
        // over a hill mid-shot (a climb isn't flying straight on, so it would throw the line off).
        for (let s = 0; s <= 1000; s += 20) for (const o of [-90, 0, 90]) y = Math.max(y, T.surfaceHeight(p.pos.x + f.x * s - f.z * o, p.pos.z + f.z * s + f.x * o) + 90);
        const m = mv(), S = m.slab, l = { tell: +m.tell0.toFixed(2) };
        if (!fly(30 * 3, { until: () => S.el >= window.BOUND_FOR_TEST.lock + 0.05 })) return l;
        Object.assign(l, { gap: Math.round(S.gapAtLock), r: S.r, edge: +(S.r - Math.abs(S.off)).toFixed(1), drawn: !!u.clonkFx?.group.visible && u.clonkFx.up.visible && u.clonkFx.down.visible });
        const h0 = m.hits, d0 = m.dodges, hull = p.health, speed0 = p.speed, score0 = G.score;
        let slowed = 0, dazed = 0;
        // turning out: from 0.25 s after the lock, drifting sideways at 20 m/s away from their centre, out to their edge
        // plus 20 m (a steady bank a player can make, not a jump)
        const t0 = G.time + 0.2, out = -Math.sign(S.off), far = l.edge + 20;
        const side = how === 'turn' ? () => out * Math.min(far, Math.max(0, G.time - t0) * 20) : 0;
        fly(30 * 2, {
          side, hurt: true,
          until: () => {
            if (m.hits > h0 && !slowed) slowed = +(speed0 - p.speed).toFixed(1);
            if (e.dazed > 0) dazed = Math.max(dazed, +e.dazed.toFixed(1));
            if (S.clapped && !l.hull) { l.hull = +(hull - p.health).toFixed(1); p.health = p.maxHealth; }
            if (S.clapped && !l.clap) l.clap = { d: Math.round(Math.hypot(p.pos.x - S.x, p.pos.z - S.z)), dy: Math.round(Math.abs(p.pos.y - S.y)), inv: +p.invuln.toFixed(2), rolled: !!p.dodging, hit: !!S.hit, t: +S.t.toFixed(2) };
            return S.clapped;
          },
        });
        Object.assign(l, { hits: m.hits - h0, dodges: m.dodges - d0, slowed, dazed, score: G.score - score0, clapped: !!S.clapped, tellLeft: +(m.tell || 0).toFixed(2) });
        p.speed = speed0;
        const clapT = G.time;
        fly(30 * 4, { until: () => !m.slab });
        l.goneIn = +(G.time - clapT).toFixed(1);
        l.gone = !m.slab && !u.clonkFx.group.visible;
        return l;
      };
      r.hit = clonk('hit');
      r.turn = clonk('turn');
      for (const c of u.parts.filter((x) => x.name === 'ramHorn')) { let n = 0; while (!c.broken && n < 60) { G.enemies.damagePart(e, c, 1, c.obj.getWorldPosition(new V())); n++; } r.hornHits = n; }
      r.bare = clonk('turn');
      r.volleys = r.volleys.slice(0, 4);
      delete r.frames;
      return r;
    };
    // Commodore Tuskworth: flying straight on he stays ahead, facing you, swooping across now and then; pebble volleys;
    // Moon Shots only from in front, down a dotted line that locks on your path: flown straight into ('hit'), turned off
    // ('turn'), or shot apart in flight ('shoot': a shot at the ball on its tee does nothing).
    const walrusChecks = (e) => {
      const p = G.player, V = p.pos.constructor, u = e.mesh.userData, T = G.terrain, mv = () => e.mv || {}, D = window.DRIVE_FOR_TEST;
      const r = { parts: { boosters: u.parts.filter((x) => x.name === 'booster').length, panel: u.parts.filter((x) => x.mult >= 2 && x.name !== 'crown').length, flames: u.flames.length, chunks: u.chunks.children.length }, volleys: [], frames: 0, ahead: 0, behindNear: 0, faceYou: 0, behindTees: 0, pebbles: 0 };
      const clear = () => { G.enemies.shots.splice(0).forEach((x) => G.scene.remove(x.mesh)); G.enemies.list.filter((x) => !x.boss).forEach((x) => G.enemies.removeEnemy(x)); };
      const f = new V(p.forward.x, 0, p.forward.z);
      if (f.lengthSq() < 0.01) f.set(0, 0, -1);
      f.normalize();
      const line = p.pos.clone();
      let y = p.pos.y, travelled = 0;
      const fly = (n, { until = () => false, side = 0, hurt = false, before = () => {} } = {}) => {
        for (let i = 0; i < n; i++) {
          const shots0 = new Set(G.enemies.shots), v0 = mv().volleys, tees0 = mv().tees || 0;
          travelled += p.speed / 30;
          const at = line.clone().addScaledVector(f, travelled).add(new V(-f.z, 0, f.x).multiplyScalar(typeof side === 'function' ? side() : side));
          y = Math.max(y, T.surfaceHeight(at.x + f.x * 200, at.z + f.z * 200) + 90, T.surfaceHeight(at.x, at.z) + 90);
          at.y = y;
          p.pos.copy(at); p.prevPos.copy(at); p.quat.setFromUnitVectors(new V(0, 0, -1), f); p.updateAxes();
          p.health = p.maxHealth; e.hp = e.maxHp; e.dazed = 0;
          before();
          if (hurt) { clear(); p.invuln = 0; p.grace = 1; G.step(1 / 30); } else { p.grace = 1; step(1); }
          if (mv().volleys > v0) { const s = G.enemies.shots.filter((x) => !shots0.has(x) && x.src === e); r.volleys.push(s.length); if (s.every((x) => x.peb && x.mesh.children.length === 1)) r.pebbles++; }
          if ((mv().tees || 0) > tees0) { const to = new V(e.pos.x - p.pos.x, 0, e.pos.z - p.pos.z).normalize(); if (to.dot(f) <= 0.3) r.behindTees++; }
          if (until()) return true;
        }
        return false;
      };
      // The model moves: boosters flickering, rubble orbiting, the flag flapping.
      const snap = () => [u.flames[0].scale.y, u.chunks.rotation.y, u.flag.rotation.y].map((v) => +v.toFixed(3));
      const s0 = snap();
      fly(60);
      const s1 = snap();
      r.moving = s0.map((v, k) => v !== s1[k]);
      // 45 s on, straight: he stays ahead (90-260 m, in front), never right behind you, and faces you.
      const sw0 = mv().swoops || 0;
      fly(30 * 45, {
        until: () => {
          const to = new V().subVectors(e.pos, p.pos), d = to.length(), fwd = to.dot(f);
          r.frames++;
          if (fwd > 0.3 * d && d > 90 && d < 260) r.ahead++;
          if (fwd < 0 && d < 40) r.behindNear++;
          const back = Math.atan2(p.pos.x - e.pos.x, p.pos.z - e.pos.z), dyaw = Math.abs(Math.atan2(Math.sin(back - e.yaw), Math.cos(back - e.yaw)));
          if (dyaw < Math.PI / 6) r.faceYou++;
          if (r.frames === 30 * 30) r.swoops30 = (mv().swoops || 0) - sw0;
          return false;
        },
      });
      r.ahead = r.frames ? +(r.ahead / r.frames).toFixed(2) : 0;
      r.faceYou = r.frames ? +(r.faceYou / r.frames).toFixed(2) : 0;
      // The next Moon Shot: wait for the tee-up, look at the line once it locks, then fly on ('hit'), turn off it at a
      // steady 20 m/s sideways ('turn') or shoot at it ('shoot', the guns held forward, 4 volleys a second; one shot at it on the tee).
      const shot = (how) => {
        if (!fly(30 * 40, { until: () => mv().tell > 0 && mv().ball })) return null;
        // Level flight from here on: high enough over the next kilometre (and its sides) that the plane never has to climb
        // over a hill mid-shot (a climb isn't flying straight on, so it would throw the line off).
        for (let s = 0; s <= 1000; s += 20) for (const o of [-90, 0, 90]) y = Math.max(y, T.surfaceHeight(p.pos.x + f.x * s - f.z * o, p.pos.z + f.z * s + f.x * o) + 90);
        const m = mv(), B = m.ball, l = { tell: +m.tell0.toFixed(2), tee: u.teeBall.visible, clubHot: 0 };
        let hpTee = null;
        if (how === 'shoot') {
          u.teeBall.updateWorldMatrix(true, false);
          const at = u.teeBall.getWorldPosition(new V()), from = at.clone().addScaledVector(new V().subVectors(p.pos, at).normalize(), 30);
          p.bullets.push({ mesh: { position: new V() }, pos: from, vel: new V().subVectors(at, from).setLength(355), life: 2, dmg: 1 });
          fly(3);
          hpTee = B.hp;
        }
        if (!fly(30 * 4, { until: () => B.locked })) return l;
        l.clubHot = +u.clubHeadMat.emissive.r.toFixed(2);
        const back = new V().subVectors(B.at, p.pos), along = back.dot(f);
        Object.assign(l, { r: B.r, onLine: +new V().copy(back).addScaledVector(f, -along).setY(0).length().toFixed(1), ahead: Math.round(along), drawn: !!u.driveFx?.line.visible && u.driveFx.dots.length >= 12, hpTee });
        const h0 = m.hits, d0 = m.dodges, k0 = m.smashed, hull = p.health, speed0 = p.speed, score0 = G.score;
        let slowed = 0, dazed = 0, k = 0, flew = false;
        const t0 = G.time, out = -Math.sign(new V().subVectors(e.pos, p.pos).dot(new V(-f.z, 0, f.x)) || 1);
        const side = how === 'turn' ? () => out * Math.max(0, G.time - t0) * 20 : 0;
        const before = () => {
          if (how !== 'shoot' || B.state !== 'fly' || k++ % 8) return; // holding the trigger, guns forward (no aiming at it)
          for (const sd of [-3.5, 3.5]) p.bullets.push({ mesh: { position: new V() }, pos: p.pos.clone().addScaledVector(p.right, sd), vel: p.forward.clone().multiplyScalar(p.speed + 300), life: 2, dmg: 1 });
        };
        fly(30 * 6, {
          side, hurt: true, before,
          until: () => {
            if (B.state === 'fly') {
              flew = true;
              // (where it passed you, for a failure's report: along your way, out to the side, up; and where its aim point was)
              const rel = new V().subVectors(B.pos, p.pos), d = rel.length(), sideV = new V(-f.z, 0, f.x);
              if (!(d >= (l.pass?.d ?? Infinity))) { const at = new V().subVectors(B.at, p.pos); l.pass = { d: Math.round(d), t: +B.t.toFixed(2), fwd: Math.round(rel.dot(f)), side: Math.round(rel.dot(sideV)), up: Math.round(rel.y), atFwd: Math.round(at.dot(f)), atSide: Math.round(at.dot(sideV)), atUp: Math.round(at.y), speed: +p.speed.toFixed(1), fy: +p.forward.y.toFixed(3) }; }
            }
            if (m.hits > h0 && !slowed) { slowed = +(speed0 - p.speed).toFixed(1); l.hull = +(hull - p.health).toFixed(1); }
            if (e.dazed > 0) dazed = Math.max(dazed, +e.dazed.toFixed(1));
            return m.ball !== B;
          },
        });
        Object.assign(l, { flew, hits: m.hits - h0, dodges: m.dodges - d0, smashed: m.smashed - k0, slowed, dazed, score: G.score - score0, gone: !m.ball && !u.driveFx.group.visible, end: B.end, minD: Math.round(B.minD ?? -1), hp: B.hp, raged: !!e.enraged });
        p.speed = speed0;
        return l;
      };
      r.hit = shot('hit');
      r.turn = shot('turn');
      r.shoot = shot('shoot');
      for (const c of u.parts.filter((x) => x.name === 'booster')) { let n = 0; while (!c.broken && n < 60) { G.enemies.damagePart(e, c, 1, c.obj.getWorldPosition(new V())); n++; } r.boosterHits = n; }
      r.bare = shot('turn');
      r.volleys = r.volleys.slice(0, 4);
      delete r.frames;
      return r;
    };
    // Where the player is (and back there): Glacierra's long checks (and Magmadora's whole round) shouldn't move every
    // later boss's fight elsewhere.
    const place = () => ({ pos: G.player.pos.clone(), prev: G.player.prevPos.clone(), quat: G.player.quat.clone(), speed: G.player.speed });
    const putBack = (s) => { const p = G.player; p.pos.copy(s.pos); p.prevPos.copy(s.prev); p.quat.copy(s.quat); p.speed = s.speed; p.updateAxes(); };
    const startBoss = (kind, opts) => {
      if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; }
      G.objectives.start(G.objectives.makeBoss(kind, opts), 'boss');
      return G.enemies.list.filter((e) => e.boss);
    };
    // Each boss's turn rolls from its own stream (the page's seed and the boss's name), and so does what comes after the
    // loop: a new boss (which reshuffles the boss deck) or a change to one boss's checks can't shift every later check.
    const ownRolls = (name) => window.__smokeSeed?.([...name].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0, (window.__smokeBase ?? 0) ^ 0x811c9dc5));
    // Bosses in the cold lands fight in Frozen Peaks, whose ice arches stand up to 150 m tall: through the boss turns an
    // arch still stands, animates and rolls its dice as usual, but the plane the checks fly about passes it as if it
    // weren't there (no shove, no knock, no threading bonus), so an arch can't move, slow or score the plane a boss's
    // checks measure, or what the next boss's turn starts from. (The arches' own check comes later.)
    const SPa = G.zones.setPieces, ownUA = Object.hasOwn(SPa, 'updateArches'), ua0 = SPa.updateArches;
    SPa.updateArches = function (dt) { const p = G.player, d = p.dead; p.dead = true; try { return ua0.call(this, dt); } finally { p.dead = d; } }; // (it leaves a gone plane alone)
    // The boss turns start from the stock plane speed and a sky with no stray islands: every objective round above
    // reshapes the world (celebrate), and how many rounds there are (a new objective type adds one) mustn't decide
    // whether a boss's checks pass. A faster plane changes every approach and timing; a sky island in the way eats
    // orbs and blocks the lines the checks fly. Put back after the loop.
    const bossSky = { islands: G.world.floatingIslands, speed: G.player.baseSpeed };
    out.bossLoopFrom = { islands: bossSky.islands, speed: bossSky.speed, stock: stockSpeed };
    G.world.floatingIslands = 0; G.player.baseSpeed = G.player.speed = stockSpeed; G.terrain.rebuildAll(); step(30);
    // Through the boss turns the journey moves on at once when a land is done (as the player flying straight through
    // its portal would), so each boss fights in the land its checks were tuned in. The portal itself has its own check.
    const NPa = G.nextPortal, ownOpen = Object.hasOwn(NPa, 'open');
    NPa.open = () => { G.zones.advance(); return null; };
    for (const kind of Object.keys(window.BOSSES_FOR_TEST)) {
      ownRolls(kind);
      // A Time Freeze or Slow-Mo grabbed from the last boss's drop would stop this one from attacking.
      G.powerups.active.clear();
      G.powerups.pickups.splice(0).forEach((k) => G.scene.remove(k.mesh));
      G.powerups.timer = 1e9;
      // The loop's boss kills count as objectives and reach new lands, so an ace squadron (aces.js) would come due and
      // join a later boss's turn (and its arrival stops regular spawns, moving that turn's rolls): none here.
      G.aces?.reset();
      // The fort needs flat land: calm the mountains for its turn so the test never depends on the terrain roll.
      // (Flat land may sit below the sea, and forts can't swim, so drain the sea too.)
      // The carrier needs open sea: calm land under a deep sea for its turn (see seaUp).
      // Magmadora needs a lava sea (any sea will do for her test): the same flood.
      // Lady Hootrude and Duchess Brûlée fly low over the land and cast a shadow on it: calm land for them too, so tall
      // peaks or rock pinnacles the loop has reached (Volcano Land's aren't calmed by amp) can't throw their checks. DJ
      // Gigawatt and Baron Barnacle never step off a cliff, so their calm land has no pinnacles, stepped cliffs, table
      // mountains or canyons either (a canyon cuts down to the sea level, here 400 m under the land).
      const { ground: walks, sea, swim } = window.BOSSES_FOR_TEST[kind], { amp, seaLevel, spikes, terrace, mesa, canyon } = G.world;
      const strider = kind === 'boomboxMech' || kind === 'hermitKing';
      const ground = walks || kind === 'harvestOwl' || kind === 'castleDragon';
      // Count Ribbiton only comes in open lands (no cave roof, tunnels, city or sea over him), Grandma Atolla on the open sea: give them open sky for their
      // turn, whatever land the loop has reached by now.
      // Duchess Brûlée's Rake check holds the plane at set heights, which a cave roof's push would undo (so do Lord
      // Thundermutton's Island Clonk and Commodore Tuskworth's Moon Shot checks: sky and space bosses, they get open sky). Queen Quartzelle
      // is the caves': give her a cave roof (the ground's rebuild below builds it).
      const roof = (kind === 'toadBaron' || kind === 'islandTurtle' || kind === 'castleDragon' || kind === 'crystalSpider' || kind === 'boomboxMech' || kind === 'hermitKing' || kind === 'cloudRam' || kind === 'moonWalrus') && { zone: G.zones.current.name, cave: G.world.cave, tunnels: G.world.tunnels, city: G.world.city, underwater: G.world.underwater };
      if (roof) Object.assign(G.world, { cave: kind === 'crystalSpider' ? 1 : 0, tunnels: 0, city: 0, underwater: false });
      if (sea || swim) seaUp();
      else if (ground) { Object.assign(G.world, { amp: 0.15, seaLevel: -400, spikes: walks && !strider ? spikes : 0 }, strider && { terrace: 0, mesa: 0, canyon: 0 }); G.terrain.rebuildAll(); step(30); }
      const done0 = G.objectives.completed, spot0 = (kind === 'auroraRay' || kind === 'lavaSerpent' || kind === 'sunBeetle' || kind === 'harvestOwl' || kind === 'castleDragon' || kind === 'boomboxMech' || kind === 'hermitKing' || kind === 'cloudRam' || kind === 'moonWalrus') && place();
      const list = startBoss(kind, { mod: null, duo: false });
      const e = list[0];
      let afloat = true;
      const turtleNap = kind === 'islandTurtle' && e.kind === kind && { nap: !!e.mesh.userData.nap, gulls: e.mesh.userData.gulls.visible }; // asleep as she comes
      // Lady Hootrude starts on top of her oak (rooted in the ground under her spawn spot; none over water or under a
      // roof), takes off within about 2 s, then flaps (her wings swing through a wide arc), banks, and her shadow lies on
      // the ground under her.
      const owlFly = kind === 'harvestOwl' && e.kind === kind && (() => {
        const u = e.mesh.userData, a = e.anchor, T = u.tree, sea = G.world.underwater ? -Infinity : G.world.seaLevel;
        const dry = G.terrain.surfaceHeight(a.x, a.z) > sea + 2 && !Number.isFinite(G.terrain.ceilingHeight(a.x, a.z, a.y));
        return { tree: !!T, dry, perched: !!u.perch, rooted: !!T && Math.abs(T.position.y - (G.terrain.surfaceHeight(T.position.x, T.position.z) - 1)) < 0.01, launch: -1, wing: [9, -9], bank: 0, shadow: null, crab: 0, backward: 0, bumped: 0 };
      })();
      // Count Ribbiton starts on top of his giant toadstool (rooted in the ground), then hops: each hop clears the ground
      // (apex 30-70 m over a straight line, higher only to clear a hill), lands him on dry ground (feet on it), never
      // attacks in the air, and his shadow lies on the ground under him.
      const toadHop = kind === 'toadBaron' && e.kind === kind && (() => {
        const u = e.mesh.userData, T = u.tree;
        return { zone: roof.zone, tree: !!T, perched: !!u.perch, rooted: !!T && Math.abs(T.position.y - (G.terrain.surfaceHeight(T.position.x, T.position.z) - 1)) < 0.01, hops: 0, apex: [Infinity, -Infinity], feet: 0, wet: 0, airAttacks: 0, shadow: null };
      })();
      // Duchess Brûlée starts lying on top of her tower (rooted in the ground, or on a cloud bank over water; none under a
      // roof), takes off within about 2 s, then flaps, banks, flies head first and casts a shadow on the ground.
      const dragonFly = kind === 'castleDragon' && e.kind === kind && (() => {
        const u = e.mesh.userData, T = u.tree, a = e.pos, roofed = Number.isFinite(G.terrain.ceilingHeight(a.x, a.z, a.y));
        const g = T && G.terrain.surfaceHeight(T.position.x, T.position.z);
        return { tower: !!T, roofed, perched: !!u.perch, rooted: !!T && (Math.abs(T.position.y - (g - 1)) < 0.01 || T.position.y >= g), onTop: !!T && Math.abs(u.perch.top + window.DRAGON_FEET_FOR_TEST * e.mesh.scale.x - e.pos.y) < 0.01, launch: -1, wing: [9, -9], bank: 0, shadow: null, backward: 0, bumped: 0 };
      })();
      for (let i = 0; i < 30 * 10; i++) {
        G.player.grace = 1; G.player.health = G.player.maxHealth; G.player.nudgeToward(swim ? e.pos.clone().setY(G.world.seaLevel + 90) : e.pos, 2, 1 / 30); step(1);
        if (sea && Math.abs(e.pos.y - G.world.seaLevel) > 0.01) afloat = false;
        if (owlFly) {
          const u = e.mesh.userData, w = u.wings[1].rotation.z, sh = u.groundShadow;
          if (owlFly.launch < 0 && !u.perch) owlFly.launch = +((i + 1) / 30).toFixed(2);
          if (!u.perch) { owlFly.wing[0] = Math.min(owlFly.wing[0], +w.toFixed(2)); owlFly.wing[1] = Math.max(owlFly.wing[1], +w.toFixed(2)); }
          owlFly.bank = Math.max(owlFly.bank, +Math.abs(e.mesh.rotation.z).toFixed(3));
          // Flying at speed (not rearing up), her body points within ~80° of where she's going: never tail first.
          // (Not just after you bumped into her: the bump knocks her back, tail first.)
          if ((e.contactCd || 0) > 0.8) owlFly.bumped++;
          else if (!u.perch && !(e.mv?.tell > 0) && Math.hypot(e.vel.x, e.vel.z) > 24) {
            const d = Math.abs(Math.atan2(Math.sin(e.mesh.rotation.y - Math.atan2(e.vel.x, e.vel.z)), Math.cos(e.mesh.rotation.y - Math.atan2(e.vel.x, e.vel.z))));
            owlFly.crab = Math.max(owlFly.crab, Math.round((d * 180) / Math.PI));
            if (d > 1.4) owlFly.backward++;
          }
          if (sh?.visible) owlFly.shadow = +(sh.position.y - G.terrain.surfaceHeight(sh.position.x, sh.position.z, e.pos.y)).toFixed(2);
        }
        if (dragonFly) {
          const u = e.mesh.userData, w = u.wings[1].rotation.z, sh = u.groundShadow;
          if (dragonFly.launch < 0 && !u.perch) dragonFly.launch = +((i + 1) / 30).toFixed(2);
          if (!u.perch) { dragonFly.wing[0] = Math.min(dragonFly.wing[0], +w.toFixed(2)); dragonFly.wing[1] = Math.max(dragonFly.wing[1], +w.toFixed(2)); }
          dragonFly.bank = Math.max(dragonFly.bank, +Math.abs(e.mesh.rotation.z).toFixed(3));
          if ((e.contactCd || 0) > 0.8) dragonFly.bumped++;
          else if (!u.perch && !(e.mv?.tell > 0) && !e.mv?.fire && Math.hypot(e.vel.x, e.vel.z) > 24) {
            const d = Math.abs(Math.atan2(Math.sin(e.mesh.rotation.y - Math.atan2(e.vel.x, e.vel.z)), Math.cos(e.mesh.rotation.y - Math.atan2(e.vel.x, e.vel.z))));
            if (d > 1.4) dragonFly.backward++;
          }
          if (sh?.visible) dragonFly.shadow = +(sh.position.y - G.terrain.surfaceHeight(sh.position.x, sh.position.z, e.pos.y)).toFixed(2);
        }
        if (toadHop && e.mv) {
          const m = e.mv, u = e.mesh.userData;
          if (m.phase === 'air' && m.t < 0.05) toadHop.apex = [Math.min(toadHop.apex[0], Math.round(m.apex)), Math.max(toadHop.apex[1], Math.round(m.apex))];
          if (m.phase === 'air' && e.attacks > (toadHop.a0 ?? e.attacks)) toadHop.airAttacks++;
          toadHop.a0 = e.attacks;
          if (m.hops > toadHop.hops) {
            toadHop.hops = m.hops;
            const g = G.terrain.surfaceHeight(e.pos.x, e.pos.z);
            toadHop.feet = Math.max(toadHop.feet, +Math.abs(e.pos.y - window.TOAD_FEET_FOR_TEST * e.mesh.scale.x - g).toFixed(2));
            if (g < G.world.seaLevel + 2) toadHop.wet++;
          }
          const sh = u.groundShadow;
          if (sh?.visible) toadHop.shadow = +(sh.position.y - G.terrain.surfaceHeight(sh.position.x, sh.position.z, e.pos.y)).toFixed(2);
        }
      }
      if (owlFly) out.owlFly = owlFly;
      if (toadHop) { delete toadHop.a0; out.toadHop = toadHop; }
      if (dragonFly) out.dragonFly = dragonFly;
      const attacks = e.attacks;
      (out.loopAt ||= {})[kind] = { zone: G.zones.current.name, speed: Math.round(G.player.speed), base: Math.round(G.player.baseSpeed), landed: !!G.player.landed, cave: G.world.cave, city: G.world.city, amp: G.world.amp, y: Math.round(G.player.pos.y - G.terrain.surfaceHeight(G.player.pos.x, G.player.pos.z)) }; // (where each boss's checks ran, for a failure's report)
      if (sea && kind === 'carrier' && e.kind === kind) out.carrier = carrierChecks(e, afloat); // the other sea boss (Grandma Atolla) has her own
      if (kind === 'fortGrump' && e.kind === kind) out.fort = fortChecks(e);
      if (swim && e.kind === kind) out.serpent = serpentChecks(e);
      if (kind === 'auroraRay' && e.kind === kind) out.ray = rayChecks(e);
      if (kind === 'sunBeetle' && e.kind === kind) out.beetle = beetleChecks(e);
      if (kind === 'harvestOwl' && e.kind === kind) out.owl = owlChecks(e);
      if (kind === 'toadBaron' && e.kind === kind) out.toad = toadChecks(e);
      if (kind === 'castleDragon' && e.kind === kind) out.dragon = dragonChecks(e);
      if (kind === 'islandTurtle' && e.kind === kind) out.turtle = turtleChecks(e, turtleNap);
      if (kind === 'crystalSpider' && e.kind === kind) out.spider = spiderChecks(e);
      if (kind === 'boomboxMech' && e.kind === kind) out.mech = mechChecks(e);
      if (kind === 'hermitKing' && e.kind === kind) out.hermit = hermitChecks(e);
      if (kind === 'cloudRam' && e.kind === kind) out.ram = ramChecks(e);
      if (kind === 'moonWalrus' && e.kind === kind) out.walrus = walrusChecks(e);
      if (e.mv) Object.assign(out.loopAt[kind], { blocked: e.mv.blocked || 0, why: e.mv.why, wl: G.world.underwater ? null : G.world.seaLevel, g: Math.round(G.terrain.surfaceHeight(e.pos.x, e.pos.z)), by: Math.round(e.pos.y), py: Math.round(G.player.pos.y) });
      e.hp = 0;
      step(3);
      out.bosses[kind] = { spawned: e.kind, attacks, done: G.objectives.completed === done0 + 1 };
      if (spot0) putBack(spot0);
      if (roof) { const { zone, ...flags } = roof; Object.assign(G.world, flags); }
      if (ground) { Object.assign(G.world, { amp, seaLevel, spikes, terrace, mesa, canyon }); G.terrain.rebuildAll(); step(30); }
      G.enemies.list.filter((x) => !x.boss).forEach((x) => G.enemies.removeEnemy(x));
    }
    if (ownUA) SPa.updateArches = ua0; else delete SPa.updateArches;
    if (!ownOpen) delete NPa.open;
    G.world.floatingIslands = bossSky.islands; G.player.baseSpeed = bossSky.speed; G.terrain.rebuildAll(); step(30);
    ownRolls('after the boss loop');
    if (!out.carrier) out.carrier = { spawned: false };
    if (!out.serpent) out.serpent = { spawned: false };
    // Magmadora is Volcano Land's: the deck never brings her anywhere else (another boss comes instead), and in Volcano
    // Land, once the openers are done, she comes first.
    {
      // (The land is only looked up by name, so the zone index is swapped without entering the zone.)
      const { ZONES } = await import('./src/zones.js');
      const O = G.objectives, saved = { deck: O.bossDeck.slice(), level: O.bossLevel, zone: G.zones.index, amp: G.world.amp, seaLevel: G.world.seaLevel };
      const draw = () => { const obj = O.makeBoss(); const k = obj.boss; obj.dispose(G); return k; };
      const L = out.serpent.lands = {};
      seaUp();
      O.bossLevel = 3;
      O.bossDeck = ['lavaSerpent', 'gooseQueen']; // (not King Drone: he's also the no-room fallback)
      G.zones.index = ZONES.findIndex((z) => z.name === 'Meadowlands');
      L.elsewhere = draw();
      L.waits = O.bossDeck.includes('lavaSerpent');
      O.bossDeck = ['lavaSerpent'];
      L.topUp = draw(); // only another land's boss left: the deck tops up rather than always bringing King Drone
      O.bossDeck = ['kingDrone', 'gooseQueen', 'lavaSerpent'];
      G.zones.index = ZONES.findIndex((z) => z.name === 'Volcano Land');
      L.home = draw();
      // Glacierra the same way, in the cold lands.
      O.bossDeck = ['auroraRay', 'gooseQueen'];
      G.zones.index = ZONES.findIndex((z) => z.name === 'Meadowlands');
      L.rayElsewhere = draw();
      O.bossDeck = ['kingDrone', 'gooseQueen', 'auroraRay'];
      G.zones.index = ZONES.findIndex((z) => z.name === 'Frozen Peaks');
      L.rayHome = draw();
      // Pharaoh Scarabus in the desert lands.
      O.bossDeck = ['sunBeetle', 'gooseQueen'];
      G.zones.index = ZONES.findIndex((z) => z.name === 'Meadowlands');
      L.beetleElsewhere = draw();
      O.bossDeck = ['kingDrone', 'gooseQueen', 'sunBeetle'];
      G.zones.index = ZONES.findIndex((z) => z.name === 'Dune Sea');
      L.beetleHome = draw();
      // Lady Hootrude in the woods lands (not Meadowlands, where it all begins).
      O.bossDeck = ['harvestOwl', 'gooseQueen'];
      G.zones.index = ZONES.findIndex((z) => z.name === 'Meadowlands');
      L.owlElsewhere = draw();
      O.bossDeck = ['kingDrone', 'gooseQueen', 'harvestOwl'];
      G.zones.index = ZONES.findIndex((z) => z.name === 'Autumn Woods');
      L.owlHome = draw();
      // Count Ribbiton in the mushroom lands (on dry land: he's a ground boss).
      Object.assign(G.world, { amp: 0.15, seaLevel: -400 }); G.terrain.rebuildAll(); step(30);
      O.bossDeck = ['toadBaron', 'gooseQueen'];
      G.zones.index = ZONES.findIndex((z) => z.name === 'Meadowlands');
      L.toadElsewhere = draw();
      O.bossDeck = ['kingDrone', 'gooseQueen', 'toadBaron'];
      G.zones.index = ZONES.findIndex((z) => z.name === 'Mushroom Forest');
      L.toadHome = draw();
      // Queen Quartzelle in the caves.
      O.bossDeck = ['crystalSpider', 'gooseQueen'];
      G.zones.index = ZONES.findIndex((z) => z.name === 'Meadowlands');
      L.spiderElsewhere = draw();
      O.bossDeck = ['kingDrone', 'gooseQueen', 'crystalSpider'];
      G.zones.index = ZONES.findIndex((z) => z.name === 'Crystal Caverns');
      L.spiderHome = draw();
      // DJ Gigawatt in the digital lands.
      O.bossDeck = ['boomboxMech', 'gooseQueen'];
      G.zones.index = ZONES.findIndex((z) => z.name === 'Meadowlands');
      L.mechElsewhere = draw();
      O.bossDeck = ['kingDrone', 'gooseQueen', 'boomboxMech'];
      G.zones.index = ZONES.findIndex((z) => z.name === 'Neon Grid');
      L.mechHome = draw();
      // Baron Barnacle on the reef.
      O.bossDeck = ['hermitKing', 'gooseQueen'];
      G.zones.index = ZONES.findIndex((z) => z.name === 'Meadowlands');
      L.hermitElsewhere = draw();
      O.bossDeck = ['kingDrone', 'gooseQueen', 'hermitKing'];
      G.zones.index = ZONES.findIndex((z) => z.name === 'Sunken Reef');
      L.hermitHome = draw();
      // Lord Thundermutton in the floating islands.
      O.bossDeck = ['cloudRam', 'gooseQueen'];
      G.zones.index = ZONES.findIndex((z) => z.name === 'Meadowlands');
      L.ramElsewhere = draw();
      O.bossDeck = ['kingDrone', 'gooseQueen', 'cloudRam'];
      G.zones.index = ZONES.findIndex((z) => z.name === 'Sky Islands');
      L.ramHome = draw();
      // Commodore Tuskworth in the space lands.
      O.bossDeck = ['moonWalrus', 'gooseQueen'];
      G.zones.index = ZONES.findIndex((z) => z.name === 'Meadowlands');
      L.walrusElsewhere = draw();
      O.bossDeck = ['kingDrone', 'gooseQueen', 'moonWalrus'];
      G.zones.index = ZONES.findIndex((z) => z.name === 'Meteor Belt');
      L.walrusHome = draw();
      // Duchess Brûlée in the castle lands.
      O.bossDeck = ['castleDragon', 'gooseQueen'];
      G.zones.index = ZONES.findIndex((z) => z.name === 'Meadowlands');
      L.dragonElsewhere = draw();
      O.bossDeck = ['kingDrone', 'gooseQueen', 'castleDragon'];
      G.zones.index = ZONES.findIndex((z) => z.name === 'Princess Kingdom');
      L.dragonHome = draw();
      // Grandma Atolla in the island seas (on open water: she's a sea boss).
      seaUp();
      O.bossDeck = ['islandTurtle', 'gooseQueen'];
      G.zones.index = ZONES.findIndex((z) => z.name === 'Meadowlands');
      L.turtleElsewhere = draw();
      O.bossDeck = ['kingDrone', 'gooseQueen', 'islandTurtle'];
      G.zones.index = ZONES.findIndex((z) => z.name === 'Tropical Archipelago');
      L.turtleHome = draw();
      G.zones.index = saved.zone;
      Object.assign(O, { bossDeck: saved.deck, bossLevel: saved.level });
      Object.assign(G.world, { amp: saved.amp, seaLevel: saved.seaLevel }); G.terrain.rebuildAll(); step(30);
      G.enemies.list.filter((x) => !x.boss).forEach((x) => G.enemies.removeEnemy(x));
    }
    // Lead bosses (the octopus & co.) hold a slot in front of you while you just fly on. Over calm land, so a
    // mountain range can't hold one back; called off rather than beaten, so no extra win reshapes the world.
    out.leadBosses = {};
    const { amp, seaLevel } = G.world;
    Object.assign(G.world, { amp: 0.15, seaLevel: -400 });
    G.terrain.rebuildAll();
    step(30);
    for (const [kind, def] of Object.entries(window.BOSSES_FOR_TEST)) {
      if (!def.lead) continue;
      // The last boss's drop is still lying around: a Time Freeze grabbed from it would stop this one cold.
      G.powerups.active.clear();
      G.powerups.pickups.splice(0).forEach((k) => G.scene.remove(k.mesh));
      // Fly on level, keeping the heading: the fights above leave the nose pointed at the last boss, maybe nearly
      // straight up or down, and hands off it stays there. A lead boss holds a slot ahead along your *flat* heading.
      G.player.spawn(G.player.pos.x, G.player.pos.z, Math.atan2(-G.player.forward.x, -G.player.forward.z));
      const spot0 = kind === 'auroraRay' && place();
      const [e] = startBoss(kind, { mod: null, duo: false });
      // Sampled twice a second for 6 s, after 6 s to fly in (it may spawn 800 m out, or behind you if you're turning).
      let ahead = 0, samples = 0;
      for (let i = 0; i < 30 * 12; i++) {
        G.player.grace = 1; G.player.health = G.player.maxHealth; step(1);
        if (i >= 180 && i % 15 === 0) {
          const to = e.pos.clone().sub(G.player.pos);
          samples++;
          if (to.dot(G.player.forward) > 40 && to.length() < 350) ahead++;
        }
      }
      out.leadBosses[kind] = { ahead: +(ahead / samples).toFixed(2), attacks: e.attacks, zone: G.zones.current.name };
      G.objectives.current.dispose(G);
      G.objectives.current = null;
      if (spot0) putBack(spot0);
      G.enemies.list.filter((x) => !x.boss).forEach((x) => G.enemies.removeEnemy(x));
    }
    // Boss signature moves: ~20 s engaged with each boss shows its move at least once (a blink, a dive, a perch...).
    // Every telegraphed hazard gives at least 1 s of warning, and no hazard or teleport starts while a boss is on a break.
    out.moves = { kinds: {}, hazards: [], chaseTeleports: 0 };
    {
      const M = out.moves, warn = G.enemies.warn, V = G.player.pos.constructor;
      G.enemies.warn = function (pos, r, color, t, onFire, opts) {
        const owner = opts?.owner, rec = { kind: owner?.kind, onBreak: !!owner?.chase, at: G.time, fired: -1 };
        M.hazards.push(rec);
        return warn.call(this, pos, r, color, t, (h) => { rec.fired = +(G.time - rec.at).toFixed(2); onFire?.(h); }, opts);
      };
      const tidy = () => {
        G.powerups.active.clear();
        G.powerups.pickups.splice(0).forEach((k) => G.scene.remove(k.mesh));
        G.enemies.list.filter((x) => !x.boss).forEach((x) => G.enemies.removeEnemy(x));
        G.enemies.shots.splice(0).forEach((s) => G.scene.remove(s.mesh));
      };
      const end = () => { if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; } tidy(); };
      const flat = (v) => v.set(G.player.forward.x, 0, G.player.forward.z).normalize();
      // Fly level at it (orbiters), or straight on (lead bosses and the Baron, who crosses in front of you).
      const STRAIGHT = new Set(['octopus', 'crab', 'puffer', 'blimpBaron', 'auroraRay']);
      // In open sky (Meadowlands, calm land): a cave's roof and bends would cut a bombing run or a dive short depending
      // on where in the cave you happen to be. Bosses in a cave and in space have their own check (moveZones).
      const { ZONES } = await import('./src/zones.js'), zone0 = G.zones.index, open = { amp: G.world.amp, seaLevel: G.world.seaLevel };
      G.zones.enter(ZONES.findIndex((z) => z.name === 'Meadowlands'), { instant: true, keepSeed: true });
      Object.assign(G.world, open); G.terrain.rebuildAll(); step(60);
      try {
        for (const [kind, def] of Object.entries(window.BOSSES_FOR_TEST)) {
          tidy();
          const land = (def.sea || def.swim) && { amp: G.world.amp, seaLevel: G.world.seaLevel };
          if (def.sea || def.swim) seaUp(); // the carrier needs open sea, Magmadora a lava sea
          G.player.spawn(G.player.pos.x, G.player.pos.z, Math.atan2(-G.player.forward.x, -G.player.forward.z));
          const spot0 = kind === 'auroraRay' && place();
          const [e] = startBoss(kind, { mod: null, duo: false });
          const prev = e.pos.clone(), f = new V(), side = new V(), track = [];
          const S = { teleport: 0, hazards: 0, run: 0, maxSpeed: 0, blobs: 0, ring: 0, angles: 0, guards: 0, shell: 0, still: 0, diveVy: 0, joust: 0, roll: -1, shields: '', lead: [Infinity, -Infinity], lateral: 0, puffShrink: 0 };
          const buckets = new Set(), lat = [];
          let stillN = 0, fireAt = -1, puff0 = -1, h0 = M.hazards.length;
          // (Queen Quartzelle's web waits while she's ahead of you, so it can take two of her rounds: a longer look, ended
          // as soon as one spins up.)
          const look = kind === 'crystalSpider' ? 30 * 45 : 30 * 20;
          for (let i = 0; i < look; i++) {
            if (i >= 30 * 20 && (e.mv?.webs || e.webTip)) break;
            G.player.grace = 1; G.player.health = G.player.maxHealth;
            e.hp = e.maxHp; // a long look at the move, not a kill (nor rage)
            if (!STRAIGHT.has(kind)) G.player.nudgeToward(new V(e.pos.x, G.player.pos.y, e.pos.z), 2, 1 / 30);
            if (kind === 'garyPrime' && i === 30 * 4) { G.input.keys.add('Space'); fireAt = G.time; }
            step(1);
            const to = new V().subVectors(e.pos, G.player.pos), dist = to.length(), speed = e.vel.length() * 0.85;
            flat(f); side.set(-f.z, 0, f.x);
            const jump = e.pos.distanceTo(prev);
            if (jump > 80) { S.teleport++; if (e.chase) M.chaseTeleports++; }
            prev.copy(e.pos);
            if (i % 15 === 0) track.push(e.pos.clone());
            S.maxSpeed = Math.max(S.maxSpeed, Math.round(speed));
            S.blobs = Math.max(S.blobs, G.enemies.shots.filter((s) => s.owner === e).length);
            const guards = G.enemies.list.filter((x) => x.guard && x.guard.boss === e && !x.guard.pop);
            const ring = guards.filter((x) => x.guard.kind === 'ring');
            S.ring = Math.max(S.ring, ring.length);
            for (const g of ring) buckets.add(Math.floor(((Math.atan2(g.pos.z - e.pos.z, g.pos.x - e.pos.x) + Math.PI) / (Math.PI * 2)) * 12));
            S.guards = Math.max(S.guards, guards.filter((x) => x.guard.kind === 'royal' && x.pos.distanceTo(e.pos) < 30).length);
            S.shell = Math.max(S.shell, guards.filter((x) => x.guard.kind === 'shell').length);
            stillN = e.mv?.sit && speed < 2 ? stillN + 1 : 0;
            S.still = Math.max(S.still, +(stillN / 30).toFixed(1));
            S.diveVy = Math.min(S.diveVy, Math.round(e.vel.y));
            // Closing from in front of your nose: its own speed toward you (real m/s).
            if (-to.dot(G.player.forward) < -0.5 * dist) S.joust = Math.max(S.joust, Math.round((-e.vel.dot(to) / dist) * 0.85));
            if (fireAt >= 0 && S.roll < 0 && e.shield === 0) S.roll = +(G.time - fireAt).toFixed(2);
            const sh = e.shield ?? 1;
            if (S.shields.at(-1) !== (sh < 1 ? 'd' : 'u')) S.shields += sh < 1 ? 'd' : 'u';
            if (i >= 180 && !e.chase) { const ahead = to.dot(f); S.lead = [Math.min(S.lead[0], Math.round(ahead)), Math.max(S.lead[1], Math.round(ahead))]; }
            lat.push(to.dot(side));
            if (lat.length > 30) lat.shift(); // 1 s
            if (i >= 180) S.lateral = Math.max(S.lateral, Math.round(Math.max(...lat) - Math.min(...lat)));
            if (e.puffT > 0 && puff0 < 0) puff0 = dist;
            if (e.puffT > 0 && puff0 >= 0) S.puffShrink = Math.max(S.puffShrink, Math.round(puff0 - dist));
            if (!(e.puffT > 0)) puff0 = -1;
          }
          G.input.keys.delete('Space');
          // The longest straight stretch: 8 s of track whose end-to-end distance is ~its path length.
          for (let a = 0; a + 16 < track.length; a++) {
            let path = 0;
            for (let k = a; k < a + 16; k++) path += track[k].distanceTo(track[k + 1]);
            const span = track[a].distanceTo(track[a + 16]);
            if (span > path * 0.97) S.run = Math.max(S.run, Math.round(span));
          }
          S.angles = buckets.size;
          S.hazards = M.hazards.length - h0;
          S.attacks = e.attacks; // context when a signature is missing
          if (e.mv?.fired !== undefined) S.fans = e.mv.fired;
          if (e.mv?.peak !== undefined) S.mirage = e.mv.peak;
          if (e.mv?.gusts !== undefined) S.gust = e.mv.gusts;
          if (e.mv?.hops !== undefined) S.hops = e.mv.hops;
          if (kind === 'castleDragon') Object.assign(S, { rakes: e.mv?.rakes || 0, tells: e.rakeTells || 0 });
          if (kind === 'islandTurtle') Object.assign(S, { whirls: e.mv?.whirls || 0, tells: e.whirlTells || 0 });
          if (kind === 'crystalSpider') Object.assign(S, { webs: e.mv?.webs || 0, tells: e.webTip ? 1 : 0 });
          if (kind === 'boomboxMech') Object.assign(S, { drops: e.mv?.drops || 0, tells: e.dropTip ? 1 : 0 });
          if (kind === 'hermitKing') Object.assign(S, { rows: e.mv?.rows || 0, tells: e.rowTip ? 1 : 0 });
          if (kind === 'cloudRam') Object.assign(S, { bounds: e.mv?.bounds || 0, clonks: e.mv?.clonks || 0, tells: e.clonkTip ? 1 : 0 });
          if (kind === 'moonWalrus') Object.assign(S, { swoops: e.mv?.swoops || 0, tees: e.mv?.tees || 0, drives: e.mv?.drives || 0 });
          M.kinds[kind] = S;
          end();
          if (spot0) putBack(spot0);
          if (land) { Object.assign(G.world, land); G.terrain.rebuildAll(); step(30); }
        }
      } finally {
        G.enemies.warn = warn;
        G.input.keys.delete('Space');
        G.zones.enter(zone0, { instant: true, keepSeed: true });
        Object.assign(G.world, open); G.terrain.rebuildAll(); step(60);
      }
    }
    // Gary Prime's cut: aimed 140 m ahead of you and 25 m up (it crosses in front of you, not through you), and a bump
    // mid-cut costs 10 hull, not his full 22.
    {
      const { MOVES } = await import('./src/bossmoves.js'), p = G.player;
      G.powerups.active.clear();
      const [e] = startBoss('garyPrime', { mod: null, duo: false });
      e.pos.copy(p.pos).addScaledVector(p.right, 120);
      MOVES.wingman.cut(G.enemies, e);
      const aim = p.pos.clone().addScaledVector(p.forward, 140).setY(p.pos.y + 25).sub(e.pos).normalize();
      out.garyCut = { aimErr: +e.dashDir.angleTo(aim).toFixed(3), burst: e.burst };
      // Ram him (no shots in flight, none due): the first bump is mid-cut, the second after it.
      const hits = [], damage = p.damage;
      p.damage = function (n, ...rest) { hits.push(n); return damage.call(this, n, ...rest); };
      const bump = () => {
        G.enemies.shots.splice(0).forEach((s) => G.scene.remove(s.mesh));
        Object.assign(e, { cd: 99, burst: 0, contactCd: 0 }); e.pos.copy(p.pos); e.vel.set(0, 0, 0);
        Object.assign(p, { invuln: 0, grace: 0, health: p.maxHealth });
        hits.length = 0; G.step(1 / 30); return hits.slice();
      };
      try { out.garyCut.bump = bump(); e.dash = 0; out.garyCut.bumpPlain = bump(); } finally { p.damage = damage; }
      G.objectives.current.dispose(G); G.objectives.current = null;
      G.enemies.list.slice().forEach((x) => G.enemies.removeEnemy(x));
      G.enemies.shots.splice(0).forEach((s) => G.scene.remove(s.mesh));
      p.health = p.maxHealth;
    }
    // Breathing room: fly straight away from a boss (an orbiter and a lead boss) and it lets the gap open well past its
    // fight distance, hovering where it lost you (within 30 m, 8 m/s once it has braked), holding its fire and letting the
    // hull mend faster (50 hp at the breakaway, 70+ 12 s later). Then it comes back, but only to a standoff (fight + 150 m,
    // ± 30) within 15 s (from up to the 650 m leash, closing at 30 m/s), and waits there, keeping its distance for the
    // 10 s you keep fleeing. Turn in and it re-engages within 8 s, its first attack 2.5 to 7 s later.
    // The breakaway is announced once (once for twins too), so are its return and its wait, and the boss bar says
    // "(lost you)" while it's loose, nothing on the way back, "(your move)" while it waits.
    out.breathing = {};
    const toasts = [], notify = G.ui.notify.bind(G.ui), spawnTimer = G.enemies.spawnTimer, baseSpeed = G.player.baseSpeed;
    try { // always undo the stubs below, even if a step throws
      G.ui.notify = (text, ...rest) => { toasts.push(text); return notify(text, ...rest); };
      const SHOOK = /lost you!|lost sight of you|Clean getaway/, BACK = /round two!|Break's over|wants a rematch/, WAIT = /waiting for you|polite distance|saved you a seat/;
      // Wrong-way nags: breaking away from a boss is a tactic, not ignoring the objective.
      const { T: TEXTS, fmt } = await import('./src/texts.js');
      const nags = (from) => toasts.slice(from).filter((t) => TEXTS.wrongWay.some((w) => fmt(w, G.objectives.current?.noun) === t)).length;
      const count = (re) => (from) => toasts.slice(from).filter((t) => re.test(t)).length;
      const shook = count(SHOOK), back = count(BACK), waiting = count(WAIT);
      const barText = () => document.getElementById('boss-name').textContent;
      // Real hits from here on (step() makes the plane invulnerable); grace still saves it from the terrain.
      const live = () => { G.player.grace = 1; G.player.invuln = 0; G.enemies.spawnTimer = 1e9; G.step(1 / 30); };
      const awayFrom = (e) => G.player.spawn(G.player.pos.x, G.player.pos.z, Math.atan2(e.pos.x - G.player.pos.x, e.pos.z - G.player.pos.z));
      const towards = (e) => G.player.spawn(G.player.pos.x, G.player.pos.z, Math.atan2(G.player.pos.x - e.pos.x, G.player.pos.z - e.pos.z));
      const safe = (n = 1) => { for (let i = 0; i < n; i++) { G.player.grace = 1; G.player.health = G.player.maxHealth; step(1); } };
      // Fly at it (a lead boss settles in front by itself) until it's in range and has been on you a while: only then
      // does flying off count as a breakaway (passing it on the way in may have set one off already).
      const engage = (list) => {
        const near = (e) => e.def.lead || e.pos.distanceTo(G.player.pos) < e.def.orbit + 20;
        for (let i = 0; i < 30 * 30 && !list.every((e) => near(e) && !e.chase && e.engagedT > 4.5); i++) {
          G.player.grace = 1; G.player.health = G.player.maxHealth;
          if (!list[0].def.lead) G.player.nudgeToward(list[0].pos, 2, 1 / 30);
          step(1);
        }
      };
      const clearSky = () => { G.enemies.list.filter((x) => !x.boss).forEach((x) => G.enemies.removeEnemy(x)); G.enemies.shots.splice(0).forEach((s) => G.scene.remove(s.mesh)); };
      const endBoss = () => { G.objectives.current.dispose(G); G.objectives.current = null; clearSky(); };
      for (const kind of ['kingDrone', 'octopus']) {
        G.powerups.active.clear();
        G.powerups.pickups.splice(0).forEach((k) => G.scene.remove(k.mesh));
        G.player.spawn(G.player.pos.x, G.player.pos.z, Math.atan2(-G.player.forward.x, -G.player.forward.z));
        const [e] = startBoss(kind, { mod: null, duo: false });
        const fight = e.def.lead || e.def.orbit, hint4s = G.objectives.current.hints.some((h) => /4 seconds/.test(h));
        // Engage it (a lead boss settles in front by itself; fly at an orbiter), then turn straight away from it.
        const fly = (n, at) => { for (let i = 0; i < n; i++) { G.player.grace = 1; G.player.health = G.player.maxHealth; if (at) G.player.nudgeToward(e.pos, 2, 1 / 30); step(1); } };
        fly(30 * 8);
        for (let i = 0; i < 30 * 30 && !e.def.lead && e.pos.distanceTo(G.player.pos) > fight + 20; i++) fly(1, true);
        fly(e.def.lead ? 30 * 5 : 30 * 2);
        engage([e]);
        // A pass on the way in may already have counted as a breakaway (and had its toast): start this one fresh.
        e.breaks = 0;
        G.enemies.shookAt = G.enemies.backAt = G.enemies.waitAt = -99;
        awayFrom(e);
        let gap = 0, start = -1, caughtAt = -1, waitAt = -1, waitIn = -1, waitDist = -1, minWait = Infinity, stayed = true, turnAt = -1, backAt = -1, reIn = -1;
        let quiet = false, attacks0 = 0, attacksBack = 0, again = -1, hull = -1, homeOff = 0, braking = 0, hovering = 0;
        let lostYou = false, barBack = true, barReturn = false, barWait = false, breatherWait = false, toasts0 = toasts.length, shookN = 0, backN = 0, waitN = 0, nags0 = 0, nagsAway = -1;
        for (let i = 0; i < 30 * 75; i++) {
          if (start < 0) safe(); else {
            if (turnAt >= 0) G.player.nudgeToward(e.pos, 2, 1 / 30); // 10 s into its wait: turn in for the rematch
            live();
          }
          const dist = e.pos.distanceTo(G.player.pos);
          if (start < 0 && e.chase === 'loose') {
            // The breakaway starts: patch-up test from 50 hp, as if just hit (orbs already in flight are cleared).
            start = i; attacks0 = e.attacks; nags0 = toasts.length; G.player.health = 50; G.player.sinceHit = 0; clearSky();
          }
          if (start >= 0 && e.chase === 'loose') {
            // Hovering where it lost you (enemies run at 0.85 pace: real speed is vel × 0.85).
            homeOff = Math.max(homeOff, e.pos.distanceTo(e.home));
            const v = e.vel.length() * 0.85;
            if ((i - start) / 30 < 1.55) braking = Math.max(braking, v); else hovering = Math.max(hovering, v);
          }
          if (caughtAt < 0 && e.chase === 'catch') { caughtAt = i; backN = back(toasts0); barBack = barText().includes('(lost you)'); }
          if (caughtAt < 0) gap = Math.max(gap, dist);
          if (start >= 0 && caughtAt < 0 && barText().includes('(lost you)')) lostYou = true;
          if (e.chase === 'catch' && /\((lost you|your move)\)/.test(barText())) barReturn = true;
          if (caughtAt >= 0 && waitAt < 0 && e.chase === 'wait') { waitAt = i; waitIn = (i - caughtAt) / 30; waitDist = Math.round(dist - fight); }
          if (waitAt >= 0 && turnAt < 0) {
            // Keep fleeing for 10 s: it keeps its distance and keeps waiting.
            minWait = Math.min(minWait, dist - fight);
            stayed &&= e.chase === 'wait';
            barWait ||= barText().includes('(your move)');
            breatherWait ||= G.enemies.breather; // shadowing you from its standoff is no rest: normal mending
            if (i - waitAt >= 30 * 10) { turnAt = i; shookN = shook(toasts0); waitN = waiting(toasts0); nagsAway = nags(nags0); }
          }
          if (turnAt >= 0 && backAt < 0 && !e.chase) { backAt = i; reIn = (i - turnAt) / 30; quiet = e.attacks === attacks0; attacksBack = e.attacks; }
          if (start >= 0 && i - start === 30 * 12) hull = Math.round(G.player.health);
          if (backAt >= 0 && again < 0 && e.attacks > attacksBack) again = (i - backAt) / 30;
          if (hull >= 0 && backAt >= 0 && (again >= 0 || i - backAt > 30 * 8)) break;
          if (turnAt >= 0 && backAt < 0 && i - turnAt > 30 * 10) break;
        }
        out.breathing[kind] = {
          fight, gap: Math.round(gap), waitIn, waitDist, minWait: Math.round(minWait), stayed, reIn, quiet, again, hull,
          homeOff: Math.round(homeOff), braking: +braking.toFixed(1), hovering: +hovering.toFixed(1),
          lostYou, barBack, barReturn, barWait, breatherWait, shook: shookN, back: backN, wait: waitN, nags: nagsAway, hint4s,
        };
        if (kind === 'kingDrone') {
          // Breaking away again without hurting it: a shorter loose spell (8 s, then 6 s of enemy time, which runs at 0.85
          // pace; the leash may end one sooner), and it really is over within that. Shooting it resets that.
          const looseFor = () => {
            engage([e]);
            awayFrom(e);
            let t0 = -1;
            for (let i = 0; i < 30 * 30; i++) {
              fly(1);
              if (t0 < 0 && e.chase === 'loose') t0 = i;
              if (t0 >= 0 && e.chase !== 'loose') return { t: (i - t0) / 30, max: e.looseMax };
            }
            return { t: -1 };
          };
          const first = { t: +((caughtAt - start) / 30).toFixed(2), max: e.looseMax };
          const second = looseFor();
          e.hp -= 5;
          out.breathing.repeat = { first, second, afterHit: looseFor() };
        }
        G.objectives.current.dispose(G);
        G.objectives.current = null;
        G.enemies.list.filter((x) => !x.boss).forEach((x) => G.enemies.removeEnemy(x));
      }
      // Twins: two bosses losing you is still one breakaway, so one "shook off" toast.
      {
        G.player.spawn(G.player.pos.x, G.player.pos.z, Math.atan2(-G.player.forward.x, -G.player.forward.z));
        const pair = startBoss('kingDrone', { mod: null, duo: true });
        engage(pair);
        // Passes on the way in may have set off a breakaway (and its toast, which rate-limits the next one), as may the
        // King Drone's repeats above: start this one fresh, and count from here.
        pair.forEach((e) => { e.breaks = 0; });
        G.enemies.shookAt = G.enemies.backAt = -99;
        const t0 = toasts.length, mid = pair[0].pos.clone().lerp(pair[1].pos, 0.5);
        G.player.spawn(G.player.pos.x, G.player.pos.z, Math.atan2(mid.x - G.player.pos.x, mid.z - G.player.pos.z));
        let both = false;
        for (let i = 0; i < 30 * 12 && !pair.some((e) => e.chase === 'catch'); i++) { step(1); both ||= pair.every((e) => e.chase === 'loose'); }
        out.breathing.twins = { shook: shook(t0), both, breaks: pair.map((e) => e.breaks) };
        G.objectives.current.dispose(G);
        G.objectives.current = null;
        clearSky();
      }
      // From here on at a fresh run's top speed (BASE_SPEED in player.js): the world mutations above may have raised it.
      G.player.baseSpeed = 44;
      // A fresh boss that turns up past the leash (spawn spot plus height) just flies in and fights: no "coming back" or
      // waiting at a standoff before you ever met it.
      {
        G.player.spawn(G.player.pos.x, G.player.pos.z, Math.atan2(-G.player.forward.x, -G.player.forward.z));
        const [e] = startBoss('kingDrone', { mod: null, duo: false }), t0 = toasts.length;
        e.pos.copy(G.player.pos).addScaledVector(G.player.forward.clone().setY(0).normalize(), 700).setY(G.player.pos.y + 60);
        let onBreak = false, attackIn = -1;
        for (let i = 0; i < 30 * 15 && attackIn < 0; i++) { G.player.nudgeToward(e.pos, 2, 1 / 30); safe(); onBreak ||= !!e.chase; if (e.attacks > 0) attackIn = +(i / 30).toFixed(1); }
        out.breathing.farSpawn = { onBreak, attackIn, waitToasts: waiting(t0) };
        endBoss();
      }
      // A boss faster than you still can't keep up with you flying off: Turbo Gary Prime, enraged (a 66 m/s cruise), is
      // shaken off flying straight at base speed, no boost, within 6 s (turning away from his orbit, not mid strafing run).
      {
        G.player.spawn(G.player.pos.x, G.player.pos.z, Math.atan2(-G.player.forward.x, -G.player.forward.z));
        const [e] = startBoss('garyPrime', { mod: 'turbo', duo: false });
        e.enraged = true;
        engage([e]);
        for (let i = 0; i < 30 * 20 && !(e.dash <= 0 && Math.abs(e.pos.distanceTo(G.player.pos) - e.def.orbit) < 30); i++) { G.player.nudgeToward(e.pos, 2, 1 / 30); safe(); }
        e.breaks = 0;
        awayFrom(e);
        let t = -1;
        for (let i = 0; i < 30 * 12 && t < 0; i++) { safe(); if (e.chase === 'loose') t = +(i / 30).toFixed(1); }
        out.breathing.gary = { t, speed: Math.round(G.player.speed) };
        endBoss();
      }
      // Boosted U-turn from deep inside the orbit (Gary Prime, Steven), not mid-charge: it lets go within 4 s of the turn.
      out.breathing.uturn = {};
      for (const kind of ['garyPrime', 'seagullSteven']) {
        G.player.spawn(G.player.pos.x, G.player.pos.z, Math.atan2(-G.player.forward.x, -G.player.forward.z));
        const [e] = startBoss(kind, { mod: null, duo: false });
        engage([e]);
        for (let i = 0; i < 30 * 20 && !(e.dash <= 0 && e.pos.distanceTo(G.player.pos) < e.def.orbit * 0.5); i++) { G.player.nudgeToward(e.pos, 2, 1 / 30); safe(); }
        e.breaks = 0;
        const d0 = Math.round(e.pos.distanceTo(G.player.pos));
        G.player.boost = 1;
        G.input.keys.add('ShiftLeft');
        const V = G.player.forward.constructor, f0 = G.player.forward.clone().setY(0).normalize(), turn = new V(), up = new V(0, 1, 0);
        for (let i = 0; i < 30 * 10 && G.player.forward.dot(f0) > -0.95; i++) {
          turn.copy(G.player.forward).setY(0).normalize().applyAxisAngle(up, -0.6);
          G.player.nudgeToward(G.player.pos.clone().addScaledVector(turn, 100), 3, 1 / 30);
          safe();
        }
        let t = e.chase === 'loose' ? 0 : -1;
        for (let i = 0; i < 30 * 10 && t < 0; i++) { safe(); if (e.chase === 'loose') t = +((i + 1) / 30).toFixed(1); }
        G.input.keys.delete('ShiftLeft');
        out.breathing.uturn[kind] = { d0, t };
        endBoss();
      }
      // No free sniping: shoot a boss that has lost you and it fights back at once (out of 'loose' within 0.1 s, first
      // attack about 1.2 s of enemy time later).
      {
        G.player.spawn(G.player.pos.x, G.player.pos.z, Math.atan2(-G.player.forward.x, -G.player.forward.z));
        const [e] = startBoss('kingDrone', { mod: null, duo: false });
        engage([e]);
        awayFrom(e);
        for (let i = 0; i < 30 * 20 && e.chase !== 'loose'; i++) safe();
        safe(30); // well into its sulk
        const loose = e.chase === 'loose', a0 = e.attacks;
        e.hp -= 5;
        let left = -1, attack = -1;
        for (let i = 0; i < 30 * 5 && attack < 0; i++) {
          safe();
          if (left < 0 && e.chase !== 'loose') left = +((i + 1) / 30).toFixed(2);
          if (e.attacks > a0) attack = +((i + 1) / 30).toFixed(2);
        }
        out.breathing.snipe = { loose, left, attack, chase: e.chase };
        endBoss();
      }
      // Turn-back rematch: flee for 14 s, then turn round. It's well clear (fight + 120 m+), comes in no faster than
      // 33 m/s while you close, and its first attack comes at least 4 s after the turn.
      {
        G.player.spawn(G.player.pos.x, G.player.pos.z, Math.atan2(-G.player.forward.x, -G.player.forward.z));
        const [e] = startBoss('gooseQueen', { mod: null, duo: false });
        engage([e]);
        e.breaks = 0;
        awayFrom(e);
        safe(30 * 14);
        const atTurn = Math.round(e.pos.distanceTo(G.player.pos) - e.def.orbit), state = e.chase, a0 = e.attacks;
        towards(e);
        let speed = 0, reIn = -1, firstAtk = -1;
        for (let i = 0; i < 30 * 15 && firstAtk < 0; i++) {
          G.player.nudgeToward(e.pos, 2, 1 / 30);
          safe();
          if (reIn < 0) { if (e.chase) speed = Math.max(speed, e.vel.length() * 0.85); else reIn = +(i / 30).toFixed(1); }
          if (e.attacks > a0) firstAtk = +(i / 30).toFixed(1);
        }
        out.breathing.rematch = { atTurn, state, speed: +speed.toFixed(1), reIn, firstAtk };
        endBoss();
      }
      // Hanging about at the standoff (circling it, not fleeing) doesn't stall the fight: it attacks within ~7 s of
      // arriving there. Persuasion's "approach" leaves a waiting boss where it is, and pulls an engaged one no closer
      // than its standoff.
      {
        G.player.spawn(G.player.pos.x, G.player.pos.z, Math.atan2(-G.player.forward.x, -G.player.forward.z));
        const [e] = startBoss('kingDrone', { mod: null, duo: false });
        const standoff = e.def.orbit + 150;
        engage([e]);
        e.breaks = 0;
        awayFrom(e);
        for (let i = 0; i < 30 * 40 && e.chase !== 'wait'; i++) safe();
        const arrived = e.chase === 'wait', was = e.pos.clone();
        G.objectives.current.approach(G, 0.45);
        const pulledWaiting = +e.pos.distanceTo(was).toFixed(1), a0 = e.attacks, V = G.player.forward.constructor, side = new V();
        const round = () => side.subVectors(e.pos, G.player.pos).setY(0).normalize().set(side.z, 0, -side.x); // neither towards nor away
        round();
        G.player.spawn(G.player.pos.x, G.player.pos.z, Math.atan2(-side.x, -side.z)); // stop fleeing: turn to circle it
        let attackIn = -1;
        for (let i = 0; i < 30 * 12 && attackIn < 0; i++) {
          round();
          G.player.nudgeToward(G.player.pos.clone().addScaledVector(side, 100), 2, 1 / 30);
          safe();
          if (e.attacks > a0) attackIn = +(i / 30).toFixed(1);
        }
        // Engaged, 350 m off: a 0.45 approach (27% of the way) would bring it to 255 m, but it stops at the standoff.
        const dir = new V().subVectors(e.pos, G.player.pos).normalize();
        e.pos.copy(G.player.pos).addScaledVector(dir, 350);
        const engaged = !e.chase;
        G.objectives.current.approach(G, 0.45);
        out.breathing.standoff = { arrived, pulledWaiting, attackIn, engaged, pulledTo: +(e.pos.distanceTo(G.player.pos) - standoff).toFixed(1) };
        endBoss();
      }
      // Realistic flee from a lead boss: bank round 180° on boost, then fly on. Little damage once the turn is done, and
      // once it has fallen back past fight + 120 m (within 4 s of the turn) it never comes closer while behind you: it
      // lets you go, then waits at its standoff for as long as you keep going (25 s here).
      out.fleeLead = {};
      for (const [kind, def] of Object.entries(window.BOSSES_FOR_TEST)) {
        if (!def.lead) continue;
        G.powerups.active.clear();
        G.powerups.pickups.splice(0).forEach((k) => G.scene.remove(k.mesh));
        G.player.spawn(G.player.pos.x, G.player.pos.z, Math.atan2(-G.player.forward.x, -G.player.forward.z));
        const [e] = startBoss(kind, { mod: null, duo: false });
        step(30 * 12); // it flies in and settles in front
        G.player.health = G.player.maxHealth;
        G.player.boost = 1;
        G.input.keys.add('ShiftLeft');
        const V = G.player.forward.constructor, f0 = G.player.forward.clone().setY(0).normalize(), turn = new V(), up = new V(0, 1, 0);
        let turned = 0;
        for (; turned < 30 * 10 && G.player.forward.dot(f0) > -0.95; turned++) {
          // Bank right: keep aiming a little to the right of the nose, level.
          turn.copy(G.player.forward).setY(0).normalize().applyAxisAngle(up, -0.6);
          G.player.nudgeToward(G.player.pos.clone().addScaledVector(turn, 100), 3, 1 / 30);
          live();
        }
        const hp0 = G.player.health;
        let lost = 0, clear = -1, closest = Infinity;
        for (let i = 0; i < 30 * 25; i++) {
          live();
          if (i === 30 * 15 - 1) { lost = Math.round(hp0 - G.player.health); G.input.keys.delete('ShiftLeft'); }
          const dist = e.pos.distanceTo(G.player.pos) - def.lead;
          if (clear < 0 && dist > 120) clear = +(i / 30).toFixed(1);
          if (clear >= 0 && e.behind) closest = Math.min(closest, Math.round(dist));
        }
        out.fleeLead[kind] = { turn: +(turned / 30).toFixed(1), lost, clear, closest, chase: e.chase };
        G.objectives.current.dispose(G);
        G.objectives.current = null;
        clearSky();
      }
    } finally {
      G.player.baseSpeed = baseSpeed;
      G.ui.notify = notify;
      G.enemies.spawnTimer = spawnTimer;
    }
    G.player.health = G.player.maxHealth;
    Object.assign(G.world, { amp, seaLevel });
    G.terrain.rebuildAll();
    step(30);
    // Twins with a modifier: two bosses share one objective; it only completes when both are down.
    const twins = startBoss('gooseQueen', { mod: 'turbo', duo: true });
    step(30);
    twins[0].hp = 0;
    step(3);
    const halfDone = G.objectives.current?.type === 'boss';
    twins[1].hp = 0;
    step(3);
    out.twins = { count: twins.length, name: twins[0].short, halfDone, done: !G.objectives.current };
    G.enemies.list.filter((x) => !x.boss).forEach((x) => G.enemies.removeEnemy(x));
    G.powerups.pickups.splice(0).forEach((k) => G.scene.remove(k.mesh)); // the twins' drops: leftovers, not relax-mode spawns
    G.powerups.timer = 5;

    // Relax mode: objectives, enemies and pickups go away and stay away; an interrupted boss comes back.
    startBoss('megaUfo', { mod: null, duo: false });
    G.enemies.spawn('drone', G.player.pos.clone().addScaledVector(G.player.forward, 200));
    G.setRelax(true);
    G.powerups.timer = 0;
    step(30 * 30);
    out.relax = {
      objective: !!G.objectives.current, enemies: G.enemies.list.length, pickups: G.powerups.pickups.length,
      bodyClass: document.body.classList.contains('relax'), panelHidden: getComputedStyle(document.getElementById('objective')).display === 'none',
    };
    G.setRelax(false);
    step(30 * 6);
    out.relax.backObjective = G.objectives.current?.type;
    if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; }
    G.enemies.list.filter((x) => !x.quest).forEach((x) => G.enemies.removeEnemy(x));

    // Weak points and breakable parts, hit with real bullets placed on the part.
    // Isolate these checks: no new spawns, so no stray enemy can fly through a target part and eat the bullets.
    G.powerups.active.clear();
    G.powerups.pickups.splice(0).forEach((k) => G.scene.remove(k.mesh)); // flying through one would change the bullets
    G.powerups.timer = 1e9;
    G.enemies.spawnTimer = 1e9;
    G.enemies.list.filter((e) => !e.boss).forEach((e) => G.enemies.removeEnemy(e));
    const ahead = () => G.player.pos.clone().addScaledVector(G.player.forward, 120).setY(G.player.pos.y + 40);
    const at = new G.player.pos.constructor();
    const shots = [];
    const shootAt = (part) => {
      part.obj.getWorldPosition(at);
      // Bullets still in flight (e.g. from the boss fight, fired straight ahead) would hit the target too.
      while (G.player.bullets.length) G.player.removeBullet(0);
      G.player.shootCd = 0;
      const n = G.player.bullets.length;
      G.player.fire();
      const mine = G.player.bullets.slice(n);
      for (const b of mine) { b.pos.copy(at); b.vel.set(0, 0, 0); }
      const hp = part.hp;
      step(1);
      // Kept in the report so a failure says what happened to each shot.
      shots.push({ part: part.name, hp: `${hp}->${part.hp}`, bullets: mine.length, unspent: mine.filter((b) => G.player.bullets.includes(b)).length, dead: G.player.dead, active: [...G.powerups.active.keys()].join('+') });
    };
    const partOf = (e, name) => e.mesh.userData.parts.find((x) => x.name === name && !x.broken);
    const dmg = G.player.stats.damage;
    G.powerups.active.set('freeze', 999); // hold enemies still so a placed bullet stays on its part
    // New enemies turn to face the plane on their first update, so let each settle before aiming at its parts.
    const blimp = G.enemies.spawn('blimp', ahead());
    blimp.hp = 100;
    step(1);
    const hp0 = blimp.hp;
    shootAt(partOf(blimp, 'gondola'));
    out.weakPointDamage = hp0 - blimp.hp;          // 2 bullets × weak multiplier 2
    out.weakPointExpected = 4 * dmg;
    if (partOf(blimp, 'gondola')) shootAt(partOf(blimp, 'gondola')); // with the double-damage perk, the first shot already broke it
    out.gondolaStopsBombs = !!blimp.noBombs;
    const drone = G.enemies.spawn('drone', ahead());
    drone.hp = 100;
    step(1);
    for (let k = 0; k < 2 && partOf(drone, 'rotor'); k++) shootAt(partOf(drone, 'rotor'));
    out.droneFalling = drone.state === 'falling';
    G.powerups.active.delete('freeze');
    for (let i = 0; i < 30 * 30 && !drone.dead; i++) step(1);
    out.droneCrashed = drone.dead;
    G.enemies.list.filter((e) => !e.boss).forEach((e) => G.enemies.removeEnemy(e));
    G.powerups.active.clear();
    // Like the game, only put the cannon on gentle ground (on a steep slope its barrel sinks into the hill).
    let cannonPos = ahead();
    for (let k = 0; k < 40 && !G.enemies.isGentleGround(cannonPos.x, cannonPos.z); k++) {
      cannonPos = ahead().addScaledVector(G.player.right, (k % 2 ? 1 : -1) * 20 * (1 + (k >> 1)));
    }
    cannonPos.y = G.terrain.surfaceHeight(cannonPos.x, cannonPos.z);
    const cannon = G.enemies.spawn('cannon', cannonPos);
    cannon.hp = 100;
    G.powerups.active.set('freeze', 999);
    step(1);
    for (let k = 0; k < 3 && !cannon.disarmed; k++) shootAt(partOf(cannon, 'barrel'));
    out.cannonDisarmed = !!cannon.disarmed;
    if (!out.cannonDisarmed || !out.gondolaStopsBombs) out.partShots = shots;
    G.powerups.active.delete('freeze');
    G.enemies.spawnTimer = 5;

    // Power-ups: a pickup spawns ahead, flying into it activates it, and every type runs and expires.
    G.powerups.pickups.splice(0).forEach((k) => G.scene.remove(k.mesh));
    G.powerups.timer = 0;
    step(2);
    const pickup = G.powerups.pickups[0];
    out.pickupSpawned = !!pickup;
    if (pickup) { G.player.pos.copy(pickup.pos); step(2); }
    out.pickupCollected = G.powerups.active.size > 0 || G.player.health === G.player.maxHealth;
    // No more pickups during the wear-off wait: flying into a fresh one would keep a power-up active.
    G.powerups.timer = 1e9;
    G.powerups.pickups.splice(0).forEach((k) => G.scene.remove(k.mesh));
    for (const id of Object.keys(window.POWERUPS_FOR_TEST || {})) { G.powerups.activate(id); }
    G.input.keys.add('Space');
    step(30 * 5);
    G.input.keys.delete('Space');
    out.powerupsActiveMidway = G.powerups.active.size;
    const longest = Math.max(...Object.values(window.POWERUPS_FOR_TEST).map((d) => d.dur)) * G.progress.durationMul;
    out.longestPowerup = longest;
    step(30 * Math.ceil(longest - 5 + 3));
    out.powerupsActiveAfterAMinute = G.powerups.active.size;
    // Durations were stretched ~1.6x (Nov 2026): every timed power-up lasts at least 1.5x what it used to.
    const OLD_DUR = { shield: 30, rapid: 30, triple: 30, homing: 30, turbo: 20, slowmo: 25, freeze: 14, double: 45, ghost: 20, mega: 25, tiny: 30 };
    out.powerupDurShort = Object.entries(OLD_DUR).filter(([id, d]) => !(window.POWERUPS_FOR_TEST[id]?.dur >= d * 1.5)).map(([id]) => id);
    // Turbo never boosts for you: with it active and boost not held, no boost. Held, it's faster than plain boost and
    // the tank doesn't drain, even from nearly empty.
    {
      const p = G.player, fb = p.freeBoost, tank = p.boost;
      p.freeBoost = 0;
      const plainMul = p.boostMul();
      G.powerups.active.set('turbo', 10);
      const idle = p.throttle(1 / 30, { boost: false });
      p.boost = 0.01;
      let held = true;
      for (let i = 0; i < 30; i++) held = p.throttle(1 / 30, { boost: true }) && held;
      out.turbo = { idle, held, tank: +p.boost.toFixed(3), plainMul, turboMul: p.boostMul() };
      G.powerups.active.delete('turbo');
      p.freeBoost = fb; p.boost = tank; p.boosting = false;
    }
    // Boost kick: pressing boost starts a small camera jolt, not again while held, never with reduced motion or in
    // photo mode. Speed widens the view by 20 degrees per 1x over cruise.
    {
      const p = G.player, sh = G.camShake, fb = p.freeBoost, tank = p.boost, rm = G.comfort.reducedMotion;
      const press = () => { sh.t = 0; p.pressedBoost = false; p.whooshAt = -1e9; p.throttle(1 / 30, { boost: true }); return +sh.t.toFixed(3); };
      p.freeBoost = 0; p.boost = 1;
      G.comfort.reducedMotion = false;
      const kick = press(), kickAmp = sh.amp;
      sh.t = 0; p.whooshAt = -1e9; p.throttle(1 / 30, { boost: true }); const held = sh.t === 0; // held: no second kick
      G.comfort.reducedMotion = true;
      const still = press();
      G.comfort.reducedMotion = false;
      const photo = G.photo, wasOn = photo?.active;
      if (photo) photo.active = true; else G.photo = { active: true };
      const inPhoto = press();
      if (photo) photo.active = wasOn; else delete G.photo;
      sh.t = 0; G.comfort.reducedMotion = rm;
      p.freeBoost = fb; p.boost = tank; p.boosting = false; p.pressedBoost = false;
      out.boostKick = { kick, kickAmp, held, still, inPhoto };
    }

    // Mega Ram (Nov 2026): a regular enemy pops on contact for 1.5x its points, a boss rammed loses MEGA.boss of its
    // max hull, is dazed and shoved, and enemy hits on you do half. Tiny Ace: a shot that would have hit a normal plane
    // whiffs past for +15, and flying low pays daredevil points (none high up).
    {
      const p = G.player, E = G.enemies, P = G.powerups;
      const { MEGA, TINY } = await import('./src/powerups.js');
      const st = E.spawnTimer, calm = E.calmTimer;
      E.spawnTimer = 1e9; E.calmTimer = 0; E.streakAt = -Infinity;
      P.active.clear(); P.active.set('mega', 10); P.update(0);
      const mega = { scale: p.sizeScale };
      const drone = E.spawn('drone', p.pos.clone().addScaledVector(p.forward, 2));
      const s0 = G.score;
      step(1);
      Object.assign(mega, { popped: drone.dead, pts: G.score - s0, want: Math.round(drone.def.score * MEGA.bonus) });
      const boss = E.spawnBoss('thunder', p.pos.clone().addScaledVector(p.forward, 3));
      boss.contactCd = 0;
      const bhp = boss.hp, h0 = p.health;
      step(1);
      Object.assign(mega, { boss: +((bhp - boss.hp) / boss.maxHp).toFixed(3), dazed: boss.dazed > 0, cd: boss.contactCd > 0, bump: +(h0 - p.health).toFixed(2) });
      E.removeEnemy(boss); E.hazards.clear();
      p.invuln = 0; p.dodging = false; p.health = p.maxHealth;
      p.damage(10);
      mega.armored = +(p.maxHealth - p.health).toFixed(2);
      P.active.clear(); P.update(0); p.health = p.maxHealth;
      p.damage(10);
      mega.plain = +(p.maxHealth - p.health).toFixed(2);
      p.health = p.maxHealth; p.invuln = 99;
      // Tiny Ace.
      P.active.set('tiny', 10); P.update(0);
      const tiny = { scale: p.sizeScale };
      const shot = E.fireOrb(p.pos.clone().addScaledVector(p.right, 4), p.forward.clone(), 0, 5);
      const s1 = G.score, h1 = p.health;
      E.updateShots(1 / 30);
      Object.assign(tiny, { whiffed: !!shot.whiffed, pts: G.score - s1, hurt: h1 - p.health });
      shot.life = 0; E.updateShots(1 / 30);
      const y0 = p.pos.y;
      P.lowT = 0; p.pos.y = G.terrain.surfaceHeight(p.pos.x, p.pos.z, p.pos.y) + 5;
      const s2 = G.score; P.daredevil(TINY.pay + 0.05); tiny.low = G.score - s2;
      // High up: 300 m over the ground, or halfway to the roof in a cave, tunnel or the reef (a boss test's extra win can
      // move the run on a zone, and 300 m up in the caverns is inside the rock, which counts as low).
      const roof = G.terrain.ceilingHeight(p.pos.x, p.pos.z, p.pos.y);
      P.lowT = 0; p.pos.y = Number.isFinite(roof) ? (p.pos.y + roof) / 2 : p.pos.y + 300;
      Object.assign(tiny, { zone: G.zones.current.name, room: Number.isFinite(roof) ? Math.round(roof - p.pos.y) : null });
      const s3 = G.score; P.daredevil(TINY.pay + 0.05); tiny.high = G.score - s3;
      p.pos.y = y0;
      P.active.clear(); P.update(0);
      // Shockwave (replaced Objective Radar, Nov 2026): a pulse pops a drone in range, chips a blimp, wipes a shot in
      // range, leaves a drone out of range alone, then waits SHOCK.every s; with nothing near it holds its charge; a boss
      // in range loses a slice of its hull.
      const { SHOCK } = await import('./src/powerups.js');
      P.active.set('shock', 10); P.shockT = 0;
      const ahead = (m) => p.pos.clone().addScaledVector(p.forward, m).addScaledVector(p.up, 2);
      const nearD = E.spawn('drone', ahead(30)), farD = E.spawn('drone', ahead(160)), blimp = E.spawn('blimp', ahead(-40));
      const orb = E.fireOrb(ahead(20), p.forward.clone(), 0, 5), bhp0 = blimp.hp;
      const s4 = G.score;
      P.shockwave(0.01);
      const shock = { popped: nearD.dead, farAlive: !farD.dead, blimpHit: +(bhp0 - blimp.hp).toFixed(2), shotGone: !E.shots.includes(orb), pts: G.score - s4, cd: +P.shockT.toFixed(2) };
      const bhp1 = blimp.hp; P.shockwave(1); shock.waits = blimp.hp === bhp1;
      for (const e of [farD, blimp]) if (!e.dead) E.removeEnemy(e);
      P.shockT = 0; P.shockwave(0.01); shock.holds = P.shockT === 0;
      const sb = E.spawnBoss('thunder', ahead(30)), sbh = sb.hp;
      P.shockwave(0.01); shock.boss = +((sbh - sb.hp) / sb.maxHp).toFixed(3);
      E.removeEnemy(sb); E.hazards.clear();
      P.active.clear(); P.update(0); P.shockT = 0;
      E.spawnTimer = st; E.calmTimer = calm;
      out.sizePU = { mega, tiny, shock, whiff: TINY.whiff, rate: TINY.rate, megaBoss: MEGA.boss, shockDmg: SHOCK.dmg, shockEvery: SHOCK.every };
      // Buddy Plane (Nov 2026): the wingman swoops into formation off your right wing, shoots a (frozen) drone down with
      // its own homing tracers (the kill and points are yours, and it cheers), then flies off when the power-up ends.
      const { BUDDY } = await import('./src/buddy.js');
      E.spawnTimer = 1e9; E.calmTimer = 0;
      P.buddy.remove(); P.activate('buddy'); P.active.set('freeze', 10);
      step(30 * (BUDDY.arrive + 0.3));
      const B = P.buddy, rel = B.pos.clone().sub(p.pos);
      const buddy = { phase: B.phase, right: +rel.dot(p.right).toFixed(1), close: rel.length() < 40 };
      for (const e of [...E.list]) if (!e.boss) E.removeEnemy(e); // nothing nearer for it to pick instead
      // It isn't a sure shot (plain tracers, a wobble, a wide volley now and then), so the drone is held 150 m ahead and it
      // gets a while to bring it down.
      const bd = E.spawn('drone', ahead(150)), s5 = G.score;
      let tracers = 0, homing = false;
      for (let i = 0; i < 30 * 15 && !bd.dead; i++) {
        bd.pos.copy(ahead(150));
        step(1);
        const mine = p.bullets.filter((b) => b.buddy);
        tracers = Math.max(tracers, mine.length); homing ||= mine.some((b) => b.homing);
      }
      Object.assign(buddy, { tracers, homing, downed: bd.dead, byBuddy: !!bd.byBuddy, pts: G.score - s5, cheered: B.kills, scale: +B.model?.group.scale.x.toFixed(2), every: BUDDY.every });
      if (!bd.dead) E.removeEnemy(bd);
      P.active.delete('buddy'); P.active.delete('freeze'); step(1);
      buddy.leaving = B.phase;
      step(30 * (BUDDY.leave + 0.5));
      buddy.gone = !B.here;
      E.spawnTimer = st; E.calmTimer = calm;
      out.buddyPU = buddy;
    }

    // Hit-stop (Nov 2026): shooting down a regular freezes frame() for HIT_STOP; small fry (a bee) and kills not by
    // the player don't, and nothing does with reduced motion.
    {
      const E = G.enemies, { HIT_STOP } = await import('./src/enemies.js');
      const at = G.player.pos.clone().addScaledVector(G.player.forward, 200).setY(G.player.pos.y + 150), hs = {}, rm = G.comfort.reducedMotion;
      const keep = { score: G.score, kills: G.stats.kills, streak: E.streak, streakAt: E.streakAt };
      const killOne = (type, by) => { G.hitStop = 0; const e = E.spawn(type, at.clone(), { quiet: true }); E.kill(E.list.indexOf(e), by); return +G.hitStop.toFixed(3); };
      G.comfort.reducedMotion = false;
      Object.assign(hs, { drone: killOne('drone', true), bee: killOne('bee', true), crash: killOne('drone', false) });
      G.comfort.reducedMotion = true; hs.reduced = killOne('drone', true);
      G.comfort.reducedMotion = rm; G.hitStop = 0;
      G.score = keep.score; G.stats.kills = keep.kills; E.streak = keep.streak; E.streakAt = keep.streakAt;
      out.hitStop = { ...hs, want: HIT_STOP };
    }

    // Destructible terrain: bullets and enemy orbs that hit the ground dig craters, and the mesh follows.
    const spot = G.player.pos.clone().addScaledVector(G.player.forward, 80);
    const ground0 = G.terrain.surfaceHeight(spot.x, spot.z);
    const snapshot = (c) => { const m = new Map(); for (let dx = -6; dx <= 6; dx += 2) for (let dz = -6; dz <= 6; dz += 2) m.set(dx + ',' + dz, G.terrain.surfaceHeight(c.x + dx, c.z + dz)); return (x, z) => m.get(Math.round(x - c.x) + ',' + Math.round(z - c.z)); };
    const bulletBefore = snapshot(spot);
    G.player.shootCd = 0;
    const nb = G.player.bullets.length;
    G.player.fire();
    for (const b of G.player.bullets.slice(nb)) { b.pos.set(spot.x, ground0 - 1, spot.z); b.vel.set(0, 0, 0); }
    step(30); // bullets land, the chunk under them rebuilds
    // Deepest drop on the rendered mesh around the impact (the 8 m vertex grid rarely lines up with the exact spot).
    const deepestDrop = (c, before) => {
      let best = 0;
      for (let dx = -6; dx <= 6; dx += 2) for (let dz = -6; dz <= 6; dz += 2) best = Math.max(best, before(c.x + dx, c.z + dz) - G.terrain.surfaceHeight(c.x + dx, c.z + dz));
      return +best.toFixed(2);
    };
    out.bulletCrater = deepestDrop(spot, bulletBefore);
    // The orb lands on open ground: inside an old crater (a boss going down leaves a deep one) a new hit only merges into
    // it and may not dig any deeper, under a tunnel's rock lip the ground's height reads as the lip's top, and on a city block the orb lands on a rooftop. 60 m to
    // the right of the bullet spot, or further on until clear of both.
    const untouched = (c) => [0, 12, -12].every((dx) => [0, 12, -12].every((dz) => window.WORLD_FOR_TEST.craterDepthAt(c.x + dx, c.z + dz) === 0 && !(G.world.tunnels && G.terrain.overhang(c.x + dx, c.z + dz)))) && (!G.world.city || [0, 6, -6].every((dx) => [0, 6, -6].every((dz) => window.WORLD_FOR_TEST.cityRoofAt(c.x + dx, c.z + dz) === -Infinity)));
    let orbSpot = spot.clone().addScaledVector(G.player.right, 60), orbK = 0;
    while (!untouched(orbSpot) && orbK < 40) { orbSpot.addScaledVector(G.player.forward, 15); orbK++; }
    const orbGround0 = G.terrain.surfaceHeight(orbSpot.x, orbSpot.z);
    const orbBefore = snapshot(orbSpot);
    G.enemies.fireOrb(orbSpot.clone().setY(orbGround0 + 3), new G.player.pos.constructor(0, -1, 0), 50, 10);
    step(30);
    out.orbCrater = deepestDrop(orbSpot, orbBefore);
    out.orbAt = { k: orbK, roof: G.world.city ? window.WORLD_FOR_TEST.cityRoofAt(orbSpot.x, orbSpot.z) : null, ground: Math.round(orbGround0), sea: G.world.seaLevel, tunnels: G.world.tunnels, city: G.world.city, cave: G.world.cave, depth: +window.WORLD_FOR_TEST.craterDepthAt(orbSpot.x, orbSpot.z).toFixed(1) };
    // A burst of 20 bullets into one spot digs a big pit, and the mesh shows it right away (not a chunk per 0.15 s).
    const pitSpot = spot.clone().addScaledVector(G.player.right, -60);
    const pitBefore = snapshot(pitSpot);
    for (let s = 0; s < 10; s++) {
      G.player.shootCd = 0;
      const n0 = G.player.bullets.length;
      G.player.fire();
      for (const b of G.player.bullets.slice(n0)) { b.pos.set(pitSpot.x, G.terrain.surfaceHeight(pitSpot.x, pitSpot.z) - 1, pitSpot.z); b.vel.set(0, 0, 0); }
      step(2);
    }
    step(6); // 0.2 s after the last hit
    out.pit = { mesh: deepestDrop(pitSpot, pitBefore), depth: +window.WORLD_FOR_TEST.craterDepthAt(pitSpot.x, pitSpot.z).toFixed(1) };
    // A minute's worth of hits scattered over one 160 m crater cell (far away, so nothing rebuilds) keeps the cell's
    // crater list short: hits merge into the craters already there.
    const far = G.player.pos.clone().addScaledVector(G.player.forward, 6000);
    for (let k = 0; k < 3000; k++) G.terrain.deform(far.x + Math.random() * 160, far.z + Math.random() * 160, 13, 4);
    out.pit.cellMax = window.WORLD_FOR_TEST.craterCellMax();

    // Boss moves in a cave (a roof) and in space (no ground): movers that pick spots in the air (Steven's circle, the
    // Godfeather's perches, the Mothership's blinks, King Drone's thrones) stay inside the gap and keep fighting.
    {
      const zone = G.zones.index, { ZONES } = await import('./src/zones.js'), V = G.player.pos.constructor;
      const tidy = () => {
        G.powerups.active.clear();
        G.powerups.pickups.splice(0).forEach((k) => G.scene.remove(k.mesh));
        G.enemies.list.filter((x) => !x.boss).forEach((x) => G.enemies.removeEnemy(x));
        G.enemies.shots.splice(0).forEach((s) => G.scene.remove(s.mesh));
      };
      out.moveZones = {};
      for (const name of ['Crystal Caverns', 'Low Orbit']) {
        G.zones.enter(ZONES.findIndex((z) => z.name === name));
        step(60);
        for (const kind of ['seagullSteven', 'pigeonDon', 'megaUfo', 'kingDrone']) {
          ownRolls(`${name}/${kind}`); // each run rolls from its own stream, so earlier checks can't shift where it blinks or perches
          tidy();
          G.player.spawn(G.player.pos.x, G.player.pos.z, Math.atan2(-G.player.forward.x, -G.player.forward.z));
          if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; }
          G.objectives.start(G.objectives.makeBoss(kind, { mod: null, duo: false }), 'boss');
          const e = G.enemies.list.find((x) => x.boss);
          let outside = 0, sat = false, gap = Infinity;
          for (let i = 0; i < 30 * 12; i++) {
            G.player.grace = 1; G.player.health = G.player.maxHealth; e.hp = e.maxHp;
            G.player.nudgeToward(new V(e.pos.x, G.player.pos.y, e.pos.z), 2, 1 / 30);
            step(1);
            const roof = G.terrain.ceilingHeight(e.pos.x, e.pos.z, e.pos.y), floor = G.terrain.surfaceHeight(e.pos.x, e.pos.z, e.pos.y);
            if (e.pos.y > roof - e.radius + 1 || e.pos.y < floor) outside++;
            gap = Math.min(gap, roof - floor);
            sat ||= !!e.mv?.sit;
          }
          out.moveZones[`${name}/${kind}`] = { outside, sat, attacks: e.attacks, gap: Number.isFinite(gap) ? Math.round(gap) : null, r: Math.round(e.radius) }; // (gap and r: for debugging)
          G.objectives.current.dispose(G);
          G.objectives.current = null;
          tidy();
        }
      }
      G.zones.enter(zone);
      step(60);
    }
    // Zones: completing objectives flies you on to the next zone; every zone loads cleanly.
    const zone0 = G.zones.index;
    G.zones.sinceZone = 2; // one objective away from the next zone
    if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; }
    G.objectives.completed = 1;
    G.objectives.next();
    G.objectives.complete(false);
    // Finishing a land opens a portal to the next one (nextportal.js) instead of switching at once. Fly past it and it
    // tags along behind you; turn round and fly through it, and you're on into the next land.
    {
      const NP = G.nextPortal, g = NP.gate, p = G.player, r = {};
      const fly = (n) => { for (let k = 0; k < n; k++) { p.grace = 5; p.invuln = 99; G.step(1 / 30); } };
      const face = (dir) => { p.quat.setFromAxisAngle(new p.pos.constructor(0, 1, 0), Math.atan2(-dir.x, -dir.z)); p.updateAxes(); };
      r.open = !!g && g.index === zone0 + 1 && G.zones.index === zone0;
      if (g) {
        r.ahead = Math.round(p.pos.distanceTo(g.pos));
        const side = g.pos.clone().sub(p.pos).setY(0).normalize();
        face(new p.pos.constructor(-side.z, 0, side.x)); // fly on beside it, not into it
        fly(150); // 5 s: past the usual 3-4 s gap between objectives
        r.scale = +g.mesh.scale.x.toFixed(2);
        r.picture = !!g.mesh.userData.view.material.map?.image;
        r.label = document.getElementById('zone').textContent;
        r.stayed = G.zones.index === zone0 && NP.gate === g;
        r.paused = !G.objectives.current; // it's the objective now: nothing new starts
        r.card = document.getElementById('obj-title')?.textContent ?? G.ui.el.objTitle.textContent;
        // Fly away: 500 m beyond it, heading on away from it. It follows, but keeps a good way back, facing you.
        const away = p.pos.clone().sub(g.pos).setY(0).normalize().negate();
        face(away);
        p.pos.copy(g.pos).addScaledVector(away, 500); p.prevPos.copy(p.pos);
        const d0 = p.pos.distanceTo(g.pos);
        fly(90);
        const back = g.pos.clone().sub(p.pos);
        const toPlane = back.clone().negate().setY(0).normalize();
        r.follow = { d0: Math.round(d0), d3: Math.round(back.length()), behind: back.dot(p.forward) < 0, following: g.following, clear: Math.round(g.pos.y - G.terrain.surfaceHeight(g.pos.x, g.pos.z, g.pos.y)), facing: +g.normal.dot(toPlane).toFixed(2) };
        r.stillHere = G.zones.index === zone0 && NP.gate === g;
        // Turn round and fly in through its middle.
        p.pos.copy(g.pos).addScaledVector(g.normal, 1); p.prevPos.copy(p.pos);
        face(g.normal.clone().negate());
        for (let k = 0; k < 10 && G.zones.index === zone0; k++) fly(1);
        r.through = G.zones.index === zone0 + 1 && !NP.gate;
      }
      out.nextPortal = r;
    }
    out.zoneAdvanced = G.zones.index === zone0 + 1;
    // Smooth arrival: a fog bank rolls in before the land swaps (rebuild waits, counted as stale), then lifts; the sky
    // colours blend slowly (still on their way after 2 s, settled after 15 s).
    {
      const fog = G.scene.fog, sky = G.sky, far0 = Math.min(1380, 1250 * sky.fogNow);
      const pending = G.terrain.rebuildAt !== null && G.terrain.stale, v0 = G.terrain.version;
      const gap = () => sky.cur.horizon.clone().sub(sky.tgt.horizon).toArray().reduce((m, c) => Math.max(m, Math.abs(c)), 0);
      const gap0 = gap();
      step(30);
      const at1 = { far: fog.far / far0, rebuilt: G.terrain.version > v0 };
      step(30);
      const at2 = { gap: gap() };
      step(13 * 30);
      out.zoneShift = { pending, at1, gap0: +gap0.toFixed(3), gap2: +at2.gap.toFixed(3), far15: +(fog.far / Math.min(1380, 1250 * sky.fogNow)).toFixed(2), gap15: +gap().toFixed(3), stale15: G.terrain.stale };
    }
    out.zoneBanner = [...document.querySelectorAll('#banner li')].map((l) => l.textContent);
    out.zones = [];
    const { ZONES: ALL } = await import('./src/zones.js'), zoneCount = ALL.length;
    // The Haunted Hollow and the Lost Temple (the last two) load in their own check below, so this loop takes the same
    // rolls and ends in the same land (Alien World) as before they existed, and the checks after it fly the same world.
    const LATE = ['Haunted Hollow', 'Lost Temple'];
    const { CURVE, AXIS_CURVE, CURVE_AXIS } = await import('./src/curve.js');
    const { PROPS } = await import('./src/models.js');
    const instances = (type, fn) => { // every placed (not blown-away) instance of a prop type in the loaded chunks
      const m = new G.camera.matrix.constructor(), v = pp0.clone();
      for (const c of G.terrain.chunks.values()) for (const im of c.props.children) {
        if (im.geometry !== PROPS[type].geo) continue;
        for (let k = 0; k < im.count; k++) { im.getMatrixAt(k, m); if (m.elements[0] || m.elements[2]) fn(v.setFromMatrixPosition(m)); }
      }
    };
    const pp0 = G.player.pos;
    const COUNTRY = ['picnicTable', 'tractor', 'camperVan', 'skiLift', 'gasStation'];
    out.countrySeen = {};
    for (let i = 0; i < zoneCount; i++) {
      if (LATE.includes(ALL[i].name)) continue;
      G.zones.enter(i);
      step(90);
      const z = G.zones.current, pp = G.player.pos;
      const ground = G.terrain.surfaceHeight(pp.x, pp.z), roof = G.terrain.ceilingHeight(pp.x, pp.z);
      out.zones.push({
        name: z.name, ground: Math.round(ground), asteroids: G.zones.asteroids.list.length,
        roof: Number.isFinite(roof) ? Math.round(roof) : null, gap: Number.isFinite(roof) ? Math.round(roof - ground) : null,
        planeUnderRoof: pp.y < roof, curve: +(CURVE.value * 1e4).toFixed(2),
        axisCurve: +(AXIS_CURVE.value * 1e4).toFixed(2), axis: [CURVE_AXIS.value.x, CURVE_AXIS.value.y], sea: G.world.seaLevel,
      });
      for (const t of COUNTRY) instances(t, () => { out.countrySeen[t] = (out.countrySeen[t] || 0) + 1; });
      // ---- Cloud Kingdom: cloud islands float near the player, every island has a centrepiece standing on its top
      // (not on the cloud sea far below), and the new props turn up.
      if (z.name === 'Cloud Kingdom') {
        const isles = [], seen = {}, CENTRE = ['cloudCastle', 'marbleTemple', 'goldenGate', 'skyLighthouse', 'giantHarp', 'balloonDock', 'rainbowArch', 'wingedStatue'];
        instances('cloudIsland', (v) => isles.push(v.clone()));
        for (const t of [...CENTRE, 'cloudPuff', 'skyLantern', 'cloudWhale']) instances(t, () => { seen[t] = (seen[t] || 0) + 1; });
        let onTop = 0;
        for (const t of CENTRE) instances(t, (v) => { if (isles.some((s) => Math.hypot(s.x - v.x, s.z - v.z) < 1 && v.y - s.y > 0 && v.y - s.y < 10)) onTop++; });
        out.cloudKingdom = {
          islands: isles.length, near: isles.filter((s) => Math.hypot(s.x - pp.x, s.z - pp.z) < 800).length, onTop,
          kinds: Object.keys(seen).length, seen, aboveGround: isles.every((s) => s.y > G.terrain.surfaceHeight(s.x, s.z) + 100),
        };
      }
      if (z.world.city) {
        // Metropolis: buildings are ground with sheer walls. Flying into one crashes (Ghost Mode skims onto the roof),
        // an avenue is clear to fly down low (the crop-dusting objective completes there), and the props sit where they belong.
        const W = await import('./src/world.js');
        const p = G.player, V = pp.constructor, hp = p.health, cooldown = G.objectives.cooldown, puTimer = G.powerups.timer;
        const B = G.world.city, sea = G.world.seaLevel, bx0 = Math.floor(pp.x / B), bz0 = Math.floor(pp.z / B);
        const city = { tallest: 0, buildings: 0, meshes: [...G.terrain.chunks.values()].filter((c) => c.city).length };
        let wall = null;
        for (let bx = bx0 - 12; bx <= bx0 + 12; bx++) {
          for (let bz = bz0 - 12; bz <= bz0 + 12; bz++) {
            const blk = W.cityBlock(bx, bz);
            for (const b of blk.lots) {
              city.buildings++;
              city.tallest = Math.max(city.tallest, b.tiers[b.tiers.length - 1].top - b.base);
              const t = b.tiers[0], x = bx * B + (blk.x0 - bx * B) / 2, z = (t.z0 + t.z1) / 2; // the middle of the road west of it
              if (!wall && t.top - W.cityGround(x, z) >= 40 && b.x0 - blk.x0 < 10 && W.cityGround(x, z) > sea + 3) wall = { x, z, t, street: W.cityGround(x, z) };
            }
          }
        }
        if (!wall) throw new Error('Metropolis: no building found to fly into');
        const inside = new V((wall.t.x0 + wall.t.x1) / 2, 0, (wall.t.z0 + wall.t.z1) / 2);
        city.street = Math.round(W.heightAt(wall.x, wall.z));
        city.roof = Math.round(W.heightAt(inside.x, inside.z));
        city.sheer = G.terrain.surfaceHeight(wall.t.x0 + 0.5, wall.z) === wall.t.top && G.terrain.surfaceHeight(wall.t.x0 - 0.5, wall.z) < W.cityGround(wall.t.x0 - 0.5, wall.z) + 1; // street level at the wall's foot (the road can slope)
        // Deterministic: the same seed plans the same city after the cache is cleared.
        const sample = () => Array.from({ length: 40 }, (_, k) => W.heightAt(pp.x + (k % 8) * 37 - 150, pp.z + Math.floor(k / 8) * 53 - 130)).join();
        const before = sample();
        W.clearCity();
        city.deterministic = sample() === before;

        if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; }
        G.objectives.cooldown = 1e9;
        G.powerups.timer = 1e9;
        G.powerups.pickups.splice(0).forEach((k) => G.scene.remove(k.mesh));
        G.powerups.active.clear();
        p.health = 1e6; // enemies aren't what this checks
        p.maneuver = null;
        let reason = null;
        const crash = p.crash.bind(p);
        p.crash = (r) => { reason ||= r; crash(r); };
        const fly = (x, y, z, yaw, frames, each) => {
          p.pos.set(x, y, z); p.prevPos.copy(p.pos); p.dead = false; p.model.group.visible = true; p.health = 1e6; // a crash zeroed it
          for (let k = 0; k < frames && !p.dead; k++) {
            p.invuln = 0; p.grace = 0;
            p.quat.setFromAxisAngle(new V(0, 1, 0), yaw); p.updateAxes(); // level, holding the heading
            G.step(1 / 30);
            each?.();
          }
        };
        G.terrain.update(new V(wall.x, 0, wall.z), 200);
        fly(wall.x, wall.street + 12, wall.z, -Math.PI / 2, 60); // heading +x, 12 m up, straight at the wall
        city.wallCrash = reason;
        reason = null;
        G.powerups.active.set('ghost', 10);
        fly(wall.x, wall.street + 12, wall.z, -Math.PI / 2, 30);
        city.ghostOnRoof = !p.dead && reason === null && p.pos.y >= wall.t.top;
        G.powerups.active.clear();

        // Low down an avenue: find a dry, flat 500 m stretch, then crop-dust along it with no safety net.
        let run = null;
        for (let k = -6; k <= 6 && !run; k++) {
          const x = (Math.floor(bx0 / 4) + k) * 4 * B + 20;
          for (let z = pp.z - 1500; z < pp.z + 1500 && !run; z += B) {
            let lo = Infinity, hi = -Infinity;
            for (let d = 0; d <= 500; d += 8) { const g = W.cityGround(x, z + d); lo = Math.min(lo, g); hi = Math.max(hi, g); }
            if (lo > sea + 3 && hi - lo < 4) run = { x, z, y: hi + 12 };
          }
        }
        if (!run) throw new Error('Metropolis: no dry avenue found');
        G.terrain.update(new V(run.x, 0, run.z + 250), 200);
        G.objectives.completed = 1;
        G.zones.sinceZone = 0;
        G.objectives.cooldown = 0;
        G.objectives.recent = window.OBJ_FOR_TEST.OBJECTIVE_TYPES.filter((t) => t !== 'lowfly');
        G.objectives.next();
        city.lowflyStarted = G.objectives.current?.type === 'lowfly';
        const done = G.objectives.completed;
        let maxAlt = 0;
        reason = null;
        // (Height counted over the 500 m stretch checked above: past its end the ground may drop away under you.)
        fly(run.x, run.y, run.z, Math.PI, 30 * 9, () => { if (p.pos.z - run.z <= 500) maxAlt = Math.max(maxAlt, p.pos.y - G.terrain.surfaceHeight(p.pos.x, p.pos.z, p.pos.y)); }); // heading +z
        city.avenue = { dead: p.dead, reason, maxAlt: Math.round(maxAlt), lowflyDone: G.objectives.completed > done };
        p.crash = crash;
        p.health = hp;
        G.objectives.cooldown = cooldown;
        G.powerups.timer = puTimer;

        // Air objectives never put their targets inside (or under the roof of) a building.
        city.buried = [];
        for (const type of ['hoop', 'chain', 'stars', 'balloons']) {
          if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; }
          G.objectives.completed = 1;
          G.objectives.recent = window.OBJ_FOR_TEST.OBJECTIVE_TYPES.filter((t) => t !== type);
          G.objectives.next();
          for (let k = 0; k < 30; k++) {
            const t = G.objectives.current?.target();
            if (t && t.y < W.heightAt(t.x, t.z) + 5) { city.buried.push(type); break; }
            step(1);
          }
        }
        if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; }

        // City props: instanced, traffic on the streets (never in a building), rooftop things on the roofs.
        city.props = {};
        city.misplaced = [];
        const CITY = ['car', 'taxi', 'bus', 'streetLamp', 'trafficLight', 'parkTree', 'bench', 'waterTower', 'helipad', 'antenna', 'billboard', 'crane', 'spire', 'statue', 'fountain'];
        for (const t of CITY) instances(t, () => { city.props[t] = (city.props[t] || 0) + 1; });
        for (const t of ['car', 'taxi', 'bus']) instances(t, (v) => { if (W.cityRoofAt(v.x, v.z) > -Infinity || Math.abs(v.y - W.cityGround(v.x, v.z)) > 0.5) city.misplaced.push(t); });
        for (const t of ['waterTower', 'helipad', 'antenna', 'spire']) instances(t, (v) => { if (Math.abs(v.y - W.cityRoofAt(v.x, v.z)) > 0.5) city.misplaced.push(t); });
        out.city = city;
      }
      if (z.world.underwater) {
        // Underwater: nose held up for 8 s with no safety net. The surface holds the plane under it instead of crashing it.
        // Start in open water (the game's 8 s zone grace would cover a hill under the plane; this flight has none):
        // level, mid-way between seabed and surface, over a heading whose seabed stays well under the climb.
        const p = G.player, hp = p.health, sea = G.world.seaLevel, V = pp.constructor, Q = p.quat.constructor; // THREE.Vector3 / Quaternion
        const UP = new V(0, 1, 0), PITCH = 0.6;
        const clear = (x, z, dir, y0) => {
          for (let d = 0; d <= 600; d += 10) {
            const climb = Math.min(sea - 7, y0 + d * Math.tan(PITCH) * 0.7); // below the real climb (speed drops nose-up)
            if (G.terrain.surfaceHeight(x + dir.x * d, z + dir.z * d) > climb - 15) return false;
          }
          return true;
        };
        let start = null;
        for (let r = 0; r <= 1200 && !start; r += 150) {
          for (let a = 0; a < 8 && !start; a++) {
            const x = pp.x + Math.cos(a * Math.PI / 4) * r, z = pp.z + Math.sin(a * Math.PI / 4) * r;
            const y0 = (G.terrain.surfaceHeight(x, z) + sea) / 2;
            for (let h = 0; h < 16 && !start; h++) {
              const yaw = h * Math.PI / 8, dir = new V(-Math.sin(yaw), 0, -Math.cos(yaw)); // forward for this yaw
              if (clear(x, z, dir, y0)) start = { x, y: y0, z, yaw };
            }
          }
        }
        if (!start) throw new Error('underwater: no open water found for the surface check');
        const nose = new Q().setFromAxisAngle(UP, start.yaw).multiply(new Q().setFromAxisAngle(new V(1, 0, 0), PITCH));
        pp.set(start.x, start.y, start.z);
        p.prevPos.copy(pp);
        p.maneuver = null;
        p.health = 1e6; // enemies aren't what this checks
        let maxY = -Infinity, crashed = false, atSurface = 0;
        for (let k = 0; k < 240; k++) {
          p.invuln = 0; p.grace = 0;
          p.quat.copy(nose); p.updateAxes(); // holding the stick back: keep pushing into the surface
          G.step(1 / 30);
          crashed ||= p.dead;
          maxY = Math.max(maxY, p.pos.y);
          if (p.pos.y > sea - 10) atSurface++;
        }
        out.underwater = { sea, startY: Math.round(start.y), maxY: Math.round(maxY), dead: crashed, pressedSecs: +(atSurface / 30).toFixed(1) };
        p.health = hp;
        // Fresh objectives keep their targets in the water.
        out.underwater.aboveSurface = [];
        for (const type of ['hoop', 'chain', 'stars', 'balloons']) {
          if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; }
          G.objectives.completed = 1;
          G.objectives.recent = window.OBJ_FOR_TEST.OBJECTIVE_TYPES.filter((t) => t !== type);
          G.objectives.next();
          for (let i = 0; i < 30; i++) {
            const t = G.objectives.current?.target();
            if (t && t.y >= G.world.seaLevel) { out.underwater.aboveSurface.push(type); break; }
            step(1);
          }
          if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; }
        }
        // The seabed gets biome colours: count distinct hues in the loaded terrain (one flat seabed colour would be ~1).
        const hues = new Set();
        for (const c of [...G.terrain.chunks.values()].slice(0, 6)) {
          const col = c.mesh.geometry.attributes.color.array;
          for (let i = 0; i < col.length; i += 3) { const sum = col[i] + col[i + 1] + col[i + 2] || 1; hues.add(`${(col[i] / sum).toFixed(2)},${(col[i + 1] / sum).toFixed(2)}`); }
        }
        out.underwater.hues = hues.size;
      }
      if (z.world.cave) {
        // Every objective the cave offers keeps its targets under the roof (sampled for 2 s each, as items drift).
        out.caveObjective = { checked: 0, aboveRoof: [] };
        for (const type of window.OBJ_FOR_TEST.OBJECTIVE_TYPES.filter((t) => G.zones.allowsObjective(t))) {
          if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; }
          G.objectives.completed = 1;
          G.objectives.recent = window.OBJ_FOR_TEST.OBJECTIVE_TYPES.filter((t) => t !== type);
          G.objectives.next();
          for (let i = 0; i < 60; i++) {
            const t = G.objectives.current?.target();
            if (t && !G.objectives.current.virtual && t.y >= G.terrain.ceilingHeight(t.x, t.z)) { out.caveObjective.aboveRoof.push(type); break; }
            step(1);
          }
          out.caveObjective.checked++;
          if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; }
        }
        out.caveObjective.underRoof = out.caveObjective.aboveRoof.length === 0;
      }
      if (z.world.tunnels) {
        // Hollow Peaks: fly clean through the nearest tunnel with no safety net (steered along its centre line),
        // bump its roof, then check that above the same mountain the top is the ground and the sky is open.
        const W = await import('./src/world.js');
        const p = G.player, V = pp.constructor, hp = p.health, cooldown = G.objectives.cooldown;
        const T = W.tunnelsNear(pp.x, pp.z, 3000).sort((a, b) => Math.hypot(a.ox - pp.x, a.oz - pp.z) - Math.hypot(b.ox - pp.x, b.oz - pp.z))[0];
        if (!T) throw new Error('Hollow Peaks: no tunnel found');
        for (const t of [0, T.len / 2, T.len]) { const c = W.tunnelPoint(T, t); G.terrain.update(new V(c.x, 0, c.z), 200); } // its chunks, built now
        if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; }
        G.objectives.cooldown = 1e9;
        const puTimer = G.powerups.timer; // no power-up (Ghost Mode!) gets picked up on the way through
        G.powerups.timer = 1e9;
        G.powerups.pickups.splice(0).forEach((k) => G.scene.remove(k.mesh));
        G.powerups.active.clear();
        p.health = 1e6; // enemies aren't what this checks
        p.maneuver = null;
        let reason = null;
        const crash = p.crash.bind(p);
        p.crash = (r) => { reason ||= r; crash(r); };
        const along = () => (p.pos.x - T.ax) * T.dx + (p.pos.z - T.az) * T.dz;
        const placeAt = (t, lift) => { const c = W.tunnelPoint(T, t); p.pos.set(c.x, c.floor + T.H * lift, c.z); p.prevPos.copy(p.pos); p.dead = false; p.model.group.visible = true; p.health = 1e6; }; // a crash zeroed it
        const aim = (t) => { const c = W.tunnelPoint(T, Math.min(T.len + 100, t + 25)); p.nudgeToward(new V(c.x, c.floor + T.H * 0.42, c.z), 1e9, 1); p.updateAxes(); };
        // Inside Job (David, Nov 28: it didn't count in Hollow Peaks) is judged on this same flight, so take it off
        // and put back afterwards.
        const A = G.achievements, won = A.state.won.hollow, queued = A.queue.length;
        const fresh = () => { delete A.state.won.hollow; Object.assign(A.run, { hollow: 0, hollowOut: 0 }); A.pollT = 0; };
        fresh();
        placeAt(2, 0.42);
        let under = 0, bore = 0, t = 2;
        for (let k = 0; k < 30 * 40 && t < T.len && !p.dead; k++) { // to the far mouth: past it, the land isn't the tunnel's
          p.invuln = 0; p.grace = 0;
          aim(t);
          G.step(1 / 30);
          t = along();
          if (Number.isFinite(G.terrain.ceilingHeight(p.pos.x, p.pos.z, p.pos.y))) under++;
          if (W.insideTunnel(p.pos.x, p.pos.z, p.pos.y)) bore++;
        }
        const tunnel = { len: Math.round(T.len), width: Math.round(T.hw * 2), height: Math.round(T.H), dead: p.dead, reason, through: t >= T.len, underSecs: +(under / 30).toFixed(1),
          boreSecs: +(bore / 30).toFixed(1), insideJob: A.has('hollow') };
        // A pass mouth to mouth at cruise speed (44 m/s, off to one side of the centre line) counts too, and still does with
        // the dev menu open (David, Nov 28: trophies stay on with it).
        const dash = (devOpen) => {
          fresh(); if (devOpen) G.devmenu.open();
          for (let u = -20; u <= T.len + 20; u += 44 * 0.25) {
            const c = W.tunnelPoint(T, u);
            p.pos.set(c.x - T.dz * T.hw * 0.5, c.floor + T.H * 0.3, c.z + T.dx * T.hw * 0.5); p.dead = false; p.landed = false;
            A.pollT = 0; A.update(0.25);
          }
          if (devOpen) G.devmenu.close();
          return A.has('hollow');
        };
        tunnel.insideJobDash = dash(false);
        tunnel.insideJobDev = dash(true);
        if (won) A.state.won.hollow = won; else delete A.state.won.hollow;
        A.queue.length = queued; A.save();
        // Nose up hard in the middle: the roof is solid rock...
        const mid = W.tunnelPoint(T, T.len / 2), noseUp = new p.quat.constructor().setFromAxisAngle(new V(1, 0, 0), 1.2);
        const pitchUp = () => { p.quat.setFromAxisAngle(new V(0, 1, 0), Math.atan2(-T.dx, -T.dz)).multiply(noseUp); p.updateAxes(); };
        reason = null;
        placeAt(T.len / 2, 0.4);
        for (let k = 0; k < 90 && !p.dead; k++) { p.invuln = 0; p.grace = 0; pitchUp(); G.step(1 / 30); }
        tunnel.roofCrash = reason;
        // ...and Ghost Mode skims it instead, staying inside.
        reason = null;
        placeAt(T.len / 2, 0.4);
        G.powerups.active.set('ghost', 10);
        let ghostOut = 0;
        for (let k = 0; k < 45 && !p.dead; k++) {
          p.invuln = 0; p.grace = 0; pitchUp(); G.step(1 / 30);
          if (!Number.isFinite(G.terrain.ceilingHeight(p.pos.x, p.pos.z, p.pos.y))) ghostOut++; // popped out of the rock?
        }
        G.powerups.active.clear();
        tunnel.ghostInside = !p.dead && ghostOut === 0;
        // Over the mountain at the same spot: its top is the ground, with no roof; inside, the bore's floor and roof.
        const top = G.terrain.surfaceHeight(mid.x, mid.z), inY = mid.floor + T.H * 0.4;
        const floorIn = G.terrain.surfaceHeight(mid.x, mid.z, inY), roofIn = G.terrain.ceilingHeight(mid.x, mid.z, inY);
        Object.assign(tunnel, { top: Math.round(top), floorIn: Math.round(floorIn), roofIn: Math.round(roofIn) });
        tunnel.rockAbove = roofIn > floorIn + 30 && top > roofIn + 20 && Math.abs(floorIn - mid.floor) < 1;
        tunnel.openOnTop = G.terrain.surfaceHeight(mid.x, mid.z, top + 30) === top && G.terrain.ceilingHeight(mid.x, mid.z, top + 30) === Infinity && G.terrain.ceilingHeight(mid.x, mid.z) === Infinity;
        // The HUD altitude over the mountain is measured to its top, not to the tunnel floor under it.
        p.pos.set(mid.x, top + 30, mid.z); p.prevPos.copy(p.pos); p.dead = false;
        p.quat.set(0, 0, 0, 1); p.updateAxes();
        p.invuln = 99;
        G.step(1 / 30);
        tunnel.hudAlt = +document.getElementById('speed').textContent.match(/ALT (\d+)/)[1];
        tunnel.hudToTop = tunnel.hudAlt === Math.round(p.pos.y - G.terrain.surfaceHeight(p.pos.x, p.pos.z)) && tunnel.hudAlt < p.pos.y - mid.floor - 50;
        out.tunnel = tunnel;
        p.crash = crash;
        p.health = hp;
        G.objectives.cooldown = cooldown;
        G.powerups.timer = puTimer;
      }
      if (z.name === 'Meteor Belt') {
        // A big asteroid shot apart breaks into smaller ones.
        const a = G.zones.asteroids;
        a.spawn(G.player.pos.clone().addScaledVector(G.player.forward, 150), 30);
        const rock = a.list[a.list.length - 1], before = a.list.length;
        rock.hp = 1;
        G.player.shootCd = 0;
        const nb = G.player.bullets.length;
        G.player.fire();
        for (const b of G.player.bullets.slice(nb)) { b.pos.copy(rock.pos); b.vel.set(0, 0, 0); }
        step(1);
        out.asteroidSplit = !a.list.includes(rock) && a.list.length >= before + 1;
      }
    }

    // Progression: score is XP; ranks and perks unlock as it grows.
    const hull = G.player.maxHealth;
    G.score = Math.max(G.score, 4000);
    step(2);
    out.level = G.progress.level;
    out.perks = G.progress.perks.length;
    out.hullGrew = G.player.maxHealth > hull || G.progress.level >= 3;
    out.score = G.score;
    out.chunks = G.terrain.chunks.size;
    return out;
  });
  await page.evaluate(() => { window.__smokeFrames.hold = false; }); // real-time frames again, for the checks below
  // Loops under a cave roof (Crystal Caverns): a loop or upside-down objective finds a tall chamber ahead (the dome)
  // and targets it; from there, holding W (boosting or not) loops without touching the roof, thanks to the tuck; the
  // hints fit a cave; easier() tightens the tuck. Outside caves loops are as before. No safety net: a crash is only
  // recorded (no life lost), grace and invulnerability are off, no enemies, and objectives don't complete mid-check.
  // Landing grades: BUTTER (the game's namesake) pays well over the next grade and allows a sink of up to 1.8 m/s, so a
  // careful approach can earn it. Grades a level touchdown at a few sink rates straight through player.grade, after a
  // long enough flight to earn points, and puts the score, air time and last landing back after.
  report.landingGrades = await page.evaluate(async () => {
    const G = window.G, p = G.player;
    const { LANDING_GRADES } = await import('./src/player.js');
    const saved = { score: G.score, air: p.airTime, last: p.lastLanding, ever: p.everLanded, quat: p.quat.clone(), prev: p.prevPos.clone() };
    const grades = {};
    for (const sink of [1.4, 1.75, 1.9]) {
      p.quat.identity(); p.updateAxes(); // wings level
      p.airTime = 30;
      p.prevPos.copy(p.pos); p.prevPos.y += sink / 30;
      const g = p.grade(1 / 30);
      grades[sink] = { grade: g.id, points: g.points };
    }
    const nice = LANDING_GRADES.find((g) => g.id === 'nice').points;
    G.score = saved.score; p.airTime = saved.air; p.lastLanding = saved.last; p.everLanded = saved.ever; p.quat.copy(saved.quat); p.updateAxes(); p.prevPos.copy(saved.prev);
    return { grades, nice, butter: LANDING_GRADES[0] };
  });

  report.caveLoop = await page.evaluate(async () => {
    const G = window.G, p = G.player, V = p.pos.constructor, Y = new V(0, 1, 0);
    const { ZONES } = await import('./src/zones.js');
    const { TUCK } = await import('./src/player.js');
    const { waterLine } = await import('./src/world.js');
    const saved = { zone: G.zones.index, baseSpeed: p.baseSpeed, update: G.objectives.update, spawn: G.enemies.spawnTimer, crash: p.crash, health: p.health, cooldown: G.objectives.cooldown, notify: G.ui.notify };
    const out = {};
    let crashed = null, notes = [];
    p.crash = (r) => { crashed ||= r; };
    G.ui.notify = function (text, ...rest) { notes.push({ text, t: G.time }); return saved.notify.call(this, text, ...rest); };
    G.objectives.update = () => {};
    G.enemies.spawnTimer = 1e9;
    p.baseSpeed = 44; // a fresh run's cruise speed (the speed mutation may have raised it by now)
    const clearObj = () => { if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; } G.persuasion.reset(null); };
    const calm = () => { G.enemies.list.slice().forEach((e) => G.enemies.removeEnemy(e)); G.enemies.shots.splice(0).forEach((s) => G.scene.remove(s.mesh)); };
    const frame = () => { p.invuln = 0; p.grace = 0; p.health = 1e6; G.step(1 / 60); };
    const enter = (i) => { G.zones.enter(i); for (let k = 0; k < 30; k++) G.step(0.1); G.objectives.cooldown = 1e9; clearObj(); calm(); };
    const floor = (x, z) => Math.max(G.terrain.surfaceHeight(x, z), waterLine());
    const chamber = (t, d) => { // lowest roof minus highest floor over the loop's footprint (as the dome search sees it)
      let f = -Infinity, r = Infinity;
      for (let a = -10; a <= 70; a += 10) for (const s of [-15, 0, 15]) { const x = t.x + d.x * a - d.z * s, z = t.z + d.z * a + d.x * s; f = Math.max(f, floor(x, z)); r = Math.min(r, G.terrain.ceilingHeight(x, z)); }
      return Math.round(r - f);
    };
    const place = (pos, dir) => {
      p.pos.copy(pos); p.prevPos.copy(p.pos);
      p.quat.setFromAxisAngle(Y, Math.atan2(-dir.x, -dir.z)); p.updateAxes();
      Object.assign(p, { speed: p.baseSpeed, loopAccum: 0, boost: 1, maneuver: null, landed: null, dead: false, god: false });
      p.model.group.visible = true;
    };
    // Hold W (boosting: at full boost speed already, Shift held) until one full loop, or (invert) until upside down, then let go for 4 s inverted.
    const fly = ({ boost = false, invert = false, max = 9 } = {}) => {
      crashed = null; calm();
      let t = 0, pa = 0, inv = 0, done = false, released = false, y0 = p.pos.y, ymax = y0, tucked = false;
      if (boost) { G.input.keys.add('ShiftLeft'); p.speed = p.baseSpeed * 1.7; }
      G.input.keys.add('KeyW');
      while (t < max && !crashed && !done) {
        frame(); t += 1 / 60; ymax = Math.max(ymax, p.pos.y); tucked ||= p.tuckT > 0;
        if (invert) {
          if (!released && p.up.y < -0.9 && p.forward.y < 0.15) { G.input.keys.delete('KeyW'); released = true; }
          if (p.up.y < -0.3) inv += 1 / 60;
          done = inv >= 4;
        } else { done = pa > 5 && Math.abs(p.loopAccum) < 1; pa = Math.abs(p.loopAccum); }
      }
      G.input.keys.clear();
      return { done, crashed, climb: Math.round(ymax - y0), secs: +t.toFixed(2), tucked };
    };
    // Start the objective from a few spots (wandering a little between tries) until it finds a dome.
    const startDome = (type) => {
      for (let k = 0; k < 12; k++) {
        clearObj();
        p.god = true; p.quat.setFromAxisAngle(Y, k * 2.4); p.updateAxes();
        for (let i = 0; i < 30; i++) G.step(1 / 20);
        p.god = false;
        G.objectives.startType(type);
        const o = G.objectives.current, tg = o.target();
        if (!tg) continue;
        return { o, tg: tg.clone(), dir: o.dome.dir.clone(), tries: k + 1, dist: Math.round(tg.distanceTo(p.pos)), chamber: chamber(tg, o.dome.dir), above: Math.round(tg.y - floor(tg.x, tg.z)), virtual: o.virtual, hints: o.hints };
      }
      return null;
    };
    try {
      enter(ZONES.findIndex((z) => z.world.cave));
      for (const type of ['loop', 'inverted']) {
        const d = startDome(type);
        out[type] = d && { tries: d.tries, dist: d.dist, chamber: d.chamber, above: d.above, virtual: d.virtual, hints: d.hints };
        if (!d) continue;
        G.persuasion.reset(null);
        if (type === 'loop') {
          // The "LOOP HERE" sign fades out as you arrive, so it isn't sitting over your plane and crosshair.
          const signAt = (pos) => { p.pos.copy(pos); d.o.dome.update(0); return d.o.dome.sign.material.opacity; };
          out.signFade = { at: signAt(d.tg), far: signAt(d.tg.clone().addScaledVector(d.dir, -200)) };
          place(d.tg, d.dir); out.loopW = fly();
          place(d.tg, d.dir); out.loopBoost = fly({ boost: true });
          // easier() under a roof tightens the tuck (+0.25, up to 2.2): each loop from the dome is shorter. dispose() resets it.
          out.easier = [];
          for (let k = 0; k < 4; k++) {
            const text = k ? d.o.easier(G) : null;
            place(d.tg, d.dir);
            out.easier.push({ tuck: +p.loopTuck.toFixed(2), req: p.loopRequirement, text, ...fly() });
          }
          clearObj();
          out.tuckAfter = p.loopTuck;
          // The roof warning: a loop past 60° with the roof 15 m up warns once, then not again for 3 s.
          const r = G.terrain.ceilingHeight(d.tg.x, d.tg.z);
          const at = new V(d.tg.x, r - 15, d.tg.z);
          place(at, d.dir);
          notes = [];
          const t0 = G.time;
          G.input.keys.add('KeyW');
          for (let i = 0; i < 60 * 3.3; i++) { p.pos.copy(at); p.loopAccum = 1.2; frame(); } // held in place, mid-loop
          G.input.keys.clear();
          out.roofWarns = notes.filter((n) => n.text === 'Roof! Pull harder!').map((n) => +(n.t - t0).toFixed(2));
        } else {
          // 4 s inverted flies on well past the dome, where the roof may come down again: up to 3 domes, the last must make it.
          out.inverted.fly = [];
          for (let k = 0, e = d; k < 3 && e; k++) {
            place(e.tg, e.dir);
            out.inverted.fly.push(fly({ invert: true, max: 14 }));
            if (out.inverted.fly.at(-1).done) break;
            e = startDome('inverted');
            G.persuasion.reset(null);
          }
          clearObj();
        }
      }
      // Hot & cold survives a target it can't face (NaN): it used to throw.
      const d = startDome('loop');
      if (d) {
        const P = G.persuasion, avail = P.available;
        P.available = (o) => avail.call(P, o).filter((x) => x.t.id === 'hotCold');
        P.escalate();
        P.available = avail;
        const fx = P.effects.at(-1);
        d.o.target = () => new V(NaN, 0, 0);
        try { fx.update(0.1); out.hotColdNaN = 'ok'; } catch (e) { out.hotColdNaN = e.message; }
        clearObj();
      }
      // Outside caves nothing changed: a held-W loop in the start zone climbs ~71 m in ~5.8 s, with no tuck; the hints
      // still suggest boost and climbing; easier() lowers the loop requirement.
      enter(0);
      const dir = new V(0, 0, -1);
      place(new V(p.pos.x, floor(p.pos.x, p.pos.z) + 350, p.pos.z), dir);
      for (let i = 0; i < 20; i++) frame(); // settle level
      place(p.pos.clone(), dir);
      out.zone0 = fly();
      G.objectives.startType('loop');
      out.zone0.loopHints = G.objectives.current.hints;
      out.zone0.loopTarget = G.objectives.current.target();
      G.objectives.current.easier(G);
      out.zone0.easier = { req: +p.loopRequirement.toFixed(2), tuck: p.loopTuck };
      clearObj();
      G.objectives.startType('inverted');
      out.zone0.invHints = G.objectives.current.hints;
      out.zone0.invVirtual = G.objectives.current.virtual;
      clearObj();
    } finally {
      G.input.keys.clear();
      p.crash = saved.crash;
      G.ui.notify = saved.notify;
      G.objectives.update = saved.update;
      G.enemies.spawnTimer = saved.spawn;
      G.objectives.cooldown = saved.cooldown;
      G.zones.enter(saved.zone);
      for (let k = 0; k < 30; k++) G.step(0.1);
      p.dead = false; p.god = false; p.health = saved.health; p.baseSpeed = saved.baseSpeed; p.loopTuck = TUCK; p.loopRequirement = 1;
    }
    return out;
  });
  // Stunts, driven by real double key presses and synthetic touch flicks on the steering stick. Over flat land (no
  // mountains, hills, cliffs, canyons or pinnacles): 200 m up over a mountain range, grace would lift the plane over a
  // peak mid-stunt. Not drained: a drained sea carves its canyons 400 m deep, and the plane would start in one.
  const FLAT = { amp: 0, roughness: 0, hillBase: 0, terrace: 0, mesa: 0, canyon: 0, spikes: 0 };
  const land = await page.evaluate((FLAT) => {
    const G = window.G, was = Object.fromEntries(Object.keys(FLAT).map((k) => [k, G.world[k]]));
    Object.assign(G.world, FLAT);
    G.terrain.rebuildAll();
    G.terrain.update(G.player.pos, 999); // every chunk around rebuilt now: heights are read from built chunks
    return was;
  }, FLAT);
  const setUp = (above) => page.evaluate((above) => {
    const G = window.G, p = G.player;
    G.enemies.spawnTimer = 1e9;
    G.enemies.list.slice().forEach((e) => G.enemies.removeEnemy(e));
    G.enemies.shots.splice(0).forEach((s) => G.scene.remove(s.mesh));
    if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; }
    // Also end persuasion: a leftover tailwind from an earlier objective would keep steering the plane mid-stunt.
    G.persuasion.reset(null);
    G.objectives.cooldown = 1e9;
    p.maneuverCd = 0;
    p.maneuver = null;
    p.quat.set(0, 0, 0, 1);
    p.updateAxes();
    p.pos.y = Math.max(G.terrain.surfaceHeight(p.pos.x, p.pos.z), G.world.seaLevel) + above;
    G.input.lastTap = {};
    G.input.clearKeyTaps();
    window.STUNT0 = { pos: p.pos.clone(), f: p.forward.clone(), r: p.right.clone() };
  }, above);
  const measure = () => page.evaluate(() => {
    const G = window.G, p = G.player, s0 = window.STUNT0;
    // The gesture is picked up on the next frame, so note the first stunt seen while stepping.
    let name = p.maneuver?.name || null, dodgedMidway = null;
    for (let i = 0; i < 90; i++) {
      p.invuln = 0; p.grace = 1;
      if (i === 8 && p.maneuver) { const h = p.health; p.damage(10); dodgedMidway = p.dodging ? p.health === h : null; }
      G.step(1 / 30);
      name ||= p.maneuver?.name || null;
    }
    const d = p.pos.clone().sub(s0.pos);
    return { name, back: +p.forward.dot(s0.f).toFixed(2), upright: +p.up.y.toFixed(2), climb: Math.round(d.y), side: Math.round(d.dot(s0.r)), dodgedMidway };
  });
  const flick = (dx, dy) => page.evaluate(([dx, dy]) => {
    const c = document.getElementById('game');
    const ev = (type, x, y) => {
      const t = new Touch({ identifier: 7, target: c, clientX: x, clientY: y });
      c.dispatchEvent(new TouchEvent(type, { changedTouches: [t], touches: type === 'touchend' ? [] : [t], bubbles: true, cancelable: true }));
    };
    for (let k = 0; k < 2; k++) { ev('touchstart', 150, 400); ev('touchmove', 150 + dx, 400 + dy); ev('touchend', 150 + dx, 400 + dy); }
  }, [dx, dy]);
  const keyTwice = async (key) => { await page.keyboard.press(key); await page.keyboard.press(key); };
  report.stunts = {};
  await setUp(200); await keyTwice('ArrowUp'); report.stunts.up = await measure();
  await setUp(200); await keyTwice('KeyS'); report.stunts.down = await measure();
  await setUp(200); await keyTwice('ArrowRight'); report.stunts.right = await measure();
  await setUp(200); await flick(-90, 0); report.stunts.touchLeft = await measure();
  await setUp(200); await flick(0, -90); report.stunts.touchUp = await measure();
  // Flicks in real time: each touch is a list of [dx px, ms to get there] stick moves (each ramped in ~10 px steps).
  // Returns how many gestures fired. A flick must pass 80 px within 220 ms of leaving the centre.
  const timedFlicks = (touches) => page.evaluate(async (touches) => {
    const G = window.G, c = document.getElementById('game'), g = G.input.gestures;
    let n = 0;
    g.push = (...a) => { n += a.length; return Array.prototype.push.apply(g, a); };
    const ev = (type, x) => {
      const t = new Touch({ identifier: 8, target: c, clientX: 150 + x, clientY: 400 });
      c.dispatchEvent(new TouchEvent(type, { changedTouches: [t], touches: type === 'touchend' ? [] : [t], bubbles: true, cancelable: true }));
    };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    for (const moves of touches) {
      let x = 0;
      ev('touchstart', 0);
      for (const [to, ms] of moves) {
        const k = Math.max(1, Math.round(Math.abs(to - x) / 10)), from = x;
        for (let i = 1; i <= k; i++) { if (ms) await wait(ms / k); x = from + ((to - from) * i) / k; ev('touchmove', x); }
      }
      ev('touchend', x);
    }
    delete g.push;
    g.length = 0;
    return n;
  }, touches);
  report.flicks = {};
  await setUp(200); report.flicks.quick90 = await timedFlicks([[[45, 0], [90, 20], [0, 0], [45, 0], [90, 20]]]);
  await setUp(200); report.flicks.steer75 = await timedFlicks([[[75, 300], [0, 50], [75, 100]]]);
  await setUp(200); report.flicks.push70 = await timedFlicks([[[70, 0]], [[70, 0]]]);
  // Slow: from the edge of the centre (20 px) it takes 280 ms to reach 70 px, then 90. The old rule (55 px, no clock) made this a stunt.
  await setUp(200); report.flicks.slow90 = await timedFlicks([[[20, 0], [70, 280], [90, 0], [0, 0], [20, 0], [70, 280], [90, 0]]]);
  await setUp(20); await keyTwice('ArrowDown'); report.stunts.lowSplitS = await measure();
  await setUp(200); await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(500); await page.keyboard.press('ArrowLeft'); report.stunts.slowTaps = await measure();
  // Holding a key to steer (300 ms: past KEY_TAP_HOLD_MS, inside the old 350 ms window), then pressing it again, is not
  // a double tap; nor is W, D, W.
  await setUp(200); await page.keyboard.down('ArrowUp'); await page.waitForTimeout(300); await page.keyboard.up('ArrowUp'); await page.keyboard.press('ArrowUp'); report.stunts.heldThenTap = await measure();
  await setUp(200); await page.keyboard.press('KeyW'); await page.keyboard.press('KeyD'); await page.keyboard.press('KeyW'); report.stunts.otherKeyBetween = await measure();
  await page.evaluate((land) => { const G = window.G; Object.assign(G.world, land); G.terrain.rebuildAll(); G.terrain.update(G.player.pos, 999); }, land);

  // Phone HUD (a touch phone context per size): the title card shows the touch rows, and with the objective card, an
  // enraged boss bar, two notes, a power-up and the touch buttons up, no HUD panel overlaps another; nor does the success card.
  report.phone = {};
  for (const [w, h] of [[390, 844], [360, 640]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true });
    const pp = await guard(await ctx.newPage());
    await pp.goto(origin + '/');
    await pp.waitForFunction(() => window.G && window.G.terrain.chunks.size > 20, null, { timeout: 30000 });
    await pp.evaluate(() => { window.G.finds.off = true; }); // no surprise hidden finds while other systems are measured
    const rows = await pp.evaluate(titleRows);
    await pp.evaluate(() => document.getElementById('start').click());
    const hud = await pp.evaluate(async () => {
      const G = window.G, p = G.player, c = document.getElementById('game');
      const t = new Touch({ identifier: 1, target: c, clientX: 100, clientY: 500 });
      c.dispatchEvent(new TouchEvent('touchstart', { changedTouches: [t], touches: [t], bubbles: true, cancelable: true }));
      c.dispatchEvent(new TouchEvent('touchend', { changedTouches: [t], touches: [], bubbles: true, cancelable: true }));
      p.lives = 1e6; p.god = true;
      G.enemies.spawnTimer = 1e9;
      for (let i = 0; i < 30; i++) { p.invuln = 99; G.step(1 / 30); }
      if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; }
      G.objectives.cooldown = 1e9;
      G.objectives.start(G.objectives.makeBoss('kingDrone'), 'boss');
      for (const e of G.enemies.list) if (e.boss) e.enraged = true;
      G.powerups.activate('shock');
      G.ui.notify('A first note, long enough to wrap onto a second line on a phone.', 'info', 4, 2);
      G.ui.notify('A second note, also rather chatty.', 'warn', 4, 2);
      p.invuln = 99; G.step(1 / 30);
      await new Promise((r) => setTimeout(r, 1300)); // the card's pop animation settles
      const ids = ['topleft', 'objective', 'boss-bar', 'bars', 't-boost', 't-fire'];
      const rect = (id) => { const b = document.getElementById(id).getBoundingClientRect(); return { id, left: b.left, top: b.top, right: b.right, bottom: b.bottom }; };
      const out = { rects: ids.map(rect), name: document.getElementById('boss-name').textContent, notes: document.querySelectorAll('.note').length, pu: document.querySelectorAll('.pu').length };
      G.objectives.complete(false); // the success card, with real lines
      await new Promise((r) => setTimeout(r, 600)); // it slides in
      out.banner = { ...rect('banner'), show: document.getElementById('banner').classList.contains('show') };
      return out;
    });
    const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const overlaps = [];
    hud.rects.forEach((a, i) => hud.rects.slice(i + 1).forEach((b) => { if (hit(a, b)) overlaps.push(`${a.id}/${b.id}`); }));
    hud.rects.filter((a) => a.id !== 'boss-bar').forEach((a) => { if (hit(a, hud.banner)) overlaps.push(`banner/${a.id}`); });
    report.phone[`${w}x${h}`] = { rows, overlaps, enraged: /ENRAGED/.test(hud.name), notes: hud.notes, pu: hud.pu, banner: hud.banner.show, sized: hud.rects.every((r) => r.right > r.left && r.bottom > r.top) };
    await ctx.close();
  }

  // Achievements from real play, before the dev menu is ever opened: the flight so far finished objectives, so Wheels Up
  // is on its shelf (achievements.js).
  report.achMain = await page.evaluate(() => ({ ids: window.G.achievements.unlockedIds().join(), done: window.G.objectives.completed }));

  // Developer menu: hold 1 + 0 for 3 s of real time. It pauses the game and swallows gameplay keys.
  const menu = () => page.evaluate(() => ({
    open: !document.getElementById('devmenu').classList.contains('hidden'), paused: window.G.paused,
    zone: window.G.zones.index, boss: window.G.objectives.current?.boss || null, type: window.G.objectives.current?.type || null,
    space: window.G.input.keys.has('Space'),
  }));
  const hold = async () => { await page.keyboard.down('Digit1'); await page.keyboard.down('Digit0'); };
  const release = async () => { await page.keyboard.up('Digit0'); await page.keyboard.up('Digit1'); };
  report.devmenu = {};
  await hold(); await page.waitForTimeout(1000); await release();
  report.devmenu.shortHold = await menu();
  // Still closed at 2 s; then wait (keys held) for the 3 s mark. A busy CI runner can fire the timer a little late.
  await hold();
  await page.waitForTimeout(2000);
  report.devmenu.earlyOpen = (await menu()).open;
  await page.waitForFunction(() => window.G.devmenu.isOpen, null, { timeout: 5000 }).catch(() => {});
  await release();
  await page.keyboard.down('Space');
  report.devmenu.opened = await menu();
  // Trophies still count with the dev menu open (David, Nov 28). The unlock is taken back so later checks see none.
  report.achDev = await page.evaluate(() => { const A = window.G.achievements, id = ['every_boss', 'globe', 'bookworm', 'dairy', 'ace'].find((x) => !A.has(x)); const ok = !!id && A.unlock(id, true) && A.has(id); if (ok) { delete A.state.won[id]; A.save(); A.refresh(); } return { open: window.G.devmenu.isOpen, id, ok }; });
  await page.keyboard.up('Space');
  await page.click('#devmenu [data-zone="3"]');
  report.devmenu.zone = await menu();
  await page.evaluate(() => window.G.devmenu.open()); // the chord path is covered above; reopen directly to keep this quick
  await page.click('#devmenu [data-boss="gooseQueen"]');
  report.devmenu.boss = await menu();
  // HMS Overkill from the Dune Sea: never King Drone instead (it finds open sea, or flies off to the Tropical Archipelago).
  await page.evaluate(() => window.G.devmenu.open());
  await page.click('#devmenu [data-boss="carrier"]');
  report.devmenu.carrier = await page.evaluate(() => {
    const G = window.G, e = G.enemies.list.find((x) => x.boss);
    return { boss: G.objectives.current?.boss || null, zone: G.zones.current.name, afloat: !!e && Math.abs(e.pos.y - G.world.seaLevel) < 0.01, dist: e ? Math.round(e.pos.distanceTo(G.player.pos)) : null };
  });
  await page.evaluate(() => window.G.devmenu.open());
  await page.click('#devmenu [data-zone="3"]');
  await page.evaluate(() => window.G.devmenu.open());
  await page.click('#devmenu [data-objective="stars"]');
  report.devmenu.objective = await menu();
  await page.evaluate(() => window.G.devmenu.open());
  await page.keyboard.press('Escape');
  report.devmenu.escaped = await menu();
  // Touch chord: one finger in each top corner for 3 s. One corner alone does nothing.
  const corners = (pts) => page.evaluate((pts) => {
    const c = document.getElementById('game');
    const touch = ([x, y], i) => new Touch({ identifier: 20 + i, target: c, clientX: x, clientY: y });
    const ts = pts.map(touch), lift = !ts.length; // lift: every corner finger comes up
    c.dispatchEvent(new TouchEvent(lift ? 'touchend' : 'touchstart', { changedTouches: lift ? [[20, 20], [1004, 20]].map(touch) : ts.slice(-1), touches: ts, bubbles: true, cancelable: true }));
  }, pts);
  await corners([[20, 20]]);
  await page.waitForTimeout(3500);
  report.devmenu.oneCorner = (await menu()).open;
  await corners([[20, 20], [1004, 20]]);
  await page.waitForFunction(() => window.G.devmenu.isOpen, null, { timeout: 6000 }).catch(() => {});
  report.devmenu.touchOpened = await menu();
  await corners([]);
  report.devmenu.touchReleased = await page.evaluate(() => window.G.devmenu.since === null && window.G.input.stick.id === null);
  await page.evaluate(() => window.G.devmenu.close());

  // Hidden finds (finds.js): rare coins and lore notes off your line, low, behind peaks and up high.
  report.finds = await page.evaluate(async () => {
    const G = window.G, F = G.finds, p = G.player;
    const { groundAt } = await import('./src/objectives.js');
    const { FINDS, COIN, NOTE, LORE } = await import('./src/finds.js');
    G.zones.enter(0);
    G.powerups.active.clear(); // no Double Points
    F.reset(); F.resetRun(); F.off = false; p.god = true;
    const out = { first: F.timer, n: LORE.length, cfg: { first: FINDS.first, every: FINDS.every, coin: COIN, note: NOTE.points } };
    const flat = (v) => Math.hypot(v.x - p.pos.x, v.z - p.pos.z);
    const side = { x: -p.forward.z, z: p.forward.x }, sl = Math.hypot(side.x, side.z);
    // Hiding spots, 20 of each kind.
    out.spots = {};
    for (const kind of ['low', 'peak', 'sky']) {
      const r = { kinds: new Set(), minD: 1e9, maxD: 0, minUp: 1e9, maxUp: -1e9, minSide: 1e9, maxY: -1e9 };
      for (let k = 0; k < 20; k++) {
        const { pos, spot } = F.hidingSpot(kind);
        r.kinds.add(spot);
        const d = flat(pos), g = groundAt(G, pos.x, pos.z, p.pos.y);
        const up = kind === 'sky' ? pos.y - Math.max(p.pos.y, g) : pos.y - g;
        r.minD = Math.min(r.minD, d); r.maxD = Math.max(r.maxD, d);
        r.minUp = Math.min(r.minUp, up); r.maxUp = Math.max(r.maxUp, up);
        r.minSide = Math.min(r.minSide, Math.abs(((pos.x - p.pos.x) * side.x + (pos.z - p.pos.z) * side.z) / sl));
        r.maxY = Math.max(r.maxY, pos.y);
      }
      r.kinds = [...r.kinds];
      out.spots[kind] = r;
    }
    // Spawning: off means none; on, one appears when the timer runs out, and the next waits 55-95 s.
    F.off = true; F.timer = 0.01; F.update(0.02); out.offNone = !F.find;
    F.off = false; F.timer = 0.01; F.update(0.02);
    out.spawned = !!F.find && ['coin', 'note'].includes(F.find.kind) && F.G.scene.children.includes(F.find.mesh);
    out.nextIn = F.timer;
    out.glint = { inScene: G.scene.children.includes(F.glint), fixedSize: F.glint.material.sizeAttenuation === false, hidesBehind: F.glint.material.depthTest === true };
    // Lost: past its life it goes away.
    F.find.life = 0.01; F.update(0.02); out.expired = !F.find && !G.scene.children.includes(F.glint);
    // The chime: 100 m to your right, a ping panned right, higher than far out.
    const pings = [], ping = G.audio.ping;
    G.audio.ping = (pan, pitch) => pings.push([pan, pitch]);
    F.drop('coin', p.pos.clone().addScaledVector(p.right, 100));
    F.update(0.016); F.update(0.016);
    out.chime = pings.slice();
    F.clear(); pings.length = 0;
    F.drop('coin', p.pos.clone().addScaledVector(p.right, 300)); F.update(0.016);
    out.farPings = pings.length;
    G.audio.ping = ping;
    // Warmer, warmer: no HUD hint from far away or mid range, and never a light column; close in the HUD says so once
    // and rings it (or points at it from the screen edge), and the twinkle is bigger than far out.
    const notes = [], notify = G.ui.notify;
    G.ui.notify = (t) => notes.push(t);
    const pip = document.getElementById('find-pip');
    const at = (m, dir = p.forward) => { F.clear(); F.drop('coin', p.pos.clone().addScaledVector(dir, m)); F.find.t = 0; F.update(0.016); };
    at(700);
    out.warm = { far: { beam: 'beam' in F, pip: pip.style.display, glint: F.glint.scale.x, notes: notes.length } };
    at(380);
    out.warm.mid = { beam: 'beam' in F, pip: pip.style.display, notes: notes.length };
    at(120);
    F.update(0.016);
    out.warm.near = { beam: 'beam' in F, tall: G.scene.children.filter((o) => o.visible && o.geometry?.type === 'CylinderGeometry' && o.position.distanceTo(F.find.pos) < 1).length, pip: pip.style.display, ring: !pip.classList.contains('edge'), glint: F.glint.scale.x, notes: notes.slice() };
    at(120, p.right.clone().negate());
    out.warm.side = { edge: pip.classList.contains('edge'), note: notes[notes.length - 1] };
    F.clear();
    out.warm.cleared = pip.style.display;
    // A lore note's marker: parchment corner brackets and a distance tag, no ring, no box. Never the HUD message
    // bubble's .note class (it boxed the marker in a gray rectangle), and the chevron points its way off screen.
    F.drop('note', p.pos.clone().addScaledVector(p.forward, 120)); F.find.t = 0; F.update(0.016);
    const disp = (sel) => getComputedStyle(pip.querySelector(sel)).display;
    out.warm.lore = { lore: pip.classList.contains('lore'), bubble: pip.classList.contains('note'), bg: getComputedStyle(pip).backgroundColor,
      border: getComputedStyle(pip).borderTopWidth, frame: disp('.frame'), ring: disp('.ring'), tag: pip.querySelector('.tag').textContent };
    F.find.pos.copy(p.pos).addScaledVector(p.right, -120); F.update(0.016);
    out.warm.lore.edge = { edge: pip.classList.contains('edge'), arrow: disp('.arrow'), spark: disp('.spark'), ang: pip.style.getPropertyValue('--ang') };
    F.clear();
    F.drop('coin', p.pos.clone().addScaledVector(p.forward, 120)); F.find.t = 0; F.update(0.016);
    out.warm.lore.coinRing = !pip.classList.contains('lore') && disp('.ring') === 'block' && disp('.frame') === 'none';
    F.clear();
    G.ui.notify = notify;
    // A coin: points, full boost, a hull patch, counted (and remembered).
    F.clear();
    p.boost = 0.1; p.health = p.maxHealth - 50;
    let s0 = G.score;
    F.drop('coin', p.pos.clone().addScaledVector(p.forward, 4)); F.update(0.016);
    out.coin = { gone: !F.find, score: G.score - s0, boost: p.boost, hull: p.maxHealth - p.health, run: F.runCoins, total: F.coins, stored: localStorage.getItem('landed.coins') };
    // The reward (pickupfx.js): the tally under the score opens, a coin flies into it and rolls it up to the wallet,
    // and it says what the coins bring closer in the Hangar; then it folds away again.
    const R = G.rewards, tally = document.getElementById('coin-tally');
    out.reward = { open: tally.classList.contains('open'), flying: R.flying.length, glow: document.getElementById('pickup-glow').className };
    for (let k = 0; k < 40; k++) R.update(0.05);
    out.reward.landed = R.flying.length === 0 && tally.querySelector('b').textContent === String(G.hangar.wallet);
    out.reward.goal = tally.querySelector('span').textContent;
    for (let k = 0; k < 120; k++) R.update(0.05);
    out.reward.folded = !tally.classList.contains('open');
    // A lore note: points and its card (no pause), remembered; a click folds it away.
    s0 = G.score;
    const paused0 = G.paused;
    F.drop('note', p.pos.clone().addScaledVector(p.forward, 4));
    const id = F.find.note.id;
    F.update(0.016);
    const card = document.getElementById('lore-card');
    out.note = {
      score: G.score - s0, shown: card.classList.contains('show'), paused: G.paused !== paused0, count: card.querySelector('.lore-count').textContent,
      title: card.querySelector('b').textContent === LORE.find((n) => n.id === id).title, stored: JSON.parse(localStorage.getItem('landed.lore')).includes(id),
      notLast: !LORE.find((n) => n.id === id).last,
    };
    out.note.unfold = card.classList.contains('unfold');
    card.click(); out.note.folded = !card.classList.contains('show');
    out.title = document.getElementById('finds-count').textContent;
    // The last page turns up only once every other note is read; with every note read, a note drop is a coin.
    F.lore = new Set(LORE.filter((n) => !n.last && n.id !== 'dent').map((n) => n.id));
    let lastEarly = 0;
    for (let k = 0; k < 40; k++) if (F.nextNote().last) lastEarly++;
    F.lore.add('dent');
    out.last = { early: lastEarly, then: F.nextNote()?.last === true };
    // Notes come in stages: with nothing read, only stage 1 notes turn up.
    F.lore = new Set(); let stageEarly = 0;
    for (let k = 0; k < 40; k++) if ((F.nextNote().stage || 1) > 1) stageEarly++;
    out.last.stageEarly = stageEarly;
    F.lore = new Set(LORE.map((n) => n.id));
    out.allRead = F.drop('note', p.pos.clone().addScaledVector(p.up, 300)).kind;
    // A new run: nothing out there, the clock starts over, what you found stays found.
    F.resetRun();
    out.reset = { none: !F.find, timer: F.timer, runCoins: F.runCoins, lore: F.lore.size };
    F.reset(); F.off = true; p.god = false;
    return out;
  });

  // Secrets, part 2: each one through its real path where practical (real key presses, simulated flight, dates).
  report.secrets = secretsReport;
  const S = report.secrets;
  const keys = async (codes) => { for (const c of codes) await page.keyboard.press(c); };
  const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'KeyB', 'KeyA'];
  const word = (w) => [...w].map((ch) => `Key${ch}`);
  const sec = () => page.evaluate(() => {
    const G = window.G;
    return { found: [...G.secrets.found], fanfares: G.secrets.fanfares, rainbow: G.secrets.rainbow, score: G.score, theme: G.world.propTheme, relax: G.relax };
  });
  await page.evaluate(() => { const G = window.G; G.secrets.reset(); G.zones.enter(0); G.player.god = true; });
  await page.keyboard.press('KeyP'); // paused: typing does nothing
  await keys(word('QUACK'));
  S.whilePaused = await page.evaluate(() => window.G.paused && window.G.secrets.found.size);
  await page.keyboard.press('KeyP');
  await page.evaluate(() => window.G.devmenu.open()); // dev menu open (G.input.lock): nor does the Konami code
  await keys(KONAMI);
  S.whileLocked = await page.evaluate(() => window.G.input.lock !== null && window.G.secrets.found.size);
  await page.evaluate(() => window.G.devmenu.close());
  await keys(KONAMI);
  S.konami = await sec();
  await keys(KONAMI);
  S.konamiAgain = await sec();
  await keys(word('QUACK'));
  S.quack = await sec();
  await keys(word('BOGEY'));
  S.gary = await page.evaluate(() => {
    const G = window.G, s = G.secrets, out = { found: s.found.has('gary'), flying: !!s.gary && s.garyModel.parent === G.scene, relax: G.relax };
    for (let i = 0; i < 240; i++) { G.player.invuln = 99; G.step(1 / 30); }
    out.gone = !s.gary && !s.garyModel.parent;
    return out;
  });
  const beforeHonk = await sec();
  await keys(word('GOOSE'));
  S.honk = await sec();
  await keys(word('GOOSE'));
  S.honkAgain = await sec();
  S.honkPoints = [S.honk.score - beforeHonk.score, S.honkAgain.score - S.honk.score];
  S.afterWords = { relax: S.honkAgain.relax, paused: await page.evaluate(() => window.G.paused) };
  S.wordsSafe = await page.evaluate(async () => { const m = await import('./src/secrets.js'); return Object.keys(m.WORDS).filter((w) => m.TOGGLE_LETTERS.test(w)); });
  S.feats = await page.evaluate(async () => {
    const G = window.G, p = G.player, s = G.secrets, out = {};
    const { ZONES } = await import('./src/zones.js');
    const step = (n, before) => { for (let i = 0; i < n; i++) { p.invuln = 99; before(); G.step(1 / 30); } };
    // Edge of space: way up high counts in an ordinary zone, not in space.
    G.zones.enter(ZONES.findIndex((z) => z.name === 'Low Orbit'));
    step(5, () => { p.pos.y = 1200; });
    out.edgeInSpace = s.found.has('edge');
    G.zones.enter(0);
    step(5, () => { p.pos.y = 1200; });
    out.edge = s.found.has('edge');
    // Lawnmower: 3+ s just above the ground. Upright doesn't count; upside down does.
    const skim = (inverted) => () => {
      if (inverted) { p.quat.set(0, 0, 1, 0); p.updateAxes(); } // rolled 180° about the nose
      else { p.quat.identity(); p.updateAxes(); }
      const x = p.pos.x + p.forward.x * p.speed / 30, z = p.pos.z + p.forward.z * p.speed / 30; // where this step ends
      p.pos.y = Math.max(G.terrain.surfaceHeight(x, z), G.world.seaLevel) + 2.5;
    };
    step(110, skim(false));
    out.mowUpright = s.found.has('lawnmower');
    step(60, skim(true));
    out.mowEarly = s.found.has('lawnmower'); // 2 s isn't enough
    step(50, skim(true));
    out.lawnmower = s.found.has('lawnmower');
    p.quat.identity(); p.updateAxes(); p.pos.y += 100;
    // Dates (boot checks today; any date can be passed in).
    out.plainDay = s.checkDate(new Date(2026, 6, 14));
    s.checkDate(new Date(2025, 9, 31));
    out.halloween = { found: s.found.has('halloween'), sky: G.sky.preset, weather: G.sky.weather.type, theme: G.world.propTheme };
    s.checkDate(new Date(2025, 11, 25));
    out.christmas = { found: s.found.has('christmas'), weather: G.sky.weather.type };
    const rank = G.progress.rank;
    s.checkDate(new Date(2026, 3, 1));
    G.step(1 / 30);
    out.april = { found: s.found.has('aprilFools'), rank: G.progress.rank, rankChanged: G.progress.rank !== rank, label: document.getElementById('score-label').textContent, hud: document.getElementById('rank').textContent };
    s.trigger('tinkerer'); // its real path (7 title clicks) ran before take-off
    s.trigger('aboard'); // its real path (landing on the carrier's deck) is in the boss checks
    out.list = s.list().length;
    out.all = s.list().every((x) => x.found);
    try { out.stored = JSON.parse(localStorage.getItem('landed.secrets')).length; } catch { out.stored = 0; }
    return out;
  });
  // Feel: the pull-up warning (ground glow) and close shaves, hit / kill feedback (tick, score pop-ups, camera shake, boost whoosh),
  // the boost tank's timing, the crash flash, the portrait FOV, reduced motion and saved settings. Over calmed,
  // drained land (as for the forts), with no enemies, objectives or power-ups, and no safety net where it matters.
  const F = await page.evaluate((FLAT) => {
    const G = window.G, p = G.player, out = {}, U = G.pullup;
    const V = p.pos.constructor, Q = p.quat.constructor, UP = new V(0, 1, 0), XA = new V(1, 0, 0);
    const god = p.god, land = Object.fromEntries([...Object.keys(FLAT), 'seaLevel'].map((k) => [k, G.world[k]]));
    p.god = false;
    if (G.relax) G.setRelax(false);
    G.enemies.spawnTimer = 1e9;
    G.enemies.list.slice().forEach((e) => G.enemies.removeEnemy(e));
    G.enemies.shots.splice(0).forEach((s) => G.scene.remove(s.mesh));
    if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; }
    G.persuasion.reset(null);
    G.objectives.cooldown = 1e9;
    G.powerups.active.clear();
    G.powerups.pickups.splice(0).forEach((k) => G.scene.remove(k.mesh));
    G.powerups.timer = 1e9;
    Object.assign(G.world, FLAT, { seaLevel: -400 }); // flat (see the stunts) and drained: canyons are off, so no 400 m gorges
    G.terrain.rebuildAll();
    G.terrain.update(p.pos, 999); // every chunk around rebuilt now: heights are read from built chunks
    for (let k = 0; k < 30; k++) { p.invuln = 99; G.step(1 / 30); }
    const notes = [], notify = G.ui.notify.bind(G.ui);
    G.ui.notify = (text, ...a) => { notes.push(text); return notify(text, ...a); };
    let flashPeak = 0;
    const flash = G.ui.flash.bind(G.ui);
    G.ui.flash = (...a) => { flash(...a); flashPeak = Math.max(flashPeak, G.ui.flashA); };
    let reason = null;
    const crash = p.crash.bind(p);
    p.crash = (r) => { reason = `${r} at ${Math.round(p.pos.y - ground())} m, hp ${Math.round(p.health)}, zone ${G.zones.index}, tunnels ${!!G.world.tunnels}`; crash(r); };
    const ground = () => G.terrain.surfaceHeight(p.pos.x, p.pos.z, p.pos.y);
    const nose = (pitch) => { const yaw = Math.atan2(-p.forward.x, -p.forward.z); return new Q().setFromAxisAngle(UP, yaw).multiply(new Q().setFromAxisAngle(XA, pitch)); };
    // A fresh plane `above` m over the ground, nose at `pitch` rad, cruising, no boost, no safety net. Where the whole
    // corridor it flies (600 m ahead, 10 m either side) is flat: flat land still has sea basins and old craters or
    // bullet pits, so the terrain roll never matters. Pending crater rebuilds land first, or the scan would read the
    // ground from before them and the hole (or its rim) would open under the plane mid-dive. No flat corridor: throw.
    const flush = (at) => {
      G.terrain.update(at, 999);
      for (let n = 0; n < 99 && G.terrain.dirty.size; n++) { G.terrain.nextDirtyBuild = 0; G.terrain.update(at, 0); }
    };
    const place = (above, pitch) => {
      const f = new V(p.forward.x, 0, p.forward.z).normalize(), at = p.pos.clone();
      let flat = false;
      for (let k = 0; k < 60 && !flat; k++) {
        if (k) at.addScaledVector(f, 300);
        flush(at); // the ground the scan reads is the ground the plane will meet
        let lo = Infinity, hi = -Infinity;
        for (let d = -20; d <= 600; d += 5) {
          for (const s of [-10, 0, 10]) { const g = G.terrain.surfaceHeight(at.x + f.x * d - f.z * s, at.z + f.z * d + f.x * s); lo = Math.min(lo, g); hi = Math.max(hi, g); }
        }
        flat = hi - lo < 3;
      }
      if (!flat) throw new Error('feel: no flat corridor found to place the plane');
      p.pos.copy(at);
      p.spawn(p.pos.x, p.pos.z, Math.atan2(-p.forward.x, -p.forward.z));
      p.quat.copy(nose(pitch)); p.updateAxes();
      p.pos.y = ground() + above; p.prevPos.copy(p.pos);
      p.invuln = 0; p.grace = 0; p.freeBoost = 0; p.wind.set(0, 0, 0);
    };
    const warned = () => U.on && U.glow.classList.contains('on') && +U.glow.style.opacity > 0;
    // Fly `frames` steps (or until something returns true / the plane crashes); was the glow ever on screen?
    const live = (frames, each = () => {}) => {
      let shown = false;
      for (let k = 0; k < frames && !p.dead; k++) { if (each(k)) break; p.invuln = 0; p.grace = 0; G.step(1 / 30); shown ||= warned(); }
      return shown;
    };
    const settle = () => { for (let k = 0; k < 120 && p.dead; k++) G.step(1 / 30); for (let k = 0; k < 100; k++) { p.invuln = 99; G.step(1 / 30); } };

    // Diving at the ground: the warning shows over a second before the crash, and the glow grows stronger as the
    // ground nears. No "PULL UP!" text anywhere while it's on. The crash flash peaks at 0.5.
    place(60, -Math.PI / 6);
    let t = 0, shownAt = null, glowFirst = null, glowNear = null, text = null;
    const pullUpText = () => [...document.querySelectorAll('body *')].some((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      && [...e.childNodes].some((n) => n.nodeType === 3 && /PULL UP/i.test(n.textContent)));
    for (let k = 0; k < 300 && !p.dead; k++) {
      p.invuln = 0; p.grace = 0; G.step(1 / 30); t += 1 / 30;
      if (shownAt === null && warned()) { shownAt = t; glowFirst = +U.glow.style.opacity; }
      if (U.on && U.tti <= 0.6) glowNear = Math.max(glowNear ?? 0, +U.glow.style.opacity);
      if (U.on && text === null) text = pullUpText();
    }
    out.dive = { dead: p.dead, lead: shownAt === null ? null : +(t - shownAt).toFixed(2), flashPeak, glowFirst, glowNear, text, chipEl: document.querySelector('#pullup-chip') };
    settle();
    // Level at 100 m for 10 s: never. And cruising on a landscape screen keeps the 70° view.
    place(100, 0);
    reason = null;
    out.level = { shown: live(300), dead: p.dead, reason, fov: +G.camera.fov.toFixed(1) };
    settle();
    // Level flight (which looks like a landing approach) still warns when the ground ahead isn't landable. Seconds
    // from the warning to the crash, and the crash reason; null lead: it never showed.
    const lead = (frames) => {
      let t = 0, at = null;
      reason = null;
      for (let k = 0; k < frames && !p.dead; k++) { p.invuln = 0; p.grace = 0; G.step(1 / 30); t += 1 / 30; if (at === null && warned()) at = t; }
      return { dead: p.dead, reason, lead: at === null ? null : +(t - at).toFixed(2) };
    };
    // 15 m up, level, toward a rise of 0.6 m per metre starting 150 m ahead (laid over the flat land, for this check
    // only: the crash and the warning both read G.terrain.surfaceHeight).
    place(15, 0);
    {
      const sh = G.terrain.surfaceHeight, o = p.pos.clone(), f = new V(p.forward.x, 0, p.forward.z).normalize();
      G.terrain.surfaceHeight = function (x, z, y) { return sh.call(this, x, z, y) + Math.max(0, (x - o.x) * f.x + (z - o.z) * f.z - 150) * 0.6; };
      out.rise = lead(300);
      G.terrain.surfaceHeight = sh;
    }
    settle();
    // On approach (wings level, nose -0.06, 4 m up) over flat, landable ground with a steep rise (2 m per metre)
    // 75 m ahead: the near probes touch the landable strip, a later one hits the rise, and that one still warns.
    place(4, -0.06);
    {
      const sh = G.terrain.surfaceHeight, o = p.pos.clone(), f = new V(p.forward.x, 0, p.forward.z).normalize();
      G.terrain.surfaceHeight = function (x, z, y) { return sh.call(this, x, z, y) + Math.max(0, (x - o.x) * f.x + (z - o.z) * f.z - 75) * 2; };
      out.approachWall = { approach: U.approach(), ...lead(300) };
      G.terrain.surfaceHeight = sh;
    }
    settle();
    // The sea is never landable: a gentle glide (wings level, nose -0.08) from 30 m onto it warns; level 6 m over it doesn't.
    place(30, -0.08);
    G.world.seaLevel = ground() + 5; // the flat land is under the sea now
    p.pos.y = G.world.seaLevel + 30; p.prevPos.copy(p.pos);
    out.seaGlide = lead(600);
    settle();
    place(6, 0);
    G.world.seaLevel = ground() + 5;
    p.pos.y = G.world.seaLevel + 6; p.prevPos.copy(p.pos);
    reason = null;
    out.seaLevel = { shown: live(240), dead: p.dead, reason };
    G.world.seaLevel = -400;
    settle();
    // Pulling out low: dive steeply from 10 m (faster than any slope here falls away) to under 5 m, then climb away. Exactly +25 and a "Close shave!" note; a second
    // one straight after pays nothing (15 s cooldown); in Relax Mode the warning still shows, for no points.
    const pullOut = () => {
      const s0 = G.score, n0 = notes.length;
      reason = null;
      place(10, -0.5);
      let shown = live(60, () => p.pos.y - ground() < 5);
      const up = nose(0.35);
      shown = live(60, () => { p.quat.copy(up); p.updateAxes(); }) || shown;
      return { shown, dead: p.dead, reason, min: +U.minClear.toFixed(1), off: !U.on, points: G.score - s0, notes: notes.slice(n0).filter((n) => /^Close shave!/.test(n)) };
    };
    out.shave1 = pullOut();
    out.shave2 = pullOut();
    U.lastShave = -Infinity; // past the cooldown
    G.setRelax(true);
    out.shaveRelax = pullOut();
    G.setRelax(false);
    G.enemies.spawnTimer = 1e9;
    // Developer god mode and Ghost Mode can't hit the ground: no warning.
    p.god = true; place(60, -Math.PI / 6); out.godShown = live(90); p.god = false;
    G.powerups.active.set('ghost', 10); place(60, -Math.PI / 6); out.ghostShown = live(90); G.powerups.active.clear();
    p.crash = crash;
    place(150, 0);
    settle();

    // Hitting sounds like a tick, being hit like a hit. Kills and broken parts pop their points; at most 6 at once.
    const calls = { tick: 0, hit: 0, whoosh: 0 };
    for (const name of Object.keys(calls)) { const f = G.audio[name].bind(G.audio); G.audio[name] = (...a) => { calls[name]++; return f(...a); }; }
    const step = (n) => { for (let k = 0; k < n; k++) { p.invuln = 99; G.step(1 / 30); } };
    const pops = () => [...document.querySelectorAll('.pop-score')].map((el) => el.textContent);
    const shoot = (at) => { while (p.bullets.length) p.removeBullet(0); p.shootCd = 0; p.fire(); for (const b of p.bullets) { b.pos.copy(at); b.vel.set(0, 0, 0); } step(1); };
    const ahead = () => p.pos.clone().addScaledVector(p.forward, 120).setY(p.pos.y + 20);
    G.powerups.active.set('freeze', 999); // hold them still so a placed bullet stays on target
    const mine = G.enemies.spawn('mine', ahead()); // no weak points or parts: a body hit
    mine.hp = 100;
    step(1);
    shoot(mine.pos);
    out.bulletHit = { ...calls, hp: mine.hp };
    const drone = G.enemies.spawn('drone', ahead().addScaledVector(p.right, 60)); // a rotor: a breakable part, not a weak point
    drone.hp = 100;
    step(1);
    const rotor = drone.mesh.userData.parts.find((x) => x.name === 'rotor');
    const ticks = calls.tick;
    shoot(rotor.obj.getWorldPosition(new V()));
    out.partHit = { tick: calls.tick - ticks, hit: calls.hit, broken: rotor.broken, pops: pops() };
    G.enemies.removeEnemy(drone);
    step(36);
    mine.hp = 0.1;
    shoot(mine.pos);
    out.kill = { dead: mine.dead, pops: pops(), score: mine.def.score };
    step(36);
    out.kill.after = pops().length;
    G.powerups.active.clear();
    for (let k = 0; k < 10; k++) G.fx.popText(p.pos.clone().addScaledVector(p.forward, 100), `+${k}`);
    out.popMax = pops().length;
    step(36);
    out.popGone = pops().length;
    // Spiky Balloon proximity fuse: close by (held beside you) it arms, blinks and beeps, then pops and costs hull;
    // one that's far away never arms; one you leave before it pops misses.
    {
      const M = window.MINE_FOR_TEST, side = (d) => p.pos.clone().addScaledVector(p.right, d);
      const run = (m, d, away = null) => {
        let blinks = 0, was = false, n = 0;
        const h0 = p.health;
        while (!m.dead && n++ < 90) {
          p.invuln = 0;
          m.pos.copy(side(m.fuse !== undefined && away !== null ? away : d));
          G.step(1 / 30);
          if (m.blink && !was) blinks++;
          was = !!m.blink;
        }
        const r = { armed: m.fuse !== undefined, dead: m.dead, blinks, secs: +(n / 30).toFixed(2), lost: +(h0 - p.health).toFixed(1) };
        p.health = p.maxHealth;
        if (!m.dead) G.enemies.removeEnemy(m);
        return r;
      };
      G.enemies.spawnTimer = 1e9;
      out.mineNear = run(G.enemies.spawn('mine', side(14)), 14);
      out.mineFar = run(G.enemies.spawn('mine', side(M.arm + 20)), M.arm + 20);
      out.mineLeft = run(G.enemies.spawn('mine', side(20)), 20, M.blast + 10);
      out.mineConst = M;
      step(10);
    }
    // Taking damage goes hit, and shakes the camera.
    const hits = calls.hit;
    p.invuln = 0;
    p.damage(5);
    p.health = p.maxHealth;
    step(1);
    out.shake = { hit: calls.hit - hits, off: +G.camShake.off.length().toFixed(3) };
    step(30);
    // The cinematic look (G.camPeek) turns the view; the reduced-motion check below shows it doesn't there.
    const look = () => { const d = new V(); G.camera.getWorldDirection(d); return +d.dot(p.pos.clone().addScaledVector(p.forward, 30).sub(G.camera.position).normalize()).toFixed(3); };
    G.camPeek = { at: p.pos.clone().addScaledVector(p.right, 300), w: 1 };
    step(1);
    out.peekLook = look();
    G.camPeek = null;
    step(1);
    // Boost, at base stats: pressing it from full goes whoosh once while held; a full tank lasts 4 s, refills in 5 s.
    const stats = { ...p.stats };
    Object.assign(p.stats, { boostDrain: 1, boostRegen: 1 });
    p.boost = 1;
    const w0 = calls.whoosh;
    G.input.keys.add('ShiftLeft');
    step(60);
    out.boost = { whooshes: calls.whoosh - w0 };
    let frames = 60;
    while (p.boosting && frames < 30 * 8) { step(1); frames++; }
    out.boost.drain = +(frames / 30).toFixed(2);
    G.input.keys.delete('ShiftLeft');
    p.boost = 0;
    frames = 0;
    while (p.boost < 1 && frames < 30 * 8) { step(1); frames++; }
    out.boost.regen = +(frames / 30).toFixed(2);
    Object.assign(p.stats, stats);
    // Near misses (enemies.js NEAR): an orb or a diving drone that comes within a few metres and goes by is +15, once per
    // shot or enemy and once per cooldown; one further off pays nothing, nor does one in Relax Mode. It runs on its own
    // dice (and the plane holds still, enemies frozen), so the page's stream and the checks after it don't move.
    const rng = Math.random;
    let roll = 7;
    Math.random = () => ((roll = (roll * 16807) % 2147483647) - 1) / 2147483646;
    try {
      const E = G.enemies, side = p.right.clone(), hold = p.pos.clone(), h0 = p.health;
      p.invuln = 0;
      p.health = 1e6;
      p.sinceHit = 99;
      E.nearAt = -Infinity;
      const pass = (off) => {
        const s0 = G.score, n0 = notes.length, m0 = E.nearMisses;
        const from = hold.clone().addScaledVector(side, off).addScaledVector(p.forward, -40);
        E.fireOrb(from, p.forward, 60, 10);
        for (let k = 0; k < 60 && E.shots.length; k++) { p.pos.copy(hold); E.updateShots(1 / 30); }
        E.shots.splice(0).forEach((s) => G.scene.remove(s.mesh));
        return { points: G.score - s0, paid: E.nearMisses - m0, notes: notes.slice(n0).filter((n) => /^Near miss!/.test(n)) };
      };
      out.near = { close: pass(8), again: pass(8) };
      E.nearAt = -Infinity;
      out.near.far = pass(20);
      E.nearAt = -Infinity;
      G.setRelax(true);
      out.near.relax = pass(8);
      G.setRelax(false);
      E.nearAt = -Infinity;
      G.powerups.active.set('freeze', 999);
      const d = E.spawn('drone', hold.clone().addScaledVector(side, 11));
      const dive = (at) => { d.pos.copy(hold).addScaledVector(side, at); p.pos.copy(hold); E.update(1 / 30); };
      const s0 = G.score;
      dive(11); dive(25);
      out.near.drone = { points: G.score - s0, alive: !d.dead, hp: p.health };
      E.nearAt = -Infinity;
      dive(11); dive(25);
      out.near.droneAgain = G.score - s0 - out.near.drone.points;
      // Rolling right through an orb is a near miss too; just after a hit, nothing pays.
      E.nearAt = -Infinity;
      p.dodging = true;
      out.near.roll = pass(0);
      p.dodging = false;
      E.nearAt = -Infinity;
      p.sinceHit = 0;
      out.near.hurt = pass(8);
      p.sinceHit = 99;
      E.list.slice().forEach((e) => E.removeEnemy(e));
      G.powerups.active.clear();
      p.health = h0;
      p.pos.copy(hold);
    } finally { Math.random = rng; }
    for (const name of Object.keys(calls)) delete G.audio[name];
    G.ui.notify = notify;
    G.ui.flash = flash;
    Object.assign(G.world, land);
    G.terrain.rebuildAll();
    step(30);
    p.god = god;
    return out;
  }, FLAT);

  // Hold The Line ("The Rush": five waves with countdowns, a beacon whose ring holds the clock, a restart when you're
  // shot down) and the five newer regular enemies (Umbrella Goon, Grudge Rock, Sniper Owl, Kite Twins, Clingy Moth).
  // Simulated, with nothing else around; world changes for completing an objective are held back, and score, lives and
  // god mode are put back afterwards.
  // Simulated checks (the rush, the globe boss, the land enemies, the set pieces) run on held frames: a real-time frame
  // between two of them would step the game by however long the machine took, so each check began from a different
  // world (a kite pair gone, a squirrel already peeling off, ground under a trestle leg rebuilt) and failed at random.
  await page.evaluate(() => { window.__smokeFrames.hold = true; }); // no real-time frames until the Game Over checks
  // Where the world stands as a simulated check begins (printed, not checked): two runs that differ here started apart.
  const probe = async (name) => console.log('PROBE', name, JSON.stringify(await page.evaluate(() => {
    const G = window.G, p = G.player, r = (v) => +v.toFixed(3);
    return { time: r(G.time), pos: [r(p.pos.x), r(p.pos.y), r(p.pos.z)], fwd: [r(p.forward.x), r(p.forward.y), r(p.forward.z)], zone: G.zones.index, enemies: G.enemies.list.map((e) => e.type).join(','), shots: G.enemies.shots.length, chunks: G.terrain.chunks.size, stale: G.terrain.stale, obj: G.objectives.current?.type ?? null, score: G.score, dead: p.dead, landed: !!p.landed, lives: p.lives, power: [...G.powerups.active.keys()].join('+'), seed: G.world.seed, fx: G.fx.live?.length ?? G.fx.particles?.length ?? null };
  })));
  // ...and each block of them starts from the same world on every run. The sections before them run on live frames
  // (stunts, the developer menu, typing secrets, the Game Over card), so the plane, the clock, the objective and the
  // craters it left differed a little from run to run, and a check far downstream met a different sky. Settle puts
  // all of that back to fixed values: same time, same spot and heading, a fresh landscape for the same zone.
  const settle = (time) => page.evaluate((time) => {
    const G = window.G, p = G.player, E = G.enemies;
    E.list.slice().forEach((e) => E.removeEnemy(e));
    E.shots.splice(0).forEach((s) => G.scene.remove(s.mesh));
    if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; }
    G.powerups.active.clear();
    G.input.keys.clear(); G.input.mouseFire = false; G.input.clearKeyTaps?.();
    G.hitStop = 0;
    G.time = time; // later than any run gets here: the clock only ever jumps forward
    G.zones.enter(G.zones.index, { instant: true });
    G.terrain.rebuildAll();
    p.spawn(12000, -17000, 0);
    G.terrain.update(p.pos, 999);
  }, time);
  await settle(2500);
  await probe('rush');
  const RUSH = await page.evaluate(async () => {
    const G = window.G, p = G.player, E = G.enemies, out = {};
    const { CEILING, WAVES, GARY, FINAL_PUSH, PUSH_UNITS } = await import('./src/enemies.js');
    const { LINE_R, WAVE_GLOW } = await import('./src/challenges.js');
    const { groundAt } = await import('./src/objectives.js');
    const V = p.pos.constructor, UP = new V(0, 1, 0);
    const saved = { god: p.god, lives: p.lives, score: G.score, completed: G.objectives.completed, cooldown: G.objectives.cooldown, celebrate: G.mutations.celebrate, notify: G.ui.notify, callout: G.ui.callout, complete: G.objectives.complete, payout: E.payout };
    try {
      G.mutations.celebrate = () => [];
      if (G.relax) G.setRelax(false);
      const notes = [], intros = []; // intros: [sim s, text] of every new-enemy intro shown ('warn', 4 s, priority 1)
      G.ui.notify = (t, ...a) => { notes.push(t); if (a.join() === 'warn,4,1') intros.push([G.time, t]); return saved.notify.call(G.ui, t, ...a); };
      const clear = () => { E.list.slice().forEach((e) => E.removeEnemy(e)); E.shots.splice(0).forEach((s) => G.scene.remove(s.mesh)); E.calmTimer = 0; };
      const quiet = () => { if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; } G.persuasion.reset(null); G.ui.setObjective(null); };
      quiet();
      clear();
      G.objectives.cooldown = 1e9;
      G.powerups.active.clear();
      G.powerups.timer = 1e9;
      G.powerups.pickups.splice(0).forEach((k) => G.scene.remove(k.mesh));
      G.input.mouseFire = false;
      p.god = false;
      p.lives = 1e6;
      // safe: no damage (grace always: the ground pushes the plane up instead of crashing it).
      const step = (n, safe = true) => { for (let k = 0; k < n; k++) { if (safe) p.invuln = 99; p.grace = 99; G.step(1 / 30); } };
      const regulars = () => E.list.filter((e) => !e.quest).length;
      const calls = []; // every callout shown: [title, sub]
      G.ui.callout = (t, sub = '', ...a) => { if (t !== null) calls.push([t, sub]); return saved.callout.call(G.ui, t, sub, ...a); };
      const progress = () => { const m = /^🛡 WAVE (\d)\/(\d) · (.*)$/.exec(G.objectives.current?.progress || ''); return m && { wave: +m[1], of: +m[2], rest: m[3] }; };
      const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
      // A pilot who never shoots but stays near the line: past 250 m from the beacon it turns back toward it.
      const pilot = (o) => { const b = o.line.position; if (flat(p.pos, b) > 250) { p.nudgeToward(new V(b.x, p.pos.y, b.z), 1.5, 1 / 30); p.updateAxes(); } };

      // Hold The Line, never shooting (safe): PREPARE FOR WAVE 1, 3, 2, 1, GO! before anything spawns; five waves, each
      // with its countdown and flavour line, each sending more than the last (new types in waves 2 and 3), never more than
      // CEILING regulars; done within ~115 s; at the end everything pops (no points) within a second. Each countdown
      // plants the beacon under the plane. New-enemy intros (all of them due again) come one at a time, INTRO_GAP s apart.
      G.score = 800;
      E.introduced.clear();
      const intros0 = intros.length;
      G.objectives.startType('survive');
      let obj = G.objectives.current;
      const F = E.frenzy;
      const htl = (out.htl = { waves: [], maxRegulars: 0, desc: obj.desc, reward: obj.reward, countSpawns: 0, perWave: {}, progress: [], planted: {}, push: {}, glow: {} });
      const track = () => {
        const c = progress();
        if (F.phase === 'count' && !(F.wave in htl.planted)) htl.planted[F.wave] = +flat(obj.line.position, p.pos).toFixed(1);
        if (F.phase === 'count' && !(F.wave in htl.glow)) htl.glow[F.wave] = `#${obj.line.material.color.getHexString()}` === WAVE_GLOW[F.wave - 1];
        // The final push: when it starts (s left on the wave clock), the roster it adds, the HUD, the rings, the red.
        if (F.phase === 'wave' && F.push) {
          const w = (htl.push[F.wave] ||= { left: +(E.waveTime() - F.clock).toFixed(2), added: E.roster() - htl.perWave[F.wave].roster, call: calls.at(-1)?.[0], hud: /· FINAL PUSH · \d+s · \d+ left$/.test(obj.progress), rings: obj.pushRings.visible, red: false, wave: F.wave });
          w.red ||= parseInt(obj.line.material.color.getHexString().slice(2, 4), 16) < 0x30; // well past every wave's own glow toward #ff2020
        }
        if (c && !htl.waves.includes(c.wave)) htl.waves.push(c.wave);
        if (c && /left$/.test(c.rest) && !htl.progress.some((t) => t.startsWith(`🛡 WAVE ${c.wave}/`))) htl.progress.push(G.objectives.current.progress); // one per wave
        htl.maxRegulars = Math.max(htl.maxRegulars, regulars());
        if (F.phase === 'count') htl.countSpawns += regulars();
        if (F.phase === 'wave') {
          const w = (htl.perWave[F.wave] ||= { roster: E.roster(), spent: 0, types: [] });
          w.spent = +F.spent.toFixed(2);
          for (const e of E.list) if (e.wave === F.wave && !w.types.includes(e.type)) w.types.push(e.type);
        }
      };
      const c0 = calls.length;
      for (let k = 0; k < 30 * 3 && F.phase === 'count'; k++) { step(1); track(); }
      htl.opening = { calls: calls.slice(c0).map((c) => c[0]), shown: document.getElementById('wave-call').classList.contains('show'), title: document.querySelector('#wave-call .call-title').textContent };
      for (let k = 0; k < 30 * 20 && F.phase === 'count'; k++) { pilot(obj); step(1); track(); }
      htl.opening.calls = calls.slice(c0).map((c) => c[0]);
      htl.opening.at = +obj.t.toFixed(2);
      let addedAtEnd = null, scorePrev = G.score;
      const complete = G.objectives.complete;
      G.objectives.complete = function (f) { addedAtEnd = G.score - scorePrev; return complete.call(this, f); };
      for (let k = 0; k < 30 * 200 && G.objectives.current === obj; k++) { scorePrev = G.score; pilot(obj); step(1); track(); }
      G.objectives.complete = complete;
      htl.done = G.objectives.current !== obj;
      htl.total = +obj.t.toFixed(1);
      htl.addedAtEnd = addedAtEnd;
      htl.held = notes.includes('THE LINE HELD!');
      htl.dentist = notes.some((t) => /dentist/.test(t));
      const seen = intros.slice(intros0);
      htl.intros = { n: seen.length, gap: +Math.min(...seen.slice(1).map(([t], i) => t - seen[i][0])).toFixed(2) };
      // Each wave after the first opens with its own countdown: PREPARE FOR WAVE n (with its flavour line), 3, 2, 1, GO!
      htl.countdowns = [2, 3, 4, 5].map((n) => { const i = calls.findIndex((c) => c[0] === `PREPARE FOR WAVE ${n}`); return i >= 0 && calls.slice(i, i + 5).map((c) => c[0]).join() === `PREPARE FOR WAVE ${n},3,2,1,GO!` && calls[i][1].length > 10; });
      step(30);
      htl.after1s = regulars();
      htl.frenzyAfter = E.frenzy;
      htl.ceiling = CEILING;
      htl.beaconGone = !obj.line.parent;

      // Shot down mid-wave (wave 2): the wave starts over from its countdown (same wave, clock back to 0, "Wave 2 again,
      // from the top."); the second time it gets easier by itself (one easier step, a shorter wave clock).
      G.objectives.startType('survive');
      obj = G.objectives.current;
      const F2 = E.frenzy;
      Object.assign(F2, { wave: 2, phase: 'count', t: 0, step: -1 });
      for (let k = 0; k < 30 * 12 && !(F2.phase === 'wave' && F2.clock > 5); k++) { pilot(obj); step(1); }
      const before = { wave: F2.wave, clock: +F2.clock.toFixed(1) };
      const n0 = calls.length;
      p.invuln = 0;
      p.damage(1e4);
      step(1, false);
      const dead = p.dead;
      for (let k = 0; k < 30 * 10 && F2.phase !== 'count'; k++) step(1);
      htl.restart = { before, dead, wave: F2.wave, clock: F2.clock, phase: F2.phase, regulars: regulars(), line: calls.slice(n0).some((c) => c[1] === 'Wave 2 again, from the top.') };
      for (let k = 0; k < 30 * 10 && !(F2.phase === 'wave' && F2.clock > 2); k++) { pilot(obj); step(1); }
      htl.restart.calls = calls.slice(n0).map((c) => c[0]).join(); // no PREPARE: straight to 3, 2, 1
      const easier0 = F2.easier, need0 = E.waveTime();
      p.invuln = 0;
      p.damage(1e4);
      step(1, false);
      htl.second = { easier: F2.easier - easier0, need0, need: E.waveTime(), toast: notes.some((t) => /They feel a bit bad about it/.test(t)) };
      for (let k = 0; k < 30 * 10 && F2.phase !== 'wave'; k++) step(1);

      // Away from the line (over LINE_R m from the beacon): the clock waits, the HUD says so, the arrow points home, and
      // the first time a big TURN BACK callout tells you. The beacon is lit up out there.
      const home = obj.line.position.clone();
      step(30);
      const dim = obj.line.material.opacity, c1 = calls.length;
      const awayAt = p.pos.clone().sub(home).setY(0).normalize().multiplyScalar(LINE_R + 150).add(home);
      p.pos.x = awayAt.x; p.pos.z = awayAt.z; p.prevPos.copy(p.pos);
      step(2);
      const clockOut = F2.clock;
      step(60);
      const t = obj.target();
      htl.away = { clock0: clockOut, clock: F2.clock, hud: obj.progress, target: +flat(t, home).toFixed(1), turn: calls.slice(c1).filter((c) => c.join() === 'TURN BACK,The clock waits for you.').length, dim: +dim.toFixed(2), lit: +obj.line.material.opacity.toFixed(2) };
      p.pos.x = home.x; p.pos.z = home.z; p.prevPos.copy(p.pos);
      step(30);
      htl.away.back = F2.clock - clockOut;

      // Shooting down everything a wave sends clears it early: WAVE n CLEARED! +40n, and +25 hull.
      let jump = null;
      for (let k = 0; k < 30 * 30 && F2.phase === 'wave'; k++) {
        for (const e of E.ofWave(F2.wave)) E.kill(E.list.indexOf(e), true);
        p.health = 40;
        const s0 = G.score, wave = F2.wave;
        step(1);
        if (F2.phase === 'result') jump = { wave, score: G.score - s0, hull: p.health - 40, clock: +F2.clock.toFixed(1), need: +E.waveTime().toFixed(1), call: calls.at(-1)[0] };
      }
      htl.clear = jump;
      // The next countdown plants the beacon under the plane, wherever it is (here 400 m off the old spot).
      const old = obj.line.position.clone();
      const there = p.pos.clone().sub(old).setY(0).normalize().multiplyScalar(400).add(old);
      p.pos.x = there.x; p.pos.z = there.z; p.prevPos.copy(p.pos);
      for (let k = 0; k < 30 * 5 && F2.phase !== 'count'; k++) step(1);
      step(1); // the opacity follows on the next frame: right under you the column is only a faint ghost
      htl.replant = { ghost: +obj.line.material.opacity.toFixed(2), phase: F2.phase, moved: +flat(obj.line.position, old).toFixed(1), under: +flat(obj.line.position, p.pos).toFixed(1), standing: Math.abs(obj.line.position.y - obj.line.scale.y / 2 - groundAt(G, obj.line.position.x, obj.line.position.z)) < 0.01 };
      // Climb high above the ground (the old 300 m beacon stopped well below): the beacon stretches so its full-strength
      // part (below the top fade) still passes you. Under 1100 m, so the Edge Of Space secret and the soft ceiling stay out of it.
      const y0 = p.pos.y, g0 = groundAt(G, p.pos.x, p.pos.z);
      p.pos.y = p.prevPos.y = Math.min(g0 + 600, 950);
      htl.replant.climb = Math.round(p.pos.y - g0);
      step(1);
      htl.replant.passes = Math.round(obj.line.position.y - obj.line.scale.y / 2 + obj.line.scale.y * 0.7 - p.pos.y);
      p.pos.y = p.prevPos.y = y0; // back down, so the checks below fly where they did
      step(1);
      // The types each wave may send (sampled): wave 1 only drones, mines and gulls; new ones in waves 2 and 3.
      htl.mix = [1, 2, 3, 4, 5].map((n) => { F2.wave = n; const s = new Set(); for (let k = 0; k < 3000; k++) s.add(E.pickType(WAVES[n - 1].only)); return [...s]; });
      G.objectives.suspend();

      // Once the waves have gone easier on you (two deaths), there's no final push: wave 3 runs out its clock quietly.
      G.objectives.startType('survive');
      obj = G.objectives.current;
      const FE = E.frenzy, c3 = calls.length;
      Object.assign(FE, { wave: 3, phase: 'count', t: 0, step: -1, easier: 1 });
      for (let k = 0; k < 30 * 40 && FE.phase !== 'result'; k++) { pilot(obj); step(1); }
      htl.easyPush = { phase: FE.phase, push: calls.slice(c3).some((c) => c[0] === 'FINAL PUSH!'), rings: obj.pushRings.visible };
      htl.FP = FINAL_PUSH;
      htl.PU = PUSH_UNITS;
      G.objectives.suspend();

      // Wave 5: elite Gary, with his boss bar. Shooting him down ends it at once: THE LINE HELD!, the rest pop for no points.
      G.objectives.startType('survive');
      obj = G.objectives.current;
      const F5 = E.frenzy;
      Object.assign(F5, { wave: 5, phase: 'count', t: 0, step: -1 });
      for (let k = 0; k < 30 * 10 && F5.phase !== 'wave'; k++) step(1);
      step(60);
      const gary = E.list.find((e) => e.elite);
      const bar = document.getElementById('boss-bar');
      htl.gary = { found: !!gary, hp: gary?.maxHp, bar: !bar.classList.contains('hidden') && document.getElementById('boss-name').textContent, regulars: regulars(), intro: notes.includes(GARY.intro) };
      // Shooting off his propeller only slows him (×0.7) and costs him a tenth of his hp: he doesn't fall, the wave goes on.
      const prop = gary.mesh.userData.parts.find((x) => x.name === 'prop'), hp0 = gary.hp;
      E.breakPart(gary, prop);
      step(1);
      htl.gary.prop = { falling: gary.state === 'falling', slow: gary.slow, lost: +(hp0 - gary.hp).toFixed(2), wave: F5.phase === 'wave' && G.objectives.current === obj, toast: notes.includes(GARY.propText) };
      const s0 = G.score, held0 = notes.filter((n) => n === 'THE LINE HELD!').length;
      let pays = 0;
      const payout = E.payout;
      E.payout = function (e) { pays += e.elite ? 0 : 1; return payout.call(this, e); };
      G.objectives.complete = function (f) { htl.gary.paid = G.score - s0; return complete.call(this, f); };
      E.kill(E.list.indexOf(gary), true);
      step(1);
      G.objectives.complete = complete;
      E.payout = payout;
      htl.gary.done = G.objectives.current !== obj;
      htl.gary.held = notes.filter((n) => n === 'THE LINE HELD!').length > held0;
      htl.gary.others = pays;
      htl.gary.barAfter = !bar.classList.contains('hidden');
      htl.gary.score = gary.def.score;
      step(30);
      htl.gary.after1s = regulars();

      // The intro queue (mid-Hold The Line): at most 4 wait, the oldest goes (a first-in-line one too); at its turn an
      // intro whose enemy type has nobody alive (or whose one enemy, like Gary, is gone) is skipped for the next.
      G.objectives.startType('survive');
      {
        E.intros.length = 0;
        E.introCd = 1e9;
        for (let i = 1; i <= 6; i++) E.intro(`q${i}`, false, { type: 'drone' });
        const capped = E.intros.map((q) => q.text).join();
        E.intro('qF', true, { type: 'drone' });
        const first = E.intros.map((q) => q.text).join();
        E.intros.length = 0;
        const drone = E.spawn('drone', p.pos.clone().add(new V(0, 0, 300)), { quiet: true });
        const gone = E.spawn('drone', p.pos.clone().add(new V(0, 0, -300)), { quiet: true });
        E.removeEnemy(gone);
        for (const e of E.list.filter((x) => x.type === 'mine')) E.removeEnemy(e); // 'no mines' really means none
        E.intro('no mines', false, { type: 'mine' });
        E.intro('gone one', false, { e: gone });
        E.intro('drone here', false, { type: 'drone' });
        E.intro('after', false, { type: 'drone' });
        const n1 = intros.length;
        E.introCd = 0;
        step(1);
        htl.queue = { capped, first, shown: intros.slice(n1).map(([, t]) => t).join(), left: E.intros.map((q) => q.text).join(), alive: !drone.dead };
      }
      quiet();
      clear();

      // Flying dead straight from the start (never turning, never shooting): past LINE_R in wave 1 the clock waits, and
      // a TURN BACK callout shows, again 8+ s later; after 12 s out the line moves under the plane (THE LINE MOVED), the
      // clock runs again, and wave 1 ends without ever turning back.
      G.objectives.startType('survive');
      obj = G.objectives.current;
      const FS = E.frenzy, c2 = calls.length;
      let outAt = null, outT0 = null, moved = null, cs = calls.length;
      const turnAt = [];
      for (let k = 0; k < 30 * 90 && FS.wave === 1 && FS.phase !== 'result'; k++) {
        if (outAt === null && FS.phase === 'wave' && /PAUSED · BACK TO THE LINE$/.test(obj.progress)) { outAt = +FS.clock.toFixed(1); outT0 = G.time; }
        step(1);
        for (const c of calls.slice(cs)) {
          if (c[0] === 'TURN BACK' && !moved) turnAt.push(G.time);
          if (c[0] === 'THE LINE MOVED' && !moved) moved = { after: +(G.time - outT0).toFixed(2), sub: c[1], under: +flat(obj.line.position, p.pos).toFixed(1), clock: FS.clock, hud: obj.progress };
        }
        cs = calls.length;
        if (moved && moved.clock1 === undefined && G.time - outT0 >= moved.after + 1) moved.clock1 = +(FS.clock - moved.clock).toFixed(2);
      }
      htl.straight = { outAt, moved, phase: FS.phase, wave: FS.wave, at: +obj.t.toFixed(1), turn: calls.slice(c2).filter((c) => c[0] === 'TURN BACK').length, turnsBeforeMove: turnAt.length, turnGap: turnAt.length > 1 ? +(turnAt[1] - turnAt[0]).toFixed(2) : null };
      quiet();
      clear();

      // Reduced motion: the callout fades in, no pop.
      G.comfort.reducedMotion = true;
      G.ui.callout('3', 'test', 1);
      htl.calm = { pop: document.getElementById('wave-call').classList.contains('pop'), shown: document.getElementById('wave-call').classList.contains('show') };
      G.comfort.reducedMotion = false;
      G.ui.callout('3', 'test', 1);
      htl.calm.popNormally = document.getElementById('wave-call').classList.contains('pop');
      G.ui.callout(null);

      // Relax Mode mid-wave: enemies, callout, boss bar and beacon all go; nothing spawns, even with a frenzy set.
      G.objectives.startType('survive');
      obj = G.objectives.current;
      Object.assign(E.frenzy, { wave: 5, phase: 'count', t: 0, step: -1 });
      for (let k = 0; k < 30 * 10 && E.frenzy.phase !== 'wave'; k++) step(1);
      step(30);
      const busy = { regulars: regulars(), bar: !bar.classList.contains('hidden') };
      G.ui.callout('GO!', '', 5);
      G.setRelax(true);
      out.relax = { busy, cleared: regulars(), call: document.getElementById('wave-call').classList.contains('show'), bar: !bar.classList.contains('hidden'), beacon: !!obj.line.parent };
      E.frenzy = { wave: 4, phase: 'wave', easier: 0, burst: true, spent: 0, score: 0 };
      E.spawnTimer = 0;
      step(150);
      out.relax = { ...out.relax, regulars: regulars(), objective: !!G.objectives.current };
      E.frenzy = null;
      G.setRelax(false);
      quiet();
      clear();
      G.objectives.cooldown = 1e9; // Relax Mode (suspend) set it to 3 s: no new objective may start (and pay) mid-test

      // The new regular enemies. Each spawns with its intro (once), and a scripted aim pilot shoots it down within 15 s:
      // it flies at the nearest, firing (round the back of an Umbrella Goon; barrel-rolling off a moth).
      E.spawnTimer = 1e9;
      const fresh = () => { clear(); p.spawn(p.pos.x, p.pos.z, Math.atan2(-p.forward.x, -p.forward.z)); p.invuln = 0; G.powerups.active.clear(); };
      const ahead = (m, up = 0) => p.pos.clone().addScaledVector(p.forward, m).add(new V(0, up, 0));
      const near = (list) => list.sort((a, b) => a.pos.distanceToSquared(p.pos) - b.pos.distanceToSquared(p.pos))[0];
      G.score = 5000;
      out.types = {};
      for (const type of ['umbrella', 'grudgeRock', 'sniperOwl', 'kites', 'moth']) {
        fresh();
        E.introduced.delete(type);
        const n0 = notes.length;
        E.spawnGroup(type, 'front');
        const spawned = E.list.filter((e) => e.type === type).length;
        const extra = E.spawn(type, ahead(600, 40)); // a second one (pair) of the same type: no second intro
        const res = (out.types[type] = { spawned, intro: notes.slice(n0).filter((t) => t === extra.def.intro).length, extra: !!extra, t: null });
        // The hunt: one (pair) 250 m ahead.
        clear();
        E.spawn(type, ahead(250, 10));
        const mine = E.list.filter((e) => e.type === type), k0 = G.stats.kills;
        let pass = null;
        for (let i = 0; i < 30 * 15; i++) {
          const alive = mine.filter((e) => !e.dead && e.state !== 'falling');
          if (!alive.length) { res.t = +(i / 30).toFixed(1); break; }
          const e = near(alive), d = e.pos.distanceTo(p.pos);
          // Aimed where it will be when the bullets get there (enemies move at 0.85 pace, bullets ~340 m/s).
          const at = e.pos.clone().addScaledVector(e.vel, (0.85 * d) / 340);
          // An umbrella facing you (within 65°): boost past it, 35 m to the side, to a spot 100 m behind it, then turn and shoot.
          const off = p.pos.clone().sub(e.pos);
          if (pass && (--pass.t <= 0 || p.pos.distanceTo(pass.at) < 30)) pass = null;
          if (e.face && !pass && off.clone().normalize().dot(e.face) > 0.42) pass = { at: e.pos.clone().addScaledVector(new V().crossVectors(off, UP).normalize(), 35).addScaledVector(off.clone().normalize(), -100), t: 30 * 6 };
          if (pass) at.copy(pass.at);
          if (pass && d > 150) G.input.keys.add('ShiftLeft');
          else G.input.keys.delete('ShiftLeft');
          if (e.latched) { if (!p.maneuver && p.maneuverCd <= 0) p.startManeuver('left'); }
          else p.nudgeToward(at, 2.5, 1 / 30);
          G.input.mouseFire = true;
          step(1);
        }
        G.input.mouseFire = false;
        G.input.keys.delete('ShiftLeft');
        res.kills = G.stats.kills - k0;
      }
      // They all turn up in the ordinary spawn mix (not the bits), and at most 2 Sniper Owls at a time.
      fresh();
      const picks = new Set();
      for (let k = 0; k < 3000; k++) picks.add(E.pickType());
      E.spawn('sniperOwl', ahead(400, 40));
      E.spawn('sniperOwl', ahead(450, 40));
      let owls = 0;
      for (let k = 0; k < 2000; k++) if (E.pickType() === 'sniperOwl') owls++;
      out.picks = { all: [...picks], third: owls };

      // Shooting a bullet into `e` (it arrives this frame, flying the way the plane faces). Returns hp lost, and the damage sent.
      const shootAt = (e, hp = 100) => {
        while (p.bullets.length) p.removeBullet(0);
        p.shootCd = 0;
        p.fire();
        let dmg = 0;
        for (const b of p.bullets) { b.pos.copy(e.pos).addScaledVector(b.vel, -1 / 30); dmg += b.dmg; }
        e.hp = hp;
        step(1);
        return { lost: hp - e.hp, dmg };
      };
      const face = (at) => { p.nudgeToward(at, 1e3, 1); p.updateAxes(); };
      // Umbrella Goon: nothing gets through the front; from behind, full damage.
      fresh();
      G.powerups.active.set('freeze', 999); // held still, so the placed bullets are on target
      const u = E.spawn('umbrella', ahead(80));
      step(1);
      face(u.pos);
      const toU = u.pos.clone().sub(p.pos).normalize();
      u.face = toU.clone().negate(); // facing you
      const front = shootAt(u);
      u.face = toU.clone(); // facing away: you're behind it
      const back = shootAt(u);
      out.umbrella = { front, back };
      // Grudge Rock: breaks into 3 pebbles; a pebble doesn't split again.
      fresh();
      const dog = E.spawn('grudgeRock', ahead(80));
      step(1);
      shootAt(dog, 0.5);
      const bits = E.list.filter((e) => e.type === 'pebble');
      out.dog = { dead: dog.dead, bits: bits.length };
      step(1); // past their 0.8 s scatter, before they've had long to ram the plane
      // Bits home in and ram the plane (kamikaze), so some can vanish while we wait or shoot: count only bits that
      // weren't there before the shot. Shooting one must kill it and make no new ones.
      const bitsBefore = E.list.filter((e) => e.type === 'pebble');
      const target = bitsBefore[0];
      out.dog.beforeBit = bitsBefore.length;
      out.dog.planeUp = !p.dead;
      // Just the one bit, held still for the shot: a sibling right next to it could take the bullet, and one ramming the
      // plane now would leave it unable to fire.
      bitsBefore.slice(1).forEach((b) => E.removeEnemy(b));
      G.powerups.active.set('freeze', 999);
      if (target) shootAt(target, 0.5);
      G.powerups.active.delete('freeze');
      out.dog.bitDead = !!target?.dead;
      out.dog.newBits = E.list.filter((e) => e.type === 'pebble' && !bitsBefore.includes(e)).length;
      // Sniper Owl: a red line for 1.5 s before the shot; a barrel roll during the line: no shot, no damage.
      fresh();
      const owl = E.spawn('sniperOwl', ahead(330, 30));
      owl.cd = 0.3;
      let on = null, fired = null;
      const shots0 = new Set(E.shots);
      for (let k = 0; k < 30 * 8 && fired === null; k++) {
        step(1, false);
        if (on === null && owl.beam?.visible) on = k;
        if (E.shots.some((s) => !shots0.has(s))) fired = k;
      }
      out.owl = { lock: on !== null && fired !== null ? +((fired - on) / 30).toFixed(3) : null, dist: Math.round(owl.pos.distanceTo(p.pos)) };
      let on2 = null;
      for (let k = 0; k < 30 * 8 && on2 === null; k++) { step(1, false); if (owl.beam.visible) on2 = k; }
      step(8, false);
      const hp1 = p.health, shots1 = new Set(E.shots);
      p.startManeuver('left');
      step(1, false);
      out.owl.broken = on2 !== null && !owl.beam.visible && owl.state !== 'aim';
      step(30 * 2.5, false);
      out.owl.newShots = E.shots.filter((s) => !shots1.has(s)).length;
      out.owl.lost = hp1 - p.health;
      // Kite Twins: flying through the string hurts (22 × 1.5 = 33) and says so; shooting a kite snaps the string.
      fresh();
      G.powerups.active.set('freeze', 999);
      const ka = E.spawn('kites', ahead(120)), pair = ka.pair, kb = pair?.kites[1];
      step(1);
      const mid = ka.pos.clone().add(kb.pos).multiplyScalar(0.5);
      const across = new V().crossVectors(kb.pos.clone().sub(ka.pos), UP).normalize();
      p.pos.copy(mid).addScaledVector(across, -8);
      p.prevPos.copy(p.pos);
      face(mid.clone().addScaledVector(across, 60));
      p.invuln = 0;
      p.health = p.maxHealth; // full: no mending in the way
      const n1 = notes.length;
      step(12, false);
      out.kites = { pair: !!pair && kb !== ka, gap: Math.round(ka.pos.distanceTo(kb.pos)), lost: +(p.maxHealth - p.health).toFixed(2), toast: notes.slice(n1).some((t) => /kite string/.test(t)), inScene: !!pair.line.parent };
      face(ka.pos);
      shootAt(ka, 0.5);
      out.kites.snapped = ka.dead && !pair.line.parent && kb.pair === null;
      // Kite Twins hunt: flying straight, the pair keeps pace in front of you, winds up (the string blinks red) and
      // snaps the string across your path (33). A barrel roll through the snap gets you out of it unhurt.
      const kiteRun = (roll) => {
        fresh();
        while (p.bullets.length) p.removeBullet(p.bullets.length - 1); // (shots still flying from the last check would hit the new pair)
        p.pos.y = G.terrain.surfaceHeight(p.pos.x, p.pos.z) + 150;
        p.prevPos.copy(p.pos);
        const k = E.spawn('kites', ahead(120)), kp = k.pair;
        const start = p.pos.clone();
        p.health = p.maxHealth;
        const r = { ahead: [Infinity, -Infinity], windAt: null, snapAt: null, hitAt: null, lost: 0, red: false, rolled: false };
        for (let i = 0; i < 30 * 12; i++) {
          p.invuln = 0; p.grace = 99;
          G.step(1 / 30);
          const t = (i + 1) / 30;
          // What the pair and the sky were doing 3 s in, kept in the report so a failure says why the pair fell behind.
          if (i === 89) r.at3 = { kites: kp.kites.map((x) => (E.list.includes(x) ? x.state || 'ok' : 'gone')), why: kp.kites.map((x) => `${x.dead ? 'dead' : 'alive'}/${x.hp}/${Math.round(x.pos.distanceTo(p.pos))}m`).join(' '), moved: Math.round(p.pos.distanceTo(start)), paired: kp.kites.every((x) => x.pair === kp), calm: +E.calmTimer.toFixed(2), scale: G.powerups.enemyTimeScale(), active: [...G.powerups.active.keys()].join('+'), frenzy: !!E.frenzy, relax: G.relax, dead: p.dead, speed: Math.round(p.speed), obj: G.objectives.current?.type || null, others: E.list.filter((x) => !kp.kites.includes(x)).map((x) => x.type).join('+') };
          if (kp.phase === 'park' && !kp.back && t > 2 && r.windAt === null) {
            const a = Math.round(kp.centre.clone().sub(p.pos).dot(p.forward));
            r.ahead = [Math.min(r.ahead[0], a), Math.max(r.ahead[1], a)];
          }
          if (kp.phase === 'wind' && r.windAt === null) r.windAt = t;
          if (kp.phase === 'wind' && kp.mat.color.getHexString() === 'ff3b30') r.red = true;
          if (kp.phase === 'snap' && r.snapAt === null) r.snapAt = t;
          if (roll && r.snapAt !== null && !r.rolled) { p.startManeuver('left'); r.rolled = true; }
          if (r.hitAt === null && p.health < p.maxHealth) { r.hitAt = t; r.lost = +(p.maxHealth - p.health).toFixed(2); }
          if (r.snapAt !== null && t - r.snapAt > 1.5) break;
        }
        r.ahead = r.ahead.map((a) => (Number.isFinite(a) ? a : null));
        r.lead = r.hitAt !== null && r.windAt !== null ? +(r.hitAt - r.windAt).toFixed(2) : null;
        return r;
      };
      // Over flat, drained ground (as the stunts are): the pair stays KITE_FLOOR m over the ground, so a mountain in the
      // way had it climb out of reach and fall behind, and the check failed or passed with whatever world was rolled.
      {
        const FLAT = { amp: 0, roughness: 0, hillBase: 0, terrace: 0, mesa: 0, canyon: 0, spikes: 0, seaLevel: -400 };
        const land = Object.fromEntries(Object.keys(FLAT).map((k) => [k, G.world[k]]));
        Object.assign(G.world, FLAT);
        G.terrain.rebuildAll();
        G.terrain.update(p.pos, 999); // every chunk around rebuilt now: heights are read from built chunks
        try {
          out.kiteHunt = { straight: kiteRun(false), rolled: kiteRun(true) };
        } finally {
          Object.assign(G.world, land);
          G.terrain.rebuildAll();
          G.terrain.update(p.pos, 999);
        }
      }
      // Clingy Moth: latches on, drains boost (and hull) while there; a stunt shakes it off, for its points (once).
      fresh();
      const moth = E.spawn('moth', ahead(6));
      step(1, false);
      const latched = moth.latched;
      p.boost = 1;
      const hp2 = p.health;
      step(60, false);
      out.moth = { latched, boost: +p.boost.toFixed(2), lost: +(hp2 - p.health).toFixed(1) };
      const k1 = G.stats.kills, s1 = G.score;
      p.startManeuver('left');
      step(1, false);
      out.moth.off = !moth.latched && moth.state === 'falling';
      for (let k = 0; k < 30 * 15 && !moth.dead; k++) step(1);
      out.moth.paid = { kills: G.stats.kills - k1, score: G.score - s1, dead: moth.dead };
      // Shot down with a moth on: it drops off.
      fresh();
      const moth2 = E.spawn('moth', ahead(6));
      step(1, false);
      p.damage(1e4);
      step(1, false);
      out.moth.dropped = !moth2.latched;
      // Thunderclaus's volley: per strike a charged yellow ring up top, one at the bottom and a thin spine (no dark
      // column to block the view). Only the hazards tick, so the boss itself never gets a turn; sitting on the first
      // strike's axis costs exactly 18, and the zap sounds when it lands, not at the cast.
      fresh();
      const { MOVES } = await import('./src/bossmoves.js');
      const cloud = E.spawnBoss('thunder', ahead(120, 60));
      let zaps = 0;
      const zap = G.audio.zap;
      G.audio.zap = function () { zaps++; return zap.call(this); };
      try {
        MOVES.loom.strike(E, cloud);
        const hz = E.hazards.list.filter((h) => h.owner === cloud);
        const rings = hz.filter((h) => h.shape === 'ring'), cols = hz.filter((h) => h.shape === 'column');
        out.thunder = { rings: rings.length, spines: cols.length, thick: cols.filter((h) => h.mesh.scale.x > 1).length, other: hz.length - rings.length - cols.length, dark: hz.filter((h) => h.mesh.material.color.getHexString() === '2a2440').length, castZaps: zaps };
        // The cloud body itself must read as soft slate, not a black blot across the top of the view.
        let shade = null;
        cloud.mesh.traverse((o) => { if (shade === null && o.material?.isMeshLambertMaterial) shade = +(o.material.color.getHSL({}, 'srgb').l + o.material.emissive.getHSL({}, 'srgb').l).toFixed(2); });
        out.thunder.shade = shade;
        const [top, bottom, spine] = hz;
        out.thunder.span = +(top.pos.y - bottom.pos.y).toFixed(1);
        p.pos.set(top.pos.x + 10, spine.pos.y, top.pos.z);
        p.invuln = 0;
        const hp3 = p.health;
        for (let k = 0; k < 30 * 1.3; k++) { E.hazards.update(1 / 30); p.pos.set(top.pos.x + 10, spine.pos.y, top.pos.z); }
        out.thunder.lost = +(hp3 - p.health).toFixed(1);
        out.thunder.landZaps = zaps - out.thunder.castZaps;
      } finally {
        G.audio.zap = zap;
      }
      E.hazards.clear(cloud);

      clear();
      quiet();
      step(30 * 3); // respawned
      G.powerups.active.clear();
      return out;
    } finally { // the stubs go back even if a check above throws
      Object.assign(G, { score: saved.score });
      Object.assign(G.objectives, { completed: saved.completed, cooldown: saved.cooldown, complete: saved.complete });
      G.mutations.celebrate = saved.celebrate;
      G.ui.notify = saved.notify;
      G.ui.callout = saved.callout;
      E.payout = saved.payout;
      E.spawnTimer = 6;
      p.god = saved.god;
      p.lives = saved.lives;
    }
  });
  // Grumbleglobe (planetboss.js): the zone where the whole small planet is the boss. Arrival in front of you with its
  // moons, rock vs gadget hits, the moons' potshots and the face's spit fans, the pores' Grumblings, bouncing off it,
  // the shield (its moons) and the eye's cycle, the face turning, phases, relax mode, the pull-up warning, the deflating
  // finale and the objective after it. Score, lives, zone and pacing go back after.
  const GLOBE = await page.evaluate(async () => {
    const G = window.G, p = G.player, E = G.enemies, O = G.objectives, out = {};
    const { ZONES } = await import('./src/zones.js');
    const { BOSSES } = await import('./src/enemies.js');
    const { MAX_LIVES } = await import('./src/player.js');
    const V = p.pos.constructor, Obj3 = G.player.model.group.constructor;
    const saved = { zone: G.zones.index, lap: G.zones.lap, god: p.god, lives: p.lives, score: G.score, completed: O.completed, bossLevel: O.bossLevel, nextBossAt: O.nextBossAt, deck: O.bossDeck.slice(), celebrate: G.mutations.celebrate, notify: G.ui.notify, sinceZone: G.zones.sinceZone, persuade: G.persuasion.update };
    G.mutations.celebrate = () => [];
    G.persuasion.update = () => {}; // no nagging (or participation trophy) while the checks take their time
    if (G.relax) G.setRelax(false);
    const notes = [];
    G.ui.notify = (t, ...a) => { notes.push(t); return saved.notify.call(G.ui, t, ...a); };
    const pops = [], popText = G.fx.popText.bind(G.fx);
    G.fx.popText = (pos, t) => { pops.push(t); return popText(pos, t); };
    const clear = () => { E.list.slice().forEach((e) => E.removeEnemy(e)); E.shots.splice(0).forEach((s) => G.scene.remove(s.mesh)); E.hazards.clear(); };
    const quiet = () => { if (O.current) { O.current.dispose(G); O.current = null; } O.dropHeld(); G.persuasion.reset(null); G.ui.setObjective(null); };
    quiet();
    clear();
    G.powerups.active.clear();
    G.powerups.timer = 1e9;
    G.powerups.pickups.splice(0).forEach((k) => G.scene.remove(k.mesh));
    G.input.keys.clear();
    G.input.mouseFire = false;
    p.god = false;
    p.lives = 1e6;
    const step = (n, safe = true) => { for (let k = 0; k < n; k++) { if (safe) p.invuln = 99; G.step(1 / 30); } };
    const level = (yaw) => { p.quat.setFromAxisAngle(new V(0, 1, 0), yaw); p.updateAxes(); };
    // Put the plane `up` m over a gadget (along its normal), nose on it, and keep it there.
    const hover = (x, up) => { p.pos.copy(x.mid).addScaledVector(x.wn, up); p.prevPos.copy(p.pos); p.nudgeToward(x.mid, 99, 1); p.speed = 0.001; };
    // A bullet fired from `from` straight at `to`, stepped until it's gone.
    const shoot = (from, to, n = 30) => {
      const dir = new V().subVectors(to, from).normalize(), mesh = new Obj3();
      const b = { mesh, pos: from.clone(), vel: dir.multiplyScalar(344), life: 2, dmg: 1 };
      G.scene.add(mesh);
      p.bullets.push(b);
      for (let k = 0; k < n && p.bullets.includes(b); k++) { p.invuln = 99; G.step(1 / 30); }
      return !p.bullets.includes(b);
    };
    const globe = () => O.current?.globe;
    const grumblings = () => E.list.filter((x) => x.type === 'grumbling');
    const yawRate = (g, s) => { const r0 = g.body.rotation.y; step(Math.round(s * 30)); return +(Math.abs(Math.atan2(Math.sin(g.body.rotation.y - r0), Math.cos(g.body.rotation.y - r0))) / (s * 0.85)).toFixed(3); };

    // ---- Arrival: the zone card, then the planet ~760 m ahead within 6 s, face first, nose on it; the bar's name.
    const zi = ZONES.findIndex((z) => z.siege);
    out.zone = { index: zi, name: ZONES[zi]?.name, after: ZONES[zi - 1]?.name, before: ZONES[zi + 1]?.name, mood: ZONES[zi]?.mood, asteroids: ZONES[zi]?.asteroids, blurb: ZONES[zi]?.blurb };
    out.notInDeck = !Object.keys(BOSSES).includes('grumbleglobe') && !Object.values(BOSSES).some((d) => d.world) && !O.bossDeck.includes('grumbleglobe');
    p.spawn(p.pos.x, p.pos.z, 0.7);
    O.cooldown = 4; // as after the objective that flew you here
    G.zones.enter(zi);
    G.zones.sinceZone = 0;
    out.card = document.querySelector('#zone-card .zone-name').textContent;
    let t = 0;
    while (!globe() && t < 6) { step(1); t += 1 / 30; }
    let g = globe();
    out.arrival = { t: +t.toFixed(2), level: O.bossLevel - saved.bossLevel, nextGap: O.nextBossAt - O.completed };
    for (let k = 0; k < 45; k++) step(1);
    if (!g) return out;
    const moons = g.parts.filter((x) => x.kind === 'moon'), pores = g.parts.filter((x) => x.kind === 'pore'), eye = g.eye;
    {
      const to = new V().subVectors(g.C, p.pos);
      // Each moon's orbit plane normal (its pivot's up): three different tilts.
      const normals = moons.map((m) => new V(0, 1, 0).applyQuaternion(m.spin.parent.quaternion));
      Object.assign(out.arrival, {
        dist: Math.round(to.length()), deg: +(p.forward.angleTo(to) * 57.3).toFixed(1), grown: g.k, eye: eye.state, facing: +eye.wn.dot(to.clone().normalize().negate()).toFixed(2), bar: document.getElementById('boss-name').textContent, progress: O.current.progress,
        moons: moons.map((m) => Math.round(m.mid.distanceTo(g.C))), tilts: normals.map((n, i) => +Math.min(...normals.filter((_, j) => j !== i).map((o) => n.angleTo(o) * 57.3)).toFixed(0)),
        tethers: moons.every((m) => m.tether.visible && m.tether.scale.x === 1.2 && Math.abs(m.tether.material.opacity - 0.55) < 1e-6), rings: moons.every((m) => m.ring.visible && m.ring.geometry.parameters.radius === 290 && m.ring.geometry.parameters.tube === 0.6 && Math.abs(m.ring.material.opacity - 0.18) < 1e-6),
        markers: moons.every((m) => m.marker.visible), surfaceSide: pores.every((x) => x.n.z > 0) && eye.n.z > 0, // every gadget on the face side
      });
    }
    out.devButton = !!document.querySelector('#devmenu [data-boss="grumbleglobe"]');
    // Its own par (a fair fight is under 2 min), not the 25 s every regular boss gets; the card says so.
    out.par = { obj: O.current.par, card: document.getElementById('obj-par').textContent, desc: O.current.desc, hints: O.current.hints.length, hp: Object.fromEntries(['moon', 'pore', 'eye'].map((k) => [k, g.parts.find((x) => x.kind === k).hp])) };
    // No "mountains sit down" persuasion in space, whatever the world's amplitude says.
    {
      const { TACTICS } = await import('./src/persuasion.js');
      const amp = G.world.amp;
      G.world.amp = 1;
      out.par.flatten = TACTICS.find((x) => x.id === 'flatten').can(O.current, G.persuasion);
      G.world.amp = amp;
    }

    // Park far out (and quiet) for the shooting checks: nothing fires at you from 2 km, no pore burps, no spitting.
    const park = () => { p.pos.copy(g.C).add(new V(0, 0, 2000)); p.prevPos.copy(p.pos); p.speed = 0.001; };
    park();
    const e = g.e, bar = () => e.hp;
    // Phase 1: the face turns toward you at up to 0.12 rad/s (126° off it, 2 s).
    {
      const side = eye.wn.clone().setY(0).normalize().applyAxisAngle(new V(0, 1, 0), 2.2);
      p.pos.copy(g.C).addScaledVector(side, 2000); p.prevPos.copy(p.pos);
      out.track = { p1: yawRate(g, 2) };
      park();
    }
    // ---- Rock does nothing (grey), a gadget hit drains the bar (gold). A bullet at the far side of the planet stops at
    // the near side: the gadget behind it is untouched.
    const rockAt = g.C.clone().add(new V(0, -1, 0).multiplyScalar(160)); // the south pole: bare rock
    const sparks = [], sparkle = G.fx.sparkle.bind(G.fx);
    G.fx.sparkle = (pos, c) => { sparks.push(c); return sparkle(pos, c); };
    const h0 = bar();
    shoot(rockAt.clone().add(new V(0, -40, 0)), rockAt);
    out.rock = { drop: h0 - bar(), sparks: sparks.splice(0), tip: notes.includes('That\'s just rock. Shoot the moons, the pores and the eye!') };
    const pore = pores[0];
    const pHp = pore.hp, h1 = bar();
    shoot(pore.mid.clone().addScaledVector(pore.wn, 40), pore.mid);
    out.gadget = { drop: +(h1 - bar()).toFixed(2), partDrop: +(pHp - pore.hp).toFixed(2), sparks: sparks.splice(0) };
    // A moon: gold, and the bar drains (34 / 3 / 10 a hit).
    const moon0 = moons[0], h1m = bar();
    shoot(moon0.mid.clone().add(new V(0, 60, 0)), moon0.mid);
    out.gadget.moonDrop = +(h1m - bar()).toFixed(2);
    out.gadget.moonSparks = sparks.splice(0);
    // From under the south pole (bare rock) straight up through the planet at the crown on the north pole.
    const crown = g.parts.find((x) => x.kind === 'crown'), under = g.C.clone().add(new V(0, -260, 0));
    const h2 = bar(), cHp = crown.hp;
    out.through = { stopped: shoot(under, crown.mid), drop: h2 - bar(), partDrop: cHp - crown.hp };
    // An orb aimed through the planet stops at it too.
    const orb = E.fireOrb(under, new V(0, 1, 0), 80, 10);
    step(30 * 3);
    out.through.orbGone = !E.shots.includes(orb);
    G.fx.sparkle = sparkle;
    // While a moon stands the eye takes nothing (cyan bubble).
    const eyeShot = () => { const hb = bar(), eh = eye.hp; shoot(eye.mid.clone().addScaledVector(eye.wn, 70), eye.mid); return { drop: +(hb - bar()).toFixed(2), eyeDrop: +(eh - eye.hp).toFixed(2) }; };
    out.shield = { note3: g.bar().note, shot: eyeShot(), bubble: eye.shield.visible };

    // ---- Moon potshots (and the spit fans) over a slow orbit, phase 1, god mode: every moon shot comes after a 0.6 s
    // glow, only within 380 m with the planet out of the way; no more than ~1 damaging orb/s all told. Every spit fan
    // has a 1 s+ cheek-puff wind-up and fires 5 orbs.
    const fired = [], fire = g.fire.bind(g);
    g.fire = (x) => { const d = p.pos.distanceTo(x.mid); fired.push({ d: Math.round(d), glow: x.glowFrom != null ? +(G.time - x.glowFrom).toFixed(2) : null, x, blocked: (() => { const c = g.C, a = x.mid, b = p.pos, ab = new V().subVectors(b, a), s = Math.max(0, Math.min(1, new V().subVectors(c, a).dot(ab) / ab.lengthSq())); return a.clone().addScaledVector(ab, s).distanceTo(c) < 160 * g.k; })() }); return fire(x); };
    const glowWatch = () => { for (const x of moons) { if (x.wind > 0 && x.glowFrom == null) x.glowFrom = G.time; if (!(x.wind > 0) && !(x.shots > 0)) x.glowFrom = null; } };
    const fans = [], spitFire = g.spitFire.bind(g);
    g.spitFire = () => { const n0 = E.shots.length, ns = E.shots.length, wind = +(e.t - g.spit.startedAt).toFixed(2), state = eye.state, puff = +g.face.cheeks[0].scale.x.toFixed(2); spitFire(); const mine = E.shots.slice(ns).filter((s) => s.mesh.material.color.getHexString() === 'ff9a3a'); fans.push({ wind, orbs: mine.length, speed: mine.length ? Math.round(mine[0].vel.length()) : 0, state, puff, phase: g.phase }); };
    const spitStarts = [], spitStep = g.spitStep.bind(g);
    g.spitStep = (dt, dist) => { const w = g.spit.wind; spitStep(dt, dist); if (!(w > 0) && g.spit.wind > 0) spitStarts.push({ state: eye.state, phase: g.phase, cos: +new V().subVectors(p.pos, g.C).normalize().dot(eye.wn).toFixed(2) }); };
    const R = 160;
    p.god = true;
    const shots0 = E.shots.length;
    let made = 0;
    const countNew = (() => { const seen = new Set(E.shots); return () => { for (const s of E.shots) if (!seen.has(s)) { seen.add(s); if (s.dmg > 0) made++; } }; })();
    // Slow orbit: 300 m from the centre, round the equator then over the poles (30 s), level heading along the path.
    for (let k = 0; k < 30 * 30; k++) {
      const a = (k / (30 * 30)) * Math.PI * 2, tilt = k < 30 * 15 ? 0 : 1;
      const pos = tilt ? new V(Math.cos(a) * 300, Math.sin(a) * 300, 0) : new V(Math.cos(a) * 300, 0, Math.sin(a) * 300);
      p.pos.copy(g.C).add(pos); p.prevPos.copy(p.pos); p.speed = 0.001; p.health = p.maxHealth;
      G.step(1 / 30); glowWatch(); countNew();
    }
    p.god = false;
    out.potshots = { orbs: fired.length, perS: +(made / 30).toFixed(2), maxD: Math.max(...fired.map((f) => f.d)), minGlow: Math.min(...fired.map((f) => f.glow ?? 0)), blocked: fired.filter((f) => f.blocked).length, made, shots0 };
    // Hold in front of the face 400 m out for 14 s (god mode): it spits.
    {
      const n = eye.wn.clone();
      p.god = true;
      for (let k = 0; k < 30 * 14; k++) { p.pos.copy(g.C).addScaledVector(n, 400); p.prevPos.copy(p.pos); p.speed = 0.001; G.step(1 / 30); }
      p.god = false;
      out.spit1 = { fans: fans.slice(), starts: spitStarts.slice(), maxCos: null };
    }
    // Slow-Mo: the moons orbit at 0.35 × (enemy time); Time Freeze stops them.
    {
      park();
      const da = (a, b) => (((b - a) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
      const a0 = g.moonA[1]; step(30); const w = da(a0, g.moonA[1]);
      G.powerups.activate('slowmo'); const a1 = g.moonA[1]; step(30); const ws = da(a1, g.moonA[1]);
      G.powerups.active.clear();
      G.powerups.activate('freeze'); const a2 = g.moonA[1], r2 = g.body.rotation.y; step(30); const wf = da(a2, g.moonA[1]);
      out.freeze = { w: +(w / 0.85).toFixed(3), slow: +(ws / w).toFixed(2), frozen: wf === 0 && g.body.rotation.y === r2 };
      G.powerups.active.clear();
    }

    // ---- Pores: a 1 s+ glow (and rumble), then a burp of 3 Grumblings at the pore mouth along its normal. Capped: 6
    // alive, 30 a fight; none while you're more than 500 m out.
    const spawned = [], spawn = E.spawn.bind(E);
    E.spawn = (type, pos, opts) => { const x = spawn(type, pos, opts); if (type === 'grumbling') spawned.push({ at: pos.clone(), near: Math.min(...pores.map((q) => q.wa.distanceTo(pos))), t: G.time, glowFor: null, vel: null, x }); return x; };
    const glowAt = new Map();
    const poreWatch = () => { for (const q of pores) { if (q.state === 'glow' && !glowAt.has(q)) glowAt.set(q, e.t); if (q.state !== 'glow' && glowAt.has(q)) { const since = e.t - glowAt.get(q); glowAt.delete(q); spawned.filter((s) => s.glowFor == null).forEach((s) => { s.glowFor = +since.toFixed(2); }); } } };
    // Far: 600 m out (and every pore due): nothing.
    {
      for (const q of pores) q.cd = 0;
      for (let k = 0; k < 30 * 8; k++) { p.pos.copy(g.C).addScaledVector(eye.wn, 600); p.prevPos.copy(p.pos); p.speed = 0.001; step(1); poreWatch(); }
      out.pores = { farBurps: spawned.length };
    }
    // Near (340 m, in front): pores due all the time. The first 4 s even the 4 s gap between burps is skipped, so they
    // pile up to the cap; after 15 s they're also shot every 2 s, so the 24 run out. A pore's red marker shows only
    // while it glows.
    {
      let maxAlive = 0, n = 0;
      g.burped = 0; g.tips.noOpinions = false; // (the orbit above spent the budget already: a fresh one)
      const burped0 = g.burped;
      const n0 = notes.length;
      const v0 = [];
      let markerGlow = false, markerQuiet = false;
      for (let k = 0; k < 30 * 90 && g.burped < 24; k++) {
        for (const q of pores) if (!q.broken && q.state === 'quiet') q.cd = Math.min(q.cd, 0);
        if (k < 30 * 4) g.lastBurp = -99;
        p.pos.copy(g.C).addScaledVector(eye.wn, 340); p.prevPos.copy(p.pos); p.speed = 0.001; p.health = p.maxHealth;
        step(1); poreWatch();
        for (const q of pores) { if (q.state === 'glow' && q.marker.visible) markerGlow = true; if (q.state === 'quiet' && q.marker.visible) markerQuiet = true; }
        if (spawned.length && !v0.length) v0.push(...spawned.map((s) => +s.x.vel.clone().normalize().dot(pores.reduce((b, q) => (q.wa.distanceTo(s.at) < b.wa.distanceTo(s.at) ? q : b)).wn).toFixed(2)));
        maxAlive = Math.max(maxAlive, g.alive().length);
        if (++n > 30 * 15 && n % 60 === 0) for (const x of grumblings()) { x.hp = 0; } // shot down
      }
      for (let k = 0; k < 30 * 8; k++) { for (const q of pores) if (!q.broken) q.cd = 0; step(1); poreWatch(); } // spent: no more
      Object.assign(out.pores, {
        burped: g.burped, spawned: spawned.length, burped0, maxAlive, markerGlow, markerQuiet, near: Math.max(...spawned.map((s) => s.near)), minGlow: Math.min(...spawned.map((s) => s.glowFor ?? 0)), outward: Math.min(...v0),
        firstTip: notes.includes('Grumblings! Tiny opinions with teeth.'), spent: notes.slice(n0).includes('Grumbleglobe has run out of opinions. Temporarily.'),
      });
      for (const x of grumblings()) E.removeEnemy(x);
    }
    // A Grumbling: 1 hp, 5 points, a squeak (no explosion) when it pops.
    {
      const tones = [], tone = G.audio.tone.bind(G.audio), explode = G.audio.explode.bind(G.audio);
      let booms = 0;
      G.audio.tone = (f, ...a) => { tones.push(f); return tone(f, ...a); };
      G.audio.explode = () => { booms++; return explode(); };
      const x = spawn('grumbling', p.pos.clone().add(new V(0, 0, -60)));
      const s0 = G.score;
      shoot(p.pos.clone().add(new V(0, 0, -20)), x.pos);
      const y = spawn('grumbling', p.pos.clone().add(new V(0, 0, -300)));
      const shared = y.mesh.children.every((c, i) => c.geometry === x.mesh.children[i].geometry && c.material === x.mesh.children[i].material);
      let disposed = 0;
      for (const c of y.mesh.children) { c.geometry.addEventListener('dispose', () => disposed++); c.material.addEventListener('dispose', () => disposed++); }
      E.removeEnemy(y);
      out.pores.pop = { dead: x.dead, score: G.score - s0, squeak: tones.includes(1400), booms, shared, disposed }; // removing one leaves the shared geometry and materials alone
      G.audio.tone = tone; G.audio.explode = explode;
    }
    // Grumblings cut across in front of your nose (where you'll be in 1 s), each to its own spot (they don't stack),
    // at 52; one about for over 10 s, or over 220 m off the surface, sulks off: no points, its slot freed.
    {
      park(); level(0); p.speed = p.baseSpeed;
      const a = spawn('grumbling', p.pos.clone().add(new V(150, 0, -100))), b = spawn('grumbling', a.pos.clone());
      a.seed = 0; b.seed = 3; // (spots 3 rad apart round the aim point)
      let lead = 1, gap = Infinity;
      for (let k = 0; k < 30 * 3; k++) {
        p.pos.addScaledVector(p.forward, -p.speed / 30); // (park() would undo the flight: keep it level, flying on)
        step(1);
        if (k >= 30 * 1.5 && !a.dead && !b.dead) {
          const want = p.pos.clone().addScaledVector(p.forward, p.speed).sub(a.pos).normalize();
          lead = Math.min(lead, a.vel.clone().normalize().dot(want)); gap = a.pos.distanceTo(b.pos);
        }
      }
      out.pores.steer = { lead: +lead.toFixed(2), gap: +gap.toFixed(1), speed: E.list.find((x) => x.type === 'grumbling')?.def.speed };
      for (const x of grumblings()) E.removeEnemy(x);
      p.pos.copy(g.C).addScaledVector(eye.wn, 600); p.prevPos.copy(p.pos); p.speed = 0.001;
      const old = spawn('grumbling', g.C.clone().addScaledVector(eye.wn, 200)), stray = spawn('grumbling', g.C.clone().addScaledVector(eye.wn, 400)), fresh = spawn('grumbling', g.C.clone().addScaledVector(eye.wn, 200));
      g.grumbs.push(old, stray, fresh);
      old.stateT = 10.5;
      const s0 = G.score;
      step(1);
      out.pores.sulk = { old: old.dead, stray: stray.dead, fresh: !fresh.dead, score: G.score - s0 };
      for (const x of grumblings()) E.removeEnemy(x);
    }
    // A clump of 6 Grumblings reaching you in the same frame: small puffs (no explosions), and one or two bites.
    {
      park(); step(2);
      let booms = 0;
      const explosion = G.fx.explosion.bind(G.fx);
      G.fx.explosion = (...a) => { booms++; return explosion(...a); };
      p.health = p.maxHealth; p.invuln = 0;
      const h0 = p.health;
      for (let k = 0; k < 6; k++) spawn('grumbling', p.pos.clone().add(new V(k * 0.3, 0, 0)));
      G.step(1 / 30);
      for (let k = 0; k < 4; k++) { p.invuln = 0; G.step(1 / 30); }
      G.fx.explosion = explosion;
      out.pores.clump = { lost: +(h0 - p.health).toFixed(1), booms, left: grumblings().length };
      p.health = p.maxHealth;
      for (const x of grumblings()) E.removeEnemy(x);
    }

    // ---- Relax mode: the planet stays and dozes: moons still, no orbs, its Grumblings pop, none come. Back from it,
    // the same planet resumes, broken gadgets still broken.
    {
      g.burped = 0; // a fresh budget for the doze check
      g.lastBurp = -99;
      for (const q of pores) q.cd = 0;
      for (let k = 0; k < 30 * 3 && !grumblings().length; k++) { p.pos.copy(g.C).addScaledVector(eye.wn, 300); p.prevPos.copy(p.pos); step(1); }
      const before = grumblings().length;
      const broken0 = g.parts.filter((x) => x.broken).length, f0 = fired.length, fans0 = fans.length, sp0 = spawned.length;
      G.setRelax(true);
      const a0 = g.moonA.slice(), afterPop = grumblings().length;
      for (let k = 0; k < 30 * 5; k++) { for (const q of pores) q.cd = 0; p.pos.copy(g.C).addScaledVector(eye.wn, 300); p.prevPos.copy(p.pos); step(1); }
      out.relax = { stays: E.list.includes(e) && !e.dead, dozing: g.dozing, before, afterPop, grumblings: grumblings().length, spawned: spawned.length - sp0, still: g.moonA.every((a, i) => a === a0[i]), shots: fired.length - f0, fans: fans.length - fans0, bar: document.getElementById('boss-bar').classList.contains('hidden') };
      G.setRelax(false);
      park();
      for (let k = 0; k < 30 * 5 && !O.current; k++) step(1);
      out.relax.back = O.current?.globe === g && !g.dozing && g.parts.filter((x) => x.broken).length === broken0;
      for (const x of grumblings()) E.removeEnemy(x);
    }

    // ---- Bouncing: fly into the planet (god off) and it flicks you back out: 12 hull, no life, BOING!, a line; within
    // 0.5 s you're outside R + 4 m heading away. God mode and Ghost Mode skim it: no damage. A nose-in dive lights the
    // pull-up glow first. A moon bounces you too. A bounce never takes your last hull point.
    {
      E.shots.splice(0).forEach((s) => G.scene.remove(s.mesh));
      park(); step(2);
      const hits = [], damage = p.damage;
      p.damage = function (n, ...rest) { hits.push(n); return damage.call(this, n, ...rest); };
      const lives0 = p.lives = 5;
      g.burped = 99; // no Grumblings in the way
      const back = g.eye.wn.clone().negate(); // round the back: plain rock, nothing fires
      const dive = (from = back) => { p.pos.copy(g.C).addScaledVector(from, R + 120); p.prevPos.copy(p.pos); p.nudgeToward(g.C, 99, 1); p.speed = p.baseSpeed; p.invuln = 0; p.grace = 0; p.health = p.maxHealth; };
      const into = (until = 30 * 6) => {
        let glow = false, at = null, k = 0, tti = Infinity;
        const n0 = notes.length, p0 = pops.length, h0 = hits.length;
        for (; k < until && at == null; k++) { g.spit.cd = 99; for (const m of moons) { m.cd = 99; m.wind = 0; } G.step(1 / 30); if (G.pullup.on) glow = true; tti = Math.min(tti, G.pullup.tti); if (pops.slice(p0).includes('BOING!')) at = k; }
        let out1 = null;
        for (let j = 0; j < 15; j++) { G.step(1 / 30); } // 0.5 s
        const n = new V().subVectors(p.pos, g.C), d = n.length();
        out1 = { d: Math.round(d), away: +p.forward.dot(n.normalize()).toFixed(2) };
        return { tti, glow, boing: at != null, hull: hits.slice(h0), line: notes.slice(n0).some((x) => ['The planet flicked you off. Rude.', 'Grumbleglobe: "Personal space!"', 'Boing. That was your dignity.'].includes(x)), dead: p.dead, lives: p.lives, ...out1 };
      };
      dive();
      const h0b = p.health;
      out.bounce = into();
      out.bounce.lost = h0b - p.health - 0; // (regen is slow: within a frame or two of 12)
      // God mode: skims, no damage, no BOING.
      p.god = true; dive(); out.bounce.god = into(30 * 4); p.god = false;
      // Ghost Mode: the same.
      G.powerups.activate('ghost'); dive(); out.bounce.ghost = into(30 * 4); G.powerups.active.clear();
      // Mega Plane: a bounce too (no life).
      G.powerups.activate('mega'); dive(); out.bounce.mega = into(); G.powerups.active.clear();
      // Low hull: a bounce leaves 1, never a crash.
      dive(); p.health = 5; out.bounce.low = into(); out.bounce.low.health = +p.health.toFixed(1);
      // On a landing approach over ground you could land on, the planet still lights the pull-up glow (it isn't a runway).
      {
        const approach = G.pullup.approach, landable = p.landableAt;
        try {
          G.pullup.approach = () => true; p.landableAt = () => true;
          dive(); out.bounce.runway = into(); out.bounce.runway = { glow: out.bounce.runway.glow, boing: out.bounce.runway.boing };
        } finally { G.pullup.approach = approach; p.landableAt = landable; }
      }
      // A moon: fly at one (it orbits on; aim at where it is every frame).
      {
        const m = moons.find((x) => !x.broken);
        p.pos.copy(m.mid).addScaledVector(m.wn, 120); p.prevPos.copy(p.pos); p.speed = p.baseSpeed; p.invuln = 0; p.health = p.maxHealth;
        const p0 = pops.length;
        let boing = false;
        for (let k = 0; k < 30 * 5 && !boing; k++) { p.nudgeToward(m.mid, 99, 1); g.spit.cd = 99; G.step(1 / 30); boing = pops.slice(p0).includes('BOING!'); }
        for (let j = 0; j < 15; j++) G.step(1 / 30);
        out.bounce.moon = { boing, d: +(p.pos.distanceTo(m.mid) - 22).toFixed(1), lives: p.lives };
      }
      out.bounce.lives0 = lives0;
      p.damage = damage;
      // Hull run out near it (anything but the planet): an ordinary crash, and the respawn is 450 m out, level with it,
      // nose on it, what you destroyed still destroyed.
      const broken0 = g.parts.filter((x) => x.broken).length;
      dive(); step(1, false);
      p.health = 1; p.invuln = 0; p.damage(5);
      out.respawnCrash = { dead: p.dead, lives: p.lives };
      for (let k = 0; k < 30 * 3 && p.dead; k++) G.step(1 / 30);
      const to = new V().subVectors(g.C, p.pos);
      out.respawn = { dist: Math.round(to.length()), dy: Math.round(p.pos.y - g.C.y), deg: +(p.forward.angleTo(to) * 57.3).toFixed(1), invuln: +p.invuln.toFixed(1), broken: g.parts.filter((x) => x.broken).length === broken0 };
      p.lives = 1e6;
      park();
    }

    // ---- Homing Bullets: while the shield stands, the nearest moon.
    out.homing = { moon: (() => { const h = g.homeAt(p.pos); return !!h && moons.some((m) => !m.broken && m.mid.distanceTo(h) < 1); })() };

    // ---- The shield: three pores plugged first (one is kept for later), then the moons, one by one. The bar note
    // counts them down; the last one drops the shield and starts phase 2 at once.
    {
      for (const q of pores.slice(0, 3)) for (let k = 0; k < 6 && !q.broken; k++) shoot(q.mid.clone().addScaledVector(q.wn, 40), q.mid);
      out.shield.plugged = pores.slice(0, 3).every((q) => q.broken) && notes.includes('Pore plugged! Fewer opinions.');
      const notes1 = [], phases = [];
      for (const m of moons) {
        for (let k = 0; k < 14 && !m.broken; k++) shoot(m.mid.clone().add(new V(0, 60, 0)), m.mid, 10);
        notes1.push(g.bar().note); phases.push(g.phase);
      }
      out.shield.notes = notes1;
      out.shield.phases = phases;
      out.shield.down = {
        broken: moons.every((x) => x.broken), toast: notes.some((n) => /^SHIELD DOWN!/.test(n)), bubble: eye.shield.visible, progress: O.current.progress, phase: g.phase, hp: +bar().toFixed(1),
        lines: ['Moon down! It\'s going to tell Mum.', 'Moon down! It wasn\'t even its fault.', 'Last moon down! The planet is very alone now.'].every((l) => notes.includes(l)), phase2: notes.includes('No moons, no shield, no chill. Shoot the eye when it opens!'),
        shocked: g.face.o.visible, score80: pops.filter((x) => x === '+80').length, note: g.bar().note,
      };
      step(15);
      out.shield.down.tethersGone = moons.every((m) => !m.tether.visible);
      out.homing.pore = (() => { const h = g.homeAt(p.pos); return !!h && h.distanceTo(pores[3].mid) < 1; })(); // the eye's shut: the last pore, never the crown or the eye
    }

    // ---- The eye's cycle: shut → twitch (1 s) → open (5 s), on a 9 s loop. Shut: no damage. Open: the bar drops.
    // (It only opens once its face has turned your way.)
    {
      const cycle = [];
      let last = null, at = 0, shutShot = null, openShot = null;
      for (let k = 0; k < 30 * 30; k++) {
        step(1);
        const s = eye.state;
        if (s !== last) { cycle.push([s, +(G.time - at).toFixed(2)]); last = s; at = G.time; }
        if (s === 'shut' && !shutShot) shutShot = eyeShot();
        if (s === 'open' && G.time - at > 0.5 && !openShot) { out.openLook = { progress: O.current.progress, note: g.bar().note, stalk: eye.stalk.visible && eye.stalk.scale.y > 10 }; openShot = eyeShot(); out.homing.eye = (() => { const h = g.homeAt(eye.mid.clone().addScaledVector(eye.wn, 30)); return !!h && h.distanceTo(eye.mid) < 1; })(); }
      }
      out.eye = { cycle, shutShot, openShot, firstHit: notes.includes('Right in the eye! It\'s really upset now.') };
    }
    // Phase 2: the face turns at up to 0.2 rad/s; while the eye is open it holds still.
    {
      const side = () => { p.pos.copy(g.C).addScaledVector(eye.wn.clone().setY(0).normalize().applyAxisAngle(new V(0, 1, 0), 2.2), 600); p.prevPos.copy(p.pos); };
      side();
      Object.assign(eye, { state: 'shut', t: 99 });
      out.track.p2 = yawRate(g, 2);
      side();
      Object.assign(eye, { state: 'open', t: 99 });
      out.track.open = yawRate(g, 1);
      Object.assign(eye, { state: 'shut', t: 2 });
    }
    // ---- Phase 2, three eye cycles in front of the face (god mode): it spits only on its turn (eye shut), never
    // while the eye twitches or is open, 5 orbs a fan after a 1 s+ wind-up.
    {
      const f0 = fans.length, s0 = spitStarts.length;
      g.spit.cd = 0;
      p.god = true;
      for (let k = 0; k < 30 * 32; k++) { p.pos.copy(g.C).addScaledVector(eye.wn.clone().setY(0).normalize(), 400); p.prevPos.copy(p.pos); p.speed = 0.001; G.step(1 / 30); }
      p.god = false;
      out.spit2 = { fans: fans.slice(f0), starts: spitStarts.slice(s0), drones: E.list.filter((x) => x.type === 'drone').length, phase: g.phase };
      E.shots.splice(0).forEach((s) => G.scene.remove(s.mesh));
      for (const x of grumblings()) E.removeEnemy(x);
    }
    park();

    // ---- Phase 3 (33%): ENRAGED, cracks, a longer eye, the glare, Grudge Rocks, 7-orb fans, begging.
    const warns = [], warn = E.warn;
    E.warn = function (pos, r, color, tt, onFire, opts) { const rec = { r, t: tt, at: G.time, dir: opts?.dir?.clone(), shape: opts?.shape, fired: -1 }; warns.push(rec); return warn.call(this, pos, r, color, tt, (hz) => { rec.fired = +(G.time - rec.at).toFixed(2); onFire?.(hz); }, opts); };
    const hits = [], damage = p.damage;
    p.damage = function (n, ...rest) { hits.push([n, +G.time.toFixed(2)]); return damage.call(this, n, ...rest); };
    E.list.filter((x) => !x.quest).forEach((x) => E.removeEnemy(x));
    e.hp = 32;
    step(2);
    out.phase3 = { phase: g.phase, enraged: e.enraged, cracks: g.cracks.visible, bar: document.getElementById('boss-name').textContent, toast: notes.some((n) => /^MELTDOWN!/.test(n)) };
    {
      const side = eye.wn.clone().setY(0).normalize().applyAxisAngle(new V(0, 1, 0), 2.2);
      p.pos.copy(g.C).addScaledVector(side, 600); p.prevPos.copy(p.pos);
      Object.assign(eye, { state: 'shut', t: 99 });
      out.track.p3 = yawRate(g, 2);
      Object.assign(eye, { state: 'shut', t: 0 });
    }
    // The glare: from an open eye, a column warning (1.2 s+) toward where you'll be, then the beam: 20 if you stay on it.
    // (You hold still over the eye from the moment it opens, so the glare is aimed right at you.)
    hits.length = 0;
    const w0 = warns.length;
    let openFor = 0, opened = false, closed = false;
    const sight = [], beamOp = new Set();
    let beamOver = null, beamDrawn = null, firstHits = null; // hits from the first opening (the face keeps turning to you, so later ones aim at you too)
    for (let k = 0; k < 30 * 14; k++) {
      if (eye.state !== 'open' && !opened) { p.pos.copy(eye.mid).addScaledVector(eye.wn, 200); p.nudgeToward(eye.mid, 99, 1); } // nose on it: the camera sits behind you
      p.prevPos.copy(p.pos); p.speed = 0.001; p.health = p.maxHealth; p.invuln = 0;
      g.spit.cd = 99; // no spit fans in the way of this one
      G.step(1 / 30);
      if (eye.state === 'open' && !closed) { opened = true; openFor += 1 / 30; } else if (opened && !closed) { closed = true; firstHits = hits.filter((h) => h[0] === 20).length; }
      if (g.sight) sight.push(g.sight.mesh.scale.x);
      if (g.beamT > 0) {
        beamOp.add(g.glare.material.opacity); beamOver ??= Math.round(g.beamB.distanceTo(p.pos));
        // The drawn beam: from the eye to the aim point (you), its far end that far along the hit segment.
        // Its tip cone (the narrowing last 40 m) ends there, or 50 m short of the camera if that's nearer (the camera
        // sits behind you, so in at the eye it is); the body ends where the tip starts.
        const dir = new V().subVectors(g.beamB, g.beamA).normalize(), end = g.glareTip.position.clone().add(g.C).addScaledVector(dir, g.glareTip.scale.y / 2);
        const bodyEnd = g.glare.position.clone().add(g.C).addScaledVector(dir, g.glare.scale.y / 2);
        beamDrawn ??= { endToAim: +end.distanceTo(p.pos).toFixed(1), camGap: +(G.camera.position.clone().sub(g.beamA).dot(dir) - g.beamLen).toFixed(1), hitPast: +(g.beamA.distanceTo(g.beamB) - g.beamLen).toFixed(1), shortOfAim: +end.distanceTo(g.beamB.clone().addScaledVector(dir, -30)).toFixed(1), tip: +bodyEnd.distanceTo(end).toFixed(1), point: g.glareTip.geometry.parameters.radiusTop };
      }
    }
    const gw = warns.slice(w0).find((w) => w.r === 6);
    out.phase3.eyeOpen = +(openFor * 0.85).toFixed(2); // enemy-time s
    out.phase3.glare = gw && { t: gw.t, fired: gw.fired, hit: firstHits, sight: sight.length ? [+Math.min(...sight).toFixed(2), +Math.max(...sight).toFixed(2)] : null, beamOp: [...beamOp], beamOver, beamDrawn };
    // A glare that misses pays +25 ("Dodge!"): the beam runs out with you 40 m off its line.
    {
      const s0 = G.score, p0 = pops.length;
      const from = p.pos.clone().add(new V(0, 0, -200)), dir = new V(0, 0, 1);
      g.beam(from, dir, 200);
      p.pos.copy(from).add(new V(40, 0, 200)); p.prevPos.copy(p.pos); p.invuln = 0;
      for (let k = 0; k < 30 && g.beamT > 0; k++) g.animate(1 / 30);
      out.phase3.dodge = { score: G.score - s0, pop: pops.slice(p0).includes('+25 Dodge!') };
      // ...and one that hits pays nothing.
      const s1 = G.score;
      g.beam(from, dir, 200);
      p.pos.copy(from).add(new V(0, 0, 200)); p.prevPos.copy(p.pos); p.invuln = 0; p.health = p.maxHealth;
      for (let k = 0; k < 30 && g.beamT > 0; k++) { p.invuln = 0; g.animate(1 / 30); }
      out.phase3.dodge.hitPays = G.score - s1;
      // ...and a barrel roll straight through it is a dodge too: +25, no damage.
      const s2 = G.score, h2 = p.health = p.maxHealth;
      g.beam(from, dir, 200);
      p.pos.copy(from).add(new V(0, 0, 200)); p.prevPos.copy(p.pos); p.invuln = 0; p.dodging = true;
      for (let k = 0; k < 30 && g.beamT > 0; k++) { p.invuln = 0; g.animate(1 / 30); }
      p.dodging = false;
      out.phase3.dodge.roll = { score: G.score - s2, lost: h2 - p.health };
      p.health = p.maxHealth;
    }
    // The beam's reach, fired by hand along +Z from 200 m in front of you: its hit radius is 6 + 4 m (you at 9 m off the
    // line: hit; 11 m: not), the hit segment runs 30 m past the aim point (25 m past: hit; 45 m: not) and with the camera between
    // the eye and the aim point the mesh stops 50 m short of it, and so does the sight (both narrowing to a point there).
    {
      const from = p.pos.clone().add(new V(0, 0, -200)), dir = new V(0, 0, 1), beamHits = (off) => {
        g.beam(from, dir, 200);
        p.pos.copy(from).add(off); p.prevPos.copy(p.pos); p.invuln = 0; p.health = p.maxHealth;
        const n = hits.length; g.animate(1 / 30); g.beamT = 0; g.glare.visible = g.glareTip.visible = false;
        return hits.slice(n).filter((h) => h[0] === 20).length;
      };
      const cam = G.camera.position.clone();
      out.phase3.reach = { in9: beamHits(new V(9, 0, 120)), out11: beamHits(new V(11, 0, 120)), past25: beamHits(new V(0, 0, 225)), past45: beamHits(new V(0, 0, 245)) };
      G.camera.position.copy(from).add(new V(3, 2, 120)); // the camera 120 m down the line, short of the aim point
      const tipEnd = (tip) => Math.round(tip.position.clone().add(g.C).addScaledVector(dir, tip.scale.y / 2).z - from.z);
      g.beam(from, dir, 200); out.phase3.reach.camDrawn = Math.round(g.beamLen); out.phase3.reach.camEnd = tipEnd(g.glareTip);
      g.sight = E.warn(from.clone().addScaledVector(dir, 100), 6, '#ff4dff', 1.2, null, { shape: 'column', owner: e, h: 200, dir }); // a glare warning, by hand
      g.aim = { from, dir, len: 200 }; g.sightLine();
      out.phase3.reach.sight = { end: tipEnd(g.sightTip), body: Math.round(g.sight.mesh.position.z + g.sight.mesh.scale.y / 2 - from.z), same: g.sightTip.material === g.sight.mesh.material };
      E.hazards.clear(e); g.sightLine(); out.phase3.reach.sight.gone = !g.sight && !g.sightTip.visible; g.beamT = 0; g.glare.visible = g.glareTip.visible = false;
      G.camera.position.copy(cam);
    }
    // A glare from behind the camera gets a toast ("glaring at your back"); one in front of it doesn't.
    {
      const cam = G.camera.position.clone(), q = G.camera.quaternion.clone(), attacks = e.attacks;
      const back = (away) => {
        p.pos.copy(eye.mid).addScaledVector(eye.wn, 200); p.prevPos.copy(p.pos);
        G.camera.position.copy(p.pos).addScaledVector(eye.wn, 30);
        G.camera.lookAt(G.camera.position.clone().addScaledVector(eye.wn, away ? 100 : -100)); G.camera.updateMatrixWorld(true);
        const n = notes.length; g.glareAt();
        E.hazards.clear(e); g.sightLine();
        return notes.slice(n).includes('Grumbleglobe is glaring at your back. Swerve!');
      };
      out.phase3.glareBack = { behind: back(true), ahead: back(false) };
      G.camera.position.copy(cam); G.camera.quaternion.copy(q); G.camera.updateMatrixWorld(true); e.attacks = attacks;
    }
    // The treadmill: you keep 126° round from the face (as if chasing round the far side), so it never looks at you. The
    // eye, due to open, holds shut 6 s (enemy time), then twitches and opens anyway. Then, in front of the eye but with
    // the face reported 2 rad off: the same forced opening, and no glare from it.
    {
      const forced = (place) => {
        Object.assign(eye, { state: 'shut', t: 0 });
        const t0 = e.t, w = warns.length, r = { held: null, err: null, opened: false };
        for (let k = 0; k < 30 * 16 && !(r.opened && eye.state !== 'open'); k++) {
          place(); p.prevPos.copy(p.pos); p.speed = 0.001; p.health = p.maxHealth; step(1);
          if (eye.state === 'twitch' && r.held == null) { r.held = +(e.t - t0).toFixed(2); r.err = +g.faceErr.toFixed(2); }
          if (eye.state === 'open') r.opened = true;
        }
        r.glares = warns.slice(w).filter((x) => x.r === 6).length;
        return r;
      };
      out.phase3.held = forced(() => { const a = g.body.rotation.y + 2.2; p.pos.copy(g.C).add(new V(Math.sin(a) * 600, 0, Math.cos(a) * 600)); });
      const turn = g.turn;
      g.turn = function (dt, pl) { turn.call(this, dt, pl); this.faceErr = 2; };
      out.phase3.held.inView = forced(() => { p.pos.copy(eye.mid).addScaledVector(eye.wn, 200); p.nudgeToward(eye.mid, 99, 1); });
      out.phase3.held.inView.sees = g.sees(eye, 650);
      g.turn = turn;
    }
    // Phase 3 fans: 7 orbs.
    {
      const f0 = fans.length;
      p.god = true;
      Object.assign(eye, { state: 'shut', t: 99 });
      g.spit.cd = 0; g.spit.wind = 0;
      for (let k = 0; k < 30 * 3; k++) { p.pos.copy(g.C).addScaledVector(eye.wn.clone().setY(0).normalize(), 400); p.prevPos.copy(p.pos); p.speed = 0.001; G.step(1 / 30); }
      p.god = false;
      out.phase3.fans = fans.slice(f0);
      Object.assign(eye, { state: 'shut', t: 1 });
      E.shots.splice(0).forEach((s) => G.scene.remove(s.mesh));
    }
    out.phase3.rocks = E.list.filter((x) => x.type === 'grudgeRock').length;
    out.hazards = warns.filter((w) => w.t < 1).length; // every warning lasts 1 s or more
    E.warn = warn;
    p.damage = damage;
    // Begging taunts once it's melting down.
    out.phase3.brows = +g.face.brows.find((b) => b.userData.side === 1).rotation.y.toFixed(2); // worried: inner ends up
    { const n0 = notes.length; g.tauntT = 0; p.god = true; for (let k = 0; k < 2; k++) { p.pos.copy(g.C).addScaledVector(eye.wn, 400); p.prevPos.copy(p.pos); G.step(1 / 30); } p.god = false; park(); out.phase3.begs = notes.slice(n0).some((n) => ['"Okay. Truce? I\'ll stop spinning."', '"I HAD moons. Plural."', '"If you stop now I\'ll tell everyone you won."'].includes(n)); }

    // ---- The end: the eye breaks, the face goes "x", it freezes 0.5 s, then deflates (scale falling to 0.4 or less
    // within 2.3 s), its last gadgets popping, its Grumblings gone; then 8 rubble chunks (harmless for 3 s), BOSS
    // DEFEATED, 1.5× the boss reward, a spare plane. Then the zone's next objective comes as usual.
    p.lives = 2;
    E.list.filter((x) => !x.quest).forEach((x) => E.removeEnemy(x));
    const front = () => { p.pos.copy(g.C).addScaledVector(eye.wn.clone().setY(0).normalize(), 400); p.prevPos.copy(p.pos); p.speed = 0.001; };
    p.god = true;
    for (let k = 0; k < 30 * 12 && eye.state !== 'open'; k++) { front(); step(1); }
    g.burped = 0; g.lastBurp = -99; pores[3].state = 'glow'; pores[3].t = 0.01;
    front(); step(2);
    const grumbs0 = grumblings().length;
    const score0 = G.score, done0 = O.completed, rubble0 = G.zones.asteroids.list.length, reward = O.current.reward, lvl = O.bossLevel - 1;
    const rubbleAt = [], aspawn = G.zones.asteroids.spawn.bind(G.zones.asteroids);
    G.zones.asteroids.spawn = (pos, ...a) => { rubbleAt.push(+pos.distanceTo(g.C).toFixed(1)); return aspawn(pos, ...a); };
    eye.hp = 0.5;
    const t0 = G.time;
    shoot(eye.mid.clone().addScaledVector(eye.wn, 60), eye.mid);
    p.god = false;
    out.end = { eyeBroke: eye.broken, dying: g.dying >= 0, xEye: g.xEye.visible, grumbs0, grumbsAfter: grumblings().length };
    const ks = [];
    let lowAt = null;
    for (let k = 0; k < 30 * 3 && !e.dead; k++) { park(); step(1); if (!e.dead) { ks.push(g.k); if (lowAt == null && g.k <= 0.4) lowAt = +(G.time - t0).toFixed(2); } }
    step(2);
    const chunks = G.zones.asteroids.list.slice(rubble0);
    Object.assign(out.end, {
      frozen: ks.slice(0, 13).every((k) => k === 1), monotonic: ks.every((k, i) => i === 0 || k <= ks[i - 1] + 1e-9), minK: +Math.min(...ks).toFixed(3), lowAt,
      dead: e.dead, allGone: g.parts.every((x) => x.broken), rubble: chunks.length, sizes: chunks.every((a) => a.size >= 12 && a.size <= 14 && a.safe > 0), rubbleAt,
      completed: O.completed - done0, banner: document.querySelector('#banner h1').textContent, lives: p.lives, reward, expected: Math.round((400 + lvl * 100) * 1.5), gained: G.score - score0,
      inList: E.list.includes(e), bar: document.getElementById('boss-bar').classList.contains('hidden'), toast: notes.includes('Grumbleglobe is deflating! That sound was the planet. Probably.'),
    });
    // The rubble can be shot apart.
    delete G.zones.asteroids.spawn;
    const chunk = chunks[0];
    if (chunk) { const n1 = G.zones.asteroids.list.length; for (let k = 0; k < 3 && G.zones.asteroids.list.includes(chunk); k++) shoot(chunk.pos.clone().add(new V(0, 0, 30)), chunk.pos, 6); out.end.rubbleShot = !G.zones.asteroids.list.includes(chunk) && G.zones.asteroids.list.length < n1; }
    for (let k = 0; k < 30 * 6 && !O.current; k++) step(1);
    out.next = { type: O.current?.type, siege: !!O.current?.siege, zone: G.zones.current.name };

    // ---- Lap 2: gadgets have 1.4× hp, the moons orbit 1.25× faster and fire two-shot bursts. A fresh run continued from
    // this zone (resetRun + enter, as "CONTINUE") gets a fresh planet.
    quiet(); clear();
    G.zones.lap = 2;
    O.resetRun();
    G.zones.enter(zi);
    for (let k = 0; k < 30 * 6 && !globe(); k++) step(1);
    const g2 = globe();
    out.fresh = g2 && { other: g2 !== g, intact: g2.parts.every((x) => !x.broken), moonHp: +g2.parts.find((x) => x.kind === 'moon').hp.toFixed(2), eyeHp: +g2.eye.hp.toFixed(2), hp: g2.e.hp };
    if (g2) {
      for (let k = 0; k < 30 * 2; k++) step(1); // grown in
      const park2 = () => { p.pos.copy(g2.C).add(new V(0, 0, 2000)); p.prevPos.copy(p.pos); p.speed = 0.001; };
      park2();
      const a0 = g2.moonA[0]; step(30);
      out.fresh.w = +(((((g2.moonA[0] - a0) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) / 0.85).toFixed(3);
      // Bursts: hover over a moon until it fires twice in a row 0.25 s apart.
      const m2 = g2.parts.find((x) => x.kind === 'moon'), times = [], fire2 = g2.fire.bind(g2);
      g2.fire = (x) => { if (x === m2) times.push(G.time); return fire2(x); };
      for (let k = 0; k < 30 * 8 && times.length < 2; k++) { p.pos.copy(m2.mid).add(new V(0, 150, 0)); p.prevPos.copy(p.pos); p.speed = 0.001; p.health = p.maxHealth; step(1); }
      out.fresh.burst = times.length >= 2 && times[1] - times[0] < 0.4;
      park2();
      // Persuasion 'easier': -30% hp on what's left, two fewer Grumblings at once.
      const cap0 = g2.grumbCap();
      O.current.easier();
      out.fresh.easier = { cap: [cap0, g2.grumbCap()], eyeHp: +g2.eye.hp.toFixed(2) };
      // Every pore plugged first, then the moons: the shield still drops and phase 2 starts at once.
      for (const q of g2.parts.filter((y) => y.kind === 'pore')) for (let k = 0; k < 8 && !q.broken; k++) shoot(q.mid.clone().addScaledVector(q.wn, 40), q.mid);
      for (const x of g2.parts.filter((y) => y.kind === 'moon')) for (let k = 0; k < 20 && !x.broken; k++) shoot(x.mid.clone().add(new V(0, 60, 0)), x.mid, 10);
      out.fresh.shieldPores = { pores: g2.left('pore'), moons: g2.moons(), shieldDown: g2.shieldDown, phase: g2.phase, hp: +g2.e.hp.toFixed(1) };
      // The eye is the finisher: breaking it ends the fight with the bar well above 0.
      for (let k = 0; k < 30 * 12 && !g2.eyeOpen(); k++) { park2(); step(1); }
      const hpBefore = +g2.e.hp.toFixed(1);
      for (let k = 0; k < 40 && !g2.eye.broken && g2.eyeOpen(); k++) shoot(g2.eye.mid.clone().addScaledVector(g2.eye.wn, 60), g2.eye.mid);
      const broke = g2.eye.broken, dying = g2.dying >= 0;
      for (let k = 0; k < 30 * 3 && !g2.e.dead; k++) { park2(); step(1); }
      out.eyeKill = { hpBefore, broke, dying, dead: g2.e.dead, allGone: g2.parts.every((x) => x.broken) };
    }
    quiet(); clear();
    // A fresh planet whose fight is called off (dispose) takes its Grumblings with it.
    {
      O.resetRun();
      G.zones.enter(zi);
      for (let k = 0; k < 30 * 6 && !globe(); k++) step(1);
      const g3 = globe();
      if (g3) { step(45); g3.burp(g3.parts.find((x) => x.kind === 'pore')); const before = grumblings().length; quiet(); out.disposed = { before, after: grumblings().length, inList: E.list.includes(g3.e) }; }
    }
    quiet(); clear();

    G.zones.lap = saved.lap;
    G.zones.enter(saved.zone);
    step(30);
    quiet(); clear();
    Object.assign(G, { score: saved.score });
    Object.assign(O, { completed: saved.completed, bossLevel: saved.bossLevel, nextBossAt: saved.nextBossAt, bossDeck: saved.deck, cooldown: 4 });
    G.zones.sinceZone = saved.sinceZone;
    G.mutations.celebrate = saved.celebrate;
    G.ui.notify = saved.notify;
    delete G.fx.popText;
    delete E.spawn;
    E.spawnTimer = 6;
    p.god = saved.god;
    p.lives = saved.lives;
    G.persuasion.update = saved.persuade;
    return out;
  });
  // A portrait phone gets the wider view.
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pp = await guard(await ctx.newPage());
    await pp.goto(origin + '/');
    await pp.waitForFunction(() => window.G && window.G.terrain.chunks.size > 20, null, { timeout: 30000 });
    await pp.evaluate(() => { window.G.finds.off = true; }); // no surprise hidden finds while other systems are measured
    await pp.click('#start');
    F.portraitFov = await pp.evaluate(() => { const G = window.G; for (let k = 0; k < 120; k++) { G.player.invuln = 99; G.step(1 / 30); } return +G.camera.fov.toFixed(1); });
    // At that wider view, a fresh run's first hoop is on screen too (20 first hoops, from fresh headings).
    F.portraitMarker = await pp.evaluate(() => {
      const G = window.G, O = G.objectives, p = G.player;
      O.cooldown = 1e9;
      G.enemies.spawnTimer = 1e9;
      let seen = 0;
      for (let k = 0; k < 20; k++) {
        if (O.current) { O.current.dispose(G); O.current = null; }
        G.persuasion.reset(null);
        p.spawn(p.pos.x, p.pos.z, Math.random() * Math.PI * 2);
        for (let i = 0; i < 30; i++) { p.invuln = 99; G.step(1 / 30); } // the camera swings round behind the new heading
        O.completed = 0;
        O.startType('hoop');
        p.invuln = 99; G.step(1 / 30);
        if (document.getElementById('marker').style.display === 'block') seen++;
      }
      return seen;
    });
    await ctx.close();
  }
  // Reduced motion: no shake, no cinematic look, and the CSS throbs and spins stop.
  {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 640 }, reducedMotion: 'reduce' });
    const rp = await guard(await ctx.newPage());
    await rp.goto(origin + '/');
    await rp.waitForFunction(() => window.G && window.G.terrain.chunks.size > 20, null, { timeout: 30000 });
    await rp.evaluate(() => { window.G.finds.off = true; }); // no surprise hidden finds while other systems are measured
    await rp.click('#start');
    F.reduced = await rp.evaluate(() => {
      const G = window.G, p = G.player, V = p.pos.constructor;
      const step = (n) => { for (let k = 0; k < n; k++) { p.invuln = 99; G.step(1 / 30); } };
      step(30);
      p.invuln = 0;
      p.damage(5);
      step(1);
      const off = G.camShake.off.length();
      G.camPeek = { at: p.pos.clone().addScaledVector(p.right, 300), w: 1 };
      step(1);
      const d = new V();
      G.camera.getWorldDirection(d);
      const look = +d.dot(p.pos.clone().addScaledVector(p.forward, 30).sub(G.camera.position).normalize()).toFixed(3);
      G.camPeek = null;
      G.pullup.glow.classList.add('on');
      const anim = ['#pullup-glow', '#marker .diamond'].map((s) => getComputedStyle(document.querySelector(s)).animationName);
      G.pullup.glow.classList.remove('on');
      p.invuln = 0;
      p.crash('ground');
      const flash = G.ui.flashA; // the crash flash's peak (halved under reduced motion by ui.js flash())
      return { on: G.comfort.reducedMotion, off, look, anim, flash };
    });
    await ctx.close();
  }
  // Settings: I, N and M are remembered across a reload (and said so at take-off). Cleared afterwards.
  {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 640 } });
    const sp = await guard(await ctx.newPage());
    await sp.goto(origin + '/');
    await sp.waitForFunction(() => window.G && window.G.step, null, { timeout: 30000 });
    await sp.evaluate(() => { window.G.finds.off = true; }); // no surprise hidden finds while other systems are measured
    F.settingsDefault = await sp.evaluate(() => ({ invert: window.G.input.invert, muted: window.G.audio.muted, stored: localStorage.getItem('landed-settings') }));
    await sp.click('#start');
    for (const k of ['KeyI', 'KeyN', 'KeyM']) await sp.keyboard.press(k);
    await sp.reload();
    await sp.waitForFunction(() => window.G && window.G.step, null, { timeout: 30000 });
    const before = await sp.evaluate(() => ({ invert: window.G.input.invert, muted: window.G.audio.muted }));
    await sp.click('#start');
    F.settings = await sp.evaluate((before) => {
      const G = window.G;
      const notes = [...G.ui.notes, ...G.ui.queue].map((n) => n.text);
      return { before, invert: G.input.invert, music: G.audio.music?.enabled, muted: G.audio.muted, master: G.audio.master?.gain.value, note: notes.find((n) => /Remembered/.test(n)) || null };
    }, before);
    await sp.evaluate(() => localStorage.removeItem('landed-settings'));
    F.settingsCleared = await sp.evaluate(() => localStorage.getItem('landed-settings') === null);
    await ctx.close();
  }
  // Junk in storage (hand-edited, or from another build): the game boots with the defaults, no page errors, and no
  // "Furthest" line for a zone the list doesn't have or an absurd lap. Cleared afterwards.
  {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 640 } });
    const jp = await guard(await ctx.newPage());
    await jp.goto(origin + '/');
    await jp.waitForFunction(() => window.G && window.G.step, null, { timeout: 30000 });
    await jp.evaluate(() => { window.G.finds.off = true; }); // no surprise hidden finds while other systems are measured
    const errors0 = errors.length;
    F.junk = [];
    for (const [settings, furthest] of [['{bad', '{"index":99,"lap":1}'], ['5', '{"index":0,"lap":1e21}'], ['{"invert":"yes"}', '{"index":0,"lap":1e21}']]) {
      await jp.evaluate(([s, f]) => { localStorage.setItem('landed-settings', s); localStorage.setItem('landed-furthest', f); }, [settings, furthest]);
      await jp.reload();
      await jp.waitForFunction(() => window.G && window.G.step, null, { timeout: 30000 });
      F.junk.push(await jp.evaluate(() => {
        const G = window.G, el = document.getElementById('furthest');
        return { invert: G.input.invert, muted: G.audio.muted, furthest: G.progress.furthest, text: el.textContent, shown: el.checkVisibility() };
      }));
    }
    F.junkErrors = errors.slice(errors0);
    await jp.evaluate(() => { localStorage.removeItem('landed-settings'); localStorage.removeItem('landed-furthest'); });
    F.junkCleared = await jp.evaluate(() => localStorage.getItem('landed-settings') === null && localStorage.getItem('landed-furthest') === null);
    await ctx.close();
  }
  report.feel = F;

  // Lives and Game Over: each crash costs a life and respawns with a full hull (Relax Mode crashes are free), the hull
  // mends slowly (nothing in the first 10 s after a hit), a promotion repairs it, and losing the last life shows the
  // Game Over card and freezes the game. "Fly again" (a real click, then Enter) starts a fresh run in place.
  await page.evaluate(() => { window.__smokeFrames.hold = false; }); // live frames for the Game Over card, clicks and key locks below
  const L = {};
  L.run = await page.evaluate(() => {
    const G = window.G, p = G.player, out = {};
    const hearts = () => document.getElementById('lives').textContent;
    const step = (n) => { for (let i = 0; i < n; i++) { p.invuln = 99; G.step(1 / 30); } };
    const settle = () => { for (let i = 0; i < 90 && p.dead; i++) G.step(1 / 30); }; // 3 s: the explosion, then respawn or Game Over
    const crash = () => { p.invuln = 0; p.crash('ground'); };
    G.enemies.spawnTimer = 1e9;
    G.enemies.list.slice().forEach((e) => G.enemies.removeEnemy(e));
    G.enemies.shots.splice(0).forEach((s) => G.scene.remove(s.mesh));
    if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; }
    G.persuasion.reset(null);
    G.objectives.cooldown = 1e9; // no points (so no promotion) and no repair kit mid-check
    G.powerups.resetRun();
    G.powerups.timer = 1e9;
    out.was = { relax: G.relax, god: p.god };
    if (G.relax) G.setRelax(false);
    p.god = false;
    p.lives = 3;
    step(1);
    out.hearts3 = hearts();
    p.health = 10;
    const max0 = p.maxHealth, lvl0 = G.progress.level;
    G.devmenu.levelUp();
    // One promotion: its perk may add hull (Hull +20 adds to both), then +50, capped at the max.
    out.levelUp = { health: p.health, max: p.maxHealth, want: Math.min(p.maxHealth, 10 + (p.maxHealth - max0) + 50), levels: G.progress.level - lvl0, note: [...G.ui.notes, ...G.ui.queue].some((n) => /Hull \+50/.test(n.text)) };
    p.health = 50; p.sinceHit = 0;
    step(30 * 11);
    out.regen = { at11s: p.health, rate: p.stats.regen };
    step(30 * 3);
    out.regen.at14s = p.health;
    crash();
    out.crash1 = { lives: p.lives, hearts: hearts(), dead: p.dead };
    settle();
    out.respawn1 = { dead: p.dead, full: p.health === p.maxHealth, lives: p.lives };
    G.setRelax(true);
    crash();
    settle();
    out.relax = { lives: p.lives, dead: p.dead };
    G.setRelax(false);
    crash();
    settle();
    G.score = G.progress.best.score + 777; // a new best, saved before the card shows it
    G.step(1 / 30);
    crash();
    out.last = { lives: p.lives, hearts: hearts(), overAtOnce: G.gameOver };
    settle();
    const card = document.getElementById('gameover');
    let saved = 0;
    try { saved = JSON.parse(localStorage.getItem('landed-best')).score; } catch { /* none */ }
    out.over = {
      gameOver: G.gameOver, paused: G.paused, shown: !card.classList.contains('hidden'), score: G.score, level: G.progress.level,
      cardScore: document.getElementById('go-score').textContent, cardText: card.textContent, saved,
    };
    return out;
  });
  // Run recap (recap.js): the Game Over card's eight stat tiles count up, a tap skips to the final numbers, a stat
  // that beats its saved best gets a BEST! badge, a first-ever run sets the bests quietly, a forced boss counts nothing.
  // These two run as plain expressions (bare page.evaluate on a string): they roll nothing, and a wrapped call would
  // take a call number, shifting the seed of every later check on this page (a different world for the set pieces).
  const plainEval = (fn) => page.evaluate(`(${fn.toString()})()`);
  L.recap = await plainEval(() => {
    const G = window.G, r = G.recap, el = document.getElementById('go-recap');
    const num = (id) => el.querySelector(`[data-stat="${id}"] .rc-num`).textContent;
    const badge = (id) => !!el.querySelector(`[data-stat="${id}"] .rc-pb`);
    const out = { counting: el.classList.contains('counting') || G.comfort.reducedMotion, tiles: el.querySelectorAll('.rc-tile').length };
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    Object.assign(out, { done: el.classList.contains('done'), kills: num('kills'), statKills: String(G.stats.kills), km: num('km'), lands: Number(num('lands')), gameOver: G.gameOver });
    const kills = G.stats.kills, best = { ...r.best }, bosses = r.run.bosses;
    r.objective({ type: 'boss' }, true); out.forcedBoss = r.run.bosses === bosses;
    r.objective({ type: 'boss' }, false); out.boss = r.run.bosses === bosses + 1;
    G.stats.kills = 5;
    r.best = { kills: 1 }; r.show(); r.finish();
    let stored = null; try { stored = JSON.parse(localStorage.getItem('landed.recap.best')); } catch { /* none */ }
    Object.assign(out, { pb: badge('kills'), bossNum: num('bosses'), stored: stored?.kills });
    r.best = { kills: 99 }; r.show(); r.finish(); out.noPb = !badge('kills') && r.best.kills === 99;
    r.best = {}; r.show(); r.finish(); out.firstQuiet = el.querySelectorAll('.rc-pb').length === 0 && r.best.kills === 5;
    G.stats.kills = kills; r.run.bosses = bosses; r.best = best; r.show(); r.finish();
    return out;
  });
  L.time0 = await page.evaluate(() => window.G.time);
  await page.waitForTimeout(400);
  L.frozen = (await page.evaluate(() => window.G.time)) === L.time0;
  await page.click('#again');
  const fresh = () => page.evaluate(() => {
    const G = window.G, p = G.player;
    G.step(1 / 30);
    return {
      lives: p.lives, hearts: document.getElementById('lives').textContent, score: G.score, level: G.progress.level, perks: G.progress.perks.length,
      maxHealth: p.maxHealth, health: p.health, regen: p.stats.regen, over: G.gameOver, paused: G.paused, dead: p.dead,
      hidden: document.getElementById('gameover').classList.contains('hidden'), completed: G.objectives.completed, zone: G.zones.index,
    };
  });
  L.again = await fresh();
  L.recapReset = await plainEval(() => { const r = window.G.recap.run; return r.bosses === 0 && r.butter === 0 && r.metres < 200 && r.lands.size <= 1; });
  // Stunt combos (style.js): chained tricks fill the STYLE bar and pay trick points × the multiplier when the window
  // runs dry; a repeat adds half and no multiplier, a lone trick and a dropped combo pay nothing; low passes are spotted.
  // A plain expression too: it rolls nothing.
  L.style = await plainEval(() => {
    const G = window.G, st = G.style, p = G.player, bar = document.getElementById('style-bar'), s0 = G.score, out = {};
    st.resetRun();
    st.trick('Barrel roll'); out.oneHidden = (st.render(), bar.classList.contains('hidden'));
    st.trick('Barrel roll'); out.repeatMult = st.combo.mult;
    st.trick('Loop'); st.trick('Low pass');
    p.lastStunt = 'Immelmann'; p.events.push('stunt'); st.update(0.001); p.events.length = 0;
    out.mult = st.combo.mult; out.pts = st.combo.pts; out.shown = !bar.classList.contains('hidden'); out.text = document.getElementById('style-mult').textContent;
    st.combo.left = 0.0005; st.update(0.001);
    out.paid = G.score - s0; out.best = st.best; out.gone = !st.combo && bar.classList.contains('hidden');
    const s1 = G.score;
    st.trick('Loop'); st.combo.left = 0.0005; st.update(0.001); out.lone = G.score - s1;
    st.trick('Loop'); st.trick('Barrel roll'); st.drop(); out.dropped = G.score - s1 === 0 && !st.combo;
    const g = Math.max(G.terrain.surfaceHeight(p.pos.x, p.pos.z, p.pos.y), G.world.underwater ? -Infinity : G.world.seaLevel);
    const fake = { pos: { x: p.pos.x, y: g + 5, z: p.pos.z }, speed: 44 };
    st.lowArmed = true; st.lowPass(0.7, fake); st.lowPass(0.7, fake); out.low = st.combo?.tricks.join();
    st.lowPass(2, fake); out.lowOnce = st.combo?.tricks.length === 1;
    fake.pos.y = g + 30; st.lowPass(0.1, fake); out.rearmed = st.lowArmed;
    G.score = s0; st.resetRun();
    return out;
  });
  await page.evaluate(() => { const p = window.G.player; p.lives = 1; p.invuln = 0; p.crash('water'); for (let i = 0; i < 90 && !window.G.gameOver; i++) window.G.step(1 / 30); });
  L.overByKey = await page.evaluate(() => window.G.gameOver);
  await page.keyboard.press('Space'); // a shot just as the card appears doesn't skip it...
  await page.keyboard.press('Enter');
  L.keyLocked = await page.evaluate(() => window.G.gameOver && !document.getElementById('gameover').classList.contains('hidden'));
  // A Game Over back in zone 1 (lap 1) has nothing to continue from: no Continue button.
  L.noContinueAtZone0 = await page.evaluate(() => window.G.zones.index === 0 && window.G.zones.lap === 1 && !document.getElementById('continue').checkVisibility());
  await page.waitForTimeout(1100); // ...but after a second, Enter flies again
  await page.keyboard.press('Enter');
  L.againByKey = await fresh();
  // Continue: a Game Over in zone 5 (index 4) offers to continue from it. Clicking starts the same fresh run as Fly
  // again, but in that zone; that run's Game Over card says where it continued from, and C (after the key lock) works too.
  // pressC: C is pressed the moment the card is up (in the page, so a slow runner's render can't push it past the key lock).
  const zoneOver = (pressC = false) => page.evaluate((pressC) => {
    const G = window.G, p = G.player;
    G.score = 321;
    G.devmenu.levelUp();
    G.objectives.completed = 2;
    p.lives = 1; p.invuln = 0; p.crash('ground');
    for (let i = 0; i < 90 && !G.gameOver; i++) G.step(1 / 30);
    if (pressC) for (const type of ['keydown', 'keyup']) document.dispatchEvent(new KeyboardEvent(type, { code: 'KeyC', key: 'c', bubbles: true }));
    const btn = document.getElementById('continue');
    return { over: G.gameOver, shown: btn.checkVisibility(), label: btn.textContent, lines: document.getElementById('go-lines').textContent };
  }, pressC);
  L.zone4 = await page.evaluate(async () => {
    const { ZONES } = await import('./src/zones.js');
    window.G.zones.enter(4);
    window.G.step(1 / 30);
    return { name: ZONES[4].name, zone: window.G.zones.index };
  });
  L.continueCard = await zoneOver();
  await page.click('#continue');
  L.continued = await fresh();
  L.continuedCard = await zoneOver(true);
  L.continueKeyLocked = await page.evaluate(() => window.G.gameOver);
  await page.waitForTimeout(1100);
  await page.keyboard.press('KeyC');
  L.continuedByKey = await fresh();
  // Furthest zone: three objectives in zone 1 fly on into zone 2, and that's remembered (checked after the reload
  // below, on the title card). A dev-menu jump further on doesn't count.
  L.furthest = await page.evaluate(() => {
    const G = window.G;
    localStorage.removeItem('landed-furthest');
    G.progress.furthest = null;
    G.zones.lap = 1;
    G.zones.sinceZone = 0;
    G.zones.enter(0);
    for (let k = 0; k < 3; k++) G.zones.onObjectiveComplete();
    G.nextPortal.pass(); // through the portal to the next land
    const saved = localStorage.getItem('landed-furthest');
    G.devmenu.enterZone(9);
    return { zone: G.zones.index, saved, afterJump: localStorage.getItem('landed-furthest') };
  });
  report.lives = L;

  // Land enemies (Nov 2026): Ember Bats and Magma Spitters spawn only in Volcano Land, Comet Chargers only in the space
  // lands. A spitter under the lava can't be hurt, comes up, spits a fan of fireballs and sinks again; a charger winds
  // up, then charges; a bat flares, then swoops into you.
  await page.evaluate(() => { window.__smokeFrames.hold = true; }); // held again for the simulated land-enemy and set-piece checks
  await settle(3200);
  await probe('landEnemies');
  report.landEnemies = await page.evaluate(async () => {
    const G = window.G, p = G.player, E = G.enemies, out = {};
    const { ZONES } = await import('./src/zones.js');
    const { MAGMA, COMET, SQUIRREL } = await import('./src/enemies.js');
    const zi = (n) => ZONES.findIndex((z) => z.name === n);
    const god = p.god, timer = E.spawnTimer, calm = E.calmTimer, score = G.score, damage = p.damage;
    E.spawnTimer = 1e9; E.calmTimer = 0;
    G.powerups.active.clear(); // Time Freeze or a Shield would change what's measured
    const clear = () => { E.list.slice().forEach((x) => E.removeEnemy(x)); E.shots.splice(0).forEach((s) => G.scene.remove(s.mesh)); };
    const LAND = ['emberBat', 'magmaSpitter', 'cometCharger'];
    const picked = () => { const seen = new Set(); for (let k = 0; k < 600; k++) seen.add(E.pickType()); return LAND.filter((t) => seen.has(t)); };
    G.score = 5000;
    const into = (name) => { G.zones.enter(zi(name)); G.objectives.cooldown = 1e9; clear(); };
    into('Meadowlands'); out.meadow = picked();
    into('Volcano Land'); out.volcano = picked();
    into('Meteor Belt'); out.belt = picked();
    into('The Moon'); out.moon = picked();
    let hits = [];
    p.god = true; // no crashing into a volcano mid-check; hits are counted here instead
    p.damage = function (n) { hits.push(n); };
    const step = (n, f) => { for (let k = 0; k < n; k++) { f?.(); G.step(1 / 30); } };
    const ahead = (d, up = 0) => p.pos.clone().addScaledVector(p.forward, d).setY(p.pos.y + up);
    // Magma Spitter, 150 m ahead: under, then up with a 3-fireball fan, then under again.
    into('Volcano Land');
    p.pos.y = Math.max(G.terrain.surfaceHeight(p.pos.x, p.pos.z), G.world.seaLevel) + 120;
    const s = E.spawn('magmaSpitter', ahead(150));
    const S = { states: [], shotsMax: 0, fired: 0, hpUnder: null };
    // Count the fireballs as they're launched: one that spawns inside a slope 150 m ahead bursts on the ground in the
    // same step, so the live shot list alone can miss a fan that was fired.
    const fireOrb = E.fireOrb;
    E.fireOrb = function (...a) { S.fired++; return fireOrb.apply(this, a); };
    step(1);
    s.state = 'under'; s.stateT = 0; s.hold = 0.5;
    // Pinned 150 m ahead of the plane so it's always in range.
    const pin = () => { s.pos.copy(ahead(150)); };
    step(1, pin);
    S.shieldUnder = s.shield;
    const hp0 = s.hp;
    for (let k = 0; k < 30 * 8; k++) {
      pin();
      G.step(1 / 30);
      if (S.states.at(-1) !== s.state) S.states.push(s.state);
      S.shotsMax = Math.max(S.shotsMax, E.shots.length);
      if (S.fired && S.firedIn == null) S.firedIn = s.state; // the fan goes out while it's up
      if (s.state === 'up') S.shieldUp = s.shield;
      if (S.states.length >= 5) break;
    }
    E.fireOrb = fireOrb;
    S.hp = [hp0, s.hp];
    out.spitter = S;
    clear();
    // Ember Bats: a bat right ahead flares, then swoops; contact costs hull and pops it.
    hits = [];
    const bats = [0, 1, 2].map((k) => E.spawn('emberBat', k ? ahead(60 + k * 5, 5) : ahead(25))); // the first one close: it flares and swoops at once
    const B = { states: new Set(), popped: 0 };
    bats[0].cd = 0;
    step(30 * 6, () => { for (const b of bats) B.states.add(b.state); });
    B.popped = bats.filter((b) => b.dead).length;
    B.hits = hits.slice();
    out.bats = { states: [...B.states], popped: B.popped, hits: B.hits };
    clear();
    // Flying Squirrels are tail-shy (SQUIRREL): one behind you never dives and comes round wide without bumping you; a
    // dive that ends up behind you, or a barrel roll, makes it peel off, harmless, and come back round in front. A dive
    // from the front still hits.
    into('Meadowlands');
    p.pos.y = Math.max(G.terrain.surfaceHeight(p.pos.x, p.pos.z), G.world.seaLevel) + 120;
    const nose = (e) => e.pos.clone().sub(p.pos).normalize().dot(p.forward);
    const Q = {};
    // A: 45 m behind, ready to dive: it doesn't, and nothing touches you while it's behind.
    hits = [];
    let q = E.spawn('flyingSquirrel', ahead(-45, 5)), prev = q.state;
    q.cd = 0;
    Q.behind = { flares: [], bumps: 0, states: new Set() };
    step(30 * 3, () => {
      if (q.state === 'flare' && prev !== 'flare') Q.behind.flares.push(+nose(q).toFixed(2));
      if (hits.length && nose(q) < SQUIRREL.front) Q.behind.bumps = hits.length;
      Q.behind.states.add(q.state); prev = q.state;
    });
    Q.behind.states = [...Q.behind.states];
    clear();
    // B: a dive that ends up 40 m behind you peels off: harmless while it peels, back in front within a few seconds.
    hits = [];
    q = E.spawn('flyingSquirrel', ahead(-40, 3));
    q.state = 'swoop'; q.stateT = 0;
    G.step(1 / 30);
    Q.dive = { state: q.state, harmless: q.contactCd === Infinity, backIn: null };
    for (let k = 1; k <= 30 * 6 && Q.dive.backIn == null; k++) { G.step(1 / 30); if (q.state === 'idle') Q.dive.backIn = +(k / 30).toFixed(1); }
    Q.dive.nose = +nose(q).toFixed(2);
    Q.dive.hits = hits.length;
    clear();
    // C: a barrel roll with a squirrel on your tail shakes it off (and says why, once).
    hits = [];
    q = E.spawn('flyingSquirrel', ahead(-50, 3));
    q.cd = 99;
    E.shakeTold = false;
    p.maneuverCd = 0; p.startManeuver('left');
    step(3);
    Q.roll = { state: q.state, told: E.shakeTold };
    p.maneuver = null; p.dodging = false; p.maneuverCd = 0;
    clear();
    // D: dead ahead, it flares, dives and hits you for its 12 hull.
    hits = [];
    q = E.spawn('flyingSquirrel', ahead(80));
    q.cd = 0;
    Q.front = { states: new Set(), dives: 0 };
    // One dive can still come in from wide and miss (the plane's own path isn't scripted): up to 8 s, put back dead
    // ahead and ready again after each miss, until one connects.
    for (let k = 0; k < 30 * 8 && !hits.length && !q.dead; k++) {
      if (q.state === 'idle' && q.cd > 0 && Q.front.states.has('swoop')) { q.pos.copy(ahead(80)); q.vel.set(0, 0, 0); q.cd = 0; q.restT = 0; } // a miss: dead ahead again
      const was = q.state;
      G.step(1 / 30);
      if (q.state === 'swoop' && was !== 'swoop') Q.front.dives++;
      Q.front.states.add(q.state);
    }
    Q.front.states = [...Q.front.states];
    Q.front.hits = hits.slice();
    out.squirrels = Q;
    clear();
    // Comet Charger in Low Orbit: winds up, then charges at COMET.speed.
    into('Low Orbit');
    hits = [];
    const c = E.spawn('cometCharger', ahead(160, 10));
    c.cd = 0;
    const C = { states: [], topSpeed: 0, windT: 0 };
    for (let k = 0; k < 30 * 6; k++) {
      G.step(1 / 30);
      if (C.states.at(-1) !== c.state) C.states.push(c.state);
      if (c.state === 'wind') C.windT += 1 / 30;
      if (c.state === 'dash') C.topSpeed = Math.max(C.topSpeed, c.vel.length());
      if (c.state === 'coast') break;
    }
    C.windT = +C.windT.toFixed(2);
    C.topSpeed = Math.round(C.topSpeed);
    C.hits = hits.slice();
    out.charger = C;
    out.consts = { wind: COMET.wind, speed: COMET.speed, shots: MAGMA.shots };
    clear();
    // Every land has at least one enemy of its own (Grumbleglobe: its Grumblings), and none turns up outside its lands.
    // Each new land enemy, flown in its first land, goes through its move: a swooper flares, an ambusher rises out of
    // the ground (and can be hurt only then), a charger winds up and charges.
    const { TYPES } = await import('./src/enemies.js');
    const own = Object.keys(TYPES).filter((k) => TYPES[k].lands);
    out.perLand = {}; out.stray = [];
    // The Haunted Hollow and the Lost Temple (the last two lands) are read without flying there, their picks rolled
    // aside, so this check takes the same rolls and ends in the same world as before they existed.
    const LATE = ['Haunted Hollow', 'Lost Temple'];
    const late = { picks: (z) => { const i0 = G.zones.index, seen = new Set(); G.zones.index = ZONES.indexOf(z); try { for (let k = 0; k < 800; k++) seen.add(E.pickType()); } finally { G.zones.index = i0; } return seen; } };
    window.__smokeAside(late, 'picks');
    for (const z of ZONES) {
      if (z.siege) continue;
      const seen = LATE.includes(z.name) ? late.picks(z) : (into(z.name), new Set());
      if (!LATE.includes(z.name)) for (let k = 0; k < 800; k++) seen.add(E.pickType());
      out.perLand[z.name] = own.filter((t) => seen.has(t));
      for (const t of out.perLand[z.name]) if (!TYPES[t].lands.includes(z.name)) out.stray.push(`${t}@${z.name}`);
    }
    out.moves = {};
    for (const t of own.filter((k) => !LAND.includes(k) && TYPES[k].act)) {
      const d = TYPES[t];
      into(d.lands[0]);
      p.pos.y = Math.min(Math.max(G.terrain.surfaceHeight(p.pos.x, p.pos.z), G.world.seaLevel) + 90, G.terrain.ceilingHeight(p.pos.x, p.pos.z) - 30);
      const e = E.spawn(t, d.act === 'ambush' ? ahead(150) : ahead(d.act === 'charge' ? 160 : 25, d.act === 'charge' ? 10 : 0));
      e.cd = 0;
      if (d.act === 'ambush') { step(1); e.state = 'under'; e.stateT = 0; e.hold = 0.5; }
      const seen = new Set(), M = { shieldUp: null };
      for (let k = 0; k < 30 * 8 && !e.dead; k++) {
        if (d.act === 'ambush') e.pos.copy(ahead(150));
        G.step(1 / 30);
        seen.add(e.state);
        if (d.act === 'ambush' && e.state === 'up') M.shieldUp = e.shield;
      }
      out.moves[t] = { act: d.act, states: [...seen], shieldUp: M.shieldUp };
      clear();
    }
    p.damage = damage;
    p.god = god;
    E.spawnTimer = timer; E.calmTimer = calm;
    G.score = score;
    G.zones.enter(0);
    return out;
  });

  // Land set pieces: Volcano Land keeps a few fire geysers on dry rock round the player (none in other lands). A vent
  // idles, rumbles, then blows a pillar of fire: flying through it scorches once per eruption, skimming past is a
  // "Toasty!" near miss worth a few points.
  await probe('setPieces');
  report.setPieces = await page.evaluate(async () => {
    const G = window.G, p = G.player, E = G.enemies, SP = G.zones.setPieces, out = {};
    const { ZONES } = await import('./src/zones.js');
    const { GEYSER } = await import('./src/setpieces.js');
    const zi = (n) => ZONES.findIndex((z) => z.name === n);
    const god = p.god, timer = E.spawnTimer, damage = p.damage, score = G.score;
    E.spawnTimer = 1e9;
    G.powerups.active.clear();
    const clear = () => { E.list.slice().forEach((x) => E.removeEnemy(x)); E.shots.splice(0).forEach((s) => G.scene.remove(s.mesh)); };
    const step = (n, f) => { for (let k = 0; k < n; k++) { f?.(); G.step(1 / 30); } };
    const into = (name) => { G.zones.enter(zi(name)); G.objectives.cooldown = 1e9; clear(); p.god = true; };
    into('Meadowlands'); step(60); out.meadow = SP.list.length;
    into('Volcano Land');
    for (let k = 0; k < 40 && SP.list.length < 3; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    out.count = SP.list.length;
    out.dry = SP.list.every((v) => v.mouth.y + 4 - 22.6 >= G.world.seaLevel + GEYSER.dry - 0.01);
    const hits = [];
    p.damage = function (n) { hits.push(n); };
    // One vent through its cycle, with the plane parked inside the pillar.
    const v = SP.list[0], states = [];
    const at = (dx) => () => { p.pos.set(v.mouth.x + dx, v.mouth.y + 40, v.mouth.z); p.vel?.set?.(0, 0, 0); clear(); };
    v.state = 'idle'; v.t = 0.05;
    for (let k = 0; k < 30 * 6 && !(states.includes('blast') && v.state === 'idle'); k++) {
      at(0)(); G.step(1 / 30);
      if (states.at(-1) !== v.state) states.push(v.state);
    }
    out.states = states;
    out.hits = hits.slice();
    // Next eruption, parked just beside the pillar: a near miss, no scorch.
    hits.length = 0;
    const s0 = G.score;
    v.state = 'rumble'; v.t = 0.05;
    step(30 * 3, at(GEYSER.radius + 6));
    out.nearHits = hits.length;
    out.nearScore = G.score - s0;
    out.volcanoCastle = !!SP.castleInfo;
    // Princess Kingdom: one huge castle ahead. Its gate is a bonus way in, its stone is solid but only knocks you.
    const { CASTLE } = await import('./src/setpieces.js');
    out.volcanoMeteorsAll = SP.meteorList.length; // still in Volcano Land here
    into('Princess Kingdom');
    for (let k = 0; k < 40 && !SP.castleInfo; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    const c = SP.castleInfo;
    out.castle = !!c;
    if (c) {
      const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
      const put = (lx, ly, lz) => p.pos.set(c.pos.x + lx * cs + lz * sn, c.pos.y + ly, c.pos.z - lx * sn + lz * cs);
      hits.length = 0;
      const s1 = G.score;
      for (let k = 0; k <= 40; k++) { put(0, 12, CASTLE.half + 20 - k); clear(); G.step(1 / 30); }
      out.gate = { welcomed: c.welcomed, score: G.score - s1, hits: hits.length };
      hits.length = 0;
      c.bumpT = 0;
      put(CASTLE.half, 40, CASTLE.half); // in the middle of a corner tower
      G.step(1 / 30);
      const L = SP.castleLocal(c, p.pos.clone());
      out.tower = { hits: hits.slice(), out: Math.hypot(L.x - CASTLE.half, L.z - CASTLE.half) >= CASTLE.towerR * 1.15 - 0.01 };
    }
    // The Moon: meteors streak down ahead. Shot down: +20. Left alone: a crater, and a knock if you're close.
    const { METEOR } = await import('./src/setpieces.js');
    into('The Moon');
    let most = 0;
    for (let k = 0; k < 30 * 25 && !most; k++) { G.step(1 / 30); most = Math.max(most, SP.meteorList.length); }
    out.moonMeteors = most;
    SP.meteorT = 1e9; // no new ones while the checks run
    SP.meteorList.slice().forEach(() => SP.dropMeteor(0));
    const fwd = (d) => p.pos.clone().addScaledVector(p.forward, d);
    {
      const t = fwd(500), m = SP.spawnMeteor(t.x, t.z), s2 = G.score;
      for (let k = 0; k < 6 && SP.meteorList.includes(m); k++) { const mesh = new (p.model.group.constructor)(); G.scene.add(mesh); p.bullets.push({ mesh, pos: m.pos.clone(), vel: m.vel.clone(), life: 1, dmg: 1 }); G.step(1 / 30); }
      out.shot = { gone: !SP.meteorList.includes(m), score: G.score - s2 };
    }
    {
      hits.length = 0;
      const t = fwd(500), m = SP.spawnMeteor(t.x, t.z), far = p.pos.clone();
      for (let k = 0; k < 30 * 8 && SP.meteorList.includes(m); k++) { p.pos.copy(far); G.step(1 / 30); }
      out.landedFar = { gone: !SP.meteorList.includes(m), hits: hits.filter((n) => n === METEOR.dmg).length }; // the Moon's asteroids hit harder, they don't count
      hits.length = 0;
      // In the blast but out of its path: 18 m from where it lands, on the side away from where it comes in, at the
      // spot whose ground keeps you closest (a crater rim or a boulder hill could otherwise lift you out of the blast).
      const t2 = fwd(300), m2 = SP.spawnMeteor(t2.x, t2.z), inA = Math.atan2(-m2.vel.z, -m2.vel.x);
      let near = null;
      for (let k = 0; k < 8; k++) {
        const a = inA + Math.PI * (0.5 + k / 7), x = m2.target.x + Math.cos(a) * 18, z = m2.target.z + Math.sin(a) * 18;
        const spot = new far.constructor(x, Math.max(m2.target.y + 10, G.terrain.surfaceHeight(x, z) + 4), z);
        if (!near || spot.distanceTo(m2.target) < near.distanceTo(m2.target)) near = spot;
      }
      for (let k = 0; k < 30 * 8 && SP.meteorList.includes(m2); k++) { p.pos.copy(near); G.step(1 / 30); }
      out.landedNear = { gone: !SP.meteorList.includes(m2), hits: hits.filter((n) => n === METEOR.dmg) };
    }
    // Frozen Peaks: ice arches ahead. Threading one is +30 once; the ice is solid, a leg knocks once and shoves you off.
    const { ARCH } = await import('./src/setpieces.js');
    out.moonArches = SP.archList.length;
    into('Frozen Peaks');
    for (let k = 0; k < 40 && !SP.archList.length; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    out.arches = SP.archList.length;
    const a = SP.archList[0];
    if (a) {
      const cs = Math.cos(a.yaw), sn = Math.sin(a.yaw);
      const put = (lx, ly, lz) => p.pos.set(a.pos.x + lx * cs + lz * sn, a.pos.y + ly, a.pos.z - lx * sn + lz * cs);
      hits.length = 0;
      const s3 = G.score;
      // Off to one side of the frost heart (it sits in the middle of the opening near this height, and how near depends on
      // the arch's rolled size), still well inside the legs: a plain thread, whatever the dice gave this arch.
      const beside = ARCH.heartR + 10;
      for (let k = 0; k <= 40; k++) { put(beside, a.spring * 0.6, 20 - k); clear(); G.step(1 / 30); }
      for (let k = 0; k <= 40; k++) { put(beside, a.spring * 0.6, -20 + k); clear(); G.step(1 / 30); } // back through: no second bonus
      out.thread = { threaded: a.threaded, heart: a.heartHit, score: G.score - s3, hits: hits.filter((n) => n === ARCH.dmg).length };
      // Again, right through the frost heart in the middle of the opening (it bobs, so aim at where it is now): the
      // heart's bonus instead of the plain one, still no bump. A few short steps, rolled aside, so this extra pass can't
      // shift the rolls the checks after it see.
      const box = {
        frozenHeart() {
          a.threaded = false; a.prevZ = null;
          hits.length = 0;
          const s4 = G.score;
          for (const z of [8, 4, 0, -4, -8]) { put(0, a.heart.position.y, z); clear(); G.step(1 / 30); }
          return { threaded: a.threaded, heart: a.heartHit, score: G.score - s4, hits: hits.filter((n) => n === ARCH.dmg).length, R: +a.R.toFixed(1), spring: +a.spring.toFixed(1) };
        },
      };
      window.__smokeAside(box, 'frozenHeart');
      out.heart = box.frozenHeart();
      hits.length = 0;
      // A spot in a leg above the ground and the water: an arch can stand on a slope or in a lake, and a plane put
      // below either is lifted clear (right after a land change, the game moves you up instead of crashing you) to
      // above the curve's start, where the ring shoves it instead of the leg.
      let b = null, side = 1, ly = 0, low = Infinity;
      for (const c of SP.archList) {
        const ccs = Math.cos(c.yaw), csn = Math.sin(c.yaw);
        for (const s of [1, -1]) {
          const x = c.pos.x + s * c.R * ccs, z = c.pos.z - s * c.R * csn;
          const g = Math.max(G.terrain.surfaceHeight(x, z), G.world.seaLevel) - c.pos.y; // the floor under the leg
          if (g < low && g + 3 < c.spring - 3) { low = g; b = c; side = s; ly = (g + c.spring) / 2; }
        }
      }
      // Nearly still for the one step, so the plane's own flight (whatever heading the world left it on) can't carry it
      // back into the leg after the shove.
      const v0 = p.speed, w0 = p.wind.clone();
      const gust0 = p.gust.length();
      if (b) {
        b.bumpT = 0;
        p.speed = 0.001; p.wind.set(0, 0, 0); p.gust.set(0, 0, 0);
        const bcs = Math.cos(b.yaw), bsn = Math.sin(b.yaw);
        p.pos.set(b.pos.x + side * b.R * bcs, b.pos.y + ly, b.pos.z - side * b.R * bsn); // inside a leg
        const trace = [], ua = SP.updateArches, loc = () => { const q = SP.archLocal(b, p.pos.clone()); return [+q.x.toFixed(2), +q.y.toFixed(2), +q.z.toFixed(2)]; };
        trace.push(loc());
        SP.updateArches = function (dt) { trace.push(loc()); const r = ua.call(this, dt); trace.push(loc()); return r; };
        G.step(1 / 30);
        delete SP.updateArches; // back to the class method
        const L = SP.archLocal(b, p.pos.clone());
        out.leg = { hits: hits.filter((n) => n === ARCH.dmg).length, off: Math.abs(Math.abs(L.x) - b.R) >= ARCH.thick * 1.3 - 0.01, gap: +(Math.abs(L.x) - b.R).toFixed(2), gust0: +gust0.toFixed(1), size: p.sizeScale, dead: p.dead, R: +b.R.toFixed(2), spring: +b.spring.toFixed(2), floor: +low.toFixed(2), trace };
      } else out.leg = { noLegClear: SP.archList.map((c) => +c.spring.toFixed(1)) };
      p.speed = v0; p.wind.copy(w0);
    }
    // Tropical Archipelago: whales breach out of the sea ahead. Skimming past one in the air is +25 once; the whale is
    // solid: one knock per jump, and you're shoved clear.
    const { WHALE } = await import('./src/setpieces.js');
    out.frozenWhales = SP.whaleList.length;
    into('Tropical Archipelago');
    for (let k = 0; k < 40 && !SP.whaleList.length; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    out.whales = SP.whaleList.length;
    SP.whaleT = 1e9; // no new ones while the checks run
    SP.whaleList.slice().forEach(() => SP.dropWhale(0));
    // The search above can fly the plane into an island; a downed plane meets no whales, so bring it back first.
    out.whaleDead = p.dead;
    if (p.dead) { p.spawn(p.pos.x, p.pos.z); p.pos.y = Math.max(G.terrain.surfaceHeight(p.pos.x, p.pos.z), G.world.seaLevel) + 60; }
    {
      const t = p.pos.clone().addScaledVector(p.forward, 300), apex = (w) => Math.abs(w.vy / WHALE.gravity - w.t);
      const jump = (w, f) => { for (let k = 0; k < 30 * 10 && SP.whaleList.includes(w); k++) { if (w.state === 'air' && apex(w) < 0.6) f(); else p.pos.set(t.x, t.y + 400, t.z); p.grace = 1; clear(); G.step(1 / 30); } }; // grace: no crashing into the sea beside it
      hits.length = 0;
      const s4 = G.score, w = SP.spawnWhale(t.x, t.z, 1.2), side = new t.constructor(Math.cos(w.yaw), 0, -Math.sin(w.yaw));
      const landed0 = !!p.landed;
      let skims = 0, nearest = Infinity;
      jump(w, () => { if (skims++) nearest = Math.min(nearest, p.pos.distanceTo(w.pos)); p.landed = null; p.pos.copy(w.pos).addScaledVector(side, WHALE.radius * w.s + 8); }); // nearest: where the last frame left it
      out.whaleWhy = { zone: G.zones.current.name, kind: SP.kind, dead: p.dead, stale: !!G.terrain.stale, sea: G.world.seaLevel, landed: landed0, skims, nearest: +nearest.toFixed(1) };
      out.pass = { passed: w.passed, splashed: w.splashed, gone: !SP.whaleList.includes(w), score: G.score - s4, hits: hits.filter((n) => n === WHALE.dmg).length, downed: out.whaleDead };
      hits.length = 0;
      const w2 = SP.spawnWhale(t.x, t.z, 1.2);
      let off = null;
      jump(w2, () => { p.pos.copy(w2.pos); if (off === null) { G.step(1 / 30); off = p.pos.distanceTo(w2.pos) >= WHALE.radius * w2.s; } });
      out.ram = { hits: hits.filter((n) => n === WHALE.dmg).length, off };
    }
    // Mushroom Forest: giant bounce mushrooms ahead. Touching a cap boings you up, nose lifted, +15 once per mushroom;
    // nothing about them hurts.
    out.tropicShrooms = SP.shroomList.length;
    into('Mushroom Forest');
    for (let k = 0; k < 40 && !SP.shroomList.length; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    out.shrooms = SP.shroomList.length;
    const m = SP.shroomList[0];
    if (m) {
      hits.length = 0;
      const s5 = G.score, top = SP.capTop(m, 0);
      p.pos.set(m.pos.x, top - 1, m.pos.z);
      const y0 = p.pos.y, f0 = p.forward.y;
      clear(); G.step(1 / 30);
      const lifted = SP.liftT > 0;
      step(20, clear);
      out.boing = { lifted, score: G.score - s5, rise: p.pos.y - y0, nose: p.forward.y - f0 };
      m.bumpT = 0;
      p.pos.set(m.pos.x, SP.capTop(m, 0) - 1, m.pos.z);
      clear(); G.step(1 / 30);
      out.boing.again = G.score - s5; // a second bounce is just for fun
      out.boing.hits = hits.length;
    }
    // Autumn Woods: the great windmill. Slipping between its turning sails is +25 once; the sails and tower are solid:
    // one knock, and you're shoved clear.
    const { MILL } = await import('./src/setpieces.js');
    out.shroomMill = !!SP.millInfo;
    window.__smokeMill = true;
    into('Autumn Woods');
    for (let k = 0; k < 40 && !SP.millInfo; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    const mill = SP.millInfo;
    out.mill = !!mill;
    if (mill) {
      const cs = Math.cos(mill.yaw), sn = Math.sin(mill.yaw);
      const put = (lx, ly, lz) => p.pos.set(mill.pos.x + lx * cs + lz * sn, mill.pos.y + ly, mill.pos.z - lx * sn + lz * cs);
      out.millGrounded = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => { const h = G.terrain.surfaceHeight(mill.pos.x + a * MILL.foot, mill.pos.z + b * MILL.foot); return h >= mill.pos.y - 0.01 && h <= mill.pos.y + MILL.base; }); // sunk into the low side, never floating or buried
      hits.length = 0;
      const s6 = G.score;
      // Sails on the diagonals: straight up from the hub is the gap between two of them.
      for (let k = 0; k <= 40; k++) { mill.angle = Math.PI / 4; put(0, mill.H + 26, MILL.hubZ + 20 - k); clear(); G.step(1 / 30); }
      for (let k = 0; k <= 40; k++) { mill.angle = Math.PI / 4; put(0, mill.H + 26, MILL.hubZ - 20 + k); clear(); G.step(1 / 30); } // back through: no second bonus
      out.sails = { threaded: mill.threaded, score: G.score - s6, hits: hits.filter((n) => n === MILL.dmg).length };
      hits.length = 0;
      mill.bumpT = 0;
      mill.prevZ = 3;
      mill.angle = 0; // one sail straight up, its canvas to the right of the arm
      put(MILL.sailW / 2 + 0.7, mill.H + 6 + MILL.sail * 0.4, MILL.hubZ + 1);
      clear(); G.step(1 / 30);
      const L = SP.archLocal(mill, p.pos.clone());
      out.sail = { hits: hits.filter((n) => n === MILL.dmg).length, off: L.z - MILL.hubZ >= MILL.thick + 2.5 * (p.sizeScale || 1) - 0.1 };
    }
    // Canyon Country: a railway trestle over a gorge. Flying under its deck between two bents is +25 once, so is racing
    // close past the engine; the deck, the bents and the train are solid: one knock, and you're shoved clear.
    const { TRESTLE } = await import('./src/setpieces.js');
    out.millTrestle = !!SP.trestleInfo;
    window.__smokeTrestle = true;
    into('Canyon Country');
    for (let k = 0; k < 120 && !SP.trestleInfo; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    const tr = SP.trestleInfo;
    out.trestle = !!tr;
    if (tr) {
      const cs = Math.cos(tr.yaw), sn = Math.sin(tr.yaw);
      const put = (lx, ly, lz) => p.pos.set(tr.pos.x + lx * cs + lz * sn, tr.pos.y + ly, tr.pos.z - lx * sn + lz * cs);
      const gy = (lx, lz = 0) => SP.trestleGround(tr, lx, lz);
      // Its legs reach down into the ground; the gorge drops away under the middle of the deck.
      out.trestleGrounded = tr.bents.length >= 3 && tr.bents.every((b) => gy(b.x) > b.bottom) && gy(0) <= -TRESTLE.deep;
      // Under the deck at its middle (halfway between two bents), from one side to the other and back.
      tr.wait = 1e9; tr.prevZ = null;
      // (Across the gorge's open middle: up to 20 m each side, less where the gorge bends and its side rises closer in.)
      let w = 20;
      while (w > 6 && Math.max(gy(0, -w), gy(0, w)) > -8) w -= 2;
      const floor = Math.max(gy(0, -w), gy(0), gy(0, w)), uy = (floor - 2.6) / 2;
      hits.length = 0;
      const s7 = G.score;
      for (let k = 0; k <= 2 * w; k++) { put(0, uy, w - k); clear(); G.step(1 / 30); }
      for (let k = 0; k <= 2 * w; k++) { put(0, uy, -w + k); clear(); G.step(1 / 30); } // back under: no second bonus
      out.under = { under: tr.under, score: G.score - s7, hits: hits.filter((n) => n === TRESTLE.dmg).length, room: +(uy - floor).toFixed(1), w };
      // Racing the train: out on the deck, 12 m beside the engine.
      hits.length = 0;
      const s8 = G.score;
      for (let k = 0; k < 20; k++) { tr.wait = 0; tr.tx = 0; SP.placeTrain(); put(tr.cars[0].x, 5, TRESTLE.width / 2 + 9.5); clear(); G.step(1 / 30); }
      out.race = { raced: tr.raced, score: G.score - s8, hits: hits.filter((n) => n === TRESTLE.dmg).length, seen: tr.cars[0].group.visible };
      // The deck is solid: one knock, and you're out of it.
      hits.length = 0;
      tr.bumpT = 0; tr.wait = 1e9; SP.placeTrain();
      put(0, -1.5, 0);
      clear(); G.step(1 / 30);
      const L = SP.archLocal(tr, p.pos.clone()), r = 2.5 * (p.sizeScale || 1);
      out.deck = { hits: hits.filter((n) => n === TRESTLE.dmg).length, off: L.y <= -2.6 - r + 0.1 || L.y >= 0.6 + r - 0.1 };
    }
    // Candy Kingdom: a giant gumball machine. Every few seconds its crank turns and a gumball rolls out and away
    // downhill; shooting one pops it for +10, flying into one just splats it (harmless); the machine is solid: one
    // knock, and you're shoved clear.
    const { GUMBALL } = await import('./src/setpieces.js');
    out.trestleGumball = !!SP.gumballInfo;
    window.__smokeGumball = true;
    into('Candy Kingdom');
    for (let k = 0; k < 40 && !SP.gumballInfo; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    const gm = SP.gumballInfo;
    out.gumball = !!gm;
    if (gm) {
      const cs = Math.cos(gm.yaw), sn = Math.sin(gm.yaw);
      const put = (lx, ly, lz) => p.pos.set(gm.pos.x + lx * cs + lz * sn, gm.pos.y + ly, gm.pos.z - lx * sn + lz * cs);
      const above = () => { put(0, 400, 0); p.grace = 1; clear(); };
      out.gumballGrounded = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => { const h = G.terrain.surfaceHeight(gm.pos.x + a * GUMBALL.foot, gm.pos.z + b * GUMBALL.foot); return h >= gm.pos.y - 0.01 && h <= gm.pos.y + GUMBALL.slope + 0.01; }); // sunk into the low side, never floating
      // The crank turns and a gumball pops out of the chute, then rolls along the ground.
      SP.gumballList.slice().forEach(() => SP.popGumball(0));
      gm.wait = 0;
      above();
      for (let k = 0; k < 90 && !SP.gumballList.length; k++) { G.step(1 / 30); above(); }
      const ball = SP.gumballList[0];
      gm.wait = 1e9;
      if (ball) {
        const p0 = ball.pos.clone();
        // Rolling 1 s, then its height over the ground at its lowest in the next 2 s (rolling over a crest or bouncing off a
        // drop it leaves the ground for a moment, on any land roll).
        // The roll snaps it to the ground where it was at the start of the frame, so that's where its height is read.
        const over = (x, z) => { const g = G.terrain.surfaceHeight(x, z), floor = g < G.world.seaLevel ? G.world.seaLevel + GUMBALL.ball * 0.4 : g + GUMBALL.ball; return ball.pos.y - floor; };
        let low = Infinity;
        for (let k = 0; k < 90; k++) { const x0 = ball.pos.x, z0 = ball.pos.z; G.step(1 / 30); above(); if (k >= 30 && SP.gumballList.includes(ball) && Math.abs(over(x0, z0)) < Math.abs(low)) low = over(x0, z0); }
        out.gumRoll = { out: true, moved: +ball.pos.distanceTo(p0).toFixed(1), onGround: +low.toFixed(2), alive: SP.gumballList.includes(ball) };
        // Shot with real bullets placed on it: popped, +10 once.
        const s9 = G.score;
        while (p.bullets.length) p.removeBullet(0);
        p.shootCd = 0; p.fire();
        for (const b of p.bullets) { b.pos.copy(ball.pos); b.vel.set(0, 0, 0); }
        SP.updateGumball(0);
        out.gumShot = { popped: !SP.gumballList.includes(ball), score: G.score - s9 };
        while (p.bullets.length) p.removeBullet(0);
      }
      // Flown into: a harmless splat.
      hits.length = 0;
      const b2 = SP.spawnGumball(gm), s10 = G.score;
      put(0, 0, 60); b2.t = 1; b2.pos.copy(p.pos).setY(Math.max(G.terrain.surfaceHeight(p.pos.x, p.pos.z), G.world.seaLevel) + GUMBALL.ball); // out in the open, off the lip
      p.pos.copy(b2.pos);
      SP.updateGumball(1 / 30);
      out.gumRam = { popped: !SP.gumballList.includes(b2), score: G.score - s10, hits: hits.length };
      // The pedestal is solid: one knock, and you're shoved clear.
      hits.length = 0;
      gm.bumpT = 0;
      put(2, GUMBALL.baseH / 2, 1);
      clear(); G.step(1 / 30);
      const L = SP.archLocal(gm, p.pos.clone());
      out.gumBase = { hits: hits.filter((n) => n === GUMBALL.dmg).length, off: Math.hypot(L.x, L.z) >= GUMBALL.baseR + 2.5 * (p.sizeScale || 1) - 0.1 };
    }
    // Dune Sea: a camel caravan plods across the dunes. Its camels stand on the ground underfoot and walk on; buzzing low
    // past the lead camel is +25 once; the camels are solid: one knock, and you're shoved clear.
    const { CARAVAN } = await import('./src/setpieces.js');
    out.gumCaravan = !!SP.caravanInfo;
    window.__smokeCaravan = true;
    into('Dune Sea');
    for (let k = 0; k < 40 && !SP.caravanInfo; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    const cv = SP.caravanInfo;
    out.caravan = !!cv;
    if (cv) {
      const cs = Math.cos(cv.yaw), sn = Math.sin(cv.yaw), lead = cv.camels[0];
      const put = (c, lx, ly, lz) => { const q = c.group.position; p.pos.set(q.x + lx * cs + lz * sn, q.y + ly, q.z - lx * sn + lz * cs); };
      const above = () => { put(lead, 0, 500, 0); p.grace = 1; clear(); };
      // Every hoof on the sand: on average within 0.6 m of its sole's spot, none far off it even on a rough dune.
      const _h = new p.pos.constructor(), shod = () => {
        const gaps = cv.camels.flatMap((c) => { c.group.updateMatrixWorld(true); return c.hooves.map((hf) => { hf.getWorldPosition(_h); return _h.y - G.terrain.surfaceHeight(_h.x, _h.z) - 0.2 * CARAVAN.scale; }); });
        const mean = gaps.reduce((a, g) => a + Math.abs(g), 0) / gaps.length, worst = Math.max(...gaps.map(Math.abs));
        (out.hoofGaps ||= []).push([+mean.toFixed(2), +worst.toFixed(2), cv.camels.map((c) => c.legs.map((l) => +l.scale.y.toFixed(2)).join('/')).join(' ')]);
        return mean < 0.6 && worst < 2.5;
      };
      cv.s = CARAVAN.spacing * (CARAVAN.camels - 1);
      above(); G.step(1 / 30); above(); // close enough to watch: the legs fit the sand
      out.caravanGrounded = cv.camels.length === CARAVAN.camels && shod();
      const x0 = lead.x, z0 = lead.z;
      for (let k = 0; k < 30; k++) { G.step(1 / 30); above(); }
      out.caravanWalk = { moved: +Math.hypot(lead.x - x0, lead.z - z0).toFixed(2), walking: lead.walking, grounded: shod() };
      // Buzzing the lead camel, 9 m to its side: +25 once.
      hits.length = 0;
      const s11 = G.score;
      for (let k = 0; k < 10; k++) { put(lead, 9, 6, 0); clear(); G.step(1 / 30); }
      out.buzz = { buzzed: cv.buzzed, score: G.score - s11, hits: hits.filter((n) => n === CARAVAN.dmg).length };
      // Into the middle camel: one knock, and you're out of it.
      hits.length = 0;
      cv.bumpT = 0;
      const mid = cv.camels[2];
      put(mid, 0.3, 4 * CARAVAN.scale, 0);
      clear(); G.step(1 / 30);
      const q = mid.group.position, dx = (p.pos.x - q.x) / CARAVAN.scale, dz = (p.pos.z - q.z) / CARAVAN.scale, r = 2.5 * (p.sizeScale || 1) / CARAVAN.scale;
      const lx = dx * cs - dz * sn, ly = (p.pos.y - q.y) / CARAVAN.scale, lz = dx * sn + dz * cs;
      out.camelBump = { hits: hits.filter((n) => n === CARAVAN.dmg).length, off: Math.abs(lx) >= 2.4 + r - 0.05 || ly >= 6.6 + r - 0.05 || lz <= -3.4 - r + 0.05 || lz >= 3.2 + r - 0.05 };
    }
    // Meadowlands: a big red barn, both doors open. Not straight away (a fresh flight is for learning to fly), then one
    // stands on the flattest ground ahead. Flying in one door and out the other is +40 once, with no bump; its walls are
    // solid: one knock, and you're shoved clear; the hens by it scatter when you buzz them, then go back to pecking.
    const { BARN } = await import('./src/setpieces.js');
    out.duneBarn = !!SP.barnInfo;
    window.__smokeBarn = true;
    into('Meadowlands'); step(30);
    out.barnLater = !SP.barnInfo && SP.barnWait > 0;
    SP.barnWait = 0;
    for (let k = 0; k < 40 && !SP.barnInfo; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    const bn = SP.barnInfo;
    out.barn = !!bn;
    if (bn) {
      const cs = Math.cos(bn.yaw), sn = Math.sin(bn.yaw), W = BARN.wid / 2, Lz = BARN.len / 2, r = 2.5 * (p.sizeScale || 1);
      const put = (lx, ly, lz) => { p.pos.set(bn.pos.x + lx * cs + lz * sn, bn.pos.y + ly, bn.pos.z - lx * sn + lz * cs); p.prevPos?.copy(p.pos); };
      // The floor is level with the highest ground under it and the rest sits no more than a gentle slope below.
      out.barnGrounded = [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]].every(([a, c]) => { const x = a * W, z = c * Lz, h = G.terrain.surfaceHeight(bn.pos.x + x * cs + z * sn, bn.pos.z - x * sn + z * cs); return h <= bn.pos.y + 0.01 && h >= bn.pos.y - BARN.slope - 0.01; });
      // Nearly still, no wind, so only where we put the plane counts.
      const v0 = p.speed, w0 = p.wind.clone();
      p.wind.set(0, 0, 0); p.gust.set(0, 0, 0);
      const still = () => { p.speed = 0.001; p.gust.set(0, 0, 0); clear(); };
      hits.length = 0;
      const s12 = G.score;
      for (let k = 0; k <= 50; k++) { put(0, 8, Lz + 20 - k * 2); still(); G.step(1 / 30); }
      out.storm = { stormed: bn.stormed, score: G.score - s12, need: BARN.score, hits: hits.filter((n) => n === BARN.dmg).length };
      for (let k = 0; k <= 50; k++) { put(0, 8, -Lz - 20 + k * 2); still(); G.step(1 / 30); } // and back: no second +40
      out.storm.again = G.score - s12 - out.storm.score;
      // Into the long wall: one knock, and you're out of it.
      hits.length = 0;
      bn.bumpT = 0; bn.prevZ = null;
      put(W, 8, 0); still(); G.step(1 / 30);
      const L = SP.archLocal(bn, p.pos.clone());
      out.barnWall = { hits: hits.filter((n) => n === BARN.dmg).length, off: Math.abs(L.x) <= W - BARN.wall / 2 - r + 0.1 || Math.abs(L.x) >= W + BARN.wall / 2 + r - 0.1, x: +L.x.toFixed(2) };
      // Skimming the planks inside: lifted clear, no knock.
      hits.length = 0;
      bn.bumpT = 0; bn.prevZ = null;
      put(0, 1, 0); still(); G.step(1 / 30);
      const F = SP.archLocal(bn, p.pos.clone());
      out.barnFloor = { hits: hits.filter((n) => n === BARN.dmg).length, y: +F.y.toFixed(2), r };
      // The hens: buzzed low, they scatter; a few seconds later, they peck again.
      const h = bn.hens[0];
      put(h.lx + 5, h.y + 8, h.lz); still(); G.step(1 / 30);
      out.hens = { fled: h.state === 'flee', count: bn.hens.length };
      for (let k = 0; k < 30 * 5; k++) { put(W + 400, 120, 0); still(); G.step(1 / 30); }
      out.hens.pecking = h.state === 'peck';
      p.speed = v0; p.wind.copy(w0);
    }
    // Giant's Garden: a giant's watering can, its rose dripping. Flying under the top handle is +30 once with no bump;
    // the water is harmless (+10 once, a push down); the tin is solid: one knock, and you're shoved clear.
    const { CAN } = await import('./src/setpieces.js');
    out.meadowCan = !!SP.canInfo;
    window.__smokeCan = true;
    into('Giant\'s Garden');
    for (let k = 0; k < 40 && !SP.canInfo; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    const wc = SP.canInfo;
    out.can = !!wc;
    if (wc) {
      const cs = Math.cos(wc.yaw), sn = Math.sin(wc.yaw), r = 2.5 * (p.sizeScale || 1);
      const put = (lx, ly, lz) => { p.pos.set(wc.pos.x + lx * cs + lz * sn, wc.pos.y + ly, wc.pos.z - lx * sn + lz * cs); p.prevPos?.copy(p.pos); };
      // Standing on its low side, sunk no deeper than a gentle slope into the high side.
      out.canGrounded = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => { const x = a * CAN.R, z = b * CAN.R, h = G.terrain.surfaceHeight(wc.pos.x + x * cs + z * sn, wc.pos.z - x * sn + z * cs); return h >= wc.pos.y - 0.01 && h <= wc.pos.y + CAN.slope + 0.01; });
      const v0 = p.speed, w0 = p.wind.clone();
      p.wind.set(0, 0, 0); p.gust.set(0, 0, 0);
      const still = () => { p.speed = 0.001; p.gust.set(0, 0, 0); clear(); };
      hits.length = 0;
      const s13 = G.score;
      for (let k = 0; k <= 40; k++) { put(0, CAN.H + 6, 40 - k * 2); still(); G.step(1 / 30); }
      out.handle = { threaded: wc.threaded, score: G.score - s13, need: CAN.score, hits: hits.filter((n) => n === CAN.dmg).length };
      for (let k = 0; k <= 40; k++) { put(0, CAN.H + 6, -40 + k * 2); still(); G.step(1 / 30); } // and back: no second bonus
      out.handle.again = G.score - s13 - out.handle.score;
      // Through the dripping water: pushed down a little, never knocked.
      hits.length = 0;
      const s14 = G.score;
      let y0 = 0, y1 = 0;
      for (let k = 0; k < 10; k++) { put(wc.sx, (wc.top + wc.foot) / 2 + 2, 0); y0 = p.pos.y; still(); G.step(1 / 30); y1 = p.pos.y; }
      out.water = { splashed: wc.splashed, score: G.score - s14, need: CAN.splash, hits: hits.filter((n) => n === CAN.dmg).length, down: +(y0 - y1).toFixed(2) };
      // Into the drum: one knock, and you're out of it.
      hits.length = 0;
      wc.bumpT = 0; wc.prevZ = null;
      put(0, CAN.H / 2, -(CAN.R - 1)); still(); G.step(1 / 30);
      const L = SP.archLocal(wc, p.pos.clone());
      out.drum = { hits: hits.filter((n) => n === CAN.dmg).length, off: Math.hypot(L.x, L.z) >= CAN.R + 0.9 + r - 0.1 || L.y >= CAN.H + 0.9 + r - 0.1, at: [+L.x.toFixed(1), +L.y.toFixed(1), +L.z.toFixed(1)] };
      p.speed = v0; p.wind.copy(w0);
    }
    // Salt Mirror: a flock of flamingos wading in the shallows. Buzz it low and it takes off (+10 once), flies one loop
    // and lands back on its spot; flying along with its leader is +40 once; the birds never knock you.
    const { FLOCK } = await import('./src/setpieces.js');
    out.gardenFlock = !!SP.flockInfo;
    window.__smokeFlock = true;
    into('Salt Mirror');
    for (let k = 0; k < 40 && !SP.flockInfo; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    const fl = SP.flockInfo;
    out.flock = !!fl;
    if (fl) {
      // Every bird stands on its own spot, in shallow water or on wet salt.
      out.flockWading = fl.birds.length >= FLOCK.birds - 4 && fl.birds.every((b) => { const h = G.terrain.surfaceHeight(b.hx, b.hz) - fl.water; return b.y === b.hy && h >= FLOCK.wade[0] - 0.01 && h <= FLOCK.wade[1] + 0.01; });
      const v0 = p.speed, w0 = p.wind.clone();
      p.wind.set(0, 0, 0); p.gust.set(0, 0, 0);
      const still = () => { p.speed = 0.001; p.gust.set(0, 0, 0); clear(); };
      const at = (x, y, z) => { p.pos.set(x, y, z); p.prevPos?.copy(p.pos); still(); G.step(1 / 30); };
      const away = () => at(fl.mid.x + 600, fl.water + 200, fl.mid.z);
      hits.length = 0;
      const s15 = G.score;
      for (let k = 0; k < 30; k++) away(); // far off, the flock stays put
      out.flight = { calm: fl.state === 'feed' };
      at(fl.mid.x + FLOCK.scare - 15, fl.water + 15, fl.mid.z);
      out.flight.up = fl.state === 'fly';
      out.flight.score = G.score - s15; out.flight.need = FLOCK.startle;
      let alt = 0, n = 0;
      while (fl.state === 'fly' && n++ < 30 * 60) { away(); alt = Math.max(alt, fl.birds[0].y - fl.water); }
      out.flight.alt = +alt.toFixed(1); out.flight.needAlt = FLOCK.alt;
      out.flight.home = fl.state === 'feed' && fl.birds.every((b) => b.x === b.hx && b.z === b.hz && b.y === b.hy);
      for (let k = 0; k < 30 * (FLOCK.rest + 1); k++) away();
      // Up again (no second +10), then fly along with the leader.
      const s16 = G.score;
      at(fl.mid.x + FLOCK.scare - 15, fl.water + 15, fl.mid.z);
      n = 0;
      while (fl.state === 'fly' && !fl.joined && n++ < 30 * 60) { const L = fl.birds[0]; at(L.x + 10, L.y + 10, L.z); }
      out.join = { up: n > 0, joined: fl.joined, score: G.score - s16, need: FLOCK.score };
      // Right into a bird: its feathers fly, you don't get knocked.
      const b = fl.birds[3];
      at(b.x, b.y + FLOCK.size * 1.1, b.z);
      out.join.puff = b.puffT > 0;
      out.join.hits = hits.length;
      p.speed = v0; p.wind.copy(w0);
    }
    // Cloud Kingdom: a giant golden harp on the clouds. Flying through its strings plucks them and never hurts; skimming
    // along them is +40 once ("Glissando!"); the gold frame is solid: one knock, and you're shoved clear.
    const { HARP } = await import('./src/setpieces.js');
    out.saltHarp = !!SP.harpInfo;
    window.__smokeHarp = true;
    into('Cloud Kingdom');
    for (let k = 0; k < 40 && !SP.harpInfo; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    const hp = SP.harpInfo;
    out.harp = !!hp;
    if (hp) {
      const cs = Math.cos(hp.yaw), sn = Math.sin(hp.yaw), r = 2.5 * (p.sizeScale || 1);
      const put = (lx, ly, lz) => { p.pos.set(hp.pos.x + lx * cs + lz * sn, hp.pos.y + ly, hp.pos.z - lx * sn + lz * cs); p.prevPos?.copy(p.pos); };
      // The pedestal stands on its low side and sinks into the high side, no deeper than its footing.
      out.harpGrounded = [[0, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]].every(([a, b]) => { const x = HARP.padX + a * HARP.padW / 2, z = b * HARP.padD / 2, h = G.terrain.surfaceHeight(hp.pos.x + x * cs + z * sn, hp.pos.z - x * sn + z * cs); return h >= hp.pos.y - 0.01 && h <= hp.pos.y + HARP.slope + 0.01; });
      const v0 = p.speed, w0 = p.wind.clone();
      p.wind.set(0, 0, 0); p.gust.set(0, 0, 0);
      const still = () => { p.speed = 0.001; p.gust.set(0, 0, 0); clear(); };
      // Straight through the strings, between two of them: a note or two, no knock, no glissando.
      hits.length = 0;
      const s17 = G.score, mid = HARP.x0 + HARP.dx * 4.5;
      for (let k = 0; k <= 40; k++) { put(mid, 36, 40 - k * 2); still(); G.step(1 / 30); }
      out.strum = { plucked: hp.plucked, gliss: hp.gliss, score: G.score - s17, hits: hits.length };
      for (let k = 0; k < 90; k++) { put(0, 36, 200); still(); G.step(1 / 30); }
      // Along the strings: a glissando, +40 once, still no knock; and again, nothing more.
      const s18 = G.score, p0 = hp.plucked;
      for (let k = 0; k <= 30; k++) { put(HARP.pillarX + 6 + k, 46, 0.5); still(); G.step(1 / 30); }
      out.gliss = { gliss: hp.gliss, plucked: hp.plucked - p0, score: G.score - s18, need: HARP.score, hits: hits.length };
      for (let k = 0; k < 90; k++) { put(0, 36, 200); still(); G.step(1 / 30); }
      for (let k = 0; k <= 30; k++) { put(HARP.pillarX + 6 + k, 46, 0.5); still(); G.step(1 / 30); }
      out.gliss.again = G.score - s18 - out.gliss.score;
      // Into the pillar: one knock, and you're out of it.
      hits.length = 0;
      hp.bumpT = 0;
      put(HARP.pillarX + 1, 40, 0.5); still(); G.step(1 / 30);
      const L = SP.archLocal(hp, p.pos.clone());
      out.pillar = { hits: hits.filter((n) => n === HARP.dmg).length, off: Math.hypot(L.x - HARP.pillarX, L.z) >= 2.6 + r - 0.1, at: [+L.x.toFixed(1), +L.y.toFixed(1), +L.z.toFixed(1)] };
      p.speed = v0; p.wind.copy(w0);
    }
    // Low Orbit: a space station ahead, its wheel turning. Threading the wheel between the spokes is +25, up to three
    // times; the astronaut waves back (+10 once); the hull is solid: one knock, and you're shoved clear.
    const { STATION } = await import('./src/setpieces.js');
    out.cloudStation = !!SP.stationInfo;
    window.__smokeStation = true;
    into('Low Orbit');
    G.zones.asteroids.configure(0, false); // no tumbling rocks in the way of these checks
    for (let k = 0; k < 40 && !SP.stationInfo; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    const sn0 = SP.stationInfo;
    out.station = !!sn0;
    if (sn0) {
      const cs = Math.cos(sn0.yaw), sn = Math.sin(sn0.yaw), r = 2.5 * (p.sizeScale || 1);
      const put = (lx, ly, lz) => { p.pos.set(sn0.pos.x + lx * cs + lz * sn, sn0.pos.y + ly, sn0.pos.z - lx * sn + lz * cs); p.prevPos?.copy(p.pos); };
      const v0 = p.speed, w0 = p.wind.clone();
      p.wind.set(0, 0, 0); p.gust.set(0, 0, 0);
      const still = () => { p.speed = 0.001; p.gust.set(0, 0, 0); clear(); };
      out.stationAhead = Math.abs(sn0.pos.y - p.pos.y) < 40;
      // Through the wheel, midway between two spokes (they turn, so aim each frame): +25, no knock.
      const thread = (rho) => { for (let k = 0; k <= 40; k++) { const a = sn0.spin + Math.PI / 4; put(Math.cos(a) * rho, Math.sin(a) * rho, 40 - k * 2); still(); G.step(1 / 30); } };
      const wait = (n) => { for (let k = 0; k < n; k++) { put(0, STATION.R * 3, 200); still(); G.step(1 / 30); } };
      hits.length = 0;
      const s19 = G.score;
      thread(32);
      out.stThread = { threads: sn0.threads, score: G.score - s19, need: STATION.score, hits: hits.length };
      wait(70); thread(40); wait(70); thread(45); wait(70); thread(38); // only three count (all clear of the astronaut)
      out.stThread.most = sn0.threads; out.stThread.total = G.score - s19; out.stThread.hits2 = hits.length;
      // Past the astronaut: he waves back, +10 once, no knock.
      const s20 = G.score, A = SP.astroAt(G.time, p.pos.clone());
      put(A.x + 6, A.y, A.z + 6); still(); G.step(1 / 30);
      out.stWave = { waved: sn0.waved, score: G.score - s20, need: STATION.waveScore, hits: hits.length };
      // Into a spoke: one knock, and you're shoved clear of it.
      hits.length = 0;
      sn0.bumpT = 0; sn0.prevZ = null;
      const sa = sn0.spin;
      put(Math.cos(sa) * 30, Math.sin(sa) * 30, 0.5); still(); G.step(1 / 30);
      const L = SP.archLocal(sn0, p.pos.clone()), a2 = sn0.spin, along = L.x * Math.cos(a2) + L.y * Math.sin(a2);
      out.stSpoke = { hits: hits.filter((n) => n === STATION.dmg).length, off: Math.hypot(L.x - Math.cos(a2) * along, L.y - Math.sin(a2) * along, L.z) >= STATION.spokeR + r - 0.1 };
      p.speed = v0; p.wind.copy(w0);
    }
    // Neon Grid: a neon gate on two legs, a laser sweeping inside it. A clean run through is +30 once; meeting the laser
    // only zaps you (no bonus, no knock); the tubes are solid: one knock, and you're shoved clear.
    const { NEON } = await import('./src/setpieces.js');
    out.orbitNeon = !!SP.neonInfo;
    window.__smokeNeon = true;
    into('Neon Grid');
    for (let k = 0; k < 40 && !SP.neonInfo; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    const ng = SP.neonInfo;
    out.neon = !!ng;
    if (ng) {
      const cs = Math.cos(ng.yaw), sn = Math.sin(ng.yaw), r = 2.5 * (p.sizeScale || 1);
      const put = (lx, ly, lz) => { p.pos.set(ng.pos.x + lx * cs + lz * sn, ng.pos.y + ly, ng.pos.z - lx * sn + lz * cs); p.prevPos?.copy(p.pos); };
      const ground = (lx, lz) => G.terrain.surfaceHeight(ng.pos.x + lx * cs + lz * sn, ng.pos.z - lx * sn + lz * cs);
      // The base clears the grid all along; each leg reaches down to it.
      out.neonGrounded = [-6, -3, 0, 3, 6].every((i) => ground(i * NEON.W / 6, 0) <= ng.pos.y - NEON.lift + 0.01)
        && ng.legs.every((gy, k) => gy <= ground((k ? 1 : -1) * NEON.W, 0) - ng.pos.y + 0.01);
      // Each palm tree stands where it's solid (±palm out), its trunk's foot on the grid.
      out.neonPalms = ng.crowns.map((c, k) => {
        const tree = c.parent; let low = Infinity; // the trunk is merged in the tree's own frame
        for (const m of tree.children) if (m.isMesh) { m.geometry.computeBoundingBox(); low = Math.min(low, m.position.y + m.geometry.boundingBox.min.y); }
        return { x: +tree.position.x.toFixed(1), want: (k ? 1 : -1) * NEON.palm, foot: +(tree.position.y + low - ng.palmY[k]).toFixed(1) };
      });
      const v0 = p.speed, w0 = p.wind.clone();
      p.wind.set(0, 0, 0); p.gust.set(0, 0, 0);
      const still = () => { p.speed = 0.001; p.gust.set(0, 0, 0); clear(); };
      const run = (ly) => { for (let k = 0; k <= 40; k++) { ng.lt = 0; put(0, ly, 41 - k * 2); still(); G.step(1 / 30); } };
      const away = () => { for (let k = 0; k < 60; k++) { put(0, NEON.H * 3, 300); still(); G.step(1 / 30); } };
      // Laser held low: through at its height, zapped (no bonus, no knock); then high above it, a clean run (+30).
      hits.length = 0;
      const s21 = G.score;
      run(SP.neonLaserY(0));
      out.zap = { zaps: ng.zaps, clean: ng.clean, score: G.score - s21, hits: hits.length };
      away(); run(40);
      out.cleanRun = { clean: ng.clean, zaps: ng.zaps, score: G.score - s21, need: NEON.score, hits: hits.length };
      away(); run(40);
      out.cleanRun.again = G.score - s21 - out.cleanRun.score;
      // Into the left tube: one knock, and you're shoved clear of it.
      hits.length = 0;
      ng.bumpT = 0; ng.prevZ = null;
      put(-NEON.W / 2, NEON.H / 2, 0.5); still(); G.step(1 / 30);
      const L = SP.archLocal(ng, p.pos.clone()), len = Math.hypot(NEON.W, NEON.H);
      const along = ((L.x + NEON.W) * NEON.W + L.y * NEON.H) / (len * len);
      out.tube = { hits: hits.filter((n) => n === NEON.dmg).length, off: Math.hypot(L.x - (-NEON.W + NEON.W * along), L.y - NEON.H * along, L.z) >= NEON.tube + r - 0.1 };
      p.speed = v0; p.wind.copy(w0);
    }
    // Stratosphere: a research balloon ahead, its rigging at about your height. Through the rigging clear of the lines
    // is +30 once (and the camera snaps you on the way, +10 once); brushing a line twangs it (no knock, no bonus); the
    // envelope bounces you off harmlessly; the gondola is solid: one knock, and you're shoved clear.
    const { BALLOON } = await import('./src/setpieces.js');
    out.neonBalloon = !!SP.balloonInfo;
    window.__smokeBalloon = true;
    into('Stratosphere');
    for (let k = 0; k < 40 && !SP.balloonInfo; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    const bl = SP.balloonInfo;
    out.balloon = !!bl;
    if (bl) {
      const cs = Math.cos(bl.yaw), sn = Math.sin(bl.yaw), r = 2.5 * (p.sizeScale || 1);
      const put = (lx, ly, lz) => { p.pos.set(bl.pos.x + lx * cs + lz * sn, bl.pos.y + ly, bl.pos.z - lx * sn + lz * cs); p.prevPos?.copy(p.pos); };
      out.balloonAhead = Math.abs(bl.baseY + (BALLOON.gondola[1] + BALLOON.spreadY) / 2 - p.pos.y) < 40 || bl.baseY === G.world.seaLevel + 470;
      const v0 = p.speed, w0 = p.wind.clone();
      p.wind.set(0, 0, 0); p.gust.set(0, 0, 0);
      const still = () => { p.speed = 0.001; p.gust.set(0, 0, 0); clear(); };
      const run = (lx, ly) => { for (let k = 0; k <= 40; k++) { put(lx, ly, 41 - k * 2); still(); G.step(1 / 30); } };
      const away = () => { for (let k = 0; k < 60; k++) { put(0, 300, 300); still(); G.step(1 / 30); } };
      // Low along the rigging's edge, by a line: it twangs, no knock and no bonus.
      hits.length = 0;
      const s22 = G.score;
      run(-10.5, 20);
      out.blTwang = { twangs: bl.twangs, through: bl.through, hits: hits.length };
      // Through the middle: +30 once, and the camera snaps you (+10 once).
      away(); run(0, 16);
      out.blRig = { through: bl.through, snapped: bl.snapped, score: G.score - s22, need: BALLOON.score + BALLOON.snapScore, hits: hits.length };
      away(); run(0, 16);
      out.blRig.again = G.score - s22 - out.blRig.score;
      // Into the envelope's side: a boing, pushed out, no knock.
      hits.length = 0; bl.boingT = 0; bl.kickT = 0;
      const b0 = bl.boings, ey = 135;
      put(0, ey, SP.balloonR(ey) - 1); still(); G.step(1 / 30);
      const Le = SP.archLocal(bl, p.pos.clone());
      out.blBoing = { boings: bl.boings - b0, hits: hits.length, out: Math.hypot(Le.x, Le.z) >= SP.balloonR(Le.y) + r - 0.1 };
      // Into the gondola's side, under its solar wing: one knock, and you're shoved clear of it.
      hits.length = 0; bl.bumpT = 0; bl.prevZ = null; bl.prevX = null;
      put(-(BALLOON.gondola[0] + 0.5), -3, 0); still(); G.step(1 / 30);
      const Lg = SP.archLocal(bl, p.pos.clone());
      out.blGondola = { hits: hits.filter((n) => n === BALLOON.dmg).length, off: Math.abs(Lg.x) >= BALLOON.gondola[0] + r - 0.1 };
      p.speed = v0; p.wind.copy(w0);
    }
    // Gas Giant: a sky jellyfish ahead, its bell a little above you. In under the bell between the tentacles and out
    // the other side with no sting is +30 once; a sting on the way spoils that pass; a tentacle stings a little; the
    // bell bounces you off harmlessly; booping a baby jelly is +5 once.
    const { JELLY } = await import('./src/setpieces.js');
    out.balloonJelly = !!SP.jellyInfo;
    window.__smokeJelly = true;
    into('Gas Giant');
    // (The bell is placed a little above where you are when it appears: measured then, not after the plane flew on.)
    const pj = SP.placeJelly;
    let jellyY0 = null;
    SP.placeJelly = function (...args) { const y = p.pos.y, r = pj.apply(this, args); if (this.jellyInfo && jellyY0 === null) jellyY0 = y; return r; };
    for (let k = 0; k < 40 && !SP.jellyInfo; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    SP.placeJelly = pj;
    const jl = SP.jellyInfo;
    out.jelly = !!jl;
    if (jl) {
      const r = 2.5 * (p.sizeScale || 1);
      out.jellyAhead = jellyY0 !== null && Math.abs(jl.baseY - jellyY0 - 22) <= 20;
      out.jellyDy = jellyY0 === null ? null : +(jl.baseY - jellyY0).toFixed(1);
      const put = (lx, ly, lz) => { const cs = Math.cos(jl.yaw), sn = Math.sin(jl.yaw); p.pos.set(jl.pos.x + lx * cs + lz * sn, jl.pos.y + ly, jl.pos.z - lx * sn + lz * cs); p.prevPos?.copy(p.pos); };
      const pol = (th, rho, y) => put(Math.cos(th) * rho, y, Math.sin(th) * rho);
      const v0 = p.speed, w0 = p.wind.clone();
      p.wind.set(0, 0, 0); p.gust.set(0, 0, 0);
      const still = () => { p.speed = 0.001; p.gust.set(0, 0, 0); clear(); };
      const at = (fn) => { fn(); still(); G.step(1 / 30); };
      const away = () => { for (let k = 0; k < 60; k++) at(() => put(0, 300, 300)); };
      // In along the gap between two tentacles, round under the bell, out along another gap.
      const gap = 0.13 + Math.PI / JELLY.tent, y = -8;
      const pass = (mid) => {
        for (let k = 0; k <= 20; k++) at(() => pol(gap, 52 - k * 1.85, y));
        for (let k = 0; k <= 15; k++) { at(() => pol(gap + (4 * Math.PI / JELLY.tent) * k / 15, 15, y)); if (mid && k === 7) mid(); }
        for (let k = 0; k <= 20; k++) at(() => pol(gap + 4 * Math.PI / JELLY.tent, 15 + k * 1.85, y));
      };
      const s0 = G.score;
      // Brushing an arm on the way: one small sting, and no bonus that pass.
      hits.length = 0;
      pass(() => at(() => { const v = SP.jellyArmJoint(jl, 0, 3, p.pos.clone()); put(v.x, v.y, v.z); }));
      out.jlStung = { through: jl.through, score: G.score - s0, stings: hits.filter((n) => n === JELLY.sting).length, hits: hits.length };
      // A clean pass: +30 once, no sting.
      away(); hits.length = 0; jl.stingT = 0; jl.stungAt = -9;
      pass();
      out.jlThrough = { through: jl.through, score: G.score - s0, need: JELLY.score, hits: hits.length };
      away(); pass();
      out.jlThrough.again = G.score - s0 - out.jlThrough.score;
      // Right onto a tentacle: a small sting.
      away(); hits.length = 0; jl.stingT = 0;
      at(() => { const v = SP.jellyJoint(jl, 3, 6, p.pos.clone()); put(v.x, v.y, v.z); });
      out.jlTentacle = hits.filter((n) => n === JELLY.sting).length;
      // Onto the bell's top: a boing and a bounce up, no knock.
      away(); hits.length = 0; jl.boingT = 0; jl.kickT = 0;
      const b0 = jl.boings;
      at(() => put(0, JELLY.H * jl.sy - 1, 0));
      const Lb = SP.archLocal(jl, p.pos.clone());
      out.jlBell = { boings: jl.boings - b0, hits: hits.length, up: Lb.y >= JELLY.H * jl.sy + r - 0.3 };
      // Into a baby jelly: +5, once.
      away(); jl.kickT = 0;
      const s1 = G.score;
      at(() => { const v = SP.jellyBaby(jl, 0, p.pos.clone()); put(v.x, v.y, v.z); });
      at(() => { const v = SP.jellyBaby(jl, 0, p.pos.clone()); put(v.x, v.y, v.z); });
      out.jlBaby = { score: G.score - s1, need: JELLY.boop, boops: jl.boops };
      p.speed = v0; p.wind.copy(w0);
    }
    // Sunken Reef: a giant broken galleon on the seabed ahead (built WRECK.scale times smaller than it shows: the checks
    // below are in its own units). Through the gap between its halves, no knock, is +30 once; the hull, the mast and the
    // octopus living on it are solid (one knock, shoved clear; the octopus flushes); a coin floating up from the chest is +3.
    const { WRECK } = await import('./src/setpieces.js');
    out.jellyWreck = !!SP.wreckInfo;
    window.__smokeWreck = true;
    into('Sunken Reef');
    for (let k = 0; k < 40 && !SP.wreckInfo; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    const wr = SP.wreckInfo;
    out.wreck = !!wr;
    if (wr) {
      const S = WRECK.scale, r = 2.5 * (p.sizeScale || 1) / S, gd = G.terrain.surfaceHeight(wr.pos.x, wr.pos.z) - wr.pos.y;
      out.wrGround = gd > -WRECK.slope && gd < 6 && wr.pos.y + (WRECK.H + WRECK.mast) * S < G.world.seaLevel;
      const put = (lx, ly, lz) => { const cs = Math.cos(wr.yaw), sn = Math.sin(wr.yaw); lx *= S; ly *= S; lz *= S; p.pos.set(wr.pos.x + lx * cs + lz * sn, wr.pos.y + ly, wr.pos.z - lx * sn + lz * cs); p.prevPos?.copy(p.pos); };
      const v0 = p.speed, w0 = p.wind.clone();
      p.wind.set(0, 0, 0); p.gust.set(0, 0, 0);
      const still = () => { p.speed = 0.001; p.gust.set(0, 0, 0); clear(); };
      const at = (lx, ly, lz) => { put(lx, ly, lz); still(); G.step(1 / 30); };
      const away = () => { for (let k = 0; k < 60; k++) at(0, 300 / S, 300 / S); };
      const run = () => { for (let k = 0; k <= 50; k++) at(50 - k * 2, 10, -7); };
      wr.lidT = -1e9; // the chest stays shut for the passes, and no coin is up
      wr.coins.forEach((c) => { c.group.visible = false; });
      hits.length = 0;
      const s0 = G.score;
      run();
      out.wrThrough = { through: wr.through, score: G.score - s0, need: WRECK.score, hits: hits.length };
      away(); run();
      out.wrThrough.again = G.score - s0 - out.wrThrough.score;
      // Into the bow half's side: one knock, shoved clear of the planks.
      away(); hits.length = 0; wr.bumpT = 0;
      at(WRECK.W - 1, 8, -30);
      const Lh = SP.archLocal(wr, p.pos.clone()).divideScalar(S);
      out.wrHull = { hits: hits.filter((n) => n === WRECK.dmg).length, off: Math.abs(Lh.x) >= SP.wreckHalfW(SP.wreckSt(wr.halves[0], -30), 8) + r - 0.05 };
      // Into the mainmast: one knock.
      away(); hits.length = 0; wr.bumpT = 0;
      at(Math.sin(WRECK.tilt) * 20, WRECK.H - 1.5 + Math.cos(WRECK.tilt) * 20, wr.mz);
      out.wrMast = hits.filter((n) => n === WRECK.dmg).length;
      // Into the octopus's head: one knock, and it flushes dark.
      away(); hits.length = 0; wr.bumpT = 0; wr.octo.flush = 0;
      at(wr.octo.head.c.x - 3, wr.octo.head.c.y, wr.octo.head.c.z);
      out.wrOcto = { hits: hits.filter((n) => n === WRECK.dmg).length, flush: +wr.octo.flush.toFixed(2) };
      // The chest opens: catch the first coin as it floats up, +3.
      away(); SP.wreckOpen(wr);
      for (let k = 0; k < 10; k++) at(0, 300 / S, 300 / S);
      wr.coins.slice(1).forEach((c) => { c.group.visible = false; }); // just the first coin: the next one rises close behind it
      const s1 = G.score, c0 = wr.caught, cv = SP.wreckCoin(wr, wr.coins[0], p.pos.clone());
      at(cv.x, cv.y, cv.z);
      out.wrCoin = { score: G.score - s1, need: WRECK.coinScore, caught: wr.caught - c0 };
      p.speed = v0; p.wind.copy(w0);
    }
    // Alien World: a giant flying saucer hangs over a crop circle, its tractor beam reaching the ground. Its belly clears
    // the ground; the beam lifts you, and staying in it a moment is +25 once; the hull, the dome and the antenna are
    // solid (one knock, shoved clear); knocking a rising cow out of the beam is +5, once per cow. It drifts round the
    // field; its scout saucers fly round it, and zapping one (twice) is +10, once per scout.
    const { SAUCER } = await import('./src/setpieces.js');
    out.wreckSaucer = !!SP.saucerInfo;
    window.__smokeSaucer = true;
    into('Alien World');
    for (let k = 0; k < 40 && !SP.saucerInfo; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    const sc = SP.saucerInfo;
    out.saucer = !!sc;
    if (sc) {
      const r = 2.5 * (p.sizeScale || 1);
      out.scGround = sc.pos.y - SAUCER.belly - G.terrain.surfaceHeight(sc.cx, sc.cz) >= SAUCER.hover - 5; // over the crop circle's middle
      const put = (lx, ly, lz) => { const cs = Math.cos(sc.yaw), sn = Math.sin(sc.yaw); p.pos.set(sc.pos.x + lx * cs + lz * sn, sc.pos.y + ly, sc.pos.z - lx * sn + lz * cs); p.prevPos?.copy(p.pos); };
      const v0 = p.speed, w0 = p.wind.clone();
      p.wind.set(0, 0, 0); p.gust.set(0, 0, 0);
      const still = () => { p.speed = 0.001; p.gust.set(0, 0, 0); clear(); };
      const at = (lx, ly, lz) => { put(lx, ly, lz); still(); G.step(1 / 30); };
      const away = () => { for (let k = 0; k < 60; k++) at(0, 300, 300); };
      sc.liftT = 1e9; // no cow floats up while the beam is checked
      for (const c of sc.cows) c.state = 'graze';
      // Halfway down the beam, for 1.5 s: lifted, and +25 once.
      const mid = () => (sc.gc - sc.pos.y - SAUCER.belly) / 2;
      away(); hits.length = 0;
      const s0 = G.score;
      let lift = 0;
      for (let k = 0; k < 45; k++) { put(4, mid(), 0); still(); const y0 = p.pos.y, l0 = sc.lifted; G.step(1 / 30); lift = Math.max(lift, sc.lifted - l0); }
      out.scBeam = { beamed: sc.beamed, score: G.score - s0, need: SAUCER.beamScore, lift: +(lift * 30).toFixed(1), hits: hits.length };
      away();
      for (let k = 0; k < 45; k++) at(4, mid(), 0);
      out.scBeam.again = G.score - s0 - out.scBeam.score;
      // Into the hull's belly: one knock, shoved clear.
      away(); hits.length = 0; sc.bumpT = 0;
      at(40, -6, 0);
      const Lh = SP.archLocal(sc, p.pos.clone());
      out.scHull = { hits: hits.filter((n) => n === SAUCER.dmg).length, off: Lh.y <= -7.5 - r + 0.05 };
      // Into the glass dome: one knock.
      away(); hits.length = 0; sc.bumpT = 0;
      at(0, 30, 10);
      out.scDome = hits.filter((n) => n === SAUCER.dmg).length;
      // A cow floating up the beam: knock it free, +5; the same cow again is no more.
      away();
      const cow = sc.cows[0];
      Object.assign(cow, { state: 'rise', t: SAUCER.rise * 0.45, x0: cow.x, y0: cow.y, z0: cow.z });
      at(0, 300, 300);
      const s1 = G.score, cv = SP.saucerCowAt(sc, cow, p.pos.clone());
      at(cv.x, cv.y - (sc.pos.y - sc.gc), cv.z);
      out.scCow = { score: G.score - s1, need: SAUCER.cowScore, saved: sc.saved, state: cow.state, angry: sc.angryT > 0 };
      Object.assign(cow, { state: 'rise', t: SAUCER.rise * 0.45, x0: cow.x, y0: cow.y, z0: cow.z });
      at(0, 300, 300);
      const s2 = G.score, cv2 = SP.saucerCowAt(sc, cow, p.pos.clone());
      at(cv2.x, cv2.y - (sc.pos.y - sc.gc), cv2.z);
      out.scCow.again = G.score - s2;
      // It drifts: the hull's off the crop circle's middle, and no further out than its drift.
      const dr = Math.hypot(sc.pos.x - sc.cx, sc.pos.z - sc.cz);
      out.scDrift = dr > 1 && dr <= SAUCER.drift + 0.5;
      // A scout saucer: two hits zap it, +10; zapped again once it's back, no more.
      away();
      const zapScout = () => {
        const sct = sc.scouts.find((q) => q.mode === 'orbit' || q.mode === 'swoop');
        if (!sct) return null;
        const s3 = G.score;
        for (let n = 0; n < SAUCER.scoutHp; n++) { while (p.bullets.length) p.removeBullet(0); p.fire(); for (const b of p.bullets) { b.pos.copy(sct.pos); b.vel.set(0, 0, 0); } SP.updateScouts(1 / 30, 300); }
        return { sct, score: G.score - s3 };
      };
      const z1 = zapScout();
      out.scScout = z1 && { n: sc.scouts.length, mode: z1.sct.mode, score: z1.score, need: SAUCER.scoutScore };
      if (z1) {
        for (let k = 0; k < 30 * (SAUCER.scoutBack + 6) && z1.sct.mode !== 'orbit'; k++) SP.updateScouts(1 / 30, 300);
        out.scScout.back = z1.sct.mode;
        const s4 = G.score;
        for (let n = 0; n < SAUCER.scoutHp; n++) { while (p.bullets.length) p.removeBullet(0); p.fire(); for (const b of p.bullets) { b.pos.copy(z1.sct.pos); b.vel.set(0, 0, 0); } SP.updateScouts(1 / 30, 300); }
        out.scScout.again = G.score - s4;
        out.scScout.again2 = z1.sct.mode;
      }
      while (p.bullets.length) p.removeBullet(0);
      p.speed = v0; p.wind.copy(w0);
    }
    // Blockland: a giant block roller coaster stands over the blocky ground on block towers. Its train runs the whole
    // ride by itself (out of the station, up the lift hill, a beat at the top, down the drop, round the loop, braking back
    // in); flying through the loop is +20 once, and through it with the train in it +30 more, once; the track, its
    // supports, the station and the carts are solid: one knock, shoved clear.
    const { COASTER } = await import('./src/setpieces.js');
    const V = p.pos.constructor;
    out.wreckCoaster = !!SP.coasterInfo;
    window.__smokeCoaster = true;
    into('Blockland');
    for (let k = 0; k < 40 && !SP.coasterInfo; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    const co = SP.coasterInfo;
    out.coaster = !!co;
    if (co) {
      const K = SP.coasterPath(), r = 2.5 * (p.sizeScale || 1), cs = Math.cos(co.yaw), sn = Math.sin(co.yaw);
      const world = (v) => new V(co.pos.x + v.x * cs + v.z * sn, co.pos.y + v.y, co.pos.z - v.x * sn + v.z * cs);
      // The track clears the ground all the way round (and stands on towers wherever it's up off it).
      let low = Infinity;
      for (let i = 0; i < K.n; i += 4) { const w = world(K.P[i]); low = Math.min(low, w.y - G.terrain.surfaceHeight(w.x, w.z)); }
      out.coGround = { low: +low.toFixed(1), need: COASTER.rise, cols: co.cols.length };
      // One lap with nobody about: every stage in order, back to the station, fast down the drop and over the loop.
      const saved = { s: co.s, v: co.v, phase: co.phase, t: co.t, laps: co.laps };
      Object.assign(co, { s: K.sStation, v: 0, phase: 'dwell', t: 0.1, laps: 0 });
      const ph = [], len = COASTER.cars * (COASTER.carLen + COASTER.carGap);
      let vmax = 0, vtop = 0, raised = false;
      for (let k = 0; k < 30 * 120 && co.laps < 1; k++) {
        SP.coasterRun(1 / 30);
        if (ph.at(-1) !== co.phase) ph.push(co.phase);
        vmax = Math.max(vmax, co.v);
        const q = SP.coasterAt(co.s - len / 2, new V());
        if (q.y > K.loopY + COASTER.loopR - 2 && Math.abs(q.z - K.loopZ) < 4) vtop = co.v;
        if (co.phase === 'ride' && co.s > K.sCrest + 20 && co.s < K.sLoop0 && !raised) { for (let n = 0; n < 20; n++) SP.poseCoaster(1 / 30, 100); raised = co.carts.every((c) => c.riders.every((rd) => rd.arms.every((a) => a.rotation.x < -2.5))); }
      }
      out.coLap = { phases: ph.join(' '), laps: co.laps, vmax: +vmax.toFixed(1), vtop: +vtop.toFixed(1), raised, home: co.phase === 'dwell' && Math.abs(co.s - K.sStation) < 0.5 };
      Object.assign(co, saved);
      const put = (L) => { p.pos.copy(world(L)); p.prevPos?.copy(p.pos); };
      const v0 = p.speed, w0 = p.wind.clone();
      p.wind.set(0, 0, 0); p.gust.set(0, 0, 0);
      const still = () => { p.speed = 0.001; p.gust.set(0, 0, 0); clear(); };
      const at = (L) => { put(L); still(); G.step(1 / 30); };
      const away = () => { for (let k = 0; k < 4; k++) at(new V(COASTER.mid[0], 300, COASTER.mid[1])); };
      // Straight through the loop with the train in the station: +20, no knock. Through it with the train in the loop: +30. Again: nothing.
      const pass = () => { at(new V(7, K.loopY, K.loopZ)); at(new V(-7, K.loopY, K.loopZ)); };
      Object.assign(co, { s: K.sStation, v: 0, phase: 'dwell', t: 1e9 });
      away(); hits.length = 0;
      let s0 = G.score;
      for (let x = -60; x <= 60; x += 2) at(new V(x, K.loopY, K.loopZ)); // straight through its middle: nothing in the way
      out.coLoop = { score: G.score - s0, need: COASTER.loopScore, hits: hits.length };
      Object.assign(co, { s: K.sLoop0 + 40, v: 15, phase: 'ride' });
      s0 = G.score;
      pass();
      out.coLoop.buddy = G.score - s0; out.coLoop.needBuddy = COASTER.buddyScore; out.coLoop.hits2 = hits.length;
      s0 = G.score;
      pass(); pass();
      out.coLoop.again = G.score - s0;
      // Knocks: into the track, a support tower, the station platform and the front cart. One each, shoved clear.
      Object.assign(co, { s: K.sStation, v: 0, phase: 'dwell', t: 1e9 });
      const knock = (L, clear0) => {
        away(); hits.length = 0; co.bumpT = 0;
        at(L);
        const now = SP.archLocal(co, new V());
        return { hits: hits.filter((n) => n === COASTER.dmg).length, off: clear0(now) };
      };
      const ti = Math.floor((K.sBrake - 60) / K.ds), tp = K.P[ti].clone();
      out.coTrack = knock(tp, (L) => L.distanceTo(tp) >= COASTER.hit + r - 0.6);
      const col = co.cols.find((c) => c.support && c.y1 - c.y0 > 12);
      out.coCol = col ? knock(new V(col.x + 0.5, (col.y0 + col.y1) / 2, col.z), (L) => Math.abs(L.x - col.x) >= col.hw + r - 0.05 || Math.abs(L.z - col.z) >= col.hw + r - 0.05) : null;
      const st = co.boxes[0];
      out.coStation = knock(new V((st.x0 + st.x1) / 2, st.y1 - 1, (st.z0 + st.z1) / 2), (L) => L.y >= st.y1 + r - 0.05);
      Object.assign(co, { s: K.sBrake - 30, phase: 'crest', v: 0, t: 1e9 }); // held still on the track
      SP.poseCoaster(1 / 30, 100);
      const cart = co.carts[0].group.position.clone();
      out.coCart = knock(cart.clone().add(new V(0.4, 0.3, 0)), (L) => L.distanceTo(cart) >= COASTER.cartR + r - 0.6);
      Object.assign(co, saved);
      out.coParts = { carts: co.carts.length, riders: co.carts.reduce((n, c) => n + c.riders.length, 0), queue: co.queue.length, chain: co.chain.count };
      p.speed = v0; p.wind.copy(w0);
    }
    // Sky Islands: the Sky Gondola. A hub island with a town and a clock tower, three bobbing satellites tied to it by
    // sagging cables, two cable cars to a span running nonstop between their stations (swinging as they go, the bell
    // ringing when one docks at the hub), and a wide waterfall off the hub's rim. Under a span is +15 once, +30 with a
    // car near (the better counts), all three +25 more; through the waterfall +30 once; the islands, the buildings and
    // the cars are solid (one knock, shoved clear), the cables only twang.
    const { GONDOLA } = await import('./src/setpieces.js');
    out.wreckGondola = !!SP.gondolaInfo;
    window.__smokeGondola = true;
    into('Sky Islands');
    for (let k = 0; k < 40 && !SP.gondolaInfo; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    const gn = SP.gondolaInfo;
    out.gondola = !!gn;
    if (gn) {
      const r = 2.5 * (p.sizeScale || 1), cs = Math.cos(gn.yaw), sn = Math.sin(gn.yaw);
      const world = (v) => new V(gn.pos.x + v.x * cs + v.z * sn, gn.pos.y + v.y, gn.pos.z - v.x * sn + v.z * cs);
      // High over the void: nothing under the hub's rock for well over its depth.
      out.gnAir = { clear: +(gn.pos.y - GONDOLA.hubDepth - G.terrain.surfaceHeight(gn.pos.x, gn.pos.z)).toFixed(1), need: 60 };
      // Two minutes with nobody about: every car runs the whole way along its span and back, swinging, docking.
      const up = () => { p.pos.copy(world(new V(0, 300, 0))); };
      const umin = gn.cars.map(() => 9), umax = gn.cars.map(() => -9), d0 = gn.docks;
      let th = 0;
      for (let k = 0; k < 30 * 120; k++) {
        up(); SP.updateGondola(1 / 30);
        gn.cars.forEach((c, n) => { umin[n] = Math.min(umin[n], c.u); umax[n] = Math.max(umax[n], c.u); th = Math.max(th, Math.abs(c.th)); });
      }
      out.gnRun = { ends: gn.cars.every((c, n) => umin[n] === 0 && umax[n] === 1), swing: +th.toFixed(3), max: GONDOLA.swingMax, docks: gn.docks - d0 };
      const put = (L) => { p.pos.copy(world(L)); p.prevPos?.copy(p.pos); };
      const v0 = p.speed, w0 = p.wind.clone();
      p.wind.set(0, 0, 0); p.gust.set(0, 0, 0);
      const still = () => { p.speed = 0.001; p.gust.set(0, 0, 0); clear(); };
      const at = (L) => { put(L); still(); G.step(1 / 30); };
      const away = () => { for (let k = 0; k < 4; k++) at(new V(0, 300, 0)); };
      // Hold every car still where it is at time w (and work out where that puts them).
      const when = (w) => { gn.wt = w; SP.gondolaFrame(gn); for (const c of gn.cars) SP.gondolaCar(gn, c); };
      const mid = (s) => { const lo = (GONDOLA.hubR + GONDOLA.clear - GONDOLA.station) / s.len, hi = (s.D - s.r - GONDOLA.clear - GONDOLA.station) / s.len; return (lo + hi) / 2; };
      const under = (s, u) => { // across the span, 20 m under its cables
        const L = new V(s.hx + (s.sx - s.hx) * u, SP.gondolaY(s, u) - 20, s.hz + (s.sz - s.hz) * u);
        at(L.clone().add(new V(s.nx * 8, 0, s.nz * 8))); at(L.clone().add(new V(-s.nx * 8, 0, -s.nz * 8)));
      };
      const carsNear = (s, u, d) => gn.cars.some((c) => c.k === s.k && Math.abs(c.u - u) * s.len < d);
      away(); hits.length = 0;
      let s0 = G.score;
      const lone = [], buddy = [];
      for (const s of gn.spans) { // no car near: +15 each (and +25 for all three)
        const u = mid(s);
        for (let w = 0; w < 300 && (when(w), carsNear(s, u, 40)); w += 0.5);
        under(s, u); lone.push(G.score - s0); s0 = G.score;
      }
      const hits1 = hits.length;
      for (const s of gn.spans) { // a car right overhead: +15 more (30 in all) each
        const u = mid(s);
        for (let w = 0; w < 300 && (when(w), !carsNear(s, u, 8)); w += 0.1);
        under(s, u); buddy.push(G.score - s0); s0 = G.score;
      }
      for (const s of gn.spans) under(s, mid(s));
      out.gnUnder = { lone, buddy, again: G.score - s0, hits: hits1, hits2: hits.length, need: [GONDOLA.underScore, GONDOLA.underScore, GONDOLA.underScore + GONDOLA.tourScore], needBuddy: GONDOLA.waveScore - GONDOLA.underScore };
      s0 = G.score;
      // Through the waterfall, its top part: +30, no knock; again: nothing.
      const fallAt = (d, side) => { const fa = GONDOLA.fall, zz = SP.gondolaFallZ(d) + side; return new V(gn.fall.position.x + zz * Math.sin(fa), gn.hubY + gn.fall.position.y - d * GONDOLA.fallH, gn.fall.position.z + zz * Math.cos(fa)); };
      away(); hits.length = 0;
      const sh0 = gn.showers;
      at(fallAt(0.3, 6)); at(fallAt(0.3, -6));
      out.gnShower = { score: G.score - s0, need: GONDOLA.showerScore, hits: hits.length };
      s0 = G.score;
      at(fallAt(0.3, 6)); at(fallAt(0.3, -6));
      out.gnShower.again = G.score - s0; out.gnShower.splashes = gn.showers - sh0; // a splash every time through
      // The cables only twang: no knock.
      {
        const s = gn.spans[2], c = gn.cars[4], P = 2 * (s.len / GONDOLA.speed + GONDOLA.dwell);
        when(((-c.ph % P) + P) % P + 1); // its cars in their stations
        away(); hits.length = 0;
        const tw = gn.twangs, u = 0.5;
        at(new V(s.hx + (s.sx - s.hx) * u + s.nx * GONDOLA.line, SP.gondolaY(s, u), s.hz + (s.sz - s.hz) * u + s.nz * GONDOLA.line));
        out.gnCable = { hits: hits.length, twangs: gn.twangs - tw };
      }
      // Knocks: the hub's rock underside, its deck, the clock tower, a satellite's station and a car. One each, shoved clear.
      const knock = (L, ok) => {
        away(); hits.length = 0; gn.bumpT = 0;
        at(L);
        return { hits: hits.filter((n) => n === GONDOLA.dmg).length, off: ok(SP.archLocal(gn, new V())) };
      };
      out.gnRock = knock(new V(0, gn.hubY - 30, 10), (L) => Math.hypot(L.x, L.z) > 20);
      out.gnDeck = knock(new V(20, gn.hubY + 0.5, -30), (L) => L.y - gn.hubY >= r - 0.05);
      out.gnTower = knock(new V(0.5, gn.hubY + 20, -4), (L) => Math.abs(L.x) >= 5.5 + r - 0.05 || Math.abs(L.z + 4) >= 5.5 + r - 0.05);
      const s1 = gn.spans[1];
      out.gnStation = knock(new V(s1.sx, s1.satY + 10, s1.sz), (L) => Math.hypot(L.x - s1.sx, L.z - s1.sz) > 8 || L.y - s1.satY > 20);
      when(9);
      const car = gn.cars.find((c) => c.u > 0.2 && c.u < 0.8) || gn.cars[0];
      for (let k = 0; k < 2; k++) { up(); SP.updateGondola(0); } // its cabin where it hangs now
      const cab = car.cab.clone();
      out.gnCar = knock(cab.clone().add(new V(0.3, 0.2, 0)), (L) => L.distanceTo(car.cab) >= GONDOLA.carR + r - 0.6); // from where the car is now
      // Its riders wave when you're close (beside the car, clear of it).
      when(9);
      const sp = gn.spans[car.k];
      put(car.cab.clone().add(new V(sp.nx * 14, 0, sp.nz * 14)));
      for (let k = 0; k < 30; k++) SP.poseGondola(1 / 30, 100);
      out.gnWave = car.riders.every((rd) => rd.a > -1.2);
      out.gnParts = { spans: gn.spans.length, cars: gn.cars.length, riders: gn.cars.reduce((n, c) => n + c.riders.length, 0), cables: gn.cables.count, houses: gn.boxes.filter((b) => b.isl === 0).length };
      p.speed = v0; p.wind.copy(w0);
    }
    // Hollow Peaks: the Sleeping Giant. A stone head on a mound in the mountains, its mouth breathing slowly open and
    // shut (resting, a yawn, shut) round a throat that runs out through the back of its head. Through it is +30, or
    // +40 if you went in on a yawn (the better counts), and it laughs; it never shuts on you (it holds, or opens again
    // with a hic); shut, its lips knock you back. Its mossy beard is +20 once (a rustle every time), a snore puff
    // +10 once; its eyes open as you come and follow you; the head, its features and the jaw are solid.
    const { GIANT } = await import('./src/setpieces.js');
    window.__smokeGiant = true;
    step(30); out.skyGiant = !!SP.giantInfo; // none in the Sky Islands, even with it let loose
    into('Hollow Peaks');
    for (let k = 0; k < 40 && !SP.giantInfo; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    const gi = SP.giantInfo;
    out.giant = !!gi;
    if (gi) {
      const r = 2.5 * (p.sizeScale || 1), cs = Math.cos(gi.yaw), sn = Math.sin(gi.yaw), [tw, tf, tr] = GIANT.throat;
      const world = (v) => new V(gi.pos.x + v.x * cs + v.z * sn, gi.pos.y + v.y, gi.pos.z - v.x * sn + v.z * cs);
      const ground = (lx, lz) => G.terrain.surfaceHeight(gi.pos.x + lx * cs + lz * sn, gi.pos.z - lx * sn + lz * cs) - gi.pos.y;
      // The way through is clear of the hills: in front of its mouth and behind its nape the ground stays under the throat.
      let fr = -1e9, bk = -1e9;
      for (let lz = GIANT.napeZ - 10; lz <= GIANT.frontLen; lz += 10) for (const lx of [-30, 0, 30]) fr = Math.max(fr, ground(lx, lz));
      for (let lz = -110; lz >= -300; lz -= 10) bk = Math.max(bk, ground(0, lz));
      let ch = -1e9; for (const [lx, lz] of GIANT.chinAt) ch = Math.max(ch, ground(lx, lz));
      out.giWay = { front: +(tf - fr).toFixed(1), back: +(tf - bk).toFixed(1), chin: +(GIANT.chinClear - ch).toFixed(1), need: [GIANT.front[1], GIANT.back] };
      const put = (L) => { p.pos.copy(world(L)); p.prevPos?.copy(p.pos); };
      const v0 = p.speed, w0 = p.wind.clone();
      p.wind.set(0, 0, 0); p.gust.set(0, 0, 0);
      const still = () => { p.speed = 0.001; p.gust.set(0, 0, 0); clear(); };
      const at = (L) => { put(L); still(); G.step(1 / 30); };
      const far = new V(0, 600, 470); // out of reach, high in front of it
      const away = () => { gi.laughT = 0; for (let k = 0; k < 4; k++) at(far); gi.laughT = 0; gi.bumpT = 0; };
      // Its jaw, with you far off: resting open, a yawn, shut, open again, round and round.
      let gmin = 99, gmax = -1, rest = 0;
      for (let k = 0; k < 30 * 45; k++) { at(far); gmin = Math.min(gmin, gi.gap); gmax = Math.max(gmax, gi.gap); if (Math.abs(gi.gap - GIANT.gaps[0]) < 0.01) rest++; }
      out.giJaw = { min: +gmin.toFixed(2), max: +gmax.toFixed(2), rest: rest > 30 * 15, need: GIANT.gaps[1] };
      // Its eyes, from 600 m out in front: open, and turned your way (left, then right).
      gi.awake = false; gi.lidF = GIANT.lid[0];
      for (let k = 0; k < 30 * 6; k++) at(new V(-150, 190, 600));
      const yl = gi.eyes[0].yaw, lid = gi.lidF;
      for (let k = 0; k < 30 * 6; k++) at(new V(150, 190, 600));
      out.giEyes = { lid: +lid.toFixed(2), left: +yl.toFixed(2), right: +gi.eyes[0].yaw.toFixed(2) };
      // Through the mouth, resting open: in across the lips, out across the nape. +30, it laughs; no knock.
      const fly = (z0, z1, y = 118) => { const dz = z1 > z0 ? 3 : -3; for (let z = z0; dz > 0 ? z <= z1 : z >= z1; z += dz) at(new V(0, y, z)); };
      away(); hits.length = 0; gi.jt = 2;
      let s0 = G.score;
      const l0 = gi.laughs;
      fly(GIANT.lipZ + 20, GIANT.napeZ - 30);
      out.giMouth = { score: G.score - s0, need: GIANT.mouthScore, laughs: gi.laughs - l0, hits: hits.length };
      // On a yawn (wide open), back to front: +10 more (40 in all); then through again, nothing.
      away(); gi.jt = 11.6; s0 = G.score;
      fly(GIANT.napeZ - 30, GIANT.lipZ + 20);
      out.giYawn = { score: G.score - s0, need: GIANT.yawnScore - GIANT.mouthScore, hits: hits.length };
      away(); gi.jt = 2; s0 = G.score;
      fly(GIANT.lipZ + 20, GIANT.napeZ - 30);
      out.giYawn.again = G.score - s0;
      // It never shuts on you: in its throat just as it starts to close, it holds open for as long as you stay.
      away(); hits.length = 0; gi.jt = 13.8; gmin = 99;
      const hd0 = gi.holds;
      for (let k = 0; k < 30 * 6; k++) { at(new V(0, 110, -40)); gmin = Math.min(gmin, gi.gap); }
      out.giHold = { holds: gi.holds - hd0, min: +gmin.toFixed(1), need: GIANT.pass, hits: hits.length };
      gmin = 99; away(); for (let k = 0; k < 30 * 8; k++) { at(far); gmin = Math.min(gmin, gi.gap); } // gone: it shuts after all
      out.giHold.after = +gmin.toFixed(1);
      // Back down its throat to a shut mouth: a hic, and it opens again.
      away(); hits.length = 0; gi.jt = 16.5;
      const hc0 = gi.hics;
      for (let k = 0; k < 30 * 2; k++) at(new V(0, 110, -40));
      out.giHic = { hics: gi.hics - hc0, gap: +gi.gap.toFixed(1), need: GIANT.pass, hits: hits.length };
      // Heading straight in for its mouth from in front, it waits for you: holding open as it starts to close, or,
      // shut, opening early for you.
      const face = (lz) => { const d = new V(lz * sn, 0, lz * cs); if (p.quat) { p.quat.setFromUnitVectors(new V(0, 0, -1), d); p.updateAxes?.(); } else p.forward.copy(d); };
      const q0 = p.quat?.clone(), f0 = p.forward.clone();
      face(-1); away(); hits.length = 0; gi.jt = 13.9; gmin = 99;
      for (let z = GIANT.lipZ + 180; z >= GIANT.lipZ + 30; z -= 1.5) { at(new V(0, 110, z)); gmin = Math.min(gmin, gi.gap); }
      out.giWait = { min: +gmin.toFixed(1), need: GIANT.pass, hits: hits.length };
      away(); gi.jt = 16.5; const op0 = gi.opens;
      for (let z = GIANT.lipZ + 180; z >= GIANT.lipZ + 60; z -= 1.5) at(new V(0, 110, z));
      out.giWait.opens = gi.opens - op0; out.giWait.gap = +gi.gap.toFixed(1);
      // Shut, drifting in sideways (not heading for it): its lips knock you back (one knock, "Mmf!", shoved back out).
      face(0); if (p.quat) { p.quat.setFromUnitVectors(new V(0, 0, -1), new V(cs, 0, -sn)); p.updateAxes?.(); } else p.forward.set(cs, 0, -sn);
      away(); hits.length = 0; gi.jt = 17.2;
      for (let z = GIANT.lipZ + 20; z >= GIANT.lipZ; z -= 2) at(new V(0, 110, z));
      const Ls = SP.archLocal(gi, new V());
      out.giShut = { hits: hits.filter((n) => n === GIANT.dmg).length, mmf: gi.wideT > 0, off: Ls.z >= GIANT.lipZ + 7 };
      if (p.quat) { p.quat.copy(q0); p.updateAxes?.(); } else p.forward.copy(f0);
      // The beard: in and out through the strands hanging off its chin. +20 once, a rustle each time, no knock.
      away(); gi.jt = 2; for (let k = 0; k < 3; k++) at(far);
      hits.length = 0; s0 = G.score;
      const by = Math.max(gi.poolY + 4, tr - gi.gap - GIANT.chin - 15), bz = GIANT.beardZ + GIANT.beardR, sp0 = gi.splashes;
      at(new V(0, by, bz + 8)); at(new V(0, by, bz - 6)); at(new V(0, by, bz + 8));
      out.giBeard = { score: G.score - s0, need: GIANT.beardScore, splashes: gi.splashes - sp0, hits: hits.length, room: +((tr - gi.gap - GIANT.chin) - gi.poolY).toFixed(1) };
      // On in under its chin to the neck behind it: it only nudges you there (no knock).
      for (let z = bz - 6; z >= GIANT.neckZ + 40; z -= 3) at(new V(0, by, z));
      out.giBeard.neck = hits.length; out.giBeard.nudged = SP.archLocal(gi, new V()).z >= GIANT.neckZ + 60 + r - 0.1;
      // A snore puff, out of its nose: +10 once, no knock.
      away(); hits.length = 0; s0 = G.score;
      gi.breathT = 3.95; for (let k = 0; k < 3; k++) at(far);
      const q = gi.puffs.find((u) => u.t < 1);
      if (q) { at(new V(q.x, q.y + 1, q.z + 8)); at(new V(q.x, q.y + 1, q.z + 9)); }
      out.giPuff = { score: G.score - s0, need: GIANT.snoreScore, hits: hits.length };
      // The birds on its brows take off as you come by.
      away();
      const nest = gi.birds[0].nest;
      at(new V(nest[0], nest[1] + 40, nest[2] + 30));
      out.giBirds = gi.birds.filter((b) => b.fly > 0).length;
      // Knocks: its brow, its nose, its crown and the side of its jaw. One each, and shoved clear.
      const knock = (L, ok) => {
        away(); hits.length = 0; gi.jt = 2;
        at(L);
        return { hits: hits.filter((n) => n === GIANT.dmg).length, off: ok(SP.archLocal(gi, new V())) };
      };
      const egg = (cx, cy, cz, ex, ey, ez) => (L) => Math.hypot((L.x - cx) / (ex + r), (L.y - cy) / (ey + r), (L.z - cz) / (ez + r)) >= 0.999;
      out.giBrow = knock(new V(40, 213, 50), egg(40, 213, 40, 27, 9, 11));
      out.giNose = knock(new V(0, 166, 82), egg(0, 166, 64, 22, 20, 20));
      out.giCrown = knock(new V(0, 255, -30), (L) => egg(...GIANT.head, ...GIANT.headR)(L) || L.y > 260);
      out.giJawSide = knock(new V(44, tr - gi.gap - 25, 28), egg(0, tr - gi.gap - 29, 28, 48, 29, 32));
      out.giParts = { pines: gi.pines.length, birds: gi.birds.length, puffs: gi.puffs.length };
      p.speed = v0; p.wind.copy(w0);
    }
    // Crystal Caverns: the Singing Geode. A colossal geode on a stone dais, split down the middle along the way you
    // come, its halves sliding apart and shut on a slow cycle, its heart crystal rising out of them once they're well
    // apart and back in before they close. Down the canyon between its halves is +30 once; it never shuts on you (it
    // holds open with you in it, or opens early as you head straight in). Six crystal spires round it ring as you pass:
    // all six and it blooms wide, +40 once. Its shell, its heart and the spires are solid.
    const { GEODE } = await import('./src/setpieces.js');
    window.__smokeGeode = true;
    step(30); out.peakGeode = !!SP.geodeInfo; // none in the Hollow Peaks, even with it let loose
    into('Crystal Caverns');
    for (let k = 0; k < 60 && !SP.geodeInfo; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    const ge = SP.geodeInfo;
    out.geode = !!ge;
    if (ge) {
      const r = 2.5 * (p.sizeScale || 1), cs = Math.cos(ge.yaw), sn = Math.sin(ge.yaw);
      const world = (v) => new V(ge.pos.x + v.x * cs + v.z * sn, ge.pos.y + v.y, ge.pos.z - v.x * sn + v.z * cs);
      const put = (L) => { p.pos.copy(world(L)); p.prevPos?.copy(p.pos); };
      const v0 = p.speed, w0 = p.wind.clone(), q0 = p.quat?.clone(), f0 = p.forward.clone();
      p.wind.set(0, 0, 0); p.gust.set(0, 0, 0);
      const head = (lx, lz) => { const d = new V(lx * cs + lz * sn, 0, -lx * sn + lz * cs); if (p.quat) { p.quat.setFromUnitVectors(new V(0, 0, -1), d); p.updateAxes?.(); } else p.forward.copy(d); };
      const at = (L) => { put(L); p.speed = 0.001; p.gust.set(0, 0, 0); clear(); G.step(1 / 30); };
      const far = new V(0, 0, GEODE.R + 120); // out along its canyon, looking aside: near, but not calling it
      const away = () => { head(1, 0); for (let k = 0; k < 4; k++) at(far); ge.bumpT = 0; };
      const loc = () => SP.archLocal(ge, new V());
      // Its cycle, with you looking aside: shut, open, shut; the heart rises only once the halves are well apart.
      away();
      let smin = 99, smax = -1, hmax = -99, sAtHeart = 99, opened = 0, was = ge.u;
      for (let k = 0; k < 30 * 45; k++) {
        at(far);
        smin = Math.min(smin, ge.s); smax = Math.max(smax, ge.s); hmax = Math.max(hmax, ge.heartY);
        if (ge.hv > 0) sAtHeart = Math.min(sAtHeart, ge.s);
        if (was === 0 && ge.u > 0) opened++;
        was = ge.u;
      }
      out.geCycle = { min: +smin.toFixed(2), max: +smax.toFixed(2), shut: GEODE.shut, open: GEODE.open, heart: +hmax.toFixed(1), up: GEODE.heartUp, sAtHeart: +sAtHeart.toFixed(2), free: GEODE.heartFree, opened };
      // Down the canyon, open, front to back: +30 and a chime, no knock. Back again: no more score.
      away(); hits.length = 0; ge.ct = 1; ge.u = 1; for (let k = 0; k < 3; k++) at(far);
      let s0 = G.score;
      const t0 = ge.throughs;
      head(0, -1);
      const fly = (z0, z1) => { const dz = z1 > z0 ? 2 : -2; for (let z = z0; dz > 0 ? z <= z1 : z >= z1; z += dz) at(new V(0, 0, z)); };
      fly(GEODE.R + 20, -GEODE.R - 20);
      out.geThrough = { score: G.score - s0, need: GEODE.throughScore, hits: hits.length, n: ge.throughs - t0 };
      head(0, 1); s0 = G.score; fly(-GEODE.R - 20, GEODE.R + 20);
      out.geThrough.again = G.score - s0; out.geThrough.n2 = ge.throughs - t0; out.geThrough.hits2 = hits.length;
      // It never shuts on you: in it just as it starts to close, it holds open for as long as you stay; gone, it shuts.
      away(); hits.length = 0; ge.ct = GEODE.openFor - 0.3; ge.u = 1;
      const hd0 = ge.holds; let umin = 9;
      head(1, 0);
      for (let k = 0; k < 30 * 8; k++) { at(new V(0, 0, 0)); umin = Math.min(umin, ge.u); }
      out.geHold = { holds: ge.holds - hd0, umin: +umin.toFixed(3), hits: hits.length };
      umin = 9; away(); for (let k = 0; k < 30 * 10; k++) { at(far); umin = Math.min(umin, ge.u); } // gone: it shuts after all
      out.geHold.after = +umin.toFixed(3);
      // Shut, heading straight in from in front: it opens early for you.
      away(); ge.ct = 15; ge.u = 0; for (let k = 0; k < 3; k++) at(far);
      const op0 = ge.opens; head(0, -1); hits.length = 0;
      for (let z = GEODE.R + 200; z >= GEODE.R + 40; z -= 1.5) at(new V(0, 0, z));
      out.geWait = { opens: ge.opens - op0, u: +ge.u.toFixed(3), hits: hits.length };
      // The six spires: skim past each and it rings. All six: it blooms wide, +40 once; again, no more score.
      // (each from a side where the cave floor, and its glowing water, are well under you: it's spiky round the spires)
      const low = (L) => G.terrain.surfaceHeight(world(L).x, world(L).z) - ge.pos.y < L.y - 6 && ge.pos.y + L.y > G.world.seaLevel + 6;
      const by = (sp) => {
        for (const dy of [4, 8]) for (let k = 0; k < 8; k++) {
          const a = k * Math.PI / 4, L = new V(sp.x + Math.cos(a) * (GEODE.spireR + 8), sp.base + sp.h + dy, sp.z + Math.sin(a) * (GEODE.spireR + 8));
          if (low(L)) return L;
        }
        return null;
      };
      const ring = () => { for (const sp of ge.spires) { away(); const L = by(sp); if (L) at(L); } };
      away(); hits.length = 0; s0 = G.score;
      const c0 = ge.chimes, g0 = ge.songs;
      ring();
      let bmax = -1; for (let k = 0; k < 30 * 3; k++) { at(far); bmax = Math.max(bmax, ge.s); }
      out.geSong = { score: G.score - s0, need: GEODE.songScore, nowhere: ge.spires.filter((sp) => !by(sp)).length, chimes: ge.chimes - c0, songs: ge.songs - g0, bloom: +bmax.toFixed(1), want: GEODE.bloom, hits: hits.length };
      for (let k = 0; k < 30 * 5; k++) at(far);
      s0 = G.score; ring();
      out.geSong.again = G.score - s0; out.geSong.songs2 = ge.songs - g0;
      // Solid: the top of a shut half's shell, the risen heart and a spire. One knock each, and pushed clear.
      const knock = (L, setup, ok) => { away(); setup(); for (let k = 0; k < 3; k++) at(far); ge.bumpT = 0; hits.length = 0; at(L); return { hits: hits.filter((n) => n === GEODE.dmg).length, off: ok(loc()) }; };
      const shut = () => { ge.ct = 15; ge.u = 0; ge.bloomT = 0; };
      const open = () => { ge.ct = 1; ge.u = 1; ge.bloomT = 0; };
      out.geShell = knock(new V(GEODE.shut + 10, GEODE.R - 3, 0), shut, (L) => { const [hx, hy] = SP.geodeHalf(ge, 1, L.x, L.y, [0, 0]); return Math.hypot(hx, hy, L.z) >= GEODE.R + r - 0.05; });
      out.geHeart = knock(new V(0, GEODE.heartUp, 0), open, (L) => Math.hypot(L.x / (GEODE.heart[0] + r), (L.y - ge.heart.position.y) / (GEODE.heart[1] + r), L.z / (GEODE.heart[0] + r)) >= 0.999);
      const sp = ge.spires.reduce((a, b) => (b.h > a.h ? b : a)); // the tallest, well over the floor round its foot
      out.geSpire = knock(new V(sp.x + 1, sp.base + sp.h - 10, sp.z), shut, (L) => Math.hypot(L.x - sp.x, L.z - sp.z) >= GEODE.spireR + r - 0.05);
      out.geParts = { spires: ge.spires.length, halves: ge.halves.length, boulders: ge.boulders.length };
      // No rock pokes up through its dais, anywhere its halves can reach. (The ground is flat between the points of its
      // 8 m grid, so its highest points are grid points.)
      let top = -1e9;
      const ex = GEODE.dais[0] + 6, ez = GEODE.dais[1] + 6, bx = Math.abs(cs) * ex + Math.abs(sn) * ez, bz = Math.abs(sn) * ex + Math.abs(cs) * ez;
      for (let X = Math.ceil((ge.pos.x - bx) / 8) * 8; X <= ge.pos.x + bx; X += 8) for (let Z = Math.ceil((ge.pos.z - bz) / 8) * 8; Z <= ge.pos.z + bz; Z += 8) {
        const dx = X - ge.pos.x, dz = Z - ge.pos.z;
        if (Math.abs(dx * cs - dz * sn) <= ex && Math.abs(dx * sn + dz * cs) <= ez) top = Math.max(top, G.terrain.surfaceHeight(X, Z));
      }
      out.geFloor = +(top - ge.gy).toFixed(2);
      if (p.quat) { p.quat.copy(q0); p.updateAxes?.(); } else p.forward.copy(f0);
      p.speed = v0; p.wind.copy(w0);
    }
    // Metropolis: the Grand Clockworks. A clock tower astride a crossing of two avenues, on four legs, both avenues
    // running on under it. Its minute hand goes round once a cycle, and on 12 it strikes: its great bell swings, the
    // doors on every face open and a parade of figurines rolls out along its ledges and back in (the doors open before
    // the first and shut after the last). Under it is +30 once; through its belfry is +20, or +40 on the hour (the
    // better, once). Its legs, body, bells and spire are solid. It stands where no roof near it hides it.
    const { CLOCK } = await import('./src/setpieces.js');
    window.__smokeClock = true;
    step(30); out.caveClock = !!SP.clockInfo; // none in the Crystal Caverns, even with it let loose
    into('Metropolis');
    for (let k = 0; k < 60 && !SP.clockInfo; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    const ck = SP.clockInfo;
    out.clock = !!ck;
    if (ck) {
      const r = 2.5 * (p.sizeScale || 1), B = G.world.city * 4;
      const put = (L) => { p.pos.set(ck.pos.x + L.x, ck.pos.y + L.y, ck.pos.z + L.z); p.prevPos?.copy(p.pos); };
      const v0 = p.speed, w0 = p.wind.clone(), q0 = p.quat?.clone(), f0 = p.forward.clone();
      p.wind.set(0, 0, 0); p.gust.set(0, 0, 0);
      const head = (lx, lz) => { const d = new V(lx, 0, lz).normalize(); if (p.quat) { p.quat.setFromUnitVectors(new V(0, 0, -1), d); p.updateAxes?.(); } else p.forward.copy(d); };
      const at = (L) => { put(L); p.speed = 0.001; p.gust.set(0, 0, 0); clear(); G.step(1 / 30); };
      const far = new V(150, Math.max(60, ck.roof + 30), 150); // out over a block by it, over every roof: near, but nowhere in it
      const away = () => { for (let k = 0; k < 4; k++) at(far); ck.bumpT = 0; ck.kickT = 0; ck.inArch = false; ck.inBel = false; };
      // Where it stands: the middle of an avenue crossing, its square flat and clear of roofs, no roof near it too tall.
      const lat = (hw, fn) => { for (let X = Math.ceil((ck.pos.x - hw) / 8) * 8; X <= ck.pos.x + hw; X += 8) for (let Z = Math.ceil((ck.pos.z - hw) / 8) * 8; Z <= ck.pos.z + hw; Z += 8) fn(G.terrain.surfaceHeight(X, Z) - ck.gy); };
      let sq = -1e9, sqLo = 1e9, near = -1e9;
      lat(CLOCK.leg[1] + 1.5, (h) => { sq = Math.max(sq, h); sqLo = Math.min(sqLo, h); });
      lat(CLOCK.around, (h) => { near = Math.max(near, h); });
      const md = (v) => ((v % B) + B) % B;
      out.ckSite = { x: +md(ck.pos.x).toFixed(2), z: +md(ck.pos.z).toFixed(2), mid: 20, top: +sq.toFixed(2), low: +sqLo.toFixed(2), near: +near.toFixed(1), tall: CLOCK.tall + 20 };
      // Its cycle, from aside: the minute hand on 12 as it strikes; the great bell swings only while it strikes; the
      // doors are wide open whenever a figure is out, and every figure comes out and goes back in.
      away(); ck.ct = CLOCK.cycle - 3;
      const st0 = ck.strikes;
      let bellIn = 0, bellOut = 0, doorMin = 9, outMax = 0, handAt = 9, doorsShut = 9;
      const Sx = 2 * (CLOCK.path[1] - CLOCK.path[0]) + 2 * CLOCK.door[0];
      for (let k = 0; k < 30 * 20; k++) {
        const was = ck.ct;
        at(far);
        if (ck.ct < was) handAt = Math.abs(Math.sin(ck.faces[0].min.rotation.z));
        if (ck.ct < CLOCK.strikeFor) bellIn = Math.max(bellIn, Math.abs(ck.bellA)); else bellOut = Math.max(bellOut, Math.abs(ck.bellA));
        let n = 0;
        for (let j = 0; j < 5; j++) { const s = CLOCK.parade[1] * (ck.ct - CLOCK.parade[0]) - j * CLOCK.parade[2]; if (s > 0 && s < Sx) n++; }
        if (n) doorMin = Math.min(doorMin, ck.door);
        outMax = Math.max(outMax, n);
        if (ck.ct > 13 && ck.ct < 18) doorsShut = Math.min(doorsShut, 1 - ck.door);
      }
      out.ckCycle = { strikes: ck.strikes - st0, hand: +handAt.toFixed(3), bellIn: +bellIn.toFixed(3), bellOut: +bellOut.toFixed(3), swing: CLOCK.swing, doorMin: +doorMin.toFixed(3), shut: +doorsShut.toFixed(3), out: outMax, last: +((CLOCK.parade[0] + 4 * CLOCK.parade[2] / CLOCK.parade[1] + Sx / CLOCK.parade[1])).toFixed(2), close: CLOCK.doors[2] };
      // Down an avenue and under it, low: +30 and a chime, no knock. Again (the other avenue): no more score.
      away(); hits.length = 0;
      let s0 = G.score;
      const u0 = ck.unders;
      head(0, -1);
      for (let z = 80; z >= -80; z -= 2) at(new V(0, 20, z));
      out.ckUnder = { score: G.score - s0, need: CLOCK.underScore, hits: hits.length, n: ck.unders - u0 };
      away(); head(1, 0); s0 = G.score;
      for (let x = -80; x <= 80; x += 2) at(new V(x, 30, 0));
      out.ckUnder.again = G.score - s0; out.ckUnder.n2 = ck.unders - u0; out.ckUnder.hits2 = hits.length;
      // Through the belfry, under its great bell: off the hour +20 and it rings; on the hour +20 more (40 in all);
      // again on the hour, no more score; no knock.
      const bel = (hour) => { away(); ck.ct = hour ? 2 : 12; at(far); head(1, 0); for (let x = -40; x <= 40; x += 1.5) { at(new V(x, 114, 0)); if (hour) ck.ct = Math.min(ck.ct, 3); } };
      hits.length = 0; s0 = G.score;
      const rg0 = ck.rings, hr0 = ck.hours;
      bel(false); const off = G.score - s0;
      s0 = G.score; bel(true); const on = G.score - s0;
      s0 = G.score; bel(true); const again = G.score - s0;
      out.ckBell = { off, on, again, ring: CLOCK.ringScore, hour: CLOCK.hourScore, rings: ck.rings - rg0, hours: ck.hours - hr0, hits: hits.length };
      // Solid: a leg, the clock storey's face, the great bell (as it swings) and the spire. One knock each, pushed clear.
      const knock = (L, setup, ok) => { away(); setup(); at(far); ck.bumpT = 0; hits.length = 0; at(L); return { hits: hits.filter((n) => n === CLOCK.dmg).length, off: ok(SP.archLocal(ck, new V())) }; };
      const none = () => { ck.ct = 12; };
      const [l0, l1] = CLOCK.leg;
      const outBox = (x0, x1, z0, z1) => (L) => L.x <= x0 - r + 0.05 || L.x >= x1 + r - 0.05 || L.z <= z0 - r + 0.05 || L.z >= z1 + r - 0.05;
      out.ckLeg = knock(new V(l0 + 1, 20, (l0 + l1) / 2), none, outBox(l0, l1, l0, l1));
      out.ckFace = knock(new V(0, CLOCK.face[0] + 3, CLOCK.half), none, (L) => L.z >= CLOCK.half + 1 + r - 0.05);
      out.ckBellHit = knock(new V(0, CLOCK.bell[0] + 4, 0.5), () => { ck.ct = CLOCK.bongs[0] - 0.03; }, (L) => { // (at the top of its swing)
        const top = CLOCK.belfry[1] - 1.4, a = ck.bellA, uy = -Math.cos(a), uz = -Math.sin(a), dy = L.y - top, s = dy * uy + L.z * uz;
        const R = 3.4 + (CLOCK.bell[1] - 3.4) * Math.max(0, Math.min(1, s / CLOCK.bell[2])) ** 1.6 + r;
        return s >= CLOCK.bell[2] + r - 0.1 || Math.hypot(L.x, dy - uy * s, L.z - uz * s) >= R - 0.1;
      });
      out.ckSpire = knock(new V(1, 200, 0), none, (L) => Math.hypot(L.x, L.z) >= CLOCK.spire[2] + r - 0.05);
      out.ckParts = { faces: ck.faces.length, figs: ck.figs.length, bells: ck.small.length + 1, doves: ck.doveList.length, doveLow: +(Math.min(...ck.doveList.map((d) => d.y)) - ck.roof).toFixed(1) };
      if (p.quat) { p.quat.copy(q0); p.updateAxes?.(); } else p.forward.copy(f0);
      p.speed = v0; p.wind.copy(w0);
    }
    // Meteor Belt: Cosmo's Comet Café. A chrome diner on the flat top of a big asteroid, a giant donut sign swaying on
    // its pole, a giant coffee cup on its roof puffing steam rings, a little rocket that lifts off its pad, loops round
    // and lands again. Through the donut is +30 once (a chime every time); through a steam ring is +10, up to three. The
    // rock, the diner, the sign, the pole and the rocket are solid: one knock, pushed clear. The belt's rocks bounce off.
    const { CAFE } = await import('./src/setpieces.js');
    window.__smokeCafe = true;
    step(30); out.metroCafe = !!SP.cafeInfo; // none in Metropolis, even with it let loose
    into('Meteor Belt');
    const ast = G.zones.asteroids, astN = ast.density, astC = ast.comets;
    ast.configure(0, false); // no tumbling rocks in the way of these checks (one is thrown at it below)
    for (let k = 0; k < 60 && !SP.cafeInfo; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    const cf = SP.cafeInfo;
    out.cafe = !!cf;
    if (cf) {
      const S = CAFE.scale, r = 2.5 * (p.sizeScale || 1) / S, cs = Math.cos(cf.yaw), sn = Math.sin(cf.yaw); // (it's built in its own units, S metres each)
      const W = (L) => new V(cf.pos.x + (L.x * cs + L.z * sn) * S, cf.pos.y + L.y * S, cf.pos.z + (-L.x * sn + L.z * cs) * S);
      const put = (L) => { p.pos.copy(W(L)); p.prevPos?.copy(p.pos); };
      const v0 = p.speed, w0 = p.wind.clone();
      p.wind.set(0, 0, 0); p.gust.set(0, 0, 0);
      const at = (L) => { put(L); p.speed = 0.001; p.gust.set(0, 0, 0); clear(); G.step(1 / 30); };
      const far = new V(250, 60, 250); // out past it, near enough that it stays (and the belt's rocks keep round you)
      const away = () => { for (let k = 0; k < 3; k++) at(far); cf.bumpT = 0; };
      out.cfSite = { below: +((p.pos.y - cf.pos.y) / S).toFixed(1), ground: +((cf.pos.y - G.terrain.surfaceHeight(cf.pos.x, cf.pos.z)) / S).toFixed(1), need: CAFE.rock[1] + CAFE.rock[2] + 40 };
      // Through the donut's hole along its axis (it sways, so aim each frame): +30 and a chime, no knock. Again: no more.
      const [px, pz] = CAFE.pole, Dy = CAFE.donut[0];
      const donut = () => { away(); for (let w = 30; w >= -30; w -= 1.5) { const s = cf.sway; at(new V(px + w * Math.sin(s), Dy, pz + w * Math.cos(s))); } };
      hits.length = 0;
      let s0 = G.score;
      donut();
      out.cfDonut = { score: G.score - s0, need: CAFE.donutScore, n: cf.throughs, hits: hits.length };
      s0 = G.score; donut();
      out.cfDonut.again = G.score - s0; out.cfDonut.n2 = cf.throughs; out.cfDonut.hits2 = hits.length;
      // Through four steam rings as they rise (aimed along each ring's axis): +10, +10, +10, then no more; each puffs apart.
      const rings = [];
      for (let pass = 0; pass < 4; pass++) {
        let rg = null;
        for (let k = 0; k < 30 * 12 && !rg; k++) { at(far); rg = cf.rings.find((q) => q.on && !q.got && q.age >= 3 && q.age <= 4.5) || null; }
        if (!rg) { rings.push(-1); continue; }
        s0 = G.score;
        for (let s = 10; s >= -10 && rg.on; s -= 1) at(new V(rg.c.x + rg.n.x * s, rg.c.y + rg.n.y * s, rg.c.z + rg.n.z * s));
        rings.push(G.score - s0);
        away();
      }
      out.cfRings = { scores: rings, need: CAFE.ringScore, got: cf.ringsGot, most: CAFE.ringsMost, hits: hits.length };
      // The rocket's cycle, from aside: parked on its pad (its flame out), up to its loop, and back down on its pad.
      away();
      const [pdx, pdz, , pdh] = CAFE.pad;
      let top = -1e9, parkOff = 0, flameParked = 0, flown = 0;
      for (let k = 0; k < 30 * CAFE.shipCycle[0] + 5; k++) {
        at(far);
        const B = cf.shipBase, parked = cf.ct < CAFE.shipCycle[1] || cf.ct >= CAFE.shipCycle[5];
        top = Math.max(top, B.y);
        if (parked) { parkOff = Math.max(parkOff, Math.hypot(B.x - pdx, B.y - pdh, B.z - pdz)); if (cf.ship.userData.flames.some((f) => f.visible)) flameParked++; } else if (B.y > pdh + 1) flown++;
      }
      out.cfShip = { top: +top.toFixed(1), loop: CAFE.ship[2], parkOff: +parkOff.toFixed(3), flameParked, flown };
      // Solid: the rock's side, the diner's wall, the donut's frosting, the pole and the parked rocket. One knock each, pushed clear.
      const knock = (L, setup = () => {}) => {
        away(); setup(); hits.length = 0; at(typeof L === 'function' ? L() : L);
        const now = SP.cafeLocal(cf, new V());
        let more = 0;
        SP.cafeSolid(cf, now, r - 0.05 / S, () => { more++; });
        return { hits: hits.filter((n) => n === CAFE.dmg).length, off: more === 0 };
      };
      const parkShip = () => { cf.ct = 3; SP.cafeShip(cf); };
      out.cfRock = knock(new V(0, -20, CAFE.rock[0] * 0.95), parkShip);
      out.cfWall = knock(new V(-20, 4, CAFE.diner[3] + 1), parkShip);
      out.cfFrost = knock(new V(px + 6.6 * Math.sin(cf.sway), Dy + CAFE.donut[1], pz + 6.6 * Math.cos(cf.sway)), parkShip);
      out.cfPole = knock(new V(px + 1, 30, pz), parkShip);
      out.cfShipHit = knock(new V(pdx + 4, pdh + 9, pdz), parkShip);
      // Its cars drive round the rim road and its moonlets orbit it; both are solid too.
      const c0 = cf.cars[0], m0 = cf.moons[0], cA = new V(c0.x, 0, c0.z), mA = new V(m0.x, m0.y, m0.z);
      for (let k = 0; k < 30; k++) at(far);
      out.cfMove = { car: +Math.hypot(c0.x - cA.x, c0.z - cA.z).toFixed(2), carR: +Math.hypot(c0.x, c0.z).toFixed(2), moon: +Math.hypot(m0.x - mA.x, m0.y - mA.y, m0.z - mA.z).toFixed(2), speed: CAFE.road[2], cars: cf.cars.length, moons: cf.moons.length };
      out.cfCar = knock(() => { const c = cf.cars[1]; return new V(c.x * 1.03, 2, c.z * 1.03); }, parkShip); // (beside it: where it is by then)
      // Through a little donut moonlet's hole along its axis (aimed each frame, as it orbits): +5, no knock. Again: no more.
      const mini = () => { away(); const m = cf.moons.find((q) => q.donut); for (let w = 12; w >= -12; w -= 1) at(new V(m.x + Math.cos(m.a) * w, m.y, m.z + Math.sin(m.a) * w)); };
      hits.length = 0; s0 = G.score; mini();
      out.cfMini = { score: G.score - s0, need: CAFE.moonScore, hits: hits.length };
      s0 = G.score; mini(); out.cfMini.again = G.score - s0; out.cfMini.hits2 = hits.length;
      out.cfMoon = knock(() => { const m = cf.moons[2]; return new V(m.x * 1.02, m.y, m.z * 1.02); }, parkShip);
      // A rock thrown into the asteroid bounces back off it.
      away();
      ast.spawn(W(new V(0, -30, 50)), 10, new V(-10 * sn, 0, -10 * cs)); // (heading into it)
      const rock = ast.list[ast.list.length - 1];
      at(far);
      const dx = rock.pos.x - cf.pos.x, dz = rock.pos.z - cf.pos.z, rl = new V((dx * cs - dz * sn) / S, (rock.pos.y - cf.pos.y) / S, (dx * sn + dz * cs) / S);
      let inside = 0;
      SP.cafeSolid(cf, rl, rock.size * 0.9 / S - 0.05, () => { inside++; });
      out.cfBounce = { inside, back: +(rock.vel.x * sn + rock.vel.z * cs).toFixed(2) };
      ast.remove(ast.list.indexOf(rock));
      out.cfParts = { rings: cf.rings.length, rim: cf.rimList.length, flames: cf.ship.userData.flames.length, bulbs: cf.sign.children.length, crystals: cf.crys.length, strings: cf.strings.length };
      p.speed = v0; p.wind.copy(w0);
    }
    ast.configure(astN, astC);
    // Grumbleglobe: the Grumble Bowl. A stadium on a big flat-topped rock, packed with a crowd that does the wave. It
    // waits for the planet, then sits 600 m off its side, its open end facing it; each gadget broken sets the crowd off
    // (fireworks and all) and its scoreboard follows the planet's bar. Buzzing the crowd is +20 once, under the
    // scoreboard +30 once. The rock, the stands, the board, the towers, the blimp and the trophy are solid: one knock,
    // pushed clear.
    const { BOWL } = await import('./src/setpieces.js');
    window.__smokeBowl = true;
    step(30); out.beltBowl = !!SP.bowlInfo; // none in the Meteor Belt, even with it let loose
    into('Grumbleglobe');
    step(30); out.bowlWait = !!SP.bowlInfo; // the planet's still to come: it waits for it
    const keep = () => { E.list.filter((x) => !x.planet).forEach((x) => E.removeEnemy(x)); E.shots.splice(0).forEach((s) => G.scene.remove(s.mesh)); };
    G.objectives.startSiege();
    for (let k = 0; k < 30 * 10 && !SP.bowlInfo; k++) step(1, keep);
    const bw = SP.bowlInfo, gl = SP.bowlGlobe();
    out.bowl = !!bw && !!gl;
    if (bw && gl) {
      const P = gl.C.clone(), cs = Math.cos(bw.yaw), sn = Math.sin(bw.yaw), r = 2.5 * (p.sizeScale || 1);
      step(30, keep);
      const moonGap = Math.min(...gl.parts.filter((x) => x.kind === 'moon').map((x) => Math.hypot(x.mid.x - bw.pos.x, x.mid.z - bw.pos.z)));
      out.bwSite = { off: +Math.hypot(bw.pos.x - P.x, bw.pos.z - P.z).toFixed(1), dy: +(bw.pos.y - P.y).toFixed(1), faces: +((sn * (P.x - bw.pos.x) + cs * (P.z - bw.pos.z)) / Math.hypot(P.x - bw.pos.x, P.z - bw.pos.z)).toFixed(3), you: Math.round(Math.hypot(bw.pos.x - p.pos.x, bw.pos.z - p.pos.z)), ground: Math.round(bw.pos.y - G.terrain.surfaceHeight(bw.pos.x, bw.pos.z)), need: BOWL.rock[1] + BOWL.rock[2] + 40, moonGap: Math.round(moonGap), rock: BOWL.rock[0] };
      // A gadget breaks: the crowd cheers, does the wave and sets fireworks off; the scoreboard follows the planet's bar.
      const c0 = bw.cheers, l0 = bw.launches, hp0 = gl.e.hp;
      gl.e.hp = gl.e.maxHp * 0.4;
      E.breakPart(gl.e, gl.parts.find((x) => x.kind === 'moon' && !x.broken));
      step(2, keep);
      out.bwBreak = { cheers: bw.cheers - c0, launches: bw.launches - l0, wave: !!bw.wave, frac: +bw.frac.toFixed(2), moons: bw.moons, fill: +bw.fill.scale.x.toFixed(2), full: BOWL.board[3] / 2 + 0.4 };
      step(60, keep); // (they go up and burst)
      out.bwBreak.flying = bw.fw.length;
      gl.e.hp = hp0;
      G.objectives.endSiege(); G.objectives.cooldown = 1e9;
      step(2);
      out.bwAfter = { same: SP.bowlInfo === bw, globe: !!SP.bowlGlobe() };
      // Over the crowd, low: a cheer and a wave from where you are, +20 once; again: a cheer, no more points. Too high, none.
      const W = (L) => new V(bw.pos.x + L.x * cs + L.z * sn, bw.pos.y + L.y, bw.pos.z - L.x * sn + L.z * cs);
      const put = (L) => { p.pos.copy(W(L)); p.prevPos?.copy(p.pos); };
      const v0 = p.speed, w0 = p.wind.clone();
      p.wind.set(0, 0, 0); p.gust.set(0, 0, 0);
      const at = (L) => { put(L); p.speed = 0.001; p.gust.set(0, 0, 0); clear(); G.step(1 / 30); };
      const far = new V(0, 60, 230); // out past its open end, near enough that it stays
      const away = () => { for (let k = 0; k < 3; k++) at(far); bw.bumpT = 0; bw.buzzCd = 0; };
      const [r0, , dep, rise] = BOWL.stand, over = new V(0, 5 * rise + 2.2 + 10, -(r0 + 4 * dep + 2));
      hits.length = 0;
      let s0 = G.score, b0 = bw.buzzes;
      away(); at(over);
      out.bwBuzz = { score: G.score - s0, need: BOWL.crowdScore, n: bw.buzzes - b0, wave: bw.wave?.o, hits: hits.length };
      s0 = G.score; away(); at(over);
      out.bwBuzz.again = G.score - s0; out.bwBuzz.n2 = bw.buzzes - b0;
      away(); at(new V(0, 50, over.z)); out.bwBuzz.high = bw.buzzes - b0;
      // Just over their heads, cheering: the fans under you stay down in their seats (they never jump up through you).
      away(); at(new V(0, 6 * rise + 2.2 + 4, over.z)); out.bwBuzz.lift = +Math.max(bw.secs[5].position.y, bw.secs[6].position.y).toFixed(3); out.bwBuzz.cheer = bw.cheerT > 0;
      // Under the scoreboard, between its legs: a fanfare, +30 once, no knock; again: no more.
      const bz = BOWL.board[0];
      const under = () => { away(); for (let w = 9; w >= -15; w -= 1) at(new V(0, 20, bz + w)); };
      s0 = G.score; under();
      out.bwUnder = { score: G.score - s0, need: BOWL.boardScore, n: bw.unders, hits: hits.length };
      s0 = G.score; under(); out.bwUnder.again = G.score - s0; out.bwUnder.n2 = bw.unders; out.bwUnder.hits2 = hits.length;
      // Solid: the rock, the stands' front and back, a board leg, a tower, the blimp and the trophy. One knock each, pushed clear.
      const knock = (L) => {
        away(); hits.length = 0; at(typeof L === 'function' ? L() : L);
        const now = SP.archLocal(bw, new V());
        let more = 0;
        SP.bowlSolid(bw, now, r - 0.05, () => { more++; });
        return { hits: hits.filter((n) => n === BOWL.dmg).length, off: more === 0 };
      };
      out.bwRock = knock(new V(0, -30, BOWL.rock[0] * 0.95));
      out.bwFront = knock(new V(0, 4, -(r0 - 1)));
      out.bwBack = knock(new V(0, 12, -(r0 + BOWL.stand[1] * dep + BOWL.wall[0] + 1)));
      out.bwLeg = knock(new V(BOWL.board[1] + 3, 20, bz));
      out.bwTower = knock(() => new V(bw.towerList[0][0] + 3, 30, bw.towerList[0][1]));
      out.bwBlimp = knock(() => { const c = Math.cos(bw.bpsi), s = Math.sin(bw.bpsi), d = BOWL.blimp[4] + 1; return new V(bw.bx + d * c, bw.by, bw.bz - d * s); });
      out.bwTrophy = knock(new V(3.5, 23, 0));
      // Its blimp goes round, its trophy turns; and its parts.
      const bx0 = bw.bx, bz0 = bw.bz, ta0 = bw.troA;
      for (let k = 0; k < 30; k++) at(far);
      out.bwMove = { blimp: +Math.hypot(bw.bx - bx0, bw.bz - bz0).toFixed(2), loop: +Math.hypot(bw.bx, bw.bz).toFixed(2), speed: +(BOWL.blimp[0] * BOWL.blimp[2]).toFixed(2), trophy: +(bw.troA - ta0).toFixed(3) };
      out.bwParts = { fans: bw.fans, sections: bw.secs.length, towers: bw.heads.length, mortars: bw.mortars.length, dots: bw.dots.length };
      p.speed = v0; p.wind.copy(w0);
    }
    // Planet Pebble: the Pebble Carousel. A giant merry-go-round in the meadow, out ahead once you've been flying a
    // while, its plinth on the ground and the trees under it cleared away. Under its canopy, in one side and out the
    // other, is +30 once (a toot every time); through the brass ring is +20 once (a new ring a few seconds later). The
    // plinth, the column, the canopy's top, a lamp post and the ring's post are solid: one knock, pushed clear; a pole, a
    // rider or the ceiling under the canopy is a soft boing, pushed clear with no harm.
    const { CAROUSEL } = await import('./src/setpieces.js');
    window.__smokeCarousel = true;
    step(30); out.beltCarousel = !!SP.carouselInfo; // none in the Meteor Belt, even with it let loose
    into('Planet Pebble');
    step(30); out.carLater = { none: !SP.carouselInfo, wait: SP.carWait > 0 }; // not under you the moment you arrive
    SP.carWait = 0;
    for (let k = 0; k < 90 && !SP.carouselInfo; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    const ca = SP.carouselInfo;
    out.carousel = !!ca;
    if (ca) {
      const you = Math.round(Math.hypot(ca.pos.x - p.pos.x, ca.pos.z - p.pos.z)); // (how far ahead it came up)
      const spin0 = CAROUSEL.spin, cs = Math.cos(ca.yaw), sn = Math.sin(ca.yaw), r = 2.5 * (p.sizeScale || 1);
      const W = (L) => new V(ca.pos.x + L.x * cs + L.z * sn, ca.pos.y + L.y, ca.pos.z - L.x * sn + L.z * cs);
      const put = (L) => { p.pos.copy(W(L)); p.prevPos?.copy(p.pos); };
      const v0 = p.speed, w0 = p.wind.clone();
      p.wind.set(0, 0, 0); p.gust.set(0, 0, 0);
      const at = (L) => { put(L); p.speed = 0.001; p.gust.set(0, 0, 0); clear(); G.step(1 / 30); };
      const far = new V(0, 60, 200); // out past it, on your side, near enough that it stays
      const away = () => { for (let k = 0; k < 3; k++) at(far); ca.bumpT = 0; };
      away();
      // Its plinth sits on the ground all round (none of it floating), and nothing's left standing under it.
      let gap = 0, sunk = 0;
      for (let k = 0; k < 24; k++) {
        const a = k * Math.PI / 12, R = CAROUSEL.plinth[0], q = W(new V(Math.sin(a) * R, 0, Math.cos(a) * R)), g = G.terrain.surfaceHeight(q.x, q.z) - ca.pos.y;
        gap = Math.max(gap, -CAROUSEL.base - g); sunk = Math.max(sunk, g - CAROUSEL.plinth[1]);
      }
      let props = 0;
      const _m = ca.group.matrix.clone();
      for (const c of G.terrain.chunks.values()) for (const im of c.props?.children || []) {
        if (!im.isInstancedMesh) continue;
        for (let i = 0; i < im.count; i++) {
          im.getMatrixAt(i, _m); const e = _m.elements;
          if (Math.hypot(e[0], e[1], e[2]) > 1e-6 && Math.hypot(e[12] - ca.pos.x, e[14] - ca.pos.z) < CAROUSEL.hide && Math.abs(e[13] - ca.pos.y) < 80) props++;
        }
      }
      out.carSite = { you, gap: +gap.toFixed(2), sunk: +sunk.toFixed(2), sea: +(ca.pos.y - G.world.seaLevel).toFixed(1), props, hidden: ca.hidden.length };
      // Hold it still for the checks: turn it till no pole stands near the line flown under it (z = 20).
      CAROUSEL.spin = 0;
      try {
      const lane = 20, near = (ang) => Math.min(...ca.riders.map((q) => Math.abs(Math.cos(q.a + ang) * q.R - lane)));
      let best = 0;
      for (let k = 0; k < 360; k++) { const a = k * Math.PI / 180; if (near(a) > near(best)) best = a; }
      ca.ang = best;
      out.carLane = +near(best).toFixed(2);
      // Under the canopy, in one side and out the other: a toot, +30 once, no knock; again: a toot, no more.
      const under = () => { away(); for (let x = -70; x <= 70; x += 2) at(new V(x, 27, lane)); };
      hits.length = 0;
      let s0 = G.score;
      under();
      out.carUnder = { score: G.score - s0, need: CAROUSEL.underScore, n: ca.unders, hits: hits.length, toot: ca.tootT > 0 };
      s0 = G.score; under(); out.carUnder.again = G.score - s0; out.carUnder.n2 = ca.unders; out.carUnder.hits2 = hits.length;
      // In and back out the same side: nothing.
      away(); for (let x = -70; x <= -30; x += 2) at(new V(x, 27, lane)); for (let x = -30; x >= -70; x -= 2) at(new V(x, 27, lane)); out.carUnder.back = ca.unders;
      // Through the brass ring along its hole: a chime, +20 once; it's gone a while, then back; through again: no more points.
      const [ra, ringR, ringY] = CAROUSEL.ring, rc = new V(Math.sin(ra) * ringR, ringY, Math.cos(ra) * ringR);
      const ring = () => { away(); for (let w = 14; w >= -14; w -= 2) at(new V(rc.x, rc.y, rc.z + w)); }; // (its hole faces you as you come)
      s0 = G.score; hits.length = 0;
      ring();
      out.carRing = { score: G.score - s0, need: CAROUSEL.ringScore, n: ca.rings, off: !ca.ringOn, hits: hits.length };
      s0 = G.score; ring(); out.carRing.gone = ca.rings; // (no ring to fly through yet)
      for (let k = 0; k < 30 * (CAROUSEL.ring[5] + 1.5); k++) at(far);
      out.carRing.back = ca.ringOn && ca.ringGrow === 1;
      ring(); out.carRing.again = G.score - s0; out.carRing.n2 = ca.rings; out.carRing.hits2 = hits.length;
      // Solid: the plinth, the column, the canopy's top, a lamp post and the ring's post: one knock each, pushed clear. Under
      // the canopy, a pole, a rider and the ceiling: a boing each, no knock, pushed clear.
      const knock = (L) => {
        away(); hits.length = 0; ca.boingT = 0; const b0 = ca.boings; at(typeof L === 'function' ? L() : L);
        const now = SP.archLocal(ca, new V());
        let more = 0;
        SP.carSolid(ca, now, r - 0.05, () => { more++; });
        return { hits: hits.filter((n) => n === CAROUSEL.dmg).length, off: more === 0, boing: ca.boings - b0 };
      };
      const q0 = ca.riders[0], th = () => q0.a + ca.ang;
      out.carPlinth = knock(new V(0, 0.5, CAROUSEL.plinth[0] + 2));
      out.carCore = knock(new V(0, 20, CAROUSEL.core + 1));
      out.carCanopy = knock(new V(0, CAROUSEL.ceil + 1, 40));
      out.carTop = knock(new V(0, CAROUSEL.rim[1] + 1, CAROUSEL.rim[0] + 1.5)); // its rim, from the side (a level touch on top would be a landing)
      out.carPole = knock(() => new V(Math.sin(th()) * q0.R + 1.5, 28, Math.cos(th()) * q0.R));
      out.carRider = knock(() => new V(Math.sin(th()) * (q0.R + 4.5), q0.y + 0.8, Math.cos(th()) * (q0.R + 4.5)));
      out.carLamp = knock(() => { const [lx, gy, lz] = ca.lampList[0]; return new V(lx + 1.5, gy + 6, lz); });
      out.carPost = knock(() => { const [px, gy, pz] = ca.ringPost; return new V(px + 1.5, gy + 10, pz); });
      } finally { CAROUSEL.spin = spin0; } // (let go even if a check above throws)
      // Let go, it turns, its riders bob, its organ plays; and its parts.
      const a0 = ca.ang, ys = new Set(), n0 = ca.notes;
      const q1 = ca.riders[0];
      for (let k = 0; k < 30 * 2; k++) { at(far); ys.add(Math.round(q1.y * 10)); }
      out.carMove = { turn: +(ca.ang - a0).toFixed(3), need: +(spin0 * 2).toFixed(3), bob: ys.size, notes: ca.notes - n0 };
      out.carParts = { riders: ca.riders.length, lamps: ca.lampList.length, pipes: ca.pipes.length };
      p.speed = v0; p.wind.copy(w0);
    }
    // Ringworld: the Spinkeeper. A giant brass gyroscope in the meadow, out ahead once you've been flying a while, its
    // pedestal on the ground and the trees under it cleared away. Its rings tumble on their gimbal pins, then line up
    // facing you and hold: through its open middle then is +40 once (the chord every time); through the middle while it
    // tumbles, touching nothing, is +25 once. The pedestal, the yoke, a ring, a pin and a lamp post are solid: one knock
    // and you're pushed clear; a little planet is a soft boing, and so is a ring just spinning up. It waits to spin up
    // while you're inside it. Let go, it tumbles, eases into line facing you, holds and spins up again.
    const { SPINKEEPER } = await import('./src/setpieces.js');
    window.__smokeSpinkeeper = true;
    into('Ringworld');
    step(2); out.spkLater = { none: !SP.spinkeeperInfo, wait: SP.spkWait > 0 }; // not under you the moment you arrive
    SP.spkWait = 0;
    for (let k = 0; k < 90 && !SP.spinkeeperInfo; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    const sk = SP.spinkeeperInfo;
    out.spinkeeper = !!sk;
    if (sk) {
      const you = Math.round(Math.hypot(sk.pos.x - p.pos.x, sk.pos.z - p.pos.z));
      const SC = SPINKEEPER, cs = Math.cos(sk.yaw), sn = Math.sin(sk.yaw), r = 2.5 * (p.sizeScale || 1), cy = SC.centre;
      const W = (L) => new V(sk.pos.x + L.x * cs + L.z * sn, sk.pos.y + L.y, sk.pos.z - L.x * sn + L.z * cs);
      const put = (L) => { p.pos.copy(W(L)); p.prevPos?.copy(p.pos); };
      const v0 = p.speed, w0 = p.wind.clone();
      p.wind.set(0, 0, 0); p.gust.set(0, 0, 0);
      const at = (L) => { put(L); p.speed = 0.001; p.gust.set(0, 0, 0); clear(); G.step(1 / 30); };
      const far = new V(0, 60, 200);
      const away = () => { for (let k = 0; k < 3; k++) at(far); sk.bumpT = 0; };
      away();
      let gap = 0, sunk = 0;
      for (let k = 0; k < 24; k++) {
        const a = k * Math.PI / 12, R = SC.pedestal[0], q = W(new V(Math.sin(a) * R, 0, Math.cos(a) * R)), g = G.terrain.surfaceHeight(q.x, q.z) - sk.pos.y;
        gap = Math.max(gap, -SC.base - g); sunk = Math.max(sunk, g - SC.pedestal[1]);
      }
      let props = 0;
      const _m = sk.group.matrix.clone();
      for (const c of G.terrain.chunks.values()) for (const im of c.props?.children || []) {
        if (!im.isInstancedMesh) continue;
        for (let i = 0; i < im.count; i++) {
          im.getMatrixAt(i, _m); const e = _m.elements;
          if (Math.hypot(e[0], e[1], e[2]) > 1e-6 && Math.hypot(e[12] - sk.pos.x, e[14] - sk.pos.z) < SC.hide && Math.abs(e[13] - sk.pos.y) < 80) props++;
        }
      }
      out.spkSite = { you, gap: +gap.toFixed(2), sunk: +sunk.toFixed(2), sea: +(sk.pos.y - G.world.seaLevel).toFixed(1), props, hidden: sk.hidden.length };
      // Hold it still for the checks, at a pose of our choosing.
      const cyc0 = SC.cycle.slice(), spins0 = SC.spins.slice();
      const freeze = (phase, a, pt = 0) => { sk.phase = phase; sk.pt = pt; sk.a = a.slice(); sk.spinFor = 1e9; SP.spkFrames(sk); };
      try {
        SC.cycle[2] = 1e6; SC.spins.fill(0);
        const pass = () => { away(); for (let z = 50; z >= -50; z -= 2) at(new V(0, cy, z)); };
        // Lined up: through the middle, +40 once, no knock; again: the chord, no more points. Through a gap off the middle: nothing.
        freeze('hold', [0, 0, 0, 0]);
        hits.length = 0;
        let s0 = G.score;
        pass();
        out.spkSpot = { score: G.score - s0, need: SC.alignScore, n: sk.spots, hits: hits.length, threads: sk.threads };
        s0 = G.score; pass(); out.spkSpot.again = G.score - s0; out.spkSpot.n2 = sk.spots;
        away(); for (let z = 50; z >= -50; z -= 2) at(new V(20.5, cy, z)); out.spkSpot.side = sk.spots;
        // Tumbling (held at a tilt that leaves the way through clear): through the middle touching nothing, +25 once.
        freeze('spin', [0, 0.5, 0.5, 0.5]);
        hits.length = 0; s0 = G.score;
        pass();
        out.spkThread = { score: G.score - s0, need: SC.threadScore, n: sk.threads, hits: hits.length, spots: sk.spots };
        s0 = G.score; pass(); out.spkThread.again = G.score - s0;
        // Solid parts: one knock each, pushed clear. A little planet: a boing, pushed clear. A ring just spinning up: a boing.
        const knock = (phase, L, pt = 0) => {
          freeze(phase, [0, 0, 0, 0], pt); away(); freeze(phase, [0, 0, 0, 0], pt);
          hits.length = 0; sk.boingT = 0; const b0 = sk.boings; at(typeof L === 'function' ? L() : L);
          const now = SP.archLocal(sk, new V());
          let more = 0;
          SP.spkSolid(sk, now, r - 0.05, () => { more++; });
          return { hits: hits.filter((n) => n === SC.dmg).length, off: more === 0, boing: sk.boings - b0 };
        };
        const c45 = Math.SQRT1_2, R0 = SC.rings[0][0], R2 = SC.rings[2][0];
        out.spkPedestal = knock('hold', new V(0, 2, SC.pedestal[0] + 2.5));
        out.spkYoke = knock('hold', new V(SC.yoke[0] * c45, cy - SC.yoke[0] * c45, SC.yoke[1] + 2));
        out.spkRing = knock('hold', new V(0, cy + R0, 3.4));
        out.spkInner = knock('hold', new V(R2 * Math.cos(2.6), cy + R2 * Math.sin(2.6), 3.4));
        out.spkPin = knock('hold', new V((R0 + SC.yoke[0]) / 2, cy, SC.pin + 2));
        out.spkLamp = knock('hold', () => { const [lx, gy, lz] = sk.lampList[0]; return new V(lx + 1.5, gy + 6, lz); });
        out.spkPlanet = knock('hold', new V(R0 * c45, cy + R0 * c45, SC.planet + 2));
        out.spkSoft = knock('up', new V(0, cy + R0, 3.4), 0.2);
        // Lined up and due to spin up, it waits while you're inside it, then goes.
        freeze('hold', [0, 0, 0, 0], cyc0[2] + 0.5); SC.cycle[2] = cyc0[2];
        at(new V(0, cy, 10)); out.spkWaits = { inside: sk.phase };
        for (let k = 0; k < 30 * (SC.hold + 0.5); k++) at(new V(0, cy, 10));
        out.spkWaits.later = sk.phase;
      } finally { SC.cycle.splice(0, 4, ...cyc0); SC.spins.splice(0, 4, ...spins0); } // (let go even if a check above throws)
      // Let go: it tumbles, eases into line with its middle facing you, holds, and spins up again; its gears turn and tick.
      freeze('spin', [0, 0, 0, 0]); sk.spinFor = 3;
      const g0 = sk.gearA, seen = new Set(), watch = new V(150, 70, 120);
      let lined = null;
      for (let k = 0; k < 30 * 20; k++) {
        at(watch); seen.add(sk.phase);
        if (sk.phase === 'hold' && !lined) {
          const L = SP.archLocal(sk, new V()), face = Math.atan2(L.x, L.z), off = (v) => { const d = ((v % Math.PI) + Math.PI) % Math.PI; return +Math.min(d, Math.PI - d).toFixed(3); };
          lined = { face: off(sk.a[0] - face), rings: sk.a.slice(1).map(off) };
        }
      }
      out.spkMove = { phases: [...seen], lined, counts: sk.counts, aligned: sk.aligned, gears: +(sk.gearA - g0).toFixed(2), ticks: sk.ticks };
      out.spkParts = { planets: sk.planets.length, gears: sk.gears.length, lamps: sk.lampList.length, rings: sk.ringG.length };
      p.speed = v0; p.wind.copy(w0);
    }
    { // let Ringworld's sideways bend ease right out (a few seconds) before the checks after this, which read other lands' bends
      const { AXIS_CURVE: spkBend } = await import('./src/curve.js');
      into('Meteor Belt'); for (let n = 0; n < 60 && Math.abs(spkBend.value) > 1e-7; n++) step(15);
    }
    into('Meteor Belt'); step(30); out.belt = SP.list.length; out.beltCastle = !!SP.castleInfo; out.beltMeteors = SP.meteorList.length; out.beltArches = SP.archList.length; out.beltWhales = SP.whaleList.length; out.beltShrooms = SP.shroomList.length; out.beltMill = !!SP.millInfo; out.beltTrestle = !!SP.trestleInfo; out.beltGumball = !!SP.gumballInfo; out.beltCaravan = !!SP.caravanInfo; out.beltBarn = !!SP.barnInfo; out.beltCan = !!SP.canInfo; out.beltFlock = !!SP.flockInfo; out.beltHarp = !!SP.harpInfo; out.beltStation = !!SP.stationInfo; out.beltNeon = !!SP.neonInfo; out.beltBalloon = !!SP.balloonInfo; out.beltJelly = !!SP.jellyInfo; out.beltWreck = !!SP.wreckInfo; out.beltSaucer = !!SP.saucerInfo; out.beltCoaster = !!SP.coasterInfo; out.beltGondola = !!SP.gondolaInfo; out.beltGiant = !!SP.giantInfo; out.beltGeode = !!SP.geodeInfo; out.beltClock = !!SP.clockInfo; out.beltSpinkeeper = !!SP.spinkeeperInfo;
    window.__smokeBarn = false; // the checks after this one fly the Meadowlands again: no barn in their way
    window.__smokeSaucer = false; // nor a mothership in theirs, should one fly the Alien World
    window.__smokeCoaster = false; // nor a roller coaster, should one fly Blockland
    window.__smokeGondola = false; // nor a sky gondola, should one fly the Sky Islands
    window.__smokeGiant = false; // nor a sleeping giant, should one fly the Hollow Peaks
    window.__smokeGeode = false; // nor a singing geode, should one fly the Crystal Caverns
    window.__smokeClock = false; // nor a clock tower, should one fly Metropolis
    window.__smokeCafe = false; // nor a café, should one fly the Meteor Belt
    window.__smokeBowl = false; // nor a stadium, should one fly Grumbleglobe
    window.__smokeCarousel = false; // nor a carousel, should one fly Planet Pebble
    window.__smokeSpinkeeper = false; // nor a gyroscope, should one fly Ringworld
    p.damage = damage;
    p.god = god;
    E.spawnTimer = timer;
    G.score = score;
    G.zones.enter(0);
    return out;
  });

  // The two newest lands (hollowtemple.js). Haunted Hollow: the Lantern Tree stands on the ground ahead; through its
  // hollow trunk is +30 once, the trunk is solid (one knock, pushed clear), buzzing a ghost is +10 and spins it, and its
  // lanterns swing and ghosts circle. Lost Temple: a stone rolls out of the shrine, down the stairs, along the
  // causeway and into the pit; through the shrine is +30 once; the temple and a stone are solid; a close clean pass is
  // +15. Neither shows up in another land. A plain expression, so it takes no seed from the checks after it.
  report.hollowTemple = await page.evaluate(`(${async () => {
    const G = window.G, p = G.player, E = G.enemies, HT = G.zones.hollowTemple, out = {};
    const { ZONES } = await import('./src/zones.js');
    const { LANTERN, TEMPLE } = await import('./src/hollowtemple.js');
    const step = (n) => { for (let k = 0; k < n; k++) G.step(1 / 30); };
    const god = p.god, damage = p.damage, timer = E.spawnTimer, score = G.score, cool = G.objectives.cooldown;
    let hits = [];
    p.god = true; p.damage = function (n) { hits.push(n); };
    E.spawnTimer = 1e9;
    const clear = () => { E.list.slice().forEach((x) => E.removeEnemy(x)); E.shots.splice(0).forEach((s) => G.scene.remove(s.mesh)); };
    const into = (name) => { G.zones.enter(ZONES.findIndex((z) => z.name === name)); G.objectives.cooldown = 1e9; clear(); };
    const find = (k) => { for (let n = 0; n < 60 && !HT[k]; n++) { step(15); p.pos.addScaledVector(p.forward, 40); } return HT[k]; };
    const V = p.pos.constructor, w = new V(), loc = new V();
    const { CURVE, AXIS_CURVE, CURVE_AXIS } = await import('./src/curve.js');
    out.rows = []; // the same per-zone readings as the "every zone loads" loop, which leaves these two lands to this check
    const row = () => {
      step(90);
      const z = G.zones.current, pp = p.pos, ground = G.terrain.surfaceHeight(pp.x, pp.z), roof = G.terrain.ceilingHeight(pp.x, pp.z);
      out.rows.push({
        name: z.name, ground: Math.round(ground), asteroids: G.zones.asteroids.list.length,
        roof: Number.isFinite(roof) ? Math.round(roof) : null, gap: Number.isFinite(roof) ? Math.round(roof - ground) : null,
        planeUnderRoof: pp.y < roof, curve: +(CURVE.value * 1e4).toFixed(2),
        axisCurve: +(AXIS_CURVE.value * 1e4).toFixed(2), axis: [CURVE_AXIS.value.x, CURVE_AXIS.value.y], sea: G.world.seaLevel,
      });
    };
    window.__smokeHollow = true; window.__smokeTemple = true;
    out.zones = ZONES.slice(-2).map((z) => `${z.name}:${z.setPiece}`).join();
    into('Meadowlands'); step(30); out.meadow = !!(HT.tree || HT.temple);
    // ---- Haunted Hollow
    into('Haunted Hollow'); row();
    const tr = find('tree');
    out.tree = !!tr;
    if (tr) {
      const at = (x, y, z) => p.pos.copy(HT.world(tr, x, y, z, w));
      out.treeSunk = +(G.terrain.surfaceHeight(tr.pos.x, tr.pos.z) - tr.pos.y).toFixed(2);
      const sw0 = tr.lanterns[0].swing.rotation.z, a0 = tr.ghosts[0].a;
      p.pos.set(tr.pos.x + 600, tr.pos.y + 300, tr.pos.z); step(30);
      out.treeMoves = { swing: Math.abs(tr.lanterns[0].swing.rotation.z - sw0) > 1e-3, orbit: tr.ghosts[0].a - a0 > 0.1 };
      const mid = (LANTERN.hole[0] + LANTERN.hole[1]) / 2;
      let s0 = G.score; hits = []; tr.prevZ = null;
      for (let z = 40; z >= -40; z -= 4) { at(0, mid, z); HT.updateTree(0); }
      out.hollow = { score: G.score - s0, hits: hits.length, threaded: tr.threaded, x: Math.abs(HT.local(tr, loc).x) < 1 };
      s0 = G.score; tr.prevZ = null;
      for (let z = -40; z <= 40; z += 4) { at(0, mid, z); HT.updateTree(0); }
      out.hollowAgain = G.score - s0;
      hits = []; tr.bumpT = 0;
      const R = HT.trunkR(60);
      at(0, 60, R - 2); HT.updateTree(0);
      HT.local(tr, loc);
      out.trunk = { hits: hits.length, clear: Math.hypot(loc.x, loc.z) >= R + 2 };
      const gh = tr.ghosts[0]; gh.boopT = 0; s0 = G.score; hits = [];
      HT.ghostPos(tr, gh, loc); at(loc.x + 3, loc.y, loc.z); HT.updateTree(0);
      out.boop = { score: G.score - s0, spin: gh.spinT > 0, hits: hits.length };
    }
    // ---- Lost Temple
    into('Lost Temple'); row();
    const tp = find('temple');
    out.temple = !!tp && !HT.tree;
    if (tp) {
      const at = (x, y, z) => p.pos.copy(HT.world(tp, x, y, z, w));
      out.templeSunk = +(G.terrain.surfaceHeight(tp.pos.x, tp.pos.z) - tp.pos.y).toFixed(2);
      const top = HT.topY, b = tp.balls[0];
      tp.balls.forEach((o) => { o.state = 'wait'; o.t = 99; o.mesh.visible = false; });
      b.t = 0;
      at(400, 300, -400); hits = [];
      const roll = { started: false, glow: false, ys: [], zs: [], sank: false, back: false };
      for (let k = 0; k < 30 * 40 && !roll.back; k++) {
        HT.updateTemple(1 / 30);
        if (b.state === 'roll') { roll.started = true; roll.ys.push(b.mesh.position.y); roll.zs.push(b.mesh.position.z); }
        if (tp.glowT > 0) roll.glow = true;
        if (b.state === 'sink') roll.sank = true;
        if (roll.sank && b.state === 'wait') roll.back = true;
      }
      out.roll = {
        started: roll.started, glow: roll.glow, sank: roll.sank, back: roll.back, hits: hits.length,
        topY: +(roll.ys[0] - top).toFixed(1), drop: +(roll.ys[0] - Math.min(...roll.ys)).toFixed(1), far: +Math.max(...roll.zs).toFixed(1),
        need: TEMPLE.half + TEMPLE.causeway - 10, outwards: roll.zs.every((z, k) => !k || z >= roll.zs[k - 1] - 1e-6),
      };
      let s0 = G.score; hits = []; tp.prevZ = null;
      for (let z = 20; z >= -20; z -= 2) { at(0, top + TEMPLE.shrine.openH / 2, z); HT.updateTemple(0); }
      out.shrine = { score: G.score - s0, hits: hits.length, threaded: tp.threaded };
      s0 = G.score; tp.prevZ = null;
      for (let z = -20; z <= 20; z += 2) { at(0, top + TEMPLE.shrine.openH / 2, z); HT.updateTemple(0); }
      out.shrineAgain = G.score - s0;
      hits = []; tp.bumpT = 0;
      at(30, 6, TEMPLE.half - 3); HT.updateTemple(0);
      HT.local(tp, loc);
      out.wall = { hits: hits.length, clear: Math.abs(loc.z) >= TEMPLE.half || loc.y >= TEMPLE.tierH };
      // A stone on the causeway: touching it knocks you clear; passing close and clean is a dodge.
      b.state = 'roll'; b.s = 200; b.hit = false; b.dodged = false; b.mesh.visible = true;
      HT.updateTemple(0);
      const bp = b.mesh.position.clone();
      hits = []; tp.bumpT = 0; s0 = G.score;
      at(bp.x + TEMPLE.ball + 1, bp.y, bp.z); HT.updateTemple(0);
      HT.local(tp, loc);
      out.stone = { hits: hits.length, clear: loc.distanceTo(bp) >= TEMPLE.ball + 2.4, score: G.score - s0 };
      b.hit = false; b.dodged = false; s0 = G.score; hits = [];
      at(bp.x + TEMPLE.ball + 8, bp.y, bp.z); HT.updateTemple(0);
      out.dodge = { score: G.score - s0, hits: hits.length, again: (HT.updateTemple(0), G.score - s0) };
      b.state = 'wait'; b.t = 99; b.mesh.visible = false;
    }
    window.__smokeHollow = false; window.__smokeTemple = false;
    p.damage = damage; p.god = god; E.spawnTimer = timer; G.score = score; G.objectives.cooldown = cool;
    G.zones.enter(0);
    return out;
  }})()`);
  report.zones.push(...(report.hollowTemple.rows || []));

  // Thermals: rising warm air over Canyon Country and Volcano Land (no other land). A column on dry ground lifts you
  // hard, eased in (strongest at the core, nothing outside it), "+10 Riding the thermal!" once per column after 1.2 s;
  // over the volcanoes a column never stands within 120 m of a fire geyser. Each lives a while: born small and weak,
  // it grows, wanders across the ground, then fades (its lift with it) and goes.
  await probe('thermals');
  report.thermals = await page.evaluate(async () => {
    const G = window.G, p = G.player, E = G.enemies, TH = G.zones.thermals, out = {};
    const { ZONES } = await import('./src/zones.js');
    const { THERMAL } = await import('./src/thermals.js');
    const zi = (n) => ZONES.findIndex((z) => z.name === n);
    const god = p.god, timer = E.spawnTimer;
    E.spawnTimer = 1e9;
    G.powerups.active.clear();
    const clear = () => { E.list.slice().forEach((x) => E.removeEnemy(x)); E.shots.splice(0).forEach((s) => G.scene.remove(s.mesh)); };
    const step = (n, f) => { for (let k = 0; k < n; k++) { f?.(); G.step(1 / 30); } };
    const into = (name) => { G.zones.enter(zi(name)); G.objectives.cooldown = 1e9; clear(); p.god = true; };
    const seek = () => { for (let k = 0; k < 40 && TH.columns.length < 2; k++) { step(15); p.pos.addScaledVector(p.forward, 40); } };
    into('Meadowlands'); step(60); out.meadow = TH.columns.length;
    into('Volcano Land'); seek();
    const vents = G.zones.setPieces.geysers;
    out.ash = TH.columns.length;
    out.ashDry = TH.columns.every((c) => c.y + 2 >= G.world.seaLevel + THERMAL.dry - 0.01);
    out.ventGap = Math.min(1e9, ...TH.columns.flatMap((c) => vents.map((v) => Math.hypot(v.mouth.x - c.x, v.mouth.z - c.z))));
    into('Canyon Country'); seek();
    out.canyon = TH.columns.length;
    out.hawks = TH.columns[0]?.hawks.length ?? 0;
    const c = TH.columns[0];
    if (c) {
      // Park the plane in the core, level, 60 m up: the lift eases in, then carries it; +10 once after 1.2 s.
      // The same 2 s parked well clear of it first, from the same attitude: how far the plane goes up or down on its
      // own, so the rise below is what the thermal adds.
      // Born small: barely any lift yet. Then grown (as if 10 s old, with plenty of life left).
      c.age = 0; step(1); out.bornSize = +c.size.toFixed(3); out.bornLift = +TH.liftAt(c, c.x, c.y + 60, c.z).toFixed(2);
      c.age = THERMAL.grow + 1; c.life = c.age + 300; step(1);
      out.grownLift = +TH.liftAt(c, c.x, c.y + 60, c.z).toFixed(1);
      const y0 = c.y + 60;
      p.landed = null; p.maneuver = null;
      // Level first (the plane comes in from the checks before with whatever attitude they left), and the reference
      // spot is the first way round the column where the ground is well below: in Canyon Country a wall beside the
      // column could carry the parked plane up on its own, and the rise below would come out short.
      p.quat.setFromAxisAngle(new p.pos.constructor(0, 1, 0), Math.atan2(-p.forward.x, -p.forward.z)); p.updateAxes();
      const q0 = p.quat.clone(), v0 = p.speed, off = THERMAL.radius + 60;
      const side = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => k * Math.PI / 4).find((a) => G.terrain.surfaceHeight(c.x + off * Math.cos(a), c.z + off * Math.sin(a)) < y0 - 30) ?? 0;
      const rx = c.x + off * Math.cos(side), rz = c.z + off * Math.sin(side);
      p.pos.set(rx, y0, rz);
      step(60, () => { p.pos.x = rx; p.pos.z = rz; clear(); });
      out.own = p.pos.y - y0;
      p.quat.copy(q0); p.updateAxes(); p.speed = v0;
      const s0 = G.score;
      p.pos.set(c.x, y0, c.z);
      const park = () => { p.pos.x = c.x; p.pos.z = c.z; clear(); };
      step(3, park); out.early = TH.lift;
      const spun0 = TH.spun, yaw0 = Math.atan2(p.forward.x, p.forward.z);
      step(27, park); out.full = TH.lift; out.score1s = G.score - s0;
      // The swirl turns you gently round with it (about 30 degrees a second at full lift), and the wings stay near level.
      out.spun = +(TH.spun - spun0).toFixed(3);
      out.turned = +Math.abs(Math.atan2(Math.sin(Math.atan2(p.forward.x, p.forward.z) - yaw0), Math.cos(Math.atan2(p.forward.x, p.forward.z) - yaw0))).toFixed(3);
      out.bank = +Math.abs(p.bank()).toFixed(3);
      step(30, park); out.score = G.score - s0;
      out.rise = p.pos.y - y0 - out.own;
      c.ride = 0; step(60, park); out.again = G.score - s0; // once per column
      // Beside the column: the lift eases away to nothing.
      const park2 = () => { p.pos.x = c.x + THERMAL.radius + 6; p.pos.z = c.z; p.pos.y = y0; clear(); };
      step(45, park2); out.outside = TH.lift;
      const sp = TH.spun; step(15, park2); out.spinOutside = +(TH.spun - sp).toFixed(4);
      out.moving = (() => { const a = c.points.geometry.attributes.position.getY(5); step(3, park2); return Math.abs(c.points.geometry.attributes.position.getY(5) - a) > 0.01; })();
      // It wanders, then fades: its lift halves halfway through the fade and it's gone at the end.
      const x0 = c.x, z0 = c.z;
      step(90, park2); out.drift = +Math.hypot(c.x - x0, c.z - z0).toFixed(1);
      c.life = c.age; step(Math.round(THERMAL.fadeOut * 15), park2);
      out.fadeLift = +TH.liftAt(c, c.x, c.y + 60, c.z).toFixed(1);
      step(Math.round(THERMAL.fadeOut * 15) + 30, park2); out.gone = !TH.columns.includes(c);
    }
    // Twisters (same call, so no later check's seed moves): the Dune Sea has a roaming tornado, other lands none. It
    // roams the dunes; an enemy it catches is whirled round, flung out falling (+15) and crashes for your kill; you,
    // flown into it, are carried round, spun and thrown well clear (+20 once per twister), and it can catch you again
    // once its cooldown is over (no second +20). Dying down, it goes.
    const { TWISTER } = await import('./src/tornadoes.js');
    const TW = G.zones.twisters, tw = {};
    out.tw = tw;
    tw.canyon = TW.list.length + (TW.on ? 1 : 0);
    into('Dune Sea');
    for (let k = 0; k < 40 && !TW.list.length; k++) { step(15); p.pos.addScaledVector(p.forward, 40); }
    tw.dune = TW.list.length;
    const t = TW.list[0];
    if (t) {
      t.age = TWISTER.grow + 1; t.life = t.age + 300; E.calmTimer = 0;
      const far = () => { p.pos.set(t.x + 350, t.y + 150, t.z); clear(); };
      step(1, far);
      const x0 = t.x, z0 = t.z, y5 = t.points.geometry.attributes.position.getY(5);
      step(120, far); // (4 s: a twister that meets the water's edge turns away first, so 2 s could catch it mid-turn)
      tw.roam = +Math.hypot(t.x - x0, t.z - z0).toFixed(1);
      tw.whirl = Math.abs(t.points.geometry.attributes.position.getY(5) - y5) > 0.01;
      // An enemy in the funnel: caught, then flung out falling, then down for your kill.
      const parkFar = () => { p.pos.set(t.x + 350, t.y + 150, t.z); };
      const b = TW.bend(t, 120 / TWISTER.height, G.time);
      const s0 = G.score, kills0 = G.stats.kills, tossed0 = TW.tossed;
      const e = E.spawn('ufo', p.pos.clone().set(t.x + b.x, t.y + 120, t.z + b.z), { quiet: true });
      step(2, parkFar); tw.caught = TW.caught.some((k) => k.e === e);
      step(45, parkFar); tw.falling = e.state === 'falling' && e.twisted; tw.tossed = TW.tossed - tossed0; tw.tossScore = G.score - s0;
      for (let k = 0; k < 300 && !e.dead; k++) step(1, parkFar);
      tw.crashed = e.dead && !!e.paid && G.stats.kills === kills0 + 1; tw.killScore = G.score - s0;
      // You, flown in level at 150 m: carried, spun and thrown well clear.
      clear();
      const into2 = () => {
        const bb = TW.bend(t, 150 / TWISTER.height, G.time);
        p.pos.set(t.x + bb.x + 10, t.y + 150, t.z + bb.z); p.landed = null; p.maneuver = null;
        return { x: t.x + bb.x, z: t.z + bb.z };
      };
      const s1 = G.score, spun0 = TW.spun, y0 = t.y + 150;
      into2();
      step(4); tw.held = TW.held === t;
      // The throw's own carry, outward from the funnel over the second after it (your own flying left out of it,
      // since where your nose points after the spin is up to you), and you are out of the funnel by then.
      const thrown0 = TW.thrown;
      let ux = 0, uz = 0, outward = 0, after = -1;
      for (let k = 0; k < 120 && (k < 71 || (after >= 0 && after < 30)); k++) { // (a second past the throw)
        const fx = TW.fling.x, fz = TW.fling.z;
        step(1);
        if (after >= 0 && after < 30) { outward += (fx * ux + fz * uz) / 30; after++; }
        if (after < 0 && TW.thrown > thrown0) {
          const bt = TW.bend(t, Math.max(0, (p.pos.y - t.y) / TWISTER.height), G.time);
          const rx = p.pos.x - t.x - bt.x, rz = p.pos.z - t.z - bt.z, r = Math.hypot(rx, rz) || 1;
          ux = rx / r; uz = rz / r; outward = (TW.fling.x * ux + TW.fling.z * uz) / 30; after = 1;
        }
        if (after === 30) {
          tw.clear = !TW.inside(t, p.pos.x, p.pos.y, p.pos.z);
          const kk = TW.scale(t), th = (p.pos.y - t.y) / (TWISTER.height * kk), bc = TW.bend(t, th, G.time);
          tw.clearBy = +(Math.hypot(p.pos.x - t.x - bc.x * kk, p.pos.z - t.z - bc.z * kk) - (TW.radius(th) * kk + TWISTER.grab)).toFixed(1);
        }
      }
      tw.thrown = TW.thrown; tw.throwV = +(TW.lastThrow || 0).toFixed(1); tw.flung = +outward.toFixed(1);
      tw.rose = +(p.pos.y - y0).toFixed(1); tw.spun = +(TW.spun - spun0).toFixed(2); tw.youScore = G.score - s1;
      step(150, far); // the cooldown passes, out of its reach
      tw.level = +Math.abs(p.bank()).toFixed(3);
      into2(); step(75); tw.again = TW.thrown; tw.onceScore = G.score - s1;
      // It dies down and goes.
      t.life = t.age; step(Math.round(TWISTER.fadeOut * 30) + 30, far); tw.gone = !TW.list.includes(t);
    }
    p.god = god; E.spawnTimer = timer;
    G.zones.enter(0);
    return out;
  });

  // A clock that jumps back mid-flight (the fake April-1 clock below sets performance.now() back to about 0): live
  // frames keep running across it, never step time backwards, and the plane stays finite. Two frames always run
  // after the jump, so this doesn't depend on whether the reload wins the race.
  await page.evaluate(() => { window.__smokeFrames.hold = false; }); // live frames again: the clock checks below need them
  const jump0 = await page.evaluate(() => {
    const G = window.G, dm = G.devmenu, update = dm.update.bind(dm);
    window.framesSeen = 0;
    dm.update = () => { window.framesSeen++; update(); }; // frame() calls it once a frame, paused or not
    try { sessionStorage.setItem('smokeRealDate', '1'); } catch { /* no storage */ } // the reload below boots on the clock's date
    return { paused: G.paused, time: G.time, perf: performance.now() };
  });
  // Found secrets survive a reload. The reload pretends it's April 1, so the boot-time date check runs too.
  await page.clock.setFixedTime(new Date('2026-04-01T10:00:00'));
  L.clockJump = await page.evaluate(async (j) => {
    const G = window.G, p = G.player;
    window.framesSeen = 0;
    for (let k = 0; k < 200 && window.framesSeen < 3; k++) await new Promise((r) => setTimeout(r, 20));
    return { ...j, frames: window.framesSeen, perfAfter: performance.now(), timeAfter: G.time, speed: p.speed, finite: [p.speed, p.pos.x, p.pos.y, p.pos.z, G.time].every(Number.isFinite) };
  }, jump0);
  await page.reload();
  await page.waitForFunction(() => window.G && window.G.secrets, null, { timeout: 30000 });
  S.reloaded = await page.evaluate(() => ({
    found: window.G.secrets.found.size, holiday: window.G.secrets.holiday, logo: document.getElementById('logo').textContent,
    rank: window.G.progress.rank, count: document.getElementById('secrets-count').textContent,
  }));
  L.furthestTitle = await page.evaluate(async () => ({ text: document.getElementById('furthest').textContent, name: (await import('./src/zones.js')).ZONES[1].name, shown: document.getElementById('furthest').checkVisibility() }));

  // Desktop (Electron) build: a fake window.landedDesktop bridge, injected before the game boots, shows Quit and
  // Fullscreen on the title and pause cards, and they call the bridge. A second, short-lived context.
  const desk = {};
  {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 640 } });
    await ctx.addInitScript(() => {
      window.desktopCalls = [];
      window.landedDesktop = { isDesktop: true, platform: 'linux', quit: () => window.desktopCalls.push('quit'), toggleFullscreen: () => window.desktopCalls.push('fs') };
    });
    const dp = await guard(await ctx.newPage());
    await dp.goto(origin + '/');
    await dp.waitForFunction(() => window.G && window.G.step, null, { timeout: 30000 });
    await dp.evaluate(() => { window.G.finds.off = true; }); // no surprise hidden finds while other systems are measured
    desk.titleShown = await dp.isVisible('#title-quit') && await dp.isVisible('#title-fullscreen');
    await dp.click('#title-fullscreen');
    await dp.click('#title-quit');
    desk.titleCalls = await dp.evaluate(() => window.desktopCalls.join());
    desk.blurred = await dp.evaluate(() => !document.activeElement?.matches('button'));
    await dp.click('#start');
    await dp.keyboard.press('KeyP');
    desk.pauseShown = await dp.isVisible('#pause-quit');
    await dp.click('#pause-quit');
    desk.pauseCalls = await dp.evaluate(() => window.desktopCalls.join());
    await ctx.close();
  }

  // Steam Cloud saves (cloudsave.js): a fake Steam bridge with a cloud copy newer than this computer's last sync. At boot
  // the cloud copy replaces the local save before the game reads it (coins 77, not 5; a local-only entry is dropped; a
  // non-game entry in the file is ignored). A change is sent as a newer snapshot with every landed entry and no marker.
  const cloud = {};
  {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 640 } });
    await ctx.addInitScript(() => {
      window.__cloudFile = JSON.stringify({ v: 1, at: 2000, keys: { 'landed.coins': '77', 'landed.lesson': '1', 'evil': 'x' } });
      window.__cloudSaves = [];
      window.landedDesktop = { isDesktop: true, platform: 'linux', quit() {}, toggleFullscreen() {}, steam: { unlock() {}, sync() {}, stats() {},
        cloud: { load: () => window.__cloudFile, save: (t, now) => { window.__cloudSaves.push({ t, now }); return true; } } } };
      if (localStorage.getItem('landed.cloud') === null) {
        localStorage.setItem('landed.cloud', JSON.stringify({ at: 1000 }));
        localStorage.setItem('landed.coins', '5');
        localStorage.setItem('landed.only-here', '1');
      }
    });
    const cp = await guard(await ctx.newPage());
    await cp.goto(origin + '/');
    await cp.waitForFunction(() => window.G && window.G.step && window.G.cloudSave, null, { timeout: 30000 });
    Object.assign(cloud, await cp.evaluate(() => {
      const C = window.G.cloudSave;
      const boot = { on: C.on, took: C.took, coins: localStorage.getItem('landed.coins'), onlyHere: localStorage.getItem('landed.only-here'), evil: localStorage.getItem('evil'),
        mark: JSON.parse(localStorage.getItem('landed.cloud')).at };
      localStorage.setItem('landed.coins', '80');
      const sentBefore = window.__cloudSaves.length, ok = C.flush(true), again = C.flush(true);
      const last = JSON.parse(window.__cloudSaves.at(-1)?.t || 'null');
      return { boot, ok, again, sentBefore, now: window.__cloudSaves.at(-1)?.now, v: last?.v, newer: last?.at > 2000, coins: last?.keys['landed.coins'],
        noMark: last && !('landed.cloud' in last.keys) && !('evil' in last.keys), allLanded: last && Object.keys(last.keys).every((k) => k.startsWith('landed')),
        mark: JSON.parse(localStorage.getItem('landed.cloud')).at === last?.at };
    }));
    await ctx.close();
  }

  // Back to the main menu: Escape pauses, 🏠 MAIN MENU on the pause card goes back to the title card with nothing
  // running; TAKE OFF starts a fresh run; on Game Over the same button goes back to the title too. On a touchscreen the
  // ⏸ button pauses. A short-lived context of its own.
  const home = {};
  {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 640 } });
    const mp = await guard(await ctx.newPage());
    await mp.goto(origin + '/');
    await mp.waitForFunction(() => window.G && window.G.step, null, { timeout: 30000 });
    await mp.evaluate(() => { window.G.finds.off = true; });
    const look = () => mp.evaluate(() => {
      const G = window.G, vis = (id) => !document.getElementById(id).classList.contains('hidden');
      return { started: G.started, paused: G.paused, over: G.gameOver, title: vis('title'), pause: vis('pause'), gameover: vis('gameover'), score: G.score, lives: G.player.lives };
    });
    await mp.click('#start');
    await mp.evaluate(() => { const G = window.G; for (let i = 0; i < 60; i++) G.step(1 / 60); G.score = 1234; });
    await mp.keyboard.press('Escape');
    home.paused = await look();
    home.btnShown = await mp.isVisible('#pause-menu');
    await mp.click('#pause-menu');
    home.title = await look();
    await mp.click('#start');
    home.flying = await look();
    await mp.evaluate(() => { const G = window.G; G.score = 50; G.player.lives = 1; G.player.crash('ground'); });
    await mp.waitForFunction(() => { const G = window.G; for (let i = 0; i < 30 && !G.gameOver; i++) G.step(1 / 30); return G.gameOver; }, null, { timeout: 20000 }).catch(() => {});
    home.over = await look();
    home.overBtn = await mp.isVisible('#go-menu');
    if (home.overBtn) await mp.click('#go-menu');
    home.overTitle = await look();
    // Touch: the ⏸ button shows once the screen is touched and opens the pause card.
    await mp.click('#start');
    await mp.evaluate(() => document.body.classList.add('touch'));
    home.touchShown = await mp.isVisible('#t-pause');
    await mp.click('#t-pause');
    home.touchPaused = await look();
    await ctx.close();
  }

  // Hangar and Lore shelf (hangar.js): a fresh context with 5 hidden coins and one note read. The title card's
  // buttons show both; Dart (3 coins) is bought and flown at once, Twin Hornet (12) is out of reach; Enter in a panel
  // doesn't take off and Escape closes it; the plane and wallet survive a reload; the Lore shelf shows the read note,
  // "???" for the rest and the last page sealed; then the Dart takes off and flies.
  const shop = {};
  {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 640 } });
    await ctx.addInitScript(() => {
      if (localStorage.getItem('landed.coins') === null) { localStorage.setItem('landed.coins', '5'); localStorage.setItem('landed.lore', '["dent"]'); }
    });
    const hp = await guard(await ctx.newPage());
    await hp.goto(origin + '/');
    await hp.waitForFunction(() => window.G && window.G.step && window.G.hangar, null, { timeout: 30000 });
    await hp.evaluate(() => { window.G.finds.off = true; }); // no surprise hidden finds while other systems are measured
    const btns = () => hp.evaluate(() => [...document.querySelectorAll('#title .menu-btn')].map((b) => b.textContent));
    shop.title = await btns();
    shop.overButtons = await hp.evaluate(() => document.querySelectorAll('#gameover .menu-btn').length);
    await hp.click('#title .menu-btn >> nth=0');
    const rows = () => hp.evaluate(() => Object.fromEntries([...document.querySelectorAll('#hangar .plane-row')].map((r) => [r.dataset.plane, { text: r.querySelector('button').textContent, off: r.querySelector('button').disabled }])));
    shop.before = { open: await hp.isVisible('#hangar'), rows: await rows() };
    await hp.click('#hangar .plane-row[data-plane="dart"] button');
    shop.after = await hp.evaluate(() => { const G = window.G, p = G.player; return { wallet: G.hangar.wallet, kind: p.model.kind, speed: p.baseSpeed, hull: p.maxHealth, regen: p.stats.boostRegen, sub: document.querySelector('#hangar .panel-sub').textContent }; });
    shop.after.rows = await rows();
    // Paint Shop: a fresh save has only Factory Paint (on, showing the plane's own paint); a career best of Level 5
    // unlocks five; a locked livery can't be picked; Storm Chaser paints the Dart at once with no glow; at Level 11
    // Phoenix glows, and Paper Plane after it leaves no glow behind. The best run is saved for the reload below.
    const tiles = () => hp.evaluate(() => Object.fromEntries([...document.querySelectorAll('#hangar .paint-tile')].map((t) => [t.dataset.paint, { on: t.classList.contains('on'), off: t.getAttribute('aria-disabled') === 'true' && t.classList.contains('locked'), text: t.textContent }])));
    const coat = () => hp.evaluate(() => { const m = window.G.player.model.group, acc = [], seen = new Set(); m.traverse((o) => { if (o.material?.emissive && !seen.has(o.material)) { seen.add(o.material); acc.push(o.material.emissive.getHexString()); } }); return { name: window.G.player.skin.name, glow: acc.some((h) => h !== '000000'), head: document.querySelector('#hangar .paint-shop h3').textContent, caption: document.querySelector('#hangar .paint-caption').textContent }; });
    shop.paint = { fresh: await tiles(), freshCoat: await coat() };
    shop.paint.lockedPick = await hp.evaluate(() => window.G.hangar.paint('phoenix'));
    await hp.evaluate(() => { const G = window.G; G.progress.best = { score: 1600, level: 5 }; localStorage.setItem('landed-best', JSON.stringify(G.progress.best)); G.hangar.refresh(); });
    shop.paint.five = await tiles();
    await hp.click('#hangar .paint-tile[data-paint="storm"]');
    shop.paint.storm = { ...(await coat()), tiles: await tiles() };
    await hp.evaluate(() => { const G = window.G; G.progress.best = { score: 14000, level: 11 }; localStorage.setItem('landed-best', JSON.stringify(G.progress.best)); G.hangar.refresh(); });
    await hp.click('#hangar .paint-tile[data-paint="phoenix"]');
    shop.paint.phoenix = await coat();
    await hp.click('#hangar .paint-tile[data-paint="paper"]');
    shop.paint.paper = await coat();
    // Boss Decals (hangar.js): a save with no boss beaten shows only the hint and refuses a pick; two bosses beaten give
    // NONE plus their two badges; a pick puts the badge on both wings, is saved, and moves to another plane's wings.
    shop.decal = await hp.evaluate(() => {
      const G = window.G, H = G.hangar, q = (c) => [...document.querySelectorAll(`#hangar ${c}`)];
      const empty = { tiles: q('.decal-tile').length, refused: !H.decorate('kingDrone'), caption: q('.decal-shop .paint-caption')[0].textContent };
      G.achievements.state.set.bosses.push('kingDrone', 'gooseQueen');
      H.refresh();
      return { empty, tiles: q('.decal-tile').map((t) => t.dataset.decal).join(), head: q('.decal-shop h3')[0].textContent };
    });
    await hp.click('#hangar .decal-tile[data-decal="gooseQueen"]');
    const wings = () => hp.evaluate(() => { const G = window.G, n = []; G.player.model.group.traverse((o) => { if (o.userData.decal) n.push(o.userData.decal); }); return { id: G.hangar.decal, icon: G.player.decal, kind: G.player.model.kind, onPlane: n.join(), on: document.querySelector('#hangar .decal-tile.on')?.dataset.decal, saved: localStorage.getItem('landed.decal') }; });
    shop.decal.picked = await wings();
    await hp.evaluate(() => window.G.hangar.fly('pup'));
    shop.decal.swapped = await wings();
    await hp.evaluate(() => window.G.hangar.fly('dart'));
    await hp.click('#hangar .decal-tile[data-decal="none"]');
    shop.decal.cleared = await wings();
    await hp.keyboard.press('Enter');
    shop.enterStarted = await hp.evaluate(() => window.G.started);
    await hp.keyboard.press('Escape');
    shop.closed = !(await hp.isVisible('#hangar'));
    shop.titleAfter = await btns();
    await hp.reload();
    await hp.waitForFunction(() => window.G && window.G.step && window.G.hangar, null, { timeout: 30000 });
    await hp.evaluate(() => { window.G.finds.off = true; });
    shop.reloaded = await hp.evaluate(() => { const G = window.G; return { selected: G.hangar.selected, kind: G.player.model.kind, wallet: G.hangar.wallet, owned: [...G.hangar.owned].sort().join(), speed: G.player.baseSpeed, livery: G.hangar.livery, skin: G.player.skin.name }; });
    await hp.click('#title .menu-btn >> nth=1');
    shop.lore = await hp.evaluate(() => {
      const r = [...document.querySelectorAll('#lore-book .lore-row')];
      return { open: !document.getElementById('lore-book').classList.contains('hidden'), n: r.length, sub: document.querySelector('#lore-book .panel-sub').textContent,
        dent: r.find((x) => x.dataset.note === 'dent')?.textContent, locked: r.filter((x) => x.classList.contains('locked')).length, last: r.at(-1).textContent };
    });
    await hp.click('#lore-book .panel-back');
    shop.loreClosed = !(await hp.isVisible('#lore-book'));
    await hp.click('#start');
    shop.flight = await hp.evaluate(() => { const G = window.G, p = G.player; for (let k = 0; k < 60; k++) G.step(1 / 30); return { started: G.started, kind: p.model.kind, inScene: !!p.model.group.parent, finite: Number.isFinite(p.pos.x + p.pos.y + p.pos.z), dead: p.dead, skin: p.skin.name }; });
    // A promotion past the career best (Level 11) to Level 12 announces the livery it unlocks.
    shop.newPaint = await hp.evaluate(() => { const G = window.G; G.ui.queue.length = 0; G.progress.level = 11; G.score = 125 * 11 * 12; G.step(1 / 30); return [...G.ui.notes, ...G.ui.queue].some((n) => n.text === '🎨 New paint in the Hangar: Starlight Gold!'); });
    await ctx.close();
  }
  report.shop = shop;

  // Daily Flight (daily.js): a fresh context whose save flew yesterday's flight. The title card's boarding pass names
  // today's land, says it's not flown yet and shows a 2-day streak once flown; DAILY FLIGHT starts in today's land with
  // the HUD pill; trying again gives the same landscape seed and the same objective order; the Game Over card keeps
  // today's best (and says when a try beats it), hides Continue, and FREE FLIGHT goes back to zone 1 with a random world.
  // Every try takes off from the same spot (0, 0) facing the day's heading.
  const daily = {};
  {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 640 } });
    await ctx.addInitScript(() => {
      if (localStorage.getItem('landed-daily') === null) {
        const d = new Date(); d.setDate(d.getDate() - 1);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        localStorage.setItem('landed-daily', JSON.stringify({ [key]: { best: 500, level: 3, runs: 1 }, 'not-a-date': { best: 9 } }));
      }
    });
    const dp = await guard(await ctx.newPage());
    await dp.goto(origin + '/');
    await dp.waitForFunction(() => window.G && window.G.step && window.G.daily, null, { timeout: 30000 });
    await dp.evaluate(() => { window.G.finds.off = true; });
    daily.pass = await dp.evaluate(async () => {
      const m = await import('./src/daily.js'), z = await import('./src/zones.js'), q = (c) => document.querySelector(`#daily ${c}`).textContent;
      const lands = []; for (let k = 0; k < 60; k++) { const d = new Date(2027, 0, 1 + k); lands.push(m.landFor(m.dayKey(d))); }
      return { land: q('.dp-land'), today: z.ZONES[m.landFor(m.dayKey())].name, best: q('.dp-best'), streak: q('.dp-streak'), next: q('.dp-next'), num: q('.dp-num'),
        distinct: new Set(lands).size, repeats: lands.filter((l, k) => k && l === lands[k - 1]).length, siege: lands.some((l) => z.ZONES[l].siege), kept: Object.keys(window.G.daily.days).join() };
    });
    // Today's first objectives: the run's own picks, taken one after another without flying them.
    const flight = () => dp.evaluate(() => {
      const G = window.G, o = G.objectives, types = [];
      for (let k = 0; k < 4; k++) { o.next(); types.push(o.recent[0]); o.current.dispose(G); o.current = null; G.ui.setObjective(null); o.completed++; }
      o.completed = 0;
      return { on: G.daily.on, started: G.started, zone: G.zones.index, heading: +Math.atan2(G.player.forward.x, G.player.forward.z).toFixed(3), near: Math.hypot(G.player.pos.x, G.player.pos.z) < 60, land: G.daily.land, seed: G.world.seed, gap: o.nextBossAt, deck: o.bossDeck.join(), types: types.join(), recent: o.recent.join(),
        badge: !document.getElementById('daily-badge').classList.contains('hidden') && document.getElementById('daily-badge').textContent };
    });
    await dp.click('#daily');
    daily.first = await flight();
    daily.first.steps = await dp.evaluate(() => { const G = window.G, p = G.player; for (let k = 0; k < 60; k++) G.step(1 / 30); return { finite: Number.isFinite(p.pos.x + p.pos.y + p.pos.z), dead: p.dead }; });
    const over = (score) => dp.evaluate((s) => {
      const G = window.G; G.score = s; G.endRun();
      const txt = (id) => document.getElementById(id).textContent;
      return { best: txt('go-best'), again: txt('again'), mode: txt('go-mode'), lines: txt('go-lines'), cont: document.getElementById('go-continue').classList.contains('hidden'),
        saved: JSON.parse(localStorage.getItem('landed-daily'))[G.daily.key], streak: G.daily.streak() };
    }, score);
    daily.over1 = await over(777);
    await dp.click('#again');
    daily.second = await flight();
    daily.over2 = await over(900);
    await dp.click('#go-mode');
    daily.free = await dp.evaluate(() => { const G = window.G; return { on: G.daily.on, zone: G.zones.index, over: G.gameOver, badge: document.getElementById('daily-badge').classList.contains('hidden'), seed: G.world.seed }; });
    await ctx.close();
  }
  report.daily = daily;

  // Run mutators (mutators.js): a 🎲 MUTATORS button on the title and Game Over menus opens a panel whose chips toggle
  // opt-in twists, saved locally; a free flight flies with them (HUD pill), a Daily Flight never does. Gale pushes the
  // plane with a strong crosswind that swings round without warning and gusts, shown by faint streaks in the air; Night
  // Flight darkens the sky and lights enemies up; Swarm Season halves the regular spawn gap; the bonuses add up.
  const mut = {};
  {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 640 } });
    await ctx.addInitScript(() => { localStorage.setItem('landed.lesson', '1'); });
    const mp = await guard(await ctx.newPage());
    await mp.goto(origin + '/');
    await mp.waitForFunction(() => window.G && window.G.step && window.G.mutators, null, { timeout: 30000 });
    await mp.evaluate(() => { window.G.finds.off = true; });
    const chips = () => mp.evaluate(() => ({ n: document.querySelectorAll('#mut-panel .mut-chip').length, on: [...document.querySelectorAll('#mut-panel .mut-chip.on')].map((c) => c.dataset.mut).join(),
      pressed: [...document.querySelectorAll('#mut-panel .mut-chip[aria-pressed="true"]')].length, total: document.querySelector('#mut-panel .mut-total').textContent, saved: localStorage.getItem('landed-mutators'),
      started: window.G.started, open: window.G.mutators.isOpen(), buttons: document.querySelectorAll('.mut-btn').length, label: document.querySelector('#title .mut-btn')?.textContent, titleChips: document.querySelectorAll('#title .mut-chip').length }));
    mut.fresh = await chips();
    await mp.click('#title .mut-btn');
    // Each is bought once with hangar coins: with an empty wallet a chip stays locked.
    await mp.click('#mut-panel .mut-chip[data-mut="gale"]');
    mut.broke = await mp.evaluate(() => ({ owned: window.G.mutators.owned.size, locked: document.querySelectorAll('#mut-panel .mut-chip.locked').length, tag: document.querySelector('#mut-panel .mut-chip[data-mut="gale"] .mut-price').textContent }));
    await mp.evaluate(() => { window.G.hangar.addRushPay(10); window.G.mutators.refresh(); });
    await mp.click('#mut-panel .mut-chip[data-mut="gale"]');
    await mp.click('#mut-panel .mut-chip[data-mut="night"]');
    mut.picked = await chips();
    await mp.focus('#mut-panel .mut-chip[data-mut="swarm"]');
    await mp.keyboard.press('Enter');
    mut.keyed = await chips();
    mut.wallet = await mp.evaluate(() => ({ wallet: window.G.hangar.wallet, hangarBtn: [...document.querySelectorAll('#title .menu-btn')].find((b) => b.textContent.includes('HANGAR'))?.textContent, owned: [...window.G.mutators.owned].sort().join(), locked: document.querySelectorAll('#mut-panel .mut-chip.locked').length }));
    await mp.keyboard.press('Escape');
    mut.closed = await chips();
    await mp.click('#start');
    mut.flight = await mp.evaluate(() => {
      const G = window.G, p = G.player, M = G.mutators;
      p.god = true;
      const sum = (c) => c.r + c.g + c.b;
      for (let k = 0; k < 150; k++) G.step(1 / 30);
      // A shift starts at most 12 s after the last one ends (2.5 s), so 15 s of flight always sees one begin and swing.
      let most = 0, least = Infinity, swung = 0, last = M.shift;
      for (let k = 0; k < 450; k++) {
        G.step(1 / 30); const g = p.gale.length(); most = Math.max(most, g); least = Math.min(least, g);
        if (M.shift && M.shift !== last) swung = Math.max(swung, Math.abs(M.shift.to - M.shift.from));
        last = M.shift;
      }
      const out = { swung: +swung.toFixed(2), most: +most.toFixed(1), least: +least.toFixed(1), streaks: M.streaks.visible && M.streakMat.opacity > 0.1, active: M.active.sort().join(), bonus: +M.bonus.toFixed(2), badge: !document.getElementById('mut-badge').classList.contains('hidden') && document.getElementById('mut-badge').textContent,
        gale: +p.gale.length().toFixed(1), galeY: p.gale.y, night: +M.night.toFixed(2), sunI: +G.sky.sun.intensity.toFixed(2), darker: sum(G.sky.show.top) < sum(G.sky.cur.top) || sum(G.sky.cur.top) < 0.2, finite: Number.isFinite(p.pos.x + p.pos.y + p.pos.z) };
      const E = G.enemies;
      E.clearAll(); // 20 s of Swarm Season may have filled the sky to its cap
      Object.assign(E, { spawnTimer: 0, calmTimer: 0, frenzy: null });
      const before = E.list.length;
      E.maybeSpawn(0.01);
      out.gap = +E.spawnTimer.toFixed(2); out.spawned = E.list.length > before;
      G.step(1 / 30);
      out.lit = E.list.length > 0 && E.list.every((e) => e.mesh.userData.nightLit);
      G.score = 100; M.carry = 0; M.award(100); out.score = G.score;
      G.endRun();
      out.line = document.getElementById('go-lines').textContent;
      out.over = document.querySelectorAll('#mut-panel .mut-chip.on').length; out.overBtn = document.querySelector('#gameover .mut-btn')?.textContent;
      // The other five, armed the way a run arms them: One Life, Overdrive, Boss Fever, Empty Tank and Glass Cannon.
      for (const id of ['glass', 'onelife', 'fever', 'empty', 'overdrive']) M.owned.add(id);
      M.picked = new Set(['glass', 'onelife', 'fever', 'empty', 'overdrive']);
      const O = G.objectives, base = p.baseSpeed;
      O.nextBossAt = O.completed + 7; p.lives = 3;
      M.arm();
      const more = { lives: p.lives, speedUp: +(p.baseSpeed / base).toFixed(2), bossIn: O.nextBossAt - O.completed, bonus: +M.bonus.toFixed(2) };
      p.boost = 1; p.freeBoost = 0; more.boost = p.throttle(1 / 30, { boost: true });
      Object.assign(p, { dead: false, god: false, invuln: 0, dodging: false, health: 100 });
      G.powerups.active?.clear?.();
      p.damage(10); const glassHurt = 100 - p.health;
      M.armed.delete('glass');
      Object.assign(p, { dead: false, invuln: 0, health: 100 });
      p.damage(10); const plainHurt = 100 - p.health;
      more.hurt = +(glassHurt / plainHurt).toFixed(2);
      M.armed.add('glass');
      p.bullets.forEach((b) => G.scene.remove(b.mesh)); p.bullets.length = 0;
      p.fire(); more.shot = p.bullets[0] ? +(p.bullets[0].dmg / p.stats.damage).toFixed(2) : null;
      out.more = more;
      // The developer menu: a button per mutator shows it on or off in this flight and switches it at once, for free
      // (Night Flight is off here: the five above were armed in its place).
      G.devmenu.refresh();
      const db = document.querySelector('#devmenu button[data-mut="night"]');
      out.dev = { n: document.querySelectorAll('#devmenu button[data-mut]').length, label: db.textContent };
      db.click();
      Object.assign(out.dev, { after: db.textContent, on: M.has('night') });
      M.owned.delete('swarm'); M.picked.delete('swarm'); M.armed.delete('swarm');
      const wallet = G.hangar.wallet;
      document.querySelector('#devmenu button[data-mut="swarm"]').click();
      Object.assign(out.dev, { swarm: M.has('swarm'), free: wallet === G.hangar.wallet && M.free.has('swarm') });
      return out;
    });
    await mp.click('#go-mode'); // today's Daily Flight: no mutators
    mut.daily = await mp.evaluate(() => {
      const G = window.G, M = G.mutators;
      for (let k = 0; k < 150; k++) G.step(1 / 30);
      return { on: G.daily.on, active: M.active.length, badge: document.getElementById('mut-badge').classList.contains('hidden'), gale: G.player.gale.length(), night: M.night, lit: G.enemies.list.some((e) => e.mesh.userData.nightLit) };
    });
    await ctx.close();
  }
  report.mut = mut;

  // The Boss Book (bossbook.js) and Boss Rush (bossrush.js). A boss's page stays "???" until it's beaten in a normal
  // flight; Boss Rush is locked until 10 different bosses are beaten (Marathon until 15) and only flies bosses in the
  // book. SPRINT flies 10 (the openers first, then a mix with a sea boss and land bosses), MARATHON every boss beaten.
  // No objectives and no regular enemies in a rush; the clock runs only while a boss is up and stops in the breather; a
  // land boss comes in its own land and the carrier on open sea; Relax Mode stays off; the Game Over card says how far
  // you got (RUSH AGAIN, FREE FLIGHT, no Continue); clearing it saves the best time for its length, which the title card
  // shows, and pays hangar coins by how full the book is.
  const rush = {};
  {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 640 } });
    const rp = await guard(await ctx.newPage());
    await rp.goto(origin + '/');
    await rp.waitForFunction(() => window.G && window.G.step && window.G.rush, null, { timeout: 30000 });
    await rp.evaluate(() => { window.G.finds.off = true; });
    // A fresh save: the book is empty and the rush is locked.
    rush.locked = await rp.evaluate(() => {
      const G = window.G, $ = (id) => document.getElementById(id);
      const book = () => document.querySelector('#title .book-btn')?.textContent;
      const out = { book: book(), sprint: $('rush-sprint').disabled, marathon: $('rush-marathon').disabled, sub: document.querySelector('#rush .rush-sub').textContent, best: $('rush-best').textContent };
      G.flyRush('sprint'); out.flew = G.rush.on || G.started;
      // A boss beaten in a normal flight fills its page (and says so); one "beaten" in a rush never does.
      G.achievements.objective({ type: 'boss', boss: 'kingDrone' });
      out.page = G.bossbook.has('kingDrone'); out.book1 = book();
      G.rush.on = true; G.achievements.objective({ type: 'boss', boss: 'gooseQueen' }); G.rush.on = false;
      out.rushPage = G.bossbook.has('gooseQueen');
      return out;
    });
    await rp.click('#title .book-btn');
    rush.book = await rp.evaluate(async () => {
      const { BOSSES } = await import('./src/enemies.js');
      const rows = [...document.querySelectorAll('#boss-book .boss-page')];
      const row = (k) => rows.find((r) => r.dataset.boss === k);
      const out = { open: !document.getElementById('boss-book').classList.contains('hidden'), rows: rows.length, total: Object.keys(BOSSES).length,
        locked: rows.filter((r) => r.classList.contains('locked')).length, drone: row('kingDrone')?.textContent || '', goose: row('gooseQueen')?.textContent || '',
        sub: document.querySelector('#boss-book .panel-sub').textContent, globe: !!row('grumbleglobe')?.classList.contains('locked') };
      out.droneName = out.drone.includes(BOSSES.kingDrone.name) && out.drone.includes(BOSSES.kingDrone.desc);
      out.gooseHidden = out.goose.includes('???') && !out.goose.includes('Goose');
      document.querySelector('#boss-book .panel-back').click();
      out.closed = document.getElementById('boss-book').classList.contains('hidden');
      return out;
    });
    // Ten bosses beaten (as the developer menu does it): Sprint opens, Marathon (15) stays locked, and the rush flies
    // only those ten.
    rush.title = await rp.evaluate(async () => {
      const G = window.G, m = await import('./src/bossrush.js'), { BOSSES } = await import('./src/enemies.js');
      const ten = ['kingDrone', 'gooseQueen', 'megaUfo', 'thunder', 'blimpBaron', 'jellyEmpress', 'sunBeetle', 'carrier', 'lavaSerpent', 'octopus'];
      G.achievements.state.set.bosses = [...ten]; G.achievements.save(); G.rush.refresh(); G.bossbook.refresh();
      const pool = Object.keys(BOSSES), sprints = [], all = m.lineup('marathon', pool);
      for (let k = 0; k < 20; k++) sprints.push(m.lineup('sprint', pool));
      const ok = sprints.every((l) => l.length === 10 && l[0] === 'kingDrone' && l[1] === 'gooseQueen' && new Set(l).size === 10 && l.every((b) => BOSSES[b])
        && l.some((b) => BOSSES[b].sea || BOSSES[b].swim) && l.filter((b) => BOSSES[b].lands).length >= 3);
      const mine = m.lineup('sprint', ten), $ = (id) => document.getElementById(id);
      return { best: $('rush-best').textContent, pay: $('rush-pay').textContent, ok, varied: new Set(sprints.map((l) => l.join())).size > 1,
        all: all.length === pool.length && new Set(all).size === all.length && all[0] === 'kingDrone',
        mine: mine.length === 10 && mine.every((b) => ten.includes(b)) && mine[0] === 'kingDrone', sprint: $('rush-sprint').disabled, marathon: $('rush-marathon').disabled,
        marathonText: $('rush-marathon').textContent, book: document.querySelector('#title .book-btn')?.textContent,
        inBook: !!document.querySelector('#boss-book #rush') && !document.querySelector('#title #rush') };
    });
    await rp.click('#title .book-btn'); // Boss Rush lives in the Boss Book
    await rp.click('#rush-sprint');
    // Fly the rush with god mode on: spawn, fight a moment, shoot the boss down, then the breather.
    rush.flight = await rp.evaluate(() => {
      const G = window.G, R = G.rush, o = G.objectives, out = {};
      G.player.god = true;
      const steps = (s) => { for (let k = 0; k < s * 30; k++) G.step(1 / 30); };
      const waitBoss = () => { let t = 0; while (!o.current && t < 30) { steps(0.5); t += 0.5; } return t; };
      const kill = () => { let k = 0; while (o.current && k < 600) { for (const e of G.enemies.list) if (e.boss) e.hp = 0; G.step(1 / 30); k++; } return !o.current; };
      const badge = () => { const b = document.getElementById('rush-badge'); return !b.classList.contains('hidden') && b.textContent; };
      out.start = { on: R.on, total: R.total, badge: badge(), current: !!o.current, zone: G.zones.index };
      out.wait1 = waitBoss();
      out.first = o.current?.boss;
      const timer = G.enemies.spawnTimer;
      steps(3);
      out.clock1 = R.clock;
      out.regulars = G.enemies.spawnTimer === timer ? 0 : 1; // the regular spawn clock never ticks in a rush
      G.setRelax(true); out.relax = G.relax;
      out.killed1 = kill();
      out.banner = [...document.querySelectorAll('#banner li')].map((l) => l.textContent).join(' | ');
      out.phase = R.phase; out.index = R.index;
      const frozen = R.clock; steps(2); out.frozen = R.clock === frozen;
      out.wait2 = waitBoss(); out.second = o.current?.boss;
      // Next up: a desert land boss, then the carrier.
      R.list[2] = 'sunBeetle'; R.list[3] = 'carrier';
      out.killed2 = kill();
      waitBoss(); out.third = o.current?.boss; out.land3 = G.zones.current.name;
      out.killed3 = kill();
      waitBoss(); out.fourth = o.current?.boss;
      const c = G.enemies.list.find((e) => e.boss);
      out.sea4 = !!c && c.def.sea && G.terrain.surfaceHeight(c.pos.x, c.pos.z) < c.pos.y;
      out.badge = badge();
      out.objectivesLeft = o.completed;
      return out;
    });
    rush.flight.lands = await rp.evaluate(async () => { const { BOSSES } = await import('./src/enemies.js'); return BOSSES.sunBeetle.lands; });
    const card = () => rp.evaluate(() => {
      const txt = (id) => document.getElementById(id).textContent;
      return { over: window.G.gameOver, h1: document.querySelector('#gameover h1').textContent, lines: txt('go-lines'), best: txt('go-best'), again: txt('again'), mode: txt('go-mode'),
        cont: document.getElementById('go-continue').classList.contains('hidden'), saved: JSON.parse(localStorage.getItem('landed-bossrush') || 'null') };
    });
    await rp.evaluate(() => window.G.endRun());
    rush.lost = await card();
    await rp.click('#again');
    // A one-boss rush (the lineup cut short) to clear it and set a best time.
    rush.win = await rp.evaluate(() => {
      const G = window.G, R = G.rush, o = G.objectives;
      G.player.god = true;
      R.list = ['kingDrone'];
      let t = 0; while (!o.current && t < 30) { for (let k = 0; k < 15; k++) G.step(1 / 30); t += 0.5; }
      const got = o.current?.boss;
      for (let k = 0; k < 60; k++) G.step(1 / 30);
      let k = 0; while (o.current && k < 600) { for (const e of G.enemies.list) if (e.boss) e.hp = 0; G.step(1 / 30); k++; }
      for (let j = 0; j < 30 * 5 && !G.gameOver; j++) G.step(1 / 30);
      return { got, on: R.on, index: R.index, won: R.won, clock: R.clock, pay: G.hangar.rushPay, saved: localStorage.getItem('landed.rushpay') };
    });
    rush.won = await card();
    await rp.click('#go-mode');
    rush.free = await rp.evaluate(() => { const G = window.G; return { on: G.rush.on, over: G.gameOver, zone: G.zones.index, badge: document.getElementById('rush-badge').classList.contains('hidden'), best: document.getElementById('rush-best').textContent, pay: document.getElementById('rush-pay').textContent }; });
    await ctx.close();
  }
  report.rush = rush;

  // Story campaign (campaign.js, paint.js): the title card's 📖 CAMPAIGN opens an 8-chapter map (chapter 1 open, the
  // others locked until the one before is cleared). A chapter flies in its own land, washed out; flying
  // low paints the ground under the plane, objectives splash paint and never change the land or bring a random boss; a
  // full meter wakes the land's boss, and beating it brings the colour back and clears the chapter (stars saved, NEXT
  // CHAPTER opens chapter 2, no Continue); FREE FLIGHT leaves the campaign in full colour.
  const camp = {};
  {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 640 } });
    const cp = await guard(await ctx.newPage());
    await cp.goto(origin + '/');
    await cp.waitForFunction(() => window.G && window.G.step && window.G.campaign, null, { timeout: 30000 });
    await cp.evaluate(() => { window.G.finds.off = true; });
    await cp.click('#campaign');
    camp.map = await cp.evaluate(() => {
      const chips = [...document.querySelectorAll('#camp-panel .camp-chip')];
      return { open: !document.getElementById('camp-panel').classList.contains('hidden'), n: chips.length, first: !chips[0].disabled,
        second: chips[1].disabled, soon: chips.filter((c) => c.classList.contains('soon')).length, total: document.querySelector('#camp-panel .mut-total').textContent };
    });
    await cp.click('#camp-panel .camp-chip[data-chapter="0"]');
    camp.flight = await cp.evaluate(async () => {
      const G = window.G, C = G.campaign, o = G.objectives, p = G.player, { WASH } = await import('./src/paint.js'), out = {};
      p.god = true;
      const steps = (s) => { for (let k = 0; k < s * 30; k++) G.step(1 / 30); };
      out.start = { on: C.on, land: G.zones.current.name, wash: WASH.value, phase: C.phase, panel: document.getElementById('camp-panel').classList.contains('hidden') };
      // The brush paints a wide circle ahead of the plane at a normal flying height (200 m up), not only low; way up
      // past PAINT.reach it doesn't.
      const { PAINT } = await import('./src/paint.js');
      p.pos.addScaledVector(p.right, 1500); // fresh, unpainted land (the frames before this check painted where it was)
      p.pos.y = G.terrain.surfaceHeight(p.pos.x, p.pos.z) + PAINT.reach + 300;
      let before = C.painted; G.step(1 / 30); out.high = C.painted - before;
      p.pos.y = Math.max(G.terrain.surfaceHeight(p.pos.x, p.pos.z), 0) + 200;
      before = C.painted; G.step(1 / 30); out.mid = C.painted - before;
      const fl = Math.hypot(p.forward.x, p.forward.z) || 1;
      out.cov = C.paint.coverage(p.pos.x + (p.forward.x / fl) * PAINT.ahead, p.pos.z + (p.forward.z / fl) * PAINT.ahead, 40);
      out.under = C.paint.coverage(p.pos.x - (p.forward.x / fl) * 150, p.pos.z - (p.forward.z / fl) * 150, 20); // not behind
      // A bullet that hits the ground splats paint there (fresh land well off to the side, away from the brush), and it
      // counts toward the meter.
      const sx = p.pos.x + p.right.x * 700, sz = p.pos.z + p.right.z * 700, sy = G.terrain.surfaceHeight(sx, sz) - 1;
      const { Vector3 } = await import('three');
      out.shotBefore = C.paint.coverage(sx, sz, 8);
      before = C.painted;
      p.bullets.push({ mesh: { position: new Vector3() }, pos: new Vector3(sx, sy, sz), vel: new Vector3(), life: 1, dmg: 1 });
      G.step(1 / 30);
      out.shot = { cov: C.paint.coverage(sx, sz, 8), gain: C.painted - before };
      // No objective comes before 25% of the meter is painted; at 25% one does.
      const zone = G.zones.index;
      let t = 0; while (!o.current && t < 10) { steps(0.5); t += 0.5; }
      out.gated = !o.current && C.fill < C.gate;
      out.badge0 = document.getElementById('camp-badge').textContent;
      const toGate = () => C.addPaint(Math.max(0, C.gate * C.goal - C.painted) + 1);
      toGate();
      t = 0; while (!o.current && t < 20) { steps(0.5); t += 0.5; }
      out.first = o.current?.type;
      // An objective done splashes paint, stays in the land and never brings a random boss.
      before = C.painted; o.complete(false);
      out.splash = C.painted - before;
      out.banner = [...document.querySelectorAll('#banner li')].map((l) => l.textContent).join(' | ');
      for (let k = 0; k < 3; k++) { toGate(); t = 0; while (!o.current && t < 20) { steps(0.5); t += 0.5; } out[`obj${k}`] = o.current?.type; if (k < 2 && o.current) o.complete(true); }
      out.before4 = C.phase; // the 4th objective is up: no boss yet
      if (o.current) o.complete(true);
      // All four objectives done: the boss wakes (not the meter), and the brush keeps painting past a full meter.
      out.wake = C.phase;
      out.sameZone = G.zones.index === zone;
      out.badge = document.getElementById('camp-badge').textContent;
      C.addPaint(C.goal);
      p.pos.addScaledVector(p.right, 1500);
      before = C.painted; G.step(1 / 30); out.past = C.fill === 1 && C.painted - before > 1000;
      // The land's boss comes.
      t = 0; while (!(o.current?.type === 'boss') && t < 40) { if (o.current) o.complete(true); steps(0.5); t += 0.5; }
      out.boss = o.current?.boss; out.bossPhase = C.phase;
      let k = 0; while (o.current && k < 900) { for (const e of G.enemies.list) if (e.boss) e.hp = 0; G.step(1 / 30); k++; }
      out.done = C.phase; out.wonAtClear = C.won; // won the moment the boss falls (a crash after it can't undo that)
      steps(3); out.ring = C.paint.ringT > 0;
      // Once the CHAPTER CLEAR banner is done, the chapter's own lore note shows on the lore card (campaign.js giveLore).
      const lc = document.getElementById('lore-card');
      out.pageEarly = lc.classList.contains('show');
      steps(1.5);
      out.page = { shown: lc.classList.contains('show'), count: lc.querySelector('.lore-count').textContent, title: lc.querySelector('b').textContent };
      for (let j = 0; j < 30 * 8 && !G.gameOver; j++) G.step(1 / 30);
      out.over = G.gameOver; out.won = C.won;
      return out;
    });
    const card = () => cp.evaluate(() => {
      const txt = (id) => document.getElementById(id).textContent;
      return { h1: document.querySelector('#gameover h1').textContent, lines: txt('go-lines'), best: txt('go-best'), again: txt('again'), mode: txt('go-mode'),
        cont: document.getElementById('go-continue').classList.contains('hidden'), saved: JSON.parse(localStorage.getItem('landed-campaign') || 'null'), button: txt('campaign') };
    });
    camp.won = await card();
    // The note is one of the usual lore notes: read and kept on the Lore shelf; the other chapters' notes are not
    // hidden out in the world (only their clears give them), and the early chapters' notes are early-stage ones.
    camp.shelf = await cp.evaluate(async () => {
      const G = window.G, { LORE } = await import('./src/finds.js'), { CHAPTERS } = await import('./src/campaign.js');
      const ch = LORE.filter((n) => n.chapter), stages = CHAPTERS.map((c) => ch.find((n) => n.chapter === c.id)?.stage || 0);
      const read = [...G.finds.lore];
      G.hangar.open('lore');
      const row = document.querySelector('#lore-book .lore-row[data-note="ch-woods"]');
      const out = { notes: LORE.length, chapters: ch.length, read, stages, rising: stages.every((s, i) => s > 0 && (i === 0 || s >= stages[i - 1])), first: stages[0], last: stages.at(-1),
        row: row && !row.classList.contains('locked') && row.textContent.includes(LORE.find((n) => n.id === 'ch-woods').title), title: LORE.find((n) => n.id === 'ch-woods').title };
      G.hangar.close(); document.getElementById('lore-card').classList.remove('show');
      // Out in the world a note find never picks a chapter's note.
      const F = G.finds, keep = F.lore; let picked = 0;
      F.lore = new Set(); for (let k = 0; k < 200; k++) if (F.nextNote()?.chapter) picked++;
      F.lore = new Set(LORE.filter((n) => !n.last && !n.chapter).map((n) => n.id)); out.onlyChapters = F.nextNote();
      F.lore = keep; out.picked = picked;
      return out;
    });
    // NEXT CHAPTER turns the screen over like a sketchbook page (pageflip.js): a picture of the old land on a page that
    // turns away over the new one, short, on real time, and it lets clicks through. A free flight doesn't flip.
    const flips0 = await cp.evaluate(() => window.G.pageflip.count);
    await cp.click('#again');
    camp.flip = await cp.evaluate(() => {
      const F = window.G.pageflip, el = document.getElementById('pageflip'), cs = getComputedStyle(el);
      return { n: F.count, active: F.active, shown: !el.classList.contains('hidden'), anim: el.classList.contains('turn') || el.classList.contains('fade'), clicks: cs.pointerEvents, z: +cs.zIndex };
    });
    camp.flip.base = flips0; camp.flip.n -= flips0;
    await new Promise((r) => setTimeout(r, 1600));
    camp.flip.after = await cp.evaluate(() => ({ active: window.G.pageflip.active, hidden: document.getElementById('pageflip').classList.contains('hidden') }));
    camp.next = await cp.evaluate(async () => {
      const G = window.G, C = G.campaign, o = G.objectives, { WASH } = await import('./src/paint.js');
      const out = { on: C.on, index: C.index, land: G.zones.current.name, over: G.gameOver, wash: WASH.value, open: !document.querySelector('#camp-panel .camp-chip[data-chapter="1"]').disabled };
      // Chapter 2's objectives aren't chapter 1's again: no easy first hoop, none of the types chapter 1 played.
      out.woods = [...(C.save.played.woods || [])];
      const types = [];
      for (let k = 0; k < 3; k++) {
        C.addPaint(Math.max(0, C.gate * C.goal - C.painted) + 1);
        let t = 0; while (!o.current && t < 20) { for (let j = 0; j < 15; j++) G.step(1 / 30); t += 0.5; }
        types.push(o.current?.type);
        if (o.current) o.complete(true);
      }
      out.types = types;
      return out;
    });
    await cp.evaluate(() => window.G.endRun());
    camp.lost = await card();
    await cp.click('#go-mode');
    camp.free = await cp.evaluate(async () => {
      const G = window.G, { WASH } = await import('./src/paint.js');
      return { on: G.campaign.on, over: G.gameOver, wash: WASH.value, badge: document.getElementById('camp-badge').classList.contains('hidden'), flips: G.pageflip.count };
    });
    // Chapter 8 (every chapter before it cleared): Grumbleglobe itself, no paint and no objectives, the planet comes
    // after the intro. Beat it and the ending plays: home to the Meadowlands, no enemies, no planes lost, the credit
    // cards, then THE END, and the Rainbow Restorer paint unlocks in the Hangar.
    camp.finale = await cp.evaluate(() => {
      const G = window.G, C = G.campaign, o = G.objectives, p = G.player, out = {};
      const steps = (s) => { for (let k = 0; k < s * 30; k++) G.step(1 / 30); };
      out.lockedPaint = G.hangar.unlocked({ story: true }) === false;
      C.save.stars = Object.fromEntries(C.chapters.slice(0, -1).map((c) => [c.id, 1]));
      C.refresh();
      out.open = !document.querySelector('#camp-panel .camp-chip[data-chapter="7"]').disabled;
      G.endRun(); // out of the free flight, onto the Game Over card, where a chapter can start
      G.flyCampaign(7);
      out.start = { on: C.on, land: G.zones.current.name, phase: C.phase, badge: document.getElementById('camp-badge').textContent };
      steps(3); out.early = !o.current; // the intro first
      let t = 0; while (!o.current?.siege && t < 20) { steps(0.5); t += 0.5; }
      out.siege = !!o.current?.siege; out.phase = C.phase;
      // The story's last fight is tougher but fair (planetboss.js FINALE / RING): lap-2 gadgets, and from phase 2 Sulk
      // Rings that glow first, then roll out: in their plane they cost hull, through their hole they pay a dodge.
      const g = o.current?.globe;
      if (g) {
        const h0 = p.health, god = p.god;
        out.fin = { finale: g.finale, lap2: g.lap2, moonHp: g.parts.find((x) => x.kind === 'moon').hp, hint: o.current.hints.some((h) => h.includes('Sulk Ring')), size: g.size, radius: g.e.radius, name: g.bar().name, aura: g.aura.material.color.getHexString() };
        g.enter(2); g.far = false; p.god = false;
        const roll = (atGap) => {
          g.clearRing(); g.ringT = 0; g.eye.state = 'shut'; g.spit.wind = 0; p.invuln = 0; p.dodging = false; p.health = p.maxHealth;
          g.ringStep(0.01, 300);
          const x = g.ring; if (!x) return null;
          const warn = x.state === 'warn' && g.ringMesh.visible;
          x.state = 'roll'; x.r = 300;
          const a = atGap ? x.gapAt : 0, hp = p.health, sc = G.score;
          p.pos.copy(g.C).addScaledVector(x.u, 302 * Math.cos(a)).addScaledVector(x.v, 302 * Math.sin(a));
          g.ringStep(0.1, 300);
          return { warn, hurt: hp - p.health, passed: x.passed, paid: G.score - sc };
        };
        out.fin.hit = roll(false); out.fin.gap = roll(true);
        g.clearRing();
        // Sulk Seekers: a hum with the "O", then slow orbs that turn toward you for a few seconds.
        g.eye.state = 'shut'; g.spit.wind = 0; g.seekT = 0; g.seekWind = 0; p.health = p.maxHealth; p.invuln = 99;
        p.pos.copy(g.C).addScaledVector(g.eye.wn, 350);
        g.seekStep(0.01, 350);
        const wound = g.seekWind > 0;
        g.seekStep(1, 350);
        const V = p.pos.constructor, sk = g.seekers[0], side = new V().crossVectors(g.eye.wn, new V(0, 1, 0)).normalize();
        p.pos.addScaledVector(side, 120);
        const off = () => sk ? sk.vel.angleTo(new V().subVectors(p.pos, sk.pos)) : -1, a0 = off();
        g.seekStep(0.5, 350);
        out.fin.seek = { wound, n: g.seekers.length, a0: +a0.toFixed(3), a1: +off().toFixed(3) };
        G.enemies.shots.splice(0).forEach((x) => G.scene.remove(x.mesh)); g.seekers = [];
        // The Big Sigh: it breathes in, then blows you away from it, without harm.
        g.gust = null; g.gustT = 0; p.invuln = 0; p.health = p.maxHealth;
        p.pos.copy(g.C).addScaledVector(g.eye.wn, 350);
        g.gustStep(0.01, 350);
        const warned = g.gust?.state === 'warn';
        g.gust.t = 99; g.gustStep(0.01, 350);
        const d0 = p.pos.distanceTo(g.C), hp1 = p.health;
        for (let k = 0; k < 45; k++) g.gustStep(1 / 30, p.pos.distanceTo(g.C));
        out.fin.gust = { warned, pushed: +(p.pos.distanceTo(g.C) - d0).toFixed(1), hurt: hp1 - p.health };
        g.gust = null;
        // The hunt: far off, it rolls after you; the Tantrum Charge: a red line to you first, then it rams along it.
        p.pos.copy(g.C).addScaledVector(g.eye.wn, 800);
        let c0 = g.C.clone(); g.charge = null; g.chargeT = 99; g.hunt(1, p);
        out.fin.chase = +g.C.distanceTo(c0).toFixed(1);
        p.pos.copy(g.C).addScaledVector(g.eye.wn, 500); g.chargeT = 0; g.eye.state = 'shut';
        const hz0 = G.enemies.hazards.list.length;
        g.hunt(0.01, p);
        out.fin.charge = { warned: g.charge?.state === 'warn' && G.enemies.hazards.list.length > hz0 };
        if (g.charge) { g.charge.state = 'go'; c0 = g.C.clone(); g.hunt(0.5, p); g.hunt(0.5, p); out.fin.charge.rammed = +g.C.distanceTo(c0).toFixed(1); }
        G.enemies.hazards.clear(g.e); g.charge = null;
        p.god = god; p.health = h0;
      }
      o.complete(false); // the planet beaten
      out.done = C.phase; out.won = C.won;
      steps(6.5);
      out.credits = C.phase; out.finished = C.finished; out.paint = G.hangar.unlocked({ story: true });
      steps(5);
      out.home = G.zones.current.name; out.badge = document.getElementById('camp-badge').textContent;
      out.card = document.querySelector('#banner h1')?.textContent;
      const lives = p.lives; p.god = false; p.crash('ground'); out.free = p.lives === lives; p.god = true;
      out.calm = G.enemies.calmTimer > 0 && !G.enemies.list.some((e) => !e.dead && e.boss);
      let k = 0; while (!G.gameOver && k < 30 * 60) { G.step(1 / 30); k++; }
      out.over = G.gameOver;
      return out;
    }).catch((e) => ({ error: String(e) }));
    camp.end = await card();
    // Hard mode (campaign.js HARD): once the ending has played, the chapter map shows a 🔥 HARD MODE switch. On, the
    // chapters open in order again on hard: regulars lead their shots, take more hits, come sooner and the late types
    // early, the boss is 3 levels up; a hard clear with all three stars is the chapter's 🥇 gold rank and opens the next.
    camp.hard = await cp.evaluate(() => {
      const G = window.G, C = G.campaign, E = G.enemies, out = {};
      const panel = document.getElementById('camp-panel'), btn = panel.querySelector('.camp-hard');
      C.open();
      out.shown = !btn.classList.contains('hidden');
      btn.click();
      const chips = [...panel.querySelectorAll('.camp-chip')];
      out.pick = C.hardPick; out.first = !chips[0].disabled; out.second = chips[1].disabled;
      out.total = panel.querySelector('.mut-total').textContent;
      chips[0].click(); // flies chapter 1 on hard
      out.on = C.on && C.hard && C.index === 0; out.lead = E.leadK(); out.boss = C.bossLevel;
      out.badge = document.getElementById('camp-badge').textContent;
      out.hp = E.spawn('ufo', G.player.pos.clone().add(G.player.forward.clone().multiplyScalar(300))).hp;
      C.won = true; C.crashes = 0; C.clock = 10;
      G.endRun();
      out.h1 = document.querySelector('#gameover h1').textContent; out.again = document.getElementById('again').textContent;
      out.saved = JSON.parse(localStorage.getItem('landed-campaign') || 'null')?.hard;
      out.next = C.unlocked(1, true); C.refresh();
      out.chip = panel.querySelector('.camp-chip[data-chapter="0"] .camp-stars').textContent;
      out.normal = C.stars('woods'); // the story's own stars untouched
      C.end(); out.off = !C.tough && E.leadK() === 0.5;
      return out;
    }).catch((e) => ({ error: String(e) }));
    await ctx.close();
  }
  // Eraser gremlins (gremlins.js): none in a chapter's first GREM.first s; a pack (the dev menu's, rolling none of the
  // world's dice) pops up on painted land, scrubs it out and the meter drops, never below the last gate reached; a
  // natural pack comes on painted land; bullets hurt and pop one in a splash of paint and a few points; a bullet landing
  // near one sends it scurrying; once the boss wakes they all dig away.
  {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 640 } });
    const gp = await guard(await ctx.newPage());
    await gp.goto(origin + '/');
    await gp.waitForFunction(() => window.G && window.G.step && window.G.campaign, null, { timeout: 30000 });
    camp.gremlins = await gp.evaluate(async () => {
      const G = window.G, C = G.campaign, p = G.player, Gr = C.gremlins, { GREM } = await import('./src/gremlins.js'), { Vector3 } = await import('three'), out = {};
      G.finds.off = true;
      G.flyCampaign(0);
      p.god = true;
      const steps = (s) => { for (let k = 0; k < s * 30; k++) G.step(1 / 30); };
      const shoot = (g, dx = 0, ground = false) => {
        const x = g.pos.x + dx, z = g.pos.z, y = ground ? G.terrain.surfaceHeight(x, z) - 1 : g.pos.y + 4 * GREM.size;
        const b = { mesh: { position: new Vector3() }, pos: new Vector3(x, y, z), vel: new Vector3(), life: 1, dmg: 1 };
        p.bullets.push(b); G.step(1 / 30); return b;
      };
      out.wait = Gr.packT; out.first = GREM.first;
      steps(1); out.early = Gr.list.length;
      const keep = Math.random; let rolls = 0; Math.random = () => { rolls++; return keep(); };
      try { out.made = Gr.spawnPack(true); } finally { Math.random = keep; }
      out.rolls = rolls; out.markers = Gr.list.every((g) => g.marker);
      const g0 = Gr.list[0], at = { x: g0.pos.x, z: g0.pos.z }, covBefore = C.paint.coverage(at.x, at.z, 15); // where it popped up
      p.pos.addScaledVector(p.right, 1200); // away, so the brush doesn't paint over their scrubbing
      steps(1); out.state = Gr.list.map((g) => g.state);
      const rubOut = C.rubOut; let drop = 0; // the meter the scrubbing took (the brush keeps painting elsewhere meanwhile)
      C.rubOut = (m2) => { const was = C.painted; rubOut.call(C, m2); drop += was - C.painted; };
      try { steps(2); } finally { C.rubOut = rubOut; }
      out.rub = { covBefore, covAfter: C.paint.coverage(at.x, at.z, 15), drop };
      // Shot: a hit takes hit points and spends the bullet; enough of them pop it in paint.
      Gr.list.forEach((g) => { g.rubT = 99; }); // nobody scrubs while this is measured
      const hp0 = g0.hp, b = shoot(g0);
      out.hit = { hp0, hp1: g0.hp, gone: !p.bullets.includes(b) };
      const score = G.score;
      for (let k = 0; k < 20 && g0.hp > 0; k++) shoot(g0);
      out.kill = { dead: g0.hp <= 0 && g0.state !== 'scrub', score: G.score - score, popped: Gr.popped, cov: C.paint.coverage(g0.pos.x, g0.pos.z, 15) };
      // A near miss on the ground sends another scurrying.
      const g1 = Gr.list.find((g) => g !== g0 && g.state === 'scrub');
      if (g1) { shoot(g1, 30, true); out.flee = g1.state; }
      // A natural pack: on painted land round you, once the timer is up.
      Gr.clear(); C.addPaint(C.paint.stamp(p.pos.x, p.pos.z, 520)); C.addPaint(C.goal * 0.05); Gr.packT = 0;
      G.step(1 / 30); out.natural = Gr.list.length;
      // The meter never drops below the last gate reached.
      C.addPaint(Math.max(0, C.gate * C.goal - C.painted) + 1);
      const floor = (C.told / 4) * C.goal; C.rubOut(1e12); out.floor = C.told >= 1 && C.painted === floor;
      // The boss wakes: they dig away.
      C.wake(); steps(1.5); out.away = Gr.list.length;
      return out;
    }).catch((e) => ({ error: String(e) }));
    await ctx.close();
  }
  report.camp = camp;

  // Achievements and the Trophy Room (achievements.js): a fresh context with 1 hidden coin and an old save (Loop won,
  // 9 butter landings). The coin unlocks Finders Keepers quietly at boot; a 10th butter landing, a beaten King Drone and a
  // power-up unlock theirs through the same calls the game makes, each once, with a toast and a Steam bridge call; the
  // Trophy Room shows all 25 on 4 shelves; Enter in it doesn't take off, Escape closes it; it all survives a reload.
  const ach = {};
  {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 640 } });
    await ctx.addInitScript(() => {
      window.__steamCalls = [];
      window.__steamStats = [];
      window.landedDesktop = { steam: { unlock: (n) => window.__steamCalls.push(n), sync: (l) => window.__steamCalls.push(`sync:${l.join('+')}`), stats: (o) => window.__steamStats.push(o) } };
      if (localStorage.getItem('landed.achievements') === null) {
        localStorage.setItem('landed.coins', '1');
        localStorage.setItem('landed.achievements', JSON.stringify({ v: 1, won: { loop: 1764300000000, bogus: 5 }, seen: ['loop'], n: { butter: 9, kills: 0, par: 0 }, set: { stunts: [], powerups: [], bosses: [], lands: [] } }));
      }
    });
    const ap = await guard(await ctx.newPage());
    await ap.goto(origin + '/');
    await ap.waitForFunction(() => window.G && window.G.step && window.G.achievements, null, { timeout: 30000 });
    await ap.evaluate(() => { window.G.finds.off = true; });
    const btn = () => ap.evaluate(() => [...document.querySelectorAll('#title .menu-btn')].map((b) => b.textContent));
    ach.boot = await ap.evaluate(() => { const A = window.G.achievements; return { ids: A.unlockedIds().join(), total: A.total, steam: window.__steamCalls.join(), toast: A.queue.length, isNew: document.querySelector('#title .trophy-btn').classList.contains('has-new') }; });
    // Steam stats (the desktop build under Steam): one send at boot with every stat, whole numbers; the API names fit the
    // patterns electron/main.js accepts (ACH_..., STAT_...), and no two achievements share one.
    ach.stats0 = await ap.evaluate(async () => {
      const { ACHIEVEMENTS, SCORE_STATS } = await import('./src/achievements.js');
      const names = ACHIEVEMENTS.map((a) => a.steam), stats = [...ACHIEVEMENTS.filter((a) => a.stat).map((a) => a.stat), ...SCORE_STATS.map((s) => s.stat)];
      const last = window.__steamStats.at(-1) || {};
      return { sends: window.__steamStats.length, last, names: names.every((n) => /^ACH_[A-Z0-9_]{1,48}$/.test(n)) && new Set(names).size === names.length,
        statNames: stats.every((n) => /^STAT_[A-Z0-9_]{1,48}$/.test(n)), covered: stats.every((n) => Number.isInteger(last[n])) && Object.keys(last).length === new Set(stats).size };
    });
    ach.title = await btn();
    ach.play = await ap.evaluate(() => {
      const G = window.G, A = G.achievements, p = G.player;
      p.lastLanding = { grade: 'butter', points: 200 };
      p.events.push('landed');
      A.update(1 / 30);
      p.events.length = 0; // as main.js does after every frame
      A.update(1 / 30);
      A.objective({ type: 'boss', boss: 'kingDrone' }, { noHints: true });
      A.objective({ type: 'boss', boss: 'kingDrone' }, { noHints: true }); // the same boss twice is one boss
      A.powerup('shield');
      A.tick(0.016);
      const toast = document.getElementById('trophy-toast');
      return { ids: A.unlockedIds().join(), butter: A.state.n.butter, bosses: A.state.set.bosses.join(), powerups: A.progress('candy'), queued: A.queue.length,
        toast: toast.classList.contains('show') ? toast.textContent : '', steam: window.__steamCalls.slice(1).join() };
    });
    ach.stats1 = await ap.evaluate(() => { const before = window.__steamStats.length; window.G.achievements.check(); return { last: window.__steamStats.at(-1) || {}, again: window.__steamStats.length - before }; });
    await ap.click('#title .trophy-btn');
    ach.room = await ap.evaluate(() => {
      const el = document.getElementById('trophies'), t = [...el.querySelectorAll('.trophy')];
      return { open: !el.classList.contains('hidden'), tiles: t.length, shelves: el.querySelectorAll('.tr-shelf').length, won: t.filter((x) => x.classList.contains('won')).length,
        fresh: t.filter((x) => x.classList.contains('new')).map((x) => x.dataset.id).join(), ring: el.querySelector('.tr-ring b').textContent,
        secret: t.find((x) => x.dataset.id === 'aboard')?.textContent || '', bar: t.find((x) => x.dataset.id === 'candy')?.querySelector('small')?.textContent };
    });
    await ap.evaluate(() => document.activeElement?.blur()); // Enter on the focused BACK button would just close it
    await ap.keyboard.press('Enter');
    ach.enterStarted = await ap.evaluate(() => window.G.started);
    ach.openAfterEnter = await ap.isVisible('#trophies');
    await ap.keyboard.press('Escape');
    ach.closed = !(await ap.isVisible('#trophies'));
    ach.titleAfter = await btn();
    ach.newAfter = await ap.evaluate(() => document.querySelector('#title .trophy-btn').classList.contains('has-new'));
    await ap.reload();
    await ap.waitForFunction(() => window.G && window.G.step && window.G.achievements, null, { timeout: 30000 });
    ach.reloaded = await ap.evaluate(() => { const A = window.G.achievements; return { ids: A.unlockedIds().join(), butter: A.state.n.butter, sync: window.__steamCalls[0] }; });
    // David's four (Nov 28): inside a hollow mountain for 2 s (a stand-in tunnel roof over the plane), a meteor shot down
    // (the call setpieces.js makes), every plane in the Hangar, and every boss counting Grumbleglobe.
    ach.extra = await ap.evaluate(() => {
      const G = window.G, A = G.achievements, p = G.player, T = G.terrain, ceil = T.ceilingHeight, tun = G.world.tunnels;
      const out = {};
      G.world.tunnels = 1; T.ceilingHeight = () => p.pos.y + 30;
      try {
        for (let k = 0; k < 4; k++) A.update(0.26);
        out.early = A.has('hollow');
        for (let k = 0; k < 20; k++) A.update(0.26); // 6.2 s in all: Inside Job takes 5 s (David, Nov 28)
        out.hollow = A.has('hollow');
      } finally { T.ceilingHeight = ceil; G.world.tunnels = tun; }
      A.meteor();
      out.meteor = A.has('meteor');
      out.planesBefore = A.has('full_hangar');
      G.hangar.owned = new Set(['pup', 'dart', 'bee', 'hornet']);
      A.check();
      out.planes = A.has('full_hangar');
      A.fill();
      out.bossDesc = document.querySelector('#trophies .trophy[data-id="every_boss"]').textContent;
      return out;
    });
    await ctx.close();
  }
  report.ach = ach;

  // Photo mode: V pauses into a free camera with the HUD gone; the camera flies on a leash, Space saves a PNG at
  // least 1920 px wide with the look baked in, Esc goes back to the pause card with the chase camera as it was. A
  // fake pad's Y on the pause card enters, A snaps, B leaves. The dev menu can't open over it.
  const photo = {};
  {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 640 }, acceptDownloads: true });
    const fp = await guard(await ctx.newPage());
    await fp.goto(origin + '/');
    await fp.waitForFunction(() => window.G && window.G.step && window.G.photo, null, { timeout: 30000 });
    await fp.evaluate(() => { const G = window.G; G.finds.off = true; document.getElementById('start').click(); for (let i = 0; i < 30; i++) G.step(1 / 30); });
    const look = () => fp.evaluate(() => {
      const G = window.G, P = G.photo, c = G.camera, vis = (id) => { const e = document.getElementById(id); return !!e && e.checkVisibility(); };
      return { active: P.active, paused: G.paused, ui: vis('ui'), pause: vis('pause'), photo: vis('photo'), lock: !!G.input.lock,
        cam: c.position.toArray().map((v) => +v.toFixed(2)), fov: +c.fov.toFixed(2), filter: G.renderer.domElement.style.filter,
        lens: document.querySelector('#photo .pm-lens').textContent, look: document.querySelector('#photo .pm-look').textContent,
        dist: +c.position.distanceTo(G.player.pos).toFixed(1), help: document.querySelector('#photo .pm-help').textContent };
    });
    photo.flying = await look();
    await fp.keyboard.press('KeyV');
    photo.in = await look();
    photo.time = await fp.evaluate(() => window.G.time);
    // Hold W and E for 2 s of photo-mode time, and zoom in with the wheel.
    await fp.keyboard.down('KeyW'); await fp.keyboard.down('KeyE');
    await fp.evaluate(() => { for (let i = 0; i < 60; i++) window.G.photo.update(1 / 30); }); // 2 s, however slow the frames
    await fp.keyboard.up('KeyW'); await fp.keyboard.up('KeyE');
    await fp.mouse.move(512, 320); await fp.mouse.wheel(0, -400); await fp.waitForTimeout(200);
    photo.moved = await look();
    photo.timeAfter = await fp.evaluate(() => window.G.time);
    await fp.keyboard.press('KeyF'); await fp.keyboard.press('KeyF');
    photo.filtered = await look();
    // Orbit: hold > for 1 s of photo-mode time; the camera circles the plane at the same distance and turns with it.
    const orbitAt = () => fp.evaluate(() => { const G = window.G, P = G.photo, o = P.pos.clone().sub(G.player.pos);
      return { ang: Math.atan2(o.x, o.z), d: Math.hypot(o.x, o.z), yaw: P.yaw }; });
    await fp.evaluate(() => { const P = window.G.photo; P.vel.set(0, 0, 0); }); // the W glide has settled
    const o0 = await orbitAt();
    await fp.keyboard.down('Period');
    await fp.evaluate(() => { for (let i = 0; i < 30; i++) window.G.photo.update(1 / 30); });
    await fp.keyboard.up('Period');
    await fp.evaluate(() => { for (let i = 0; i < 15; i++) window.G.photo.update(1 / 30); }); // let it settle
    const o1 = await orbitAt();
    photo.orbit = { turned: +Math.atan2(Math.sin(o1.ang - o0.ang), Math.cos(o1.ang - o0.ang)).toFixed(3), yawTurned: +(o1.yaw - o0.yaw).toFixed(3), d0: +o0.d.toFixed(1), d1: +o1.d.toFixed(1),
      help: (await look()).help.includes('orbit') };
    const dl = fp.waitForEvent('download', { timeout: 20000 });
    await fp.keyboard.press('Space');
    const file = await dl;
    photo.file = file.suggestedFilename();
    await fp.waitForFunction(() => window.G.photo.lastShot?.bytes > 0, null, { timeout: 20000 });
    photo.shot = await fp.evaluate(() => ({ ...window.G.photo.lastShot, shots: window.G.photo.shots, print: document.querySelector('#photo .pm-shot').classList.contains('show'), ratio: window.G.renderer.getPixelRatio(), canvasW: window.G.renderer.domElement.width }));
    // The album keeps it: 🖼️ (or the print) opens it on the new shot, Esc goes to the grid, Esc again back to photo mode.
    await fp.waitForFunction(() => window.G.gallery.count > 0, null, { timeout: 10000 });
    photo.album = await fp.evaluate(async () => {
      const G = window.G, A = G.gallery, P = G.photo, el = document.getElementById('gallery');
      document.querySelector('#photo [data-act="album"]').click();
      await A.ready; await new Promise((r) => setTimeout(r, 50));
      const big = el.querySelector('.gl-view img');
      await new Promise((r) => (big.complete && big.naturalWidth ? r() : (big.onload = r, setTimeout(r, 3000))));
      const out = { count: A.count, open: el.checkVisibility(), view: A.view, bigW: big.naturalWidth, meta: el.querySelector('.gl-meta').textContent,
        btn: document.querySelector('#title .photos-btn')?.textContent || '' };
      document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
      out.grid = el.querySelectorAll('.gl-thumb').length; out.gridShown = A.view === -1 && el.checkVisibility();
      document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
      out.closed = !el.checkVisibility(); out.stillPhoto = P.active;
      return out;
    });
    // The leash: fly far away, the camera stays within 320 m of the plane and above the ground.
    photo.leash = await fp.evaluate(() => {
      const G = window.G, P = G.photo;
      P.pos.copy(G.player.pos).add({ x: 5000, y: -5000, z: 0 }); P.update(1 / 30);
      const d = G.camera.position.distanceTo(G.player.pos), p = G.camera.position;
      return { d: +d.toFixed(1), above: p.y >= G.terrain.surfaceHeight(p.x, p.z, p.y) };
    });
    photo.devmenu = await fp.evaluate(() => { window.G.devmenu.open(); return window.G.devmenu.isOpen; });
    await fp.keyboard.press('Escape');
    photo.out = await look();
    photo.camBack = await fp.evaluate((c) => window.G.camera.position.toArray().every((v, i) => Math.abs(v - c[i]) < 0.01), photo.in.cam);
    // Resume flies on; then a fake pad: Y on the pause card enters, A snaps, B leaves.
    photo.pad = await fp.evaluate(() => {
      const G = window.G, P = G.photo, inp = G.input, real = navigator.getGamepads;
      const pad = { index: 0, connected: true, id: 'fake', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
      navigator.getGamepads = () => [pad];
      const press = (i) => { pad.buttons[i].pressed = true; inp.poll(); P.update(1 / 30); pad.buttons[i].pressed = false; inp.poll(); P.update(1 / 30); };
      const out = {};
      try {
        inp.pad = null; inp.poll();
        press(3); out.inY = P.active;
        const n = P.shots; press(0); out.snapA = P.shots === n + 1;
        pad.axes = [0, -1, 1, 0]; const c0 = G.camera.position.clone(), yaw0 = P.yaw;
        for (let i = 0; i < 30; i++) { inp.poll(); P.update(1 / 30); }
        pad.axes = [0, 0, 0, 0];
        out.stickMoved = G.camera.position.distanceTo(c0) > 2 && P.yaw < yaw0;
        out.help = document.querySelector('#photo .pm-help').textContent.includes('R stick');
        const yaw1 = P.yaw; pad.buttons[15].pressed = true;
        for (let i = 0; i < 20; i++) { inp.poll(); P.update(1 / 30); }
        pad.buttons[15].pressed = false; inp.poll(); P.update(1 / 30);
        out.dpadOrbit = P.yaw > yaw1 + 0.2;
        press(1); out.outB = !P.active && G.paused;
      } finally { navigator.getGamepads = real; inp.pad = null; inp.padPrev = []; }
      return out;
    });
    await fp.evaluate(() => document.getElementById('resume').click());
    photo.resumed = await fp.evaluate(() => { const G = window.G, t = G.time; G.step(1 / 30); return { paused: G.paused, ticks: G.time > t, lock: !!G.input.lock }; });
    await ctx.close();
  }
  report.photo = photo;
  // Zone postcards (postcards.js): a fresh context whose old trophy save already lists 2 lands. Both are in the Album
  // quietly at boot (no popup, "found on an earlier trip"). Flying in Meadowlands (had) brings no card; flying on into a
  // new land does, once its name card has gone, and holds a trophy toast back while it's up. A dev-menu flight collects
  // nothing and the dev preview saves nothing. The Album shows 30 cards in journey order, flips a found one, hides the
  // names of missing ones, closes on Escape, and it all survives a reload. All 30 cards paint, and no two look the same.
  const pc = {};
  {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 640 } });
    await ctx.addInitScript(() => {
      if (localStorage.getItem('landed.achievements') === null) {
        localStorage.setItem('landed.achievements', JSON.stringify({ v: 1, won: {}, seen: [], n: { butter: 0, kills: 0, par: 0 }, set: { stunts: [], powerups: [], bosses: [], lands: ['Meadowlands', 'Dune Sea', 'Nowhere'] } }));
      }
    });
    const cp = await guard(await ctx.newPage());
    await cp.goto(origin + '/');
    await cp.waitForFunction(() => window.G && window.G.step && window.G.postcards, null, { timeout: 30000 });
    await cp.evaluate(() => { window.G.finds.off = true; });
    const titleBtn = () => cp.evaluate(() => { const b = document.querySelector('#title .postcard-btn'); return { text: b.querySelector('.pc-long').textContent, isNew: b.classList.contains('has-new'), over: document.querySelectorAll('#gameover .postcard-btn').length }; });
    pc.boot = await cp.evaluate(() => { const P = window.G.postcards; return { count: P.count, total: P.total, got: Object.keys(P.state.got).join(), at: P.state.got['Dune Sea'], toast: document.getElementById('postcard-toast').classList.contains('show') }; });
    pc.title = await titleBtn();
    await cp.evaluate(() => document.getElementById('start').click());
    pc.fly = await cp.evaluate(() => {
      const G = window.G, P = G.postcards, p = G.player, A = G.achievements, toast = document.getElementById('postcard-toast');
      p.lives = 1e6; p.god = true; G.enemies.spawnTimer = 1e9;
      const fly = (s) => { for (let i = 0; i < s * 30; i++) { p.invuln = 99; G.step(1 / 30); } };
      const out = {};
      fly(4);
      out.home = { count: P.count, show: toast.classList.contains('show'), pending: !!P.pending };
      G.zones.enter(2); // Canyon Country, never had
      fly(2);
      out.early = { count: P.count, card: document.getElementById('zone-card').classList.contains('show') };
      fly(5);
      out.arrived = { count: P.count, has: P.has('Canyon Country'), show: toast.classList.contains('show'), kicker: toast.textContent, img: toast.querySelector('img').src.startsWith('data:image/png') };
      A.queue.push({ id: 'x', tier: 'bronze', icon: '🧪', name: 'Test', desc: 'test' });
      A.tick(0.016);
      out.trophyWaits = !document.getElementById('trophy-toast').classList.contains('show');
      A.queue.length = 0;
      fly(6);
      out.gone = !toast.classList.contains('show');
      G.zones.enter(3); // Dune Sea, a land you have: no new card.
      fly(8);
      out.dev = { count: P.count, has: P.has('Dune Sea'), show: toast.classList.contains('show') };
      G.zones.enter(4); // Frozen Peaks, new: the dev preview straight away shows its card but saves nothing.
      P.preview();
      out.preview = { count: P.count, show: toast.classList.contains('show'), kicker: toast.querySelector('.pt-kicker').textContent, has: P.has('Frozen Peaks') };
      G.endRun();
      return out;
    });
    pc.over = await cp.evaluate(() => [...document.querySelectorAll('#gameover .postcard-btn .pc-long')].map((b) => b.textContent).join());
    await cp.evaluate(() => window.G.postcards.open());
    await cp.waitForTimeout(400); // the art paints a few cards a frame
    pc.album = await cp.evaluate(() => {
      const el = document.getElementById('postcards'), tiles = [...el.querySelectorAll('.pc-tile')];
      const got = tiles.filter((t) => t.classList.contains('got'));
      got[0].click();
      return { open: !el.classList.contains('hidden'), tiles: tiles.length, got: got.map((t) => t.dataset.index).join(), fresh: tiles.filter((t) => t.classList.contains('new')).map((t) => t.dataset.index).join(),
        painted: got.every((t) => t.querySelector('img').src.startsWith('data:image/png')), flipped: got[0].classList.contains('flipped'),
        back: got[0].querySelector('.pc-back').textContent, missing: tiles[1].textContent, sub: el.querySelector('.panel-sub').textContent, gameOverOpen: !document.getElementById('gameover').classList.contains('hidden') };
    });
    await cp.keyboard.press('Escape');
    pc.closed = !(await cp.isVisible('#postcards'));
    pc.titleAfter = await cp.evaluate(() => document.querySelector('#gameover .postcard-btn').classList.contains('has-new'));
    pc.art = await cp.evaluate(() => { const P = window.G.postcards, urls = Array.from({ length: P.total }, (_, i) => P.image(i)); return { ok: urls.every((u) => u.startsWith('data:image/png') && u.length > 20000), distinct: new Set(urls).size }; });
    await cp.reload();
    await cp.waitForFunction(() => window.G && window.G.step && window.G.postcards, null, { timeout: 30000 });
    pc.reloaded = await cp.evaluate(() => { const P = window.G.postcards; return { count: P.count, got: Object.keys(P.state.got).join(), dated: P.state.got['Canyon Country'] > 0 }; });
    await ctx.close();
  }
  report.pc = pc;

  // World Map (worldmap.js): a fresh context whose old postcard save has Dune Sea. Dune Sea counts as flown (no log yet);
  // flying Meadowlands and Canyon Country logs a visit each, a coin and a note picked up in Canyon Country and a boss beaten
  // there are logged for it, a forced objective and a Boss Rush log nothing. 🗺️ MAP on the pause card opens 32 lands with
  // the crayon path lit only between two flown lands and the plane on the land you're in; tapping a land shows its
  // landmark and finds (no lore text); Escape closes the map and leaves the pause card up. The Album's 🗺️ WORLD MAP
  // opens it too, and the log survives a reload.
  const wm = {};
  {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 640 } });
    await ctx.addInitScript(() => {
      if (localStorage.getItem('landed.postcards') === null) localStorage.setItem('landed.postcards', JSON.stringify({ v: 1, got: { 'Dune Sea': 0 }, seen: [] }));
    });
    const mp = await guard(await ctx.newPage());
    await mp.goto(origin + '/');
    await mp.waitForFunction(() => window.G && window.G.step && window.G.worldmap, null, { timeout: 30000 });
    wm.boot = await mp.evaluate(() => { const M = window.G.worldmap; return { count: M.count, total: M.total, dune: M.flown('Dune Sea'), log: Object.keys(M.state.lands).length, pauseBtn: !!document.querySelector('#pause #map-btn'), albumBtn: document.querySelector('#postcards .map-from-album')?.textContent, titleBtn: !!document.querySelector('#title #map-btn, #title .map-from-album') }; });
    await mp.evaluate(() => document.getElementById('start').click());
    wm.fly = await mp.evaluate(() => {
      const G = window.G, M = G.worldmap, p = G.player;
      G.finds.off = true;
      p.lives = 1e6; p.god = true; G.enemies.spawnTimer = 1e9;
      const fly = (s) => { for (let i = 0; i < s * 30; i++) { p.invuln = 99; G.step(1 / 30); } };
      fly(1);
      const home = { ...M.rec('Meadowlands') };
      G.zones.enter(2); fly(1);
      G.finds.runCoins += 1; fly(0.2); G.finds.runNotes += 1; fly(0.2);
      M.objective({ type: 'boss', boss: 'lavaSerpent' }); M.objective({ type: 'hoops' }); M.objective({ type: 'hoops' }, true);
      G.zones.enter(0); fly(0.5); G.zones.enter(2); fly(0.5); // back and forth: a second visit each
      G.nextPortal.open(3, 'Dune Sea'); fly(0.2); G.nextPortal.close(); // Canyon Country finished: cleared
      return { home: home.visits, canyon: { ...M.rec('Canyon Country'), bosses: M.rec('Canyon Country').bosses.join() }, meadow: M.rec('Meadowlands').visits, count: M.count, last: M.state.last, cleared: [0, 2, 3].map((i) => M.cleared(i)).join() };
    });
    await mp.evaluate(() => document.getElementById('t-pause').click());
    await mp.evaluate(() => document.getElementById('map-btn').click());
    wm.open = await mp.evaluate(() => {
      const el = document.getElementById('worldmap'), lands = [...el.querySelectorAll('.map-land')];
      const out = { open: !el.classList.contains('hidden'), lands: lands.length, got: lands.filter((b) => b.classList.contains('got')).map((b) => b.dataset.index).join(),
        here: el.querySelector('.map-land.here')?.dataset.index, lit: el.querySelectorAll('.hop.lit').length, hops: el.querySelectorAll('.hop').length,
        plane: !!el.querySelector('.map-plane'), blank: lands[5].textContent, sub: el.querySelector('.panel-sub').textContent, info: el.querySelector('.map-info').textContent };
      lands[2].click();
      out.canyonInfo = el.querySelector('.map-info').textContent;
      lands[3].click();
      out.duneInfo = el.querySelector('.map-info').textContent;
      lands[6].click();
      out.blankInfo = el.querySelector('.map-info').textContent;
      return out;
    });
    await mp.keyboard.press('Escape');
    wm.closed = await mp.evaluate(() => ({ map: document.getElementById('worldmap').classList.contains('hidden'), paused: window.G.paused && !document.getElementById('pause').classList.contains('hidden') }));
    // Warp: from Meadowlands (paused), the map offers a warp only to a cleared land; it closes the map, unpauses and flies there.
    wm.warp = await mp.evaluate(() => {
      const G = window.G, M = G.worldmap, el = document.getElementById('worldmap');
      G.zones.enter(0);
      document.getElementById('map-btn').click();
      el.querySelector('.map-land[data-index="3"]').click();
      const locked = el.querySelector('.mi-warp')?.textContent, lockedBtn = !!el.querySelector('.map-warp');
      el.querySelector('.map-land[data-index="2"]').click();
      const btn = el.querySelector('.map-warp'), label = btn?.textContent, badge = el.querySelector('.map-land[data-index="2"]').classList.contains('cleared');
      btn?.click();
      return { locked, lockedBtn, label, badge, zone: G.zones.index, mapClosed: el.classList.contains('hidden'), paused: G.paused, again: M.warp(5) };
    });
    await mp.evaluate(() => { document.getElementById('resume').click(); window.G.endRun(); window.G.postcards.open(); document.querySelector('#postcards .map-from-album').click(); });
    wm.album = await mp.evaluate(() => ({ map: !document.getElementById('worldmap').classList.contains('hidden'), here: document.querySelector('#worldmap .map-land.here')?.dataset.index }));
    await mp.keyboard.press('Escape');
    wm.albumAfter = await mp.evaluate(() => ({ map: document.getElementById('worldmap').classList.contains('hidden'), album: !document.getElementById('postcards').classList.contains('hidden') }));
    wm.rush = await mp.evaluate(() => {
      const G = window.G, M = G.worldmap, before = JSON.stringify(M.state.lands);
      G.zones.enter(7); M.resetRun(); G.rush.on = true; M.update(); M.objective({ type: 'boss', boss: 'kingDrone' }); G.rush.on = false;
      return { same: JSON.stringify(M.state.lands) === before };
    });
    await mp.reload();
    await mp.waitForFunction(() => window.G && window.G.step && window.G.worldmap, null, { timeout: 30000 });
    wm.reloaded = await mp.evaluate(() => { const M = window.G.worldmap, r = M.rec('Canyon Country'); return { count: M.count, canyon: r && `${r.visits}/${r.obj}/${r.coins}/${r.notes}/${r.bosses.join()}`, last: M.state.last }; });
    await ctx.close();
  }
  report.wm = wm;

  // Sticker Book (stickers.js): a fresh context. 🌟 STICKERS sits on the pause card and 🌟 STICKER BOOK in the Boss
  // Book, nothing new on the title card; every kind of enemy in TYPES has a page and every sticker belongs to one. The
  // first drone you shoot down earns its sticker (a toast, the pause button's dot), a second only counts, a drone that
  // rams you and a boss kind earn nothing. The book shows the sticker, dashed gaps for the rest, peels the new one in once,
  // Escape closes only the book, the Boss Book opens it too, and the book survives a reload.
  const sb = {};
  {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 640 } });
    const sp = await guard(await ctx.newPage());
    await sp.goto(origin + '/');
    await sp.waitForFunction(() => window.G && window.G.step && window.G.stickers, null, { timeout: 30000 });
    sb.boot = await sp.evaluate(async () => {
      const { TYPES } = await import('./src/enemies.js'), { STICKERS, EXTRA } = await import('./src/stickers.js'), S = window.G.stickers;
      return { count: S.count, total: S.total, types: Object.keys(TYPES).length + Object.keys(EXTRA).length, stray: Object.keys(STICKERS).filter((k) => !TYPES[k] && !EXTRA[k]).join(), gremlin: !!STICKERS.gremlin && S.kinds().includes('gremlin'),
        captions: Object.values(STICKERS).every((v) => v.length === 3 && v.every((x) => typeof x === 'string' && x.length > 1)), named: Object.keys(STICKERS).length,
        pauseBtn: document.querySelector('#pause #sticker-btn')?.textContent, bookBtn: document.querySelector('#boss-book .sticker-from-book')?.textContent,
        titleBtn: !!document.querySelector('#title #sticker-btn, #title .sticker-from-book') };
    });
    await sp.evaluate(() => document.getElementById('start').click());
    sb.fly = await sp.evaluate(() => {
      const G = window.G, S = G.stickers, E = G.enemies, p = G.player, toasts = [];
      p.lives = 1e6; p.god = true; E.spawnTimer = 1e9; G.finds.off = true;
      const note = G.ui.notify.bind(G.ui); G.ui.notify = (t, ...a) => { toasts.push(t); return note(t, ...a); };
      const at = () => p.pos.clone().addScaledVector(p.forward || new p.pos.constructor(0, 0, 1), 120);
      const down = (type, mine) => { const e = E.spawn(type, at()); E.kill(E.list.indexOf(e), mine); };
      down('drone', true);
      const first = { count: S.count, has: S.has('drone'), dot: document.getElementById('sticker-btn').classList.contains('has-new'), toast: toasts.find((t) => t.includes('New sticker')) || '' };
      down('drone', true); down('mine', false);
      const boss = S.beat('kingDrone');
      G.ui.notify = note;
      return { first, count: S.count, times: S.times('drone'), mine: S.has('mine'), boss, stickerToasts: toasts.filter((t) => t.includes('New sticker')).length };
    });
    await sp.evaluate(() => document.getElementById('t-pause').click());
    await sp.evaluate(() => document.getElementById('sticker-btn').click());
    sb.open = await sp.evaluate(() => {
      const el = document.getElementById('stickers'), cells = [...el.querySelectorAll('.sticker')], drone = el.querySelector('.sticker[data-kind="drone"]');
      return { open: !el.classList.contains('hidden'), cells: cells.length, got: el.querySelectorAll('.sticker.got').length, gaps: el.querySelectorAll('.sticker.gap').length,
        fresh: el.querySelectorAll('.sticker.fresh').length, drone: drone?.textContent, gap: el.querySelector('.sticker[data-kind="ufo"]')?.textContent,
        sub: el.querySelector('.panel-sub').textContent, dot: document.getElementById('sticker-btn').classList.contains('has-new') };
    });
    await sp.keyboard.press('Escape');
    sb.closed = await sp.evaluate(() => ({ book: document.getElementById('stickers').classList.contains('hidden'), paused: window.G.paused && !document.getElementById('pause').classList.contains('hidden') }));
    await sp.evaluate(() => { document.getElementById('resume').click(); window.G.endRun(); window.G.bossbook.open(); document.querySelector('#boss-book .sticker-from-book').click(); });
    sb.fromBook = await sp.evaluate(() => ({ open: !document.getElementById('stickers').classList.contains('hidden'), fresh: document.querySelectorAll('#stickers .sticker.fresh').length }));
    await sp.keyboard.press('Escape');
    sb.bookAfter = await sp.evaluate(() => ({ book: document.getElementById('stickers').classList.contains('hidden'), boss: !document.getElementById('boss-book').classList.contains('hidden') }));
    await sp.reload();
    await sp.waitForFunction(() => window.G && window.G.step && window.G.stickers, null, { timeout: 30000 });
    sb.reloaded = await sp.evaluate(() => { const S = window.G.stickers; return { count: S.count, times: S.times('drone'), fresh: S.fresh.length }; });
    await ctx.close();
  }
  report.sb = sb;

  // Gamepad: a fake standard pad flies, shoots, boosts, does a stunt, presses menu buttons and rumbles on a hit.
  report.pad = await page.evaluate(() => {
    const G = window.G, inp = G.input;
    const real = navigator.getGamepads, saved = { p: inp.p, r: inp.r, handlers: inp.handlers, gestures: inp.gestures, invert: inp.invert };
    const effects = [];
    const pad = { index: 0, connected: true, id: 'fake', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
      vibrationActuator: { playEffect: (type, o) => { effects.push({ type, ...o }); return Promise.resolve('complete'); } } };
    navigator.getGamepads = () => [pad];
    const pressed = [];
    inp.handlers = { PadA: () => pressed.push('A'), PadStart: () => pressed.push('Start'), PadB: () => pressed.push('B') };
    inp.gestures = []; inp.invert = false; inp.pad = null;
    const settle = () => { let s; for (let i = 0; i < 60; i++) s = inp.state(1 / 30); return s; };
    const out = {};
    try {
      inp.poll();
      out.idle = settle();
      pad.axes = [0.1, -0.1, 0, 0]; out.dead = settle();                 // inside the deadzone: nothing
      pad.axes = [0, -1, 0, 0]; out.climb = settle();                    // stick up climbs
      pad.axes = [1, 0, 0, 0]; out.bank = settle();
      pad.axes = [0, 0, 0, 0];
      pad.buttons[7].value = 1; pad.buttons[6].value = 1; pad.buttons[5].pressed = true; out.fire = settle();
      pad.buttons[7].value = 0; pad.buttons[6].value = 0; pad.buttons[5].pressed = false;
      pad.axes = [0, 0, -0.1, -0.95]; inp.poll(); inp.poll(); out.stunt = inp.gestures.slice(); // one push, one stunt
      pad.axes = [0, 0, 0, 0]; inp.poll(); inp.clearQueued(); out.cleared = inp.gestures.length === 0; // what start() and resume do
      pad.buttons[0].pressed = true; inp.poll(); inp.poll(); pad.buttons[0].pressed = false; inp.poll();
      pad.buttons[9].pressed = true; inp.poll(); pad.buttons[9].pressed = false; inp.poll();
      out.pressed = pressed.slice();
      const before = effects.length, since = G.player.sinceHit, god = G.player.god, inv = G.player.invuln, dodge = G.player.dodging, hp = G.player.health, dead = G.player.dead;
      Object.assign(G.player, { god: false, invuln: 0, dodging: false, dead: false, health: 1000 });
      const shield = G.powerups.has; G.powerups.has = () => false;
      G.player.damage(10, true);
      G.powerups.has = shield;
      Object.assign(G.player, { god, invuln: inv, dodging: dodge, health: hp, dead, sinceHit: since });
      out.rumble = effects.slice(before);
      out.keysStill = (() => { navigator.getGamepads = () => []; inp.poll(); inp.keys.add('KeyW'); const s = settle(); inp.keys.delete('KeyW'); return s.pitch; })();
    } finally {
      navigator.getGamepads = real;
      Object.assign(inp, saved); inp.pad = null; inp.padPrev = [];
    }
    const r = (s) => s && { pitch: +s.pitch.toFixed(2), roll: +s.roll.toFixed(2), yaw: s.yaw, boost: s.boost, shoot: s.shoot };
    return { ...out, idle: r(out.idle), dead: r(out.dead), climb: r(out.climb), bank: r(out.bank), fire: r(out.fire) };
  });

  // Flight School (D16): a first-ever flight gets the lesson (three hoops, a floating target to shoot three times with a
  // SHOOT! sign, then roll left, roll right and loop up, each called out in the middle of the screen) with no
  // enemies, power-ups or nags; finishing pays +100 outside the objective count and saves it as seen; skipping saves
  // it too; a Daily Flight never gets it; afterwards the first real objective is still a hoop.
  const LESSON = await page.evaluate(async () => {
    const { crossRing } = await import('./src/objectives.js');
    const G = window.G, O = G.objectives, p = G.player, out = {};
    const drop = () => { if (O.current) { O.current.dispose(G); O.current = null; } };
    const keep = { completed: O.completed, score: G.score, cooldown: O.cooldown, offered: O.lessonOffered, god: p.god, dead: p.dead, paused: G.paused, over: G.gameOver, relax: G.relax };
    Object.assign(G, { paused: false, gameOver: false, relax: false }); p.dead = false; // flying, as on a first flight
    const fresh = () => { drop(); localStorage.removeItem('landed.lesson'); O.completed = 0; O.lessonOffered = false; };
    p.god = true;
    G.enemies.clearAll();
    fresh();
    O.next();
    const L = O.current;
    out.type = L?.type;
    out.card = !document.getElementById('lesson').classList.contains('hidden');
    out.say = document.getElementById('lesson-say').textContent;
    out.hoops = L?.rings.length;
    // Calm: the spawn timer runs out and still nothing comes; neglect never builds; no power-up floats in.
    const n0 = G.enemies.list.length, pu0 = G.powerups.pickups.length;
    G.enemies.spawnTimer = 0; G.powerups.timer = 0; G.persuasion.neglect = 0;
    for (let k = 0; k < 90; k++) { p.invuln = 99; G.step(1 / 30); }
    out.calm = G.enemies.list.length === n0 && G.powerups.pickups.length === pu0 && G.persuasion.neglect === 0 && G.persuasion.stage === 0;
    out.stillLesson = O.current === L;
    // Fly through each hoop: a short hop across its disc, along its axis.
    // (Each hop is made in the hoop's own space, so it crosses the disc whatever the hoop's matrix says.)
    out.hops = [];
    for (const r of L.rings) {
      r.updateMatrixWorld(true);
      p.prevPos.copy(r.localToWorld(new p.pos.constructor(0, 0, 3))); p.pos.copy(r.localToWorld(new p.pos.constructor(0, 0, -3)));
      const pre = crossRing(r, p.prevPos, p.pos, 22);
      O.update(1 / 30);
      out.hops.push({ at: r.position.toArray().map((v) => +v.toFixed(1)), scale: +r.scale.x.toFixed(2), pre, progress: L.progress, shown: r.visible, cur: O.current === L });
    }
    out.afterHoops = { beat: L.beat, board: !!L.board, sign: !!L.board?.userData.sign, say: document.getElementById('lesson-say').textContent };
    // The target floats in front of you: fly on a while and it is still about the same distance ahead.
    for (let k = 0; k < 60; k++) { p.invuln = 99; G.step(1 / 30); }
    if (L.board) {
      const d = L.board.position.clone().sub(p.pos), f = p.forward.clone().setY(0).normalize();
      out.floats = { ahead: +d.clone().setY(0).dot(f).toFixed(1), dist: +d.length().toFixed(1) };
    }
    // Shoot the target: real shots, moved onto it, three hits.
    out.hitsSeen = [];
    for (let k = 0; k < 3 && L.board; k++) {
      while (p.bullets.length) p.removeBullet(0); // earlier shots out of the way
      p.shootCd = 0; p.fire();
      const b = p.bullets[p.bullets.length - 1];
      if (b) b.pos.copy(L.board.position);
      O.update(1 / 30);
      out.hitsSeen.push(L.hits);
    }
    out.afterTarget = { beat: L.beat, gone: !L.board, cue: L.cue, stunt: L.stunt };
    // The stunts: roll left, roll right, loop up, each counted once it has played out, each called in turn.
    const score0 = G.score;
    out.stunts = [];
    for (const dir of ['left', 'right', 'up']) {
      out.stunts.push({ asked: L.stunt, cue: L.cue });
      p.maneuverCd = 0; p.maneuver = null; p.startManeuver(dir);
      const started = !!p.maneuver;
      for (let k = 0; k < 120 && O.current === L && L.stunt === dir; k++) { p.invuln = 99; G.step(1 / 30); }
      out.stunts[out.stunts.length - 1].started = started;
    }
    out.rolling = out.stunts.every((t) => t.started);
    out.finished = O.current !== L && !O.current;
    out.cueGone = document.getElementById('lesson-cue').classList.contains('hidden');
    out.reward = G.score - score0;
    out.seen = localStorage.getItem('landed.lesson');
    out.cardHidden = document.getElementById('lesson').classList.contains('hidden');
    out.countKept = O.completed === 0;
    out.bannerTitle = document.querySelector('#banner h1').textContent;
    // Afterwards: not offered again; the next objective is the run's first hoop.
    O.cooldown = 0; O.update(1 / 30);
    out.nextType = O.current?.type;
    // Skipping (Enter) ends it at once and also saves it as seen.
    fresh(); O.next();
    const S = O.current;
    G.input.handlers.Enter(); // too soon: the Enter that started the flight mustn't skip it
    out.skipLocked = O.current === S;
    S.t = 2; G.input.handlers.Enter();
    out.skipped = S?.lesson && !O.current && localStorage.getItem('landed.lesson') === '1' && document.getElementById('lesson').classList.contains('hidden');
    // Seen: a later first objective is a plain hoop. A Daily Flight never gets the lesson, seen or not.
    O.lessonOffered = false; O.cooldown = 0; O.next();
    out.seenSkips = O.current?.type;
    fresh(); G.daily.on = true; O.next(); out.dailyType = O.current?.type; G.daily.on = false;
    // Put things back as a returning player.
    drop(); localStorage.setItem('landed.lesson', '1');
    Object.assign(O, { completed: keep.completed, cooldown: keep.cooldown, lessonOffered: keep.offered });
    G.score = keep.score; p.god = keep.god; p.dead = keep.dead;
    Object.assign(G, { paused: keep.paused, gameOver: keep.over, relax: keep.relax });
    return out;
  });
  report.lesson = LESSON;

  // Lock-on Missiles (missiles.js): no missile, bar or lock without the Hangar upgrade. Fitted, holding F puts a ring
  // on the enemy ahead and locks after MISSILE.lock s; letting go fires one homing missile that kills a Grumpy Cloud
  // (6 hp) in one hit, and the next one waits for a slow reload. It carries a flat 24 damage, on a boss too. On touch the 🚀 button grays out with a reload circle.
  report.missiles = await page.evaluate(() => {
    const G = window.G, p = G.player, M = G.missiles, inp = G.input, E = G.enemies, H = G.hangar;
    const keep = { god: p.god, relax: G.relax, paused: G.paused, over: G.gameOver, dead: p.dead, health: p.health };
    Object.assign(G, { paused: false, gameOver: false, relax: false });
    Object.assign(p, { god: true, dead: false });
    const out = {}, bar = document.getElementById('t-missile'); // the touch 🚀 button shows only with the upgrade
    const ahead = () => p.pos.clone().addScaledVector(p.forward, 250);
    const run = (n) => { for (let k = 0; k < n; k++) G.step(1 / 30); };
    const missiles = () => p.bullets.filter((b) => b.missile);
    // Up in clear air, level (an earlier check may leave the plane on the ground or low in hills).
    const lift = () => {
      p.spawn(p.pos.x, p.pos.z, Math.atan2(-p.forward.x, -p.forward.z));
      const T = G.terrain, f = p.forward, at = (d) => T.surfaceHeight(p.pos.x + f.x * d, p.pos.z + f.z * d, 1e4);
      p.pos.y = Math.min(Math.max(p.pos.y, at(150) + 120, at(300) + 120, at(450) + 120), T.ceilingHeight(p.pos.x, p.pos.z) - 40);
      p.prevPos.copy(p.pos);
    };
    try {
      E.clearAll(); E.spawnTimer = 999; lift();
      H.devUpgrade('missiles', false); M.resetRun();
      out.hidden = bar.classList.contains('hidden');
      E.spawn('storm', ahead(), { quiet: true });
      inp.keys.add('KeyF'); run(40); out.lockedWithout = !!M.target; inp.keys.delete('KeyF'); run(1);
      out.firedWithout = missiles().length;
      H.devUpgrade('missiles', true); M.resetRun(); lift();
      out.shown = !bar.classList.contains('hidden');
      E.clearAll(); E.spawnTimer = 999;
      const e = E.spawn('storm', ahead(), { quiet: true });
      inp.keys.add('KeyF'); run(9);
      out.locking = M.target === e && !M.locked && document.getElementById('lock-ring').style.display === 'block';
      run(21); out.locked = M.locked;
      inp.keys.delete('KeyF'); run(1);
      out.fired = missiles().length; out.charge = M.charge;
      let t = 0; while (t < 150 && E.list.includes(e) && !e.dead) { run(1); t++; }
      out.hit = !E.list.includes(e) || e.dead; out.frames = t; out.left = missiles().length;
      inp.keys.add('KeyF'); run(30); inp.keys.delete('KeyF'); run(1);
      out.noSecond = missiles().length === 0 && M.charge < 0.2;
      const tb = document.getElementById('t-missile'); out.touchGray = tb.classList.contains('reloading') && parseInt(tb.style.getPropertyValue('--reload'), 10) < 72;
      run(300); out.reloading = M.charge > 0.1 && M.charge < 0.5;
      M.charge = 1; E.clearAll(); E.spawnTimer = 999;
      const boss = E.spawnBoss('kingDrone', ahead());
      Object.assign(M, { target: boss, lockT: 1 }); M.fire(); // the damage it carries (a boss may wander out of the cone)
      const m = missiles()[0];
      out.bossDmg = m ? m.dmg : null; void boss;
    } finally {
      inp.keys.delete('KeyF');
      E.clearAll(); E.spawnTimer = 6;
      for (let i = p.bullets.length - 1; i >= 0; i--) if (p.bullets[i].missile) p.removeBullet(i);
      H.devUpgrade('missiles', false); M.resetRun();
      Object.assign(G, { paused: keep.paused, gameOver: keep.over, relax: keep.relax });
      Object.assign(p, { god: keep.god, dead: keep.dead, health: keep.health });
    }
    out.why = out.hit ? undefined : { y: Math.round(p.pos.y), ground: Math.round(G.terrain.surfaceHeight(p.pos.x, p.pos.z, p.pos.y)) };
    return out;
  });

  // Boss final forms (finalform.js): full hull, no change; under a quarter it transforms once (aura, swell, held fire),
  // then its signature goes off (King Drone's Supernova Ring: a ring of orbs); the dev button transforms any boss up;
  // every boss has a form with a known attack.
  report.finalForm = await page.evaluate(async () => {
    const F = await import('./src/finalform.js'), { BOSSES } = await import('./src/enemies.js'); // (the page may have reloaded since the globals were set)
    const G = window.G, p = G.player, E = G.enemies;
    const keep = { god: p.god, relax: G.relax, paused: G.paused, over: G.gameOver, dead: p.dead };
    Object.assign(G, { paused: false, gameOver: false, relax: false });
    Object.assign(p, { god: true, dead: false });
    const out = {}, run = (n, f) => { for (let k = 0; k < n; k++) { if (f?.()) return k; G.step(1 / 30); } return n; };
    const ahead = (m) => p.pos.clone().addScaledVector(p.forward, m).setY(p.pos.y + 20);
    try {
      E.clearAll(); E.spawnTimer = 999;
      out.all = Object.keys(BOSSES).every((k) => F.FORMS[k] && F.ATTACKS[F.FORMS[k].attack]);
      const b = E.spawnBoss('kingDrone', ahead(200));
      run(30); out.calm = !b.final;
      b.hp = b.maxHp * 0.2; run(2);
      out.form = b.final?.form.name; out.state = b.final?.state; out.aura = !!b.final && b.mesh.children.includes(b.final.aura);
      out.held = b.cd >= 0.3;
      const shots0 = E.shots.length;
      out.frames = run(400, () => b.final.fired >= 1);
      out.ring = E.shots.length - shots0;
      run(20); out.grew = +b.mesh.children[0].scale.x.toFixed(2); out.next = b.final.state;
      E.clearAll();
      const g = E.spawnBoss('gooseQueen', ahead(250)); run(3);
      document.querySelector('[data-final]')?.click(); run(3);
      out.dev = g.final?.form.name;
    } finally {
      E.clearAll(); E.spawnTimer = 6;
      Object.assign(G, { paused: keep.paused, gameOver: keep.over, relax: keep.relax });
      Object.assign(p, { god: keep.god, dead: keep.dead });
    }
    return out;
  });

  // Escort missions (escort.js): a big cargo blimp with a health bar flies its route; raiders circle it, and each dive
  // is told first (a red glow and a red line to the blimp, ESCORT.tell s) and only one dives at a time; a dive that
  // lands costs ESCORT.dmg hull. Far from you the blimp waits; at the drop-off it's done; at zero hull it fails.
  report.escort = await page.evaluate(async () => {
    const { ESCORT } = await import('./src/escort.js');
    const G = window.G, p = G.player, E = G.enemies, O = G.objectives;
    const keep = { god: p.god, relax: G.relax, paused: G.paused, over: G.gameOver, dead: p.dead, cd: O.cooldown };
    Object.assign(G, { paused: false, gameOver: false, relax: false });
    Object.assign(p, { god: true, dead: false });
    const out = {};
    let o = null, off = new p.pos.constructor(0, 250, -60);
    const stay = () => { if (o?.blimp) { p.pos.copy(o.blimp.position).add(off); p.prevPos.copy(p.pos); } };
    const run = (n, f) => { for (let k = 0; k < n; k++) { if (f?.()) return k; stay(); G.step(1 / 30); } return n; };
    const raiders = () => E.list.filter((e) => e.steer && !e.dead);
    try {
      if (O.current) { O.current.dispose(G); O.current = null; }
      E.clearAll(); E.spawnTimer = 999; O.cooldown = 1e9;
      O.startType('escort');
      o = O.current;
      out.type = o?.type; out.inScene = G.scene.children.includes(o.blimp) && G.scene.children.includes(o.dock);
      out.size = Math.round(new (p.pos.constructor)().setFromMatrixScale(o.blimp.matrixWorld).x * 46);
      const x0 = o.blimp.position.clone();
      run(3);
      out.bar = document.getElementById('boss-name').textContent;
      out.barShown = !document.getElementById('boss-bar').classList.contains('hidden');
      out.spawned = run(300, () => raiders().length > 0) < 300;
      let tellers = 0, maxTell = 0, line = false;
      const hp0 = o.health();
      out.toHit = run(900, () => {
        const r = raiders(), t = r.filter((e) => e.mode === 'tell' || e.mode === 'dive').length;
        maxTell = Math.max(maxTell, t);
        if (r.some((e) => e.mode === 'tell')) { tellers++; line ||= r.some((e) => e.warn && G.scene.children.includes(e.warn.line)); }
        return o.health() < hp0;
      });
      out.hit = hp0 - o.health(); out.told = +(tellers / 30).toFixed(2); out.line = line; out.oneAtATime = maxTell === 1;
      out.moved = Math.round(Math.hypot(o.blimp.position.x - x0.x, o.blimp.position.z - x0.z));
      // Far away it waits.
      off = new p.pos.constructor(0, 50, -(ESCORT.wait + 300));
      run(5);
      const w0 = o.blimp.position.clone();
      run(60);
      out.waits = Math.hypot(o.blimp.position.x - w0.x, o.blimp.position.z - w0.z) < 0.01;
      out.waitNote = /waiting/.test(document.getElementById('boss-name').textContent);
      off = new p.pos.constructor(0, 250, -60);
      // Zero hull: it fails, and the blimp, the bar and its raiders go.
      const blimp = o.blimp;
      o.hurtBy(1000); run(2);
      out.failed = O.current !== o && !G.scene.children.includes(blimp) && raiders().length === 0 && document.getElementById('boss-bar').classList.contains('hidden');
      // At the drop-off: done.
      o = null; O.startType('escort'); o = O.current;
      const done0 = O.completed;
      o.blimp.position.set(o.dock.position.x + 2, o.blimp.position.y, o.dock.position.z);
      run(3);
      out.delivered = O.completed === done0 + 1;
      out.reward = ESCORT.dmg === out.hit;
    } finally {
      if (O.current) { O.current.dispose(G); O.current = null; }
      E.clearAll(); E.spawnTimer = 6; O.cooldown = keep.cd;
      Object.assign(G, { paused: keep.paused, gameOver: keep.over, relax: keep.relax });
      Object.assign(p, { god: keep.god, dead: keep.dead });
    }
    return out;
  });

  // Engine Cut-off (engine.js): nothing happens on G without the Hangar upgrade. Fitted, a press of G cuts the engine:
  // the prop winds down, boost does nothing, the plane sinks while it glides, too slow it stalls and the nose drops,
  // a touchdown with it off is a dead-stick landing (+ENGINE.deadStick), and a second press restarts it after a cough.
  report.engine = await page.evaluate(() => {
    const G = window.G, p = G.player, EN = G.engine, inp = G.input, H = G.hangar, E = G.enemies;
    const keep = { god: p.god, relax: G.relax, paused: G.paused, over: G.gameOver, dead: p.dead, score: G.score, ever: p.everLanded, air: p.airTime };
    Object.assign(G, { paused: false, gameOver: false, relax: false });
    Object.assign(p, { god: true, dead: false });
    const out = {}, btn = document.getElementById('t-engine');
    const run = (n, f) => { for (let k = 0; k < n; k++) { f?.(); G.step(1 / 30); } };
    const press = () => { inp.keys.add('KeyG'); run(2); inp.keys.delete('KeyG'); run(1); };
    const lift = () => {
      p.spawn(p.pos.x, p.pos.z, Math.atan2(-p.forward.x, -p.forward.z));
      const T = G.terrain, f = p.forward, at = (d) => T.surfaceHeight(p.pos.x + f.x * d, p.pos.z + f.z * d, 1e4);
      p.pos.y = Math.min(Math.max(p.pos.y, at(150) + 160, at(300) + 160, at(450) + 160), T.ceilingHeight(p.pos.x, p.pos.z) - 40);
      p.prevPos.copy(p.pos);
    };
    try {
      E.clearAll(); E.spawnTimer = 999;
      H.devUpgrade('engine', false); lift(); run(3);
      out.hidden = btn.classList.contains('hidden');
      press(); out.offWithout = EN.off;
      H.devUpgrade('engine', true); lift(); run(3);
      out.shown = !btn.classList.contains('hidden');
      const y0 = p.pos.y;
      press(); out.off = EN.off; out.touchCut = btn.classList.contains('cut');
      inp.keys.add('ShiftLeft'); run(60); inp.keys.delete('ShiftLeft');
      out.noBoost = !p.boosting && p.speed < p.baseSpeed;
      out.spin = +EN.spin.toFixed(2); out.sank = +(y0 - p.pos.y).toFixed(1);
      p.speed = 10; run(5); out.stalled = p.stalled; const fy = p.forward.y; run(5); out.noseDrops = p.forward.y < fy;
      // A dead-stick touchdown: its grade pays the bonus on top (grade() is what both landings use).
      p.airTime = 30; p.prevPos.copy(p.pos); p.prevPos.y += 0.04;
      const g = p.grade(1 / 30); out.deadStick = g.deadStick; out.landedEngineOff = p.lastLanding.deadStick;
      press(); out.coughing = EN.off && EN.restartT > 0;
      run(40); out.restarted = !EN.off; run(40); out.spinBack = EN.spin > 0.8;
      // Running, the press that closes the pause card doesn't count: only a fresh press mid-flight does.
      inp.keys.add('KeyG'); EN.seenAt = performance.now() - 1000; run(3); inp.keys.delete('KeyG'); run(1); // as if the game was paused a moment ago
      out.pauseIgnored = !EN.off;
    } finally {
      inp.keys.delete('KeyG'); inp.keys.delete('ShiftLeft');
      E.spawnTimer = 6;
      H.devUpgrade('engine', false);
      Object.assign(G, { paused: keep.paused, gameOver: keep.over, relax: keep.relax, score: keep.score });
      Object.assign(p, { god: keep.god, dead: keep.dead, everLanded: keep.ever, airTime: keep.air });
    }
    return out;
  });

  // The Boost line (hangar.js UPGRADES): three steps bought in order. None fitted, boost is as before. Bigger Tank
  // drains the tank 25% slower, Quick Refill refills it 40% faster, Afterburner raises boost speed 1.7x -> 1.85x. A step
  // can't be bought before the one it needs (its button says which), and taking the first off takes the rest off too.
  report.boostLine = await page.evaluate(() => {
    const G = window.G, p = G.player, H = G.hangar, out = {};
    const keep = { boost: p.boost, free: p.freeBoost, had: ['tank', 'refill', 'afterburner'].filter((id) => H.hasUpgrade(id)),
      turbo: G.powerups.active.get('turbo'), empty: G.mutators?.armed?.has('empty') };
    G.powerups.active.delete('turbo'); G.mutators?.armed?.delete('empty'); // both change boost on their own
    const drain = () => { p.freeBoost = 0; p.boost = 1; p.throttle(0.5, { boost: true }); return 1 - p.boost; };
    const refill = () => { p.freeBoost = 0; p.boost = 0; p.throttle(0.5, { boost: false }); return p.boost; };
    const btn = (id) => { H.fillHangar(); return document.querySelector(`.upgrade-row[data-upgrade="${id}"] button`)?.textContent || ''; };
    try {
      H.devUpgrade('tank', false);
      out.plainMul = +p.boostMul().toFixed(3); out.mods = ['boostDrain', 'boostRegen', 'boostSpeed'].map((k) => H.upgradeMod(k));
      const d0 = drain(), r0 = refill();
      out.buyOutOfOrder = H.buyUpgrade('refill'); out.lockedBtn = btn('refill');
      out.wishSkips = !H.wishlist().some((u) => u.id === 'refill' || u.id === 'afterburner');
      H.devUpgrade('tank', true); out.drainRatio = +(drain() / d0).toFixed(3); out.afterBtn = btn('afterburner');
      H.devUpgrade('refill', true); out.refillRatio = +(refill() / r0).toFixed(3);
      H.devUpgrade('afterburner', true); out.burnMul = +p.boostMul().toFixed(3);
      H.devUpgrade('tank', false); out.allOff = !['tank', 'refill', 'afterburner'].some((id) => H.hasUpgrade(id));
      H.devUpgrade('afterburner', true); out.chainOn = ['tank', 'refill', 'afterburner'].every((id) => H.hasUpgrade(id));
    } finally {
      H.devUpgrade('tank', false);
      for (const id of keep.had) H.devUpgrade(id, true);
      if (keep.turbo) G.powerups.active.set('turbo', keep.turbo);
      if (keep.empty) G.mutators.armed.add('empty');
      Object.assign(p, { boost: keep.boost, freeBoost: keep.free });
    }
    return out;
  });

  // Visible damage (damage.js): a full hull trails nothing; each stage below DAMAGE.light trails smoke, heavier the
  // lower it goes, and heavy or critical damage makes the engine sputter (the prop all but stalls).
  report.damage = await page.evaluate(() => {
    const G = window.G, p = G.player, D = G.damage;
    const keep = { god: p.god, paused: G.paused, over: G.gameOver, dead: p.dead, health: p.health, since: p.sinceHit };
    Object.assign(G, { paused: false, gameOver: false });
    Object.assign(p, { god: true, dead: false });
    const out = {};
    const at = (f, frames) => {
      D.reset(); p.spawn(p.pos.x, p.pos.z, Math.atan2(-p.forward.x, -p.forward.z));
      p.health = p.maxHealth * f; p.sinceHit = -60;
      let maxPuffs = 0, minProp = 1;
      for (let k = 0; k < frames; k++) { G.step(1 / 30); maxPuffs = Math.max(maxPuffs, D.mesh.count); minProp = Math.min(minProp, p.propMul ?? 1); }
      return { stage: D.stage, puffs: maxPuffs, sputters: D.sputters, minProp };
    };
    try {
      out.full = at(1, 60);
      out.light = at(0.65, 60);
      out.heavy = at(0.35, 60);
      out.critical = at(0.12, 120);
    } finally {
      D.reset();
      Object.assign(G, { paused: keep.paused, gameOver: keep.over });
      Object.assign(p, { god: keep.god, dead: keep.dead, health: keep.health, sinceHit: keep.since });
    }
    return out;
  });

  // Secret portals (portals.js): earned only by real play (a boss, or three objectives; never forced, never in Boss Rush),
  // one a flight; through the ring is the Prism Vault, where the world holds still, the floor is the ground and there
  // is no roof. Stars pay score only; a clean clear (every star, no bump) pays exactly one hangar coin; a bump or the
  // clock running out pays none; afterwards you're back at the ring.
  report.portals = await page.evaluate(() => {
    const G = window.G, p = G.player, P = G.portals, F = G.finds, out = {};
    const keep = { god: p.god, paused: G.paused, over: G.gameOver, dead: p.dead, rush: G.rush.on, score: G.score, coins: F.coins, run: F.runCoins, stored: localStorage.getItem('landed.coins'), off: F.off, timer: F.timer };
    F.off = false; F.timer = 1e9; F.clear(); // portals follow hidden finds' switch; no find drops meanwhile
    Object.assign(G, { paused: false, gameOver: false });
    Object.assign(p, { god: true, dead: false });
    const steps = (n) => { for (let k = 0; k < n; k++) G.step(1 / 30); };
    try {
      P.resetRun(); P.objective({ type: 'hoops' }, true); out.forced = P.earned;
      P.objective({ type: 'hoops' }, false); P.objective({ type: 'hoops' }, false); out.two = P.earned;
      P.objective({ type: 'hoops' }, false); out.three = P.earned && P.pending > 0;
      P.resetRun(); P.objective({ type: 'boss' }, false); out.boss = P.earned;
      P.resetRun(); G.rush.on = true; P.objective({ type: 'boss' }, false); out.rush = P.earned; G.rush.on = keep.rush;
      // Earned, it opens after its delay.
      P.resetRun(); P.earn(); P.pending = 0.01; steps(2); out.opened = !!P.portal && !!P.portal.mesh.parent;
      // Fly through one ahead: into the vault.
      p.maneuver = null; p.quat.identity(); p.updateAxes();
      const ring = p.pos.clone().addScaledVector(p.forward, 30);
      P.open(ring);
      p.pos.copy(ring).addScaledVector(p.forward, -0.7); p.prevPos.copy(p.pos);
      for (let k = 0; k < 5 && !P.active; k++) G.step(1 / 30);
      out.entered = P.active && p.model.group.parent === P.scene;
      out.floor = G.terrain.surfaceHeight(p.pos.x, p.pos.z, p.pos.y) === 400 && G.terrain.ceilingHeight(p.pos.x, p.pos.z, p.pos.y) === Infinity;
      const e0 = G.enemies.list.length, t0 = G.objectives.current?.t;
      steps(5);
      out.still = G.enemies.list.length === e0 && G.objectives.current?.t === t0;
      // The countdown holds the clock, the first prism is a long way ahead, and the HUD points at it, not the objective.
      const V0 = P.vault, pd = V0.pts[0].distanceTo(V0.origin);
      out.ready = { held: V0.time === 32 && V0.ready > 0, lead: Math.round(pd) };
      out.focus = P.target() === V0.pts[0] && getComputedStyle(document.getElementById('objective')).display === 'none';
      V0.ready = 0;
      // A clean clear: every star.
      const coins = F.coins, score = G.score, V = P.vault;
      out.stars = V ? V.pts.length : 0;
      for (const pt of V ? V.pts : []) { p.pos.copy(pt); p.prevPos.copy(pt); G.step(1 / 30); }
      out.cheer = document.getElementById('wave-call').classList.contains('gold') && P.active;
      steps(100);
      out.clear = P.last && { ...P.last, coins: F.coins - coins, stored: localStorage.getItem('landed.coins') === String(F.coins), gained: G.score - score };
      out.back = !P.active && p.model.group.parent === G.scene && p.pos.distanceTo(ring) < 80;
      // A bump on the floor: the run ends, no coin.
      const c2 = F.coins;
      P.enter();
      for (const pt of P.vault.pts.slice(0, 3)) { p.pos.copy(pt); p.prevPos.copy(pt); G.step(1 / 30); }
      p.pos.y = 401; p.prevPos.copy(p.pos); steps(20);
      out.bump = P.last && { ...P.last, coins: F.coins - c2, dead: p.dead };
      // The clock runs out: no coin.
      P.enter(); P.vault.ready = 0; P.vault.time = 0.05; steps(20);
      out.time = P.last && { ...P.last, coins: F.coins - c2 };
      out.cardBack = !document.body.classList.contains('in-vault');
      // More portals a flight (up to three), each a harder trial worth a little more: another boss earns the second
      // (the Needle Run), five more real objectives the third (the Corkscrew), and nothing earns a fourth.
      const clearRun = () => {
        const c0 = F.coins; P.enter(); P.vault.ready = 0;
        for (const pt of P.vault.pts) { p.pos.copy(pt); p.prevPos.copy(pt); G.step(1 / 30); }
        steps(100);
        return P.last && { trial: P.last.trial, why: P.last.why, got: P.last.got, coin: P.last.coin, coins: F.coins - c0 };
      };
      P.objective({ type: 'boss' }, false);
      out.second = P.earned && P.gates === 2 && P.pending > 0 && P.trial().id === 'needle';
      out.needle = clearRun();
      for (let k = 0; k < 4; k++) P.objective({ type: 'hoops' }, false);
      out.fourOnly = P.earned;
      P.objective({ type: 'hoops' }, false);
      out.third = P.earned && P.gates === 3 && P.trial().id === 'corkscrew';
      out.cork = clearRun();
      P.objective({ type: 'boss' }, false); for (let k = 0; k < 6; k++) P.objective({ type: 'hoops' }, false);
      out.max = !P.earned && P.gates === 3 && P.pending < 0 && !P.portal;
      // Fair: every trial's first prism is a long way ahead, and its clock leaves slack at cruising speed.
      out.fair = P.trials.map((T) => {
        P.enter(T);
        const V = P.vault;
        let len = 0; [V.origin, ...V.pts].reduce((a, b) => { len += a.distanceTo(b); return b; });
        const r = { id: T.id, n: V.pts.length, lead: Math.round(V.pts[0].distanceTo(V.origin)), pace: Math.round((len - 3 * p.baseSpeed) / V.time), cruise: p.baseSpeed };
        P.exit('reset');
        return r;
      });
    } finally {
      P.resetRun();
      F.coins = keep.coins; F.runCoins = keep.run; F.off = keep.off; F.timer = keep.timer;
      if (keep.stored === null) localStorage.removeItem('landed.coins'); else localStorage.setItem('landed.coins', keep.stored);
      G.score = keep.score; G.rush.on = keep.rush;
      Object.assign(G, { paused: keep.paused, gameOver: keep.over });
      Object.assign(p, { god: keep.god, dead: keep.dead });
    }
    return out;
  });

  // Sky islands come in several shapes and are solid like the ground: the deck is ground you can land on, the rock under
  // it is a roof, and flying into one crashes you without digging a crater in the ground far below. (Last: it reshapes
  // the world and crashes the plane.)
  report.islands = await page.evaluate(() => {
    const G = window.G, p = G.player, T = G.terrain, out = {};
    T.solidIslands = true;
    Object.assign(G.world, { floatingIslands: 2, cave: 0 }); T.rebuildAll(); T.update(p.pos, 999);
    const isles = [...new Set([...T.islandCells.values()].flat())];
    out.count = isles.length;
    out.kinds = [...new Set(isles.map((s) => s.kind))].sort().join();
    const big = isles.filter((s) => s.r > 12).sort((a, b) => Math.hypot(a.x - p.pos.x, a.z - p.pos.z) - Math.hypot(b.x - p.pos.x, b.z - p.pos.z));
    const s = big[0];
    if (!s) return out;
    const low = s.top - s.skirt - s.depth - 20;
    out.deck = T.surfaceHeight(s.x, s.z, s.top + 5) === s.top;
    out.roof = T.ceilingHeight(s.x, s.z, low) < s.top - s.skirt;
    out.under = T.surfaceHeight(s.x, s.z, low) < low; // below it, the ground is the real ground
    out.beside = T.surfaceHeight(s.x + s.r + 2, s.z, s.top + 5) !== s.top && !T.islandAt(s.x + s.r + 2, s.top, s.z, 0);
    out.inRock = !!T.islandAt(s.x, s.top - 1, s.z, 0);
    // Landing: level and sinking gently onto the deck counts.
    G.enemies.spawnTimer = 1e9; G.objectives.cooldown = 1e9;
    if (G.objectives.current) { G.objectives.current.dispose(G); G.objectives.current = null; }
    p.maneuver = null; p.quat.identity(); p.updateAxes();
    p.prevPos.set(s.x, s.top + 1.75, s.z + 1); p.pos.set(s.x, s.top + 1.7, s.z);
    out.canLand = p.canLand(s.top, 1 / 30);
    // Flying level into its side: a crash, and no crater dug in the ground below.
    // (Only the crash's own digging counts: an enemy's bomb may dig a crater somewhere meanwhile.)
    let dug = 0, why = null, inCrash = false;
    const deform = T.deform, crash = p.crash;
    T.deform = (...a) => { if (inCrash) dug++; return deform.apply(T, a); };
    p.crash = function (reason, text) { why = reason; inCrash = true; try { return crash.call(this, reason, text); } finally { inCrash = false; } };
    Object.assign(p, { god: false, invuln: 0, grace: 0, dead: false, lives: 99 });
    G.powerups.resetRun();
    p.landed = null; p.quat.identity(); p.updateAxes();
    p.pos.set(s.x, s.top - 1, s.z + s.r + 25); p.prevPos.copy(p.pos);
    for (let k = 0; k < 90 && !p.dead; k++) { p.invuln = 0; p.grace = 0; G.step(1 / 30); }
    out.crashed = p.dead && (why === 'ground' || why === 'roof');
    out.why = why; out.dug = dug;
    out.at = Math.hypot(p.pos.x - s.x, p.pos.z - s.z) <= s.r + 1;
    T.deform = deform; p.crash = crash;
    return out;
  });

  // Ace squadron (aces.js): every ACES.every new lands, ACES.delay s after the last one, the Sour Kestrels (three named
  // aces in a V) arrive from behind; regular spawns hold while they're up; near you the V breaks into attack runs and
  // they fire bursts, then regroup; each one down is announced, all three down pays the squadron bonus (score only,
  // no coins); the next visit is tougher; after ACES.stay s the ones left fly home. No visit in Relax. (Last on this
  // page: a new page.evaluate before others would shift their seeds.)
  report.aces = await page.evaluate(async () => {
    const { ACES, SQUAD, visitStats } = await import('./src/aces.js');
    const G = window.G, p = G.player, E = G.enemies, A = G.aces, O = G.objectives;
    const keep = { god: p.god, relax: G.relax, paused: G.paused, over: G.gameOver, dead: p.dead, cd: O.cooldown, notify: G.ui.notify, fireOrb: E.fireOrb };
    Object.assign(G, { paused: false, gameOver: false, relax: false });
    Object.assign(p, { god: true, dead: false, lives: 99 });
    const out = {}, toasts = [];
    const home = p.pos.clone();
    home.y = Math.max(G.terrain.surfaceHeight(home.x, home.z), 0) + 160;
    const stay = () => { p.pos.copy(home); p.prevPos.copy(home); p.landed = null; };
    const run = (n, f) => { for (let k = 0; k < n; k++) { if (f?.()) return k; stay(); G.step(1 / 30); } return n; };
    const aces = () => E.list.filter((e) => e.type === 'ace' && !e.dead);
    let aceShots = 0;
    G.ui.notify = function (text, ...rest) { toasts.push(text); return keep.notify.call(this, text, ...rest); };
    E.fireOrb = function (from, dir, speed, dmg, color, size) { if (aces().some((a) => a.pos === from)) aceShots++; return keep.fireOrb.call(this, from, dir, speed, dmg, color, size); };
    try {
      if (O.current) { O.current.dispose(G); O.current = null; }
      O.cooldown = 1e9;
      E.clearAll(); E.spawnTimer = 6; E.calmTimer = 0; E.frenzy = null;
      A.reset();
      stay(); G.step(1 / 30);
      out.ready = A.ready();
      out.gates = { started: G.started, campaign: !!G.campaign?.on, rush: !!G.rush?.on, vault: !!G.portals?.vault, planet: !!E.planet(), calm: !!O.current?.calm, boss: E.list.some((e) => e.boss) };
      G.relax = true; out.relaxBlocks = !A.ready(); G.relax = false;
      out.hook = G.zones.advance.toString().includes('aces'); // on into a new land (through the next-land portal)
      A.landed(); A.landed(); out.notYet = !A.due;
      A.landed(); out.due = A.due && A.wait === ACES.delay;
      out.early = run(Math.round(ACES.delay * 30) - 20, () => !!A.squad) < Math.round(ACES.delay * 30) - 20;
      out.arrived = run(80, () => !!A.squad) < 80 && !out.early;
      const sq = A.squad, s1 = visitStats(1);
      if (!sq) return out;
      const m = aces();
      out.names = m.map((e) => e.name).join();
      out.allNames = out.names === SQUAD.pilots.map((x) => x.name).join();
      out.hp = m.map((e) => e.maxHp).join();
      out.behind = m.every((e) => p.forward.dot(e.pos.clone().sub(home)) < 0);
      out.bar = document.getElementById('boss-name').textContent;
      out.arriveToast = toasts.some((t) => t.includes('Sour Kestrels') && t.includes('Captain Vinegar'));
      // Regulars hold off while the squad is up.
      E.list.filter((e) => e.type !== 'ace' && !e.boss).forEach((e) => E.removeEnemy(e));
      out.breakFrames = run(900, () => sq.phase === 'attack');
      out.regulars = E.list.filter((e) => e.type !== 'ace').length;
      out.fired = run(450, () => aceShots >= 2) < 450;
      out.regroup = run(450, () => sq.phase === 'regroup') < 450;
      out.reform = run(300, () => sq.phase === 'form') < 300;
      // Shoot them down one by one (no kill streak, so each pays its own score).
      const score0 = G.score;
      const down = (e) => { E.streakAt = -Infinity; e.hp = 0; run(1); };
      down(m[0]);
      out.downToast = toasts.some((t) => t.startsWith('Captain Vinegar is down!'));
      out.angry = sq.angry;
      out.newLead = aces()[0] === m[1];
      down(m[1]);
      out.lastToast = toasts.some((t) => t.includes('One Kestrel left: Huffle'));
      const coins0 = G.hangar.coins, wallet0 = G.hangar.wallet;
      down(m[2]);
      out.gain = G.score - score0;
      out.expect = s1.score * 3 + s1.bonus;
      out.allToast = toasts.some((t) => t.startsWith('Squadron down!'));
      out.over = !A.squad && A.last === sq && sq.won && A.downed === 1;
      out.noCoins = G.hangar.coins === coins0 && G.hangar.wallet === wallet0;
      out.barGone = document.getElementById('boss-bar').classList.contains('hidden');
      // Visit 2: tougher. Its time up, the ones left fly home with no bonus.
      const sq2 = A.start(), s2 = visitStats(2);
      out.visit2 = sq2.visit === 2 && aces().every((e) => e.maxHp === s2.hp) && s2.hp > s1.hp && s2.speed > s1.speed && s2.fire < s1.fire && s2.bonus > s1.bonus;
      out.later = [3, 5, 9, 30].map((v) => visitStats(v)).every((x) => x.hp <= ACES.hpMax && x.speed <= ACES.speedMax && x.fire >= ACES.fireMin && x.burst <= ACES.burstMax);
      sq2.t = ACES.stay - 0.02; run(2);
      out.fleeing = sq2.fleeing && sq2.phase === 'home' && toasts.some((t) => t.includes('flying home'));
      const score1 = G.score;
      out.homeFrames = run(1200, () => !A.squad);
      out.wentHome = !A.squad && A.last === sq2 && !sq2.won && aces().length === 0 && A.downed === 1 && G.score === score1;
      out.dev = !!document.querySelector('[data-aces]');
    } finally {
      G.ui.notify = keep.notify; E.fireOrb = keep.fireOrb;
      A.reset();
      E.clearAll(); E.spawnTimer = 6; O.cooldown = keep.cd;
      Object.assign(G, { paused: keep.paused, gameOver: keep.over, relax: keep.relax });
      Object.assign(p, { god: keep.god, dead: keep.dead });
    }
    return out;
  });

  // Sky traffic (traffic.js): every land has friendly craft, each land its own look (the open sky: airliners, balloons,
  // airships; the caves: lantern balloons between floor and roof; the reef: submarines; space: shuttles and airships).
  // They move and keep animating; flying close past one pays +5 once; a bump does no damage, nudges you off (never
  // down) and slows you a little; far behind, they go. (Last on this page: a new page.evaluate shifts later seeds.)
  report.traffic = await page.evaluate(async () => {
    const { TRAFFIC } = await import('./src/traffic.js');
    const { ZONES } = await import('./src/zones.js');
    const G = window.G, p = G.player, E = G.enemies, O = G.objectives, TR = G.zones.traffic, out = {};
    const keep = { god: p.god, paused: G.paused, over: G.gameOver, relax: G.relax, dead: p.dead, timer: E.spawnTimer, cd: O.cooldown };
    const zi = (n) => ZONES.findIndex((z) => z.name === n);
    const step = (n, f) => { for (let k = 0; k < n; k++) { f?.(); G.step(1 / 30); } };
    out.offInTests = TR.off;
    try {
      Object.assign(G, { paused: false, gameOver: false, relax: false });
      Object.assign(p, { god: true, dead: false, lives: 99, landed: null, maneuver: null });
      if (O.current) { O.current.dispose(G); O.current = null; }
      O.cooldown = 1e9; E.clearAll(); E.spawnTimer = 1e9;
      TR.off = false;
      const visit = (name) => {
        G.zones.enter(zi(name)); E.clearAll();
        for (let k = 0; k < 60 && TR.craft.length < 2; k++) step(15);
        return [...new Set(TR.craft.map((c) => c.kind))].sort().join();
      };
      out.cave = visit('Crystal Caverns');
      out.caveFits = TR.craft.every((c) => c.y >= G.terrain.surfaceHeight(c.x, c.z) && c.y + 28 <= G.terrain.ceilingHeight(c.x, c.z));
      out.reef = visit('Sunken Reef');
      out.space = visit('Low Orbit');
      out.meadow = visit('Meadowlands');
      out.count = TR.craft.length;
      const c = TR.craft.find((x) => x.kind !== 'balloon') || TR.craft[0];
      if (!c) return out;
      // They move, and keep moving parts.
      const x0 = c.x, z0 = c.z, y0 = c.y, r0 = c.group.userData.body.rotation.z;
      step(30);
      out.moved = +Math.hypot(c.x - x0, c.z - z0).toFixed(1);
      out.animated = c.group.userData.body.rotation.z !== r0;
      // A close pass: hold the craft still, park the plane just off its side, then well clear: +5, once.
      c.speed = 0;
      const D = TRAFFIC[c.kind], side = p.pos.clone();
      const at = (d) => {
        side.set(c.dir.z, 0, -c.dir.x).normalize(); // beside it (a balloon: any side)
        p.pos.set(c.x + side.x * d, c.kind === 'balloon' ? c.y + 10 : c.y, c.z + side.z * d); p.prevPos.copy(p.pos); TR.shove.set(0, 0, 0);
      };
      const s0 = G.score;
      step(5, () => at(D.r + TRAFFIC.plane + 15));
      step(5, () => at(D.r + TRAFFIC.plane + TRAFFIC.pass + 40));
      out.pass = G.score - s0;
      step(5, () => at(D.r + TRAFFIC.plane + 15));
      step(5, () => at(D.r + TRAFFIC.plane + TRAFFIC.pass + 40));
      out.passOnce = G.score - s0;
      // A bump: no damage, no lives lost, no score; slower, nudged off sideways or up, never down.
      const hp = p.health, lives = p.lives, v0 = p.speed, s1 = G.score, b0 = TR.bumps;
      at(D.r * 0.5); G.step(1 / 30);
      out.bumped = TR.bumps - b0;
      out.bumpScore = G.score - s1; // the bump itself scores nothing
      out.shoveUp = TR.shove.y >= 0 && TR.shove.length() > 10;
      out.slower = p.speed < v0;
      const g0 = TR.gap(c, p.pos);
      step(10);
      out.clearing = +(TR.gap(c, p.pos) - g0).toFixed(1);
      out.harmless = p.health >= hp && p.lives === lives && out.bumpScore === 0; // no damage (the hull may still be regenerating)
      out.hp = [+hp.toFixed(1), +p.health.toFixed(1)];
      // Left far behind, they go.
      p.pos.x += 3000; p.prevPos.copy(p.pos); step(2);
      out.gone = !TR.craft.includes(c);
    } finally {
      TR.off = true; G.step(1 / 30);
      E.spawnTimer = keep.timer; O.cooldown = keep.cd;
      Object.assign(G, { paused: keep.paused, gameOver: keep.over, relax: keep.relax });
      Object.assign(p, { god: keep.god, dead: keep.dead });
    }
    return out;
  });

  // Wind rivers (windrivers.js): streams of fast air in every open-sky land (space: solar wind; none in the caves or
  // on the reef), well clear of the ground, always flowing and fading in and out. Heading down one carries you along
  // hard, nothing against it, beside it or at its ends; +5 once per river after 1.5 s riding.
  report.rivers = await page.evaluate(async () => {
    const { RIVER } = await import('./src/windrivers.js');
    const { ZONES } = await import('./src/zones.js');
    const G = window.G, p = G.player, E = G.enemies, O = G.objectives, RV = G.zones.rivers, out = {};
    const V = p.forward.constructor;
    const keep = { god: p.god, paused: G.paused, over: G.gameOver, relax: G.relax, dead: p.dead, timer: E.spawnTimer, cd: O.cooldown, isles: G.terrain.solidIslands };
    const zi = (n) => ZONES.findIndex((z) => z.name === n);
    const step = (n, f) => { for (let k = 0; k < n; k++) { f?.(); G.step(1 / 30); } };
    out.offInTests = RV.off;
    try {
      // The sky-island check just before left islands solid: one by the river would stop its push short (as a hill
      // does), and the pull below would read 0. Off again for this one, as for the other checks.
      G.terrain.solidIslands = false;
      Object.assign(G, { paused: false, gameOver: false, relax: false });
      Object.assign(p, { god: true, dead: false, lives: 99, landed: null, maneuver: null });
      if (O.current) { O.current.dispose(G); O.current = null; }
      O.cooldown = 1e9; E.clearAll(); E.spawnTimer = 1e9;
      RV.off = false;
      const visit = (name) => {
        G.zones.enter(zi(name)); E.clearAll();
        for (let k = 0; k < 60 && RV.rivers.length < 1; k++) step(15);
        return `${RV.look || 'none'}:${RV.rivers.length}`;
      };
      out.cave = visit('Crystal Caverns');
      out.reef = visit('Sunken Reef');
      out.space = visit('Low Orbit');
      out.meadow = visit('Meadowlands');
      const r = RV.rivers[0];
      if (!r) return out;
      out.clear = +Math.min(...r.P.filter((_, i) => i % 3 === 0).map((q) => q.y - G.terrain.surfaceHeight(q.x, q.z))).toFixed(1);
      r.age = RIVER.fadeIn + 1; r.life = 1e6; step(1);
      const o0 = r.outer.material.map.offset.x, w0 = r.wisps.geometry.attributes.position.getX(3);
      step(3);
      out.animated = r.outer.material.map.offset.x !== o0 && r.wisps.geometry.attributes.position.getX(3) !== w0;
      // Park the plane in the middle of the river each frame, heading the given way.
      const i = r.n >> 1, at = (pos, dir) => { p.pos.copy(pos); p.prevPos.copy(pos); p.quat.setFromUnitVectors(new V(0, 0, -1), dir); p.updateAxes(); E.clearAll(); };
      const s0 = G.score;
      step(30, () => at(r.P[i], r.T[i]));
      out.full = +RV.push.length().toFixed(1);
      out.score1s = G.score - s0;
      // One frame: how much further along the flow it carried the plane than its own speed.
      at(r.P[i], r.T[i]); const v = p.speed, a = p.pos.clone(); G.step(1 / 30);
      out.gain = +(p.pos.clone().sub(a).dot(r.T[i]) - v / 30).toFixed(2);
      step(30, () => at(r.P[i], r.T[i]));
      out.score = G.score - s0;
      r.ride = 0; step(60, () => at(r.P[i], r.T[i]));
      out.again = G.score - s0; // once per river
      // Off to one side of the core, heading down it: a gentle pull back toward the middle.
      step(30, () => at(r.P[i].clone().addScaledVector(r.N[i], RIVER.radius * 0.6), r.T[i]));
      out.pull = +(-RV.push.dot(r.N[i])).toFixed(2);
      step(30, () => at(r.P[i], r.T[i].clone().negate()));
      out.against = +RV.push.length().toFixed(2);
      step(30, () => at(r.P[i].clone().addScaledVector(r.N[i], RIVER.radius + 10), r.T[i]));
      out.beside = +RV.push.length().toFixed(2);
      step(30, () => at(r.P[1], r.T[1]));
      out.end = +RV.push.length().toFixed(2);
      // It fades away and goes.
      r.life = r.age; step(Math.round(RIVER.fadeOut * 30) + 10, () => at(r.P[i].clone().addScaledVector(r.N[i], 200), r.T[i]));
      out.gone = !RV.rivers.includes(r);
    } finally {
      RV.off = true; G.step(1 / 30);
      E.spawnTimer = keep.timer; O.cooldown = keep.cd; G.terrain.solidIslands = keep.isles;
      Object.assign(G, { paused: keep.paused, gameOver: keep.over, relax: keep.relax });
      Object.assign(p, { god: keep.god, dead: keep.dead });
    }
    return out;
  });

  // Switch gates (switchgates.js): rarely, a big stone bastion with a sealed round vault door stands ahead in a land
  // with ground (none in the caves, on the reef or in space). Alive while sealed (braziers, a breathing gem that
  // glints, no light column); rock and the shut door are solid. A shot at the hidden switch: +15, and the door spirals
  // open and the hall lights up. Through it: +10 a ring and +50; the coin by the far door pays a hangar coin only on a
  // run that threaded every ring; once per gate, at most GATE.coins coins a flight.
  report.gates = await page.evaluate(async () => {
      const { GATE } = await import('./src/switchgates.js');
      const { ZONES } = await import('./src/zones.js');
      const G = window.G, p = G.player, E = G.enemies, O = G.objectives, GT = G.zones.gates, out = {};
      const V = p.forward.constructor;
      const keep = { god: p.god, paused: G.paused, over: G.gameOver, relax: G.relax, dead: p.dead, timer: E.spawnTimer, cd: O.cooldown };
      const zi = (n) => ZONES.findIndex((z) => z.name === n);
      const step = (n, f) => { for (let k = 0; k < n; k++) { f?.(); G.step(1 / 30); } };
      out.offInTests = GT.off;
      try {
        Object.assign(G, { paused: false, gameOver: false, relax: false });
        Object.assign(p, { god: true, dead: false, lives: 99, landed: null, maneuver: null });
        if (O.current) { O.current.dispose(G); O.current = null; }
        O.cooldown = 1e9; E.clearAll(); E.spawnTimer = 1e9;
        GT.off = false; GT.resetRun();
        const visit = (name) => {
          G.zones.enter(zi(name)); E.clearAll();
          GT.waitT = 0;
          for (let k = 0; k < 90 && !GT.gate; k++) { step(15); GT.waitT = Math.min(GT.waitT, 0); }
          return !!GT.gate;
        };
        out.cave = visit('Crystal Caverns');
        out.reef = visit('Sunken Reef');
        out.space = visit('Low Orbit');
        out.meadow = visit('Meadowlands');
        if (!out.meadow) out.why = { ok: GT.ok, allowed: GT.allowed(), wait: +GT.waitT.toFixed(1) };
        // A gate ahead, facing you: a big stone bastion, one sealed gateway at each end.
        GT.drop(); let c = GT.place(500);
        out.placed = !!c;
        if (!c) return out;
        const W2L = (v) => GT.local(c, v, new V());
        const L2W = (x, y, z) => { const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw); return new V(c.pos.x + x * cs + z * sn, c.pos.y + y, c.pos.z - x * sn + z * cs); };
        const head = (dz) => { const d = L2W(0, 0, dz).sub(L2W(0, 0, 0)).normalize(); return d; };
        const at = (pos, dir) => { p.pos.copy(pos); p.prevPos.copy(pos); p.quat.setFromUnitVectors(new V(0, 0, -1), dir); p.updateAxes(); E.clearAll(); };
        out.faces = +W2L(p.pos).z.toFixed(0); // you're out in front of the front gateway (+z)
        // Alive while sealed: torches flicker, the gem breathes, and now and then a glint.
        const t0 = c.torches[0].mesh.scale.x, g0 = c.gemM.emissive.g;
        let glint = 0;
        step(150, () => { glint = Math.max(glint, c.glintM.opacity); });
        out.animated = c.torches[0].mesh.scale.x !== t0 && c.gemM.emissive.g !== g0 && glint > 0.3;
        out.size = `${GATE.W}x${GATE.H}`;
        // Shut doors are solid: fly at the front gateway and you stop outside them.
        const half = GATE.D / 2, mid = GATE.gateH / 2;
        at(L2W(0, mid, half + 8), head(-1)); step(60);
        out.doorsHold = +(W2L(p.pos).z - half).toFixed(1);
        // The rock is solid too.
        step(10, () => at(L2W(GATE.gateW / 2 + 30, mid, 0), head(-1)));
        const ax = Math.abs(W2L(p.pos).x); // shoved out of the rock: into the path, out the side or over the top
      out.rockHolds = ax <= GATE.gateW / 2 || ax >= GATE.W / 2 || W2L(p.pos).y > GATE.H;
        // A shot at the switch: +15, the ground shakes and the doors grind open, then the crystals light up.
        at(L2W(0, mid, half + 120), head(-1));
        const s0 = G.score;
        const vel = new V(0, -400, 0); // a shot coming down onto it
        p.bullets.push({ mesh: new c.group.constructor(), pos: c.switchPos.clone().addScaledVector(vel, -0.5 / 30), vel, life: 1, dmg: 1, homing: false });
        step(3, () => at(L2W(0, mid, half + 120), head(-1)));
        out.flipped = c.state;
        out.switchPts = G.score - s0;
        step(Math.round(GATE.pulse * 30) + 6, () => at(L2W(0, mid, half + 120), head(-1))); // the pulse runs down the trail, then the ground shakes
      out.shook = G.camShake.t > 0 || G.comfort.reducedMotion;
          step(Math.round(GATE.open * 30) + 20, () => at(L2W(0, mid, half + 120), head(-1)));
        out.state = c.state;
        out.iris = +c.gates[0].petals[0].g.position.distanceTo(new V(0, GATE.gateH / 2, 1.5)).toFixed(1); // the petals slid back into the rock
        step(90, () => at(L2W(0, mid, half + 120), head(-1)));
        out.lit = c.lit >= 1.5 && c.ringM.opacity > 0.4 && c.coin.visible;
        // The secret path: in the front, through all three rings, out the back.
        const fly = (skip) => {
          const pts = [new V(0, mid, half + 30), ...c.rings.map((r, i) => (i === skip ? new V(r.x > 0 ? -18 : 18, r.y > mid ? 4 : 44, r.z) : new V(r.x, r.y, r.z))), c.coinAt.clone(), new V(0, mid, -half - 30)];
          let pos = pts[0].clone();
          for (let i = 1; i < pts.length; i++) {
            const to = pts[i];
            while (pos.distanceTo(to) > 3) {
              const dir = to.clone().sub(pos).normalize();
              pos.addScaledVector(dir, 3);
              const w = L2W(pos.x, pos.y, pos.z), wd = L2W(dir.x, dir.y, dir.z).sub(L2W(0, 0, 0)).normalize();
              at(w, wd); G.step(1 / 30);
            }
          }
          step(5, () => at(L2W(0, mid, -half - 40), head(-1)));
        };
        const coins0 = G.finds.coins, s1 = G.score;
        fly();
        out.path = G.score - s1;
        out.coin = G.finds.coins - coins0;
        const s2 = G.score; fly();
        out.again = G.score - s2;
        out.coinAgain = G.finds.coins - coins0;
        // A second gate, a ring skipped: the path pays, the coin doesn't.
        const next = (skip) => {
          GT.drop(); c = GT.place(500); if (!c) return null;
          GT.flip(c); step(Math.round(GATE.open * 30) + 30, () => at(L2W(0, mid, half + 120), head(-1)));
          const a = G.score, k = G.finds.coins; fly(skip); return [G.score - a, G.finds.coins - k];
        };
        out.skipped = next(1);
        out.second = next();
        out.third = next(); // the flight's gate coins are all found by now
        out.flightCoins = G.finds.coins - coins0;
        // Far behind, it goes.
        at(L2W(0, 400, half + GATE.drop + 200), head(-1)); step(2);
        out.gone = !GT.gate;
        // A fresh flight pays again.
        GT.resetRun(); out.reset = GT.coinsLeft === GATE.coins;
      } finally {
        GT.drop(); GT.off = true; G.step(1 / 30);
        E.spawnTimer = keep.timer; O.cooldown = keep.cd;
        Object.assign(G, { paused: keep.paused, gameOver: keep.over, relax: keep.relax });
        Object.assign(p, { god: keep.god, dead: keep.dead });
      }
      return out;
    });

  // Lost baby planes (babies.js): one hides in each land, ground or sky. Alive while it waits (hops, flutters, a "?"
  // bubble, puffs). Fly close: it joins you (+20) and its nest appears with mama circling. It follows at up to
  // BABY.keep m/s; leave it far behind and it's lost, circling where it is, until you go back. At the nest: +150 and a
  // hangar coin, at most BABY.coins coins a flight. A land change takes it away.
  report.babies = await page.evaluate(async () => {
    const { BABY } = await import('./src/babies.js');
    const { ZONES } = await import('./src/zones.js');
    const { groundAt } = await import('./src/objectives.js');
    const G = window.G, p = G.player, E = G.enemies, O = G.objectives, B = G.zones.babies, out = {};
    const V = p.forward.constructor;
    const keep = { god: p.god, paused: G.paused, over: G.gameOver, relax: G.relax, dead: p.dead, timer: E.spawnTimer, cd: O.cooldown };
    const zi = (n) => ZONES.findIndex((z) => z.name === n);
    const at = (pos, dir) => { p.pos.copy(pos); p.prevPos.copy(pos); p.quat.setFromUnitVectors(new V(0, 0, -1), dir); p.updateAxes(); E.clearAll(); };
    out.offInTests = B.off;
    try {
      Object.assign(G, { paused: false, gameOver: false, relax: false });
      Object.assign(p, { god: true, dead: false, lives: 99, landed: null, maneuver: null });
      if (O.current) { O.current.dispose(G); O.current = null; }
      O.cooldown = 1e9; E.clearAll(); E.spawnTimer = 1e9;
      B.off = false; B.resetRun();
      // It hides by itself a little way into a land.
      G.zones.enter(zi('Meadowlands')); E.clearAll();
      for (let k = 0; k < 900 && !B.baby; k++) { B.waitT = Math.min(B.waitT, 0); G.step(1 / 30); }
      out.hidesItself = !!B.baby && B.baby.state === 'hiding';
      // Fly to where it waits (the plane stays aloft over it): alive, then it joins.
      const fly = (to, speed, n = 1e4, stop) => { // straight at `to` at `speed` m/s, one 1/30 s step at a time
        for (let k = 0; k < n; k++) {
          const d = to.clone().sub(p.pos);
          if (d.length() < speed / 30 || stop?.()) return;
          const to2 = p.pos.clone().addScaledVector(d.normalize(), speed / 30);
          at(to2, d); G.step(1 / 30); p.pos.copy(to2); // undo the plane's own flying, so `speed` is the real speed
        }
      };
      let b = B.hide(300, 0);
      out.onGround = +(b.pos.y - groundAt(G, b.pos.x, b.pos.z, b.pos.y)).toFixed(1);
      at(b.pos.clone().add(new V(0, 40, 250)), new V(0, 0, -1));
      const y0 = b.pos.y, r0 = b.g.userData.prop.rotation.z;
      let hop = 0;
      for (let k = 0; k < 120; k++) { G.step(1 / 30); hop = Math.max(hop, b.pos.y - y0); }
      out.alive = hop > 0.3 && b.g.userData.prop.rotation.z !== r0 && b.bubble.visible;
      const s0 = G.score;
      fly(b.pos.clone().setY(b.pos.y + 15), 44, 400, () => b.state !== 'hiding');
      out.joined = b.state; out.joinPts = G.score - s0;
      out.nest = !!B.nest && +Math.hypot(B.nest.pos.x - b.pos.x, B.nest.pos.z - b.pos.z).toFixed(0);
      const m0 = B.nest.mama.position.clone(); G.step(1 / 30);
      out.mamaFlies = B.nest.mama.position.distanceTo(m0) > 0.2;
      // Cruise 400 m: it flies at your wing.
      const nestAir = B.nest.pos.clone().setY(Math.max(B.nest.pos.y + 50, p.pos.y));
      const dir = nestAir.clone().sub(p.pos).setY(0).normalize();
      fly(p.pos.clone().addScaledVector(dir, 100).setY(p.pos.y + 80), 44); // climb, then cruise level
      fly(p.pos.clone().addScaledVector(dir, 400), 44);
      out.keepsUp = b.state === 'following' && +b.pos.distanceTo(p.pos).toFixed(0);
      // Boost hard away (90 m/s, sideways): it falls behind and gets lost.
      const side = new V(-dir.z, 0, dir.x);
      fly(p.pos.clone().addScaledVector(side, 900), 90);
      out.lost = b.state;
      out.chipLost = document.getElementById('baby-home').classList.contains('lost');
      // Back for it: it joins again.
      fly(b.pos.clone(), 44, 2000, () => b.state === 'following');
      out.back = b.state;
      // Lead it into the nest at cruise: home, +150 and a hangar coin.
      const coins0 = G.finds.coins, s1 = G.score;
      fly(B.nest.pos.clone().setY(B.nest.pos.y + 40), 40, 3000, () => b.state === 'home');
      { const hold = p.pos.clone(), hd = p.forward.clone(); for (let k = 0; k < 90 && b.state !== 'home'; k++) { at(hold, hd); G.step(1 / 30); p.pos.copy(hold); } }
      out.home = b.state; out.homePts = G.score - s1; out.coin = G.finds.coins - coins0;
      for (let k = 0; k < Math.round((BABY.hug + 4) * 30); k++) G.step(1 / 30);
      out.flewOff = !B.baby && !B.nest;
      // Two more rescues straight away: only one more coin this flight.
      const rescue = () => {
        const c = G.finds.coins, s = G.score, bb = B.hide(5, 0); B.join(bb, 200);
        fly(B.nest.pos.clone().setY(B.nest.pos.y + 40), 40, 3000, () => bb.state === 'home');
        { const hold = p.pos.clone(), hd = p.forward.clone(); for (let k = 0; k < 90 && bb.state !== 'home'; k++) { at(hold, hd); G.step(1 / 30); p.pos.copy(hold); } }
        const r = [bb.state, G.finds.coins - c]; B.drop(); return r;
      };
      out.second = rescue(); out.third = rescue();
      out.flightCoins = G.finds.coins - coins0;
      // In space it floats in the sky (no ground there); a land change takes a following one away.
      G.zones.enter(zi('Low Orbit')); E.clearAll();
      b = B.hide(200, 0);
      out.spaceFloats = b.float && Math.abs(b.pos.y - p.pos.y) < 100;
      B.join(b);
      G.zones.enter(zi('Meadowlands')); E.clearAll();
      out.zoneTakes = !B.baby && !B.nest && document.getElementById('baby-home').style.display === 'none';
      B.resetRun(); out.reset = B.coinsLeft === BABY.coins;
    } finally {
      B.drop(); B.off = true; G.step(1 / 30);
      E.spawnTimer = keep.timer; O.cooldown = keep.cd;
      Object.assign(G, { paused: keep.paused, gameOver: keep.over, relax: keep.relax });
      Object.assign(p, { god: keep.god, dead: keep.dead });
    }
    return out;
  });

  // New land enemies with move sets of their own (foes.js): a fresh context, the last page this test opens (a page
  // opened later would roll from another seed). Off in every other check (Enemies.foesOff); here they're let in: each
  // spawns in its own lands only, and each goes through its move. A Pinwheel Wasp spins up, fans a gust ring that
  // shoves you, and stings; a Copycat Crow shoots back when you shoot and rolls when you roll (bullets miss it then);
  // Dust Bunnies puff up, lunge and roll into a Dust Ball that bursts back into bunnies when shot down; a Boomerang
  // Beetle's boomerang flies out, comes back round and goes home (or breaks when shot); a Pogo Cactus coils, bounces and
  // sprays needles at the top. Batch 4: Pong Paddles rally faster and fall with both paddles; a Magnet Bot pulls you in; an
  // Alarm Clock Bomber's bells burst (unless snoozed); a Peekaboo Ghost hides when seen and BOOs from behind; a Pumpkin
  // Hopper lobs seeds and gets cross when hurt. Batch 5: a Moon Mole digs, rumbles and bursts up; a Gravity Hopper's
  // tongue reels you in (a roll frees you); a Patch-Up Hummingbird heals the hurt; a Hiccup Imp teleports and sparks.
  // None stays on your tail (FRONT in foes.js). Every kind has a sticker and a dev menu button.
  const foes = {};
  {
    const ctx = await browser.newContext({ viewport: { width: 1024, height: 640 } });
    const fp = await guard(await ctx.newPage());
    await fp.goto(origin + '/');
    await fp.waitForFunction(() => window.G && window.G.step && window.G.stickers, null, { timeout: 30000 });
    await fp.evaluate(() => document.getElementById('start').click());
    Object.assign(foes, await fp.evaluate(async () => {
      const G = window.G, E = G.enemies, p = G.player, out = { moves: {} };
      const { FOES } = await import('./src/foes.js'), { STICKERS } = await import('./src/stickers.js'), { ZONES } = await import('./src/zones.js');
      const kinds = Object.keys(FOES), zi = (n) => ZONES.findIndex((z) => z.name === n);
      p.lives = 1e6; p.god = true; E.spawnTimer = 1e9; G.finds.off = true; G.powerups.active.clear();
      const hits = [];
      p.damage = (n) => { hits.push(n); };
      const clear = () => { E.list.slice().forEach((x) => E.removeEnemy(x)); E.shots.splice(0).forEach((x) => G.scene.remove(x.mesh)); };
      const into = (name) => { G.zones.enter(zi(name)); G.objectives.cooldown = 1e9; clear(); };
      const lift = () => { p.invuln = 0; const g = Math.max(G.terrain.surfaceHeight(p.pos.x, p.pos.z), G.world.seaLevel); p.pos.y = Math.min(Math.max(p.pos.y, g + 90), G.terrain.ceilingHeight(p.pos.x, p.pos.z) - 30); };
      const ahead = (d, up = 0) => { const f = p.forward.clone().setY(0).normalize(); return p.pos.clone().addScaledVector(f, d).setY(p.pos.y + up); };
      const step = (n, f) => { for (let k = 0; k < n; k++) { f?.(k); lift(); G.step(1 / 30); } };
      out.offInTests = E.foesOff === true;
      into('Meadowlands');
      { const seen = new Set(); for (let k = 0; k < 600; k++) seen.add(E.pickType()); out.offPicks = kinds.filter((t) => seen.has(t)); }
      // Let in: each spawns in its own lands, never outside them.
      E.foesOff = false;
      out.perLand = {}; out.stray = [];
      for (const z of ZONES) {
        if (z.siege) continue;
        const i0 = G.zones.index, seen = new Set();
        G.zones.index = ZONES.indexOf(z);
        try { for (let k = 0; k < 400; k++) seen.add(E.pickType()); } finally { G.zones.index = i0; }
        const mine = kinds.filter((t) => seen.has(t));
        if (mine.length) out.perLand[z.name] = mine;
        for (const t of mine) if (!FOES[t].lands.includes(z.name)) out.stray.push(`${t}@${z.name}`);
      }
      out.unpicked = kinds.filter((t) => FOES[t].weight > 0 && !Object.values(out.perLand).some((l) => l.includes(t)));
      E.foesOff = true;
      const fly = (t, at, frames, each) => {
        into(FOES[t].lands[0]); lift();
        // A ground foe is measured with you at the usual 90 m over the ground (lift() only ever raises you: an earlier
        // check can leave you far higher, out of a ground foe's reach).
        if (FOES[t].vent) { const g = Math.max(G.terrain.surfaceHeight(p.pos.x, p.pos.z), G.world.seaLevel); p.pos.y = p.prevPos.y = g + 90; }
        hits.length = 0;
        const e = E.spawn(t, at()), seen = new Set();
        e.cd = 0;
        step(frames, (k) => { each?.(e, k); seen.add(e.state); });
        return { e, states: [...seen], hits: hits.slice() };
      };
      // Pinwheel Wasp: spins up, gusts (a shove), stings.
      {
        let shoved = 0;
        const r = fly('pinwheelWasp', () => ahead(150, 10), 30 * 9, () => { if (p.gust.lengthSq() > 25) shoved++; });
        out.moves.pinwheelWasp = { states: r.states, shoved, shoves: r.e.shoves || 0, dead: r.e.dead };
      }
      clear();
      // Copycat Crow: you shoot, it shoots back; you roll, it rolls (and is out of reach meanwhile).
      {
        let shots = 0, rollShield = null;
        const fireOrb = E.fireOrb;
        E.fireOrb = function (...a) { shots++; return fireOrb.apply(this, a); };
        const r = fly('copycatCrow', () => ahead(80, 5), 30 * 8, (e, k) => {
          if (k % 30 === 0) p.fired = (p.fired || 0) + 1;
          if (k === 120) p.startManeuver('left'); // a barrel roll
          if (k === 126) rollShield = e.shield;
        });
        E.fireOrb = fireOrb;
        out.moves.copycatCrow = { answered: r.e.answered || 0, shots, rolls: r.e.rolls || 0, rollShield, near: r.e.dead ? null : Math.round(r.e.pos.distanceTo(p.pos)) };
      }
      clear();
      // Dust Bunnies: a pack puffs and lunges, then rolls into a Dust Ball; shooting the ball bursts it into bunnies.
      {
        into('Autumn Woods'); lift();
        const pack = [0, 1, 2, 3].map((k) => E.spawn('dustBunny', ahead(160, 0).add(new p.pos.constructor(k * 6 - 9, 0, 0))));
        for (const b of pack) b.cd = 1e9; // no lunges this time: the merge is what's measured
        const seen = new Set();
        let ball = null, at = null;
        for (let k = 0; k < 30 * 12 && !ball; k++) { for (const b of pack) if (!b.dead) seen.add(b.state); lift(); G.step(1 / 30); ball = E.list.find((x) => x.type === 'dustBall'); }
        out.moves.dustBunny = { states: [...seen], ball: !!ball, ballHp: ball?.hp ?? null };
        if (ball) {
          at = ball.pos.clone();
          step(30 * 2);
          E.kill(E.list.indexOf(ball), true);
          out.moves.dustBunny.after = E.list.filter((x) => x.type === 'dustBunny').length;
          out.moves.dustBunny.stickerBall = G.stickers.has('dustBall');
        }
      }
      clear();
      // Boomerang Beetle: winds up and throws; its boomerang goes out, comes back round, goes home. Then one shot down.
      {
        const legs = new Set();
        const r = fly('boomerangBeetle', () => ahead(150, 18), 30 * 10, () => { for (const s of E.shots) if (s.boomerang) legs.add(s.leg); });
        out.moves.boomerangBeetle = { states: r.states, throws: r.e.throws || 0, legs: [...legs], catches: r.e.catches || 0, hits: r.hits.length };
        // A bullet on the boomerang breaks it, and the beetle goes without for a while.
        const b = r.e.dead ? null : r.e;
        if (b) {
          for (let k = 0; k < 30 * 5 && !E.shots.some((s) => s.boomerang); k++) { b.cd = 0; lift(); G.step(1 / 30); }
          const s = E.shots.find((x) => x.boomerang);
          if (s) {
            p.fire();
            const shot = p.bullets.at(-1); shot.pos.copy(s.pos); shot.vel.set(0, 0, 0);
            G.step(1 / 30);
            out.moves.boomerangBeetle.broke = !E.shots.includes(s) && b.regrow > 0;
          }
        }
      }
      clear();
      // Pogo Cactus: sits (coils), hops towards your path, sprays needles at the top, lands.
      {
        let needles = 0, top = 0;
        const fireOrb = E.fireOrb;
        E.fireOrb = function (...a) { needles++; return fireOrb.apply(this, a); };
        const r = fly('pogoCactus', () => ahead(200), 30 * 8, (e) => { if (e.state === 'hop') top = Math.max(top, e.pos.y - Math.max(G.terrain.surfaceHeight(e.pos.x, e.pos.z), G.world.seaLevel)); });
        E.fireOrb = fireOrb;
        out.moves.pogoCactus = { states: r.states, sprays: r.e.sprays || 0, needles, top: Math.round(top) };
      }
      clear();
      // Snowball Rumbler: rolls along the ground growing (more hit points), crouches and leaps at you.
      {
        const r = fly('snowballRumbler', () => ahead(600), 30 * 12); // far enough out that it rolls (and grows) before it's near enough to leap: from 320 m it closed to leaping range in about a second, still at 1.1x
        out.moves.snowballRumbler = { states: r.states, leaps: r.e.leaps || 0, size: +(r.e.size || 1).toFixed(2), hp: +r.e.hp.toFixed(1) };
      }
      clear();
      // Yo-Yo Spider: hangs on its thread ahead, winds up and drops across your height as you arrive, climbs back,
      // swings on ahead once you're past; a bullet on its thread drops it, and it falls to its end.
      {
        const r = fly('yoyoSpider', () => ahead(150), 30 * 10);
        const Y = { states: r.states, drops: r.e.drops || 0, swings: r.e.swings || 0, thread: !!r.e.beam };
        const sp = r.e.dead ? null : r.e;
        if (sp) {
          sp.cd = 1e9;
          for (let k = 0; k < 30 * 3 && !(sp.state === 'idle' && sp.anchor.distanceTo(sp.pos) > 15); k++) { lift(); G.step(1 / 30); }
          p.fire();
          const b = p.bullets.at(-1); b.pos.lerpVectors(sp.anchor, sp.pos, 0.4); b.vel.set(0, 0, 0);
          G.step(1 / 30);
          Y.snipped = !!sp.snipped && sp.state === 'falling';
          for (let k = 0; k < 30 * 8 && !sp.dead; k++) { lift(); G.step(1 / 30); }
          Y.fellDead = sp.dead;
        }
        out.moves.yoyoSpider = Y;
      }
      clear();
      // Lava Lamp Blob: lobs lava; shot down it bursts into three blobs that flow back into one if left be, once.
      {
        const r = fly('lavaBlob', () => ahead(200), 30 * 5);
        const L = { lobs: r.e.lobs || 0 };
        const pin = (k0) => { let k = 0; for (const x of E.list) if (x.type === 'lavaBlobling' && x.state !== 'gather') x.pos.copy(ahead(220)).add(new p.pos.constructor((k++ - 1) * 20, 0, 0)); };
        const blobs = () => E.list.filter((x) => x.type === 'lavaBlob' && !x.dead);
        if (!r.e.dead) {
          r.e.pos.copy(ahead(220)); E.kill(E.list.indexOf(r.e), true);
          L.split = E.list.filter((x) => x.type === 'lavaBlobling').length;
          for (let k = 0; k < 30 * 12 && !blobs().length; k++) { if (k < 30 * 4.5) pin(); lift(); G.step(1 / 30); }
          const m = blobs()[0];
          L.merged = !!m; L.mergedGen = m?.splitGen ?? null;
          if (m) {
            m.pos.copy(ahead(220)); E.kill(E.list.indexOf(m), true);
            L.split2 = E.list.filter((x) => x.type === 'lavaBlobling').length;
            for (let k = 0; k < 30 * 9; k++) { pin(); lift(); G.step(1 / 30); }
            L.again = blobs().length;
          }
        }
        out.moves.lavaBlob = L;
      }
      clear();
      // Bubble Frog: puffs its cheeks and blows bubbles; one that gets you holds you (slow), and a barrel roll pops it.
      {
        const r = fly('bubbleFrog', () => ahead(140, 10), 30 * 6);
        const B = { states: r.states, blown: r.e.blown || 0 };
        let s = E.shots.find((x) => x.bubble);
        if (!s && !r.e.dead) { r.e.cd = 0; for (let k = 0; k < 30 * 4 && !(s = E.shots.find((x) => x.bubble)); k++) { lift(); G.step(1 / 30); } }
        if (s) {
          s.pos.copy(p.pos);
          G.step(1 / 30);
          const F = E.foeState || {};
          B.trapped = F.trapped || 0;
          step(10);
          B.slow = +(p.speed / p.baseSpeed).toFixed(2);
          p.startManeuver('left');
          step(3);
          B.popped = !E.foeState?.trap; B.rolledOut = E.foeState?.rolledOut || 0;
        }
        out.moves.bubbleFrog = B;
      }
      clear();
      // Ink Squid: close in and it squirts an ink cloud and jets off, then fires ink darts; fly into the cloud and ink
      // splats over your view, then wipes off.
      {
        const r = fly('inkSquid', () => ahead(60), 30 * 5);
        const I = { states: r.states, squirts: r.e.squirts || 0, darts: r.e.shot || 0 };
        let c = E.foeState?.ink?.[0];
        if (!c && !r.e.dead) { r.e.inkCd = 0; for (let k = 0; k < 60 && !(c = E.foeState?.ink?.[0]); k++) { r.e.pos.copy(ahead(40)); lift(); G.step(1 / 30); } }
        if (c) {
          c.hit = false; // (you may have flown through this one already, above: this time it's the splat that's measured)
          p.pos.copy(c.at);
          G.step(1 / 30);
          const el = document.getElementById('foe-ink');
          I.splat = E.foeState.splats || 0; I.inkOn = +(el?.style.opacity || 0);
          step(30 * 3);
          I.inkOff = +(document.getElementById('foe-ink')?.style.opacity || 0);
        }
        out.moves.inkSquid = I;
      }
      clear();
      // Wind-Up Knight: winds its key, jousts, runs down; bullets from the front plink off its tin, from behind they don't.
      {
        const r = fly('windupKnight', () => ahead(160, 10), 30 * 8);
        const K = { states: r.states, jousts: r.e.jousts || 0 };
        if (!r.e.dead) {
          const k = r.e; k.state = 'idle'; k.look = p.forward.clone(); k.face = k.look;
          K.front = E.guarded(k, { vel: p.forward.clone().multiplyScalar(-300) }, k.pos.clone());
          K.back = E.guarded(k, { vel: p.forward.clone().multiplyScalar(300) }, k.pos.clone());
          K.keyWeak = (k.mesh.userData.parts?.[0]?.mult || 1) > 1;
        }
        out.moves.windupKnight = K;
      }
      clear();
      // Jack-in-the-Cloud: waits in your path; close in and it rattles, springs out (its head a weak spot only then), back.
      {
        let weakOut = false, weakIn = true, headHit = null, shot = null;
        const r = fly('jackCloud', () => ahead(160, 0), 30 * 7, (e) => {
          const pt = e.mesh.userData.part;
          if (shot && headHit === null) headHit = +(shot.hp - e.hp).toFixed(2);
          if (e.state === 'out' && e.ext > 0.5 && !pt.broken) {
            weakOut = true;
            // A real bullet on its head, out on the spring: double damage.
            if (!shot && e.ext >= 0.99) { e.mesh.updateMatrixWorld(true); const n0 = p.bullets.length; p.fire(); for (const b of p.bullets.slice(n0, n0 + 1)) { b.pos.copy(e.mesh.userData.head.getWorldPosition(new p.pos.constructor())); b.vel.set(0, 0, 0); } p.bullets.slice(n0 + 1).forEach((b) => { b.life = 0; b.pos.y += 1e4; }); shot = { hp: e.hp, dmg: p.bullets[n0]?.dmg || 1 }; }
          }
          if (e.state === 'idle' && !pt.broken) weakIn = false;
        });
        out.moves.jackCloud = { states: r.states, pops: r.e.pops || 0, punches: r.e.punches || 0, weakOut, weakIn, headHit, dmg: shot?.dmg ?? null };
      }
      clear();
      // Ribbon Serpent: weaves and dives; its head can't be hurt till every ribbon segment is shot off.
      {
        const r = fly('ribbonSerpent', () => ahead(100, 0), 30 * 6);
        const R = { states: r.states, dives: r.e.dives || 0 };
        if (!r.e.dead) {
          const e = r.e;
          // Real bullets: one on the head bounces off (no hurt while ribbon is left), then each segment is shot off.
          const at = (o) => { e.mesh.updateMatrixWorld(true); return o.getWorldPosition(new p.pos.constructor()); };
          const shoot = (o) => { const n0 = p.bullets.length; p.fire(); for (const b of p.bullets.slice(n0)) { b.pos.copy(at(o)); b.vel.set(0, 0, 0); } G.step(1 / 30); };
          shoot(e.mesh.userData.head);
          R.headFirst = { hp: e.hp, dead: e.dead };
          for (const part of e.mesh.userData.parts) for (let k = 0; k < 6 && !part.broken && !e.dead; k++) shoot(part.obj);
          R.segsBroken = e.mesh.userData.parts.filter((x) => x.broken).length;
          step(2);
          R.bare = { hp: e.hp, flag: !!e.bare };
        }
        out.moves.ribbonSerpent = R;
      }
      clear();
      // Gumball Gatling: runs along the ground, cranks, sprays a burst of gumballs that bounce off the ground.
      {
        let bounced = 0, ball = null;
        const r = fly('gumballGatling', () => ahead(160), 30 * 8, () => { for (const s of E.shots) if (s.bounces !== undefined) { ball ||= s; bounced = Math.max(bounced, s.bounces); } });
        // Aimed up at you, most gumballs that miss come down far behind: one is dropped onto the ground to see it bounce.
        if (!bounced && ball) {
          if (!E.shots.includes(ball)) { ball.life = 3; E.shots.push(ball); G.scene.add(ball.mesh); }
          const g = Math.max(G.terrain.surfaceHeight(ball.pos.x, ball.pos.z), G.world.seaLevel);
          ball.pos.y = g + 3; ball.vel.set(0, -20, 0); ball.life = Math.max(ball.life, 2);
          for (let k = 0; k < 10 && E.shots.includes(ball); k++) { G.step(1 / 30); bounced = Math.max(bounced, ball.bounces); }
        }
        out.moves.gumballGatling = { states: r.states, fired: r.e.fired || 0, bounced };
      }
      clear();
      // Marble Roller: rolls, bounces and kicks itself up at you.
      {
        const r = fly('marbleRoller', () => ahead(170), 30 * 14);
        out.moves.marbleRoller = { states: r.states, kicks: r.e.kicks || 0, bounces: r.e.bounces || 0 };
      }
      clear();
      // A real bullet on a spot (the way the boomerang test does it): it hits whatever's there this step.
      const shootAt = (pos) => { const n = p.bullets.length; p.fire(); for (const b of p.bullets.slice(n)) { b.pos.copy(pos); b.vel.set(0, 0, 0); } G.step(1 / 30); };
      // Pong Paddles: they rally the ball faster each hit, zip on ahead once you're past, and go down with both paddles.
      {
        let top = 0;
        const r = fly('pongPaddles', () => ahead(240), 30 * 8, (e) => { top = Math.max(top, e.court?.speed || 0); });
        const m = out.moves.pongPaddles = { rallies: r.e.rallies || 0, zips: r.e.zips || 0, faster: top > 60 };
        if (!r.e.dead) {
          const parts = r.e.mesh.userData.parts, at = new p.pos.constructor();
          for (const part of parts) for (let k = 0; k < 12 && !part.broken && !r.e.dead; k++) { r.e.mesh.updateMatrixWorld(true); shootAt(part.obj.getWorldPosition(at)); }
          step(2);
          m.oneDown = parts.filter((x) => x.broken).length; m.dead = r.e.dead;
        }
      }
      clear();
      // Magnet Bot: charges its magnet, then pulls you in; its magnet is a weak spot only while lit.
      {
        let pulled = 0, lit = false, unlit = false;
        const r = fly('magnetBot', () => ahead(110, 4), 30 * 10, (e) => {
          if (e.state === 'pull' && p.gust.lengthSq() > 4) pulled++;
          if (e.state === 'pull') lit ||= !e.mesh.userData.part.broken;
          if (e.state === 'idle') unlit ||= e.mesh.userData.part.broken;
        });
        out.moves.magnetBot = { states: r.states, pulls: r.e.pulls || 0, pulled, lit, unlit };
      }
      clear();
      // Alarm Clock Bomber: rings, then drops ticking bells that burst; two hits while it rings snooze it (no bells).
      {
        E.foeBursts = 0;
        const r = fly('alarmClock', () => ahead(70, 45), 30 * 10);
        const m = out.moves.alarmClock = { states: r.states, drops: r.e.drops || 0, bursts: E.foeBursts || 0 };
        clear();
        const e = E.spawn('alarmClock', ahead(70, 45));
        Object.assign(e, { state: 'ring', stateT: 0, snoozes: 0, hp0: e.hp, cd: 1e9 });
        const bells = () => E.shots.filter((x) => x.bell).length;
        for (let k = 0; k < 30 * 2 && e.state === 'ring' && !e.dead; k++) { if (k % 10 === 5) { e.mesh.updateMatrixWorld(true); shootAt(e.pos); } else { lift(); G.step(1 / 30); } }
        step(30 * 2);
        Object.assign(m, { snoozed: e.snoozed || 0, afterSnooze: bells(), snoozeDrops: e.drops || 0 });
      }
      clear();
      // Peekaboo Ghost: dead ahead (in your sights) it fades and drifts off; behind you, it creeps up and pops out: BOO.
      {
        let faint = 1;
        const r = fly('peekabooGhost', () => ahead(140, 5), 30 * 3, (e) => { if (e.state === 'shy') faint = Math.min(faint, e.alpha); });
        const m = out.moves.peekabooGhost = { shyStates: r.states, faint: +faint.toFixed(2), shyBoos: r.e.boos || 0 };
        clear();
        const b = fly('peekabooGhost', () => ahead(-110, 5), 30 * 8);
        Object.assign(m, { states: b.states, boos: b.e.boos || 0, hits: b.hits.length });
      }
      clear();
      // Pumpkin Hopper: hops along the ground, lobs seeds; hurt, its lid pops off and it hops faster.
      {
        const r = fly('pumpkinHopper', () => ahead(160), 30 * 10);
        const m = out.moves.pumpkinHopper = { states: r.states, hops: r.e.hops || 0, lobs: r.e.lobs || 0 };
        clear();
        const h = E.spawn('pumpkinHopper', ahead(120)); h.hp = 3; step(5);
        m.crossed = !!h.crossed; m.lidUp = h.mesh.userData.lid.position.y > 3;
      }
      clear();
      // Moon Mole: digs after your shadow (out of reach), rumbles, bursts up throwing rocks, falls back, digs in again.
      {
        let hidden = false, rocks = 0;
        const fireOrb = E.fireOrb;
        E.fireOrb = function (...a) { rocks++; return fireOrb.apply(this, a); };
        const r = fly('moonMole', () => ahead(120), 30 * 10, (e) => { if (e.state === 'dig') hidden ||= e.shield === 0 && !e.mesh.userData.body.visible; });
        E.fireOrb = fireOrb;
        out.moves.moonMole = { states: r.states, bursts: r.e.bursts || 0, rocks, hidden };
      }
      clear();
      // Gravity Hopper: hops about, its throat glows, its tongue shoots and catches you and reels you in; a roll frees you.
      {
        let pulled = 0, rolled = false;
        const r = fly('gravityHopper', () => ahead(80), 30 * 10, (e) => {
          if (e.state === 'grab') { if (p.gust.lengthSq() > 4) pulled++; if (e.stateT > 0.6 && !rolled) { rolled = true; p.startManeuver('left'); } }
        });
        out.moves.gravityHopper = { states: r.states, grabs: r.e.grabs || 0, pulled, breaks: r.e.breaks || 0 };
      }
      clear();
      // Patch-Up Hummingbird: finds a hurt enemy and patches it back up.
      {
        into('Meadowlands'); lift();
        const w = E.spawn('pinwheelWasp', ahead(160, 10)); w.hp = 1; w.cd = 1e9;
        const h = E.spawn('patchHummer', ahead(110));
        const seen = new Set();
        let top = 1;
        step(30 * 8, () => { seen.add(h.state); if (!w.dead) top = Math.max(top, w.hp); });
        out.moves.patchHummer = { states: [...seen], patches: h.patches || 0, waspHp: top, full: FOES.pinwheelWasp.hp };
      }
      clear();
      // Hiccup Imp: a smoke puff shows where it pops up; it vanishes, pops out there (hic!) and fires a spark.
      {
        let puffShown = false, gone = false;
        const r = fly('hiccupImp', () => ahead(90), 30 * 8, (e) => {
          if (e.state === 'puff') puffShown ||= e.mesh.userData.puff.visible;
          if (e.state === 'gone') gone ||= !e.mesh.userData.body.visible && e.shield === 0;
        });
        out.moves.hiccupImp = { states: r.states, hops: r.e.hops || 0, fired: r.e.fired || 0, puffShown, gone };
      }
      clear();
      // Never stuck on your tail (your guns only fire forward): a flyer left behind you swings back out in front; a
      // ground one left behind gives up and goes.
      {
        into('Meadowlands'); lift();
        const w = E.spawn('pinwheelWasp', ahead(-140, 10)); w.cd = 1e9;
        let inFront = false;
        step(30 * 9, () => { const d = w.pos.clone().sub(p.pos); inFront ||= d.dot(p.forward) / d.length() > 0.5; });
        into('Autumn Woods'); lift();
        const h = E.spawn('pumpkinHopper', ahead(-150));
        step(30 * 11);
        out.front = { swings: w.swings || 0, inFront, groundGone: !E.list.includes(h) };
      }
      clear();
      // Shot down, each earns its sticker; each has a sticker page and a dev menu button.
      for (const t of kinds) { into(FOES[t].lands[0]); lift(); const e = E.spawn(t, ahead(120)); E.kill(E.list.indexOf(e), true); }
      out.stickers = kinds.filter((t) => G.stickers.has(t) && STICKERS[t]?.length === 3).length;
      out.devButtons = kinds.filter((t) => document.querySelector(`#devmenu [data-foe="${t}"]`)).length;
      out.kinds = kinds.length;
      clear();
      return out;
    }));
    await ctx.close();
    // Closing the last side context hands the main page its live frames back (an evaluate it isn't waited on): wait for
    // it here, so the browser isn't closed under it. A string evaluate: it shifts no reseed (and no check comes after).
    await page.evaluate('0');
  }
  report.foes = foes;

  console.log(JSON.stringify(report, null, 2));

  const checks = [
    [(({ foes: q }) => q.offInTests && q.offPicks.length === 0 && q.stray.length === 0 && q.unpicked.length === 0 && q.perLand['Meadowlands']?.includes('pinwheelWasp') && q.perLand['Dune Sea']?.includes('pogoCactus'))(report), `new enemies (foes.js): none in the sky while other checks run; let in, each spawns in its own lands only (${JSON.stringify(report.foes && { off: report.foes.offPicks, perLand: report.foes.perLand, stray: report.foes.stray, unpicked: report.foes.unpicked })})`],
    [(({ foes: { moves: { pinwheelWasp: w } } }) => ['spin', 'gust', 'sting'].every((s) => w.states.includes(s)) && w.shoves >= 1 && w.shoved > 0)(report), `new enemies: a Pinwheel Wasp spins up, its gust ring shoves you off course, then it stings (${JSON.stringify(report.foes?.moves?.pinwheelWasp)})`],
    [(({ foes: { moves: { copycatCrow: c } } }) => c.answered >= 2 && c.shots >= c.answered && c.rolls >= 1 && c.rollShield === 0)(report), `new enemies: a Copycat Crow shoots back when you shoot, and rolls when you roll, out of reach mid-roll (${JSON.stringify(report.foes?.moves?.copycatCrow)})`],
    [(({ foes: { moves: { dustBunny: b } } }) => b.ball && b.ballHp >= 6 && b.after >= 3 && b.stickerBall)(report), `new enemies: Dust Bunnies roll together into a Dust Ball, which bursts back into bunnies when shot down (${JSON.stringify(report.foes?.moves?.dustBunny)})`],
    [(({ foes: { moves: { boomerangBeetle: b } } }) => b.states.includes('wind') && b.throws >= 1 && ['out', 'back', 'home'].every((l) => b.legs.includes(l)) && b.broke)(report), `new enemies: a Boomerang Beetle winds up and throws, the boomerang sails out, comes back round and heads home, and a bullet breaks it (${JSON.stringify(report.foes?.moves?.boomerangBeetle)})`],
    [(({ foes: { moves: { pogoCactus: c } } }) => c.states.includes('sit') && c.states.includes('hop') && c.sprays >= 1 && c.needles >= 10 && c.top >= 25)(report), `new enemies: a Pogo Cactus coils, bounces up high and sprays a ring of needles at the top (${JSON.stringify(report.foes?.moves?.pogoCactus)})`],
    [(({ foes: { moves: { snowballRumbler: s } } }) => s.states.includes('roll') && s.states.includes('crouch') && s.states.includes('leap') && s.leaps >= 1 && s.size > 1.2 && s.hp > 4)(report), `new enemies: a Snowball Rumbler grows as it rolls (more hits to stop it), crouches and leaps at you (${JSON.stringify(report.foes?.moves?.snowballRumbler)})`],
    [(({ foes: { moves: { yoyoSpider: y } } }) => ['wind', 'down', 'up'].every((s) => y.states.includes(s)) && y.drops >= 1 && y.snipped && y.fellDead)(report), `new enemies: a Yo-Yo Spider winds up and drops on its thread, climbs back, and a bullet on the thread drops it for good (${JSON.stringify(report.foes?.moves?.yoyoSpider)})`],
    [(({ foes: { moves: { lavaBlob: l } } }) => l.lobs >= 1 && l.split === 3 && l.merged && l.mergedGen === 1 && l.split2 === 3 && l.again === 0)(report), `new enemies: a Lava Lamp Blob lobs lava, bursts into three blobs that flow back into one, and only once (${JSON.stringify(report.foes?.moves?.lavaBlob)})`],
    [(({ foes: { moves: { bubbleFrog: b } } }) => b.states.includes('puff') && b.blown >= 1 && b.trapped >= 1 && b.slow <= 0.5 && b.popped && b.rolledOut >= 1)(report), `new enemies: a Bubble Frog puffs and blows bubbles; one holds you slow until a barrel roll pops it (${JSON.stringify(report.foes?.moves?.bubbleFrog)})`],
    [(({ foes: { moves: { inkSquid: i } } }) => i.states.includes('jet') && i.squirts >= 1 && i.darts >= 1 && i.splat >= 1 && i.inkOn > 0.5 && i.inkOff === 0)(report), `new enemies: an Ink Squid squirts ink and jets off, fires ink darts, and its cloud splats ink over your view that wipes off (${JSON.stringify(report.foes?.moves?.inkSquid)})`],
    [(({ foes: { moves: { windupKnight: k } } }) => ['wind', 'joust', 'run'].every((s) => k.states.includes(s)) && k.jousts >= 1 && k.front === true && k.back === false && k.keyWeak)(report), `new enemies: a Wind-Up Knight winds up, jousts and runs down; its tin front turns bullets, its back and key don't (${JSON.stringify(report.foes?.moves?.windupKnight)})`],
    [(({ foes: { moves: { jackCloud: j } } }) => ['rattle', 'out', 'back'].every((s) => j.states.includes(s)) && j.pops >= 1 && j.weakOut && j.weakIn && j.headHit >= 1.9 * j.dmg)(report), `new enemies: a Jack-in-the-Cloud rattles, springs out and back, its head a weak spot only while out (${JSON.stringify(report.foes?.moves?.jackCloud)})`],
    [(({ foes: { moves: { ribbonSerpent: r } } }) => r.states.includes('rear') && r.states.includes('dive') && r.headFirst?.hp >= 900 && !r.headFirst.dead && r.segsBroken === 7 && r.bare?.flag && r.bare.hp <= 4)(report), `new enemies: a Ribbon Serpent weaves and dives, and its head opens up only once every ribbon segment is shot off (${JSON.stringify(report.foes?.moves?.ribbonSerpent)})`],
    [(({ foes: { moves: { gumballGatling: g } } }) => ['run', 'crank', 'fire'].every((s) => g.states.includes(s)) && g.fired >= 6 && g.bounced >= 1)(report), `new enemies: a Gumball Gatling runs, cranks and sprays gumballs that bounce off the ground (${JSON.stringify(report.foes?.moves?.gumballGatling)})`],
    [(({ foes: { moves: { marbleRoller: m } } }) => m.states.includes('roll') && m.states.includes('air') && m.kicks >= 1 && m.bounces >= 1)(report), `new enemies: a Marble Roller rolls, bounces and kicks itself up at you (${JSON.stringify(report.foes?.moves?.marbleRoller)})`],
    [(({ foes: { moves: { pongPaddles: g } } }) => g.rallies >= 3 && g.faster && g.zips >= 1 && g.oneDown === 2 && g.dead)(report), `new enemies: Pong Paddles rally a ball across your path faster each hit, zip on ahead once you're past, and go down with both paddles (${JSON.stringify(report.foes?.moves?.pongPaddles)})`],
    [(({ foes: { moves: { magnetBot: m } } }) => m.states.includes('charge') && m.states.includes('pull') && m.pulls >= 1 && m.pulled >= 10 && m.lit && m.unlit)(report), `new enemies: a Magnet Bot charges its magnet and pulls you in, its magnet a weak spot only while lit (${JSON.stringify(report.foes?.moves?.magnetBot)})`],
    [(({ foes: { moves: { alarmClock: c } } }) => c.states.includes('ring') && c.drops >= 1 && c.bursts >= 1 && c.snoozed >= 1 && c.snoozeDrops === 0 && c.afterSnooze === 0)(report), `new enemies: an Alarm Clock Bomber rings, then drops ticking bells that burst; two hits while it rings snooze it (${JSON.stringify(report.foes?.moves?.alarmClock)})`],
    [(({ foes: { moves: { peekabooGhost: g } } }) => g.shyStates.includes('shy') && g.faint < 0.5 && g.shyBoos === 0 && g.states.includes('creep') && g.states.includes('peek') && g.boos >= 1)(report), `new enemies: a Peekaboo Ghost fades when you look at it, and creeps up from behind, giggles, then pops out (${JSON.stringify(report.foes?.moves?.peekabooGhost)})`],
    [(({ foes: { moves: { pumpkinHopper: h } } }) => h.states.includes('sit') && h.states.includes('hop') && h.hops >= 3 && h.lobs >= 1 && h.crossed && h.lidUp)(report), `new enemies: a Pumpkin Hopper hops along the ground and lobs seeds; hurt, its lid pops off and it gets cross (${JSON.stringify(report.foes?.moves?.pumpkinHopper)})`],
    [(({ foes: { moves: { moonMole: m } } }) => ['dig', 'rumble', 'rise', 'fall'].every((s) => m.states.includes(s)) && m.bursts >= 1 && m.rocks >= 8 && m.hidden)(report), `new enemies: a Moon Mole digs after your shadow out of reach, rumbles, bursts up throwing rocks and falls back (${JSON.stringify(report.foes?.moves?.moonMole)})`],
    [(({ foes: { moves: { gravityHopper: h } } }) => ['throat', 'tongue', 'grab'].every((s) => h.states.includes(s)) && h.grabs >= 1 && h.pulled >= 5 && h.breaks >= 1)(report), `new enemies: a Gravity Hopper's throat glows, its tongue catches you and reels you in, and a roll breaks free (${JSON.stringify(report.foes?.moves?.gravityHopper)})`],
    [(({ foes: { moves: { patchHummer: h } } }) => h.states.includes('patch') && h.patches >= 1 && h.waspHp >= 3 && h.waspHp <= h.full)(report), `new enemies: a Patch-Up Hummingbird flies to a hurt enemy and patches it up, never past full (${JSON.stringify(report.foes?.moves?.patchHummer)})`],
    [(({ foes: { moves: { hiccupImp: i } } }) => ['puff', 'gone', 'pop'].every((s) => i.states.includes(s)) && i.hops >= 2 && i.fired >= 2 && i.puffShown && i.gone)(report), `new enemies: a Hiccup Imp shows a puff where it'll pop up, vanishes, pops out and sparks (${JSON.stringify(report.foes?.moves?.hiccupImp)})`],
    [(({ foes: { front: f } }) => f.swings >= 1 && f.inFront && f.groundGone)(report), `new enemies: none sits on your tail where your guns can't reach: a flyer behind you swings back out in front, a ground one gives up (${JSON.stringify(report.foes?.front)})`],
    [(({ foes: q }) => q.stickers === q.kinds && q.devButtons === q.kinds && q.kinds >= 6)(report), `new enemies: each earns its sticker when shot down, and each has a dev menu button (${JSON.stringify(report.foes && { stickers: report.foes.stickers, devButtons: report.foes.devButtons, kinds: report.foes.kinds })})`],
    [(({ babies: q }) => q && q.offInTests === true && q.hidesItself && Math.abs(q.onGround - 1.6) < 1 && q.alive && q.joined === 'following' && q.joinPts >= 20 && q.nest >= 950 && q.mamaFlies && q.keepsUp > 0 && q.keepsUp < 40 && q.lost === 'lost' && q.chipLost && q.back === 'following' && q.home === 'home' && q.homePts >= 150 && q.coin === 1 && q.flewOff && q.second?.[0] === 'home' && q.second?.[1] === 1 && q.third?.[0] === 'home' && q.third?.[1] === 0 && q.flightCoins === 2 && q.spaceFloats && q.zoneTakes && q.reset)(report), `lost baby planes: one hides by itself in a land (on the ground, or floating where there's no ground), alive while it waits; flying close makes it join (+20) and puts its nest about 1000+ m off with mama circling; it flies beside you at cruise (within 40 m), gets lost when you boost far away and rejoins when you go back; at the nest it pays +150 and a hangar coin, at most 2 coins a flight, then the family flies off; a land change takes it away (${JSON.stringify(report.babies)})`],
    [(({ gates: q }) => q && q.offInTests === true && q.cave === false && q.reef === false && q.space === false && q.meadow === true && q.placed && q.faces > 300 && q.animated && q.doorsHold > 0 && q.rockHolds && q.flipped === 'opening' && q.switchPts === 15 && q.shook && q.state === 'open' && q.iris > 20 && q.lit && q.path === 80 && q.coin === 1 && q.again === 0 && q.coinAgain === 1 && q.skipped?.[0] === 70 && q.skipped?.[1] === 0 && q.second?.[0] === 80 && q.second?.[1] === 1 && q.third?.[0] === 80 && q.third?.[1] === 0 && q.flightCoins === 2 && q.gone && q.reset)(report), `switch gates: a big stone bastion with a sealed gate appears ahead in lands with ground (none in the caves, on the reef or in space); braziers flicker and the switch's gem breathes and glints (no light column); rock and the shut door are solid; shooting the hidden switch pays +15, shakes the ground and spirals the round door open, and the hall, the rings and the coin light up; the secret path pays +10 a ring and +50, and the coin pays a hangar coin only with every ring threaded, once per gate and at most 2 coins a flight; far behind, it goes (${JSON.stringify(report.gates)})`],
    [(({ rivers: q }) => q && q.offInTests === true && q.cave === 'none:0' && q.reef === 'none:0' && q.space === 'space:1' && q.meadow === 'sky:1' && q.clear > 15 && q.animated && q.full > 45 && q.gain > 1.2 && q.pull > 1.5 && q.pull < 8 && q.score1s === 0 && q.score === 5 && q.again === 5 && q.against < 0.5 && q.beside < 0.5 && q.end < q.full * 0.4 && q.gone)(report), `wind rivers: every open-sky land has streams of fast air (solar wind in space, none in the caves or on the reef), well clear of the ground and always flowing; heading down one carries you along hard, gently pulling you toward its middle, nothing against it, beside it or near its ends; +5 once per river after 1.5 s riding; it fades and goes (${JSON.stringify(report.rivers)})`],
    [(({ traffic: q }) => q && q.offInTests === true && q.cave === 'balloon' && q.caveFits && q.reef === 'airship' && /^(airship|liner)(,(airship|liner))?$/.test(q.space) && q.meadow && q.count >= 2 && q.moved > 5 && q.animated && q.pass === 5 && q.passOnce === 5 && q.bumped === 1 && q.shoveUp && q.slower && q.clearing > 3 && q.harmless && q.gone)(report), `sky traffic: every land has friendly craft in its own look (lantern balloons inside the caves, submarines on the reef, shuttles and airships in space); they move and animate; a close pass pays +5 once; a bump does no harm, slows you and nudges you off (never down); far behind, they go (${JSON.stringify(report.traffic)})`],
    [(({ aces: a }) => a && a.ready && a.relaxBlocks && a.hook && a.notYet && a.due && !a.early && a.arrived && a.allNames && a.hp === '5,5,5' && a.behind && a.bar.includes('Sour Kestrels') && a.arriveToast
      && a.breakFrames < 900 && a.regulars === 0 && a.fired && a.regroup && a.reform && a.downToast && a.angry && a.newLead && a.lastToast && a.gain === a.expect && a.allToast && a.over && a.noCoins && a.barGone
      && a.visit2 && a.later && a.fleeing && a.wentHome && a.dev)(report), `ace squadron: every 3 new lands, 10 s later, the Sour Kestrels (Captain Vinegar, Lieutenant Gripe, Lieutenant Huffle) arrive from behind with a bar, regulars hold off, the V breaks into attack runs that fire bursts, then regroups; each one down is called out, all three pay the squadron bonus (no coins); visit 2 is tougher; time up, the rest fly home (${JSON.stringify(report.aces)})`],
    [(({ islands: i }) => i.count >= 10 && i.kinds.split(',').length >= 4 && i.deck && i.roof && i.under && i.beside && i.inRock && i.canLand && i.crashed && i.at && i.dug === 0)(report), `sky islands: several shapes, and solid: the deck is ground you can land on, the underside a roof, flying into one crashes you and digs no crater below (${JSON.stringify(report.islands)})`],
    [(({ pad: p }) => p.idle.pitch === 0 && !p.idle.shoot && p.dead.pitch === 0 && p.dead.roll === 0 && p.climb.pitch > 0.95 && p.bank.roll > 0.95
      && p.fire.shoot && p.fire.boost && p.fire.yaw === 1 && p.stunt.length === 1 && p.stunt[0] === 'up' && p.cleared && p.pressed.join() === 'A,Start'
      && p.rumble.length === 1 && p.rumble[0].type === 'dual-rumble' && p.rumble[0].strongMagnitude > 0.3 && p.keysStill > 0.95)(report), `gamepad: left stick flies (deadzone, up climbs), RT shoots, LT boosts, RB rudder, a right-stick push is one stunt (dropped if queued before take-off or resume), A and Start press once each, a hit rumbles, and the keyboard still flies with no pad (${JSON.stringify(report.pad)})`],
    [(({ damage: d }) => d && d.full.stage === 0 && d.full.puffs === 0 && d.full.sputters === 0 && d.light.stage === 1 && d.light.puffs > 0 && d.light.sputters === 0
      && d.heavy.stage === 2 && d.heavy.puffs > d.light.puffs && d.heavy.sputters >= 1 && d.critical.stage === 3 && d.critical.puffs > d.heavy.puffs && d.critical.sputters >= 2 && d.critical.minProp < 0.5)(report), `visible damage: a full hull trails no smoke; light, heavy and critical damage trail more smoke each, and heavy and critical damage make the engine sputter (${JSON.stringify(report.damage)})`],
    [(({ portals: q }) => q && !q.forced && !q.two && q.three && q.boss && !q.rush && q.opened && q.entered && q.floor && q.still && q.stars === 22
      && q.ready && q.ready.held && q.ready.lead >= 200 && q.focus && q.cheer && q.cardBack
      && q.clear && q.clear.why === 'clear' && q.clear.got === 22 && q.clear.coin === 3 && q.clear.coins === 3 && q.clear.stored && q.clear.score === 22 * 25 + 400 && q.clear.gained >= q.clear.score && q.back
      && q.bump && q.bump.why === 'bump' && q.bump.got === 3 && q.bump.coin === 0 && q.bump.coins === 0 && !q.bump.dead
      && q.time && q.time.why === 'time' && q.time.coin === 0 && q.time.coins === 0
      && q.second && q.needle && q.needle.trial === 'needle' && q.needle.why === 'clear' && q.needle.got === 18 && q.needle.coin === 3 && q.needle.coins === 3
      && !q.fourOnly && q.third && q.cork && q.cork.trial === 'corkscrew' && q.cork.why === 'clear' && q.cork.got === 20 && q.cork.coin === 4 && q.cork.coins === 4 && q.max
      && q.fair && q.fair.length === 3 && q.fair.every((t) => t.lead >= 200 && t.pace <= 0.85 * t.cruise))(report), `secret portals: earned by a boss or three real objectives (never forced or in Boss Rush), up to three a flight (another boss or five more objectives each), each a harder trial (Prism Run 3 coins, Needle Run 3, Corkscrew 4) whose clock leaves slack at cruising speed; through the ring the Prism Vault holds the world still; a countdown holds the clock, the first prism is 200 m+ ahead and the HUD points at it with the objective card hidden; prisms pay score only, a clean clear pays exactly 3 hangar coins in a gold callout, a bump or running out of time pays none, and you come back at the ring (${JSON.stringify(report.portals)})`],
    [(({ finalForm: f }) => f && f.all && f.calm && f.form === 'Emperor Drone' && f.state === 'morph' && f.aura && f.held && f.frames < 400 && f.ring >= 30 && f.grew > 1.05 && f.dev === 'The Goose Empress')(report), `boss final forms: every boss has one; at full hull nothing, under a quarter King Drone becomes Emperor Drone (aura, swell, fire held while it morphs) and then fires its Supernova Ring; the dev button transforms a boss (${JSON.stringify(report.finalForm)})`],
    [(({ escort: x }) => x && x.type === 'escort' && x.inScene && x.size >= 40 && x.barShown && x.bar.includes('Cargo Blimp') && x.spawned && x.line && x.told >= 1.2 && x.oneAtATime
      && x.reward && x.moved > 20 && x.waits && x.waitNote && x.failed && x.delivered)(report), `escort missions: a big cargo blimp with a health bar flies its route; raiders telegraph each dive (red glow and line, one at a time) and a hit costs the blimp hull; far from you it waits; zero hull fails, the drop-off ring completes it (${JSON.stringify(report.escort)})`],
    [(({ boostLine: b }) => b && b.plainMul === 1.7 && b.mods.every((m) => m === 1) && b.buyOutOfOrder === false && b.lockedBtn.includes('FIRST') && b.wishSkips
      && b.drainRatio === 0.75 && b.afterBtn.includes('FIRST') && b.refillRatio === 1.4 && b.burnMul > 1.84 && b.burnMul < 1.86 && b.allOff && b.chainOn)(report), `hangar boost line: nothing changes without it; Bigger Tank drains boost 25% slower, Quick Refill refills 40% faster, Afterburner boosts at 1.85x; each step needs the one before, and taking the first off takes all three off (${JSON.stringify(report.boostLine)})`],
    [(({ engine: e }) => e && e.hidden && !e.offWithout && e.shown && e.off && e.touchCut && e.noBoost && e.spin < 0.3 && e.sank > 3 && e.stalled && e.noseDrops && e.deadStick === 150 && e.coughing && e.restarted && e.spinBack && e.pauseIgnored)(report), `engine cut-off: nothing without the Hangar upgrade; fitted, G cuts the engine (prop winds down, no boost, the plane sinks while it glides, too slow it stalls and the nose drops), a landing with it off pays the dead-stick bonus, and G again restarts it after a cough (${JSON.stringify(report.engine)})`],
    [(({ missiles: m }) => m && m.hidden && !m.lockedWithout && m.firedWithout === 0 && m.shown && m.locking && m.locked && m.fired === 1 && m.charge === 0 && m.hit && m.left === 0 && m.noSecond && m.touchGray && m.reloading && m.bossDmg === 24)(report), `lock-on missiles: none until bought in the Hangar; fitted, holding F rings and then locks the enemy ahead, letting go fires one homing missile that kills it, the next waits for a slow reload, and it carries a flat 24 damage, boss or not (${JSON.stringify(report.missiles)})`],
    [(({ finds: f }) => f.first === 30 && f.cfg.every[0] === 45 && f.cfg.every[1] === 75 && f.offNone && f.spawned && f.nextIn >= 45 && f.nextIn <= 75 && f.glint.inScene && f.glint.fixedSize && f.glint.hidesBehind && f.expired)(report), `hidden finds: the first waits 30 s, then 45-75 s between finds, none while switched off; each twinkles at a fixed screen size that terrain hides, and goes after its life (${JSON.stringify(report.finds)})`],
    [(({ finds: { spots: s } }) => ['low', 'peak', 'sky'].every((k) => s[k].kinds.length === 1 && s[k].kinds[0] === k && s[k].minD > 150 && s[k].maxD < 1000)
      && s.low.minUp >= 4.9 && s.low.maxUp <= 6.1 && s.peak.minUp >= 4.9 && s.peak.maxUp <= 7.1 && s.sky.minSide >= 69 && (s.sky.minUp >= 199 || s.sky.maxY <= 1080) && s.sky.maxY <= 1080)(report), `hidden finds: spots 150-1000 m away; low ones 6 m over the ground, behind-a-peak ones 7 m over it, sky ones 200-300 m up (never over 1080 m) and 70 m+ off your line (${JSON.stringify(report.finds.spots)})`],
    [(({ finds: { chime: c, farPings: far } }) => c.length === 1 && c[0][0] > 0.5 && c[0][1] > 0.9 && c[0][1] < 1.5 && far === 0)(report), `hidden finds: within 220 m a chime pings on the find's side, none from 300 m (${JSON.stringify({ chime: report.finds.chime, far: report.finds.farPings })})`],
    [(({ finds: { warm: w } }) => !w.far.beam && w.far.pip === 'none' && w.far.notes === 0 && !w.mid.beam && w.mid.pip === 'none' && w.mid.notes === 0
      && !w.near.beam && w.near.tall === 0 && w.near.pip === 'block' && w.near.ring && w.near.glint > w.far.glint * 1.4 && w.near.notes.length === 1 && w.near.notes[0].startsWith('✨ Something glints nearby, just ahead')
      && w.side.edge && w.side.note.includes('off to your left') && w.cleared === 'none')(report), `hidden finds get warmer: no column of light at any range, nothing extra from 700 m or 380 m, and at 120 m a bigger twinkle, one "something glints nearby" line and a ring on it (a sparkle at the screen edge when it's off to the side) (${JSON.stringify(report.finds.warm)})`],
    [(({ finds: { warm: { lore: l } } }) => l.lore && !l.bubble && l.bg === 'rgba(0, 0, 0, 0)' && l.border === '0px' && l.frame === 'block' && l.ring === 'none'
      && /^📜 \d+ m$/.test(l.tag) && l.edge.edge && l.edge.arrow === 'block' && l.edge.spark === 'none' && l.edge.ang.endsWith('rad') && l.coinRing)(report),
      `lore note marker: parchment corner brackets and a "📜 120 m" tag with no box behind it, a scroll and chevron at the screen edge; coins keep their ring (${JSON.stringify(report.finds.warm.lore)})`],
    [(({ finds: { reward: r, note: n } }) => r.open && r.flying === 1 && r.glow.startsWith('gold') && r.landed && /more for|Enough for/.test(r.goal) && r.folded && n.unfold)(report), `pickup rewards: a coin flies into the tally under the score, rolls it up to the wallet, names what it brings closer in the Hangar, then folds away; a lore card unrolls (${JSON.stringify({ reward: report.finds.reward, unfold: report.finds.note.unfold })})`],
    [(({ finds: { coin: c } }) => c.gone && c.score === 120 && c.boost === 1 && Math.abs(c.hull - 30) < 0.01 && c.run === 1 && c.total === 1 && c.stored === '1')(report), `hidden coin: +120, boost refilled, +20 hull, counted and remembered (${JSON.stringify(report.finds.coin)})`],
    [(({ finds: { note: n, title: t, last: l, allRead: a, reset: r, n: N } }) => N === 38 && n.score === 150 && n.shown && !n.paused && n.count === '📜 Lore 1/38' && n.title && n.stored && n.notLast && n.folded && t.startsWith('📜 Lore 1/38 · 🪙 1 hidden coin found') && l.early === 0 && l.stageEarly === 0 && l.then && a === 'coin' && r.none && r.timer === 30 && r.runCoins === 0 && r.lore === 38)(report), `lore notes: +150 and a card "Lore 1/38" (no pause, a click folds it), remembered, counted on the title card; early notes come before later ones; the last page only comes last, then notes turn into coins; a new run keeps what you read (${JSON.stringify({ note: report.finds.note, title: report.finds.title, last: report.finds.last, allRead: report.finds.allRead, reset: report.finds.reset })})`],
    [report.firstObjective === 'hoop', 'first objective is a hoop'],
    [LESSON.type === 'lesson' && LESSON.card && LESSON.hoops === 3 && /hoops/i.test(LESSON.say), `a first-ever flight opens Flight School with its card and three hoops (${JSON.stringify(LESSON)})`],
    [LESSON.calm && LESSON.stillLesson, 'Flight School is calm: no enemies, power-ups or nags while it runs'],
    [LESSON.afterHoops.beat === 1 && LESSON.afterHoops.board && LESSON.afterHoops.sign && /shoot/i.test(LESSON.afterHoops.say), `three hoops lead to a target with a SHOOT! sign and a "shoot" line (${JSON.stringify({ hops: LESSON.hops, after: LESSON.afterHoops })})`],
    [LESSON.floats && LESSON.floats.ahead > 60 && LESSON.floats.dist < 200, `the target floats in front of the plane as it flies (${JSON.stringify(LESSON.floats)})`],
    [LESSON.hitsSeen.join() === '1,2,3' && LESSON.afterTarget.beat === 2 && LESSON.afterTarget.gone && LESSON.afterTarget.cue === 'ROLL LEFT' && LESSON.afterTarget.stunt === 'left', `three hits on the target lead to the stunts, starting with ROLL LEFT (${JSON.stringify({ hits: LESSON.hitsSeen, after: LESSON.afterTarget })})`],
    [LESSON.stunts.map((t) => t.cue).join() === 'ROLL LEFT,ROLL RIGHT,LOOP UP' && LESSON.stunts.map((t) => t.asked).join() === 'left,right,up', `the stunts are called in turn: roll left, roll right, loop up (${JSON.stringify(LESSON.stunts)})`],
    [LESSON.rolling && LESSON.finished && LESSON.reward === 100 && LESSON.cardHidden && LESSON.cueGone && /GRADUATE/.test(LESSON.bannerTitle), `the three stunts finish Flight School: +100, graduation banner, card and call gone (${JSON.stringify({ stunts: LESSON.stunts, finished: LESSON.finished, reward: LESSON.reward })})`],
    [LESSON.seen === '1' && LESSON.countKept && LESSON.nextType === 'hoop', 'Flight School is saved as seen, outside the objective count, and the first real objective is a hoop'],
    [LESSON.skipLocked && LESSON.skipped && LESSON.seenSkips === 'hoop', 'Enter skips Flight School (not in its first 1.5 s), saves it as seen, and it does not come back'],
    [LESSON.dailyType !== 'lesson', 'a Daily Flight never opens Flight School'],
    [report.musicPlaying && report.engineGain <= 0.015, 'calm music plays and the engine stays quiet'],
    [report.musicSection && report.musicSection.mood === 'day' && report.musicSection.texture, 'the music is in a section (music.section shows mood, progression, texture, root)'],
    [report.music.missing.length === 0 && report.music.moods >= 8 && report.music.bad.length === 0, 'every zone\'s mood exists; sections vary progression, texture and key (small steps, back home)'],
    [report.persuasionStages >= 10, 'persuasion escalated through its stages'],
    [report.persuasionPaced === 1, 'persuasion waits 15 s between tactics, however big the neglect'],
    [report.persuasionFirst?.join() === '26,26,20,20', `first nudge waits 26 s for the first 3 objectives, then 20 s (got ${report.persuasionFirst})`],
    [report.tactics.errors.length === 0 && report.tactics.applied + report.tactics.skipped.length === report.tactics.total && report.tactics.skipped.length <= 3 && report.tactics.total >= 35, 'every persuasion tactic applies and disposes without errors'],
    [report.tactics.leftovers.length === 0 && report.tactics.clean, 'persuasion reset() removes every tactic\'s meshes, HUD lines, camera peek and wind'],
    [report.tactics.pillar.onGround && report.tactics.pillar.faded && report.tactics.pillar.solidTop >= report.tactics.pillar.target + 100, `the persuasion light pillar stands on the ground and reaches an objective 1500 m above it, fading out at the top (${JSON.stringify(report.tactics.pillar)})`],
    [report.tactics.peeked && report.tactics.hudLine, 'the cinematic look turns the camera and hot & cold / offers show on the objective card'],
    [report.completedAfterTrophy === 1, 'participation trophy completed the objective'],
    [(({ firstHoop: f }) => f.length === 20 && f.every((h) => h.deg <= 20.1 && h.dist >= 299 && h.dist <= 451))(report.guide), `guidance: a run's first hoop is within 20° of straight ahead and 300-450 m away (${JSON.stringify(report.guide.firstHoop.map((h) => h.deg))})`],
    [report.guide.markerSeen >= 19, `guidance: the first hoop's marker is on screen at the start (${report.guide.markerSeen}/20, 1024×640)`],
    [F.portraitMarker >= 19, `guidance: the first hoop's marker is on screen at the start on a portrait phone too (${F.portraitMarker}/20, 390×844)`],
    [(({ arrow: [a0, a1, a2] }) => a0.shown && a0.faint && !a0.big && a0.label === '' && a1.shown && !a1.faint && !a1.big && a2.shown && !a2.faint && a2.big)(report.guide), 'guidance: an off-screen objective gets a faint unlabelled arrow before persuasion; its arrow steps make it normal, then big'],
    [(({ feeFree: a, feeFree2: b, feePaid: c }) => [a, b].every((r) => r.gain === 100 && r.lines[1] === 'Hints on the house' && !/fee/i.test(r.lines.join())) && c.gain === 76 && c.lines[1] === 'Hint fee -24')(report.guide), 'hint fee: none for the first 3 objectives ("Hints on the house"), charged from the 4th'],
    [(({ par: p }) => p.hoop === 12 && p.card === '⏱ Par 12 s · 12 s left for +60' && !p.hurryEarly && p.late.card === '⏱ Par 12 s · 2 s left for +60' && p.late.hurry && p.cardAfter === '' && p.at10.gain === 160 && p.at10.lines[1].includes('Speed bonus +60') && p.at10.title === 'UNDER PAR!' && p.at10.gold && p.at14.gain === 100 && !/Speed bonus/.test(p.at14.lines.join()) && p.at14.title !== 'UNDER PAR!' && !p.at14.gold && p.timed === 17)(report.guide), `par: the hoop card counts down "Par 12 s · 12 s left", red in the last 3 s; done in 10 s earns the bonus and a gold "UNDER PAR!" banner, in 14 s neither; timed objectives get 60% of their clock (${JSON.stringify(report.guide.par)})`],
    [((g) => g && g.aimErr < 0.01 && g.burst === 3 && g.bump.includes(10) && !g.bump.includes(22) && g.bumpPlain.includes(22))(report.garyCut), `Gary Prime's cut aims 140 m ahead and 25 m up, fires 3, and a bump mid-cut costs 10 (22 otherwise) (${JSON.stringify(report.garyCut)})`],
    [(({ par: { survive: s } }) => s.par === Infinity && s.card === '' && !/Speed bonus/.test(s.done))(report.guide), `par: Hold The Line shows no par and never pays a speed bonus (${JSON.stringify(report.guide.par.survive)})`],
    [(({ four: f }) => f.lines.length === 4 && /^\+3 more world changes/.test(f.lines[3]) && f.lines[2] === 'The trees are blue now.' && f.showAt3s && !f.showAt36s)(report.guide) && report.bannerMaxLines >= 2 && report.bannerMaxLines <= 4, 'banner: at most 4 lines (4 world changes show one and "+3 more"), gone within 3.6 s'],
    [report.zoneBanner.length === 2 && /^Portal open: next stop /.test(report.zoneBanner[1]), `banner: finishing a land shows the points and "Portal open" only (${JSON.stringify(report.zoneBanner)})`],
    [report.guide.loopTasticHoops === 0 && report.guide.loopTasticLoops > 0 && report.guide.loopTasticLoops < 30, 'banner: "LOOP-TASTIC!" is only for the loop objective (200 hoops never), and not every time'],
    [(({ spare: s }) => s.from2.lives === 3 && s.from2.detail.includes('Spare plane +1 ❤️') && s.from5.lives === 5 && s.from5.detail.includes('Hangar full (5 planes)') && s.big.lives === 1e6 && s.forced.lives === 2 && s.from2.par === 25 && s.hearts4 === '❤️❤️❤️❤️')(report.guide), 'spare plane: beating a boss adds a life up to 5 (never removes any, not when forced); 4 lives show 4 hearts'],
    [((g) => g.count === 6 && g.balloons === 0 && g.facing.every((d) => d > 0.99) && g.afterRam === '🎯 0 / 6 hit' && g.afterShot === '🎯 1 / 6 hit' && g.hidden && g.quips === 1 && g.clanks === 1)(report.shootOrFly.gallery), `shooting gallery: 6 bullseye targets (no balloons) face the plane as it circles; a bullet counts with a clank, ramming doesn't and quips once (${JSON.stringify(report.shootOrFly.gallery)})`],
    [((b) => b.count === 5 && b.haloR === 9.5 && b.afterShot === '🎈 0 / 5 popped' && b.afterRam === '🎈 1 / 5 popped')(report.shootOrFly.popper), `balloon popper: 5 glowing balloons; bullets go through, flying into one pops it (${JSON.stringify(report.shootOrFly.popper)})`],
    [report.bossDefeated, 'boss can be defeated'],
    [report.firstBossGap >= 4 && report.firstBossGap <= 7 && report.nextBossGap >= 4 && report.nextBossGap <= 7, 'bosses come every 4 to 7 objectives'],
    [report.chunks > 20, 'terrain is loaded'],
    [report.bossDroppedPowerup, 'boss drops a power-up'],
    [report.objectiveTypes >= 38, 'all objective types are on the menu (38+)'],
    [report.objectiveRepeats === 0 && report.objectiveFallback === 'hoop', 'objectives never repeat a recent type or the last family back to back, and still pick when only one is left'],
    [report.quests.roll && report.quests.halfRollIgnored, 'barrel roll quest: real rolls count, an Immelmann\'s half roll does not'],
    [report.quests.rollAnyDt, 'barrel roll quest: each roll counts once at any frame rate (dt 0.0349, 1/60, 0.0371)'],
    [report.quests.delivery && report.quests.deliveryStages, 'pizza delivery: pick up, the pizza cools, deliver to the drop-off'],
    [report.quests.constellation && report.quests.constellationOrder, 'constellation: stars only count in order, and joining them all completes it'],
    [(({ near, boost, far, base, open, trial }) => open && near.on && near.speed < base * 0.75 && !boost.on && boost.speed > base && !far.on && far.speed > base * 0.9 && trial === false)(report.chainSlow), `chain slow-down: near a chain's next link the plane eases to about 0.65x cruise, boost overrides it, far away cruise comes back, the ring time trial keeps full speed (${JSON.stringify(report.chainSlow)})`],
    [report.quests.starClear, 'a falling star never starts inside the ground (born over a hill, it would fizzle uncatchably)'],
    [report.quests.meteors && report.quests.photo, 'falling stars can be caught, and the shy whale can be photographed'],
    [report.quests.treasure && report.quests.treasureDry, 'X marks the spot: on dry land, and shooting the X digs out the treasure'],
    [report.quests.searchlightCaught, 'searchlights: two lamps, and loitering by the hoop gets you spotted out of the mission'],
    [report.quests.searchlightDash, 'searchlights: waiting for a beam to pass, then boosting straight in, makes the hoop'],
    [report.noHerd, 'balloon herding is gone and X marks the spot took its place in the objective list'],
    [report.landing.landed && !report.landing.dead && report.landing.grade && report.landing.sink < 7 && report.landing.points > 0, 'landing: a gentle, level descent onto flat ground lands, graded, with a bonus'],
    [report.landing.done, 'landing objective: touch down on the runway and roll along it to complete it'],
    [(({ landing: l }) => l.glide && l.touchSpeed < l.base * 0.8 && !l.wrongWay.glide && l.wrongWay.speed > l.base * 0.95)(report), `landing: lined up on the runway's glide path the plane eases down to approach speed by itself; flying the wrong way along it keeps cruise speed (${JSON.stringify({ touch: report.landing.touchSpeed, base: report.landing.base, wrongWay: report.landing.wrongWay })})`],
    [report.takeoff.airborne && report.takeoff.lifted > 0 && report.takeoff.climb > 5, 'landing: pulling up on the ground takes off and climbs away'],
    [report.hop.landed && report.hop.points === 0, 'landing: hopping straight back down earns no bonus'],
    [(({ grades: g, nice, butter }) => butter.sink === 1.8 && butter.points === 200 && g[1.4].grade === 'butter' && g[1.75].grade === 'butter' && g[1.75].points === 200 && g[1.9].grade === 'nice' && g[1.9].points === nice && nice < 200)(report.landingGrades), `landing grades: a level touchdown sinking up to 1.8 m/s is BUTTER and pays 200, faster is Nice (${JSON.stringify(report.landingGrades)})`],
    [report.diveCrash === 'ground' && report.waterCrash.reason === 'water' && !report.waterCrash.landed, 'landing: a steep dive onto flat ground still crashes, and so does settling onto water'],
    [report.ghostLanded === false, 'landing: Ghost Mode skims the ground instead of landing'],
    [report.pads.landed && /🌾 0\.0 \//.test(report.pads.dusting), 'landing: taxiing on the ground is not crop dusting'],
    [report.pads.groundKept && report.pads.whileRolling === 1 && report.pads.max === 1 && report.pads.after === 0, 'runways that end flatten no ground for good: only under a plane rolling on it, gone once it leaves'],
    [Object.keys(report.bosses).length >= 17, 'at least 17 bosses'],
    [(({ carrier: c }) => c.spawned && c.afloat && c.longBar && c.maxHp >= 300 && c.sternDist >= 80 && c.shots > 0 && c.hullHit && c.bumpedAbove >= 4 && c.gunCost === 0.04 && c.gunHidden && c.gunHits >= 3 && c.gunHits <= 8 && c.wreck && c.launched === 2 && c.climbed)(report), `HMS Overkill: spawns on open sea and stays afloat, a long health bar (300+ hp), its hull boxes take hits 80 m+ from its middle, a plane flown into the hull is lifted out over the deck, a deck gun shot off costs it 4% and takes only a few hits (3 to 8), leaving a wreck, and its catapults launch two climbing fighters (${JSON.stringify(report.carrier)})`],
    [(({ carrier: c }) => !c.diveLanded && c.deck?.landed && c.deck.secret && c.deck.patched && c.deck.bonus >= 300 && c.deck.onTop === 2.5 && c.deck.rode && c.deck.held && c.deck.tookOff)(report), `HMS Overkill's secret: a gentle approach lands on its deck (hull patched, +300 or more, the Welcome Aboard secret), the deck carries you along with its guns quiet, and pulling up takes off unhurt; a steep dive onto it doesn't land (${JSON.stringify(report.carrier?.deck)}, dive landed: ${report.carrier?.diveLanded})`],
    [(({ fort: f }) => f?.spawned && f.towerDist >= 30 && f.hullHit && f.cannonHits >= 3 && f.cannonHits <= 8 && f.cannonCost === 0.03 && f.wreck && f.stages === 2 && f.breached && f.mortarDown >= 2 && f.fortStill)(report), `Fort Grumpington: its hull boxes take hits on a tower 30 m+ from its middle, a tower cannon takes only a few hits (3 to 8), costs it 3% and leaves a wreck, its damage shows in two stages (a wall top falls), and ducking sinks only its mortar (${JSON.stringify(report.fort)})`],
    [Object.entries(report.bosses).every(([k, b]) => b.done && b.attacks > 0 && b.spawned === k), 'every boss attacks and can be defeated'],
    [(({ serpent: s }) => s.spawned && s.segs >= 12 && s.shieldUnder === 0 && s.hitUnder === 0 && s.rings === 1 && s.ringDist >= 140 && s.ringAhead > 0 && s.up && s.up.warned >= 1.8 && s.up.fromRing <= 20 && s.rearDist >= 100 && s.rear >= 4 && s.rearShield === 1 && s.mouthOff >= 0 && s.mouthOff <= 6 && s.spat === 3 && s.bombs === 3 && s.loopUp >= 40 && s.hides && s.shieldUp === 1 && s.bodyHit && s.touches && s.frillHits >= 3 && s.frillHits <= 12 && s.spatNoFrills === 1)(report), `Magmadora: can't be hurt under the lava; a ring 140 m+ ahead of you marks where she comes up 1.8 s+ before she breaks, and her head breaks the lava at it; she rears 4 s+ (up all along) 100 m+ from you, throwing 3 fireballs from her mouth and 3 lava bombs; then loops the loop 40 m+ over where she reared and hides again; her body can be shot and hurts while it's up; a frill takes a few hits, and with both gone she spits one fireball (${JSON.stringify(report.serpent)})`],
    [(({ ray: r }) => {
      const h = r?.fans?.find((f) => f.plane === 'h'), v = r?.fans?.find((f) => f.plane === 'v');
      return h && v && [h, v].every((f) => f.shards === 7 && f.wound >= 1 && f.wound <= 2.5 && f.frost > 0) && h.spreadY < 0.3 && v.spreadY > 0.7 && h.roll < 0.3 && v.roll > 1.3 && r.hit && r.hit.hull > 0 && r.hit.boost <= 0.7 && r.crystalHits >= 1 && r.crystalHits <= 12 && r.noCrystals === 3;
    })(report), `Glacierra: a shard fan comes 1-2.5 s after she lines her wings up, 7 shards; wings level = a flat fan, wings on edge = an upright one; a shard hurts and frosts a third of the boost; with both wingtip crystals gone a fan is 3 shards (${JSON.stringify(report.ray)})`],
    [(({ beetle: b }) => b?.up && b.mirages === 2 && b.gap >= 10 && b.gap >= b.away * 0.4 && b.shadow.on && b.shadow.off < 1 && b.shadow.above >= 0 && b.shadow.above < 2 && b.real === 5 && b.fake >= 5 && b.fakeHurt === 0 && b.realHurt > 0 && b.before === 2 && b.after === 0 && b.hornHits >= 1 && b.hornHits <= 12 && b.noHorn === 3)(report), `Pharaoh Scarabus: two mirages shimmer in well apart from it; only it casts a shadow, flat on the ground under it; mirages copy its 5-orb volleys with fake orbs that don't hurt (real ones do); a hit on it pops the mirages; with its horn shot off a volley is 3 orbs (${JSON.stringify(report.beetle)})`],
    [(({ owl: o }) => o?.acorns === 5 && o.high?.tell >= 1 && o.high.hover < 12 && o.high.hit === 1 && o.high.push >= 20 && o.high.push <= 45.01 && o.high.flatY === 0 && o.high.slowed >= 4 && o.high.wind && o.high.once && o.high.after < 9 && o.low?.hit === 1 && o.low.push === 0 && o.tuftHits >= 1 && o.tuftHits <= 12 && o.tufts?.w === 42 && o.tufts.push === 22 && o.tufts.slow === 0)(report), `Lady Hootrude: 5-acorn volleys; she hovers through a 1 s+ rear-up, then a leaf gust shoves you flat along it (up to 45 m/s, half of any part straight back at you, fading within a second, some speed lost, the tailwind left alone), once a gust, and not at all low over the ground; with both ear tufts off a gust is 42 m wide, shoves 22 m/s and costs no speed (${JSON.stringify(report.owl)})`],
    [(({ owlFly: f }) => f && (f.tree ? f.perched && f.rooted && f.launch > 0 && f.launch <= 2.2 : !f.dry) && f.wing[1] - f.wing[0] > 0.3 && f.bank > 0.02 && f.backward <= 6 && (f.shadow === null || Math.abs(f.shadow - 0.6) < 0.05))(report), `Lady Hootrude: she starts on top of her giant oak (rooted in the ground; none over water or under a roof), takes off within about 2 s, then flaps, banks into her turns, flies head first (never more than ~80° off her heading for more than a moment) and casts a shadow on the ground (${JSON.stringify(report.owlFly)})`],
    [(({ toad: t }) => t?.volleys?.length >= 1 && t.volleys.every((n) => n === 4) && t.on?.tell >= 1.2 && t.on.swell > 1.3 && t.on.hit === 1 && t.on.hull > 0 && t.on.slowed >= 4 && t.off?.hit === 0 && t.off.hull === 0 && t.crestHits >= 1 && t.crestHits <= 12 && t.popped === 2)(report), `Count Ribbiton: 4-spore volleys; a 1.2 s+ tell with his throat swelling, then a tongue lash that hits a plane on its line (hull and some speed lost) and misses one 40 m off it; with both crests popped a volley is 2 spores (${JSON.stringify(report.toad)})`],
    [(({ toadHop: h }) => h && h.tree && h.perched && h.rooted && h.hops >= 1 && h.apex[0] >= 30 && h.apex[1] <= 112 && h.feet < 0.6 && h.wet === 0 && h.airAttacks === 0 && h.shadow !== null && Math.abs(h.shadow - 0.6) < 0.05)(report), `Count Ribbiton: he starts on top of his giant toadstool (rooted in the ground), then hops after you: arcs 30 m+ high, lands feet first on dry ground, never attacks in the air, and casts a shadow on the ground (${JSON.stringify(report.toadHop)})`],
    [(({ dragon: d }) => d?.volleys?.length >= 1 && d.volleys.every((n) => n === 5) && d.on?.tell >= 1.3 && d.on.len === 180 && d.on.hit === 1 && d.on.hull > 0 && d.over?.hit === 0 && d.over.hull === 0 && d.over.dazed >= 1 && d.hornHits >= 1 && d.hornHits <= 12 && d.horns?.len === 90 && d.horns.linger === 0)(report), `Duchess Brûlée: 5-bonbon volleys; a 1.3 s+ sparkle line, then a 180 m sweep of fire along it that burns a plane on the line and spares one 30 m over it (a dodge: she's dazed); with both horns snapped the curtain is 90 m and doesn't linger (${JSON.stringify(report.dragon)})`],
    [(({ dragonFly: f }) => f && (f.tower ? f.perched && f.rooted && f.onTop && f.launch > 0 && f.launch <= 2.2 : f.roofed) && f.wing[1] - f.wing[0] > 0.3 && f.bank > 0.02 && f.backward <= 6 && f.shadow !== null && Math.abs(f.shadow - 0.6) < 0.05)(report), `Duchess Brûlée: she starts lying on top of her tower (rooted in the ground or on a cloud bank; none under a roof), takes off within about 2 s, then flaps, banks into her turns, flies head first and casts a shadow on the ground (${JSON.stringify(report.dragonFly)})`],
    [(({ turtle: t }) => t && t.nap && t.gulls && t.woke && t.afloat && t.flip[1] - t.flip[0] > 0.3 && t.volleys.length >= 1 && t.volleys.every((n) => n === 5) && t.mid?.tell >= 1.4 && t.mid.under && t.mid.caught === 1 && t.mid.gust > 0 && t.mid.splash === 0 && t.mid.hull === 0 && t.mid.dazed >= 1 && t.mid.back && t.low?.splash === 1 && t.low.hull > 0 && t.high?.caught === 0 && t.high.gust === 0 && t.high.dazed === 0 && t.palmHits >= 1 && t.palmHits <= 12 && t.after === 2)(report), `Grandma Atolla: she starts asleep like an island (gulls round her palms), wakes when you come near, floats and paddles; 5-coconut volleys, 2 with her palms down; her Whirlpool (1.4 s+ tell, she's under and can't be hurt) pulls a plane 30 m up without hurting it (a dodge: she's dazed), splashes one at the water line, and leaves one 100 m up alone (${JSON.stringify(report.turtle)})`],
    [(({ spider: s }) => s && s.roofed && s.flip === 1 && s.onRock >= 0.8 && s.walked >= 60 && s.swing[1] - s.swing[0] > 0.2 && s.volleys.length >= 1 && s.volleys.every((n) => n === 5) && s.on?.tell >= 1.3 && s.on.rear > 0.6 && s.on.spun === 1 && s.on.R === 24 && s.on.drawn === 24 && s.on.snared === 1 && s.on.torn && s.on.hull > 0 && s.on.slowed >= 4 && s.on.gone && s.edge?.snared === 0 && s.edge.hull === 0 && s.edge.passed === 1 && s.edge.dazed >= 1 && s.edge.gone && s.gemHits >= 1 && s.gemHits <= 12 && s.small === 12 && s.race?.start < 0 && s.race.dashes >= 2 && s.race.ahead >= 0.35 && s.race.ahead <= 0.95 && s.race.shown >= 8 && s.race.aheadShown >= 0.8 && s.race.facing >= 0.7 && s.race.drops >= 1 && s.race.floor >= 3 && s.race.line === 1 && s.race.back === 1)(report), `Queen Quartzelle: in a cave she hangs upside down from the roof (feet on the rock) and walks along it, legs swinging; flying straight on with her behind you, she trails but dashes ahead often and keeps pace there 8 s+ facing you, dropping on a silk line to walk the floor 3 s+ (then back up); 5-shard volleys; a 1.3 s+ rear-up while a web spins up across your path, then a 24 m web that snares a plane flown through its middle (hull and speed lost, it tears) and lets one 25 m past its edge go (a dodge: she's dazed); with her back crystals shattered the web is 12 m (${JSON.stringify(report.spider)})`],
    [(({ mech: s }) => s && s.onGround >= 0.8 && s.walked >= 60 && s.swing[1] - s.swing[0] > 0.3 && s.volleys.length >= 1 && s.volleys.every((n) => n === 4) && s.race?.start < 0 && s.race.dashes >= 2 && s.race.ahead >= 0.35 && s.race.ahead <= 0.95 && s.race.shown >= 8 && s.race.aheadShown >= 0.8 && s.race.facing >= 0.7 && s.low?.tell >= 1.3 && s.low.crouch > 0.4 && s.low.arms < -1.5 && Math.abs(s.low.H - Math.min(60, Math.max(28, s.low.h0 + 12))) < 0.5 && s.low.drawn === s.low.H && s.low.hits === 1 && s.low.hull > 0 && s.low.slowed >= 4 && s.low.passed === 0 && s.low.gone && s.high?.hits === 0 && s.high.hull === 0 && s.high.passed === 1 && s.high.dazed >= 1 && s.high.gone && s.tall?.H > 28 && Math.abs(s.tall.H - Math.min(60, Math.max(28, s.tall.h0 + 12))) < 0.5 && s.tall.passed === (s.tall.h0 < s.tall.H - 6 ? 1 : 0) && s.aloft?.H === 60 && s.aloft.passed === 0 && s.aloft.hits === 0 && s.speakerHits >= 1 && s.speakerHits <= 12 && s.small?.H < 24 && Math.abs(s.small.H - Math.min(36, Math.max(16, s.small.h0 + 12))) < 0.5)(report), `DJ Gigawatt: feet on the ground as he stomps along, legs swinging; flying straight on with him behind you, he trails but skates ahead often and keeps pace there 8 s+ facing you; 4-note volleys; a 1.3 s+ crouch with his arms up, then a Bass Drop wall riding the ground, 12 m over your height when he stomps (28 m at least, 60 at most), that rattles a plane held low in its way (hull and speed lost) and lets one that climbed over its top go (a dodge: he's dazed; none for a plane already over it); with his speakers busted it's 16 m (${JSON.stringify(report.mech)})`],
    [(({ lands: l }) => l && l.mechElsewhere === 'gooseQueen' && l.mechHome === 'boomboxMech')(report.serpent || {}), `DJ Gigawatt only comes in the digital lands, and comes first there (${JSON.stringify(report.serpent?.lands)})`],
    [(({ hermit: s }) => s && s.onGround >= 0.8 && s.walked >= 60 && s.lift[1] - s.lift[0] > 0.1 && s.trail >= 30 && s.sideOn >= 0.7 && s.faceYou >= 0.7 && s.volleys.length >= 1 && s.volleys.every((n) => n === 4) && s.hit?.tell >= 1.3 && s.hit.claws < -0.5 && s.hit.cols === 12 && s.hit.gaps === 3 && s.hit.near === 1 && s.hit.ahead === 0 && s.hit.drawn === 12 && s.hit.hits === 1 && s.hit.hull > 0 && s.hit.slowed >= 4 && s.hit.bob > 0 && s.hit.passed === 0 && s.hit.gone && s.gap?.hits === 0 && s.gap.hull === 0 && s.gap.passed === 1 && s.gap.dazed > 0 && s.gap.gone && s.clawHits >= 1 && s.clawHits <= 12 && s.bare?.cols === 8 && s.bare.gaps === 7 && s.bare.ahead === 0)(report), `Baron Barnacle: feet on the ground as he scuttles, legs stepping, side-on with his face your way while he trails; 4-bubble volleys; a 1.3 s+ drum with his claws up, then a Geyser Row across your path: 12 columns with 3 gaps (one a small nudge off your line, none dead ahead); a column flown into costs hull and speed and bobs you up, a gap flown through is a dodge (he's dazed); with both claws off it has 7 gaps (${JSON.stringify(report.hermit)})`],
    [(({ lands: l }) => l && l.hermitElsewhere === 'gooseQueen' && l.hermitHome === 'hermitKing')(report.serpent || {}), `Baron Barnacle only comes on the Sunken Reef, and comes first there (${JSON.stringify(report.serpent?.lands)})`],
    [(({ lands: l }) => l && l.ramElsewhere === 'gooseQueen' && l.ramHome === 'cloudRam')(report.serpent || {}), `Lord Thundermutton only comes in the Sky Islands, and comes first there (${JSON.stringify(report.serpent?.lands)})`],
    [(({ lands: l }) => l && l.walrusElsewhere === 'gooseQueen' && l.walrusHome === 'moonWalrus')(report.serpent || {}), `Commodore Tuskworth only comes in the space lands, and comes first there (${JSON.stringify(report.serpent?.lands)})`],
    [(({ walrus: s }) => s && s.parts.boosters === 2 && s.parts.panel >= 1 && s.parts.flames === 2 && s.parts.chunks >= 3 && s.moving.every(Boolean) && s.ahead >= 0.75 && s.behindNear === 0 && s.faceYou >= 0.7 && s.swoops30 >= 2 && s.volleys.length >= 1 && s.volleys.every((n) => n === 5) && s.pebbles >= 1 && s.behindTees === 0
      && s.hit?.tell >= 1.6 && s.hit.tee && s.hit.clubHot > 0.3 && s.hit.r === 10 && s.hit.onLine <= 1 && s.hit.ahead >= 30 && s.hit.drawn && s.hit.flew && s.hit.hits === 1 && s.hit.hull >= 19 && s.hit.hull <= 23 && s.hit.slowed >= 5 && s.hit.dodges === 0 && s.hit.gone
      && s.turn?.flew && s.turn.hits === 0 && !s.turn.hull && s.turn.dodges === 1 && s.turn.dazed > 0 && s.turn.score >= 25 && s.turn.gone
      && s.shoot?.hpTee === 4 && s.shoot.flew && s.shoot.smashed === 1 && s.shoot.hits === 0 && s.shoot.score >= 40 && s.shoot.dazed > 0 && s.shoot.gone && s.boosterHits >= 1 && s.boosterHits <= 12 && s.bare?.r === 6.5)(report), `Commodore Tuskworth: two boosters (flames), a soft panel and orbiting rubble, all moving; flying straight on he stays 90-260 m ahead (75%+), never right behind you, faces you (70%+) and swoops across (2+ in 30 s); 5-pebble volleys (rocks with glowing cores); a Moon Shot only from in front: a 1.6 s+ tee-up (ball on the tee, club glowing), a dotted line locked on your path 30+ m ahead; flown into, one hit for 19-23 hull and some speed; turned off (a 20 m/s sideways drift), no hull and a dodge (+25, he's dazed); shot apart in flight by guns held straight ahead (he tees up level with you, 14 m aside), +40 and he's dazed (a shot at it on the tee does nothing); all gone after; with both boosters off the ball's radius is 6.5 m (${JSON.stringify(report.walrus)})`],
    [(({ ram: s }) => s && s.parts.horns === 2 && s.parts.bell >= 1 && s.parts.roots >= 6 && s.parts.fall && s.moving.every(Boolean) && s.ahead >= 0.75 && s.behindNear === 0 && s.show >= 30 && s.faceYou >= 0.7 && s.bounds30 >= 2 && s.dropsMax >= 1 && s.dropAge <= 4 && s.raft === 1 && s.volleys.length >= 1 && s.volleys.every((n) => n === 4) && s.behindTells === 0
      && s.hit?.tell >= 1.6 && Math.abs(s.hit.gap - 55) <= 3 && s.hit.edge >= 10 && s.hit.edge <= 16 && s.hit.drawn && s.hit.hits === 1 && s.hit.hull >= 15 && s.hit.hull <= 20 && s.hit.slowed >= 5 && s.hit.dodges === 0 && s.hit.gone && s.hit.goneIn <= 2.5
      && s.turn?.hits === 0 && !s.turn.hull && s.turn.dodges === 1 && s.turn.dazed > 0 && s.turn.score >= 25 && s.turn.gone && s.hornHits >= 1 && s.hornHits <= 12 && s.bare?.r === 16)(report), `Lord Thundermutton: horns, a bell, roots and a waterfall, all moving; flying straight on he stays 90-260 m ahead (75%+), never right behind you, bounds island to island (2+ in 30 s, the old island gone within 4 s) and faces you once landed; 4-orb Static Puff volleys; an Island Clonk only from in front: a 1.6 s+ rear-up, islands locked 55 m over and under you with their edge 10-16 m off your line; flown into, one CLONK for 15-20 hull and some speed; turned out of (a 20 m/s sideways drift), no hull and a dodge (+25, he's dazed); all gone within 2.5 s; with both horns off the islands are 32 m across (${JSON.stringify(report.ram)})`],
    [(({ lands: l }) => l && l.spiderElsewhere === 'gooseQueen' && l.spiderHome === 'crystalSpider')(report.serpent || {}), `Queen Quartzelle only comes in the Crystal Caverns, and comes first there (${JSON.stringify(report.serpent?.lands)})`],
    [(({ lands: l }) => l && l.turtleElsewhere === 'gooseQueen' && l.turtleHome === 'islandTurtle')(report.serpent || {}), `Grandma Atolla only comes in the Tropical Archipelago, and comes first there (${JSON.stringify(report.serpent?.lands)})`],
    [(({ lands: l }) => l && l.dragonElsewhere === 'gooseQueen' && l.dragonHome === 'castleDragon')(report.serpent || {}), `Duchess Brûlée only comes in the castle lands, and comes first there (${JSON.stringify(report.serpent?.lands)})`],
    [(({ lands: l }) => l && l.toadElsewhere === 'gooseQueen' && l.toadHome === 'toadBaron')(report.serpent || {}), `Count Ribbiton only comes in the mushroom lands, and comes first there (${JSON.stringify(report.serpent?.lands)})`],
    [(({ lands: l }) => l && l.owlElsewhere === 'gooseQueen' && l.owlHome === 'harvestOwl')(report.serpent || {}), `Lady Hootrude only comes in the woods lands, and comes first there (${JSON.stringify(report.serpent?.lands)})`],
    [(({ lands: l }) => l && l.beetleElsewhere === 'gooseQueen' && l.beetleHome === 'sunBeetle')(report.serpent || {}), `Pharaoh Scarabus only comes in the desert lands, and comes first there (${JSON.stringify(report.serpent?.lands)})`],
    [(({ lands: l }) => l && l.rayElsewhere === 'gooseQueen' && l.rayHome === 'auroraRay')(report.serpent || {}), `Glacierra only comes in the cold lands, and comes first there (${JSON.stringify(report.serpent?.lands)})`],
    [(({ lands: l }) => l && l.elsewhere === 'gooseQueen' && l.waits && l.topUp !== 'lavaSerpent' && l.home === 'lavaSerpent')(report.serpent || {}), `Magmadora only comes in Volcano Land (another boss comes elsewhere, she waits in the deck, a deck of only her tops up), and comes first there (${JSON.stringify(report.serpent?.lands)})`],
    [Object.keys(report.leadBosses).length >= 3 && Object.values(report.leadBosses).every((b) => b.ahead >= 0.75 && b.attacks > 0), 'lead bosses stay in front of the player and attack'],
    // Boss signature moves: each one shows within ~20 s engaged (and none of these held for the old orbit-and-shoot).
    ...(() => {
      const SIG = {
        megaUfo: (s) => s.teleport >= 1, thunder: (s) => s.hazards >= 1, blimpBaron: (s) => s.run > 300,
        jellyEmpress: (s) => s.maxSpeed > 35 && s.blobs > 0, mineMother: (s) => s.ring >= 6 && s.angles >= 6,
        kingDrone: (s) => s.guards >= 1, hiveQueen: (s) => s.shell >= 6, pigeonDon: (s) => s.still >= 2,
        seagullSteven: (s) => s.diveVy < -40, gooseQueen: (s) => s.joust > 60, garyPrime: (s) => s.roll >= 1.45 && s.roll < 3,
        fortGrump: (s) => /udu/.test(s.shields), lavaSerpent: (s) => /dud/.test(s.shields) && s.hazards >= 2, carrier: (s) => s.hazards >= 1 && s.run >= 40, octopus: (s) => s.lead[1] - s.lead[0] >= 150, crab: (s) => s.lateral > 75, puffer: (s) => s.puffShrink >= 40,
        auroraRay: (s) => /h/.test(s.fans) && /v/.test(s.fans), sunBeetle: (s) => s.mirage >= 2, harvestOwl: (s) => s.gust >= 1, toadBaron: (s) => s.hops >= 2, castleDragon: (s) => s.rakes + s.tells >= 1, // (a sparkle line drawn counts: the window may end before the fire)
        islandTurtle: (s) => s.whirls + s.tells >= 1, // (a foam ring drawn counts)
        crystalSpider: (s) => s.webs + s.tells >= 1, // (a web spinning up counts)
        boomboxMech: (s) => s.drops + s.tells >= 1, // (a crouch counts)
        hermitKing: (s) => s.rows + s.tells >= 1, // (a drum counts)
        cloudRam: (s) => s.bounds >= 1 || s.clonks + s.tells >= 1, // (a bound, or a rear-up)
        moonWalrus: (s) => s.tees >= 1 || s.swoops >= 1, // (a tee-up, or a swoop across)
      };
      const kinds = report.moves?.kinds || {}, miss = Object.keys(SIG).filter((k) => !kinds[k] || !SIG[k](kinds[k]));
      const hz = report.moves?.hazards || [], fired = hz.filter((h) => h.fired >= 0);
      const zones = Object.entries(report.moveZones || {});
      return [
        [Object.keys(kinds).length >= 15 && miss.length === 0, `every boss shows its signature move: blink, lightning columns, bombing runs, pulses, mine ring, royal guard, bee shell, perch, dive, joust, wingman roll, duck, jets, lane snaps, puffed approach, lava breach (missing: ${miss.map((k) => `${k} ${JSON.stringify(kinds[k])}`).join('; ') || 'none'})`],
        [fired.length >= 10 && fired.every((h) => h.fired >= 1) && hz.every((h) => !h.onBreak) && report.moves.chaseTeleports === 0, `boss hazards give 1 s+ of warning, and none (nor a teleport) starts while a boss is on a break (${hz.length} hazards, quickest ${Math.min(...fired.map((h) => h.fired))} s, on a break ${hz.filter((h) => h.onBreak).length}, teleports on a break ${report.moves?.chaseTeleports})`],
        [zones.length === 8 && zones.every(([, z]) => z.outside === 0 && z.attacks > 0) && zones.filter(([k, z]) => k.endsWith('pigeonDon') && z.sat).length === 2, `boss moves in a cave and in space: bosses stay between floor and roof, keep attacking, and the Godfeather finds perches (${JSON.stringify(report.moveZones)})`],
      ];
    })(),
    [(({ kingDrone, octopus }) => [kingDrone, octopus].every((b) => b && b.gap > b.fight + 120 && b.waitIn >= 0 && b.waitIn <= 15 && Math.abs(b.waitDist - 150) <= 30 && b.stayed && b.minWait > 120 && b.reIn >= 0 && b.reIn <= 8))(report.breathing || {}), `bosses let you fly off, come back only to a standoff (fight + 150 ± 30 m) within 15 s, stay past fight + 120 m while you keep fleeing, and re-engage within 8 s of you turning in (${JSON.stringify((report.breathing || {}))})`],
    [(({ kingDrone, octopus }) => [kingDrone, octopus].every((b) => b && b.gap >= b.fight + 250 && b.quiet && b.again >= 2.5 && b.again <= 7))(report.breathing || {}), 'boss breakaway: the gap opens 250 m+ past fight distance, no attacks until it re-engages, then its first attack is 2.5 to 7 s later'],
    [(({ kingDrone, octopus }) => [kingDrone, octopus].every((b) => b && b.homeOff <= 30 && b.braking <= 12 && b.hovering <= 8))(report.breathing || {}), 'boss breakaway: a loose boss hovers within 30 m of where it lost you, at 8 m/s (12 while braking, the first 1.5 s)'],
    [(({ kingDrone, octopus }) => [kingDrone, octopus].every((b) => b && b.wait === 1 && b.barWait && !b.barReturn))(report.breathing || {}), 'boss breakaway: one "waiting for you" toast at the standoff; the boss bar says "(your move)" while it waits and nothing on the way back'],
    [(({ farSpawn: f }) => f && !f.onBreak && f.waitToasts === 0 && f.attackIn >= 0 && f.attackIn <= 10)(report.breathing || {}), `a boss that spawns past the leash flies straight in and attacks within 10 s, never "coming back" or waiting at a standoff (${JSON.stringify(report.breathing?.farSpawn)})`],
    [(({ gary: g }) => g && g.t >= 0 && g.t <= 6)(report.breathing || {}), `a boss faster than you (enraged Turbo Gary Prime) is still shaken off flying straight without boost within 6 s (${JSON.stringify(report.breathing?.gary)})`],
    [(({ uturn: u }) => u && ['garyPrime', 'seagullSteven'].every((k) => u[k] && u[k].t >= 0 && u[k].t <= 4))(report.breathing || {}), `a boosted U-turn from deep inside the orbit (Gary Prime, Steven) breaks away within 4 s of the turn (${JSON.stringify(report.breathing?.uturn)})`],
    [(({ snipe: n }) => n && n.loose && n.left >= 0 && n.left <= 0.1 && n.attack >= 1 && n.attack <= 2)(report.breathing || {}), `shooting a boss that has lost you wakes it at once (out of 'loose' within 0.1 s) and it fights back about 1.2 s later (${JSON.stringify(report.breathing?.snipe)})`],
    [(({ kingDrone, octopus }) => [kingDrone, octopus].every((b) => b && b.breatherWait === false))(report.breathing || {}), 'boss breakaway: no faster mending while the boss waits at its standoff (only while it has lost you or is coming back)'],
    [(({ rematch: r }) => r && r.atTurn >= 120 && r.speed <= 33 && r.reIn >= 0 && r.firstAtk >= 4)(report.breathing || {}), `turn-back rematch after 14 s of fleeing: the boss is fight + 120 m+ away, comes in at 33 m/s or less (30 m/s faster than you fly away, plus slack) until it re-engages, and attacks no sooner than 4 s after the turn (${JSON.stringify(report.breathing?.rematch)})`],
    [(({ standoff: s }) => s && s.arrived && s.attackIn >= 0 && s.attackIn <= 7.5)(report.breathing || {}), `circling a waiting boss (not fleeing) gets it attacking within ~7 s of reaching its standoff (${JSON.stringify(report.breathing?.standoff)})`],
    [(({ standoff: s }) => s && s.pulledWaiting === 0 && s.engaged && Math.abs(s.pulledTo) < 1)(report.breathing || {}), 'persuasion "approach" leaves a waiting boss where it is and pulls an engaged one no closer than its standoff'],
    [(({ kingDrone, octopus }) => [kingDrone, octopus].every((b) => b && b.hull >= 54))(report.breathing || {}), 'boss breakaway: the hull mends from 50 to 54+ hp within 12 s of breaking away (normal mending would not have started)'],
    [(({ repeat: r }) => r && r.first.max === 8 && r.second.max < r.first.max && r.second.t > 0 && r.second.t < r.second.max / 0.85 + 0.2 && r.afterHit.max === 8)(report.breathing || {}), 'boss breakaway: each one in a row without hurting the boss is shorter; hurting it resets that'],
    [(({ kingDrone, octopus, twins }) => [kingDrone, octopus].every((b) => b && b.shook === 1 && b.back === 1 && b.lostYou && !b.barBack && b.nags === 0) && twins?.both && twins.shook === 1)(report.breathing || {}), 'boss breakaway: one "shook off" toast (one for twins), one "coming back" toast, boss bar shows "(lost you)" while away, no wrong-way nag'],
    [Object.keys(report.fleeLead || {}).length >= 3 && Object.values(report.fleeLead).every((b) => b.turn < 10 && b.lost < 25), `fleeing a lead boss (180° boost turn, then straight) costs under 25 hp in 15 s (${JSON.stringify(report.fleeLead || {})})`],
    [Object.keys(report.fleeLead || {}).length >= 3 && Object.values(report.fleeLead).every((b) => b.clear >= 0 && b.clear <= 4 && b.closest >= 120), `fleeing a lead boss: once it's fight + 120 m behind (within 4 s of the turn) it never comes closer while you keep going (${JSON.stringify(report.fleeLead || {})})`],
    [[report.breathing?.kingDrone, report.breathing?.octopus].every((b) => b?.hint4s === false), 'boss hints no longer promise repairs after "4 seconds"'],
    [report.twins.count === 2 && report.twins.halfDone && report.twins.done && report.twins.name.startsWith('Turbo'), 'boss twins with a modifier both have to go down'],
    [!report.relax.objective && report.relax.enemies === 0 && report.relax.pickups === 0 && report.relax.bodyClass && report.relax.panelHidden, 'Relax mode clears objectives, enemies and pickups'],
    [report.relax.backObjective === 'boss', 'leaving relax mode brings back the interrupted boss'],
    [report.longestPowerup >= 45, 'power-ups last longer'],
    [report.powerupDurShort?.length === 0, `every timed power-up lasts at least 1.5x its old duration (short: ${JSON.stringify(report.powerupDurShort)})`],
    [(({ hitStop: h }) => h.want >= 0.04 && h.want <= 0.06 && h.drone === h.want && h.bee === 0 && h.crash === 0 && h.reduced === 0)(report), `A kill you make freezes the frame for a beat, except small fry, crashes and with reduced motion (${JSON.stringify(report.hitStop)})`],
    [(({ sizePU: { mega: m, tiny: t, whiff, rate, megaBoss } }) => m.scale > 2 && m.popped && m.pts >= m.want && m.boss >= megaBoss * 0.5 && m.dazed && m.cd && m.bump === 0 && m.armored > 0 && Math.abs(m.armored * 2 - m.plain) < 0.01 && t.scale === 0.5 && t.whiffed && t.pts === whiff && t.hurt === 0 && t.low === rate && t.high === 0)(report), `Mega Ram pops regulars for 1.5x points, rams and dazes bosses, halves hits; Tiny Ace whiffs shots for points and pays daredevil points low down only (${JSON.stringify(report.sizePU)})`],
    [((b) => b && b.phase === 'fly' && b.right > 5 && b.close && b.tracers > 0 && !b.homing && b.every >= 1 && b.scale < 0.8 && b.downed && b.byBuddy && b.pts > 0 && b.cheered >= 1 && b.leaving === 'leave' && b.gone)(report.buddyPU), `Buddy Plane flies off your right wing, smaller than you, shoots an enemy down with its own slower, plain tracers for your points, cheers, then flies off (${JSON.stringify(report.buddyPU)})`],
    [(({ sizePU: { shock: k, shockDmg, shockEvery } }) => k.popped && k.pts > 0 && k.farAlive && k.blimpHit === shockDmg && k.shotGone && k.cd === shockEvery && k.waits && k.holds && k.boss > 0)(report), `Shockwave pops and chips enemies in range, wipes their shots, spares the far ones, recharges, holds its charge with nothing near and chips bosses (${JSON.stringify(report.sizePU?.shock)})`],
    [(({ boostKick: k }) => k && k.kick > 0 && k.kickAmp > 0 && k.kickAmp <= 0.3 && k.held && k.still === 0 && k.inPhoto === 0)(report), `Boost kick: a small jolt on boost press, none while held, with reduced motion or in photo mode (${JSON.stringify(report.boostKick)})`],
    [(({ turbo: t }) => t && !t.idle && t.held && t.tank >= 0.01 && t.turboMul > t.plainMul)(report), `Turbo only boosts while held, faster than plain boost and free (${JSON.stringify(report.turbo)})`],
    [report.weakPointDamage === report.weakPointExpected, 'weak points multiply damage'],
    [report.gondolaStopsBombs && report.cannonDisarmed, 'breaking a part disables that attack'],
    [report.droneFalling && report.droneCrashed, 'a drone that loses its rotors falls and crashes'],
    [report.pickupSpawned && report.pickupCollected, 'power-up spawns ahead and can be collected'],
    [report.powerupsActiveMidway >= 10 && report.powerupsActiveAfterAMinute === 0, 'every power-up runs, then wears off'],
    [firstPowerupTimer > 0 && firstPowerupTimer <= 25, `the first power-up comes within 25 s of take-off (timer at boot: ${firstPowerupTimer})`],
    [report.bulletCrater > 1 && report.orbCrater > 1, 'bullets and orbs that hit the ground leave craters'],
    [report.pit.depth >= 30 && report.pit.mesh >= 25 && report.pit.cellMax <= 100, 'a 20-bullet burst digs a 30 m+ pit that shows on the mesh within 0.2 s, and crater lists stay short'],
    [((r) => r.open && r.ahead > 150 && r.scale > 0.9 && r.picture && /portal to .* is open/.test(r.label) && r.stayed && r.paused && /Portal to/.test(r.card) && r.follow.d3 < r.follow.d0 - 50 && r.follow.d3 > 280 && r.follow.behind && r.follow.following && r.follow.facing > 0.9 && r.follow.clear > 16 && r.stillHere && r.through)(report.nextPortal), `next-land portal: finishing a land opens a portal ahead showing the next land, it's the objective (no new ones start), you can stay, it follows a good way back facing you, and flying through it takes you on (${JSON.stringify(report.nextPortal)})`],
    [report.zoneAdvanced, 'completing objectives advances to the next zone (through the portal)'],
    [(({ zoneShift: z }) => z.pending && z.at1.far < 0.6 && z.at1.rebuilt && (z.gap0 < 0.05 || z.gap2 > z.gap0 * 0.25) && z.far15 > 0.9 && z.gap15 < 0.02 && !z.stale15)(report), `a new zone eases in: fog bank before the land swaps, slow sky blend, clear again after 15 s (${JSON.stringify(report.zoneShift)})`],
    [report.zones.length >= 30, 'every zone loads (30+)'],
    // ---- Cloud Kingdom (see the zones loop)
    [(({ cloudKingdom: k }) => k && k.near >= 3 && k.aboveGround && k.islands > 0 && k.onTop >= k.islands)(report), 'Cloud Kingdom: cloud islands float near the player, each with a centrepiece standing on its top'],
    [(({ cloudKingdom: k }) => k && k.kinds >= 8 && k.seen.cloudPuff > 0 && k.seen.skyLantern > 0)(report), 'Cloud Kingdom: the new props (castles, temples, gates, harps, lanterns, cloud puffs...) spawn'],
    [(({ city: c }) => c && c.meshes > 10 && c.tallest >= 100 && c.buildings > 200 && c.roof - c.street >= 40 && c.sheer && c.deterministic)(report), 'Metropolis: a street grid of buildings (towers 100 m+), roofs are ground with sheer walls, same seed same city'],
    [(({ city: c }) => c && c.wallCrash === 'ground' && c.ghostOnRoof)(report), 'Metropolis: flying into a tower wall crashes (Ghost Mode skims onto the roof)'],
    [(({ city: c }) => c && c.avenue.lowflyDone && !c.avenue.dead && c.avenue.maxAlt < 30 && c.lowflyStarted && c.buried.length === 0)(report), 'Metropolis: crop-dusting down an avenue works, and air objectives stay out of the buildings'],
    [(({ city: c }) => c && Object.keys(c.props).length >= 10 && ['car', 'streetLamp', 'trafficLight'].every((t) => c.props[t] > 0) && ['waterTower', 'antenna', 'helipad'].some((t) => c.props[t] > 0) && c.misplaced.length === 0)(report), 'Metropolis: city props are instanced, traffic on the streets, rooftop props on the roofs'],
    [['picnicTable', 'tractor', 'camperVan', 'skiLift'].every((t) => report.countrySeen[t] > 0), 'new countryside, desert and snow props turn up in their zones'],
    [(() => { const c = report.zones.find((z) => z.name === 'Crystal Caverns'); return c && c.gap >= 55 && c.planeUnderRoof && report.caveObjective.underRoof; })(), 'the cave has a roof, and the plane and objectives stay under it'],
    ...(({ caveLoop: c }) => [
      [['loop', 'inverted'].every((k) => c[k] && c[k].dist >= 200 && c[k].dist <= 650 && c[k].chamber >= 120 && c[k].above >= 25 && c[k].above <= 45 && !c[k].virtual), `cave loops: a loop or upside-down objective targets a dome 200-650 m ahead, with >= 120 m from floor to roof over the loop and the start 25-45 m up (${JSON.stringify({ loop: c.loop && { ...c.loop, hints: undefined }, inverted: c.inverted && { ...c.inverted, hints: undefined, fly: undefined } })})`],
      [c.signFade?.at === 0 && c.signFade.far === 1, `cave loops: the LOOP HERE sign is fully shown from 200 m out and gone once you're at the dome (${JSON.stringify(c.signFade)})`],
      [c.loopW?.done && !c.loopW.crashed && c.loopW.tucked && c.loopBoost?.done && !c.loopBoost.crashed, `cave loops: from the dome, holding W loops under the roof (tucked), and so does a boosted loop (${JSON.stringify([c.loopW, c.loopBoost])})`],
      [c.inverted?.fly?.at(-1)?.done && c.inverted.fly.length <= 3 && c.inverted.fly.every((f) => f.tucked && f.secs >= 4 || f.done), `cave loops: from the dome, pulling up and letting go flies 4 s inverted without touching the roof (${JSON.stringify(c.inverted?.fly)})`],
      [c.loop?.hints.includes('In here, NO boost. Speed makes the loop bigger and the roof is not negotiable.') && c.loop.hints.includes('Fly to the glowing crystal dome, stay low, then hold W.') && !c.loop.hints.some((h) => /Shift/.test(h))
        && c.inverted?.hints.includes('Under the tall dome, pull up until you\'re upside down, then LET GO.') && !c.inverted.hints.some((h) => /climb/i.test(h)), 'cave loops: the hints say no boost and point at the dome, and never suggest boosting (loop) or climbing (inverted)'],
      [c.easier?.length === 4 && c.easier.slice(1).every((e, i) => e.tuck === [1.75, 2, 2.2][i] && e.req === 1 && e.done && !e.crashed && e.climb <= c.easier[i].climb - 2 && /roomier/.test(e.text)) && c.tuckAfter === 1.5, `cave loops: each easier() tightens the tuck (+0.25, to 2.2 at most) and makes the loop at least 2 m shorter; the requirement stays 360°, and dispose resets the tuck (${JSON.stringify(c.easier?.map((e) => [e.tuck, e.climb]))})`],
      [c.roofWarns?.length === 2 && c.roofWarns[0] < 0.2 && c.roofWarns[1] >= 3, `cave loops: a loop past 60° with the roof close warns "Roof! Pull harder!", at most every 3 s (${JSON.stringify(c.roofWarns)})`],
      [c.hotColdNaN === 'ok', `hot & cold: a target it can't face (NaN) doesn't throw (${c.hotColdNaN})`],
      [c.zone0?.done && !c.zone0.crashed && !c.zone0.tucked && Math.abs(c.zone0.climb - 71) <= 5 && Math.abs(c.zone0.secs - 5.8) <= 0.3 && c.zone0.loopTarget === null, `loops outside caves are unchanged: no tuck, ~71 m up, ~5.8 s, no dome (${JSON.stringify(c.zone0 && { climb: c.zone0.climb, secs: c.zone0.secs })})`],
      [c.zone0?.loopHints.includes('Speed helps! Boost (Shift) then hold W.') && c.zone0.invHints.includes('Climb a bit first so you have room.') && c.zone0.invVirtual && c.zone0.easier.req === 0.85 && c.zone0.easier.tuck === 1.5, 'loops outside caves: the old hints stay, and easier() still lowers the loop requirement'],
    ])(report),
    [report.zones.filter((z) => z.name !== 'Crystal Caverns' && z.name !== 'Sunken Reef').every((z) => z.roof === null), 'only the cave has a roof (and the reef, see below)'],
    [(({ underwater: u }, r) => r && r.roof === r.sea - 4 && r.planeUnderRoof && !u.dead && u.pressedSecs >= 1 && u.maxY < u.sea && u.aboveSurface.length === 0 && u.hues >= 6)(report, report.zones.find((z) => z.name === 'Sunken Reef')), 'underwater: the surface is the roof, the plane and objectives stay under it, and the seabed is colourful'],
    [report.zones.find((z) => z.name === 'Planet Pebble').curve > 1 && report.zones[0].curve < 0.5, 'Planet Pebble curves the horizon (and nothing else does)'],
    [(({ axisCurve: k, axis: a }) => k < -1 && a[0] === 1 && a[1] === 0)(report.zones.find((z) => z.name === 'Ringworld')), 'Ringworld bends the ground up, across one axis only'],
    [report.zones.filter((z, i) => z.name !== 'Ringworld' && report.zones[i - 1]?.name !== 'Ringworld').every((z) => Math.abs(z.axisCurve) < 0.05), 'no other zone bends across an axis'],
    [(({ tunnel: t }) => t && !t.dead && t.through && t.underSecs >= 2)(report), 'Hollow Peaks: the plane flies clean through a tunnel in the mountains'],
    [(({ tunnel: t }) => t && t.roofCrash === 'roof' && t.ghostInside)(report), 'Hollow Peaks: the tunnel roof is solid (Ghost Mode skims it instead)'],
    [(({ tunnel: t }) => t && t.insideJob && t.insideJobDash && t.insideJobDev && t.boreSecs >= t.underSecs)(report), `Hollow Peaks: Inside Job unlocks flying through a real tunnel, and on a cruise-speed pass through it, dev menu open or not (${JSON.stringify(report.tunnel && { under: report.tunnel.underSecs, bore: report.tunnel.boreSecs, job: report.tunnel.insideJob, dash: report.tunnel.insideJobDash, dev: report.tunnel.insideJobDev })})`],
    [(({ tunnel: t }) => t && t.rockAbove && t.openOnTop && t.hudToTop)(report), 'Hollow Peaks: above a tunnel, the mountain top is the ground (open sky, HUD altitude to the top)'],
    [report.zones.filter((z) => /Orbit|Meteor/.test(z.name)).every((z) => z.ground < -500), 'space zones put the ground far below'],
    [report.zones.find((z) => z.name === 'Meteor Belt').asteroids >= 30 && report.asteroidSplit, 'the meteor belt is full of asteroids that split when shot'],
    [report.level >= 5 && report.perks === report.level - 1, 'levelling up grants a perk per level'],
    [F.dive.dead && F.dive.lead >= 1.0, `pull up: diving at flat ground warns at least 1 s before the crash (${F.dive.lead} s)`],
    [F.dive.chipEl === null && F.dive.text === false, `pull up: no PULL UP! chip, and no visible "PULL UP" text while warning (${F.dive.text})`],
    [F.dive.glowFirst > 0 && F.dive.glowNear > F.dive.glowFirst, `pull up: the glow is stronger near impact than at the first warning (${F.dive.glowFirst} -> ${F.dive.glowNear})`],
    [!F.level.shown && !F.level.dead, 'pull up: level flight 100 m up for 10 s never warns'],
    [report.landing.pullUps === 0, 'pull up: a landing approach never warns'],
    [F.rise.dead && F.rise.reason?.startsWith('ground') && F.rise.lead >= 1.0, `pull up: level flight 15 m up into a 0.6 rise warns at least 1 s before the crash (${JSON.stringify(F.rise)})`],
    [F.approachWall.approach && F.approachWall.dead && F.approachWall.reason?.startsWith('ground') && F.approachWall.lead >= 1.0, `pull up: on approach, a steep rise behind a landable strip warns at least 1 s before the crash (${JSON.stringify(F.approachWall)})`],
    [F.seaGlide.dead &&F.seaGlide.reason?.startsWith('water') && F.seaGlide.lead >= 1.0, `pull up: a gentle glide onto the sea warns at least 1 s before the splash (${JSON.stringify(F.seaGlide)})`],
    [!F.seaLevel.shown && !F.seaLevel.dead, `pull up: level flight 6 m over the sea for 8 s never warns (${JSON.stringify(F.seaLevel)})`],
    [(({ close: c, again: a, far: f, relax: r }) => c.points === 15 && c.paid === 1 && c.notes.length === 1 && / \+15$/.test(c.notes[0]) && a.points === 0 && a.paid === 0 && f.points === 0 && f.paid === 0 && r.points === 0 && r.paid === 1 && r.notes.length === 1)(F.near), `near miss: an orb that just misses you is +15 with a "Near miss!" note; a second one inside the cooldown, one 20 m off and one in Relax Mode pay nothing (${JSON.stringify(F.near)})`],
    [(({ roll: r, hurt: h }) => r.points === 15 && r.paid === 1 && h.points === 0 && h.paid === 0)(F.near), `near miss: barrel-rolling through an orb is +15; just after being hit nothing pays (${JSON.stringify(F.near && { roll: F.near.roll, hurt: F.near.hurt })})`],
    [(({ drone: d, droneAgain: a }) => d.points === 15 && d.alive && a === 0)(F.near), `near miss: a drone that dives close and goes by is +15, once per drone (${JSON.stringify(F.near && { drone: F.near.drone, again: F.near.droneAgain })})`],
    [(({ shave1: a }) => a.shown && !a.dead && a.off && a.min >= 3 && a.min < 7 && a.points === 25 && a.notes.length === 1 && / \+25$/.test(a.notes[0]))(F), `pull up: pulling out 3-7 m above the ground pays a close shave, +25 (${JSON.stringify(F.shave1)})`],
    [(({ shave2: b }) => b.shown && !b.dead && b.points === 0 && b.notes.length === 0)(F), 'pull up: a second close shave inside 15 s pays nothing'],
    [(({ shaveRelax: r }) => r.shown && r.points === 0 && /Bragging rights only/.test(r.notes[0]))(F), 'pull up: Relax Mode still warns, and a close shave is bragging rights only'],
    [!F.godShown && !F.ghostShown, 'pull up: never in god mode or Ghost Mode'],
    [F.bulletHit.tick >= 1 && F.bulletHit.hit === 0 && F.bulletHit.hp < 100 && F.partHit.tick >= 1 && F.partHit.hit === 0 && F.shake.hit === 1, 'feel: your bullets hitting a body or a part go tick, being hit goes hit'],
    [F.partHit.broken && F.partHit.pops.includes('+10'), 'feel: breaking off a part pops +10'],
    [F.kill.dead && F.kill.pops.includes(`+${F.kill.score}`) && F.kill.after === 0, 'feel: a kill pops its points, gone within 1.2 s'],
    [F.popMax === 6 && F.popGone === 0, 'feel: at most 6 score pop-ups at once'],
    [F.mineNear.armed && F.mineNear.dead && F.mineNear.blinks >= 3 && F.mineNear.secs <= F.mineConst.fuse / 0.85 + 0.2 && F.mineNear.lost > F.mineConst.dmgMin && F.mineNear.lost <= F.mineConst.dmgMax * 1.5 + 0.1
      && !F.mineFar.armed && F.mineFar.lost === 0 && F.mineLeft.armed && F.mineLeft.dead && F.mineLeft.lost === 0,
      `enemies: a Spiky Balloon close by blinks, then pops and costs hull; a far one never arms; leaving the blast before it pops is safe (${JSON.stringify({ near: F.mineNear, far: F.mineFar, left: F.mineLeft })})`],
    [F.shake.off > 0 && F.reduced.on && F.reduced.off === 0, 'feel: damage shakes the camera; not with reduced motion'],
    [F.peekLook < 0.9 && F.reduced.look > 0.999, 'comfort: the cinematic look turns the camera, but not with reduced motion'],
    [F.reduced.anim.every((a) => a === 'none'), 'comfort: reduced motion stops the marker spin, and the pull-up glow never throbs'],
    [F.dive.flashPeak > 0 && F.dive.flashPeak <= 0.5, `feel: the crash flash peaks at 0.5 at most (${F.dive.flashPeak})`],
    [F.reduced.flash > 0 && F.reduced.flash <= 0.25, `comfort: under reduced motion the crash flash peaks at 0.25 at most (${F.reduced.flash})`],
    [F.boost.whooshes === 1, 'feel: pressing boost goes whoosh once while held'],
    [Math.abs(F.boost.drain - 4) <= 0.2 && Math.abs(F.boost.regen - 5) <= 0.2, `boost: a full tank lasts 4 s and refills in 5 s (${F.boost.drain} s, ${F.boost.regen} s)`],
    [Math.abs(F.level.fov - 70) <= 1 && Math.abs(F.portraitFov - 95) <= 1, `camera: 70° cruising on a landscape screen, 95° on a portrait phone (${F.level.fov}, ${F.portraitFov})`],
    [(({ settingsDefault: d, settings: s }) => !d.invert && !d.muted && d.stored === null && s.before.invert && s.before.muted && s.invert && s.music === false && s.muted && s.master === 0 && /Remembered/.test(s.note))(F) && F.settingsCleared, 'settings: I, N and M survive a reload, with a "Remembered" note at take-off'],
    [F.junk.length === 3 && F.junk.every((j) => !j.invert && !j.muted && j.furthest === null && j.text === '' && !j.shown) && !F.junkErrors.length && F.junkCleared, `storage: junk settings and furthest-zone data boot with the defaults, no errors, no "Furthest" line (${JSON.stringify(F.junk)} ${F.junkErrors})`],
    [livesAtStart.lives === 3 && livesAtStart.hearts === '❤️❤️❤️' && !livesAtStart.over, 'lives: a run starts with 3 lives, shown as hearts'],
    [(({ levelUp: u }) => u.levels === 1 && u.health === u.want && u.health < u.max && u.note)(L.run), `lives: levelling up (the dev menu button, same path) patches 50 hull, not a full repair, and says so (${JSON.stringify(L.run.levelUp)})`],
    [(({ regen: r }) => r.at11s === 50 && r.at14s > 50 && r.at14s <= 50 + 0.6 * r.rate * 2.2)(L.run), 'hull: no repairs for 12 s after a hit, then slowly (0.6 × stats.regen hp/s)'],
    [(({ crash1: c, respawn1: r }) => c.lives === 2 && c.dead && c.hearts === '❤️❤️🖤' && !r.dead && r.full && r.lives === 2)(L.run), 'lives: a crash costs a life, and you respawn with a full hull'],
    [L.run.relax.lives === 2 && !L.run.relax.dead, 'lives: a crash in Relax Mode costs no life'],
    [(({ last: l, over: o }) => l.lives === 0 && l.hearts === '🖤🖤🖤' && !l.overAtOnce && o.gameOver && o.paused && o.shown && o.cardScore === String(o.score) && o.cardText.includes(`Level ${o.level}`) && /New best/.test(o.cardText) && o.saved === o.score)(L.run), 'lives: the third crash shows the Game Over card (after the explosion) with score, level and a saved best'],
    [L.frozen, 'lives: the game is paused behind the Game Over card'],
    [(({ recap: c }) => c.counting && c.tiles === 8 && c.done && c.kills === c.statKills && /^\d+\.\d km$/.test(c.km) && c.lands >= 1 && c.gameOver)(L), `recap: the Game Over card counts up 8 run stats and a tap skips to the final numbers (${JSON.stringify(L.recap)})`],
    [(({ recap: c }) => c.forcedBoss && c.boss && c.bossNum !== '0' && c.pb && c.stored === 5 && c.noPb && c.firstQuiet)(L), `recap: a beaten stat gets a BEST! badge and is saved; a first run sets bests quietly; a forced boss doesn't count (${JSON.stringify(L.recap)})`],
    [L.recapReset, 'recap: Fly again starts the run recap over'],
    [(({ style: s }) => s.oneHidden && s.repeatMult === 1 && s.mult === 2.5 && s.pts === 85 && s.shown && s.text === '×2.5' && s.paid === 213 && s.best === 213 && s.gone && s.lone === 0 && s.dropped && s.low === 'Low pass' && s.lowOnce && s.rearmed)(L), `stunt combos: chained tricks show the STYLE bar and pay points × multiplier (a repeat half, no multiplier); a lone trick or a dropped combo pays nothing; a low pass counts once until you climb (${JSON.stringify(L.style)})`],
    [L.keyLocked, 'lives: Space / Enter in the first second of the Game Over card do not skip it'],
    [L.noContinueAtZone0, 'continue: a Game Over in zone 1, lap 1 shows no Continue button'],
    [(({ continueCard: c, zone4: z }) => z.zone === 4 && c.over && c.shown && c.label === `CONTINUE FROM ${z.name.toUpperCase()}` && !/Continued from/.test(c.lines))(L), 'continue: a Game Over in zone 5 shows "CONTINUE FROM <zone>"'],
    [[L.again, L.againByKey].every((a) => a.lives === 3 && a.hearts === '❤️❤️❤️' && a.score === 0 && a.level === 1 && a.perks === 0 && a.maxHealth === 100 && a.health === 100 && a.regen === 1 && !a.over && !a.paused && !a.dead && a.hidden && a.completed === 0 && a.zone === 0) && L.overByKey, 'lives: Fly again (click, or Enter) starts a fresh run: 3 lives, score 0, level 1, base hull'],
    [[L.continued, L.continuedByKey].every((a) => a.lives === 3 && a.hearts === '❤️❤️❤️' && a.score === 0 && a.level === 1 && a.perks === 0 && a.maxHealth === 100 && !a.over && !a.paused && !a.dead && a.hidden && a.completed === 0 && a.zone === 4), 'continue: clicking (or C) starts a fresh run in the same zone: 3 lives, score 0, level 1, no perks'],
    [L.continuedCard.over && L.continuedCard.lines.includes(`Continued from ${L.zone4.name}`) && L.continueKeyLocked, 'continue: a continued run\'s Game Over card says so, and C in its first second does not skip it'],
    [(({ furthest: f, furthestTitle: t }) => f.zone === 9 && JSON.parse(f.saved).index === 1 && f.afterJump === f.saved && t.shown && t.text.includes(t.name) && /\(zone 2 of \d+\)/.test(t.text))(L), 'furthest zone: flying on into zone 2 is saved and shown on the title card after a reload; a dev-menu jump does not count'],
    [(({ clockJump: c }) => !c.paused && c.frames >= 3 && c.perfAfter < c.perf && c.timeAfter >= c.time && c.finite)(L), `clock: a backwards clock jump mid-flight never runs game time backwards; speed and position stay finite (${JSON.stringify(L.clockJump)})`],
    [(({ up: s }) => s.name === 'Immelmann' && s.back < -0.9 && s.upright > 0.9 && s.climb > 15)(report.stunts), 'double-tap up: Immelmann turns you back and up'],
    [(({ down: s }) => s.name === 'Split-S' && s.back < -0.9 && s.upright > 0.9 && s.climb < -15)(report.stunts), 'double-tap down: Split-S turns you back and down'],
    [(({ right: s }) => s.name === 'Barrel roll' && s.back > 0.95 && s.upright > 0.9 && s.side > 18 && s.dodgedMidway === true)(report.stunts), 'double-tap right: barrel roll slides right, dodging hits'],
    [(({ touchLeft: s, touchUp: u }) => s.name === 'Barrel roll' && s.side < -18 && u.name === 'Immelmann')(report.stunts), 'two touch flicks trigger stunts'],
    [report.flicks.quick90 === 1 && report.flicks.steer75 === 0 && report.flicks.push70 === 0 && report.flicks.slow90 === 0, `touch flicks: two quick 90 px pushes are a stunt; steering to 75 px and back, two 70 px pushes, or two slow 90 px pushes are not (${JSON.stringify(report.flicks)})`],
    [Object.values(report.phone).every((p) => p.rows.touch && !p.rows.keys) && desktopTitleRows.keys && !desktopTitleRows.touch, `controls: a touch phone shows the touch rows (not the keyboard rows); a desktop the keyboard rows (${JSON.stringify({ desktop: desktopTitleRows, phone: Object.values(report.phone).map((p) => p.rows) })})`],
    [ctlMenu.btn && ctlMenu.open && ctlMenu.heads >= 6 && ctlMenu.photo && ctlMenu.closed && !ctlMenu.started && ctlMenu.pauseBtn && ctlMenu.oldRows === 0, `controls menu: 🎮 CONTROLS on the title card opens every section, Escape closes it without taking off, the pause card has it too, and the title card no longer lists them (${JSON.stringify(ctlMenu)})`],
    [Object.values(report.phone).every((p) => p.sized && p.enraged && p.notes >= 2 && p.pu >= 1 && p.banner && p.overlaps.length === 0), `phone HUD (390×844, 360×640): score, objective, boss bar, hull bars and touch buttons don't overlap; nor does the success card (${JSON.stringify(Object.values(report.phone).map((p) => p.overlaps))})`],
    [!report.stunts.lowSplitS.name && !report.stunts.slowTaps.name, 'no Split-S near the ground, and slow taps are not a double tap'],
    [!report.stunts.heldThenTap.name && !report.stunts.otherKeyBetween.name, 'a held key then a tap, or W D W, is not a double tap'],
    [!report.devmenu.shortHold.open && !report.devmenu.shortHold.paused, 'dev menu: a 1 s hold of 1 + 0 does nothing'],
    [!report.devmenu.earlyOpen && report.devmenu.opened.open && report.devmenu.opened.paused && !report.devmenu.opened.space, 'dev menu: holding 1 + 0 for 3 s (not 2) opens it, pauses, and swallows gameplay keys'],
    [!report.devmenu.zone.open && !report.devmenu.zone.paused && report.devmenu.zone.zone === 3, 'dev menu: a zone button enters that zone'],
    [report.devmenu.boss.boss === 'gooseQueen' && report.devmenu.objective.type === 'stars', 'dev menu: boss and objective buttons start them'],
    [report.devmenu.carrier.boss === 'carrier' && report.devmenu.carrier.afloat, `dev menu: HMS Overkill from a desert zone still comes, on open sea, never King Drone instead (${JSON.stringify(report.devmenu.carrier)})`],
    [!report.devmenu.escaped.open && !report.devmenu.escaped.paused, 'dev menu: Esc closes it and play resumes'],
    [!S.sixClicks && S.title.found && S.title.rolled && /Secret found: Title Tinkerer \(1\/11\)/.test(S.title.toast) && /Secrets: 1\/11/.test(S.title.count), 'secrets: 7 clicks on the title (not 6) find one, with a toast and the title card counter'],
    [S.whilePaused === 0 && S.whileLocked === 0, 'secrets: typed words and the Konami code are ignored while paused or in the dev menu'],
    [S.konami.found.includes('konami') && S.konami.rainbow > 25 && S.konamiAgain.fanfares === S.konami.fanfares && S.konamiAgain.rainbow > 25, 'secrets: the Konami code turns on rainbow mode; re-entering it replays without a new fanfare'],
    [S.quack.found.includes('quack') && S.quack.theme === 'duck', 'secrets: typing QUACK starts The Duckening'],
    [S.gary.found && S.gary.flying && S.gary.gone, 'secrets: typing BOGEY sends Gary on a harmless flyby that ends'],
    [S.honk.found.includes('honk') && S.honkPoints[0] >= 50 && S.honkPoints[1] < 50 && S.honkAgain.fanfares === S.honk.fanfares, 'secrets: typing GOOSE pays golden points once per flight'],
    [S.wordsSafe.length === 0 && !S.gary.relax && !S.afterWords.relax && !S.afterWords.paused, 'secrets: no secret word contains a toggle key (R N M P I), so typing them leaves Relax Mode and pause alone'],
    [!S.feats.edgeInSpace && S.feats.edge, 'secrets: edge of space counts very high up in an ordinary zone, not in space'],
    [!S.feats.mowUpright && !S.feats.mowEarly && S.feats.lawnmower, 'secrets: lawnmower needs 3 s upside down just above the ground'],
    [S.feats.plainDay === null && S.feats.halloween.found && S.feats.halloween.sky === 'halloween' && S.feats.halloween.weather === 'spooky' && S.feats.halloween.theme === 'spooky', 'secrets: Halloween dresses the world up (sky, bats, spooky props); ordinary days do nothing'],
    [S.feats.christmas.found && S.feats.christmas.weather === 'snow', 'secrets: Christmas brings snow'],
    [S.feats.april.found && S.feats.april.rankChanged && S.feats.april.hud === S.feats.april.rank && S.feats.april.label === 'POINTZ', 'secrets: April 1 renames the ranks and the HUD'],
    [S.feats.list === 11 && S.feats.all && S.feats.stored === 11, 'secrets: all 11 found and saved in localStorage'],
    [S.reloaded.found === 11 && S.reloaded.holiday === 'aprilFools' && S.reloaded.logo === 'Crashed' && /Secrets: 11\/11/.test(S.reloaded.count), 'secrets: found secrets survive a reload, and the boot date check runs (April 1)'],
    [!report.devmenu.oneCorner && report.devmenu.touchOpened.open && report.devmenu.touchOpened.paused && report.devmenu.touchReleased, 'dev menu: touching both top corners for 3 s opens it (one corner does not)'],
    // ---- Hold The Line ("The Rush") and the newer regular enemies (see the RUSH block)
    [(({ htl: h }) => [1, 2, 3, 4, 5].every((w) => h.waves.includes(w)) && h.progress.length === 5 && h.progress.every((t) => /^🛡 WAVE \d\/5 · \d+s · \d+ left$/.test(t)) && h.reward === 450)(RUSH), `Hold The Line: "WAVE n/5 · <secs>s · <k> left" in the progress text, and the waves reach 5 (${JSON.stringify({ waves: RUSH.htl.waves, progress: RUSH.htl.progress })})`],
    [(({ opening: o, countSpawns: c }) => o.calls.slice(0, 5).join() === 'PREPARE FOR WAVE 1,3,2,1,GO!' && o.shown && c === 0 && o.at >= 3 && o.at <= 4)(RUSH.htl), `Hold The Line: it opens with PREPARE FOR WAVE 1, 3, 2, 1, GO! (big, centred), and nothing spawns during any countdown (${JSON.stringify({ ...RUSH.htl.opening, countSpawns: RUSH.htl.countSpawns })})`],
    [RUSH.htl.countdowns.every(Boolean), `Hold The Line: waves 2-5 each open with PREPARE FOR WAVE n (and a flavour line), 3, 2, 1, GO! (${JSON.stringify(RUSH.htl.countdowns)})`],
    [(({ perWave: w, mix: m }) => [1, 2, 3, 4, 5].every((n) => w[n] && w[n].spent <= w[n].roster + (n > 1 ? RUSH.htl.PU : 0) + 1 + 1e-6) && [6, 10, 13, 15, 14].every((r, i) => w[i + 1].roster === r) && w[5].types.includes('rival') && m[0].every((t) => ['drone', 'mine', 'gull'].includes(t)) && m[1].some((t) => !m[0].includes(t)) && m[2].some((t) => !m[1].includes(t)) && m[3].length >= m[2].length)(RUSH.htl), `Hold The Line: each wave sends more than the last (6/10/13/15/14 + Gary, plus the final push's) and stops when its roster is spent (its last group never takes it more than 1 past it), with new types in waves 2 and 3 (${JSON.stringify({ perWave: RUSH.htl.perWave, mix: RUSH.htl.mix })})`],
    [RUSH.htl.maxRegulars <= RUSH.htl.ceiling && RUSH.htl.maxRegulars >= 6, `Hold The Line: never more than ${RUSH.htl.ceiling} regular enemies at once (peak ${RUSH.htl.maxRegulars})`],
    [RUSH.htl.done && RUSH.htl.total <= 150 && RUSH.htl.total >= 135, `Hold The Line: never shooting, it's over in about 145 s (${RUSH.htl.total} s)`],
    [(({ restart: r }) => r.dead && r.wave === r.before.wave && r.before.clock > 3 && r.clock === 0 && r.phase === 'count' && r.regulars === 0 && r.line && r.calls.startsWith('3,2,1,GO!') && !/PREPARE/.test(r.calls))(RUSH.htl), `Hold The Line: getting shot down restarts the current wave from its countdown, straight to 3, 2, 1 ("Wave 2 again, from the top."), clock back to 0 (${JSON.stringify(RUSH.htl.restart)})`],
    [(({ second: s }) => s.easier === 1 && s.need < s.need0 - 1 && s.toast)(RUSH.htl), `Hold The Line: the second death makes it easier by itself, with a shorter wave clock (${JSON.stringify(RUSH.htl.second)})`],
    [(({ away: a }) => a.clock === a.clock0 && /· PAUSED · BACK TO THE LINE$/.test(a.hud) && a.target < 1 && a.turn === 1 && a.back > 0.5 && a.dim < 0.5 && a.lit >= 0.85)(RUSH.htl), `Hold The Line: past LINE_R from the beacon the wave clock waits, a TURN BACK callout shows once, the HUD says PAUSED · BACK TO THE LINE, the beacon lights up and the arrow points home (${JSON.stringify(RUSH.htl.away)})`],
    [(({ planted: w, replant: r }) => [1, 2, 3, 4, 5].every((n) => w[n] <= 10) && r.phase === 'count' && r.moved >= 350 && r.under <= 10 && r.standing && r.ghost <= 0.15 && r.climb > 300 && r.passes >= 100)(RUSH.htl), `Hold The Line: every countdown plants the beacon under the plane, standing on the ground, faded so it doesn't fill the screen, and tall enough to pass the plane flying high above it (${JSON.stringify({ planted: RUSH.htl.planted, replant: RUSH.htl.replant })})`],
    [(({ straight: s }) => s.outAt !== null && s.outAt < 12 && s.turnsBeforeMove === 2 && s.turnGap > 8 && s.turnGap < 8.2 && s.wave === 1 && s.phase === 'result')(RUSH.htl), `Hold The Line: flying dead straight, wave 1's clock waits past LINE_R with a TURN BACK callout, shown again 8 s later while still away, and the wave still finishes without turning back (${JSON.stringify(RUSH.htl.straight)})`],
    [(({ straight: { moved: m } }) => m && m.after >= 11.9 && m.after <= 12.1 && m.sub === 'Fine. The line comes to you.' && m.under <= 10 && !/PAUSED/.test(m.hud) && m.clock1 > 0.9)(RUSH.htl), `Hold The Line: after 12 s outside the line in a wave, the beacon moves under the plane, THE LINE MOVED shows, and the wave clock runs again (${JSON.stringify(RUSH.htl.straight.moved)})`],
    [(({ queue: q }) => q.capped === 'q3,q4,q5,q6' && q.first === 'qF,q4,q5,q6' && q.shown === 'drone here' && q.left === 'after' && q.alive)(RUSH.htl), `Hold The Line: at most 4 intros wait (the oldest goes), and one whose enemy is gone by its turn is skipped (${JSON.stringify(RUSH.htl.queue)})`],
    [(({ intros: i }) => i.n >= 3 && i.gap >= 3.9)(RUSH.htl), `Hold The Line: new-enemy intros come one at a time, at least 4 s apart (${JSON.stringify(RUSH.htl.intros)})`],
    [(({ clear: c }) => c && c.clock < c.need && c.score === 40 * c.wave && c.hull >= 15 && c.hull < 15.5 && c.call === `WAVE ${c.wave} CLEARED! +${40 * c.wave}`)(RUSH.htl), `Hold The Line: shooting down everything a wave sends clears it early, for +40 × the wave and +15 hull (${JSON.stringify(RUSH.htl.clear)})`],
    [(({ gary: g }) => g.found && g.hp === 56 && g.intro && !g.prop.falling && g.prop.slow === 0.7 && Math.abs(g.prop.lost - 5.6) < 0.01 && g.prop.wave && g.prop.toast && /Rival Pilot Gary \(Big Day\)/.test(g.bar) && g.done && g.held && g.paid === 3 * g.score && g.others === 0 && !g.barAfter && g.after1s === 0)(RUSH.htl), `Hold The Line: wave 5 brings elite Gary (56 hp, his own intro) with a boss bar; shooting off his propeller only slows him and costs 10% hp; downing him (×3 points) ends it at once, THE LINE HELD!, the rest pop for nothing (${JSON.stringify(RUSH.htl.gary)})`],
    [(({ push: u, glow: g, FP, PU }) => !u[1] && [2, 3, 4, 5].every((n) => u[n] && u[n].left <= FP + 0.05 && u[n].left > FP - 0.5 && u[n].added === PU && u[n].call === 'FINAL PUSH!' && u[n].hud && u[n].rings && u[n].red) && [1, 2, 3, 4, 5].every((n) => g[n]))(RUSH.htl), `Hold The Line: waves 2-5 end in a final push (FINAL PUSH! with ${RUSH.htl.FP} s left, +${RUSH.htl.PU} on the roster, pulsing red, rings, HUD says so), wave 1 doesn't, and the beacon warms gold to red wave by wave (${JSON.stringify({ push: RUSH.htl.push, glow: RUSH.htl.glow })})`],
    [(({ easyPush: e }) => e.phase === 'result' && !e.push && !e.rings)(RUSH.htl), `Hold The Line: once the waves have gone easier on you there's no final push (${JSON.stringify(RUSH.htl.easyPush)})`],
    [(({ htl: h }) => h.done && h.held && h.dentist && h.addedAtEnd === 0 && h.after1s === 0 && h.frenzyAfter === null && h.beaconGone)(RUSH), `Hold The Line: when it holds, every regular enemy is gone within 1 s, with no points for them, and the beacon goes (${JSON.stringify({ ...RUSH.htl, waves: undefined, desc: undefined, perWave: undefined, progress: undefined })})`],
    [(({ calm: c }) => c.shown && !c.pop && c.popNormally)(RUSH.htl), `Hold The Line: with reduced motion the callout fades in, no pop (${JSON.stringify(RUSH.htl.calm)})`],
    [(({ relax: r }) => r.busy.regulars > 0 && r.busy.bar && r.cleared === 0 && !r.call && !r.bar && !r.beacon)(RUSH), `Hold The Line: Relax Mode mid-wave clears the enemies, the callout, the boss bar and the beacon (${JSON.stringify(RUSH.relax)})`],
    [RUSH.relax.regulars === 0 && !RUSH.relax.objective, 'Hold The Line: nothing spawns in Relax Mode'],
    [Object.values(RUSH.types).every((r) => r.spawned >= 1 && r.intro === 1 && r.extra), `new enemies: each one spawns and shows its intro once (${JSON.stringify(RUSH.types)})`],
    [Object.values(RUSH.types).every((r) => r.t !== null && r.t <= 15 && r.kills >= 1), `new enemies: a scripted aim pilot shoots each one down within 15 s (${JSON.stringify(Object.fromEntries(Object.entries(RUSH.types).map(([k, r]) => [k, r.t])))})`],
    [['umbrella', 'grudgeRock', 'sniperOwl', 'kites', 'moth'].every((t) => RUSH.picks.all.includes(t)) && !RUSH.picks.all.includes('pebble') && RUSH.picks.third === 0, `new enemies: they join the spawn mix (pebbles never on their own), at most 2 Sniper Owls (${JSON.stringify(RUSH.picks)})`],
    [(({ front: f, back: b }) => f.lost === 0 && b.dmg > 0 && b.lost === b.dmg)(RUSH.umbrella), `Umbrella Goon: no damage from the front, full damage from behind (${JSON.stringify(RUSH.umbrella)})`],
    [RUSH.dog.dead && RUSH.dog.bits === 3 && RUSH.dog.beforeBit > 0 && RUSH.dog.bitDead && RUSH.dog.newBits === 0, `Grudge Rock: breaks into 3 pebbles, which don't split again (${JSON.stringify(RUSH.dog)})`],
    [RUSH.thunder && RUSH.thunder.rings === 2 * RUSH.thunder.spines && RUSH.thunder.spines >= 3 && !RUSH.thunder.thick && !RUSH.thunder.other && !RUSH.thunder.dark && RUSH.thunder.castZaps === 0 && RUSH.thunder.landZaps === 1 && RUSH.thunder.lost === 27 && RUSH.thunder.shade >= 0.6, `Thunderclaus volley: two yellow rings and a thin spine per strike (no dark column), the bolt costs 27 (18 × 1.5) on its axis, the zap sounds on landing, and the cloud body is light slate (${JSON.stringify(RUSH.thunder)})`],
    [(({ owl: o }) => o.lock >= 1.499 && o.lock <= 1.6 && o.broken && o.newShots === 0 && o.lost === 0)(RUSH), `Sniper Owl: a red line for 1.5 s before it fires; a barrel roll during the line breaks it: no shot, no damage (${JSON.stringify(RUSH.owl)})`],
    [(({ kites: k }) => k.pair && k.gap >= 60 && k.lost === 33 && k.toast && k.inScene && k.snapped)(RUSH), `Kite Twins: flying through the string hurts (22 × 1.5 = 33), and shooting a kite snaps the string (${JSON.stringify(RUSH.kites)})`],
    [(({ straight: s, rolled: r }) => s.ahead[0] >= 80 && s.ahead[1] <= 200 && s.red && s.lost === 33 && s.lead >= 0.9 && r.snapAt !== null && r.rolled && r.lost === 0)(RUSH.kiteHunt), `Kite Twins hunt: they keep pace 80 to 200 m ahead, wind up (red string) and snap it at you for 33; a barrel roll dodges it (${JSON.stringify(RUSH.kiteHunt)})`],
    [(({ moth: m }) => m.latched && m.boost <= 0.75 && m.lost > 0 && m.off && m.paid.kills === 1 && m.paid.score === 70 && m.paid.dead && m.dropped)(RUSH), `Clingy Moth: latches on and drains boost; a stunt shakes it off for its points (once); getting shot down drops it (${JSON.stringify(RUSH.moth)})`],
    // ---- Grumbleglobe, the Planet With Opinions (see the GLOBE block)
    ...(({ zone: z, arrival: a }) => [
      [z.name === 'Grumbleglobe' && z.after === 'Gas Giant' && z.before === 'The Moon' && z.mood === 'ember' && z.asteroids === 0 && GLOBE.card === 'Grumbleglobe' && GLOBE.notInDeck && GLOBE.devButton && z.blurb === 'A tiny planet with a big frown, three clingy moons and one very angry eye.', `Grumbleglobe: its own zone between Gas Giant and The Moon, never in the regular boss deck, a dev-menu button (${JSON.stringify(z)})`],
      [a.t <= 6 && a.dist >= 650 && a.dist <= 800 && a.deg <= 15 && a.grown === 1 && a.eye === 'stare' && a.facing > 0.9 && a.bar === '👑 Grumbleglobe, the Planet With Opinions (moons: 3)' && a.progress === '🌙 3 moons left · pores 4' && a.level === 1 && a.nextGap >= 4 && a.nextGap <= 7 && a.surfaceSide, `Grumbleglobe: the zone's first objective; within 6 s the planet is ~760 m off your nose, face first (every gadget on the face side), with its boss bar (and it takes the boss slot) (${JSON.stringify(a)})`],
      [a.moons.length === 3 && a.moons.every((d) => d >= 280 && d <= 300) && a.tilts.every((x) => x >= 20) && a.tethers && a.rings && a.markers, `Grumbleglobe: 3 moons orbit 280-300 m from its centre on different tilts, each with a faint orbit ring, a cyan tether to the shield and a red marker (${JSON.stringify({ moons: a.moons, tilts: a.tilts, tethers: a.tethers, rings: a.rings, markers: a.markers })})`],
    ])(GLOBE),
    [GLOBE.rock.drop === 0 && GLOBE.rock.sparks.length > 0 && GLOBE.rock.sparks.every((c) => c === '#9aa0a6') && GLOBE.rock.tip && GLOBE.gadget.drop === 1.33 && GLOBE.gadget.partDrop === 1 && GLOBE.gadget.sparks.includes('#ffd23a') && GLOBE.gadget.moonDrop === 1.13 && GLOBE.gadget.moonSparks.includes('#ffd23a'), `Grumbleglobe: bare rock never moves the bar (grey, with a tip); a pore or moon hit drains it at once (gold) (${JSON.stringify({ rock: GLOBE.rock, gadget: GLOBE.gadget })})`],
    [GLOBE.through.stopped && GLOBE.through.drop === 0 && GLOBE.through.partDrop === 0 && GLOBE.through.orbGone, `Grumbleglobe: bullets and orbs stop at the planet, nothing passes through (${JSON.stringify(GLOBE.through)})`],
    [(({ shield: s }) => s.note3 === 'moons: 3' && s.shot.drop === 0 && s.shot.eyeDrop === 0 && s.bubble && s.plugged && s.notes[0] === 'moons: 2' && s.notes[1] === 'moons: 1' && s.notes[2] !== 'moons: 0' && s.phases[0] === 1 && s.phases[1] === 1 && s.phases[2] === 2 && s.down.broken && s.down.toast && s.down.phase2 && s.down.lines && !s.down.bubble && s.down.progress === '👁 Eye shut: dodge! · pores 1' && s.down.note === 'eye shut' && s.down.phase === 2 && s.down.hp > 33 && s.down.shocked && s.down.score80 >= 3 && s.down.tethersGone)(GLOBE), `Grumbleglobe: while a moon stands the eye takes no damage (cyan bubble); the bar note counts the moons down, each with its line, +80 and a shocked face; the last one (pores plugged first or not) drops the shield, its tethers fade and phase 2 starts at once (${JSON.stringify(GLOBE.shield)})`],
    [(({ eye: y }) => { const tw = y.cycle.findIndex((c) => c[0] === 'twitch'); return tw >= 0 && y.cycle[tw + 1]?.[0] === 'open' && y.cycle[tw + 1][1] >= 0.9 && y.cycle[tw + 2]?.[0] === 'shut' && Math.abs(y.cycle[tw + 2][1] * 0.85 - 5) < 0.1 && y.shutShot?.drop === 0 && y.openShot?.drop === 2.78 && y.openShot.eyeDrop === 1 && y.firstHit; })(GLOBE), `Grumbleglobe: the lid opens for 5 s on a cycle after a 1 s twitch; shut it bounces, open the bar drains (${JSON.stringify(GLOBE.eye)})`],
    [(({ openLook: o }) => o && o.progress === '👁 EYE OPEN: shoot it! · pores 1' && o.note === 'eye open!' && o.stalk)(GLOBE), `Grumbleglobe: once the eye opens the card says "EYE OPEN: shoot it!" and the eye bulges out on its stalk (${JSON.stringify(GLOBE.openLook)})`],
    [(({ potshots: t }) => t.orbs > 0 && t.perS <= 1 && t.maxD < 380 && t.minGlow >= 0.55 && t.blocked === 0)(GLOBE), `Grumbleglobe moons: a 0.6 s glow before every potshot, only at you within 380 m with the planet out of the way; over a 30 s orbit at 300 m (phase 1) at most 1 damaging orb/s all told (${JSON.stringify(GLOBE.potshots)})`],
    [(({ spit1: a, spit2: b, phase3: c }) => a.fans.length >= 1 && a.fans.every((f) => f.wind >= 1 && f.orbs === 5 && f.speed === 100 && f.puff >= 1.35) && a.starts.every((s) => s.cos > 0.35) && b.fans.length >= 2 && b.fans.every((f) => f.wind >= 1 && f.orbs === 5) && b.starts.length >= 2 && b.starts.every((s) => s.state !== 'twitch' && s.state !== 'open' && s.cos > 0.35) && b.drones === 0 && b.phase === 2 && c.fans.length >= 1 && c.fans.every((f) => f.wind >= 1 && f.orbs === 7))(GLOBE), `Grumbleglobe spit fans: cheeks puff for 1 s+ first, then 5 orbs (7 in phase 3), only with you in front of the face; in phase 2 (no drones) a fan never starts while the eye twitches or is open (${JSON.stringify({ spit1: GLOBE.spit1, spit2: GLOBE.spit2, p3: GLOBE.phase3.fans })})`],
    [(({ pores: q }) => q.farBurps === 0 && q.burped === 24 && q.spawned === 24 - q.burped0 && q.maxAlive === 6 && q.markerGlow && !q.markerQuiet && q.near <= 10 && q.minGlow >= 1 && q.outward > 0.85 && q.firstTip && q.spent)(GLOBE), `Grumbleglobe pores: a 1 s+ glow, then Grumblings pop out at the pore mouth along its normal; its red marker only while it glows; at most 6 alive, 24 a fight (then a line), none while you're over 500 m out (${JSON.stringify(GLOBE.pores)})`],
    [(({ pores: { steer: q, sulk: u, clump: c } }) => q.lead > 0.8 && q.gap > 8 && q.speed === 52 && u.old && u.stray && u.fresh && u.score === 0 && c.lost >= 8 && c.lost <= 16 && c.booms === 0 && c.left === 0)(GLOBE), `Grumblings: after the scatter they cut in ahead of your nose at 52, each to its own spot; one about over 10 s or 220 m off the surface sulks off (no points); a clump of 6 reaching you at once puffs (no explosions) and bites 8-16 hull, not 48 (${JSON.stringify({ steer: GLOBE.pores.steer, sulk: GLOBE.pores.sulk, clump: GLOBE.pores.clump })})`],
    [(({ pores: { pop: q } }) => q.dead && q.score === 5 && q.squeak && q.booms === 0 && q.shared && q.disposed === 0)(GLOBE), `Grumblings: one hit pops one for 5 points with a squeak (no explosion); they share their geometry and materials, and removing one disposes none of it (${JSON.stringify(GLOBE.pores.pop)})`],
    [(({ bounce: b }) => b.boing && b.line && b.hull.length === 1 && b.hull[0] === 12 && b.lost >= 11 && b.lost <= 12.5 && !b.dead && b.lives === b.lives0 && b.d >= 164 && b.away >= 0.5 && b.glow && !b.god.boing && b.god.hull.length === 0 && !b.ghost.boing && b.ghost.hull.length === 0 && b.mega.boing && b.mega.lives === b.lives0 && b.low.boing && !b.low.dead && b.low.health >= 1 && b.low.health <= 2 && b.moon.boing && b.moon.d >= 4 && b.moon.lives === b.lives0 && b.runway.glow && b.runway.boing)(GLOBE), `Grumbleglobe: flying into it (or a moon) bounces you back out: BOING!, a line, 12 hull, no life, outside it and heading away within 0.5 s; the pull-up glow comes first, even on a landing approach over landable ground; God and Ghost Mode skim it unhurt; Mega Plane bounces too; a bounce never takes your last hull point (${JSON.stringify(GLOBE.bounce)})`],
    [(({ respawnCrash: c, respawn: r }) => c.dead && c.lives === 4 && r.dist >= 445 && r.dist <= 455 && Math.abs(r.dy) <= 2 && r.deg <= 5 && r.invuln > 2 && r.broken)(GLOBE), `Grumbleglobe: running out of hull near it costs a life as usual; the respawn is 450 m out facing it, destroyed gadgets still gone (${JSON.stringify({ crash: GLOBE.respawnCrash, respawn: GLOBE.respawn })})`],
    [(({ track: q }) => q.p1 >= 0.11 && q.p1 <= 0.121 && q.p2 >= 0.19 && q.p2 <= 0.201 && q.p3 >= 0.29 && q.p3 <= 0.301 && q.open === 0)(GLOBE), `Grumbleglobe: its face turns toward you at up to 0.12 / 0.2 / 0.3 rad/s by phase, and holds still while the eye is open (${JSON.stringify(GLOBE.track)})`],
    [(({ phase3: q }) => q.phase === 3 && q.enraged && q.cracks && /ENRAGED/.test(q.bar) && q.toast && q.brows < 0 && q.begs && q.eyeOpen >= 5.8 && q.glare && q.glare.t >= 1.2 && q.glare.fired >= 1.2 && q.glare.hit === 1 && q.glare.sight && q.glare.sight[0] >= 2 && q.glare.sight[0] < 2.5 && q.glare.sight[1] > 3.5 && q.glare.sight[1] <= 4 && q.glare.beamOp.length === 1 && q.glare.beamOp[0] === 0.7 && q.glare.beamOver >= 25 && q.glare.beamOver <= 35 && q.glare.beamDrawn && (q.glare.beamDrawn.endToAim <= 1 || Math.abs(q.glare.beamDrawn.camGap - 50) <= 0.5) && Math.abs(q.glare.beamDrawn.hitPast - 30 - q.glare.beamDrawn.shortOfAim) <= 0.2 && q.glare.beamDrawn.tip === 40 && q.glare.beamDrawn.point === 0 && q.rocks >= 1 && q.rocks <= 2)(GLOBE), `Grumbleglobe phase 3 (33%): ENRAGED, cracks, worried brows, begging taunts, the eye open 6 s, a 1.2 s+ glare warning (a thin sight, 2 m thickening to 4 m) before its 20-damage beam (steady 0.7, drawn up to where it aimed or 50 m short of the camera, narrowing over its last 40 m, hitting ~30 m past you), up to 2 Grudge Rocks (${JSON.stringify(GLOBE.phase3)})`],
    [(({ phase3: { dodge: q } }) => q && q.score === 25 && q.pop && q.hitPays === 0 && q.roll.score === 25 && q.roll.lost === 0)(GLOBE), `Grumbleglobe glare: a beam that misses you pays +25 "Dodge!", and so does a barrel roll straight through it; one that hits pays nothing (${JSON.stringify(GLOBE.phase3.dodge)})`],
    [(({ phase3: { held: q } }) => q && q.held >= 5.9 && q.held <= 6.2 && q.err > 0.7 && q.opened && q.inView && q.inView.held >= 5.9 && q.inView.held <= 6.2 && q.inView.opened && q.inView.sees && q.inView.glares === 0)(GLOBE), `Grumbleglobe: an eye the face can't bring round to you (you keep 126° off it) still twitches and opens after 6 s held shut; a forced opening with the face off you fires no glare (${JSON.stringify(GLOBE.phase3.held)})`],
    [(({ phase3: { glareBack: q } }) => q && q.behind === true && q.ahead === false)(GLOBE), `Grumbleglobe glare: from behind the camera it toasts "glaring at your back"; from in front, no toast (${JSON.stringify(GLOBE.phase3.glareBack)})`],
    [(({ phase3: { reach: q } }) => q && q.in9 === 1 && q.out11 === 0 && q.past25 === 1 && q.past45 === 0 && q.camDrawn === 70 && q.camEnd === 70 && q.sight && q.sight.end === 70 && q.sight.body === 35 && q.sight.same && q.sight.gone)(GLOBE), `Grumbleglobe glare: hit radius 6 + 4 m, the hit segment 30 m past the aim point, the drawn beam and the sight stopping 50 m short of the camera, their last 40 m (half, for these 70 m) a narrowing tip (${JSON.stringify(GLOBE.phase3.reach)})`],
    [GLOBE.hazards === 0 && GLOBE.freeze.w >= 0.119 && GLOBE.freeze.w <= 0.121 && GLOBE.freeze.slow === 0.35 && GLOBE.freeze.frozen && GLOBE.homing.moon && GLOBE.homing.pore && GLOBE.homing.eye, `Grumbleglobe: every warning lasts 1 s+; the moons orbit at 0.12 rad/s, 0.35× under Slow-Mo, and Time Freeze stops them and the face; Homing Bullets pick a moon while the shield stands, then a pore (eye shut) or the open eye (${JSON.stringify({ hazards: GLOBE.hazards, freeze: GLOBE.freeze, homing: GLOBE.homing })})`],
    [(({ relax: r }) => r.stays && r.dozing && r.before > 0 && r.afterPop === 0 && r.grumblings === 0 && r.spawned === 0 && r.still && r.shots === 0 && r.fans === 0 && r.bar && r.back)(GLOBE), `Grumbleglobe: in Relax Mode it dozes (moons still, no orbs, its Grumblings pop, none come); back from it the same planet resumes (${JSON.stringify(GLOBE.relax)})`],
    [(({ end: d }) => d.eyeBroke && d.dying && d.xEye && d.grumbs0 > 0 && d.grumbsAfter === 0 && d.frozen && d.monotonic && d.minK <= 0.4 && d.lowAt != null && d.lowAt <= 2.3 && d.dead && d.allGone && d.rubble === 8 && d.sizes && d.rubbleAt.length === 8 && d.rubbleAt.every((r) => r <= 160 * 0.4 * 0.5 + 1) && d.rubbleShot && d.completed === 1 && d.banner === 'BOSS DEFEATED!' && d.lives === 3 && d.reward === d.expected && d.gained >= d.reward && !d.inList && d.bar && d.toast)(GLOBE), `Grumbleglobe: the eye breaks, its face goes "x", its Grumblings pop; it freezes 0.5 s, then deflates (scale falling to 0.4 within 2.3 s), its last gadgets popping, and bursts into 8 shootable rubble chunks; BOSS DEFEATED, 1.5× reward, a spare plane (${JSON.stringify(GLOBE.end)})`],
    [GLOBE.next.type && GLOBE.next.type !== 'boss' && !GLOBE.next.siege && GLOBE.next.zone === 'Grumbleglobe', `Grumbleglobe: the zone's next objective comes as usual among the rubble (${JSON.stringify(GLOBE.next)})`],
    [(({ par: q }) => q.obj === 100 && /^⏱ Par 100 s · \d+ s left for \+60$/.test(q.card) && q.flatten === false && /Pop its 3 moons/.test(q.desc) && q.hints === 5)(GLOBE), `Grumbleglobe: its own par, 100 s, on the card; no "flatten" persuasion in space (${JSON.stringify(GLOBE.par)})`],
    [(({ par: { hp: h } }) => h.moon === 10 && h.pore === 3 && h.eye === 18)(GLOBE), `Grumbleglobe: gadget hp moon 10, pore 3, eye 18 (${JSON.stringify(GLOBE.par.hp)})`],
    [(({ eyeKill: k }) => k && k.hpBefore > 20 && k.broke && k.dying && k.dead && k.allGone)(GLOBE), `Grumbleglobe: breaking the eye ends the fight, whatever is left of the bar (${JSON.stringify(GLOBE.eyeKill)})`],
    [(({ fresh: f }) => f && f.other && f.intact && Math.round(f.moonHp) === 14 && f.eyeHp === 25.2 && f.hp === 100 && f.w >= 0.149 && f.w <= 0.151 && f.burst && f.easier.cap[0] === 8 && f.easier.cap[1] === 6 && f.easier.eyeHp === 17.64 && f.shieldPores.pores === 0 && f.shieldPores.moons === 0 && f.shieldPores.shieldDown && f.shieldPores.phase === 2)(GLOBE), `Grumbleglobe: a fresh run continued from its zone gets a fresh planet; lap 2 gadgets have 1.4× hp, its moons orbit 1.25× faster with two-shot bursts, 8 Grumblings at once (6 after "easier"); with every pore plugged first the last moon still drops the shield into phase 2 (${JSON.stringify(GLOBE.fresh)})`],
    [(({ disposed: q }) => q && q.before > 0 && q.after === 0 && !q.inList)(GLOBE), `Grumbleglobe: calling the fight off takes its Grumblings with it (${JSON.stringify(GLOBE.disposed)})`],
    [(({ landEnemies: q }) => q.meadow.length === 0 && q.volcano.includes('emberBat') && q.volcano.includes('magmaSpitter') && !q.volcano.includes('cometCharger') && q.belt.length === 1 && q.belt[0] === 'cometCharger' && q.moon.includes('cometCharger'))(report), `land enemies: Ember Bats and Magma Spitters only in Volcano Land, Comet Chargers only in space lands (${JSON.stringify(report.landEnemies && { meadow: report.landEnemies.meadow, volcano: report.landEnemies.volcano, belt: report.landEnemies.belt, moon: report.landEnemies.moon })})`],
    [(({ landEnemies: { spitter: s, consts: k } }) => s.shieldUnder === 0 && s.shieldUp === 1 && s.states.join() === 'under,rise,up,sink,under' && s.fired >= k.shots && s.firedIn === 'up')(report), `land enemies: a Magma Spitter is out of reach under the lava, rises, spits a fan of fireballs and sinks again (${JSON.stringify(report.landEnemies?.spitter)})`],
    [(({ landEnemies: { bats: b } }) => b.states.includes('flare') && b.states.includes('swoop') && b.popped >= 1 && b.hits.length >= 1 && b.hits.every((n) => n === 12))(report), `land enemies: an Ember Bat flares, swoops into you for 12 hull and pops (${JSON.stringify(report.landEnemies?.bats)})`],
    [(({ landEnemies: { squirrels: q } }) => q.behind.flares.length === 0 && q.behind.bumps === 0 && q.dive.state === 'peel' && q.dive.harmless && q.dive.backIn != null && q.dive.backIn <= 5 && q.dive.nose > 0.3 && q.dive.hits === 0 && q.roll.state === 'peel' && q.roll.told && q.front.states.includes('flare') && q.front.hits.length >= 1 && q.front.hits.every((n) => n === 12))(report), `land enemies: a Flying Squirrel behind you never dives or bumps you, peels off harmlessly when it ends up on your tail or you roll, comes back round in front, and still hits from the front (${JSON.stringify(report.landEnemies?.squirrels)})`],
    [(({ landEnemies: { perLand: q, stray } }) => Object.keys(q).length === 31 && Object.values(q).every((t) => t.length >= 1) && stray.length === 0 && q['Frozen Peaks'].length >= 2 && q['Alien World'].length >= 2)(report), `land enemies: every land (but Grumbleglobe, which has its Grumblings) spawns at least one enemy of its own, none outside its lands (${JSON.stringify(report.landEnemies && { perLand: report.landEnemies.perLand, stray: report.landEnemies.stray })})`],
    [(({ landEnemies: { moves: m } }) => Object.keys(m).length === 10 && Object.values(m).every((v) => (v.act === 'swoop' && v.states.includes('flare')) || (v.act === 'ambush' && v.states.includes('rise') && v.states.includes('up') && v.shieldUp === 1) || (v.act === 'charge' && v.states.includes('wind') && v.states.includes('dash'))))(report), `land enemies: each new land enemy goes through its move in its own land (${JSON.stringify(report.landEnemies?.moves)})`],
    [(({ setPieces: q }) => q.meadow === 0 && q.count >= 3 && q.dry && q.belt === 0)(report), `set pieces: Volcano Land keeps 3+ fire geysers on dry rock, other lands none (${JSON.stringify(report.setPieces && { meadow: report.setPieces.meadow, count: report.setPieces.count, dry: report.setPieces.dry, belt: report.setPieces.belt })})`],
    [(({ thermals: { tw: q } = {} }) => q && q.canyon === 0 && q.dune === 1 && q.roam > 15 && q.whirl && q.caught && q.falling && q.tossed === 1 && q.tossScore === 15 && q.crashed && q.killScore >= 15 + 120 && q.held && q.thrown === 1 && q.throwV > 100 && q.flung > 30 && q.clear && q.rose > 10 && q.spun > 1.5 && q.youScore === 20 && q.level < 0.3 && q.again === q.thrown + 1 && q.onceScore === 20 && q.gone)(report), `twisters: the Dune Sea has a roaming tornado (Canyon Country none) that roams and whirls; an enemy it catches is flung out falling (+15) and crashes for your kill; you, flown in, are carried up, spun and thrown well clear (out of the funnel, the throw alone carrying you 30 m+ outward within a second; +20 once per twister, wings level again after), and it catches you again after its cooldown; dying down, it goes (${JSON.stringify(report.thermals?.tw)})`],
    [(({ thermals: q }) => q && q.meadow === 0 && q.ash >= 1 && q.ashDry && q.ventGap >= 120 && q.canyon >= 1 && q.hawks === 2 && q.bornSize < 0.1 && q.bornLift < 2 && q.grownLift > 45 && q.early > 0 && q.early < q.full * 0.8 && q.full > 45 && q.score1s === 0 && q.spun > 0.2 && q.spun < 1.2 && q.turned > 0.1 && q.bank < 0.3 && q.spinOutside < 0.01 && q.score === 10 && q.again === 10 && q.rise > 60 && q.outside < 0.5 && q.moving && q.drift > 5 && q.fadeLift > 5 && q.fadeLift < q.grownLift * 0.7 && q.gone)(report), `thermals: Canyon Country (with circling hawks) and Volcano Land (on dry rock, 120 m+ from any fire geyser) have rising warm air, other lands none; it lifts you hard, eased in, nothing beside it, +10 once per column after 1.2 s riding; it turns you gently with its swirl, wings near level, and stops beside it; each is born small and weak, grows, wanders, fades and goes (${JSON.stringify(report.thermals)})`],
    [(({ setPieces: q }) => q.moonMeteors >= 1 && q.volcanoMeteorsAll === 0 && q.beltMeteors === 0 && q.shot?.gone && q.shot.score >= 20 && q.landedFar?.gone && q.landedFar.hits === 0 && q.landedNear?.gone && q.landedNear.hits.length === 1 && q.landedNear.hits[0] === 8)(report), `set pieces: meteors fall on the Moon (not elsewhere); one shot down is +20, one landing far off doesn't touch you, one landing beside you knocks once (${JSON.stringify(report.setPieces && { moon: report.setPieces.moonMeteors, volcano: report.setPieces.volcanoMeteorsAll, belt: report.setPieces.beltMeteors, shot: report.setPieces.shot, far: report.setPieces.landedFar, near: report.setPieces.landedNear })})`],
    [(({ setPieces: q }) => q.caravan && !q.gumCaravan && !q.beltCaravan && q.caravanGrounded && q.caravanWalk?.moved > 1 && q.caravanWalk.walking && q.caravanWalk.grounded && q.buzz?.buzzed && q.buzz.score >= 25 && q.buzz.score < 50 && q.buzz.hits === 0 && q.camelBump?.hits === 1 && q.camelBump.off)(report), `set pieces: the Dune Sea has its camel caravan (no other land does), every camel on the ground underfoot; it walks on across the dunes, still on the ground; buzzing the lead camel is +25 once with no bump; the camels are solid: one knock and you're shoved clear (${JSON.stringify(report.setPieces && { caravan: report.setPieces.caravan, gumball: report.setPieces.gumCaravan, belt: report.setPieces.beltCaravan, grounded: report.setPieces.caravanGrounded, gaps: report.setPieces.hoofGaps, walk: report.setPieces.caravanWalk, buzz: report.setPieces.buzz, bump: report.setPieces.camelBump })})`],
    [(({ setPieces: q }) => q.barn && !q.duneBarn && !q.beltBarn && q.barnLater && q.barnGrounded && q.storm?.stormed && q.storm.score >= q.storm.need && q.storm.score < q.storm.need + 15 && q.storm.again < q.storm.need && q.storm.hits === 0 && q.barnWall?.hits === 1 && q.barnWall.off && q.barnFloor?.hits === 0 && q.hens?.fled && q.hens.pecking)(report), `set pieces: the Meadowlands have their big red barn (no other land does), not in the first seconds of a flight, standing level on the ground; flying in one door and out the other is +40 once with no bump; its walls are solid: one knock and you're shoved clear; skimming its floor is no knock; the hens scatter when buzzed and later peck again (${JSON.stringify(report.setPieces && { barn: report.setPieces.barn, dune: report.setPieces.duneBarn, belt: report.setPieces.beltBarn, later: report.setPieces.barnLater, grounded: report.setPieces.barnGrounded, storm: report.setPieces.storm, wall: report.setPieces.barnWall, floor: report.setPieces.barnFloor, hens: report.setPieces.hens })})`],
    [(({ setPieces: q }) => q.can && !q.meadowCan && !q.beltCan && q.canGrounded && q.handle?.threaded && q.handle.score >= q.handle.need && q.handle.score < q.handle.need + 15 && q.handle.again < q.handle.need && q.handle.hits === 0 && q.water?.splashed && q.water.score >= q.water.need && q.water.hits === 0 && q.water.down > 0 && q.drum?.hits === 1 && q.drum.off)(report), `set pieces: the Giant's Garden has its giant watering can (no other land does), standing on the ground; flying under its top handle is +30 once with no bump; its dripping water is +10 once, pushes you down and never knocks you; the drum is solid: one knock and you're shoved clear (${JSON.stringify(report.setPieces && { can: report.setPieces.can, meadow: report.setPieces.meadowCan, belt: report.setPieces.beltCan, grounded: report.setPieces.canGrounded, handle: report.setPieces.handle, water: report.setPieces.water, drum: report.setPieces.drum })})`],
    [(({ setPieces: q }) => q.flock && !q.gardenFlock && !q.beltFlock && q.flockWading && q.flight?.calm && q.flight.up && q.flight.score >= q.flight.need && q.flight.score < q.flight.need + 15 && q.flight.alt > q.flight.needAlt * 0.8 && q.flight.home && q.join?.up && q.join.joined && q.join.score >= q.join.need && q.join.score < q.join.need + 15 && q.join.puff && q.join.hits === 0)(report), `set pieces: the Salt Mirror has its flamingo flock (no other land does), every bird wading on its own spot; buzzing it sends it up (+10 once), it flies its loop and lands back on its spots; flying along with the leader is +40 once; brushing a bird never knocks you (${JSON.stringify(report.setPieces && { flock: report.setPieces.flock, garden: report.setPieces.gardenFlock, belt: report.setPieces.beltFlock, wading: report.setPieces.flockWading, flight: report.setPieces.flight, join: report.setPieces.join })})`],
    [(({ setPieces: q }) => q.harp && !q.saltHarp && !q.beltHarp && q.harpGrounded && q.strum?.plucked >= 1 && !q.strum.gliss && q.strum.score === 0 && q.strum.hits === 0 && q.gliss?.gliss && q.gliss.plucked >= 6 && q.gliss.score >= q.gliss.need && q.gliss.score < q.gliss.need + 15 && q.gliss.again < q.gliss.need && q.gliss.hits === 0 && q.pillar?.hits === 1 && q.pillar.off)(report), `set pieces: the Cloud Kingdom has its golden harp (no other land does), its pedestal on the cloud; flying through the strings plucks them and never knocks you; skimming along them is +40 once ("Glissando!"); the gold pillar is solid: one knock and you're shoved clear (${JSON.stringify(report.setPieces && { harp: report.setPieces.harp, salt: report.setPieces.saltHarp, belt: report.setPieces.beltHarp, grounded: report.setPieces.harpGrounded, strum: report.setPieces.strum, gliss: report.setPieces.gliss, pillar: report.setPieces.pillar })})`],
    [(({ setPieces: q }) => q.station && !q.cloudStation && !q.beltStation && q.stationAhead && q.stThread?.threads === 1 && q.stThread.score === q.stThread.need && q.stThread.hits === 0 && q.stThread.most === 3 && q.stThread.total === 3 * q.stThread.need && q.stThread.hits2 === 0 && q.stWave?.waved && q.stWave.score === q.stWave.need && q.stWave.hits === 0 && q.stSpoke?.hits === 1 && q.stSpoke.off)(report), `set pieces: Low Orbit has its space station (no other land does), ahead at about your height; threading the wheel between its spokes is +25, up to three times, and never knocks you; the astronaut waves back (+10 once); a spoke is solid: one knock and you're shoved clear (${JSON.stringify(report.setPieces && { station: report.setPieces.station, cloud: report.setPieces.cloudStation, belt: report.setPieces.beltStation, ahead: report.setPieces.stationAhead, thread: report.setPieces.stThread, wave: report.setPieces.stWave, spoke: report.setPieces.stSpoke })})`],
    [(({ setPieces: q }) => q.neon && !q.orbitNeon && !q.beltNeon && q.neonGrounded && q.neonPalms?.length === 2 && q.neonPalms.every((t) => Math.abs(t.x - t.want) < 0.5 && Math.abs(t.foot) < 1.5) && q.zap?.zaps === 1 && !q.zap.clean && q.zap.score === 0 && q.zap.hits === 0 && q.cleanRun?.clean && q.cleanRun.zaps === 1 && q.cleanRun.score === q.cleanRun.need && q.cleanRun.hits === 0 && q.cleanRun.again === 0 && q.tube?.hits === 1 && q.tube.off)(report), `set pieces: the Neon Grid has its neon gate (no other land does), its base clear of the grid, its legs and palm trees on it; meeting the laser zaps you (no bonus, no knock); a clean run through is +30 once; a tube is solid: one knock and you're shoved clear (${JSON.stringify(report.setPieces && { neon: report.setPieces.neon, orbit: report.setPieces.orbitNeon, belt: report.setPieces.beltNeon, grounded: report.setPieces.neonGrounded, palms: report.setPieces.neonPalms, zap: report.setPieces.zap, clean: report.setPieces.cleanRun, tube: report.setPieces.tube })})`],
    [(({ setPieces: q }) => q.balloon && !q.neonBalloon && !q.beltBalloon && q.balloonAhead && q.blTwang?.twangs >= 1 && !q.blTwang.through && q.blTwang.hits === 0 && q.blRig?.through && q.blRig.snapped && q.blRig.score === q.blRig.need && q.blRig.hits === 0 && q.blRig.again === 0 && q.blBoing?.boings === 1 && q.blBoing.hits === 0 && q.blBoing.out && q.blGondola?.hits === 1 && q.blGondola.off)(report), `set pieces: the Stratosphere has its research balloon (no other land does), its rigging at about your height; brushing a line twangs it (no knock, no bonus); through the rigging is +30 once and the camera snaps you (+10 once); the envelope bounces you off harmlessly; the gondola is solid: one knock and you're shoved clear (${JSON.stringify(report.setPieces && { balloon: report.setPieces.balloon, neon: report.setPieces.neonBalloon, belt: report.setPieces.beltBalloon, ahead: report.setPieces.balloonAhead, twang: report.setPieces.blTwang, rig: report.setPieces.blRig, boing: report.setPieces.blBoing, gondola: report.setPieces.blGondola })})`],
    [(({ setPieces: q }) => q.jelly && !q.balloonJelly && !q.beltJelly && q.jellyAhead && q.jlStung?.stings === 1 && !q.jlStung.through && q.jlStung.score === 0 && q.jlThrough?.through && q.jlThrough.score === q.jlThrough.need && q.jlThrough.hits === 0 && q.jlThrough.again === 0 && q.jlTentacle === 1 && q.jlBell?.boings === 1 && q.jlBell.hits === 0 && q.jlBell.up && q.jlBaby?.score === q.jlBaby.need && q.jlBaby.boops === 1)(report), `set pieces: the Gas Giant has its sky jellyfish (no other land does), its bell a little above you; a sting on the way spoils the pass; in under the bell between the tentacles and out again is +30 once; a tentacle stings a little; the bell bounces you off harmlessly; a baby jelly is +5 once (${JSON.stringify(report.setPieces && { jelly: report.setPieces.jelly, balloon: report.setPieces.balloonJelly, belt: report.setPieces.beltJelly, ahead: report.setPieces.jellyAhead, dy: report.setPieces.jellyDy, stung: report.setPieces.jlStung, through: report.setPieces.jlThrough, tentacle: report.setPieces.jlTentacle, bell: report.setPieces.jlBell, baby: report.setPieces.jlBaby })})`],
    [(({ setPieces: q }) => q.wreck && !q.jellyWreck && !q.beltWreck && q.wrGround && q.wrThrough?.through && q.wrThrough.score === q.wrThrough.need && q.wrThrough.hits === 0 && q.wrThrough.again === 0 && q.wrHull?.hits === 1 && q.wrHull.off && q.wrMast === 1 && q.wrOcto?.hits === 1 && q.wrOcto.flush > 0.5 && q.wrCoin?.caught === 1 && q.wrCoin.score === q.wrCoin.need)(report), `set pieces: the Sunken Reef has its shipwreck (no other land does), resting on the seabed under the surface; through the gap between its halves is +30 once; the hull is solid: one knock and you're shoved clear; the mast is solid too, and so is the octopus, which flushes; a coin floating up from the chest is +3 (${JSON.stringify(report.setPieces && { wreck: report.setPieces.wreck, jelly: report.setPieces.jellyWreck, belt: report.setPieces.beltWreck, ground: report.setPieces.wrGround, through: report.setPieces.wrThrough, hull: report.setPieces.wrHull, mast: report.setPieces.wrMast, octo: report.setPieces.wrOcto, coin: report.setPieces.wrCoin })})`],
    [(({ setPieces: q }) => q.saucer && !q.wreckSaucer && !q.beltSaucer && q.scGround && q.scBeam?.beamed && q.scBeam.score === q.scBeam.need && q.scBeam.lift > 0 && q.scBeam.hits === 0 && q.scBeam.again === 0 && q.scHull?.hits === 1 && q.scHull.off && q.scDome === 1 && q.scCow?.score === q.scCow.need && q.scCow.saved === 1 && q.scCow.state === 'fall' && q.scCow.angry && q.scCow.again === 0 && q.scDrift && q.scScout?.n === 3 && q.scScout.mode === 'shot' && q.scScout.score === q.scScout.need && q.scScout.back === 'orbit' && q.scScout.again === 0 && q.scScout.again2 === 'shot')(report), `set pieces: the Alien World has its mothership (no other land does), hanging high over its crop circle and drifting round it; its tractor beam lifts you, and staying in it a moment is +25 once; the hull and the dome are solid: one knock and you're shoved clear; knocking a rising cow out of the beam is +5, once per cow; zapping a scout saucer is +10, once per scout (${JSON.stringify(report.setPieces && { saucer: report.setPieces.saucer, wreck: report.setPieces.wreckSaucer, belt: report.setPieces.beltSaucer, ground: report.setPieces.scGround, beam: report.setPieces.scBeam, hull: report.setPieces.scHull, dome: report.setPieces.scDome, cow: report.setPieces.scCow, drift: report.setPieces.scDrift, scout: report.setPieces.scScout })})`],
    [(({ setPieces: q }) => q.coaster && !q.wreckCoaster && !q.beltCoaster && q.coGround?.low >= q.coGround.need && q.coGround.cols > 10 && q.coLap?.laps === 1 && q.coLap.phases === 'dwell depart lift crest ride brake dwell' && q.coLap.home && q.coLap.vmax > 25 && q.coLap.vtop > 10 && q.coLap.raised && q.coLoop?.score === q.coLoop.need && q.coLoop.buddy === q.coLoop.needBuddy && q.coLoop.again === 0 && q.coLoop.hits === 0 && q.coLoop.hits2 === 0 && q.coTrack?.hits === 1 && q.coTrack.off && q.coCol?.hits === 1 && q.coCol.off && q.coStation?.hits === 1 && q.coStation.off && q.coCart?.hits === 1 && q.coCart.off && q.coParts?.carts === 4 && q.coParts.riders === 8 && q.coParts.queue > 0 && q.coParts.chain > 20)(report), `set pieces: Blockland has its block roller coaster (no other land does), its track well clear of the ground on block towers; its train runs a whole lap by itself (out of the station, up the lift hill, a beat at the top, down the drop fast, over the loop, braking home), its riders' arms up on the drop; through the loop is +20 once, and with the train in it +30 more, once; the track, its towers, the station and the carts are solid: one knock and you're shoved clear (${JSON.stringify(report.setPieces && { coaster: report.setPieces.coaster, wreck: report.setPieces.wreckCoaster, belt: report.setPieces.beltCoaster, ground: report.setPieces.coGround, lap: report.setPieces.coLap, loop: report.setPieces.coLoop, track: report.setPieces.coTrack, col: report.setPieces.coCol, station: report.setPieces.coStation, cart: report.setPieces.coCart, parts: report.setPieces.coParts })})`],
    [(({ setPieces: q }) => q.gondola && !q.wreckGondola && !q.beltGondola && q.gnAir?.clear >= q.gnAir.need && q.gnRun?.ends && q.gnRun.swing > 0.02 && q.gnRun.swing <= q.gnRun.max + 0.01 && q.gnRun.docks > 3 && JSON.stringify(q.gnUnder?.lone) === JSON.stringify(q.gnUnder.need) && q.gnUnder.buddy.every((n) => n === q.gnUnder.needBuddy) && q.gnUnder.again === 0 && q.gnUnder.hits === 0 && q.gnUnder.hits2 === 0 && q.gnShower?.score === q.gnShower.need && q.gnShower.hits === 0 && q.gnShower.again === 0 && q.gnShower.splashes >= 2 && q.gnCable?.hits === 0 && q.gnCable.twangs === 1 && q.gnRock?.hits === 1 && q.gnRock.off && q.gnDeck?.hits === 1 && q.gnDeck.off && q.gnTower?.hits === 1 && q.gnTower.off && q.gnStation?.hits === 1 && q.gnStation.off && q.gnCar?.hits === 1 && q.gnCar.off && q.gnWave && q.gnParts?.spans === 3 && q.gnParts.cars === 6 && q.gnParts.riders === 18 && q.gnParts.cables === 144 && q.gnParts.houses > 8)(report), `set pieces: the Sky Islands have their sky gondola (no other land does), high over the void; its cable cars run the whole way along their spans and back by themselves, swinging a little, the bell ringing as they dock; under each span is +15 once, +30 with a car overhead (the better counts), all three +25 more; through the waterfall +30 once; the cables only twang; the islands, the tower, the stations and the cars are solid: one knock and you're shoved clear; the riders wave when you're close (${JSON.stringify(report.setPieces && { gondola: report.setPieces.gondola, wreck: report.setPieces.wreckGondola, belt: report.setPieces.beltGondola, air: report.setPieces.gnAir, run: report.setPieces.gnRun, under: report.setPieces.gnUnder, shower: report.setPieces.gnShower, cable: report.setPieces.gnCable, rock: report.setPieces.gnRock, deck: report.setPieces.gnDeck, tower: report.setPieces.gnTower, station: report.setPieces.gnStation, car: report.setPieces.gnCar, wave: report.setPieces.gnWave, parts: report.setPieces.gnParts })})`],
    [(({ setPieces: q }) => q.giant && !q.skyGiant && !q.beltGiant && q.giWay?.front >= q.giWay.need[0] - 0.5 && q.giWay.back >= q.giWay.need[1] - 0.5 && q.giWay.chin >= -0.5 && q.giJaw?.min === 0 && q.giJaw.max === q.giJaw.need && q.giJaw.rest && q.giEyes?.lid > 0.5 && q.giEyes.left < -0.05 && q.giEyes.right > 0.05 && q.giMouth?.score === q.giMouth.need && q.giMouth.laughs === 1 && q.giMouth.hits === 0 && q.giYawn?.score === q.giYawn.need && q.giYawn.hits === 0 && q.giYawn.again === 0 && q.giHold?.holds === 1 && q.giHold.min >= q.giHold.need && q.giHold.hits === 0 && q.giHold.after < q.giHold.need && q.giHic?.hics === 1 && q.giHic.gap >= q.giHic.need && q.giHic.hits === 0 && q.giShut?.hits === 1 && q.giShut.mmf && q.giShut.off && q.giWait?.min >= q.giWait.need && q.giWait.hits === 0 && q.giWait.opens === 1 && q.giWait.gap >= q.giWait.need && q.giBeard?.neck === 0 && q.giBeard.nudged && q.giBeard?.score === q.giBeard.need && q.giBeard.splashes === 2 && q.giBeard.hits === 0 && q.giBeard.room >= 20 && q.giPuff?.score === q.giPuff.need && q.giPuff.hits === 0 && q.giBirds >= 2 && q.giBrow?.hits === 1 && q.giBrow.off && q.giNose?.hits === 1 && q.giNose.off && q.giCrown?.hits === 1 && q.giCrown.off && q.giJawSide?.hits === 1 && q.giJawSide.off && q.giParts?.pines >= 30 && q.giParts.birds === 6)(report), `set pieces: the Hollow Peaks have their sleeping giant (no other land does), its way through clear of the hills; its jaw rests open, yawns and shuts round and round; its eyes open as you come and follow you; through its mouth is +30, +40 if you went in on a yawn (the better counts), and it laughs; it holds open while you're in its throat and opens again with a hic; heading in from in front, it waits for you or opens early; shut, drifting in, its lips knock you back; its beard +20 once (a rustle each time, only a nudge from the neck behind it), a snore +10 once; the birds take off; its brow, nose, crown and jaw are solid: one knock and you're shoved clear (${JSON.stringify(report.setPieces && { giant: report.setPieces.giant, sky: report.setPieces.skyGiant, belt: report.setPieces.beltGiant, way: report.setPieces.giWay, jaw: report.setPieces.giJaw, eyes: report.setPieces.giEyes, mouth: report.setPieces.giMouth, yawn: report.setPieces.giYawn, hold: report.setPieces.giHold, wait: report.setPieces.giWait, hic: report.setPieces.giHic, shut: report.setPieces.giShut, beard: report.setPieces.giBeard, puff: report.setPieces.giPuff, birds: report.setPieces.giBirds, brow: report.setPieces.giBrow, nose: report.setPieces.giNose, crown: report.setPieces.giCrown, jawSide: report.setPieces.giJawSide, parts: report.setPieces.giParts })})`],
    [(({ setPieces: q }) => q.geode && !q.peakGeode && !q.beltGeode && Math.abs(q.geCycle?.min - q.geCycle.shut) < 0.01 && Math.abs(q.geCycle.max - q.geCycle.open) < 0.01 && Math.abs(q.geCycle.heart - q.geCycle.up) < 0.1 && q.geCycle.sAtHeart >= q.geCycle.free - 0.01 && q.geCycle.opened >= 2 && q.geThrough?.score === q.geThrough.need && q.geThrough.hits === 0 && q.geThrough.n === 1 && q.geThrough.again === 0 && q.geThrough.n2 === 2 && q.geThrough.hits2 === 0 && q.geHold?.holds === 1 && q.geHold.umin >= 0.999 && q.geHold.hits === 0 && q.geHold.after < 0.01 && q.geWait?.opens === 1 && q.geWait.u >= 0.99 && q.geWait.hits === 0 && q.geSong?.score === q.geSong.need && q.geSong.chimes === 6 && q.geSong.songs === 1 && q.geSong.bloom >= q.geSong.want - 1 && q.geSong.hits === 0 && q.geSong.again === 0 && q.geSong.songs2 === 2 && q.geShell?.hits === 1 && q.geShell.off && q.geHeart?.hits === 1 && q.geHeart.off && q.geSpire?.hits === 1 && q.geSpire.off && q.geParts?.spires === 6 && q.geParts.halves === 2 && q.geFloor <= 0.01)(report), `set pieces: the Crystal Caverns have their singing geode (no other land does); its halves slide apart and shut round and round, its heart rising only once they're well apart; down the canyon between them is +30 once, no knock; it holds open while you're in it and shuts once you've gone; shut, heading straight in, it opens for you; its six spires each ring as you pass, and all six make it bloom wide, +40 once; no rock pokes up through its dais; its shell, its heart and its spires are solid: one knock and you're pushed clear (${JSON.stringify(report.setPieces && { geode: report.setPieces.geode, peak: report.setPieces.peakGeode, belt: report.setPieces.beltGeode, cycle: report.setPieces.geCycle, through: report.setPieces.geThrough, hold: report.setPieces.geHold, wait: report.setPieces.geWait, song: report.setPieces.geSong, shell: report.setPieces.geShell, heart: report.setPieces.geHeart, spire: report.setPieces.geSpire, parts: report.setPieces.geParts, floor: report.setPieces.geFloor })})`],
    [(({ setPieces: q }) => q.clock && !q.caveClock && !q.beltClock && q.ckSite?.x === q.ckSite.mid && q.ckSite.z === q.ckSite.mid && q.ckSite.top <= 0.01 && q.ckSite.low >= -3.01 && q.ckSite.near <= q.ckSite.tall && q.ckCycle?.strikes === 1 && q.ckCycle.hand < 0.02 && q.ckCycle.bellIn >= q.ckCycle.swing * 0.9 && q.ckCycle.bellOut < 0.001 && q.ckCycle.doorMin >= 0.999 && q.ckCycle.shut >= 0.999 && q.ckCycle.out >= 2 && q.ckCycle.last < q.ckCycle.close && q.ckUnder?.score === q.ckUnder.need && q.ckUnder.hits === 0 && q.ckUnder.n === 1 && q.ckUnder.again === 0 && q.ckUnder.n2 === 2 && q.ckUnder.hits2 === 0 && q.ckBell?.off === q.ckBell.ring && q.ckBell.on === q.ckBell.hour - q.ckBell.ring && q.ckBell.again === 0 && q.ckBell.rings === 3 && q.ckBell.hours === 2 && q.ckBell.hits === 0 && q.ckLeg?.hits === 1 && q.ckLeg.off && q.ckFace?.hits === 1 && q.ckFace.off && q.ckBellHit?.hits === 1 && q.ckBellHit.off && q.ckSpire?.hits === 1 && q.ckSpire.off && q.ckParts?.faces === 4 && q.ckParts.figs === 5 && q.ckParts.bells === 5 && q.ckParts.doveLow >= 22)(report), `set pieces: Metropolis has its clock tower (no other land does), astride an avenue crossing whose square is flat and clear, no roof near it too tall to hide it; its minute hand is on 12 as it strikes, its great bell swinging only then, its doors wide open whenever a figurine is out, the parade back in before they shut; under it is +30 once, no knock; through its belfry is +20, and +20 more on the hour, once; its legs, its face, its bell and its spire are solid: one knock and you're pushed clear (${JSON.stringify(report.setPieces && { clock: report.setPieces.clock, cave: report.setPieces.caveClock, belt: report.setPieces.beltClock, site: report.setPieces.ckSite, cycle: report.setPieces.ckCycle, under: report.setPieces.ckUnder, bell: report.setPieces.ckBell, leg: report.setPieces.ckLeg, face: report.setPieces.ckFace, bellHit: report.setPieces.ckBellHit, spire: report.setPieces.ckSpire, parts: report.setPieces.ckParts })})`],
    [(({ setPieces: q }) => q.cafe && !q.metroCafe && q.cfSite?.below > 0 && q.cfSite.ground >= q.cfSite.need && q.cfDonut?.score === q.cfDonut.need && q.cfDonut.n === 1 && q.cfDonut.hits === 0 && q.cfDonut.again === 0 && q.cfDonut.n2 === 2 && q.cfDonut.hits2 === 0 && q.cfRings?.scores.join() === [q.cfRings.need, q.cfRings.need, q.cfRings.need, 0].join() && q.cfRings.got === q.cfRings.most && q.cfRings.hits === 0 && q.cfShip?.top >= q.cfShip.loop - 0.5 && q.cfShip.parkOff < 0.01 && q.cfShip.flameParked === 0 && q.cfShip.flown > 0 && ['cfRock', 'cfWall', 'cfFrost', 'cfPole', 'cfShipHit'].every((k) => q[k]?.hits === 1 && q[k].off) && q.cfBounce?.inside === 0 && q.cfBounce.back > 0 && q.cfParts?.rings === 3 && q.cfParts.rim === 24 && q.cfParts.flames === 2 && q.cfParts.crystals > 0 && q.cfParts.strings > 0 && q.cfMove?.cars === 3 && q.cfMove.moons === 7 && q.cfMove.car > q.cfMove.speed * 0.8 && q.cfMove.car < q.cfMove.speed * 1.2 && Math.abs(q.cfMove.carR - 52.5) < 0.01 && q.cfMove.moon > 3 && ['cfCar', 'cfMoon'].every((k) => q[k]?.hits === 1 && q[k].off) && q.cfMini?.score === q.cfMini.need && q.cfMini.hits === 0 && q.cfMini.again === 0 && q.cfMini.hits2 === 0)(report), `set pieces: the Meteor Belt has Cosmo's Comet Café (Metropolis doesn't), on an asteroid well under you; through its donut is +30 once, a chime again, no knock; through its rising steam rings is +10 each, three at most; its rocket sits on its pad with its flame out, flies its loop and lands back on the pad; its cars drive round the rim and its moonlets orbit, through a little donut moonlet is +5 once with no knock; the rock, the diner, the donut, the pole, the rocket, a car and a moonlet are solid: one knock and you're pushed clear; a rock thrown at it bounces off (${JSON.stringify(report.setPieces && { cafe: report.setPieces.cafe, metro: report.setPieces.metroCafe, site: report.setPieces.cfSite, donut: report.setPieces.cfDonut, rings: report.setPieces.cfRings, ship: report.setPieces.cfShip, rock: report.setPieces.cfRock, wall: report.setPieces.cfWall, frost: report.setPieces.cfFrost, pole: report.setPieces.cfPole, shipHit: report.setPieces.cfShipHit, bounce: report.setPieces.cfBounce, parts: report.setPieces.cfParts, move: report.setPieces.cfMove, mini: report.setPieces.cfMini, car: report.setPieces.cfCar, moon: report.setPieces.cfMoon })})`],
    [(({ setPieces: q }) => q.bowl && !q.beltBowl && !q.bowlWait && Math.abs(q.bwSite?.off - 600) < 1 && Math.abs(q.bwSite.dy + 70) < 1 && q.bwSite.faces > 0.999 && q.bwSite.ground >= q.bwSite.need && q.bwSite.you > q.bwSite.rock + 100 && q.bwSite.moonGap > q.bwSite.rock + 40 && q.bwBreak?.cheers === 1 && q.bwBreak.launches === 3 && q.bwBreak.wave && q.bwBreak.frac === 0.4 && q.bwBreak.moons === 2 && Math.abs(q.bwBreak.fill - q.bwBreak.full * 0.4) < 0.01 && q.bwBreak.flying === 0 && q.bwAfter?.same && !q.bwAfter.globe && q.bwBuzz?.score === q.bwBuzz.need && q.bwBuzz.n === 1 && q.bwBuzz.hits === 0 && q.bwBuzz.again === 0 && q.bwBuzz.n2 === 2 && q.bwBuzz.high === 2 && q.bwBuzz.cheer && q.bwBuzz.lift < 0.05 && q.bwUnder?.score === q.bwUnder.need && q.bwUnder.n === 1 && q.bwUnder.hits === 0 && q.bwUnder.again === 0 && q.bwUnder.n2 === 2 && q.bwUnder.hits2 === 0 && ['bwRock', 'bwFront', 'bwBack', 'bwLeg', 'bwTower', 'bwBlimp', 'bwTrophy'].every((k) => q[k]?.hits === 1 && q[k].off) && q.bwMove?.blimp > q.bwMove.speed * 0.8 && q.bwMove.blimp < q.bwMove.speed * 1.2 && Math.abs(q.bwMove.loop - 62) < 0.01 && q.bwMove.trophy > 0.2 && q.bwParts?.fans > 400 && q.bwParts.sections === 12 && q.bwParts.towers === 4 && q.bwParts.mortars === 8 && q.bwParts.dots === 3)(report), `set pieces: Grumbleglobe has the Grumble Bowl (the Meteor Belt doesn't); it waits for the planet, then sits 600 m off its side, 70 m under its middle, its open end facing it, clear of its moons; a gadget breaking sets the crowd cheering (a wave, three fireworks) and its scoreboard follows the planet's bar and moons; it stays once the planet's gone; buzzing the crowd low is +20 once (a cheer again, none from high up; the fans right under you don't jump up through you), under the scoreboard +30 once, no knock; the rock, the stands, a board leg, a tower, the blimp and the trophy are solid: one knock and you're pushed clear; its blimp goes round and its trophy turns (${JSON.stringify(report.setPieces && { bowl: report.setPieces.bowl, belt: report.setPieces.beltBowl, wait: report.setPieces.bowlWait, site: report.setPieces.bwSite, brk: report.setPieces.bwBreak, after: report.setPieces.bwAfter, buzz: report.setPieces.bwBuzz, under: report.setPieces.bwUnder, rock: report.setPieces.bwRock, front: report.setPieces.bwFront, back: report.setPieces.bwBack, leg: report.setPieces.bwLeg, tower: report.setPieces.bwTower, blimp: report.setPieces.bwBlimp, trophy: report.setPieces.bwTrophy, move: report.setPieces.bwMove, parts: report.setPieces.bwParts })})`],
    [(({ setPieces: q }) => q.carousel && !q.beltCarousel && q.carLater?.none && q.carLater.wait && q.carSite?.you >= 400 && q.carSite.gap <= 0 && q.carSite.sunk <= 0 && q.carSite.sea > 2 && q.carSite.props === 0 && q.carLane > 3.4 && q.carUnder?.score === q.carUnder.need && q.carUnder.n === 1 && q.carUnder.hits === 0 && q.carUnder.toot && q.carUnder.again === 0 && q.carUnder.n2 === 2 && q.carUnder.hits2 === 0 && q.carUnder.back === 2 && q.carRing?.score === q.carRing.need && q.carRing.n === 1 && q.carRing.off && q.carRing.hits === 0 && q.carRing.gone === 1 && q.carRing.back && q.carRing.again === 0 && q.carRing.n2 === 2 && q.carRing.hits2 === 0 && ['carPlinth', 'carCore', 'carTop', 'carLamp', 'carPost'].every((k) => q[k]?.hits === 1 && q[k].off) && ['carCanopy', 'carPole', 'carRider'].every((k) => q[k]?.hits === 0 && q[k].boing === 1 && q[k].off) && Math.abs(q.carMove?.turn - q.carMove.need) < 0.02 && q.carMove.bob > 5 && q.carMove.notes > 0 && q.carParts?.riders === 26 && q.carParts.lamps === 10 && q.carParts.pipes === 9)(report), `set pieces: Planet Pebble has the Pebble Carousel (the Meteor Belt doesn't); not the moment you arrive, then out ahead on dry ground, its plinth on the meadow all round with nothing standing under it; under its canopy, in one side and out the other, is +30 once (a toot again, nothing for in and back out), through the brass ring +20 once (gone a while, then back); the plinth, column, canopy top, a lamp post and the ring's post are solid: one knock and you're pushed clear; under the canopy a pole, a rider or the ceiling is a soft boing, no knock; it turns, its riders bob and its organ plays (${JSON.stringify(report.setPieces && { carousel: report.setPieces.carousel, belt: report.setPieces.beltCarousel, later: report.setPieces.carLater, site: report.setPieces.carSite, lane: report.setPieces.carLane, under: report.setPieces.carUnder, ring: report.setPieces.carRing, plinth: report.setPieces.carPlinth, core: report.setPieces.carCore, canopy: report.setPieces.carCanopy, top: report.setPieces.carTop, pole: report.setPieces.carPole, rider: report.setPieces.carRider, lamp: report.setPieces.carLamp, post: report.setPieces.carPost, move: report.setPieces.carMove, parts: report.setPieces.carParts })})`],
    [(({ setPieces: q }) => q.spinkeeper && !q.beltSpinkeeper && q.spkLater?.none && q.spkLater.wait && q.spkSite?.you >= 400 && q.spkSite.gap <= 0 && q.spkSite.sunk <= 0 && q.spkSite.sea > 2 && q.spkSite.props === 0 && q.spkSpot?.score === q.spkSpot.need && q.spkSpot.n === 1 && q.spkSpot.hits === 0 && q.spkSpot.threads === 0 && q.spkSpot.again === 0 && q.spkSpot.n2 === 2 && q.spkSpot.side === 2 && q.spkThread?.score === q.spkThread.need && q.spkThread.n === 1 && q.spkThread.hits === 0 && q.spkThread.spots === 2 && q.spkThread.again === 0 && ['spkPedestal', 'spkYoke', 'spkRing', 'spkInner', 'spkPin', 'spkLamp'].every((k) => q[k]?.hits === 1 && q[k].off) && ['spkPlanet', 'spkSoft'].every((k) => q[k]?.hits === 0 && q[k].boing === 1 && q[k].off) && q.spkWaits?.inside === 'hold' && q.spkWaits.later === 'up' && ['spin', 'ease', 'hold', 'up'].every((k) => q.spkMove?.phases.includes(k)) && q.spkMove.lined?.face < 0.02 && q.spkMove.lined.rings.every((v) => v < 0.02) && q.spkMove.aligned >= 1 && q.spkMove.gears > 1 && q.spkMove.ticks > 0 && q.spkParts?.planets === 6 && q.spkParts.gears === 6 && q.spkParts.lamps === 8 && q.spkParts.rings === 3)(report), `set pieces: Ringworld has the Spinkeeper (the Meteor Belt doesn't); not the moment you arrive, then out ahead on dry ground, its pedestal on the meadow all round with nothing standing under it; lined up, through its open middle is +40 once (no more for again, nothing through a gap off the middle), and through the middle while it tumbles, touching nothing, +25 once; the pedestal, yoke, a ring, a pin and a lamp post are solid: one knock and you're pushed clear; a little planet and a ring just spinning up are a soft boing; it waits to spin up while you're inside it; let go, it tumbles, lines up facing you, holds and spins up again, its gears turning and ticking (${JSON.stringify(report.setPieces && { spinkeeper: report.setPieces.spinkeeper, belt: report.setPieces.beltSpinkeeper, later: report.setPieces.spkLater, site: report.setPieces.spkSite, spot: report.setPieces.spkSpot, thread: report.setPieces.spkThread, pedestal: report.setPieces.spkPedestal, yoke: report.setPieces.spkYoke, ring: report.setPieces.spkRing, inner: report.setPieces.spkInner, pin: report.setPieces.spkPin, lamp: report.setPieces.spkLamp, planet: report.setPieces.spkPlanet, soft: report.setPieces.spkSoft, waits: report.setPieces.spkWaits, move: report.setPieces.spkMove, parts: report.setPieces.spkParts })})`],
    [(({ hollowTemple: q }) => q.zones === 'Haunted Hollow:lanternTree,Lost Temple:temple' && !q.meadow && q.tree && q.treeSunk >= 0 && q.treeMoves?.swing && q.treeMoves.orbit && q.hollow?.threaded && q.hollow.score === 30 && q.hollow.hits === 0 && q.hollowAgain === 0 && q.trunk?.hits === 1 && q.trunk.clear && q.boop?.score === 10 && q.boop.spin && q.boop.hits === 0)(report), `Haunted Hollow: the Lantern Tree stands on the ground ahead, its lanterns swing and ghosts circle; through the hollow +30 once, the trunk knocks you clear, buzzing a ghost +10 and a spin (${JSON.stringify(report.hollowTemple && { zones: report.hollowTemple.zones, meadow: report.hollowTemple.meadow, sunk: report.hollowTemple.treeSunk, moves: report.hollowTemple.treeMoves, hollow: report.hollowTemple.hollow, again: report.hollowTemple.hollowAgain, trunk: report.hollowTemple.trunk, boop: report.hollowTemple.boop })})`],
    [(({ hollowTemple: q }) => q.temple && q.templeSunk >= 0 && q.roll?.started && q.roll.glow && q.roll.sank && q.roll.back && q.roll.hits === 0 && Math.abs(q.roll.topY - 7) < 0.5 && q.roll.drop > 25 && q.roll.far >= q.roll.need && q.roll.outwards && q.shrine?.threaded && q.shrine.score === 30 && q.shrine.hits === 0 && q.shrineAgain === 0 && q.wall?.hits === 1 && q.wall.clear && q.stone?.hits === 1 && q.stone.clear && q.stone.score === 0 && q.dodge?.score === 15 && q.dodge.hits === 0 && q.dodge.again === 15)(report), `Lost Temple: a stone rolls out of the shrine (its eyes light up), down the stairs, along the causeway and into the pit; through the shrine +30 once; the temple and the stones knock you clear; a close clean pass +15 once (${JSON.stringify(report.hollowTemple && { temple: report.hollowTemple.temple, sunk: report.hollowTemple.templeSunk, roll: report.hollowTemple.roll, shrine: report.hollowTemple.shrine, again: report.hollowTemple.shrineAgain, wall: report.hollowTemple.wall, stone: report.hollowTemple.stone, dodge: report.hollowTemple.dodge })})`],
    [(({ setPieces: q }) => q.gumball && !q.trestleGumball && !q.beltGumball && q.gumballGrounded && q.gumRoll?.out && q.gumRoll.moved > 1 && Math.abs(q.gumRoll.onGround) < 0.5 && q.gumShot?.popped && q.gumShot.score >= 10 && q.gumShot.score < 20 && q.gumRam?.popped && q.gumRam.score === 0 && q.gumRam.hits === 0 && q.gumBase?.hits === 1 && q.gumBase.off)(report), `set pieces: the Candy Kingdom has its gumball machine (no other land does), sunk into the ground; its crank turns out a gumball that rolls away along the ground; shooting one pops it for +10, flying into one is a harmless splat; the machine is solid: one knock and you're shoved clear (${JSON.stringify(report.setPieces && { gumball: report.setPieces.gumball, trestle: report.setPieces.trestleGumball, belt: report.setPieces.beltGumball, grounded: report.setPieces.gumballGrounded, roll: report.setPieces.gumRoll, shot: report.setPieces.gumShot, ram: report.setPieces.gumRam, base: report.setPieces.gumBase })})`],
    [(({ setPieces: q }) => q.trestle && !q.millTrestle && !q.beltTrestle && q.trestleGrounded && q.under?.under && q.under.room > 2.5 && q.under.score >= 25 && q.under.score < 50 && q.under.hits === 0 && q.race?.raced && q.race.score >= 25 && q.race.score < 50 && q.race.hits === 0 && q.deck?.hits === 1 && q.deck.off)(report), `set pieces: Canyon Country has its railway trestle over a gorge (no other land does), its legs in the ground; flying under the deck between two legs is +25 once with no bump, so is racing close past the engine; the deck is solid: one knock and you're shoved clear (${JSON.stringify(report.setPieces && { trestle: report.setPieces.trestle, mill: report.setPieces.millTrestle, belt: report.setPieces.beltTrestle, grounded: report.setPieces.trestleGrounded, under: report.setPieces.under, race: report.setPieces.race, deck: report.setPieces.deck })})`],
    [(({ setPieces: q }) => q.mill && !q.shroomMill && !q.beltMill && q.millGrounded && q.sails?.threaded && q.sails.score >= 25 && q.sails.score < 50 && q.sails.hits === 0 && q.sail?.hits === 1 && q.sail.off)(report), `set pieces: the Autumn Woods has its great windmill (no other land does), sunk into the ground; slipping between its turning sails is +25 once with no bump, a sail is solid: one knock and you're shoved clear (${JSON.stringify(report.setPieces && { mill: report.setPieces.mill, shroom: report.setPieces.shroomMill, belt: report.setPieces.beltMill, grounded: report.setPieces.millGrounded, sails: report.setPieces.sails, sail: report.setPieces.sail })})`],
    [(({ setPieces: q }) => q.shrooms >= 1 && q.tropicShrooms === 0 && q.beltShrooms === 0 && q.boing?.lifted && q.boing.score >= 15 && q.boing.score < 30 && q.boing.again === q.boing.score && q.boing.rise > 10 && q.boing.nose > 0.1 && q.boing.hits === 0)(report), `set pieces: the Mushroom Forest has giant bounce mushrooms (no other land does); touching a cap boings you up with the nose lifted, +15 once per mushroom, and never hurts (${JSON.stringify(report.setPieces && { shrooms: report.setPieces.shrooms, tropic: report.setPieces.tropicShrooms, belt: report.setPieces.beltShrooms, boing: report.setPieces.boing })})`],
    [(({ setPieces: q }) => q.whales >= 1 && q.frozenWhales === 0 && q.beltWhales === 0 && q.pass?.passed && q.pass.splashed && q.pass.gone && q.pass.score >= 25 && q.pass.score < 50 && q.pass.hits === 0 && q.ram?.hits === 1 && q.ram.off)(report), `set pieces: the Tropical Archipelago has breaching whales (no other land does); skimming past one in the air is +25 once, it splashes back down and goes; flying into one is one knock per jump and you're shoved clear (${JSON.stringify(report.setPieces && { whales: report.setPieces.whales, frozen: report.setPieces.frozenWhales, belt: report.setPieces.beltWhales, pass: report.setPieces.pass, ram: report.setPieces.ram, why: report.setPieces.whaleWhy })})`],
    [(({ setPieces: q }) => q.arches >= 1 && q.moonArches === 0 && q.beltArches === 0 && q.thread?.threaded && !q.thread.heart && q.thread.score >= 30 && q.thread.score < 60 && q.thread.hits === 0 && q.heart?.threaded && q.heart.heart && q.heart.score >= 75 && q.heart.score < 105 && q.heart.hits === 0 && q.leg?.hits === 1 && q.leg.off)(report), `set pieces: Frozen Peaks has ice arches (no other land does); threading one is +30 once with no bump, through its frost heart +75 instead, a leg is solid: one knock and you're shoved off (${JSON.stringify(report.setPieces && { arches: report.setPieces.arches, moon: report.setPieces.moonArches, belt: report.setPieces.beltArches, thread: report.setPieces.thread, heart: report.setPieces.heart, leg: report.setPieces.leg })})`],
    [(({ setPieces: q }) => q.castle && !q.volcanoCastle && !q.beltCastle && q.gate?.welcomed && q.gate.score >= 50 && q.gate.hits === 0 && q.tower?.hits.length === 1 && q.tower.out)(report), `set pieces: Princess Kingdom has its castle (no other land does); flying in through the gate is +50 with no bump, a tower is solid: one knock and you're pushed clear (${JSON.stringify(report.setPieces && { castle: report.setPieces.castle, gate: report.setPieces.gate, tower: report.setPieces.tower })})`],
    [(({ setPieces: q }) => q.states.join() === 'idle,rumble,blast,idle' && q.hits.length === 1 && q.nearHits === 0 && q.nearScore >= 15)(report), `set pieces: a fire geyser rumbles, blows, scorches once inside the pillar, and a near miss beside it gives +15 (${JSON.stringify(report.setPieces && { states: report.setPieces.states, hits: report.setPieces.hits, nearHits: report.setPieces.nearHits, nearScore: report.setPieces.nearScore })})`],
    [(({ landEnemies: { charger: c, consts: k } }) => c.states[0] === 'wind' && c.states.includes('dash') && c.windT >= k.wind - 0.05 && c.topSpeed >= k.speed - 1 && c.topSpeed <= k.speed * 1.05)(report), `land enemies: a Comet Charger winds up first, then charges at its full speed (${JSON.stringify(report.landEnemies?.charger)})`],
    [browserDesktop.count === 2 && browserDesktop.shown === 0, 'desktop: in a browser (no bridge) the Quit and Fullscreen buttons stay hidden'],
    [desk.titleShown && desk.titleCalls === 'fs,quit' && desk.blurred, 'desktop: with the bridge, the title card shows Fullscreen and Quit, and they call it'],
    [desk.pauseShown && desk.pauseCalls === 'fs,quit,quit', 'desktop: with the bridge, the pause card has Quit too'],
    [cloud.boot?.on && cloud.boot.took && cloud.boot.coins === '77' && cloud.boot.onlyHere === null && cloud.boot.evil === null && cloud.boot.mark === 2000,
      `steam cloud: a newer cloud save replaces the local one at boot, before the game reads it (${JSON.stringify(cloud.boot)})`],
    [cloud.ok && !cloud.again && cloud.v === 1 && cloud.newer && cloud.coins === '80' && cloud.now === true && cloud.noMark && cloud.allLanded && cloud.mark,
      `steam cloud: a change is sent once as a newer snapshot of the landed entries (${JSON.stringify(cloud)})`],
    [home.paused.paused && home.paused.pause && home.btnShown, 'main menu: Escape pauses and the pause card shows MAIN MENU'],
    [!home.title.started && home.title.title && !home.title.pause && home.title.score === 0, 'main menu: MAIN MENU on the pause card goes back to the title card, the run gone'],
    [home.flying.started && !home.flying.paused && !home.flying.title, 'main menu: TAKE OFF from the title card flies again'],
    [home.over.over && home.overBtn && !home.overTitle.started && home.overTitle.title && !home.overTitle.gameover && !home.overTitle.over, 'main menu: Game Over has MAIN MENU too, and it goes back to the title card'],
    [home.touchShown && home.touchPaused.paused && home.touchPaused.pause, 'main menu: on a touchscreen the ⏸ button opens the pause card'],
    [shop.title[0] === '🛩️ HANGAR · 🪙 5' && shop.title[1] === '📜 LORE · 1/38' && shop.overButtons === 6, `hangar: the title card shows HANGAR with the coin wallet and LORE with notes read, and Game Over has both (and TROPHIES, POSTCARDS and BOSS BOOK) (${JSON.stringify({ title: shop.title, over: shop.overButtons })})`],
    [shop.before.open && shop.before.rows.pup.text === 'FLYING' && shop.before.rows.dart.text === 'BUY' && !shop.before.rows.dart.off && shop.before.rows.hornet.text === 'NEED 7 MORE' && shop.before.rows.hornet.off, `hangar: Sky Pup flying, Dart (3) for sale, Twin Hornet (12) out of reach with 5 coins (${JSON.stringify(shop.before)})`],
    [shop.after.wallet === 2 && shop.after.kind === 'dart' && Math.abs(shop.after.speed - 44 * 1.08) < 0.01 && shop.after.hull === 90 && Math.abs(shop.after.regen - 1.15) < 1e-9 && shop.after.rows.dart.text === 'FLYING' && shop.after.rows.pup.text === 'FLY THIS' && shop.after.sub.startsWith('🪙 2 coins'), `hangar: buying the Dart takes 3 coins and flies it at once (+8% speed, 90 hull, boost refills 15% faster) (${JSON.stringify(shop.after)})`],
    [!shop.enterStarted && shop.closed && shop.titleAfter[0] === '🛩️ HANGAR · 🪙 2', `hangar: Enter in a panel doesn't take off, Escape closes it, the title button shows the new wallet (${JSON.stringify({ enter: shop.enterStarted, closed: shop.closed, title: shop.titleAfter })})`],
    [shop.paint.fresh.factory.on && !shop.paint.fresh.factory.off && shop.paint.fresh.paper.off && shop.paint.fresh.paper.text.includes('Lv 2') && Object.keys(shop.paint.fresh).length === 13 && Object.values(shop.paint.fresh).filter((t) => t.off).length === 12 && shop.paint.fresh.rainbow?.text.includes('Story') && shop.paint.freshCoat.name === 'Dart' && shop.paint.freshCoat.head.includes('1/13') && !shop.paint.lockedPick, `paint shop: a fresh save shows 13 liveries, Factory Paint on (the Dart's own paint), 11 locked by rank and Rainbow Restorer by the story; a locked one can't be picked (${JSON.stringify({ fresh: shop.paint.fresh.paper, coat: shop.paint.freshCoat, lockedPick: shop.paint.lockedPick })})`],
    [Object.values(shop.paint.five).filter((t) => !t.off).length === 5 && shop.paint.five.storm && !shop.paint.five.storm.off && shop.paint.five.sorbet.off === false && shop.paint.five.cola.off && shop.paint.storm.name === 'Storm Chaser' && !shop.paint.storm.glow && shop.paint.storm.tiles.storm.on && !shop.paint.storm.tiles.factory.on && shop.paint.storm.head.includes('5/13') && shop.paint.storm.caption.startsWith('Storm Chaser'), `paint shop: a career best of Level 5 unlocks five liveries; Storm Chaser paints the plane at once, no glow (${JSON.stringify(shop.paint.storm)})`],
    [shop.paint.phoenix.name === 'Phoenix' && shop.paint.phoenix.glow && shop.paint.paper.name === 'Paper Plane' && !shop.paint.paper.glow, `paint shop: Phoenix's trim glows, and Paper Plane after it leaves no glow (${JSON.stringify({ phoenix: shop.paint.phoenix, paper: shop.paint.paper })})`],
    [shop.reloaded.livery === 'paper' && shop.reloaded.skin === 'Paper Plane' && shop.flight.skin === 'Paper Plane' && shop.newPaint, `paint shop: the livery survives a reload and a fresh run, and a career-best promotion announces new paint (${JSON.stringify({ livery: shop.reloaded.livery, skin: shop.reloaded.skin, flight: shop.flight.skin, newPaint: shop.newPaint })})`],
    [shop.decal.empty.tiles === 0 && shop.decal.empty.refused && shop.decal.empty.caption.startsWith('Beat a boss') && shop.decal.tiles === 'none,kingDrone,gooseQueen' && shop.decal.head.includes('2/')
      && shop.decal.picked.id === 'gooseQueen' && shop.decal.picked.on === 'gooseQueen' && shop.decal.picked.saved === 'gooseQueen' && shop.decal.picked.onPlane === '🪿,🪿'
      && shop.decal.swapped.kind === 'pup' && shop.decal.swapped.onPlane === '🪿,🪿' && shop.decal.cleared.onPlane === '' && !shop.decal.cleared.icon && shop.decal.cleared.on === 'none',
      `boss decals: earned badges only, a pick puts it on both wings, it moves to another plane, and NONE clears it (${JSON.stringify(shop.decal)})`],
    [shop.reloaded.selected === 'dart' && shop.reloaded.kind === 'dart' && shop.reloaded.wallet === 2 && shop.reloaded.owned === 'dart,pup' && Math.abs(shop.reloaded.speed - 44 * 1.08) < 0.01, `hangar: the bought plane, the pick and the wallet survive a reload (${JSON.stringify(shop.reloaded)})`],
    [shop.lore.open && shop.lore.n === 38 && shop.lore.sub.startsWith('1/38') && shop.lore.dent.includes('The First Landing') && shop.lore.locked === 37 && shop.lore.last.includes('Sealed') && shop.loreClosed, `lore shelf: 38 rows, the read note in full, "???" for the rest, the last page sealed, Back closes it (${JSON.stringify(shop.lore)})`],
    [shop.flight.started && shop.flight.kind === 'dart' && shop.flight.inScene && shop.flight.finite && !shop.flight.dead, `hangar: the picked plane takes off and flies (${JSON.stringify(shop.flight)})`],
    [(({ pass: d }) => d.land === d.today && d.best === 'Not flown yet today' && d.streak === '🔥 1 day in a row' && /^New flight in \d+h \d\dm$/.test(d.next) && d.distinct >= 25 && d.repeats === 0 && !d.siege && !d.kept.includes('not-a-date'))(daily), `daily flight: the boarding pass names today's land, not flown yet, yesterday's streak and the countdown; lands don't repeat day to day and never open on Grumbleglobe (${JSON.stringify(daily.pass)})`],
    [(({ first: f, pass: p }) => f.on && f.started && f.zone === f.land && f.badge && f.badge.startsWith('📅 DAILY') && f.types.startsWith('hoop,') && f.steps.finite && !f.steps.dead)(daily), `daily flight: DAILY FLIGHT takes off in today's land with the HUD pill, opens on a hoop, and flies (${JSON.stringify(daily.first)})`],
    [(({ first: a, second: b }) => b.on && a.seed === b.seed && a.zone === b.zone && a.types === b.types && a.gap === b.gap && a.deck === b.deck && a.heading === b.heading && a.near && b.near)(daily), `daily flight: trying again gives the same landscape, objective order and boss pacing (${JSON.stringify({ a: daily.first, b: daily.second })})`],
    [(({ over1: o }) => o.saved?.best === 777 && o.saved.runs === 1 && o.best.startsWith("Today's best: 777") && o.again === "FLY TODAY'S AGAIN" && o.mode.includes('FREE FLIGHT') && o.cont && o.lines.includes('Daily Flight') && o.streak === 2)(daily), `daily flight: Game Over keeps today's best, no Continue, FLY TODAY'S AGAIN and FREE FLIGHT, a 2-day streak (${JSON.stringify(daily.over1)})`],
    [(({ over2: o, free: f }) => o.saved?.best === 900 && o.saved.runs === 2 && o.best === '🏆 New best today!' && !f.on && f.zone === 0 && !f.over && f.badge && f.seed !== daily.first.seed)(daily), `daily flight: a better second try is a new best today; FREE FLIGHT leaves the daily run for zone 1 (${JSON.stringify({ over: daily.over2, free: daily.free })})`],
    [mut.fresh.n === 8 && mut.fresh.titleChips === 0 && mut.fresh.buttons >= 2 && !mut.fresh.open && mut.fresh.on === '' && mut.fresh.total.startsWith('None picked') && mut.picked.open && mut.picked.on === 'gale,night' && mut.picked.pressed === 2 && mut.picked.total.includes('+40% points') && mut.picked.saved === '["gale","night"]' && mut.keyed.on === 'gale,swarm,night' && !mut.keyed.started && !mut.closed.open && !mut.closed.started && mut.closed.label.includes('+65%'), `mutators: a 🎲 MUTATORS menu button (not chips on the card) opens a panel whose chips toggle by click or Enter without taking off, add up the bonus and are saved; Escape closes it and the button shows the bonus (${JSON.stringify({ fresh: mut.fresh, picked: mut.picked, keyed: mut.keyed, closed: mut.closed })})`],
    [(({ flight: f }) => f.active === 'gale,night,swarm' && f.bonus === 0.65 && f.badge && f.badge.includes('+65%') && f.gale >= 10 && f.most >= 16 && f.most - f.least >= 4 && f.swung >= 0.6 && f.streaks && f.galeY === 0 && f.night > 0.9 && f.sunI < 0.9 && f.darker && f.finite)(mut), `mutators: a free flight flies with the picks and the HUD pill; Gale pushes at 10+ m/s, gusts, swings round by 0.6+ rad within 15 s and shows streaks; Night Flight darkens the sky and light (${JSON.stringify(mut.flight)})`],
    [mut.broke.owned === 0 && mut.broke.locked === 8 && mut.broke.tag.includes('NEED 2 MORE') && mut.wallet.wallet === 4 && mut.wallet.hangarBtn.includes('🪙 4') && mut.wallet.owned === 'gale,night,swarm' && mut.wallet.locked === 5, `mutators: each is bought once with hangar coins (locked with an empty wallet; 10 coins buy Gale, Night Flight and Swarm Season at 2 each, and the Hangar's wallet drops to 4) (${JSON.stringify({ broke: mut.broke, wallet: mut.wallet })})`],
    [(({ more: m }) => m && m.lives === 1 && m.speedUp === 1.25 && m.bossIn <= 3 && m.boost === false && m.hurt === 1.5 && m.shot === 2 && m.bonus === 1.5)(mut.flight), `mutators: One Life leaves one plane, Overdrive cruises 25% faster, Boss Fever brings the boss within 3 objectives, Empty Tank has no boost, Glass Cannon takes 1.5x damage and shoots 2x (${JSON.stringify(mut.flight.more)})`],
    [(({ dev: d }) => d && d.n === 8 && d.label.includes('Night Flight: off') && d.after.includes('Night Flight: ON') && d.on && d.swarm && d.free)(mut.flight), `mutators: the developer menu lists all 8, shows each on or off in this flight and switches it at once, unlocking a locked one for free (${JSON.stringify(mut.flight.dev)})`],
    [(({ flight: f }) => f.spawned && f.gap <= 3 && f.lit && f.score === 165 && f.line.includes('🎲') && f.line.includes('+65% points') && f.over === 3 && f.overBtn?.includes('+65%'))(mut), `mutators: Swarm Season halves the spawn gap, Night Flight lights enemies, points earned get +65%, and Game Over names them and keeps the picks for the next flight (${JSON.stringify(mut.flight)})`],
    [(({ daily: d }) => d.on && d.active === 0 && d.badge && d.gale === 0 && d.night < 0.05 && !d.lit)(mut), `mutators: a Daily Flight flies without them (no pill, no wind, the night lifts, enemies unlit) (${JSON.stringify(mut.daily)})`],
    [(({ locked: l }) => l.book === '📖 BOSS BOOK · 0/29' && l.sprint && l.marathon && l.sub.includes('beat 10 different bosses') && l.sub.includes('0/10') && l.best === '' && !l.flew)(rush), `boss book: on a fresh save the book is empty and Boss Rush is locked (both buttons disabled, the row says beat 10 bosses), and a rush can't be started (${JSON.stringify(rush.locked)})`],
    [(({ locked: l, book: b }) => l.page && l.book1 === '📖 BOSS BOOK · 1/29' && !l.rushPage && b.open && b.rows === b.total + 1 && b.locked === b.total && b.globe && b.droneName && b.gooseHidden && b.sub.startsWith('1/29 bosses beaten') && b.closed)(rush), `boss book: beating a boss in a normal flight fills its page (name, description, lore), the others (Grumbleglobe's too) stay ??? with no name, and a rush never adds a page (${JSON.stringify({ locked: rush.locked, book: rush.book })})`],
    [(({ title: t }) => t.inBook && t.ok && t.varied && t.all && t.mine && !t.sprint && t.marathon && t.marathonText === 'MARATHON · 🔒 15' && t.best === 'Best: Sprint — · Marathon —' && t.pay === 'Bronze bounty: Sprint 🪙 1 for a first clear · beat 5 more bosses for Silver' && t.book === '📖 BOSS BOOK · 10/29')(rush), `boss rush: its buttons live in the Boss Book, not on the title card; 10 bosses beaten open SPRINT (Marathon waits for 15) and the rush flies only those; a sprint is 10 bosses, the openers first, a sea boss and 3+ land bosses, shuffled per run; a marathon is every boss beaten once (${JSON.stringify(rush.title)})`],
    [(({ flight: f }) => f.start.on && f.start.total === 10 && f.start.badge === '💀 Boss 1/10 · 0:00' && !f.start.current && f.first === 'kingDrone' && f.wait1 <= 6 && f.clock1 > 2 && f.regulars <= 0 && !f.relax)(rush), `boss rush: SPRINT starts a 10-boss rush with the HUD pill, King Drone comes first within the breather, the clock runs in the fight, no regular enemies arrive and Relax Mode stays off (${JSON.stringify(rush.flight)})`],
    [(({ flight: f }) => f.killed1 && /Boss 1\/10 down in \d:\d\d/.test(f.banner) && f.banner.includes('Next: The Goose Queen') && f.phase === 'breather' && f.index === 1 && f.frozen && f.second === 'gooseQueen' && f.wait2 <= 8)(rush), `boss rush: a boss down shows its split and the next boss on the banner, the clock stops in the breather, and the Goose Queen comes next (${JSON.stringify(rush.flight)})`],
    [(({ flight: f }) => f.killed2 && f.third === 'sunBeetle' && f.lands.includes(f.land3) && f.killed3 && f.fourth === 'carrier' && f.sea4 && /^💀 Boss 4\/10 · \d:\d\d$/.test(f.badge) && f.objectivesLeft === 3)(rush), `boss rush: a land boss is fought in its own land and the carrier on open sea, and the pill counts the bosses (${JSON.stringify(rush.flight)})`],
    [(({ lost: l }) => l.over && l.h1 === 'Game Over' && l.lines.includes('Boss Rush Sprint: reached boss 4/10') && l.best === 'No Sprint cleared yet' && l.again === 'RUSH AGAIN' && l.mode === '🛫 FREE FLIGHT' && l.cont && l.saved?.sprint?.runs === 1 && !l.saved.sprint.best)(rush), `boss rush: out of lives the Game Over card says how far you got, offers RUSH AGAIN and FREE FLIGHT, no Continue, and saves no time (${JSON.stringify(rush.lost)})`],
    [(({ win: w, won: c, free: f }) => w.got === 'kingDrone' && w.won && c.over && c.h1 === 'Boss Rush Clear!' && c.lines.includes('all 1 bosses in') && c.lines.includes('🪙 +1 coin (Bronze bounty)') && c.saved?.sprint?.paid?.join() === 'Bronze' && f.pay === 'Bronze bounty: claimed · beat 5 more bosses for Silver' && w.pay === 1 && w.saved === '1' && c.best.startsWith('🏆 New best Sprint time:') && c.saved?.sprint?.best > 0 && c.saved.sprint.runs === 2 && !f.on && !f.over && f.zone === 0 && f.badge && /^Best: Sprint \d:\d\d · Marathon —$/.test(f.best))(rush), `boss rush: clearing it shows BOSS RUSH CLEAR with a new best time and pays the Bronze bounty (1 coin, once) into the hangar, saved for its length and shown on the title card, and FREE FLIGHT leaves the rush (${JSON.stringify({ win: rush.win, won: rush.won, free: rush.free })})`],
    [(({ map: m }) => m.open && m.n === 8 && m.first && m.second && m.soon === 0 && m.total === '⭐ 0 / 24 stars · 8 chapters')(camp), `campaign: 📖 CAMPAIGN opens an 8-chapter map, chapter 1 open, chapter 2 locked, none coming soon (${JSON.stringify(camp.map)})`],
    [(({ flight: f }) => f.start.on && f.start.land === 'Autumn Woods' && f.start.wash > 0.5 && f.start.phase === 'paint' && f.start.panel && f.high === 0 && f.mid > 15000 && f.cov > 0.9 && f.under === 0)(camp), `campaign: chapter 1 flies in a washed-out Autumn Woods and the plane paints a wide circle ahead of it at a normal flying height, not from way up (${JSON.stringify(camp.flight)})`],
    [(({ flight: f }) => f.gated && /^📖 Ch 1 · 🎨 \d+% · 🎯 1\/4 at 25%$/.test(f.badge0) && f.first && f.first !== 'boss' && f.splash > 5000 && f.banner.includes('🎨 Paint splash') && f.sameZone && ['obj0', 'obj1', 'obj2'].every((k) => f[k] && f[k] !== 'boss') && f.before4 === 'paint' && f.wake === 'wake' && f.past && /^📖 Ch 1 · 💀 /.test(f.badge))(camp), `campaign: painting opens the objectives (none before 25%, one per 25%); the 4th one done wakes the boss; they splash paint, stay in the chapter's land and bring no random boss; the brush keeps painting past a full meter (${JSON.stringify(camp.flight)})`],
    [(({ flight: f }) => f.shotBefore < 0.05 && f.shot.cov > 0.5 && f.shot.gain > 300)(camp), `campaign: a bullet that hits the ground splats paint there and fills the meter (${JSON.stringify({ before: camp.flight.shotBefore, shot: camp.flight.shot })})`],
    [(({ flight: f, won: c }) => f.wake === 'wake' && f.boss === 'harvestOwl' && f.bossPhase === 'boss' && f.done === 'done' && f.wonAtClear && f.ring && f.over && f.won && c.h1 === 'Chapter Clear!' && c.lines.includes('Chapter 1: The Gray Leaves · ⭐') && c.again === 'NEXT CHAPTER' && c.mode === '🛫 FREE FLIGHT' && c.cont && c.saved?.stars?.woods >= 1 && c.button.startsWith('📖 CAMPAIGN · ⭐'))(camp), `campaign: Lady Hootrude comes; beating her brings the colour back and clears the chapter with stars saved, NEXT CHAPTER and no Continue (${JSON.stringify({ flight: camp.flight, won: camp.won })})`],
    [(({ flight: f, shelf: sh }) => !f.pageEarly && f.page.shown && f.page.count === `📜 Lore 1/${sh.notes}` && f.page.title === sh.title && sh.read.join() === 'ch-woods' && sh.row && sh.chapters === 8 && sh.rising && sh.first === 1 && sh.last === 3 && sh.picked === 0 && sh.onlyChapters === null)(camp), `campaign: a chapter clear ends with its own lore note (one of the usual notes, vague in early chapters, stage 3 by the last) on the lore card once the banner is done, kept on the Lore shelf; chapter notes never turn up as finds out in the world (${JSON.stringify({ page: camp.flight.page, early: camp.flight.pageEarly, shelf: camp.shelf })})`],
    [(({ next: n }) => n.woods.length >= 4 && n.woods.includes('hoop') && n.types.length === 3 && n.types.every((t) => t && t !== 'hoop' && t !== 'boss' && !n.woods.includes(t)))(camp), `campaign: chapter 2's objectives don't repeat chapter 1's (no easy first hoop, none of the types chapter 1 played) (${JSON.stringify({ woods: camp.next.woods, types: camp.next.types })})`],
    [(({ gremlins: g }) => g && !g.error && g.wait === g.first && g.early === 0 && g.made >= 2 && g.rolls === 0 && g.markers && g.state.every((s) => s === 'scrub') && g.rub.covBefore > 0.8 && g.rub.covAfter < 0.4 && g.rub.drop > 0 && g.hit.hp1 < g.hit.hp0 && g.hit.gone && g.kill.dead && g.kill.score >= 30 && g.kill.popped === 1 && g.kill.cov > 0.5 && g.flee === 'flee' && g.natural >= 1 && g.floor && g.away === 0)(camp), `campaign: eraser gremlins pop up on painted land, scrub it out (the meter drops, never below the last gate), dodge near misses, pop in paint when shot and dig away once the boss wakes (${JSON.stringify(camp.gremlins)})`],
    [(({ next: n, lost: l, free: f }) => n.on && n.index === 1 && n.land === 'Frozen Peaks' && !n.over && n.wash > 0.5 && n.open && l.h1 === 'Game Over' && l.again === 'RETRY CHAPTER' && l.lines.includes('% painted') && !f.on && !f.over && f.wash === 0 && f.badge)(camp), `campaign: NEXT CHAPTER flies chapter 2 in the Frozen Peaks, losing offers RETRY CHAPTER, and FREE FLIGHT leaves the campaign in full colour (${JSON.stringify({ next: camp.next, lost: camp.lost, free: camp.free })})`],
    [(({ flip: f, next: n, free: fr }) => f.n === 1 && f.active && f.shown && f.anim && f.clicks === 'none' && f.z >= 50 && !f.after.active && f.after.hidden && n.land === 'Frozen Peaks' && fr.flips === f.base + 1)(camp), `campaign: NEXT CHAPTER turns the screen over like a sketchbook page onto the new land, gone within a second and letting clicks through; a free flight doesn't flip (${JSON.stringify({ flip: camp.flip, free: camp.free?.flips })})`],
    [(({ finale: f }) => !f.error && f.lockedPaint && f.open && f.start.on && f.start.land === 'Grumbleglobe' && f.start.phase === 'wake' && f.start.badge === '📖 Ch 8 · 💀 Grumbleglobe' && f.early && f.siege && f.phase === 'boss' && f.done === 'done' && f.won)(camp), `campaign: chapter 8 flies in Grumbleglobe with no painting, the planet itself comes after the intro, and beating it wins the chapter (${JSON.stringify(camp.finale)})`],
    [(({ finale: { fin: f } }) => f && f.finale && f.lap2 && Math.round(f.moonHp) === 25 && f.hint && f.size === 1.35 && f.radius === 216 && f.name === 'Grumbleglobe, the Big Frown' && f.aura === 'ff3a2a' && f.hit?.warn && f.hit.hurt > 0 && f.hit.hurt <= 12 && f.hit.passed && f.gap?.warn && f.gap.hurt === 0 && f.gap.passed && f.gap.paid >= 25 && f.seek?.wound && f.seek.n >= 2 && f.seek.a1 < f.seek.a0 && f.gust?.warned && f.gust.pushed > 5 && f.gust.hurt === 0 && f.chase > 20 && f.charge?.warned && f.charge.rammed > 100)(camp), `campaign: chapter 8's Grumbleglobe is the Big Frown, 1.35x bigger with a red aura, tougher (2.5x gadget hp): Sulk Rings glow first, cost a little hull in their plane and pay a dodge through their hole; Sulk Seekers hum first, then turn toward you; the Big Sigh breathes in, then pushes you away without harm; far off it rolls after you, and its Tantrum Charge shows a red line before it rams (${JSON.stringify(camp.finale?.fin)})`],
    [(({ finale: f, end: c }) => f.credits === 'credits' && f.finished && f.paint && f.home === 'Meadowlands' && f.badge === '🌈 The End' && ['HOME AGAIN', 'STARRING'].includes(f.card) && f.free && f.calm && f.over && c.h1 === 'The End' && c.lines.includes('Story complete!') && c.saved?.finished === true)(camp), `campaign: the ending flies home to the Meadowlands with no enemies and no planes lost, shows the credits, ends on THE END and unlocks the Rainbow Restorer paint (${JSON.stringify({ finale: camp.finale, end: camp.end })})`],
    [(({ hard: h }) => !h.error && h.shown && h.pick && h.first && h.second && h.total.includes('🥇 0 / 8 gold') && h.on && h.lead === 0.9 && h.boss === 3 && h.badge.startsWith('🔥 📖 Ch 1') && h.hp === 6 && h.h1 === 'Gold Rank!' && h.again === 'NEXT CHAPTER' && h.saved?.woods === 3 && h.next && h.chip === '🥇 GOLD' && h.normal === 1 && h.off)(camp), `campaign: after the ending, 🔥 HARD MODE on the chapter map flies chapter 1 against smarter, tougher enemies and a stronger boss; three stars on hard is gold rank and opens chapter 2 on hard (${JSON.stringify(camp.hard)})`],
    [ach.boot.ids === 'loop,coin' && ach.boot.total === 25 && ach.boot.toast === 0 && ach.boot.steam === 'sync:ACH_LOOP+ACH_FINDERS_KEEPERS' && ach.boot.isNew && ach.title[2] === '🏆 TROPHIES · 2/25', `achievements: an old save loads (an unknown id dropped), a coin found before unlocks Finders Keepers quietly, Steam gets a sync, the title card shows TROPHIES 2/25 with NEW (${JSON.stringify({ boot: ach.boot, title: ach.title })})`],
    [ach.play.ids === 'wheels_up,butter,dairy,loop,crown,coin' && ach.play.butter === 10 && ach.play.bosses === 'kingDrone' && ach.play.powerups === 1 && ach.play.toast.includes('ACHIEVEMENT UNLOCKED') && ach.play.toast.includes('Butter!') && ach.play.queued === 3 && ach.play.steam === 'ACH_BUTTER,ACH_DAIRY_FARMER,ACH_WHEELS_UP,ACH_CROWN_SNATCHER', `achievements: a butter landing, the 10th, a beaten boss and a power-up unlock theirs once each, toast in turn and call Steam (${JSON.stringify(ach.play)})`],
    [ach.room.open && ach.room.tiles === 25 && ach.room.shelves === 4 && ach.room.won === 6 && ach.room.fresh === 'wheels_up,butter,dairy,crown,coin' && ach.room.ring === '6/25' && ach.room.secret.includes('Secret') && !ach.room.secret.includes('HMS') && ach.room.bar === `1/14`, `trophy room: 25 trophies on 4 shelves, the 6 won lit with NEW on the unseen ones, the secret still hidden, progress bars count (${JSON.stringify(ach.room)})`],
    [!ach.enterStarted && ach.openAfterEnter && ach.closed && !ach.newAfter && ach.titleAfter[2] === '🏆 TROPHIES · 6/25', `trophy room: Enter doesn't take off, Escape closes it, and once seen the NEW badge goes (${JSON.stringify({ enter: ach.enterStarted, closed: ach.closed, isNew: ach.newAfter, title: ach.titleAfter })})`],
    [pc.boot.count === 2 && pc.boot.total === 32 && pc.boot.got === 'Meadowlands,Dune Sea' && pc.boot.at === 0 && !pc.boot.toast && pc.title.text === '📮 POSTCARDS · 2/32' && pc.title.isNew && pc.title.over === 1, `postcards: lands from the old trophy save are in the Album quietly at boot (an unknown one dropped), and the title and Game Over cards get a POSTCARDS 2/32 button (${JSON.stringify({ boot: pc.boot, title: pc.title })})`],
    [(({ home: h, early: e, arrived: a }) => h.count === 2 && !h.show && !h.pending && e.count === 2 && e.card && a.count === 3 && a.has && a.show && a.kicker.includes('NEW POSTCARD') && a.kicker.includes('3/32 lands found') && a.img)(pc.fly), `postcards: no card in a land you have; a new land's card waits for its name card, then slides in with 3/32 (${JSON.stringify(pc.fly)})`],
    [pc.fly.trophyWaits && pc.fly.gone && pc.fly.dev.count === 3 && pc.fly.dev.has && !pc.fly.dev.show && pc.fly.preview.show && pc.fly.preview.count === 3 && !pc.fly.preview.has && pc.fly.preview.kicker.includes('PREVIEW'), `postcards: a trophy toast waits for the card, which leaves on its own; flying back into a land you have gives no new card, and the dev preview saves nothing (${JSON.stringify(pc.fly)})`],
    [pc.over === '📮 POSTCARDS · 3/32' && pc.album.open && pc.album.tiles === 32 && pc.album.got === '0,2,3' && pc.album.fresh === '0,2,3' && pc.album.painted && pc.album.flipped && pc.album.back.includes('Where it all began') && pc.album.back.includes('Found on an earlier trip') && pc.album.missing === '?Zone 2' && pc.album.sub.startsWith('3/32 lands found') && pc.closed && !pc.titleAfter, `postcards: the Album shows 32 cards in journey order, flips a found one to its note, hides missing names, closes on Escape and clears NEW (${JSON.stringify({ over: pc.over, album: pc.album, closed: pc.closed })})`],
    [pc.art.ok && pc.art.distinct === 32 && pc.reloaded.count === 3 && pc.reloaded.got === 'Meadowlands,Dune Sea,Canyon Country' && pc.reloaded.dated, `postcards: all 32 cards paint and differ, and the Album survives a reload (${JSON.stringify({ art: pc.art, reloaded: pc.reloaded })})`],
    [wm.boot.count === 1 && wm.boot.total === 32 && wm.boot.dune && wm.boot.log === 0 && wm.boot.pauseBtn && wm.boot.albumBtn === '🗺️ WORLD MAP' && !wm.boot.titleBtn, `world map: a land with a postcard counts as flown, 🗺️ MAP sits on the pause card and 🗺️ WORLD MAP in the Album, nothing new on the title card (${JSON.stringify(wm.boot)})`],
    [wm.fly.home === 1 && wm.fly.meadow === 2 && wm.fly.canyon.visits === 2 && wm.fly.canyon.obj === 2 && wm.fly.canyon.coins === 1 && wm.fly.canyon.notes === 1 && wm.fly.canyon.bosses === 'lavaSerpent' && wm.fly.canyon.first > 0 && wm.fly.count === 3 && wm.fly.last === 'Canyon Country', `world map: each land flown logs its visits, objectives (not forced ones), coins, notes and bosses (${JSON.stringify(wm.fly)})`],
    [wm.open.open && wm.open.lands === 32 && wm.open.hops === 31 && wm.open.got === '0,2,3' && wm.open.here === '2' && wm.open.lit === 1 && wm.open.plane && wm.open.blank === '?Zone 6' && wm.open.sub.startsWith('3/32 lands flown') && wm.open.canyonInfo.includes('The Railway Trestle') && wm.open.canyonInfo.includes('2 objectives') && wm.open.canyonInfo.includes('1 coin') && wm.open.canyonInfo.includes('1 note') && wm.open.canyonInfo.includes('Magmadora') && wm.open.duneInfo.includes('The Camel Caravan') && wm.open.duneInfo.includes('earlier trip') && wm.open.blankInfo.includes('Not flown yet') && !wm.open.blankInfo.includes('Geode'), `world map: 32 lands on the path, crayon only between flown lands, the plane on the land you're in, a land's landmark and finds on tap, unflown ones kept blank (${JSON.stringify(wm.open)})`],
    [wm.fly.cleared === 'false,true,false' && wm.warp.locked === '🔒 Clear this land to warp here' && !wm.warp.lockedBtn && wm.warp.label === '🛫 WARP TO CANYON COUNTRY' && wm.warp.badge && wm.warp.zone === 2 && wm.warp.mapClosed && !wm.warp.paused && wm.warp.again === false, `world map: a land whose portal opened is cleared and gets a ✔; mid-flight the map warps you to it (closing the map, unpausing), and an uncleared land stays locked (${JSON.stringify({ cleared: wm.fly.cleared, warp: wm.warp })})`],
    [sb.boot.count === 0 && sb.boot.total === sb.boot.types && sb.boot.stray === '' && sb.boot.captions && sb.boot.named >= 34 && sb.boot.gremlin && /^🌟 STICKERS · 0\/\d+$/.test(sb.boot.pauseBtn || '') && /^🌟 STICKER BOOK · 0\//.test(sb.boot.bookBtn || '') && !sb.boot.titleBtn, `sticker book: a page per kind of enemy, every sticker has an icon, caption and hint, 🌟 STICKERS on the pause card and in the Boss Book, nothing new on the title card (${JSON.stringify(sb.boot)})`],
    [sb.fly.first.count === 1 && sb.fly.first.has && sb.fly.first.dot && sb.fly.first.toast.includes('Angry Drone') && sb.fly.count === 1 && sb.fly.times === 2 && !sb.fly.mine && sb.fly.boss === false && sb.fly.stickerToasts === 1, `sticker book: the first drone shot down earns its sticker (one toast, a dot on the button), a second only counts, a mine that rams you and a boss earn nothing (${JSON.stringify(sb.fly)})`],
    [sb.open.open && sb.open.cells === sb.boot.total && sb.open.got === 1 && sb.open.gaps === sb.boot.total - 1 && sb.open.fresh === 1 && sb.open.drone?.includes('Angry Drone') && sb.open.drone?.includes('×2') && sb.open.gap?.startsWith('?') && sb.open.gap?.includes('???') && !sb.open.dot && sb.closed.book && sb.closed.paused && sb.fromBook.open && sb.fromBook.fresh === 0 && sb.bookAfter.book && sb.bookAfter.boss && sb.reloaded.count === 1 && sb.reloaded.times === 2 && sb.reloaded.fresh === 0, `sticker book: the pause button opens the stickers with gaps for the rest and the new one peeling in once, Escape closes only the book, the Boss Book opens it too, and it survives a reload (${JSON.stringify({ open: sb.open, closed: sb.closed, fromBook: sb.fromBook, bookAfter: sb.bookAfter, reloaded: sb.reloaded })})`],
    [wm.closed.map && wm.closed.paused && wm.album.map && wm.album.here === '2' && wm.albumAfter.map && wm.albumAfter.album && wm.rush.same && wm.reloaded.count === 3 && wm.reloaded.canyon === '2/2/1/1/lavaSerpent' && wm.reloaded.last === 'Canyon Country', `world map: Escape closes only the map, the Album opens it too, a Boss Rush logs nothing, and the log survives a reload (${JSON.stringify({ closed: wm.closed, album: wm.album, albumAfter: wm.albumAfter, rush: wm.rush, reloaded: wm.reloaded })})`],
    [!ach.extra.early && ach.extra.hollow && ach.extra.meteor && !ach.extra.planesBefore && ach.extra.planes && ach.extra.bossDesc.includes('Grumbleglobe included') && ach.extra.bossDesc.includes('1/'), `achievements: Inside Job after 5 s in a hollow mountain (not sooner), Meteor Smasher, Full Hangar with every plane, and Nothing Left to Fight counts Grumbleglobe (${JSON.stringify(ach.extra)})`],
    [ach.stats0.sends === 1 && ach.stats0.names && ach.stats0.statNames && ach.stats0.covered && ach.stats0.last.STAT_BUTTER_LANDINGS === 9 && ach.stats0.last.STAT_BOSSES === 0
      && ach.stats1.last.STAT_BUTTER_LANDINGS === 10 && ach.stats1.last.STAT_BOSSES === 1 && ach.stats1.last.STAT_ALL_BOSSES === 1 && ach.stats1.last.STAT_POWERUPS === 1 && ach.stats1.again === 0,
    `achievements: Steam gets every stat once at boot and again only when one moves, with valid API names (${JSON.stringify({ s0: ach.stats0, s1: ach.stats1 })})`],
    [ach.reloaded.ids === ach.play.ids && ach.reloaded.butter === 10 && ach.reloaded.sync.split('+').length === 6, `achievements: everything won survives a reload (${JSON.stringify(ach.reloaded)})`],
    [report.achMain.done > 0 && report.achMain.ids.split(',').includes('wheels_up'), `achievements: real play unlocks them (the main flight won ${JSON.stringify(report.achMain)})`],
    [report.achDev.open && report.achDev.ok, `achievements: trophies still unlock with the dev menu open (${JSON.stringify(report.achDev)})`],
    [(({ flying: f, in: i, time: t }) => f.ui && !f.active && i.active && i.paused && !i.ui && !i.pause && i.photo && i.lock && i.lens.endsWith('mm') && i.look.includes('Natural') && i.help.includes('snap'))(photo), `photo mode: V pauses into it, hides the HUD and shows the viewfinder (${JSON.stringify({ flying: photo.flying, in: photo.in })})`],
    [(({ in: i, moved: m, time, timeAfter }) => time === timeAfter && Math.hypot(m.cam[0] - i.cam[0], m.cam[2] - i.cam[2]) > 15 && m.cam[1] > i.cam[1] + 10 && m.fov < i.fov - 5)(photo), `photo mode: the world stays frozen, W flies, E climbs, the wheel zooms (${JSON.stringify({ in: photo.in.cam, moved: photo.moved.cam, fov: [photo.in.fov, photo.moved.fov] })})`],
    [photo.filtered.look.includes('Vivid') && photo.filtered.filter.includes('saturate'), `photo mode: F cycles the looks (${JSON.stringify(photo.filtered.look)})`],
    [(({ turned: t, yawTurned: y, d0, d1, help }) => t > 0.5 && Math.abs(t - y) < 0.01 && Math.abs(d1 - d0) < 1 && help)(photo.orbit), `photo mode: > orbits the plane at the same distance and keeps it framed (${JSON.stringify(photo.orbit)})`],
    [/^landed-\d{8}-\d{6}\.png$/.test(photo.file) && photo.shot.w >= 1920 && photo.shot.h >= 1080 && photo.shot.filter === 'Vivid' && photo.shot.bytes > 10000 && photo.shot.print && photo.shot.canvasW === Math.floor(1024 * photo.shot.ratio), `photo mode: Space saves a Steam-size PNG with the look, shows the print, and puts the canvas back (${JSON.stringify({ file: photo.file, shot: photo.shot })})`],
    [(({ count, open, view, bigW, meta, btn, grid, gridShown, closed, stillPhoto }) => count === 1 && open && view === 0 && bigW >= 1920 && meta.includes('Vivid') && btn === '🖼️ PHOTOS · 1' && grid === 1 && gridShown && closed && stillPhoto)(photo.album), `photo album: the shot is kept, the album opens on it full size, Esc steps back to the grid and out to photo mode (${JSON.stringify(photo.album)})`],
    [photo.leash.d <= 320.5 && photo.leash.above && !photo.devmenu, `photo mode: the camera stays within 320 m of the plane and above ground, and the dev menu stays shut (${JSON.stringify({ leash: photo.leash, devmenu: photo.devmenu })})`],
    [(({ out: o, camBack }) => !o.active && o.paused && o.pause && !o.photo && !o.lock && o.filter === '' && camBack)(photo), `photo mode: Esc goes back to the pause card with the chase camera and no filter (${JSON.stringify(photo.out)})`],
    [(({ pad: p, resumed: r }) => p.inY && p.snapA && p.stickMoved && p.help && p.dpadOrbit && p.outB && !r.paused && r.ticks && !r.lock)(photo), `photo mode: a pad's Y enters from the pause card, A snaps, the sticks fly, the D-pad orbits, B leaves; Resume flies on (${JSON.stringify({ pad: photo.pad, resumed: photo.resumed })})`],
  ];
  for (const [ok, label] of checks) { console.log(`${ok ? 'PASS' : 'FAIL'} ${label}`); if (!ok) failed = true; }
} catch (e) {
  errors.push(`test: ${e.stack || e.message}`);
} finally {
  printTimings();
  await browser.close();
  await sideBrowser.close();
  server.close();
}

if (errors.length) { console.error('Errors:\n' + errors.join('\n')); failed = true; }
if (failed) process.exit(1);
console.log('Smoke test passed.');
