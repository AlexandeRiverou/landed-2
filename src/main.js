import * as THREE from 'three';
import { world, reseed, waterLine } from './world.js';
import { buildProps } from './models.js';
import { Terrain } from './terrain.js';
import { Sky } from './sky.js';
import { FX } from './fx.js';
import { UI } from './ui.js';
import { Sfx } from './audio.js';
import { Input } from './input.js';
import { Player } from './player.js';
import { Enemies } from './enemies.js';
import { Objectives } from './objectives.js';
import { LESSON } from './tutorial.js';
import { Persuasion } from './persuasion.js';
import { Mutations } from './mutations.js';
import { PowerUps } from './powerups.js';
import { Progress } from './progression.js';
import { Zones } from './zones.js';
import { DevMenu } from './devmenu.js';
import { Secrets } from './secrets.js';
import { Finds } from './finds.js';
import { Hangar } from './hangar.js';
import { Rewards } from './pickupfx.js';
import { Achievements } from './achievements.js';
import { Recap } from './recap.js';
import { StyleMeter } from './style.js';
import { Postcards } from './postcards.js';
import { Daily } from './daily.js';
import { BossRush, fmtTime, RUSH_UNLOCK } from './bossrush.js';
import { BossBook } from './bossbook.js';
import { Campaign, CHAPTERS, zoneOf } from './campaign.js';
import { PullUp } from './pullup.js';
import { PhotoMode } from './photomode.js';
import { ControlsMenu } from './controls.js';
import { Gallery } from './gallery.js';
import { StickerBook } from './stickers.js';
import { WorldMap } from './worldmap.js';
import { pick, T } from './texts.js';
import { installCurvature } from './curve.js';
import { installDesktop, desktop } from './desktop.js';
import { Mutators } from './mutators.js';
import { Aces } from './aces.js';
import { Missiles } from './missiles.js';
import { Engine } from './engine.js';
import { Damage } from './damage.js';
import { Portals } from './portals.js';
import { NextPortal } from './nextportal.js';
import { PageFlip } from './pageflip.js';

installCurvature(); // before anything compiles a shader

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.5, 9000);

const G = { scene, camera, renderer, world, score: 0, stats: { crashes: 0, kills: 0 }, time: 0, paused: true, started: false, relax: false, gameOver: false };
window.G = G; // handy for poking at the world from the console
// Comfort: when the system asks for reduced motion, no camera shake, no cinematic camera turns, softer flashes.
G.comfort = { reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches };
// Settings (I / N / M) survive a reload: pitch invert, music and sound.
const SETTINGS_KEY = 'landed-settings', SETTINGS_DEFAULT = { invert: false, music: true, muted: false };
const settings = { ...SETTINGS_DEFAULT };
try { const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null'); for (const k in settings) if (typeof s?.[k] === 'boolean') settings[k] = s[k]; } catch { /* storage unavailable */ }
function saveSettings() {
  Object.assign(settings, { invert: G.input.invert, muted: G.audio.muted }, G.audio.music && { music: G.audio.music.enabled });
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* private mode: forgotten next time */ }
}

buildProps();
reseed((Math.random() * 1e9) | 0);
G.audio = new Sfx();
G.ui = new UI(G);
G.fx = new FX(G);
G.terrain = new Terrain(G);
G.player = new Player(G);
G.pullup = new PullUp(G);
G.sky = new Sky(G);
G.enemies = new Enemies(G);
G.objectives = new Objectives(G);
G.persuasion = new Persuasion(G);
G.mutations = new Mutations(G);
G.progress = new Progress(G);
G.daily = new Daily(G); // Daily Flight: the date seeds the land, landscapes and objective order; today's best is kept
G.rush = new BossRush(G); // Boss Rush: the bosses back to back against the clock; the best time per length is kept
G.campaign = new Campaign(G); // 📖 CAMPAIGN: chapters through washed-out lands you paint back, each ending with its boss
G.powerups = new PowerUps(G);
G.finds = new Finds(G); // rare hidden coins and lore notes for explorers
G.hangar = new Hangar(G); // title-card Hangar (planes bought with hidden coins) and Lore shelf
G.rewards = new Rewards(G); // what picking up a coin or a lore note feels like
G.style = new StyleMeter(G); // stunt combos: chained tricks fill the style meter and pay a bonus
G.recap = new Recap(G); // the Game Over card's run recap: eight stats that count up, with per-stat bests
G.achievements = new Achievements(G); // 25 achievements, saved locally, and the Trophy Room (title card); Steam-ready
G.bossbook = new BossBook(G); // the Boss Book: a page per boss, locked until it's beaten in a normal flight
G.hangar.wearDecal(); // the boss decal you picked, now that the bosses beaten are loaded
G.rush.refresh(); // the rush row unlocks from the bosses beaten (the Trophy Room's list, loaded just now)
G.postcards = new Postcards(G); // a painted postcard from each land on its first visit, and the Album (title card)
G.worldmap = new WorldMap(G); // 🗺️ the World Map (pause card, Postcards Album): every land flown and what you found there
G.stickers = new StickerBook(G); // 🌟 the Sticker Book (pause card, Boss Book): a sticker for every kind of enemy beaten
G.gallery = new Gallery(G); // 🖼️ PHOTOS: Photo Mode shots kept on this device
G.controls = new ControlsMenu(G); // 🎮 CONTROLS on the title and pause cards: every key, button and gesture
G.damage = new Damage(G); // visible damage: smoke and sputters as the hull drops
G.portals = new Portals(G); // secret portals, earned by play, to the Prism Vault bonus course
G.missiles = new Missiles(G); // 🚀 Lock-on Missiles: a Hangar upgrade, hold F / Y to lock on, let go to fire
G.engine = new Engine(G); // 🔑 Engine Cut-off: a Hangar upgrade, G / B cuts the engine to glide, again restarts it
G.aces = new Aces(G); // 🛩️ the Sour Kestrels: three named enemy aces who hunt you every few lands, tougher each visit
G.mutators = new Mutators(G); // 🎲 MUTATORS: opt-in twists for bonus points (free flights only); its button ends the menu rows
G.zones = new Zones(G);
G.pageflip = new PageFlip(G); // between campaign lands the screen turns over like a sketchbook page
G.nextPortal = new NextPortal(G); // finishing a land opens a portal to the next one; it tags along if you fly past
G.input = new Input(canvas);
G.input.invert = settings.invert;
G.audio.muted = settings.muted; // music waits for start(): it only exists once the audio is up
G.devmenu = new DevMenu(G); // secret: hold 1 + 0 (or both top corners on touch) for 3 s mid-flight
G.secrets = new Secrets(G); // Easter eggs; before the first terrain build, so a holiday prop theme is there from the start

G.player.spawn(0, 0, Math.random() * Math.PI * 2);
G.terrain.update(G.player.pos, 999);
G.player.spawn(0, 0, Math.atan2(-G.player.forward.x, -G.player.forward.z));
G.sky.clouds.setStyle('#ffffff', 40);

// ---------- camera ----------
const camUp = new THREE.Vector3(0, 1, 0);
const Y = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3(), _l = new THREE.Vector3(), _u = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
// Camera shake (G.shake(amp m, dur s)): a jolt that dies away linearly. Never with reduced motion.
const shake = (G.camShake = { amp: 0, dur: 1, t: 0, off: new THREE.Vector3() });
G.shake = (amp, dur) => {
  if (G.comfort.reducedMotion || amp < (shake.amp * shake.t) / shake.dur) return; // a bigger jolt already running wins
  Object.assign(shake, { amp, dur, t: dur });
};
const BASE_FOV = 70, PORTRAIT_FOV = 95, HALF_FOV = THREE.MathUtils.degToRad(37.5);
// Speed widens the view: degrees of FOV per 1x of speed over cruise (full boost is +0.7x, so about +14 degrees).
const BOOST_FOV = 20;
// Boost kick: a small jolt when you press boost, so the speed reads. G.shake already skips it with reduced motion;
// never in photo mode, and a bigger jolt (a hit, a boss) already running wins.
const BOOST_KICK = { amp: 0.22, dur: 0.25 };
G.boostKick = () => { if (!G.photo?.active) G.shake(BOOST_KICK.amp, BOOST_KICK.dur); };

function updateCamera(dt, snap = false) {
  const p = G.player;
  camera.position.sub(shake.off); // last frame's jolt
  _u.copy(Y).lerp(p.up, 0.45).normalize();
  _d.copy(p.pos).addScaledVector(p.forward, -26).addScaledVector(_u, 7.5);
  const ground = Math.max(G.terrain.surfaceHeight(_d.x, _d.z, _d.y), waterLine()) + 3;
  if (_d.y < ground) _d.y = ground;
  if (world.tunnels) _d.y = Math.min(_d.y, G.terrain.ceilingHeight(_d.x, _d.z, _d.y) - 3); // in a tunnel, stay under its roof
  if (world.underwater) _d.y = Math.min(_d.y, world.seaLevel - 2); // keep the camera in the water
  if (snap) camera.position.copy(_d);
  else camera.position.lerp(_d, 1 - Math.exp(-dt * 6));
  shake.t = snap ? 0 : Math.max(0, shake.t - dt);
  const jolt = (shake.amp * shake.t) / shake.dur;
  shake.off.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(2 * jolt);
  camera.position.add(shake.off);
  camUp.lerp(_u, 1 - Math.exp(-dt * 4)).normalize();
  camera.up.copy(camUp);
  camera.lookAt(_l.copy(p.pos).addScaledVector(p.forward, 30));
  // Persuasion's "cinematic look" (G.camPeek = { at, w }): turn the view toward `at`, by w (0..1).
  const peek = G.camPeek;
  if (peek && peek.w > 0 && !G.comfort.reducedMotion) {
    _q.copy(camera.quaternion);
    camera.lookAt(peek.at);
    camera.quaternion.slerpQuaternions(_q, _q2.copy(camera.quaternion), Math.min(1, peek.w));
    camera.updateMatrixWorld(); // the HUD marker projects through it before the next render
  }
  // Portrait screens get a wider view, so as much of the world fits across as on a landscape one (up to 95°).
  const a = camera.aspect, base = a >= 1 ? BASE_FOV : THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(HALF_FOV) / a)), BASE_FOV, PORTRAIT_FOV);
  const fov = base + Math.max(0, (p.speed - p.baseSpeed) / p.baseSpeed) * BOOST_FOV * (base === BASE_FOV ? 1 : 0.6);
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix(); }
}

let orbit = 0;
function titleCamera(dt) {
  orbit += dt * 0.15;
  const p = G.player.pos;
  camera.position.set(p.x + Math.cos(orbit) * 60, p.y + 18, p.z + Math.sin(orbit) * 60);
  camera.up.set(0, 1, 0);
  camera.lookAt(p);
  G.player.model.group.position.copy(p);
  G.player.model.group.quaternion.copy(G.player.quat);
  G.player.model.prop.rotation.z += dt * 30;
}

// ---------- game flow ----------
const $ = (id) => document.getElementById(id);

// Build badge on the title card. Test previews and release zips ship a VERSION.json; plain dev serving doesn't.
fetch('VERSION.json')
  .then((r) => (r.ok ? r.json() : null))
  .then((v) => { if (v) $('build-info').textContent = `Build ${v.version} · ${new Date(v.builtAt).toLocaleString()}`; })
  .catch(() => {});

// Sound on the menus. Browsers keep audio off until the first key, click or tap, so the title card's music and the
// button sounds start on that first input (the desktop build may play at once, see the end of this file). The title
// plays its own 'menu' tune; take-off hands it to the land's music (music.js setMood fades one into the other).
let audioReady = false;
function audioUp(menu = !G.started) {
  G.audio.init();
  if (audioReady || !G.audio.music) return;
  audioReady = true;
  if (!settings.music && G.audio.music.enabled) G.audio.music.toggle(); // a saved "music off" holds from the start
  if (menu) G.audio.music.setMood('menu');
}
// Any touch, click or key anywhere wakes the audio right inside the input (iPhones allow nothing later). The music
// itself is set up just after the input's own handlers, once it's over: an input that takes off has already started
// the audio in start(), straight to the land's music, so the menu tune only plays for inputs that stay on the menus.
const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'keydown', 'click', 'keyup'], ENDS = ['touchend', 'click', 'keyup'];
// The listeners stay on: iOS stops the sound on a phone call or an app switch, and only an input may start it again.
function firstInput(e) {
  if (!e.isTrusted) return; // a script's click is no first input
  if (audioReady && G.audio.ctx?.state === 'running') return;
  G.audio.unlock();
  if (!ENDS.includes(e.type)) return;
  setTimeout(audioUp, 0);
}
for (const ev of GESTURES) addEventListener(ev, firstInput, true);
// Coming back to the tab or the app: pick the sound up again where the browser allows it without an input.
document.addEventListener('visibilitychange', () => { if (!document.hidden && audioReady && G.audio.ctx?.state !== 'running') G.audio.ctx?.resume?.(); });

// Menu button sounds (title, pause and Game Over cards and their panels, all shown while paused; never mid-flight):
// a tick when a button is pointed at or focused (keys and pads move the focus), a press when it's chosen. Capture, so
// TAKE OFF still sounds before it unpauses.
const MENU_BTN = 'button, [role="button"]';
let hovered = null, pressedAt = -Infinity;
function menuHover(b) {
  if (b === hovered) return;
  hovered = b;
  if (b && !b.disabled && G.paused) G.audio.hover();
}
addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') menuHover(e.target?.closest?.(MENU_BTN) || null); });
addEventListener('pointerdown', () => { pressedAt = performance.now(); }, true);
// a tap focuses the button it presses: that's a press, not a hover
addEventListener('focusin', (e) => { if (performance.now() - pressedAt > 600) menuHover(e.target?.closest?.(MENU_BTN) || null); });
addEventListener('click', (e) => {
  const b = e.target?.closest?.(MENU_BTN);
  if (b && !b.disabled && G.paused) { hovered = b; G.audio.press(); }
}, true);

function start(daily = false) { // daily: a Daily Flight or a Boss Rush, which greet you themselves
  G.hangar.close(); G.achievements.close(); G.bossbook.close(); G.postcards.close(); G.worldmap.close(); G.stickers.close(); G.gallery.close(); G.controls.close(); G.mutators.close(); G.campaign.close(); // a pad's A or Start can take off with a panel open
  $('title').classList.add('hidden');
  audioUp(false); // a pad's take-off can be the first input: no menu tune then, straight to the land's music
  G.paused = false;
  G.input.clearQueued(); // a stunt pushed on the title card doesn't fire on take-off
  if (!G.started) {
    G.mutators.arm(); // the boot run flies with the picks on the title card (a Daily Flight or a rush re-arms off)
    G.started = true;
    const remembered = [settings.invert && 'pitch inverted', !settings.music && 'music off', settings.muted && 'sound off'].filter(Boolean);
    if (remembered.length) G.ui.notify(`Remembered: ${remembered.join(', ')}. (I / N / M to change)`, 'info', 4, 1);
    $('relax-btn').classList.remove('hidden');
    updateCamera(0, true);
    if (!daily) { // a Daily Flight has its own greeting (flyDaily)
      setTimeout(() => G.ui.notify(pick(T.intro), 'info', 5), 400);
      setTimeout(() => G.ui.notify('Objectives appear top-right. Ignore them at your own risk. They get clingy.', 'persuade', 6), 2200);
    }
  }
}

// Relax mode: objectives and enemies leave, the HUD fades, cinema bars slide in. Like what you see? Stay a while.
function setRelax(on) {
  if (!G.started || G.player.lives <= 0 || G.relax === on) return; // out of lives: the run is ending, no escaping into Relax
  if (on && G.rush.on) { G.ui.notify('No relaxing in a Boss Rush. The bosses are on the clock, and so are you.', 'warn', 3, 2); return; }
  if (on && G.campaign.on) { G.ui.notify('No relaxing mid chapter. The land is still gray, and it\'s counting on you.', 'warn', 3, 2); return; }
  G.relax = on;
  document.body.classList.toggle('relax', on);
  $('relax-btn').querySelector('.ico').textContent = on ? '⚡' : '☁️';
  $('relax-btn').querySelector('.lbl').textContent = on ? 'Back to the action' : 'Relax Mode';
  if (on) {
    G.objectives.suspend();
    G.enemies.clearAll();
    G.ui.bossBar(null);
    G.ui.notify(pick(T.relaxOn), 'info', 5, 2);
  } else {
    G.enemies.spawnTimer = 8;
    G.ui.notify(pick(T.relaxOff), 'good', 4, 2);
  }
}

// Enter / Space only work on the Game Over card after this long (real ms): a shot fired (Space) just as it appears
// mustn't skip it. The FLY AGAIN button works at once.
const KEY_LOCK_MS = 1000;
let overAt = -Infinity;
let continuedFrom = null; // the zone name a continued run started in (the Game Over card says so), null for a fresh run
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Out of lives (Player.update calls this once the last crash's explosion has played): the run is over. The game
// pauses behind the Game Over card, and the best run is saved before the card shows it.
function endRun() {
  const p = G.progress;
  G.gameOver = true;
  overAt = performance.now();
  G.paused = true;
  p.save();
  G.daily.record(G.score, p.level);
  const rush = (G.rush.on && G.rush.record()) || (G.campaign.on && G.campaign.record()); // a chapter's card reads like a rush's
  document.querySelector('#gameover h1').textContent = rush ? rush.title : 'Game Over';
  const best = G.score > p.bestBefore; // the record before this run (autosaves during it already moved p.best)
  $('go-quip').textContent = pick(T.gameOver);
  $('go-score').textContent = G.score;
  $('go-lines').replaceChildren(...[
    `Level ${p.level} · ${p.rank}`,
    `✔ ${plural(G.objectives.completed, 'objective')}`, // kills and the rest: the run recap tiles below
    ...(continuedFrom ? [`Continued from ${continuedFrom}`] : []),
    ...(G.daily.on ? [G.daily.summary().title] : []),
    ...(rush ? [rush.line, ...(rush.soon ? [rush.soon] : [])] : []),
    ...(G.mutators.summary() ? [G.mutators.summary()] : []),
  ].map((t) => { const d = document.createElement('div'); d.textContent = t; return d; }));
  const daily = G.daily.on && G.daily.summary();
  $('go-best').textContent = rush ? rush.best : daily ? daily.best : best ? '🏆 New best run!' : `Your best: ${p.best.score} points · Level ${p.best.level}`;
  $('go-best').classList.toggle('daily-best', (!!daily && G.daily.newBest) || (!!rush && (G.campaign.on ? G.campaign.newBest : G.rush.newBest)));
  $('again').textContent = rush?.again || (rush ? 'RUSH AGAIN' : G.daily.on ? "FLY TODAY'S AGAIN" : 'FLY AGAIN');
  $('go-mode').textContent = rush || G.daily.on ? '🛫 FREE FLIGHT' : '📅 DAILY FLIGHT';
  G.daily.refresh();
  $('go-continue').classList.toggle('hidden', !canContinue());
  $('continue').textContent = `CONTINUE FROM ${G.zones.current.name.toUpperCase()}`;
  G.hangar.refresh(); // coins and notes found this flight
  G.achievements.refresh();
  G.bossbook.refresh();
  G.rush.refresh();
  G.campaign.refresh();
  G.postcards.refresh();
  G.worldmap.flush(); // the World Map's log of this flight
  G.stickers.flush(); // this flight's sticker counts
  $('gameover').classList.remove('hidden');
  G.recap.show();
  G.audio.setEngine(0, false);
  G.audio.music?.duck(true);
}

// A fresh run in place, no reload: lives, score, level and perks, power-ups, enemies, the objective and the journey
// all start over, in zone `zone`. With `keepZone` ("Continue") the journey stays on the lap it reached.
function resetRun(zone, keepZone = false) {
  G.hangar.close(); G.achievements.close(); G.bossbook.close(); G.postcards.close(); G.worldmap.close(); G.stickers.close(); G.gallery.close(); G.controls.close(); G.mutators.close(); G.campaign.close();
  continuedFrom = keepZone ? G.zones.current.name : null;
  G.score = 0;
  G.stats.crashes = G.stats.kills = 0;
  G.player.resetRun();
  G.progress.resetRun();
  G.powerups.resetRun();
  G.missiles.resetRun();
  G.engine.reset();
  G.damage.reset();
  G.portals.resetRun();
  G.zones.gates.resetRun();
  G.zones.babies.resetRun();
  G.finds.resetRun();
  G.worldmap.resetRun();
  G.rewards.reset();
  G.achievements.resetRun();
  G.recap.resetRun();
  G.style.resetRun();
  G.objectives.resetRun();
  G.aces.reset();
  G.enemies.clearAll();
  Object.assign(G.enemies, { spawnTimer: 6, calmTimer: 0, frenzy: null, hats: false }); // as on boot (hats: a mutation)
  if (!keepZone) G.zones.lap = 1;
  G.zones.sinceZone = 0;
  G.zones.enter(zone);
  G.mutators.arm();
  if (G.daily.on) {
    // A Daily Flight always takes off from the same spot, facing the day's heading: the ground and every objective
    // (placed ahead of the plane) then match from try to try. As on boot: spawn, build the ground there, spawn again.
    const heading = G.daily.roll('spawn', () => Math.random() * Math.PI * 2);
    G.player.spawn(0, 0, heading);
    G.terrain.update(G.player.pos, 999);
    G.player.spawn(0, 0, heading);
  } else G.player.spawn(G.player.pos.x, G.player.pos.z, Math.random() * Math.PI * 2);
  G.ui.resetRun();
  G.gameOver = false;
  G.paused = false;
  $('gameover').classList.add('hidden');
  document.activeElement?.blur(); // Space must shoot, not click the button again
  G.audio.music?.duck(false);
  updateCamera(0, true);
}

// "Fly again": a fresh run from zone 1 (a new landscape, as on every boot), or with `keepZone` ("Continue") from the
// zone and lap the journey reached. After a Daily Flight it flies today's flight again.
function flyAgain(keepZone = false) {
  if (!G.gameOver) return;
  if (G.daily.on) return flyDaily();
  if (G.rush.on) return flyRush(G.rush.length);
  if (G.campaign.on) return flyCampaign(G.campaign.record().nextIndex, G.campaign.hard); // the next chapter after a clear, else this one again (hard mode stays on)
  resetRun(keepZone ? G.zones.index : 0, keepZone);
  G.ui.notify(pick(keepZone ? T.continueRun : T.flyAgain), 'info', 4, 2);
}

// Daily Flight (the title card's boarding pass, the Game Over card's second button, Y on a pad): today's flight, the
// same for everyone on the same date. It starts in today's land; daily.js seeds the rest.
function flyDaily() {
  if (G.started && !G.gameOver) return;
  if (!G.started) start(true);
  G.rush.end();
  G.campaign.end();
  G.daily.begin();
  resetRun(G.daily.land);
  const best = G.daily.best();
  G.ui.notify(`📅 Daily Flight: ${G.zones.current.name}. The same sky for everyone today.${best ? ` Today's best: ${best}.` : ''}`, 'info', 5, 2);
}

// Boss Rush (the title card's SPRINT and MARATHON buttons, RUSH AGAIN on the Game Over card): a fresh run from zone 1
// that flies only bosses (bossrush.js). No Continue: like a Daily Flight it's one fair try.
function flyRush(length = 'sprint') {
  if (G.started && !G.gameOver) return;
  if (!G.rush.unlocked(length)) { // the title card's buttons are disabled until then; this is for keys and pads
    G.ui.notify(`🔒 Boss Rush ${length === 'marathon' ? 'Marathon ' : ''}unlocks once you've beaten ${RUSH_UNLOCK[length]} different bosses in normal flights (${G.rush.beaten.length} so far).`, 'warn', 4, 2);
    return;
  }
  if (!G.started) start(true);
  G.daily.end();
  G.campaign.end();
  resetRun(0);
  G.rush.begin(length);
  G.mutators.showBadge(); // a rush flies without mutators
  const best = G.rush.records[G.rush.length]?.best;
  G.ui.notify(`💀 Boss Rush: ${G.rush.total} bosses back to back. The clock runs while a boss is up.${best ? ` Your best: ${fmtTime(best)}.` : ''}`, 'info', 5, 2);
}

// Campaign (the title card's 📖 CAMPAIGN map, NEXT CHAPTER / RETRY CHAPTER on the Game Over card): a fresh run in the
// chapter's land, washed out until you paint it back (campaign.js). No Continue: a chapter is short, retry it instead.
function flyCampaign(i = 0, hard = false) {
  if (G.started && !G.gameOver) return;
  const ch = CHAPTERS[i];
  if (!ch || !G.campaign.unlocked(i, hard)) { G.ui.notify(ch?.soon ? `📖 Chapter ${i + 1} is coming soon.` : `🔒 Clear chapter ${i} first.`, 'warn', 3, 2); return; }
  const flip = G.started && G.zones.index !== zoneOf(ch); // on to another land: the old one turns over like a page (pageflip.js)
  if (flip) G.pageflip.play(); // before the new land is built, so the page shows the old one
  if (!G.started) start(true);
  G.daily.end();
  G.rush.end();
  G.campaign.end();
  resetRun(zoneOf(ch));
  G.campaign.begin(i, hard);
  G.mutators.showBadge(); // a chapter flies without mutators
  G.ui.banner(`${hard ? '🔥 HARD · ' : ''}CHAPTER ${i + 1}: ${ch.title.toUpperCase()}`, hard ? [...ch.intro, 'Hard mode: enemies aim where you are going. Keep weaving.'] : ch.intro, 7);
  if (!ch.siege) setTimeout(() => { if (G.campaign.on && G.campaign.index === i) G.ui.notify('🎨 Fly over the gray land to paint it. Paint 25% to open the first objective.', 'info', 6, 2); }, 7500);
}

// The Game Over card's second button: out of a Daily Flight, a Boss Rush or a chapter into a free flight, or into today's Daily Flight.
function switchMode() {
  if (!G.gameOver) return;
  if (G.rush.on) { G.rush.end(); return flyAgain(); }
  if (G.campaign.on) { G.campaign.end(); return flyAgain(); }
  if (!G.daily.on) return flyDaily();
  G.daily.end();
  flyAgain();
}

// "Continue": only once the journey got past zone 1. Back in Meadowlands on lap 1 it would just be Fly again.
const canContinue = () => !G.daily.on && !G.rush.on && !G.campaign.on && (G.zones.index > 0 || G.zones.lap > 1); // a Daily Flight is one fair try: no Continue
function continueRun() { if (canContinue()) flyAgain(true); }

function setPaused(v) {
  if (!G.started || G.gameOver) return;
  G.paused = v;
  if (!v) G.input.clearQueued(); // nor one pushed while paused
  if (!v) { G.worldmap.close(); G.stickers.close(); } // a pad's B or the touch button can resume with a panel open
  else { G.worldmap.flush(); G.stickers.flush(); }
  $('pause').classList.toggle('hidden', !v);
  if (v) $('pause-quip').textContent = pick(T.pause);
  G.audio.setEngine(0, !v);
  G.audio.music?.duck(v);
}

// 🏠 MAIN MENU (pause card, Game Over card): back to the title card. A run left mid-flight ends where it stands: what
// it banked (best run, coins, finds) is saved, and nothing is recorded as a Daily Flight, rush or chapter try. The next
// take-off from the title card starts fresh, as on boot.
function toTitle() {
  if (!G.started || G.photo.active) return;
  if (!G.gameOver) G.progress.save();
  G.relax = false; // straight off, no "back to the action" toast
  document.body.classList.remove('relax');
  $('relax-btn').querySelector('.ico').textContent = '☁️';
  $('relax-btn').querySelector('.lbl').textContent = 'Relax Mode';
  G.daily.end(); G.rush.end(); G.campaign.end();
  resetRun(0);
  G.started = false;
  G.paused = true;
  $('pause').classList.add('hidden');
  $('relax-btn').classList.add('hidden');
  G.audio.setEngine(0, false);
  G.audio.music?.duck(false);
  G.audio.music?.setMood('menu'); // the title card's own tune again
  G.progress.showBest();
  G.zones.showFurthest();
  G.hangar.refresh(); G.achievements.refresh(); G.bossbook.refresh(); G.rush.refresh(); G.campaign.refresh(); G.postcards.refresh(); G.daily.refresh();
  $('title').classList.remove('hidden');
  $('start').focus();
}

// Photo mode (V, 📷 on the pause card, Y on a paused pad): a frozen world, a free camera, no HUD, one-key snapshots.
G.photo = new PhotoMode(G, setPaused);
$('photo-btn').addEventListener('click', (e) => { e.currentTarget.blur(); G.photo.enter(); });
$('start').addEventListener('click', start);
$('resume').addEventListener('click', () => setPaused(false));
$('pause-menu').addEventListener('click', toTitle);
$('go-menu').addEventListener('click', toTitle);
$('t-pause').addEventListener('click', () => setPaused(true));
$('again').addEventListener('click', () => flyAgain());
// The run recap's count-up: a tap on the tiles or any key on the Game Over card skips to the final numbers.
$('go-recap').addEventListener('pointerdown', () => G.recap.finish());
addEventListener('keydown', () => { if (G.gameOver) G.recap.finish(); }, true);
$('continue').addEventListener('click', continueRun);
$('daily').addEventListener('click', flyDaily);
$('rush-sprint').addEventListener('click', () => flyRush('sprint'));
$('rush-marathon').addEventListener('click', () => flyRush('marathon'));
$('go-mode').addEventListener('click', switchMode);
$('relax-btn').addEventListener('click', (e) => { setRelax(!G.relax); e.currentTarget.blur(); }); // blur: Space must keep shooting, not re-click
installDesktop(); // desktop (Electron) build only: Quit and Fullscreen buttons on the title and pause cards
if (desktop) audioUp(); // the desktop build lets audio play without a first input: the menu music starts at boot
G.input.on('KeyR', () => setRelax(!G.relax));
G.input.on('KeyV', () => G.photo.enter()); // leaving is photomode.js's own (it holds the keyboard)
const flyAgainKey = () => { if (performance.now() - overAt >= KEY_LOCK_MS) flyAgain(); }; // flyAgain: only on the Game Over card
// Enter and Space press the focused card button (the keys' own default is blocked so Space can shoot).
const focused = () => document.activeElement?.id;
const cardKey = () => {
  if (!G.started && focused() === 'campaign') return G.campaign.open();
  if (!G.started) return focused() === 'daily' ? flyDaily() : focused() === 'rush-sprint' ? flyRush('sprint') : focused() === 'rush-marathon' ? flyRush('marathon') : start();
  if (performance.now() - overAt < KEY_LOCK_MS) return;
  if (focused() === 'go-mode') switchMode(); else if (focused() === 'continue') continueRun(); else flyAgain();
};
// Flight School (tutorial.js): Enter, B or the card's button skips it.
// Enter waits out the lesson's first LESSON.skipLock s: the Enter that started the flight mustn't skip it unseen.
const skipLesson = (key = false) => {
  const L = G.objectives.current;
  if (!G.started || G.paused || G.gameOver || !L?.lesson) return false;
  if (!key || L.t >= LESSON.skipLock) G.objectives.endLesson(true);
  return true;
};
$('lesson-skip').addEventListener('click', (e) => { e.currentTarget.blur(); skipLesson(); });
G.input.on('Enter', () => { if (!skipLesson(true)) cardKey(); });
G.input.on('Space', () => { if (G.gameOver || (!G.started && ['daily', 'rush-sprint', 'rush-marathon', 'campaign'].includes(focused()))) cardKey(); });
G.input.on('KeyC', () => { if (performance.now() - overAt >= KEY_LOCK_MS) continueRun(); }); // the same key lock
G.input.on('KeyP', () => setPaused(!G.paused));
G.input.on('Escape', () => setPaused(!G.paused));
G.input.on('KeyM', () => { G.ui.notify(G.audio.toggleMute() ? 'Muted. The engine is now imaginary.' : 'Sound on. Vroom.', 'info', 2); saveSettings(); });
G.input.on('KeyN', () => { if (G.audio.music) G.ui.notify(G.audio.music.toggle() ? 'Music on. Breathe in. Fly calmly.' : 'Music off. Just you and the wind.', 'info', 2); saveSettings(); });
G.input.on('KeyI', () => { G.input.invert = !G.input.invert; G.ui.notify(G.input.invert ? 'Pitch inverted: W dives, like a real pilot.' : 'Pitch normal: W climbs, like a sensible person.', 'info', 3); saveSettings(); });
// Gamepad: the same actions as the keys above (src/input.js has the full mapping).
G.input.on('PadA', () => { if (!G.started) start(); else if (G.gameOver) flyAgainKey(); else if (G.paused) setPaused(false); });
G.input.on('PadStart', () => { if (!G.started) start(); else if (G.gameOver) flyAgainKey(); else setPaused(!G.paused); });
G.input.on('PadB', () => { if (G.paused) setPaused(false); else skipLesson(); });
G.input.on('PadY', () => { if (!G.started) flyDaily(); else if (!G.gameOver) { if (G.paused) G.photo.enter(); } else if (performance.now() - overAt >= KEY_LOCK_MS) (G.daily.on || G.rush.on || G.campaign.on ? switchMode() : continueRun()); }); // Y: Daily Flight on the title, Photo Mode on the pause card, Continue (or Free Flight after a daily) on Game Over
G.input.on('PadView', () => G.input.handlers.KeyI?.());
G.input.onPad = (on) => {
  if (on) G.ui.notify('🎮 Controller ready. Left stick flies, RT shoots, LT boosts, right stick for stunts, View inverts.', 'info', 4);
  else if (G.started && !G.paused && !G.gameOver) { setPaused(true); G.ui.notify('🎮 Controller disconnected. Paused until you are back.', 'warn', 4); }
  else G.ui.notify('🎮 Controller disconnected.', 'warn', 3);
};
addEventListener('visibilitychange', () => { if (document.hidden && G.started && !G.paused) setPaused(true); });

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  G.fx.resize();
});

const clock = new THREE.Clock();
function frame() {
  requestAnimationFrame(frame);
  // At most 0.05 s a frame, and never negative: a clock that jumps back (a test's fake clock) mustn't run time backwards.
  const dt = THREE.MathUtils.clamp(clock.getDelta(), 0, 0.05);
  G.devmenu.update();
  G.input.poll(); // gamepad buttons work on the title, pause and game over cards too
  G.achievements.tick(dt); // unlock toasts slide in and out on real time, paused or not
  if (G.paused) {
    if (!G.started) titleCamera(dt);
    G.photo.update(dt); // photo mode flies its own camera while the world holds still
    G.terrain.update(G.player.pos, 1);
    G.sky.update(dt);
    G.audio.update();
  } else if (G.hitStop > 0) G.hitStop -= dt; // hit-stop on a kill (enemies.js HIT_STOP): hold the frame a beat
  else step(dt);
  renderer.render(G.portals.active ? G.portals.scene : scene, camera); // the Prism Vault is its own scene
}

function step(dt) {
  G.time += dt;
  const input = G.input.state(dt);
  const p = G.player;
  const scoreBefore = G.score;
  if (G.portals.active) input.shoot = input.missile = false; // nothing to shoot in the Prism Vault
  G.engine.update(dt, input); // before the plane: it flies on what this says
  p.update(dt, input);
  G.damage.update(dt); // after the plane: it shakes the model on a sputter
  // In the Prism Vault (portals.js) the world holds still: only the plane, the vault, the camera and the HUD run.
  if (G.portals.active) {
    G.portals.update(dt);
    p.events.length = 0;
    G.fx.update(dt);
    G.rewards.update(dt);
    updateCamera(dt);
    G.ui.update(dt);
    engineSound(p);
    G.audio.update();
    return;
  }
  G.missiles.update(dt, input);
  G.pullup.update(dt);
  G.terrain.update(p.pos, G.terrain.stale ? 4 : 2);
  G.enemies.update(dt);
  G.aces.update(dt); // after the enemies: it counts the aces they shot down this frame
  G.objectives.update(dt);
  G.persuasion.update(dt);
  G.powerups.update(dt);
  G.finds.update(dt);
  G.portals.update(dt);
  G.zones.update(dt);
  G.nextPortal.update(dt);
  G.secrets.update(dt);
  G.mutators.update(dt);
  G.achievements.update(dt); // reads this frame's player events, so before they're cleared
  G.recap.update(dt); // so does the run recap
  G.style.update(dt); // and the stunt combo meter
  G.postcards.update(dt); // after achievements: a dev-menu flight collects nothing
  G.worldmap.update(dt); // the land you're in, and the finds it gave you this frame
  p.events.length = 0;
  // Double Points: whatever was earned this frame counts twice.
  if (G.powerups.has('double') && G.score > scoreBefore) G.score += G.score - scoreBefore;
  G.mutators.award(G.score - scoreBefore); // run mutators: their bonus share on top
  G.progress.update(dt);
  G.fx.update(dt);
  G.rewards.update(dt);
  updateCamera(dt);
  G.sky.update(dt);
  G.ui.update(dt);
  engineSound(p); // wind: 0 at cruise, 1 at full boost
  G.audio.update();
}

// The engine hum (off while it's cut, see engine.js) and the wind: 0 at cruise, 1 at full boost; gliding, a soft hiss.
function engineSound(p) {
  const cut = G.engine.off, wind = THREE.MathUtils.clamp((p.speed - p.baseSpeed) / (0.7 * p.baseSpeed), 0, 1);
  G.audio.setEngine(p.speed / 100, !p.dead && !cut, cut ? Math.max(0.35, wind) : wind, !p.dead);
}

G.step = step; // console/debug: advance the simulation without rendering
G.setRelax = setRelax;
G.endRun = endRun;
G.flyAgain = flyAgain;
G.flyDaily = flyDaily;
G.flyRush = flyRush;
G.flyCampaign = flyCampaign;
frame();
