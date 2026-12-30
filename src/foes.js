// New land enemies with move sets of their own (David, Dec 29: "We need more enemies types, with cool move set, all
// of them needs to match the theme"). Each kind has its own move (`move`, run by Enemies.behave) and its own animation
// (`anim`, run by Enemies.animate), lives only in its own lands (TYPES `lands`, see enemies.js), and has a sticker
// (FOE_STICKERS, stickers.js).
//
// Batch 1:
// - Pinwheel Wasp (Meadowlands, Giant's Garden): hovers ahead, turns its back, spins up its pinwheel tail and fans a
//   gust ring at you that shoves you sideways (roll through it to shrug it off), then darts in to sting.
// - Copycat Crow (Meadowlands, Autumn Woods): flies ahead of you and slides the opposite way you turn (a mirror),
//   copies your barrel rolls (bullets miss it mid-roll), and every time you shoot it caws and shoots back.
// - Dust Bunnies (Autumn Woods, Haunted Hollow): a pack of fluff balls that hop about ahead and puff up to bump you.
//   Three or more roll together into a Dust Ball that chases you down; shoot it and it bursts back into bunnies.
// - Boomerang Beetle (Canyon Country, Lost Temple): winds up and throws a boomerang that sails out wide past you, swings
//   round behind you and comes back through your path on its way home. Shoot the boomerang to break it.
// - Pogo Cactus (Dune Sea, Salt Mirror): bounces on a spring towards your path, high enough to reach you, and sprays a
//   ring of needles at the top of each bounce.
//
// They roll their own dice (foeDice: models, moves, sparkle), so having them in the game can't shift the world's rolls.
// The smoke test keeps them out of the sky (window.__smokeNoFoes: Enemies.foesOff) while other systems are measured;
// their own check flies them.
import * as THREE from 'three';
import { waterLine } from './world.js';

// ---------- their own dice ----------
let seed = 0x5eed1e5 >>> 0;
const die = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
export function foeDice(fn) {
  const world = Math.random;
  if (world === die) return fn();
  Math.random = die;
  try { return fn(); } finally { Math.random = world; }
}
const rand = (a, b) => a + Math.random() * (b - a);

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);
const PI = Math.PI;
const PACE = 0.85; // enemies.js PACE: enemies (and their timers) run this fast to your 1
const flat = (p, out) => { out.copy(p.forward).setY(0); if (out.lengthSq() < 1e-6) out.set(0, 0, -1); return out.normalize(); };
const ground = (G, x, z, y) => Math.max(G.terrain.surfaceHeight(x, z, y), waterLine());

// ---------- model helpers (built only when one spawns, under foeDice) ----------
const lam = (c, extra = {}) => new THREE.MeshLambertMaterial({ color: c, flatShading: true, ...extra });
const basic = (c, extra = {}) => new THREE.MeshBasicMaterial({ color: c, ...extra });
const Sph = (r, w = 8, h = 6) => new THREE.SphereGeometry(r, w, h);
const Cyl = (rt, rb, h, s = 6) => new THREE.CylinderGeometry(rt, rb, h, s);
const Cone = (r, h, s = 7) => new THREE.ConeGeometry(r, h, s);
const Box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const Tor = (r, t, rs = 6, ts = 14) => new THREE.TorusGeometry(r, t, rs, ts);
function add(group, geo, mat, t = {}) {
  const o = new THREE.Mesh(geo, mat);
  o.position.set(t.x || 0, t.y || 0, t.z || 0);
  o.rotation.set(t.rx || 0, t.ry || 0, t.rz || 0);
  if (t.s) o.scale.set(...t.s);
  group.add(o);
  return o;
}
function eyes(g, ex, y, z, r, white = '#ffffff', pupil = '#111111') {
  return [-ex, ex].map((x) => {
    const eye = add(g, Sph(r, 8, 6), basic(white), { x, y, z });
    add(g, Sph(r * 0.5, 6, 4), basic(pupil), { x, y, z: z + r * 0.7 });
    return eye;
  });
}
// Angry eyebrows: two dark slabs tilted in over the eyes.
function brows(g, ex, y, z, w = 0.8, tilt = 0.45, color = '#1a1a1a') {
  const m = lam(color);
  return [-1, 1].map((sd) => add(g, Box(w, 0.22, 0.2), m, { x: sd * ex, y, z, rz: sd * tilt }));
}
function partyHat(g, y) {
  add(g, Cone(1.4, 3.5, 8), lam('#ff3ad0'), { y, rz: 0.2 });
  add(g, Sph(0.5, 5, 4), lam('#ffd23a'), { x: -0.35, y: y + 1.8 });
}
const own = (build) => (hat) => foeDice(() => build(hat));

// Face the model along `dir` (world), with an optional roll.
const look = (e, dir, roll = 0) => {
  if (dir.lengthSq() < 1e-6) return;
  e.mesh.lookAt(_d.copy(e.pos).add(dir));
  if (roll) e.mesh.rotateZ(roll);
};
// Steer towards a spot (world) at no more than `top` (enemy units).
const toward = (e, at, top, k, dt) => e.vel.lerp(_c.copy(at).sub(e.pos).multiplyScalar(1.5).clampLength(0, top), 1 - Math.exp(-dt * k));
// A shove that never pushes you into a hill or a wall, and never while you're landed or low (as Lady Hootrude's gust).
function shove(G, push, cap, decay) {
  const p = G.player, g = ground(G, p.pos.x, p.pos.z, p.pos.y);
  if (p.landed || p.invuln > 0 || p.pos.y - g < 15) return false;
  _d.copy(push).setY(0).normalize().multiplyScalar(25).add(p.pos);
  if (ground(G, _d.x, _d.z, p.pos.y) > p.pos.y - 6 || G.terrain.ceilingHeight(_d.x, _d.z, p.pos.y) < p.pos.y + 6) return false;
  p.gust.add(_d.copy(push).setY(0)).clampLength(0, cap);
  p.gust.y = 0;
  p.gustDecay = decay;
  return true;
}
// One line the first time something happens (per kind of news), then at most every `gap` s.
const news = (E, key, text, kind = 'bad', gap = 8) => {
  const G = E.G, N = (E.foeNews ||= {});
  if (N[key] > G.time) return;
  N[key] = G.time + gap;
  G.ui.notify(text, kind, 2.5, 0);
};

// =====================================================================================================================
// Pinwheel Wasp. hold: m ahead of you / off to the side / above it holds; every: s between gusts; spin: s winding up;
// band: the gust ring's speed (enemy units), reach (m), half width at the start, growth (m of width per m travelled),
// thick (m along its travel that counts as inside); push: the sideways shove (m/s, fading at decay/s), slow: speed lost;
// sting: s of the dart that follows, × its chase speed.
export const WASP = { hold: 180, side: 50, up: 10, every: [3, 4.5], spin: 1.1, range: 280, band: 200, reach: 260, width: 16, grow: 0.1, thick: 12, push: 36, cap: 42, decay: 2, slow: 6, sting: 2, stingK: 1.6, stingLead: 0.4, stop: 2, dazed: 1.4, bonus: 40 };

function buildWasp(hat) {
  const g = new THREE.Group(), yel = lam('#ffcf1f', { emissive: '#3a2800' }), blk = lam('#2a2422'), wing = lam('#dff4ff', { transparent: true, opacity: 0.55, side: THREE.DoubleSide });
  add(g, Sph(1.2, 8, 6), yel, { z: 1.9 }); // head
  eyes(g, 0.55, 0.35, 2.8, 0.42);
  brows(g, 0.55, 0.95, 2.9, 0.7, 0.5);
  for (const x of [-0.45, 0.45]) {
    add(g, Cyl(0.06, 0.06, 1.6, 4), blk, { x, y: 1.4, z: 2.4, rx: -0.6, rz: -x * 0.6 }); // antennae
    add(g, Sph(0.2, 5, 4), blk, { x: x * 1.9, y: 2, z: 2.9 });
  }
  add(g, Sph(1, 8, 6), blk, { z: 0.6 }); // thorax
  const abd = new THREE.Group(); abd.position.z = -1.3; g.add(abd);
  add(abd, Sph(1.5, 10, 8), yel, { z: -0.8, s: [1, 1, 1.4] }); // abdomen, striped
  for (const z of [-0.2, -1.1, -2]) add(abd, Cyl(1.52 - Math.abs(z + 1) * 0.35, 1.52 - Math.abs(z + 1) * 0.35, 0.38, 10), blk, { z: z - 0.2, rx: PI / 2 });
  const stinger = add(abd, Cone(0.35, 1.4, 6), basic('#ff3b30'), { y: -1.1, z: -2.2, rx: PI * 0.75 });
  // The pinwheel tail: four bright blades on a stick, spinning about the wasp's own length.
  const wheel = new THREE.Group(); wheel.position.set(0, 0.6, -3.6); abd.add(wheel);
  add(wheel, Cyl(0.12, 0.12, 1.4, 5), blk, { z: 0.6, rx: PI / 2 });
  const blades = ['#ff4a6a', '#3ab0ff', '#7ad84a', '#ffb03a'];
  blades.forEach((c, k) => {
    const b = add(wheel, new THREE.CircleGeometry(1.7, 3), lam(c, { side: THREE.DoubleSide, emissive: c, emissiveIntensity: 0.15 }), { rz: k * PI / 2 });
    b.position.set(Math.cos(k * PI / 2 + PI / 4) * 0.9, Math.sin(k * PI / 2 + PI / 4) * 0.9, 0);
  });
  add(wheel, Sph(0.35, 6, 5), lam('#ffffff'));
  g.userData.wings = [-1, 1].map((sd) => {
    const w = new THREE.Group(); w.position.set(sd * 0.6, 0.9, 0.6);
    add(w, Sph(1, 6, 4), wing, { x: sd * 1.6, s: [1.7, 0.08, 0.7] });
    add(w, Sph(0.8, 6, 4), wing, { x: sd * 1.2, z: -0.9, s: [1.2, 0.08, 0.5] });
    g.add(w);
    return w;
  });
  // The gust ring it fans out of its tail: lives in the wasp's own space (it faces away from you while it blows).
  const ring = add(g, Tor(1, 0.12, 5, 20), basic('#ffffff', { transparent: true, opacity: 0, depthWrite: false }), {});
  ring.visible = false;
  Object.assign(g.userData, { wheel, stinger, ring, abd });
  if (hat) partyHat(g, 2.6);
  return g;
}

function moveWasp(E, e, toP, dist, dt, steer) {
  const G = E.G, p = G.player, d = e.def, W = WASP, u = e.mesh.userData;
  const next = (s) => { e.state = s; e.stateT = 0; };
  e.lock ||= new THREE.Vector3();
  // Hits while it spins up (stop of them) jam the pinwheel: no gust, a dizzy wobble, a bonus.
  if (e.state === 'spin' && e.hp < (e.hp0 ?? e.hp)) e.jams = (e.jams || 0) + 1;
  e.hp0 = e.hp;
  if (e.state === 'spin' && e.jams >= W.stop) {
    next('dazed'); e.jams = 0; e.jammed = (e.jammed || 0) + 1;
    G.score += W.bonus;
    G.fx.popText(e.pos, `Jammed! +${W.bonus}`);
    G.fx.emit(e.pos, 16, { colors: ['#ffd23a', '#ffffff'], speed: 14, life: 0.7, size: 5 });
    G.audio.tone(900, 0.3, { type: 'square', vol: 0.05, slide: -700 });
  }
  if (e.state === 'dazed') {
    e.vel.multiplyScalar(Math.exp(-dt * 3));
    e.vel.y -= 6 * dt;
    if (e.stateT >= W.dazed) { next('idle'); e.cd = rand(...W.every); }
  } else if (e.state === 'spin') {
    e.vel.multiplyScalar(Math.exp(-dt * 5));
    e.lock.copy(toP).normalize().negate(); // back to you: the pinwheel faces you
    if (Math.random() < dt * 25) G.fx.emit(_a.copy(e.pos).addScaledVector(e.lock, -4), 1, { colors: ['#ffffff', '#fff3a0', '#bfefff'], speed: 10, life: 0.5, size: 3 });
    if (e.stateT >= W.spin) {
      next('gust');
      e.band = { from: e.pos.clone(), dir: toP.clone().normalize(), front: 0, hit: false, rolled: false };
      G.audio.noise(0.5, { vol: 0.08, freq: 700 });
    }
  } else if (e.state === 'gust') {
    e.vel.multiplyScalar(Math.exp(-dt * 5));
    const b = e.band;
    b.front += W.band * dt;
    if (!b.hit && !p.dead) {
      const rel = _a.subVectors(p.pos, b.from), along = rel.dot(b.dir), side = rel.addScaledVector(b.dir, -along);
      if (Math.abs(along - b.front) < W.thick && side.length() < W.width + b.front * W.grow) {
        b.hit = true;
        if (p.dodging) { b.rolled = true; E.nearMiss(); news(E, 'waspRoll', 'Rolled right through the gust!', 'good'); }
        else {
          // Sideways off your line (the way you already are off its line, or either way head-on), a little back.
          if (side.lengthSq() < 4) side.crossVectors(b.dir, Y);
          side.setY(0).normalize().multiplyScalar(W.push).addScaledVector(_b.copy(b.dir).setY(0).normalize(), W.push * 0.3);
          if (shove(G, side, W.cap, W.decay)) {
            e.shoves = (e.shoves || 0) + 1;
            p.speed = Math.max(p.baseSpeed * 0.6, p.speed - W.slow);
            G.shake?.(0.35, 0.25);
            G.fx.emit(p.pos, 14, { colors: ['#ffffff', '#fff3a0', '#bfefff'], speed: 22, life: 0.7, size: 4 });
            news(E, 'waspGust', 'Gusted! A Pinwheel Wasp blew you off course. Roll through the ring next time.');
          }
        }
      }
    }
    if (b.front >= W.reach) { next('sting'); e.lock.set(0, 0, 0); G.audio.tone(700, 0.25, { type: 'sawtooth', vol: 0.05, slide: 500 }); }
  } else if (e.state === 'sting') {
    steer(_a.copy(p.pos).addScaledVector(p.forward, p.speed * W.stingLead).sub(e.pos).normalize().multiplyScalar(E.chase(d) * W.stingK), 3);
    if (e.stateT >= W.sting || (e.contactCd || 0) > 1) { next('idle'); e.cd = rand(...W.every); }
  } else {
    const f = flat(p, _b), sd = e.seed > PI ? 1 : -1;
    _a.copy(p.pos).addScaledVector(f, W.hold).addScaledVector(_c.set(-f.z, 0, f.x), sd * W.side).setY(p.pos.y + W.up + Math.sin(e.t * 1.7) * 6);
    toward(e, _a, E.keepUp(d) * 1.2, 1.4, dt);
    e.cd -= dt;
    if (e.cd <= 0 && dist < W.range && !p.dead) { next('spin'); e.jams = 0; G.audio.tone(300, W.spin, { type: 'triangle', vol: 0.05, slide: 900 }); }
  }
}

function animWasp(E, e, dt) {
  const u = e.mesh.userData, s = e.state;
  const want = s === 'spin' ? 8 + 40 * Math.min(1, e.stateT / WASP.spin) : s === 'gust' ? 45 : 5;
  e.wheelV = (e.wheelV ?? 5) + (want - (e.wheelV ?? 5)) * (1 - Math.exp(-dt * 4));
  u.wheel.rotation.z += e.wheelV * dt;
  u.stinger.scale.setScalar(s === 'sting' ? 1.5 + 0.2 * Math.sin(e.t * 30) : 1);
  u.abd.rotation.x = s === 'sting' ? -0.5 : Math.sin(e.t * 3) * 0.08;
  if (s === 'spin' || s === 'gust') look(e, e.lock);
  else if (s === 'dazed') { look(e, flat(E.G.player, _a)); e.mesh.rotateZ(Math.sin(e.stateT * 12) * 0.6); }
  else if (e.vel.lengthSq() > 1) look(e, e.vel);
  // The gust ring, out of its tail (local -z: it faces away from you).
  const r = u.ring, b = e.band;
  r.visible = s === 'gust' && !!b;
  if (r.visible) {
    const sc = e.mesh.scale.x || 1, w = WASP.width + b.front * WASP.grow;
    r.position.set(0, 0, -b.front / sc);
    r.scale.setScalar(w / sc);
    r.material.opacity = 0.55 * (1 - b.front / WASP.reach);
    if (Math.random() < dt * 30) E.G.fx.emit(r.getWorldPosition(_a), 2, { colors: ['#ffffff', '#e8f8ff'], speed: 18, life: 0.4, size: 3 });
  }
}

// =====================================================================================================================
// Copycat Crow. ahead: m in front of you it flies; side: its resting offset (m); mirror: m it slides per rad/s you turn
// (the other way), up to slide m, wobbling wobble m across your nose; centre: s it holds dead ahead after it shoots;
// giveUp: s before it gets bored and flies off (leave: s it takes, then it's gone); near: closer than this it backs off; delay/gap: s before its answer and between the
// shots; shots, speed (enemy units), dmg, cool (s before it answers again); roll: s of its copied barrel roll.
export const CROW = { ahead: 85, side: 6, wobble: 14, centre: 0.7, giveUp: 20, leave: 4, up: 5, mirror: 70, slide: 48, near: 40, delay: 0.45, gap: 0.16, shots: 2, spread: 0.06, speed: 64, dmg: 7, cool: 2.4, range: 320, roll: 0.7 };

function buildCrow(hat) {
  const g = new THREE.Group(), feather = lam('#2a2a3a', { emissive: '#0a0a18' }), sheen = lam('#4a3a8a', { emissive: '#120a2a' }), beak = lam('#ffb020');
  add(g, Sph(1.5, 9, 7), feather, { s: [1, 0.9, 1.5] });
  add(g, Sph(1.1, 8, 6), feather, { y: 0.6, z: 1.9 }); // head
  add(g, Sph(0.8, 6, 5), sheen, { y: 0.2, z: 1.1, s: [1.2, 1, 1] }); // a purple sheen on the chest
  eyes(g, 0.45, 0.9, 2.8, 0.32, '#ffffff', '#c01818');
  brows(g, 0.45, 1.35, 2.9, 0.6, 0.55);
  add(g, Cone(0.4, 1.4, 5), beak, { y: 0.45, z: 3.4, rx: PI / 2 });
  const tail = new THREE.Group(); tail.position.z = -2; g.add(tail);
  for (const k of [-1, 0, 1]) add(tail, Box(0.5, 0.12, 2), feather, { x: k * 0.45, z: -0.8, ry: k * 0.25 });
  // A tiny top hat, slightly askew: it copies, but with style.
  const hatG = new THREE.Group(); hatG.position.set(0.2, 1.65, 1.8); hatG.rotation.z = -0.25; g.add(hatG);
  add(hatG, Cyl(0.9, 0.9, 0.12, 10), lam('#111111'));
  add(hatG, Cyl(0.55, 0.55, 1, 10), lam('#111111'), { y: 0.55 });
  add(hatG, Cyl(0.57, 0.57, 0.2, 10), lam('#c0392b'), { y: 0.2 });
  g.userData.wings = [-1, 1].map((sd) => {
    const w = new THREE.Group(); w.position.set(sd * 0.8, 0.5, 0.3);
    add(w, Box(3.2, 0.14, 1.5), feather, { x: sd * 1.7 });
    for (let k = 0; k < 3; k++) add(w, Box(0.5, 0.1, 1.6), sheen, { x: sd * (2.6 + k * 0.45), z: -0.4 - k * 0.15 });
    g.add(w);
    return w;
  });
  Object.assign(g.userData, { tail, beakTip: new THREE.Vector3(0, 0.45, 3.9) });
  if (hat) partyHat(g, 2.4);
  return g;
}

function moveCrow(E, e, toP, dist, dt) {
  const G = E.G, p = G.player, d = e.def, C = CROW, f = flat(p, _b);
  if (e.state === 'leave') {
    toward(e, _a.copy(e.pos).addScaledVector(f, 200).setY(e.pos.y + 120), E.keepUp(d) * 1.5, 1, dt);
    if (e.stateT >= C.leave) e.vanish = true;
    return;
  }
  if (e.t > (e.born ??= e.t) + C.giveUp) { e.state = 'leave'; e.stateT = 0; G.audio.tone(420, 0.3, { type: 'sawtooth', vol: 0.05, slide: -200 }); return; }
  // How fast you're turning (rad/s, left positive): it slides the other way.
  const yaw = Math.atan2(f.x, f.z);
  let turn = e.yaw0 === undefined ? 0 : yaw - e.yaw0;
  if (turn > PI) turn -= 2 * PI; else if (turn < -PI) turn += 2 * PI;
  e.yaw0 = yaw;
  const rate = dt > 0 ? turn / dt : 0;
  e.sd ??= e.seed > PI ? 1 : -1;
  e.held = Math.max(0, (e.held || 0) - dt);
  const rest = e.held > 0 ? 0 : e.sd * C.side + Math.sin(e.t * 0.7 + e.seed) * C.wobble - rate * C.mirror;
  e.slide = THREE.MathUtils.clamp((e.slide ?? 0) + (rest - (e.slide ?? 0)) * (1 - Math.exp(-dt * 2)), -C.slide, C.slide);
  const right = _c.set(-f.z, 0, f.x);
  const ahead = dist < C.near ? C.ahead * 1.6 : C.ahead;
  _a.copy(p.pos).addScaledVector(f, ahead).addScaledVector(right, -e.slide).setY(p.pos.y + C.up + Math.sin(e.t * 2.1) * 3);
  toward(e, _a, E.keepUp(d), 2.2, dt); // a boost leaves it behind
  // Your barrel roll: it rolls too, and while it rolls your bullets miss.
  e.rollT = Math.max(0, (e.rollT || 0) - dt);
  if (p.dodging && !e.rolledFor) { e.rolledFor = true; e.rollT = C.roll; e.rolls = (e.rolls || 0) + 1; G.audio.tone(500, 0.2, { type: 'triangle', vol: 0.04, slide: 300 }); }
  if (!p.dodging) e.rolledFor = false;
  e.shield = e.rollT > 0 ? 0 : 1;
  // You shoot: it shoots back (a caw, then two dark feathers at where you'll be).
  e.fireCd = Math.max(0, (e.fireCd || 0) - dt);
  e.seen ??= p.fired || 0;
  if ((p.fired || 0) > e.seen) {
    e.seen = p.fired || 0;
    if (e.fireCd <= 0 && dist < C.range && !p.dead && !e.answer) {
      e.answer = { n: C.shots, t: C.delay };
      e.fireCd = C.cool + C.delay;
      G.audio.tone(380, 0.18, { type: 'sawtooth', vol: 0.06, slide: -160 }); // caw
      e.caw = 0.3;
    }
  }
  e.caw = Math.max(0, (e.caw || 0) - dt);
  if (e.answer && (e.answer.t -= dt) <= 0) {
    e.mesh.updateMatrixWorld();
    const from = e.mesh.localToWorld(_a.copy(e.mesh.userData.beakTip));
    const lead = _d.copy(p.pos).addScaledVector(p.forward, p.speed * (dist / C.speed) * E.leadK()).sub(from);
    E.fireOrb(from, lead.applyAxisAngle(Y, (e.answer.n % 2 ? 1 : -1) * C.spread), C.speed, C.dmg, '#7a4aff', 0.9);
    e.answered = (e.answered || 0) + 1;
    if (--e.answer.n <= 0) { e.answer = null; e.held = C.centre; } else e.answer.t = C.gap;
    news(E, 'crowShoot', 'The Copycat Crow shoots back every time you shoot. Roll and it copies that too.', 'warn', 30);
  }
}

function animCrow(E, e, dt) {
  const p = E.G.player, u = e.mesh.userData;
  // Mirrors your bank, and spins round when it copies your roll.
  const roll = -(p.bank?.() || 0) + (e.rollT > 0 ? (1 - e.rollT / CROW.roll) * 2 * PI * (e.sd || 1) : 0);
  look(e, flat(p, _a), roll);
  u.tail.rotation.x = Math.sin(e.t * 4) * 0.15;
  e.mesh.scale.setScalar((e.radius / e.def.radius) * (1 + (e.caw || 0) * 0.5));
}

// =====================================================================================================================
// Dust Bunnies and the Dust Ball. ahead/ring: where the pack hops about; every: s between a bunny's lunges; puff: s it
// swells first; lunge: s of the lunge (× chase speed lungeK); merge: bunnies within `near` m of each other (at least
// `min`, while no Dust Ball is about and none has been for `rest` s) roll together over `gather` s into a Dust Ball
// with `hpPer` hit points a bunny (up to hpMax), its size growing with them; roll: the ball's top speed (× chase).
export const DUST = { ahead: 75, ring: 32, every: [3.5, 6], puff: 0.5, lunge: 1.6, lungeK: 1.4, near: 70, min: 3, rest: 6, gather: 1.3, first: 5, hpPer: 2, hpMax: 10, rollK: 1.25 };

function buildBunny(hat) {
  const g = new THREE.Group(), fluff = lam('#a8a4b0', { emissive: '#1a1820' }), fluff2 = lam('#8a8694');
  const body = new THREE.Group(); g.add(body);
  add(body, Sph(1.7, 7, 5), fluff);
  for (let k = 0; k < 7; k++) add(body, Sph(0.8, 5, 4), k % 2 ? fluff : fluff2, { x: Math.cos(k * 0.9) * 1.4, y: Math.sin(k * 1.7) * 1, z: Math.sin(k * 0.9) * 1.4 });
  for (const x of [-0.6, 0.6]) add(body, Sph(0.45, 5, 4), fluff, { x, y: 1.9, z: 0.2, s: [0.6, 1.8, 0.6] }); // little ears
  eyes(body, 0.55, 0.3, 1.5, 0.38);
  brows(body, 0.55, 0.85, 1.65, 0.6, 0.4);
  add(body, Sph(0.2, 5, 4), basic('#ff8aa8'), { y: -0.1, z: 1.75 }); // nose
  g.userData.body = body;
  if (hat) partyHat(g, 2.2);
  return g;
}
function buildDustBall(hat) {
  const g = new THREE.Group(), fluff = lam('#9a96a2', { emissive: '#161420' }), fluff2 = lam('#7a7684'), bits = lam('#c8b89a');
  const roll = new THREE.Group(); g.add(roll);
  add(roll, Sph(4, 9, 7), fluff);
  for (let k = 0; k < 16; k++) {
    const a = k * 2.399, y = 1 - (k / 15) * 2, r = Math.sqrt(1 - y * y);
    add(roll, Sph(1.5, 5, 4), k % 2 ? fluff : fluff2, { x: Math.cos(a) * r * 3.8, y: y * 3.8, z: Math.sin(a) * r * 3.8 });
  }
  // Odds and ends it picked up rolling about: a button, a crumb, a sock-coloured scrap.
  add(roll, Cyl(0.7, 0.7, 0.25, 8), lam('#e04a6a'), { x: 3.9, y: 1, rz: PI / 2 });
  add(roll, Box(0.8, 0.6, 0.6), bits, { x: -3.7, y: -1.5, z: 1 });
  add(roll, Box(1.6, 0.3, 0.9), lam('#4a8ad8'), { y: 4.1, z: -1, rx: 0.3 });
  // The face stays upright and looks where it rolls (the fluff tumbles round it).
  const face = new THREE.Group(); g.add(face);
  eyes(face, 1.3, 0.8, 4.1, 0.75);
  brows(face, 1.3, 1.9, 4.3, 1.3, 0.5);
  add(face, Box(1.6, 0.3, 0.3), basic('#2a1a2a'), { y: -0.8, z: 4.2 }); // a grumpy mouth
  Object.assign(g.userData, { roll, face });
  if (hat) partyHat(g, 4.5);
  return g;
}

function moveBunny(E, e, toP, dist, dt, steer) {
  const G = E.G, p = G.player, d = e.def, D = DUST, F = (E.foeState ||= {});
  const next = (s) => { e.state = s; e.stateT = 0; };
  if (e.state === 'gather') {
    // Its leader was shot (or the pack broke up): back to hopping.
    if (!F.leader || F.leader.dead || F.leader.state !== 'gather') { if (F.leader?.dead || e.stateT > D.gather + 1) { F.leader = null; next('idle'); e.cd = rand(...D.every); } }
    toward(e, F.at || e.pos, 60, 4, dt);
    e.spinT = (e.spinT || 0) + dt * 12;
    if (Math.random() < dt * 20) G.fx.emit(e.pos, 1, { colors: ['#a8a4b0', '#d8d4dc'], speed: 6, life: 0.6, size: 5 });
    if (F.leader === e && e.stateT >= D.gather) {
      const pack = E.list.filter((x) => x.type === 'dustBunny' && x.state === 'gather' && !x.dead);
      const at = (F.at || e.pos).clone(), n = pack.length;
      for (const x of pack) x.vanish = true;
      F.leader = null;
      if (n >= 2) {
        const ball = E.spawn('dustBall', at, { scale: 0.75 + 0.1 * Math.min(n, 6), quest: e.quest });
        ball.hp = Math.min(D.hpMax, D.hpPer * n);
        ball.wave = e.wave;
        F.merges = (F.merges || 0) + 1;
        G.fx.emit(at, 30, { colors: ['#a8a4b0', '#d8d4dc', '#7a7684'], speed: 25, life: 0.8, size: 7 });
        G.audio.noise(0.4, { vol: 0.1, freq: 400 });
        news(E, 'dustBall', 'The Dust Bunnies rolled into a Dust Ball! Shoot it and it falls apart again.', 'warn', 20);
      }
    }
    return;
  }
  if (e.state === 'puff') {
    e.vel.multiplyScalar(Math.exp(-dt * 6));
    if (e.stateT >= D.puff) next('lunge');
    return;
  }
  if (e.state === 'lunge') {
    steer(_a.copy(toP).normalize().multiplyScalar(E.chase(d) * D.lungeK), 3.5);
    if (e.stateT >= D.lunge) { next('idle'); e.cd = rand(...D.every); }
    return;
  }
  // Hopping about ahead of you, in a loose ring.
  const a = e.t * 0.9 + e.seed, f = flat(p, _b);
  _a.copy(p.pos).addScaledVector(f, D.ahead).add(_c.set(Math.cos(a) * D.ring, 4 + Math.abs(Math.sin(e.t * 3 + e.seed)) * 10, Math.sin(a) * D.ring));
  toward(e, _a, E.chase(d) * 1.2, 2, dt);
  e.cd -= dt;
  if (e.cd <= 0 && dist < 200 && !p.dead && !E.list.some((x) => x !== e && x.type === 'dustBunny' && x.state === 'puff')) {
    next('puff');
    G.audio.tone(900, 0.12, { type: 'triangle', vol: 0.04, slide: 400 });
  }
  // Roll together? Only one pack gathers at a time, never while a ball is about (or was, lately).
  const ballUp = E.list.some((x) => x.type === 'dustBall' && !x.dead);
  if (ballUp) F.ballAt = G.time;
  e.age = (e.age || 0) + dt;
  if (!F.leader && !ballUp && !e.fromSplit && G.time - (F.ballAt ?? -Infinity) > D.rest && e.age > D.first) {
    // (Bunnies out of a Dust Ball you shot down never roll up again.)
    const pack = E.list.filter((x) => x.type === 'dustBunny' && !x.dead && !x.fromSplit && x.state === 'idle' && x.pos.distanceTo(e.pos) < D.near);
    if (pack.length >= D.min) {
      F.leader = e;
      F.at = _a.set(0, 0, 0).clone();
      for (const x of pack) F.at.add(x.pos);
      F.at.multiplyScalar(1 / pack.length);
      for (const x of pack) { x.state = 'gather'; x.stateT = 0; }
    }
  }
}
function animBunny(E, e, dt) {
  const u = e.mesh.userData, k = e.state === 'puff' ? 1 + 0.5 * Math.min(1, e.stateT / DUST.puff) + 0.08 * Math.sin(e.stateT * 50) : 1;
  u.body.scale.setScalar(k);
  u.body.position.y = Math.abs(Math.sin(e.t * 6 + e.seed)) * 0.6;
  u.body.rotation.z = Math.sin(e.t * 5 + e.seed) * 0.2 + (e.spinT || 0);
  const pp = E.G.player.pos;
  e.mesh.lookAt(pp.x, e.pos.y, pp.z);
}

function moveDustBall(E, e, toP, dist, dt, steer) {
  const G = E.G, d = e.def;
  steer(_a.copy(toP).normalize().multiplyScalar(E.chase(d) * DUST.rollK * Math.min(1, 0.5 + e.stateT * 0.15)), 1.2);
  if (Math.random() < dt * 25) G.fx.emit(_a.copy(e.pos).addScaledVector(e.vel, -0.08), 1, { colors: ['#a8a4b0', '#8a8694', '#c8b89a'], speed: 5, life: 1, size: 8 });
  (E.foeState ||= {}).ballAt = G.time;
}
function animDustBall(E, e, dt) {
  const u = e.mesh.userData, v = e.vel, sp = v.length();
  if (sp > 1) {
    _a.copy(v).setY(0);
    if (_a.lengthSq() > 1e-4) e.mesh.lookAt(_d.copy(e.pos).add(_a));
    u.roll.rotation.x += (sp * dt) / (4 * (e.mesh.scale.x || 1));
  }
}

// =====================================================================================================================
// Boomerang Beetle. hold/side/up: where it waits ahead of you; every: s between throws; wind: s winding up; out: the
// boomerang's speed out and back (enemy units), wide (m beside you and behind it swings round), behind (m behind you);
// turn: how hard it homes on the way back (per s); outT/backT: s on each leg at most; r: its hit radius (m); dmg;
// regrow: s a beetle whose boomerang you broke goes without (it darts at you instead).
export const BEETLE = { hold: 150, side: 45, up: 18, every: [2.5, 4], wind: 0.8, range: 320, out: 105, wide: 55, behind: 50, turn: 1.2, outT: 3.5, backT: 3, homeT: 3, backLead: 1, r: 5, dmg: 12, regrow: 4, dart: 1.4 };

function buildBeetle(hat) {
  const g = new THREE.Group(), shell = new THREE.MeshPhongMaterial({ color: '#e8b830', emissive: '#4a3000', shininess: 80, flatShading: true });
  const dark = lam('#3a2a12'), green = lam('#2aa86a', { emissive: '#063a1a' });
  add(g, Sph(2.2, 10, 8), shell, { y: 0.4, s: [1, 0.7, 1.35] }); // the shell
  add(g, Box(0.15, 0.5, 5.6), dark, { y: 1.9 }); // the seam between the wing cases
  for (const sd of [-1, 1]) add(g, Sph(0.5, 6, 4), green, { x: sd * 1.1, y: 1.7, z: -0.6 }); // two jewel spots
  add(g, Sph(1.1, 8, 6), dark, { y: 0.2, z: 2.6 }); // head
  eyes(g, 0.5, 0.55, 3.4, 0.34, '#fff3a0', '#1a1a1a');
  brows(g, 0.5, 1.05, 3.5, 0.6, 0.5);
  for (const sd of [-1, 1]) add(g, Cone(0.25, 1.4, 5), dark, { x: sd * 0.4, y: 0.4, z: 3.9, rx: PI / 2, rz: sd * 0.4 }); // mandibles
  const legs = [];
  for (const z of [1.2, 0, -1.2]) for (const sd of [-1, 1]) legs.push(add(g, Box(1.8, 0.2, 0.2), dark, { x: sd * 2.2, y: -0.4, z, rz: sd * -0.5 }));
  // The boomerang, held up in one claw while it waits (it leaves the hand when thrown).
  const boom = buildBoomerang();
  const hand = new THREE.Group(); hand.position.set(1.8, 1.6, 1.4); g.add(hand); hand.add(boom);
  const wings = [-1, 1].map((sd) => {
    const w = new THREE.Group(); w.position.set(sd * 0.6, 1.2, 0.4);
    add(w, Sph(1, 6, 4), lam('#f0f4ff', { transparent: true, opacity: 0.4, side: THREE.DoubleSide }), { x: sd * 1.8, z: -0.5, s: [1.6, 0.06, 1] });
    g.add(w);
    return w;
  });
  Object.assign(g.userData, { legs, hand, boom, wings });
  if (hat) partyHat(g, 2.2);
  return g;
}
function buildBoomerang() {
  const b = new THREE.Group(), wood = lam('#c8743a', { emissive: '#3a1a00' }), paint = lam('#ff4a2a');
  for (const sd of [-1, 1]) {
    const arm = add(b, Box(3.2, 0.35, 0.9), wood, { x: sd * 1.2, z: 0.5, ry: sd * 0.6 });
    add(arm, Box(0.6, 0.4, 0.95), paint, { x: sd * 1.1 });
  }
  return b;
}

function moveBeetle(E, e, toP, dist, dt, steer) {
  const G = E.G, p = G.player, d = e.def, B = BEETLE, u = e.mesh.userData;
  const next = (s) => { e.state = s; e.stateT = 0; };
  if (e.thrown && !E.shots.includes(e.thrown)) e.thrown = null; // it hit you (or was cleared away): a fresh one in hand
  e.regrow = Math.max(0, (e.regrow || 0) - dt);
  u.boom.visible = !e.thrown && e.regrow <= 0;
  if (e.state === 'wind') {
    e.vel.multiplyScalar(Math.exp(-dt * 4));
    if (e.stateT >= B.wind) { throwBoomerang(E, e); next('idle'); e.cd = rand(...B.every); }
    return;
  }
  if (e.state === 'dart') {
    steer(_a.copy(toP).normalize().multiplyScalar(E.chase(d) * 1.5), 3);
    if (e.stateT >= B.dart || (e.contactCd || 0) > 1) next('idle');
    return;
  }
  const f = flat(p, _b), sd = e.seed > PI ? 1 : -1;
  _a.copy(p.pos).addScaledVector(f, B.hold).addScaledVector(_c.set(-f.z, 0, f.x), sd * B.side).setY(p.pos.y + B.up + Math.sin(e.t * 1.3) * 6);
  toward(e, _a, E.keepUp(d) * 1.2, 1.3, dt);
  e.cd -= dt;
  if (e.cd <= 0 && dist < B.range && !p.dead && !e.thrown) {
    if (e.regrow > 0) { next('dart'); e.cd = rand(...B.every); G.audio.tone(250, 0.3, { type: 'sawtooth', vol: 0.05, slide: 300 }); }
    else { next('wind'); G.audio.tone(420, B.wind, { type: 'triangle', vol: 0.05, slide: 600 }); }
  }
}

// The throw: a copy of the boomerang in its hand becomes a shot with its own flight (Enemies.updateShots runs `fly`):
// out wide past your side to a spot behind you, then back at you (homing a little), then home to the beetle.
function throwBoomerang(E, e) {
  const G = E.G, p = G.player, B = BEETLE, u = e.mesh.userData;
  e.mesh.updateMatrixWorld(true);
  const from = u.hand.getWorldPosition(new THREE.Vector3());
  const mesh = u.boom.clone();
  mesh.scale.setScalar(1.3 * (e.mesh.scale.x || 1));
  mesh.position.copy(from);
  G.scene.add(mesh);
  const f = flat(p, _b), toYou = _a.subVectors(p.pos, e.pos).setY(0), sd = (toYou.x * f.z - toYou.z * f.x) > 0 ? 1 : -1; // swing round on your side away from it
  // First wide of you (the side away from it), then round behind (flyBoomerang).
  _d.copy(p.pos).addScaledVector(_c.set(-f.z, 0, f.x), sd * B.wide * 1.3);
  const shot = { mesh, pos: mesh.position, vel: new THREE.Vector3().subVectors(_d, from).normalize().multiplyScalar(B.out), life: B.outT + B.backT + B.homeT, dmg: B.dmg, r2: B.r ** 2, noGround: true, owner: e, leg: 'out', legT: 0, sd, boomerang: true };
  shot.fly = (s, dt) => flyBoomerang(E, s, dt);
  E.shots.push(shot);
  e.thrown = shot;
  e.throws = (e.throws || 0) + 1;
  G.audio.noise(0.3, { vol: 0.06, freq: 1500 });
  news(E, 'beetle', 'Boomerang! It comes back... from behind you. Shoot it out of the air.', 'warn', 30);
}
function flyBoomerang(E, s, dt) {
  const G = E.G, p = G.player, B = BEETLE, e = s.owner;
  s.legT += dt;
  s.mesh.rotation.y += dt * 22; // spinning flat
  // A bright trail on the way back (it's coming from behind you), a faint one otherwise.
  if (Math.random() < dt * (s.leg === 'back' ? 60 : 25)) G.fx.emit(s.pos, s.leg === 'back' ? 2 : 1, { colors: s.leg === 'back' ? ['#ffffff', '#ffe14a', '#ff6a1a'] : ['#ffd23a', '#ff8a3a'], speed: 3, life: s.leg === 'back' ? 0.9 : 0.5, size: s.leg === 'back' ? 7 : 4 });
  // Your bullets break it.
  for (let b = p.bullets.length - 1; b >= 0; b--) {
    if (p.bullets[b].pos.distanceToSquared(s.pos) > (B.r + 2) ** 2) continue;
    p.removeBullet(b);
    G.fx.emit(s.pos, 20, { colors: ['#c8743a', '#ff4a2a', '#ffd23a'], speed: 25, life: 0.6, size: 5 });
    G.audio.tone(800, 0.15, { type: 'square', vol: 0.05, slide: -500 });
    G.score += 20;
    G.fx.popText(s.pos, 'Snap! +20');
    s.life = 0;
    if (e && !e.dead) { e.thrown = null; e.regrow = B.regrow; e.broken = (e.broken || 0) + 1; }
    return;
  }
  if (!e || e.dead) { s.fly = null; s.g = 30; s.noGround = false; s.life = Math.min(s.life, 2); return; } // its thrower's gone: it just falls
  const f = flat(p, _b);
  if (s.leg === 'out') {
    // Out wide past your side to a spot behind you.
    _a.copy(p.pos).addScaledVector(f, -B.behind).addScaledVector(_c.set(-f.z, 0, f.x), s.sd * B.wide);
    s.vel.lerp(_a.sub(s.pos).normalize().multiplyScalar(B.out), 1 - Math.exp(-dt * 2.5));
    _c.subVectors(s.pos, p.pos);
    if (s.legT > B.outT || _c.dot(f) < -B.behind * 0.4) { s.leg = 'back'; s.legT = 0; G.audio.tone(600, 0.6, { type: 'sine', vol: 0.04, slide: 700 }); }
  } else if (s.leg === 'back') {
    // Back through your path from behind, homing a little.
    const reach = s.pos.distanceTo(p.pos) / (B.out * 1.1);
    s.vel.lerp(_a.copy(p.pos).addScaledVector(p.forward, p.speed * reach * B.backLead).sub(s.pos).normalize().multiplyScalar(B.out * 1.1), 1 - Math.exp(-dt * B.turn));
    _c.subVectors(s.pos, p.pos);
    if (s.legT > B.backT || _c.dot(f) > 15) { s.leg = 'home'; s.legT = 0; }
  } else {
    s.vel.lerp(_a.copy(e.pos).sub(s.pos).normalize().multiplyScalar(B.out * 1.2), 1 - Math.exp(-dt * 4));
    if (s.pos.distanceToSquared(e.pos) < 36 || s.legT > B.homeT) { s.life = 0; e.thrown = null; e.catches = (e.catches || 0) + 1; }
  }
  const g = ground(G, s.pos.x, s.pos.z, s.pos.y) + 4;
  if (s.pos.y < g) { s.pos.y = g; if (s.vel.y < 0) s.vel.y = 0; }
  s.mesh.lookAt(_a.copy(s.pos).add(s.vel)); s.mesh.rotateX(PI / 2); s.mesh.rotateZ(s.legT * 22);
}
function animBeetle(E, e, dt) {
  const u = e.mesh.userData;
  u.legs.forEach((l, k) => { l.rotation.x = Math.sin(e.t * 9 + k) * 0.35; });
  u.hand.rotation.x = e.state === 'wind' ? -1.6 * Math.min(1, e.stateT / BEETLE.wind) : Math.sin(e.t * 2) * 0.15;
  u.boom.rotation.y += dt * (e.state === 'wind' ? 14 : 1.5);
  if (e.state === 'wind' && Math.random() < dt * 20) E.G.fx.emit(u.hand.getWorldPosition(_a), 1, { colors: ['#ffd23a', '#ffffff'], speed: 6, life: 0.4, size: 4 });
  if (e.state === 'wind') { const pp = E.G.player.pos; e.mesh.lookAt(pp.x, pp.y, pp.z); }
  else if (e.vel.lengthSq() > 1) look(e, e.vel);
}

// =====================================================================================================================
// Pogo Cactus (it hops only while it's in front of you, front: cosine off your nose, to land ahead m beyond where
// you'll be; sitting on its coiled spring it takes coilK × damage). sit: s it coils its spring (it shakes: here it comes); hop: s in the air; reach: m it hops at most (to
// where you'll be over the ground); high: its bounce's height range (m over the ground; it aims at your height);
// needles: in the ring at the top, at speed (enemy units) and dmg, aimed: extra ones at you; range: m it bothers.
export const POGO = { mid: 6, sit: 0.9, hop: 2, reach: 190, ahead: 50, front: 0.3, coilK: 2, high: [30, 90], needles: 10, aimed: 2, speed: 60, dmg: 9, range: 380, lead: 1.2 };

function buildCactus(hat) {
  const g = new THREE.Group(), green = lam('#3aa84a', { emissive: '#08240c' }), green2 = lam('#2a8a3a'), spine = lam('#fff6d8');
  const body = new THREE.Group(); g.add(body);
  add(body, Cyl(1.9, 2.1, 7, 9), green, { y: 6.5 });
  add(body, Sph(1.9, 9, 6), green, { y: 10 });
  for (let k = 0; k < 9; k++) add(body, Box(0.3, 7.4, 0.3), green2, { x: Math.cos(k * 0.7) * 1.95, y: 6.6, z: Math.sin(k * 0.7) * 1.95, ry: -k * 0.7 }); // ribs
  const arms = [-1, 1].map((sd) => {
    const a = new THREE.Group(); a.position.set(sd * 1.9, 6.5, 0); body.add(a);
    add(a, Cyl(0.8, 0.8, 2.2, 7), green, { x: sd * 1.1, rz: PI / 2 });
    add(a, Cyl(0.8, 0.8, 2.8, 7), green, { x: sd * 2.1, y: 1.3 });
    add(a, Sph(0.8, 7, 5), green, { x: sd * 2.1, y: 2.7 });
    return a;
  });
  for (let k = 0; k < 18; k++) add(body, Cone(0.1, 0.7, 3), spine, { x: Math.cos(k * 1.3) * 2.1, y: 4 + (k % 6) * 1.1, z: Math.sin(k * 1.3) * 2.1, rz: -Math.cos(k * 1.3) * 1.4, rx: Math.sin(k * 1.3) * 1.4 });
  const flower = new THREE.Group(); flower.position.y = 11.8; body.add(flower);
  for (let k = 0; k < 6; k++) add(flower, Sph(0.55, 5, 4), lam('#ff4a9a'), { x: Math.cos(k * PI / 3) * 0.7, z: Math.sin(k * PI / 3) * 0.7, s: [1, 0.4, 1] });
  add(flower, Sph(0.4, 5, 4), lam('#ffd23a'), { y: 0.2 });
  eyes(body, 0.75, 8.6, 1.85, 0.45);
  brows(body, 0.75, 9.3, 1.95, 0.8, 0.45);
  add(body, Box(1.2, 0.25, 0.3), basic('#14301a'), { y: 7.7, z: 1.95 }); // a flat, unimpressed mouth
  // The spring and the little flowerpot foot it bounces on.
  const spring = new THREE.Group(); g.add(spring);
  for (let k = 0; k < 5; k++) add(spring, Tor(1.3, 0.22, 5, 12), lam('#b8c0c8'), { y: 0.5 + k * 0.6, rx: PI / 2 });
  const pot = add(g, Cyl(1.8, 1.4, 1.2, 8), lam('#c8643a'), { y: 0.4 });
  if (hat) partyHat(g, 12.6);
  // Its middle is the enemy's position (hits and bumps are measured from there): the pot sits POGO.mid below it.
  const rig = new THREE.Group(); rig.position.y = -POGO.mid;
  rig.add(...g.children); g.add(rig);
  Object.assign(g.userData, { body, spring, arms, flower, pot });
  return g;
}

function moveCactus(E, e, toP, dist, dt) {
  const G = E.G, p = G.player, P = POGO;
  const next = (s) => { e.state = s; e.stateT = 0; };
  e.vel.set(0, 0, 0);
  if (e.state === 'idle') { next('sit'); e.from = e.pos.clone(); }
  if (e.state === 'sit') {
    e.pos.y = ground(G, e.pos.x, e.pos.z) - 0.3 + P.mid * (e.mesh.scale.x || 1);
    e.vulnerable = P.coilK; // coiling its spring, it's a soft target
    const front = -toP.dot(p.forward) / Math.max(dist, 1);
    if (e.stateT >= P.sit && dist < P.range && !p.dead && !e.quietBehind && front > P.front) {
      // Hop out ahead of where you'll be when it lands (over the ground), as high as you fly (within its range): it
      // stays in front of you, where your guns are, and never comes down on your tail.
      const from = e.pos.clone(), lead = _a.copy(p.pos).addScaledVector(flat(p, _b), (p.speed / PACE) * P.hop + P.ahead).sub(from).setY(0);
      const to = from.clone().add(lead.clampLength(0, P.reach));
      const g0 = ground(G, from.x, from.z), g1 = ground(G, to.x, to.z);
      e.hopA = from; e.hopB = to.setY(g1 - 0.3 + P.mid * (e.mesh.scale.x || 1));
      e.hopH = THREE.MathUtils.clamp(p.pos.y - Math.max(g0, g1) - P.mid, P.high[0], P.high[1]);
      e.sprayed = false;
      e.vulnerable = 1;
      next('hop');
      G.audio.tone(200, 0.35, { type: 'square', vol: 0.05, slide: 500 }); // boing
      G.fx.emit(from, 10, { colors: ['#e8c47a', '#c49a5a'], speed: 14, life: 0.7, size: 6, up: 10 });
    }
  } else if (e.state === 'hop') {
    const k = Math.min(1, e.stateT / P.hop);
    e.pos.lerpVectors(e.hopA, e.hopB, k);
    e.pos.y += 4 * e.hopH * k * (1 - k);
    // The spray at the top: a ring of needles, and a couple aimed at you.
    if (!e.sprayed && k >= 0.5) {
      e.sprayed = true;
      e.sprays = (e.sprays || 0) + 1;
      const from = _c.copy(e.pos).setY(e.pos.y + 3 * (e.mesh.scale.x || 1));
      for (let n = 0; n < P.needles; n++) {
        const a = (n / P.needles) * 2 * PI + e.seed;
        if (dist < P.range) E.fireOrb(from, _a.set(Math.cos(a), -0.12, Math.sin(a)), P.speed, P.dmg, '#d8ff8a', 0.7);
      }
      if (dist < P.range && !p.dead) for (let n = 0; n < P.aimed; n++) {
        const lead = _a.copy(p.pos).addScaledVector(p.forward, p.speed * (dist / P.speed) * E.leadK() * (n ? P.lead : 1)).sub(from);
        E.fireOrb(from, lead, P.speed * 1.1, P.dmg, '#d8ff8a', 0.8);
      }
      G.audio.tone(1200, 0.2, { type: 'square', vol: 0.05, slide: -700 });
      news(E, 'pogo', 'A Pogo Cactus! It sprays needles at the top of every bounce. Not a hugger.', 'warn', 30);
    }
    if (k >= 1) {
      next('sit');
      G.fx.emit(e.pos, 14, { colors: ['#e8c47a', '#c49a5a', '#ffffff'], speed: 18, life: 0.8, size: 7, up: 8 });
      G.audio.noise(0.15, { vol: 0.06, freq: 300 });
    }
  }
}
function animCactus(E, e, dt) {
  const u = e.mesh.userData, P = POGO;
  let squash = 1;
  if (e.state === 'sit') squash = 1 - 0.45 * Math.min(1, e.stateT / P.sit);
  else if (e.state === 'hop') { const k = e.stateT / P.hop; squash = k < 0.15 ? 1.5 : 1.15; }
  u.spring.scale.set(1, squash, 1);
  u.body.position.y = (squash - 1) * 3;
  u.body.rotation.z = e.state === 'sit' ? Math.sin(e.t * 40) * 0.04 * (e.stateT / P.sit) : Math.sin(e.t * 3) * 0.05;
  u.arms.forEach((a, k) => { a.rotation.z = (k ? -1 : 1) * (e.state === 'hop' ? 0.5 : 0.1 * Math.sin(e.t * 2 + k)); });
  u.flower.rotation.y += dt * 2;
  const pp = E.G.player.pos;
  e.mesh.lookAt(pp.x, e.pos.y, pp.z);
}

// =====================================================================================================================
// Batch 2.
// - Snowball Rumbler (Frozen Peaks, Hollow Peaks): rolls along the ground towards where you'll be, picking up snow
//   (bigger, tougher) as it goes, then crouches and leaps up at you.
// - Yo-Yo Spider (Crystal Caverns, Lost Temple): hangs on a glowing thread ahead of you and yo-yos down across your
//   path and back up, spitting a web glob at the bottom. Shoot the thread and it drops.
// - Lava Lamp Blob (Volcano Land): a slow glowing blob that lobs lava; shot down it splits into three blobs that merge
//   back into one if you leave them be (once).
// - Bubble Frog (Tropical Archipelago, Sunken Reef): puffs its cheeks and blows slow, drifting bubbles. One that gets
//   you holds you in a bubble (slow, a little hull); roll to pop it.
// - Ink Squid (Sunken Reef, Gas Giant): darts about ahead; come close and it squirts an ink cloud and jets off, then
//   fires ink darts back. Fly through the cloud and ink splats over your view for a moment.

// Shared materials for the bits that live in the world (threads, bubbles, ink), made once, when first needed.
const MATS = {};
const mat = (key, make) => (MATS[key] ||= make());

// Snowball Rumbler. roll: its speed over the ground (enemy units) small / fully grown; grow: s to full size (×big the
// size, up to hpMax hit points); ahead: s of your flight it rolls to meet; near/high: it leaps once you're within near
// m and no more than high m above it; crouch: s it squashes first (a crunch: here it comes); air: s of the leap,
// gravity g; rest: s before the next leap.
export const SNOW = { roll: [38, 58], grow: 8, big: 1.8, hpMax: 9, ahead: 2.5, near: 220, high: 120, crouch: 0.7, air: 1.6, g: 40, lead: 0.9, rest: 2 };

function buildSnowball(hat) {
  const g = new THREE.Group(), snow = lam('#f4f8ff', { emissive: '#1a2230' }), snow2 = lam('#dce6f4'), coal = lam('#1a1a1e');
  const roll = new THREE.Group(); g.add(roll);
  add(roll, Sph(3, 10, 8), snow);
  for (let k = 0; k < 12; k++) {
    const a = k * 2.399, y = 1 - (k / 11) * 2, r = Math.sqrt(1 - y * y);
    add(roll, Sph(1 + (k % 3) * 0.25, 6, 5), k % 2 ? snow : snow2, { x: Math.cos(a) * r * 2.8, y: y * 2.8, z: Math.sin(a) * r * 2.8 });
  }
  for (let k = 0; k < 5; k++) add(roll, Box(0.4, 0.4, 0.4), lam('#6a8a4a'), { x: Math.cos(k * 1.3) * 3, y: Math.sin(k * 2.1) * 2.6, z: Math.sin(k * 1.3) * 3, ry: k }); // pine needles it rolled over
  const face = new THREE.Group(); g.add(face);
  for (const x of [-0.9, 0.9]) add(face, Sph(0.42, 6, 5), coal, { x, y: 0.8, z: 2.9 });
  brows(face, 0.9, 1.5, 3.05, 0.9, 0.5);
  add(face, Cone(0.35, 1.8, 6), lam('#ff8a1f'), { y: 0.2, z: 3.6, rx: PI / 2 }); // carrot nose
  for (let k = 0; k < 5; k++) add(face, Sph(0.2, 4, 3), coal, { x: (k - 2) * 0.45, y: -0.8 - Math.abs(k - 2) * -0.12, z: 2.85 }); // a coal frown
  const scarf = add(face, Tor(2.7, 0.45, 6, 16), lam('#d83a4a'), { y: -1.6, rx: PI / 2 });
  const tails = add(face, Box(0.8, 2, 0.3), lam('#d83a4a'), { x: 1.4, y: -2.6, z: 2.1, rz: 0.3 });
  const arms = [-1, 1].map((sd) => add(face, Cyl(0.12, 0.18, 3.2, 4), lam('#5a3a22'), { x: sd * 3.4, y: 0.6, rz: sd * 1.1 })); // twig arms
  Object.assign(g.userData, { roll, face, arms, scarf, tails });
  if (hat) partyHat(g, 3.4);
  return g;
}
function moveSnowball(E, e, toP, dist, dt) {
  const G = E.G, p = G.player, S = SNOW, d = e.def;
  const next = (s) => { e.state = s; e.stateT = 0; };
  e.vel.set(0, 0, 0);
  e.size ??= 1;
  const r = () => d.radius * e.size * 0.75; // its middle sits this far over the ground
  if (e.state === 'leap') {
    e.jv.y -= S.g * dt;
    e.pos.addScaledVector(e.jv, dt);
    const g = ground(G, e.pos.x, e.pos.z, e.pos.y) + r();
    if (e.pos.y <= g && e.jv.y < 0) {
      e.pos.y = g;
      next('roll'); e.restT = S.rest;
      G.fx.emit(e.pos, 30, { colors: ['#ffffff', '#dce6f4', '#bfe4ff'], speed: 30, life: 0.9, size: 8, up: 15 });
      G.audio.noise(0.3, { vol: 0.1, freq: 250 });
      G.shake?.(dist < 60 ? 0.3 : 0.1, 0.2);
    }
    return;
  }
  if (e.state === 'crouch') {
    e.pos.y = ground(G, e.pos.x, e.pos.z) + r() * (1 - 0.3 * Math.min(1, e.stateT / S.crouch));
    if (e.stateT >= S.crouch) {
      // Up at where you'll be when it gets there.
      const at = _a.copy(p.pos).addScaledVector(p.forward, p.speed * S.air * S.lead);
      e.jv = new THREE.Vector3().subVectors(at, e.pos).multiplyScalar(1 / S.air);
      e.jv.y += 0.5 * S.g * S.air;
      e.leaps = (e.leaps || 0) + 1;
      next('leap');
      G.audio.tone(160, 0.4, { type: 'square', vol: 0.06, slide: 300 });
      G.fx.emit(e.pos, 20, { colors: ['#ffffff', '#dce6f4'], speed: 20, life: 0.7, size: 7, up: 12 });
    }
    return;
  }
  // Rolling: to where you'll be over the ground, faster and bigger as it goes (a bigger ball takes more hits).
  e.state = 'roll';
  const grown = Math.min(1, (e.rolled = (e.rolled || 0) + dt) / S.grow);
  const size = 1 + (S.big - 1) * grown;
  if (size > e.size + 0.05) { e.hp = Math.min(S.hpMax, e.hp + (size - e.size) * (S.hpMax - d.hp) / (S.big - 1)); e.size = size; }
  e.radius = d.radius * e.size;
  e.mesh.scale.setScalar(e.size);
  const aim = _a.copy(p.pos).addScaledVector(flat(p, _b), p.speed * S.ahead).sub(e.pos).setY(0);
  const sp = S.roll[0] + (S.roll[1] - S.roll[0]) * grown;
  // (A plane on the ground is left be: it stops short of you.)
  if (aim.lengthSq() > 1 && !(p.landed && Math.hypot(p.pos.x - e.pos.x, p.pos.z - e.pos.z) < 40)) e.pos.addScaledVector(aim.normalize(), sp * dt);
  (e.dir ||= new THREE.Vector3(0, 0, 1)).lerp(aim, 1 - Math.exp(-dt * 4)).normalize();
  e.spin = (e.spin || 0) + (sp * dt) / (3 * e.size);
  e.pos.y = ground(G, e.pos.x, e.pos.z) + r();
  if (Math.random() < dt * 20) G.fx.emit(_c.copy(e.pos).setY(e.pos.y - r()), 1, { colors: ['#ffffff', '#e8f2ff'], speed: 6, life: 0.8, size: 6, up: 4 });
  e.restT = Math.max(0, (e.restT || 0) - dt);
  const up = p.pos.y - e.pos.y, flatD = Math.hypot(p.pos.x - e.pos.x, p.pos.z - e.pos.z);
  if (e.restT <= 0 && !p.dead && !p.landed && !e.quietBehind && flatD < S.near && up > -10 && up < S.high) { next('crouch'); G.audio.noise(0.4, { vol: 0.07, freq: 600 }); news(E, 'snow', 'A Snowball Rumbler! When it crouches and crunches, it\'s about to leap. The longer it rolls, the bigger it gets.', 'warn', 30); }
}
function animSnowball(E, e, dt) {
  const u = e.mesh.userData;
  if (e.dir) e.mesh.lookAt(_d.copy(e.pos).add(e.dir));
  if (e.state === 'leap') u.roll.rotation.x += dt * 10;
  else u.roll.rotation.x = e.spin || 0;
  const sq = e.state === 'crouch' ? 1 - 0.25 * Math.min(1, e.stateT / SNOW.crouch) + 0.04 * Math.sin(e.stateT * 50) : 1;
  u.roll.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
  u.arms.forEach((a, k) => { a.rotation.z = (k ? -1 : 1) * (e.state === 'leap' ? 0.4 : 1.1 + Math.sin(e.t * 5 + k) * 0.25); });
  u.tails.rotation.z = 0.3 + Math.sin(e.t * 9) * 0.25;
}

// Yo-Yo Spider. Its thread hangs from one spot (the roof in a cave, else up m over your height), ahead m in front of
// you and up to side m off your line; once you're past it (behind m) it swings on to a new spot ahead (swing s).
// hang: m of thread it rests at below the spot; drop: m below your height its yo-yo reaches; trigger: it winds up
// when you're this far off (m, flat), so it crosses your height as you arrive; wind: s it spins up first (a glow, a
// whirr); down/up2: s of the drop and the climb; glob: its web glob at the bottom (speed, dmg); snip: m from the
// thread a bullet cuts it, +points.
export const YOYO = { ahead: 220, side: 6, sway: 3, up: 80, behind: 30, swing: 1.6, hang: 25, drop: 35, trigger: 55, wind: 0.6, down: 0.9, up2: 1.1, every: [1.2, 2.2], glob: 55, globDmg: 7, snip: 2.6, points: 25 };

function buildSpider(hat) {
  const g = new THREE.Group(), shell = lam('#5a3aa8', { emissive: '#1a0a3a' }), gem = lam('#9af4ff', { emissive: '#2a8a9a' }), leg = lam('#2a1a4a');
  add(g, Sph(2, 10, 8), shell, { s: [1, 0.85, 1.2] });
  add(g, Sph(1.3, 8, 6), shell, { z: 2.1, y: -0.2 });
  for (let k = 0; k < 4; k++) add(g, Cone(0.35, 1, 4), gem, { x: (k - 1.5) * 0.7, y: 1.7, z: -0.3 + (k % 2) * 0.4 }); // crystal spikes on its back
  const eyes2 = [];
  for (const [x, y] of [[-0.45, 0.3], [0.45, 0.3], [-0.8, -0.1], [0.8, -0.1]]) eyes2.push(add(g, Sph(0.28, 6, 4), basic('#ff4a6a'), { x, y, z: 3.2 }));
  brows(g, 0.45, 0.75, 3.25, 0.5, 0.5);
  const legs = [];
  for (const sd of [-1, 1]) for (let k = 0; k < 4; k++) {
    const l = new THREE.Group(); l.position.set(sd * 1.6, 0, 1.2 - k * 0.8); g.add(l);
    add(l, Box(2.4, 0.22, 0.22), leg, { x: sd * 1.2, y: 0.5, rz: sd * 0.6 });
    add(l, Box(0.22, 2.2, 0.22), leg, { x: sd * 2.3, y: -0.4 });
    legs.push(l);
  }
  const spool = add(g, Tor(0.7, 0.25, 6, 14), gem, { y: 2.1, rx: PI / 2 }); // where the thread comes out
  Object.assign(g.userData, { legs, spool, eyes2 });
  if (hat) partyHat(g, 2.6);
  return g;
}
function moveSpider(E, e, toP, dist, dt) {
  const G = E.G, p = G.player, Y2 = YOYO, d = e.def;
  const next = (s) => { e.state = s; e.stateT = 0; };
  e.vel.set(0, 0, 0);
  // The thread: a thin glowing line from its anchor (e.beam, cleared with the spider: Enemies.remove).
  if (!e.beam) {
    e.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 1, 4, 1), mat('thread', () => new THREE.MeshBasicMaterial({ color: '#c8f8ff', transparent: true, opacity: 0.85 })));
    G.scene.add(e.beam);
    e.anchor = e.pos.clone();
  }
  // A spot ahead of you (in a cave, on the roof) for its thread.
  const f = flat(p, _b);
  const spot = () => {
    _a.copy(p.pos).addScaledVector(f, Y2.ahead).addScaledVector(_c.set(-f.z, 0, f.x), rand(-Y2.side, Y2.side));
    _a.y = Math.min(G.terrain.ceilingHeight(_a.x, _a.z, p.pos.y) - 2, p.pos.y + Y2.up);
    return _a;
  };
  if (!e.placed) { e.placed = true; e.anchor.copy(spot()); }
  const past = _c.subVectors(e.anchor, p.pos).dot(f) < -Y2.behind || e.anchor.distanceTo(p.pos) > 480;
  if (e.state === 'swing') {
    // Swinging on to a new spot ahead, on a long thread (a quick arc through the air).
    e.anchor.lerp(e.to, 1 - Math.exp(-dt * 3));
    if (e.stateT >= Y2.swing) { next('idle'); e.cd = 0.5; }
  } else if (past && (e.state === 'idle' || e.state === 'up')) { next('swing'); e.to = spot().clone(); e.swings = (e.swings || 0) + 1; G.audio.tone(700, 0.4, { type: 'sine', vol: 0.04, slide: 500 }); }
  const top = e.anchor.y - Y2.hang, low = Math.max(p.pos.y - Y2.drop, ground(G, e.pos.x, e.pos.z, e.pos.y) + 8);
  let y = top;
  if (e.state === 'wind') {
    y = top + Math.sin(e.stateT * 30) * 0.6;
    if (e.stateT >= Y2.wind) { next('down'); G.audio.tone(900, Y2.down, { type: 'sine', vol: 0.05, slide: -700 }); }
  } else if (e.state === 'down') {
    const k = Math.min(1, e.stateT / Y2.down);
    y = top + (low - top) * (1 - (1 - k) * (1 - k)); // fast, easing in at the bottom
    if (k >= 1) {
      next('up');
      if (!p.dead && dist < 260) { E.fireOrb(e.pos, _a.subVectors(p.pos, e.pos).addScaledVector(p.forward, p.speed * 0.3), Y2.glob, Y2.globDmg, '#e8f8ff', 1.1); e.globs = (e.globs || 0) + 1; }
    }
  } else if (e.state === 'up') {
    const k = Math.min(1, e.stateT / Y2.up2);
    y = low + (top - low) * k * k;
    if (k >= 1) { next('idle'); e.cd = rand(...Y2.every); }
  } else if (e.state === 'swing') {
    y = top - 10 * Math.sin(Math.min(1, e.stateT / Y2.swing) * PI);
  } else {
    e.cd -= dt;
    const flatD = Math.hypot(p.pos.x - e.anchor.x, p.pos.z - e.anchor.z);
    if (e.cd <= 0 && flatD < Y2.trigger && !p.dead) { next('wind'); e.drops = (e.drops || 0) + 1; G.audio.tone(500, Y2.wind, { type: 'triangle', vol: 0.04, slide: 600 }); }
  }
  e.pos.set(e.anchor.x + Math.sin(e.t * 1.3 + e.seed) * Y2.sway, y, e.anchor.z + Math.cos(e.t * 1.1 + e.seed) * Y2.sway); // a gentle sway on its thread
  // Your bullets cut the thread (anywhere along it but on the spider itself): it drops, +points.
  _c.subVectors(e.anchor, e.pos);
  const len = _c.length();
  for (let b = p.bullets.length - 1; b >= 0 && len > 4; b--) {
    const bp = p.bullets[b].pos;
    _d.subVectors(bp, e.pos);
    const t = THREE.MathUtils.clamp(_d.dot(_c) / (len * len), 0, 1);
    if (t * len < e.radius + 2) continue; // that's the spider (Enemies.update counts it)
    if (_d.addScaledVector(_c, -t).lengthSq() > Y2.snip ** 2) continue;
    p.removeBullet(b);
    e.snipped = true;
    G.scene.remove(e.beam); e.beam.geometry.dispose(); e.beam = null;
    e.state = 'falling'; e.stateT = 0; e.vel.set(0, -10, 0);
    G.score += Y2.points;
    G.fx.popText(e.pos, `Snip! +${Y2.points}`);
    G.fx.emit(_d.copy(e.pos).addScaledVector(_c, t), 16, { colors: ['#c8f8ff', '#ffffff'], speed: 18, life: 0.6, size: 4 });
    G.audio.tone(1500, 0.12, { type: 'square', vol: 0.05, slide: -900 });
    news(E, 'snip', 'Snipped! Shoot a Yo-Yo Spider\'s thread and down it goes.', 'good', 30);
    return;
  }
}
function animSpider(E, e, dt) {
  const u = e.mesh.userData, pp = E.G.player.pos;
  e.mesh.lookAt(pp.x, e.pos.y, pp.z);
  u.legs.forEach((l, k) => { l.rotation.z = Math.sin(e.t * (e.state === 'wind' ? 30 : 6) + k) * 0.25; });
  u.spool.rotation.z += dt * (e.state === 'wind' ? 30 : 3);
  u.eyes2.forEach((o) => o.scale.setScalar(e.state === 'wind' ? 1.5 : 1));
  if (e.beam && e.anchor) {
    // Stretch the thread from the anchor down to its back.
    const from = e.anchor, to = _a.copy(e.pos).setY(e.pos.y + 2), mid = _b.addVectors(from, to).multiplyScalar(0.5), len = from.distanceTo(to);
    e.beam.position.copy(mid);
    e.beam.scale.set(1, Math.max(0.1, len), 1);
    e.beam.quaternion.setFromUnitVectors(Y, _c.subVectors(from, to).normalize());
    e.beam.visible = e.state !== 'falling';
  }
}

// Lava Lamp Blob. drift: how fast it floats at you (× its speed), hold: m it keeps off; lob: s between lava lobs
// (speed, g, dmg); merge: s the little blobs it bursts into wait before flowing back together (all within near m),
// once (blobs that merged once burst for good).
export const LAVA = { hold: 90, lob: [2.5, 3.5], lobSpeed: 55, lobUp: 22, lobG: 25, lobDmg: 12, merge: 5, near: 90, gather: 1.2, hpPer: 2 };

function buildLavaBlob(hat, small = false) {
  const g = new THREE.Group(), goo = lam('#ff5a2a', { emissive: '#a8200a' }), goo2 = lam('#ffb03a', { emissive: '#a85a0a' }), glass = lam('#ffd8a8', { transparent: true, opacity: 0.25, depthWrite: false });
  const body = new THREE.Group(); g.add(body);
  const blobs = [];
  blobs.push(add(body, Sph(2.6, 10, 8), goo));
  for (let k = 0; k < (small ? 2 : 5); k++) blobs.push(add(body, Sph(0.8 + (k % 2) * 0.4, 7, 5), k % 2 ? goo2 : goo, { x: Math.cos(k * 1.9) * 2, y: Math.sin(k * 2.7) * 2, z: Math.sin(k * 1.9) * 2 }));
  add(body, Sph(3.4, 10, 8), glass); // a soft glow round it
  eyes(body, 0.8, 0.6, 2.35, 0.45, '#fff6d8', '#3a0a00');
  brows(body, 0.8, 1.25, 2.5, 0.7, 0.4, '#5a1000');
  add(body, Box(1.2, 0.25, 0.25), basic('#5a1000'), { y: -0.5, z: 2.5 });
  Object.assign(g.userData, { body, blobs });
  if (hat && !small) partyHat(g, 3.4);
  if (small) g.scale.setScalar(0.5);
  return g;
}
function moveLavaBlob(E, e, toP, dist, dt, steer) {
  const G = E.G, p = G.player, L = LAVA, d = e.def;
  const f = flat(p, _b);
  _a.copy(p.pos).addScaledVector(f, L.hold).setY(p.pos.y + Math.sin(e.t * 0.8) * 12);
  toward(e, _a, E.keepUp(d), 0.8, dt);
  e.cd = (e.cd ?? 2) - dt;
  if (e.cd <= 0 && dist < 320 && !p.dead) {
    e.cd = rand(...L.lob);
    e.squish = 0.5;
    const from = _c.copy(e.pos).setY(e.pos.y + 2);
    // A lob: at where you'll be, arcing up and over (it falls at lobG).
    const t = Math.max(0.6, dist / L.lobSpeed), aim = _a.copy(p.pos).addScaledVector(p.forward, p.speed * t * 0.85).sub(from).multiplyScalar(1 / t);
    aim.y += 0.5 * L.lobG * t;
    const s = E.fireOrb(from, aim, aim.length(), L.lobDmg, '#ff6a1a', 1.4);
    s.g = L.lobG;
    e.lobs = (e.lobs || 0) + 1;
    G.audio.tone(140, 0.3, { type: 'sine', vol: 0.06, slide: 220 }); // bloop
  }
  e.squish = Math.max(0, (e.squish || 0) - dt);
}
function moveBlobling(E, e, toP, dist, dt, steer) {
  const G = E.G, p = G.player, L = LAVA, d = e.def, F = (E.foeState ||= {});
  e.age = (e.age || 0) + dt;
  if (e.state === 'gather') {
    if (!F.lavaLeader || F.lavaLeader.dead) { F.lavaLeader = null; e.state = 'idle'; e.stateT = 0; return; }
    toward(e, F.lavaAt, 50, 4, dt);
    if (F.lavaLeader === e && e.stateT >= L.gather) {
      const pack = E.list.filter((x) => x.type === 'lavaBlobling' && x.state === 'gather' && !x.dead);
      for (const x of pack) x.vanish = true;
      F.lavaLeader = null;
      const blob = E.spawn('lavaBlob', F.lavaAt.clone(), { quest: e.quest });
      blob.hp = Math.min(LAVA.hpPer * pack.length, FOES.lavaBlob.hp);
      blob.splitGen = (e.splitGen || 1);
      blob.score = Math.round(FOES.lavaBlob.score / 2); // a second go pays half
      blob.wave = e.wave;
      F.lavaMerges = (F.lavaMerges || 0) + 1;
      G.fx.emit(blob.pos, 30, { colors: ['#ff5a2a', '#ffb03a', '#ffe14a'], speed: 22, life: 0.8, size: 7 });
      G.audio.tone(110, 0.5, { type: 'sine', vol: 0.07, slide: 120 });
      news(E, 'lavaMerge', 'The little blobs flowed back together! Finish them off quicker next time.', 'warn', 20);
    }
    return;
  }
  // Wobbling at you.
  steer(_a.copy(toP).normalize().multiplyScalar(E.chase(d)).add(_c.set(Math.sin(e.t * 3 + e.seed) * 8, Math.cos(e.t * 2) * 5, 0)), 1.5);
  // Flow back together: the little blobs of one split, if you leave at least two alive long enough (once).
  if (!F.lavaLeader && (e.splitGen || 1) < 2 && e.age > L.merge) {
    const pack = E.list.filter((x) => x.type === 'lavaBlobling' && !x.dead && x.state !== 'gather' && (x.splitGen || 1) < 2 && x.pos.distanceTo(e.pos) < L.near);
    if (pack.length >= 2) {
      F.lavaLeader = e;
      F.lavaAt = new THREE.Vector3();
      for (const x of pack) F.lavaAt.add(x.pos);
      F.lavaAt.multiplyScalar(1 / pack.length);
      for (const x of pack) { x.state = 'gather'; x.stateT = 0; }
    }
  }
}
function animLavaBlob(E, e, dt) {
  const u = e.mesh.userData, pp = E.G.player.pos;
  e.mesh.lookAt(pp.x, e.pos.y, pp.z);
  u.blobs.forEach((b, k) => { if (k) b.position.y += Math.sin(e.t * 1.5 + k) * dt * 1.2; });
  const sq = 1 + (e.squish || 0) * 0.5 * Math.sin((e.squish || 0) * 20);
  u.body.scale.set(1 / Math.sqrt(sq) + Math.sin(e.t * 2) * 0.05, sq + Math.cos(e.t * 2.3) * 0.05, 1 / Math.sqrt(sq));
  if (e.state === 'gather') u.body.rotation.y += dt * 8;
  if (Math.random() < dt * 8) E.G.fx.emit(e.pos, 1, { colors: ['#ff5a2a', '#ffb03a'], speed: 3, life: 0.6, size: 5, up: 4 });
}

// Bubble Frog. hold/side: where it bobs ahead of you; puff: s it puffs its cheeks (they swell: here they come);
// bubbles: how many, at speed (enemy units), homing (per s), life (s); trap: s a bubble holds you (slow: × your base
// speed at most, dmg once), unless you roll out of it; r: a bubble's hit radius (m).
export const BUBBLE = { hold: 140, side: 40, every: [3, 4.5], puff: 0.8, bubbles: 3, spread: 0.18, speed: 38, homing: 1.3, life: 5, trap: 1.4, slow: 0.45, dmg: 8, r: 7, range: 300 };

function buildFrog(hat) {
  const g = new THREE.Group(), skin = lam('#4ac84a', { emissive: '#0a3a0a' }), belly = lam('#d8f0a8'), dark = lam('#2a8a2a');
  add(g, Sph(2.4, 10, 8), skin, { s: [1.2, 0.85, 1.1] });
  add(g, Sph(1.8, 8, 6), belly, { y: -0.6, z: 0.8, s: [1.1, 0.7, 1] });
  for (const x of [-1.1, 1.1]) {
    add(g, Sph(0.9, 8, 6), skin, { x, y: 1.6, z: 1.2 }); // eye bumps on top
    add(g, Sph(0.65, 8, 6), basic('#ffffff'), { x, y: 1.75, z: 1.65 });
    add(g, Sph(0.32, 6, 4), basic('#111111'), { x, y: 1.8, z: 2.2 });
  }
  brows(g, 1.1, 2.55, 1.8, 0.8, 0.4, '#1a5a1a');
  for (let k = 0; k < 4; k++) add(g, Sph(0.35, 5, 4), dark, { x: Math.cos(k * 1.7) * 1.8, y: 1 + Math.sin(k) * 0.3, z: -1 + Math.sin(k * 1.7) });
  const cheeks = [-1, 1].map((sd) => add(g, Sph(0.9, 8, 6), lam('#ff9ac8', { emissive: '#3a0a1a' }), { x: sd * 1.9, y: 0.1, z: 1.6 }));
  const legs = [-1, 1].map((sd) => add(g, Sph(0.9, 6, 4), skin, { x: sd * 2.2, y: -1.4, z: -1, s: [1.4, 0.6, 2] }));
  // The bubble wand: a ring on a stick in one hand.
  const wand = new THREE.Group(); wand.position.set(2.6, 0.6, 1.4); g.add(wand);
  add(wand, Cyl(0.12, 0.12, 2.4, 4), lam('#ffd23a'), { y: 1.2 });
  const ring = add(wand, Tor(0.8, 0.14, 5, 14), lam('#ff6ad0'), { y: 3.2 });
  const film = add(wand, new THREE.CircleGeometry(0.75, 12), basic('#cfefff', { transparent: true, opacity: 0.4, side: THREE.DoubleSide }), { y: 3.2 });
  Object.assign(g.userData, { cheeks, legs, wand, ring, film });
  if (hat) partyHat(g, 2.6);
  return g;
}
function moveFrog(E, e, toP, dist, dt) {
  const G = E.G, p = G.player, B = BUBBLE, d = e.def;
  const next = (s) => { e.state = s; e.stateT = 0; };
  if (e.state === 'puff') {
    e.vel.multiplyScalar(Math.exp(-dt * 4));
    if (e.stateT >= B.puff) {
      next('idle'); e.cd = rand(...B.every);
      e.mesh.updateMatrixWorld(true);
      const from = e.mesh.userData.film.getWorldPosition(new THREE.Vector3());
      for (let k = 0; k < B.bubbles; k++) {
        const dir = _a.subVectors(p.pos, from).applyAxisAngle(Y, (k - (B.bubbles - 1) / 2) * B.spread);
        blowBubble(E, e, from, dir);
      }
      e.blown = (e.blown || 0) + 1;
      G.audio.tone(700, 0.4, { type: 'sine', vol: 0.05, slide: 500 });
      news(E, 'bubble', 'Bubble Frog! A bubble that catches you holds you still for a moment. Roll to pop out, or shoot the bubbles.', 'warn', 30);
    }
    return;
  }
  const f = flat(p, _b), sd = e.seed > PI ? 1 : -1;
  _a.copy(p.pos).addScaledVector(f, B.hold).addScaledVector(_c.set(-f.z, 0, f.x), sd * B.side).setY(p.pos.y + 8 + Math.abs(Math.sin(e.t * 1.6)) * 14); // hop, hop
  toward(e, _a, E.keepUp(d) * 1.2, 1.4, dt);
  e.cd -= dt;
  if (e.cd <= 0 && dist < B.range && !p.dead) { next('puff'); G.audio.tone(200, B.puff, { type: 'triangle', vol: 0.04, slide: 200 }); }
}
function animFrog(E, e, dt) {
  const u = e.mesh.userData, pp = E.G.player.pos;
  e.mesh.lookAt(pp.x, pp.y, pp.z);
  const puff = e.state === 'puff' ? Math.min(1, e.stateT / BUBBLE.puff) : 0;
  u.cheeks.forEach((c) => c.scale.setScalar(1 + puff * 1.2 + (puff > 0.8 ? Math.sin(e.t * 40) * 0.08 : 0)));
  u.legs.forEach((l, k) => { l.rotation.x = Math.sin(e.t * 3.2 + k) * 0.4; });
  u.wand.rotation.z = -0.3 + Math.sin(e.t * 2) * 0.15 - puff * 0.6;
  u.film.material.opacity = 0.25 + puff * 0.5;
}

// A bubble: a slow shot that homes a little; shoot it to pop it; one that gets you (unless you roll through it)
// holds you for BUBBLE.trap s.
function blowBubble(E, e, from, dir) {
  const G = E.G, B = BUBBLE;
  const m = new THREE.Mesh(mat('bubbleGeo', () => new THREE.SphereGeometry(3, 12, 8)), mat('bubble', () => new THREE.MeshLambertMaterial({ color: '#cfefff', emissive: '#4a8aff', transparent: true, opacity: 0.6, depthWrite: false })));
  m.userData.keep = true;
  m.position.copy(from);
  G.scene.add(m);
  const s = { mesh: m, pos: m.position, vel: dir.clone().normalize().multiplyScalar(B.speed), life: B.life, dmg: B.dmg, r2: B.r ** 2, bubble: true, noGround: true };
  s.fly = (sh, dt) => {
    const p = G.player;
    sh.vel.lerp(_a.subVectors(p.pos, sh.pos).normalize().multiplyScalar(B.speed), 1 - Math.exp(-dt * B.homing));
    sh.mesh.scale.setScalar(1 + Math.sin(sh.life * 6) * 0.06);
    // While a bubble holds you, the others pop harmlessly on it.
    if (E.foeState?.trap && sh.pos.distanceToSquared(p.pos) < (B.r + 6) ** 2) { sh.life = 0; G.fx.emit(sh.pos, 10, { colors: ['#ffffff', '#cfefff'], speed: 14, life: 0.4, size: 4 }); return; }
    for (let b = p.bullets.length - 1; b >= 0; b--) {
      if (p.bullets[b].pos.distanceToSquared(sh.pos) > (B.r - 1) ** 2) continue;
      p.removeBullet(b);
      sh.life = 0;
      G.fx.emit(sh.pos, 14, { colors: ['#ffffff', '#cfefff', '#9ad8ff'], speed: 18, life: 0.5, size: 4 });
      G.audio.pop?.();
      E.foePops = (E.foePops || 0) + 1;
      return;
    }
  };
  s.onHit = (sh, hurt) => { if (hurt) trapInBubble(E); };
  E.shots.push(s);
  return s;
}
// Held in a bubble: slow and floating up a little, a bubble round your plane, until it pops (time, or a roll).
function trapInBubble(E) {
  const G = E.G, p = G.player, B = BUBBLE, F = (E.foeState ||= {});
  if (F.trap) return; // held already: no longer
  const m = new THREE.Mesh(mat('bubbleGeo', () => new THREE.SphereGeometry(3, 12, 8)), mat('bubble', () => new THREE.MeshLambertMaterial({ color: '#cfefff', emissive: '#4a8aff', transparent: true, opacity: 0.6, depthWrite: false })));
  m.userData.keep = true;
  m.scale.setScalar(2.4 * (p.sizeScale || 1));
  G.scene.add(m);
  F.trap = { t: B.trap, mesh: m };
  F.trapped = (F.trapped || 0) + 1;
  G.audio.tone(400, 0.5, { type: 'sine', vol: 0.06, slide: 300 });
  news(E, 'trapped', 'Caught in a bubble! Barrel roll to pop out.', 'bad', 10);
}
// Every frame (Enemies.update, via foeTick): the bubble you're held in.
export function foeTick(E, dt) {
  const G = E.G, p = G.player, F = E.foeState;
  const T = F?.trap;
  if (T) {
    T.t -= dt;
    T.mesh.position.copy(p.pos);
    if (!p.dead && T.t > 0) { p.speed = Math.min(p.speed, p.baseSpeed * BUBBLE.slow); p.pos.y += 6 * dt; }
    if (T.t <= 0 || p.dodging || p.dead) {
      if (p.dodging && T.t > 0) F.rolledOut = (F.rolledOut || 0) + 1;
      G.scene.remove(T.mesh);
      G.fx.emit(p.pos, 24, { colors: ['#ffffff', '#cfefff', '#9ad8ff'], speed: 25, life: 0.6, size: 5 });
      G.audio.pop?.();
      F.trap = null;
    }
  }
  if (F?.ink) inkTick(E, dt);
}

// Ink Squid. ahead/ring: where it darts about; near: closer than this and it swells (swell s: here it comes), squirts
// (once per `every` s) and jets off
// (jet: s at × jetK its speed); cloud: the ink cloud's radius (m) and life (s); splat: s the ink stays on your view;
// darts: ink darts it fires back once it's clear (speed, dmg, gap s).
export const INK = { ahead: 120, ring: 40, near: 90, every: 7, swell: 0.4, jet: 1.1, jetK: 2.4, cloud: 22, cloudLife: 4, splat: 2, darts: 3, dartSpeed: 70, dartDmg: 7, gap: 0.2 };

function buildSquid(hat) {
  const g = new THREE.Group(), skin = lam('#c85ad8', { emissive: '#3a0a4a' }), spot = lam('#ff9af0'), dark = lam('#7a2a8a');
  const mantle = new THREE.Group(); g.add(mantle);
  add(mantle, Cone(1.9, 5, 9), skin, { z: -2, rx: -PI / 2 });
  add(mantle, Sph(1.9, 10, 8), skin, { s: [1, 1, 1.1] });
  for (const sd of [-1, 1]) add(mantle, Cone(1, 1.6, 3), dark, { x: sd * 1.4, z: -3.8, rz: sd * PI / 2, rx: -PI / 2 }); // fins
  for (let k = 0; k < 5; k++) add(mantle, Sph(0.3, 5, 4), spot, { x: Math.cos(k * 1.3) * 1.6, y: Math.sin(k * 1.3) * 1.6, z: -1 - k * 0.4 });
  eyes(g, 0.8, 0.4, 1.7, 0.5);
  brows(g, 0.8, 1.15, 1.9, 0.7, 0.4);
  // A little sailor cap.
  add(g, Cyl(1.2, 1.3, 0.8, 10), lam('#ffffff'), { y: 1.9, z: -0.3, rx: -0.3 });
  add(g, Cyl(1.35, 1.35, 0.2, 10), lam('#2a5ad8'), { y: 1.55, z: -0.2, rx: -0.3 });
  const arms = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * 2 * PI, arm = new THREE.Group(); arm.position.set(Math.cos(a) * 1.1, Math.sin(a) * 1.1, 1.4); g.add(arm);
    add(arm, Cyl(0.3, 0.1, 3, 5), skin, { z: 1.5, rx: PI / 2 });
    arms.push(arm);
  }
  Object.assign(g.userData, { mantle, arms });
  if (hat) partyHat(g, 2.6);
  return g;
}
function moveSquid(E, e, toP, dist, dt, steer) {
  const G = E.G, p = G.player, I = INK, d = e.def;
  const next = (s) => { e.state = s; e.stateT = 0; };
  e.inkCd = Math.max(0, (e.inkCd || 0) - dt);
  if (e.state === 'jet') {
    if (e.stateT >= I.jet) { next('idle'); e.darts = { n: I.darts, t: 0.3 }; }
    else { e.vel.copy(e.jetDir).multiplyScalar(E.keepUp(d) * I.jetK * (1 - e.stateT / I.jet * 0.6)); if (Math.random() < dt * 30) G.fx.emit(e.pos, 1, { colors: ['#2a1a3a', '#4a2a5a'], speed: 4, life: 1, size: 8 }); }
    return;
  }
  const f = flat(p, _b), a = e.t * 0.7 + e.seed;
  _a.copy(p.pos).addScaledVector(f, I.ahead).add(_c.set(Math.cos(a) * I.ring, Math.sin(a * 1.3) * 15, Math.sin(a) * I.ring * 0.5));
  // Darting: little pulses of speed (the mantle squeezes on each).
  e.pulse = (e.pulse || 0) + dt;
  const k = Math.max(0, Math.sin(e.pulse * 3));
  toward(e, _a, E.keepUp(d) * (0.8 + k * 0.8), 1.5, dt);
  if (e.darts && (e.darts.t -= dt) <= 0) {
    E.fireOrb(e.pos, _a.copy(p.pos).addScaledVector(p.forward, p.speed * (dist / I.dartSpeed) * E.leadK()).sub(e.pos), I.dartSpeed, I.dartDmg, '#3a1a4a', 0.8);
    e.shot = (e.shot || 0) + 1;
    if (--e.darts.n <= 0) e.darts = null; else e.darts.t = I.gap;
  }
  if (e.state === 'swell') {
    e.vel.multiplyScalar(Math.exp(-dt * 4));
    if (e.stateT < I.swell) return;
  } else {
    if (dist < I.near && e.inkCd <= 0 && !p.dead) { next('swell'); G.audio.tone(250, I.swell, { type: 'sine', vol: 0.05, slide: -120 }); }
    return;
  }
  {
    // Squirt: an ink cloud where it is, then off it jets, away from you and up.
    squirtInk(E, e.pos);
    e.inkCd = I.every;
    e.squirts = (e.squirts || 0) + 1;
    e.jetDir = _a.subVectors(e.pos, p.pos).setY(0).normalize().addScaledVector(Y, 0.4).addScaledVector(f, 1).normalize().clone();
    next('jet');
    G.audio.noise(0.3, { vol: 0.08, freq: 300 });
  }
}
function squirtInk(E, at) {
  const G = E.G, I = INK, F = (E.foeState ||= {});
  const g = new THREE.Group();
  for (let k = 0; k < 7; k++) {
    const m = new THREE.Mesh(mat('inkGeo', () => new THREE.SphereGeometry(1, 8, 6)), mat('ink', () => new THREE.MeshBasicMaterial({ color: '#1a0a24', transparent: true, opacity: 0.7, depthWrite: false })));
    m.userData.keep = true;
    m.position.set(Math.cos(k * 2.4) * 8, Math.sin(k * 1.7) * 6, Math.sin(k * 2.4) * 8);
    m.scale.setScalar(I.cloud * (0.45 + (k % 3) * 0.12));
    g.add(m);
  }
  g.position.copy(at);
  G.scene.add(g);
  (F.ink ||= []).push({ g, t: I.cloudLife, at: at.clone(), hit: false });
  G.fx.emit(at, 30, { colors: ['#1a0a24', '#3a1a4a', '#5a2a6a'], speed: 20, life: 1, size: 10 });
}
// The clouds fade; flying into one splats ink over your view (a dark overlay that fades: #foe-ink).
function inkTick(E, dt) {
  const G = E.G, p = G.player, F = E.foeState, I = INK;
  for (let i = F.ink.length - 1; i >= 0; i--) {
    const c = F.ink[i];
    c.t -= dt;
    c.g.scale.setScalar(1 + (I.cloudLife - c.t) * 0.12);
    if (!c.hit && !p.dead && p.pos.distanceTo(c.at) < I.cloud * c.g.scale.x) { c.hit = true; splatInk(E); }
    if (c.t <= 0) { G.scene.remove(c.g); F.ink.splice(i, 1); }
  }
  if (F.inkT > 0) {
    F.inkT -= dt;
    const el = document.getElementById('foe-ink');
    if (el) el.style.opacity = String(Math.max(0, Math.min(1, F.inkT / (I.splat * 0.5))));
  }
}
function splatInk(E) {
  const F = E.foeState, G = E.G;
  F.inkT = INK.splat;
  F.splats = (F.splats || 0) + 1;
  let el = document.getElementById('foe-ink');
  if (!el) {
    el = document.createElement('div');
    el.id = 'foe-ink';
    el.setAttribute('aria-hidden', 'true');
    Object.assign(el.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '5', opacity: '0', transition: 'opacity 0.15s' });
    document.body.appendChild(el);
  }
  // A few big blots round the edges and one off-centre: you can still see where you're going, just not all of it.
  const blot = (x, y, r) => `radial-gradient(circle at ${x}% ${y}%, rgba(26,10,36,0.92) 0, rgba(26,10,36,0.85) ${r}%, rgba(26,10,36,0) ${r + 6}%)`;
  el.style.background = [blot(8 + Math.random() * 15, 15 + Math.random() * 20, 16), blot(80 + Math.random() * 12, 70 + Math.random() * 20, 20), blot(30 + Math.random() * 40, 75 + Math.random() * 15, 12), blot(60 + Math.random() * 15, 20 + Math.random() * 15, 10)].join(',');
  el.style.opacity = '1';
  G.audio.noise(0.25, { vol: 0.1, freq: 200 });
  news(E, 'ink', 'Splat! Ink Squid ink. It wipes off in a moment.', 'bad', 10);
}
function animSquid(E, e, dt) {
  const u = e.mesh.userData, pp = E.G.player.pos;
  if (e.state === 'jet' && e.jetDir) look(e, _a.copy(e.jetDir).negate()); // tentacles first, away from you
  else e.mesh.lookAt(pp.x, pp.y, pp.z);
  const k = Math.max(0, Math.sin((e.pulse || 0) * 3)), sw = e.state === 'swell' ? Math.min(1, e.stateT / INK.swell) : 0;
  u.mantle.scale.set(1 - k * 0.15 + sw * 0.5, 1 - k * 0.15 + sw * 0.5, 1 + k * 0.2 - sw * 0.2);
  u.arms.forEach((a, i) => { a.rotation.x = Math.sin(e.t * 4 + i) * 0.4 + (e.state === 'jet' ? 0.6 : 0); a.rotation.y = Math.cos(e.t * 3 + i) * 0.3; });
}

// =====================================================================================================================
// Batch 3.
// - Wind-Up Knight (Princess Kingdom, Cloud Kingdom): a flying tin knight. It winds its key (faster and faster
//   ticks), jousts straight at you lance first, then runs down and wobbles. Its front is tin: bullets from the front
//   plink off. The key on its back is its weak spot.
// - Jack-in-the-Cloud (Cloud Kingdom, Sky Islands): a gift box on a little cloud that waits in your path. Fly close
//   and it rattles, then springs out on a coil to punch you. Its head, out on the spring, is its weak spot.
// - Ribbon Serpent (Princess Kingdom, Sky Islands): a long silk ribbon dragon that weaves round you. Its head can't be
//   hurt until you've shot off every ribbon segment behind it.
// - Gumball Gatling (Candy Kingdom): a gumball machine on chicken legs that runs along the ground, cranks up, and sprays
//   bouncing gumballs at you.
// - Marble Roller (Blockland): a big glass marble that rolls, bounces off the ground and the blocks like a pinball, and
//   kicks itself up at you.

// Wind-Up Knight. hold/side/up: where it waits ahead of you; wind: s winding its key; joust: its charge (s, speed in
// enemy units, at where you'll be); run: s it runs down after (wobbling, slow, its key unwinding); every: s between
// jousts.
export const KNIGHT = { hold: 160, side: 60, up: 12, wind: 1.4, joust: 1.6, speed: 150, run: 1.4, every: [2.5, 4], range: 340, keyMult: 2.5 };

function buildKnight(hat) {
  const g = new THREE.Group(), tin = new THREE.MeshPhongMaterial({ color: '#c8ccd8', emissive: '#22242c', shininess: 90, flatShading: true });
  const tin2 = new THREE.MeshPhongMaterial({ color: '#9aa0b0', emissive: '#16181e', shininess: 60, flatShading: true }), red = lam('#d83a4a'), gold = lam('#ffd23a', { emissive: '#4a3a00' });
  add(g, Cyl(1.6, 1.8, 3.2, 8), tin, { rx: PI / 2 }); // the tin body, lying along its flight
  add(g, Sph(1.5, 10, 8), tin, { z: 2.2, y: 0.6 }); // helmet
  add(g, Box(1.8, 0.35, 0.3), basic('#1a1a1e'), { y: 0.7, z: 3.6 }); // visor slit
  for (let k = 0; k < 4; k++) add(g, Box(0.15, 0.6, 0.15), tin2, { x: (k - 1.5) * 0.4, y: 0.25, z: 3.6 });
  const plume = add(g, Cone(0.5, 2.4, 6), red, { y: 2.4, z: 1.6, rx: -0.6 }); // a red plume
  add(g, Cyl(1.9, 1.9, 0.3, 10), red, { z: -0.4, rx: PI / 2 }); // a sash
  for (const z of [0.8, -0.8]) add(g, Tor(1.75, 0.12, 4, 14), gold, { z }); // rivet bands
  // The lance, out front, and a round shield on its arm.
  const lance = new THREE.Group(); lance.position.set(1.3, -0.2, 1); g.add(lance);
  add(lance, Cone(0.55, 7, 8), tin2, { z: 3.5, rx: PI / 2 });
  add(lance, Cyl(0.9, 0.9, 0.3, 10), gold, { z: 0.2, rx: PI / 2 });
  add(g, Cyl(1.4, 1.4, 0.3, 10), red, { x: -1.9, z: 0.6, rz: PI / 2 });
  add(g, Cyl(0.6, 0.6, 0.32, 10), gold, { x: -2, z: 0.6, rz: PI / 2 });
  // Little tin wings, and the big wind-up key on its back (the weak spot).
  g.userData.wings = [-1, 1].map((sd) => {
    const w = new THREE.Group(); w.position.set(sd * 1.5, 0.9, -0.4); g.add(w);
    add(w, Box(2.6, 0.12, 1.2), tin2, { x: sd * 1.3 });
    return w;
  });
  const key = new THREE.Group(); key.position.set(0, 1.9, -1); g.add(key);
  add(key, Cyl(0.18, 0.18, 1.2, 5), gold, { y: -0.3 });
  for (const sd of [-1, 1]) add(key, Tor(0.55, 0.16, 5, 10), gold, { x: sd * 0.6, y: 0.5, ry: PI / 2 });
  g.userData.parts = [{ obj: key, r: 1.2, mult: KNIGHT.keyMult, hp: Infinity }];
  Object.assign(g.userData, { key, lance, plume });
  if (hat) partyHat(g, 3.2);
  return g;
}
function moveKnight(E, e, toP, dist, dt, steer) {
  const G = E.G, p = G.player, K = KNIGHT, d = e.def;
  const next = (s) => { e.state = s; e.stateT = 0; };
  e.look ||= new THREE.Vector3(0, 0, 1);
  if (e.state === 'wind') {
    e.vel.multiplyScalar(Math.exp(-dt * 4));
    e.look.lerp(_a.copy(toP).normalize(), 1 - Math.exp(-dt * 6)).normalize();
    // Ticks, faster and faster.
    const rate = 4 + 14 * (e.stateT / K.wind);
    if (Math.floor(e.stateT * rate) !== Math.floor((e.stateT - dt) * rate)) G.audio.tone(1800, 0.03, { type: 'square', vol: 0.03 });
    if (e.stateT >= K.wind) {
      e.look.copy(_a.copy(p.pos).addScaledVector(p.forward, p.speed * (dist / K.speed) * E.leadK()).sub(e.pos).normalize());
      e.vel.copy(e.look).multiplyScalar(K.speed);
      e.jousts = (e.jousts || 0) + 1;
      next('joust');
      G.audio.tone(220, 0.5, { type: 'sawtooth', vol: 0.06, slide: 300 });
    }
  } else if (e.state === 'joust') {
    if (Math.random() < dt * 30) G.fx.emit(e.pos, 1, { colors: ['#ffffff', '#d8dce8', '#ffd23a'], speed: 4, life: 0.6, size: 5 });
    if (e.stateT >= K.joust || (e.contactCd || 0) > 1) next('run');
  } else if (e.state === 'run') {
    e.vel.multiplyScalar(Math.exp(-dt * 2));
    e.vel.y -= 8 * dt;
    if (e.stateT >= K.run) { next('idle'); e.cd = rand(...K.every); }
  } else {
    const f = flat(p, _b), sd = e.seed > PI ? 1 : -1;
    _a.copy(p.pos).addScaledVector(f, K.hold).addScaledVector(_c.set(-f.z, 0, f.x), sd * K.side).setY(p.pos.y + K.up + Math.sin(e.t * 1.2) * 6);
    toward(e, _a, E.keepUp(d) * 1.2, 1.3, dt);
    if (e.vel.lengthSq() > 1) e.look.lerp(_c.copy(e.vel).normalize(), 1 - Math.exp(-dt * 3)).normalize();
    e.cd -= dt;
    if (e.cd <= 0 && dist < K.range && !p.dead) { next('wind'); news(E, 'knight', 'A Wind-Up Knight! Its front is tin: bullets bounce off. Hit the key on its back, or dodge the joust and get behind it.', 'warn', 30); }
  }
  // Its tin front turns bullets (Enemies.guarded); running down, it's wide open.
  e.face = e.state === 'run' ? null : e.look;
}
function animKnight(E, e, dt) {
  const u = e.mesh.userData, K = KNIGHT;
  const spin = e.state === 'wind' ? 4 + 30 * (e.stateT / K.wind) : e.state === 'run' ? -6 : 2;
  u.key.rotation.y += spin * dt;
  u.plume.rotation.x = -0.6 + Math.sin(e.t * 6) * 0.15;
  // The last moments of the wind-up: its lance glints and its plume flares.
  const glint = e.state === 'wind' && e.stateT > K.wind - 0.45;
  u.lance.scale.setScalar(glint ? 1.25 + Math.sin(e.stateT * 50) * 0.1 : 1);
  u.plume.scale.setScalar(glint ? 1.6 : 1);
  if (glint && Math.random() < dt * 40) { e.mesh.updateMatrixWorld(); E.G.fx.emit(u.lance.localToWorld(_b.set(0, 0, 7)), 1, { colors: ['#ffffff', '#fff3a0'], speed: 6, life: 0.3, size: 5 }); }
  look(e, e.look || e.vel, e.state === 'run' ? Math.sin(e.stateT * 9) * 0.4 : e.state === 'wind' ? Math.sin(e.stateT * 40) * 0.05 : 0);
}

// Jack-in-the-Cloud. It waits at a spot ahead m in front of you (side m off your line, up m over your height) and
// drifts there; once you're past it, it floats on ahead. near: m (flat) and high m it pops at; rattle: s it shakes
// first (a wind-up ditty); reach: m its spring shoots out to, at you, out/back s; dmg of the punch (glove within hit m).
export const JACK = { ahead: 230, side: 12, up: 0, behind: 30, drift: 2, near: 75, high: 45, rattle: 0.7, reach: 45, out: 0.35, hold: 0.4, back: 0.6, hit: 7, dmg: 18, rest: 1.5, headMult: 2 };

function buildJack(hat) {
  const g = new THREE.Group(), puff = lam('#ffffff', { emissive: '#3a3a44' }), box = lam('#ff4a8a', { emissive: '#3a0a1a' }), ribbon = lam('#ffd23a', { emissive: '#3a2a00' });
  for (let k = 0; k < 7; k++) add(g, Sph(2.2 + (k % 3) * 0.5, 7, 5), puff, { x: Math.cos(k * 0.9) * 3, y: -3 + Math.sin(k * 2.1) * 0.5, z: Math.sin(k * 0.9) * 3 }); // its little cloud
  const crate = new THREE.Group(); g.add(crate);
  add(crate, Box(4, 4, 4), box);
  add(crate, Box(4.1, 4.1, 0.8), ribbon);
  add(crate, Box(0.8, 4.1, 4.1), ribbon);
  for (let k = 0; k < 6; k++) add(crate, Sph(0.35, 5, 4), lam(['#3ab0ff', '#7ad84a', '#ffffff'][k % 3]), { x: -1.8 + (k % 3) * 1.8, y: (k < 3 ? 1 : -1) * 1.2, z: 2.05 }); // polka dots
  const lid = new THREE.Group(); lid.position.set(0, 2, -2); crate.add(lid);
  add(lid, Box(4.3, 0.5, 4.3), box, { z: 2 });
  add(lid, Sph(0.8, 6, 4), ribbon, { y: 0.6, z: 2, s: [1.6, 0.6, 1] }); // the bow
  // The jack: a coil spring and a grinning head with a boxing glove, tucked inside until it pops.
  const jack = new THREE.Group(); jack.position.y = 1.5; g.add(jack);
  const coils = [];
  for (let k = 0; k < 8; k++) coils.push(add(jack, Tor(0.9, 0.18, 5, 12), lam('#c8ccd8'), { rx: PI / 2 }));
  const head = new THREE.Group(); jack.add(head);
  const face = new THREE.Group(); face.rotation.x = -PI / 2; head.add(face); // its face and glove look along the spring
  add(face, Sph(1.6, 10, 8), lam('#ffe0c0'));
  add(face, Cone(1.4, 2.4, 8), lam('#7a4aff'), { y: 1.8, rz: 0.3 }); // jester hat
  add(face, Sph(0.4, 5, 4), ribbon, { x: -0.5, y: 3, rz: 0.3 });
  eyes(face, 0.55, 0.4, 1.4, 0.35);
  brows(face, 0.55, 0.95, 1.55, 0.6, 0.5);
  add(face, Box(1.4, 0.3, 0.3), basic('#c01818'), { y: -0.6, z: 1.45 }); // a wide grin
  const glove = add(face, Sph(1.3, 8, 6), lam('#e0453a'), { z: 2.4, s: [1, 0.9, 1.2] });
  const part = { obj: head, r: 1.8, mult: JACK.headMult, hp: Infinity, broken: true }; // (only while it's out)
  g.userData.parts = [part];
  Object.assign(g.userData, { crate, lid, jack, coils, head, glove, part });
  if (hat) partyHat(g, 3);
  return g;
}
function moveJack(E, e, toP, dist, dt) {
  const G = E.G, p = G.player, J = JACK, u = e.mesh.userData;
  const next = (s) => { e.state = s; e.stateT = 0; };
  const f = flat(p, _b);
  const spot = () => _a.copy(p.pos).addScaledVector(f, J.ahead).addScaledVector(_c.set(-f.z, 0, f.x), rand(-J.side, J.side)).setY(p.pos.y + J.up);
  if (!e.spot) e.spot = e.pos.clone(); // where it turned up (in front of you), till you're past it
  const ahead = _c.subVectors(e.pos, p.pos).dot(f);
  const past = ahead < -J.behind || dist > 500;
  // Once you're past it, it floats on ahead: up and over you (harmless on the way), then down to its new spot.
  if (past && (e.state === 'idle' || e.state === 'back') && (!e.moving || e.moveT > 6)) { e.spot.copy(spot()); e.moving = true; e.moveT = 0; e.moves = (e.moves || 0) + 1; }
  if (e.moving) {
    e.moveT += dt;
    e.contactCd = Infinity;
    if (ahead > 20 && e.pos.distanceTo(e.spot) < 40) { e.moving = false; e.contactCd = 0; }
  }
  const to = e.moving && ahead < 20 ? _d.copy(e.spot).setY(Math.max(e.spot.y, p.pos.y + 30)) : e.spot;
  toward(e, to, Math.max(E.keepUp(e.def), p.speed * 1.4), J.drift, dt);
  if (e.state !== 'idle') e.vel.multiplyScalar(Math.exp(-dt * 6)); // holds still while it pops
  e.ext ??= 0;
  const flatD = Math.hypot(p.pos.x - e.pos.x, p.pos.z - e.pos.z), up = Math.abs(p.pos.y - e.pos.y);
  if (e.state === 'idle') {
    e.ext = 0;
    e.restT = Math.max(0, (e.restT || 0) - dt);
    if (e.restT <= 0 && !p.dead && !e.moving && flatD < J.near && up < J.high && _c.subVectors(e.pos, p.pos).dot(f) > 0) {
      next('rattle');
      // A little wind-up ditty, climbing.
      [523, 587, 659, 784].forEach((hz, k) => G.audio.tone(hz, 0.12, { type: 'triangle', vol: 0.04, delay: k * 0.15 }));
    }
  } else if (e.state === 'rattle') {
    if (e.stateT >= J.rattle) {
      next('out');
      e.aim = _a.copy(p.pos).addScaledVector(p.forward, p.speed * J.out * 0.8).sub(e.pos).normalize().clone();
      e.pops = (e.pops || 0) + 1; e.landed = false;
      G.audio.tone(300, 0.25, { type: 'square', vol: 0.06, slide: 900 }); // boing!
      news(E, 'jack', 'Jack-in-the-Cloud! A rattling box is about to pop. Its head on the spring takes double damage.', 'warn', 30);
    }
  } else if (e.state === 'out') {
    e.ext = Math.min(1, e.stateT / J.out);
    if (e.stateT >= J.out + J.hold) next('back');
  } else if (e.state === 'back') {
    e.ext = Math.max(0, 1 - e.stateT / J.back);
    if (e.stateT >= J.back) { next('idle'); e.restT = J.rest; }
  }
  u.part.broken = e.ext < 0.3; // its head is a weak spot only out of the box
  // The punch: the glove's reach along its aim.
  if ((e.state === 'out') && !e.landed && !p.dead) {
    const glove = _a.copy(e.pos).addScaledVector(e.aim, J.reach * e.ext); // (the spring is drawn this long, whatever its size)
    if (glove.distanceTo(p.pos) < J.hit * (p.sizeScale || 1)) {
      e.landed = true; e.punches = (e.punches || 0) + 1;
      p.damage(J.dmg);
      shove(G, _b.copy(e.aim).setY(0).multiplyScalar(30), 35, 2.5);
      G.shake?.(0.4, 0.2);
      G.fx.emit(glove, 20, { colors: ['#ffd23a', '#ffffff', '#e0453a'], speed: 25, life: 0.5, size: 6 });
    }
  }
}
function animJack(E, e, dt) {
  const u = e.mesh.userData, J = JACK, ext = e.ext || 0, sc = e.mesh.scale.x || 1;
  const pp = E.G.player.pos;
  e.mesh.rotation.set(0, 0, 0); // the cloud and its spring stay unturned; the box turns to you
  u.crate.rotation.set(0, Math.atan2(pp.x - e.pos.x, pp.z - e.pos.z), e.state === 'rattle' ? Math.sin(e.stateT * 50) * 0.12 : 0);
  u.lid.rotation.x = -ext * 2 - (e.state === 'rattle' ? Math.abs(Math.sin(e.stateT * 30)) * 0.15 : 0);
  // The spring out along its aim (in the box's own space), the coils spread along it, the head at its end.
  const len = J.reach * ext / sc;
  if (e.aim && ext > 0) u.jack.quaternion.setFromUnitVectors(Y, e.aim);
  u.coils.forEach((c, k) => { c.position.set(0, (len * k) / u.coils.length, 0); c.visible = ext > 0.05; });
  u.head.position.set(0, ext > 0.05 ? 0.6 + len : 0, 0);
  u.head.visible = ext > 0.05;
}

// Ribbon Serpent. segs: ribbon segments behind its head (each takes segHp hits); gap: s of its path between them;
// orbit: m round you it weaves at (ahead m in front), weave: how wide its wiggle; speed as × your speed; dive: every s it
// lunges through your path; headHp: the head's hit points once every segment is gone.
export const RIBBON = { segs: 7, segHp: 2, gap: 0.12, ahead: 90, orbit: 70, weave: 25, dive: [5, 7], rear: 0.5, diveT: 1.4, headHp: 4 };

function buildRibbon(hat) {
  const g = new THREE.Group(), silk = ['#ff6ad0', '#ffd23a', '#7ad8ff', '#a87aff'];
  const head = new THREE.Group(); g.add(head);
  add(head, Sph(1.8, 10, 8), lam('#ff4a8a', { emissive: '#3a0a1a' }), { s: [1, 0.85, 1.3] });
  add(head, Cone(0.9, 2, 6), lam('#ff4a8a'), { z: 1.9, rx: PI / 2, s: [1.2, 1, 0.6] }); // snout
  eyes(head, 0.7, 0.7, 1.4, 0.4, '#fff6d8');
  brows(head, 0.7, 1.25, 1.55, 0.6, 0.45);
  for (const sd of [-1, 1]) {
    add(head, Cone(0.25, 1.8, 5), lam('#ffd23a'), { x: sd * 0.7, y: 1.4, z: -0.6, rx: -0.8 }); // antlers
    add(head, Cyl(0.06, 0.06, 2.2, 3), lam('#ffd23a'), { x: sd * 0.9, y: -0.2, z: 2.2, rz: sd * 1.2 }); // whiskers
  }
  const segs = [];
  g.userData.parts = [];
  for (let k = 0; k < RIBBON.segs; k++) {
    const s = new THREE.Group(); g.add(s);
    add(s, Box(3.4 - k * 0.2, 0.25, 2), lam(silk[k % 4], { side: THREE.DoubleSide, emissive: silk[k % 4], emissiveIntensity: 0.15 }));
    add(s, Sph(0.6, 6, 4), lam('#ffffff'), {});
    segs.push(s);
    g.userData.parts.push({ obj: s, r: 2, mult: 1, hp: RIBBON.segHp, name: 'ribbon' });
  }
  Object.assign(g.userData, { head, segs });
  if (hat) partyHat(head, 2);
  return g;
}
function moveRibbon(E, e, toP, dist, dt) {
  const G = E.G, p = G.player, R = RIBBON, d = e.def, u = e.mesh.userData;
  const next = (s) => { e.state = s; e.stateT = 0; };
  e.trail ||= [];
  const left = u.parts.filter((x) => !x.broken).length;
  // The head can't be hurt while ribbon is left behind it (it shrugs hits off; the ribbon takes them).
  if (left > 0) e.hp = 999; else if (!e.bare) { e.bare = true; e.hp = R.headHp; news(E, 'ribbonBare', 'All the ribbon\'s gone! Now the Ribbon Serpent\'s head can be hit.', 'good', 30); }
  const f = flat(p, _b);
  if (e.state === 'rear') {
    // Rearing back, glowing: it's about to lunge.
    e.vel.multiplyScalar(Math.exp(-dt * 5));
    if (Math.random() < dt * 30) G.fx.emit(e.pos, 1, { colors: ['#ffffff', '#ff9ad0', '#ffd23a'], speed: 8, life: 0.4, size: 5 });
    if (e.stateT >= R.rear) { next('dive'); G.audio.tone(600, 0.4, { type: 'sine', vol: 0.05, slide: -300 }); }
  } else if (e.state === 'dive') {
    toward(e, _a.copy(p.pos).addScaledVector(p.forward, p.speed * 0.5), E.chase(d) * 1.7, 3, dt);
    if (e.stateT >= R.diveT) { next('idle'); e.cd = rand(...R.dive); }
  } else {
    const a = e.t * 0.9 + e.seed;
    _a.copy(p.pos).addScaledVector(f, R.ahead).add(_c.set(Math.cos(a) * R.orbit, Math.sin(a * 2) * R.weave * 0.5, Math.sin(a) * R.orbit * 0.6));
    toward(e, _a, E.keepUp(d) * 1.3, 1.6, dt);
    e.cd -= dt;
    if (e.cd <= 0 && dist < 300 && !p.dead) { next('rear'); e.dives = (e.dives || 0) + 1; G.audio.tone(900, R.rear, { type: 'triangle', vol: 0.04, slide: 400 }); }
  }
  // Its path, for the ribbon to follow.
  e.trail.unshift(e.pos.clone());
  const keep = Math.ceil((R.segs + 1) * R.gap / Math.max(dt, 1 / 120)) + 2;
  if (e.trail.length > keep) e.trail.length = keep;
  e.trailDt = dt;
}
function animRibbon(E, e, dt) {
  const u = e.mesh.userData, R = RIBBON, tr = e.trail || [], step = Math.max(1, Math.round(R.gap / Math.max(e.trailDt || dt, 1e-3)));
  e.mesh.rotation.set(0, 0, 0);
  e.mesh.updateMatrixWorld();
  const sc = e.mesh.scale.x || 1;
  if (e.state === 'rear') u.head.lookAt(E.G.player.pos);
  else if (e.vel.lengthSq() > 1) u.head.lookAt(_a.copy(e.pos).add(e.vel));
  u.head.scale.setScalar(e.state === 'rear' ? 1.2 + Math.sin(e.stateT * 40) * 0.05 : 1);
  u.segs.forEach((s, k) => {
    const at = tr[Math.min(tr.length - 1, (k + 1) * step)] || e.pos;
    s.position.copy(at).sub(e.pos).divideScalar(sc);
    const prev = k ? u.segs[k - 1].position : u.head.position;
    s.lookAt(_b.copy(prev).multiplyScalar(sc).add(e.pos));
    s.rotateZ(Math.sin(e.t * 6 + k * 0.8) * 0.6);
  });
}

// Gumball Gatling. ahead: m in front of you it runs to (on the ground); crank: s it cranks (clicks, its globe
// glows); burst of shots gumballs gap s apart (speed, spread, dmg, bouncing bounces times off the ground); every.
export const GUMBALL = { ahead: 140, run: 52, crank: 1, shots: 6, gap: 0.12, speed: 75, spread: 0.08, dmg: 5, g: 22, bounces: 2, every: [2.5, 3.5], range: 330 };

const GUMBALL_MID = 5; // its middle (the enemy's position) over its feet
function buildGumball(hat) {
  const g = new THREE.Group(), red = lam('#e0453a', { emissive: '#3a0a08' }), gold = lam('#ffd23a', { emissive: '#3a2a00' });
  const body = new THREE.Group(); body.position.y = 6; g.add(body);
  add(body, Cyl(1.8, 2.3, 3, 8), red); // the stand
  add(body, Cyl(0.7, 0.7, 0.6, 8), gold, { y: 0.2, z: 2.1, rx: PI / 2 }); // the coin slot plate
  const crank = new THREE.Group(); crank.position.set(2.1, 0.4, 0); body.add(crank);
  add(crank, Box(0.25, 1.6, 0.25), gold, { y: 0.6 });
  add(crank, Sph(0.35, 5, 4), lam('#ffffff'), { y: 1.4 });
  const globe = new THREE.Group(); globe.position.y = 3.6; body.add(globe);
  const glass = add(globe, Sph(2.6, 12, 10), lam('#dff4ff', { transparent: true, opacity: 0.35, depthWrite: false }));
  const balls = [];
  for (let k = 0; k < 14; k++) balls.push(add(globe, Sph(0.55, 6, 5), lam(['#ff4a8a', '#3ab0ff', '#7ad84a', '#ffd23a', '#a87aff'][k % 5]), { x: Math.cos(k * 2.3) * 1.5, y: -1 + (k % 4) * 0.6, z: Math.sin(k * 2.3) * 1.5 }));
  add(globe, Cyl(1, 1.2, 0.6, 8), red, { y: 2.6 }); // the cap
  const barrel = add(globe, Cyl(0.5, 0.6, 2, 8), gold, { z: 2.6, rx: PI / 2 }); // the spout it fires from
  eyes(body, 0.8, 1.2, 1.9, 0.42);
  brows(body, 0.8, 1.75, 2, 0.7, 0.5);
  // Chicken legs.
  const legs = [-1, 1].map((sd) => {
    const l = new THREE.Group(); l.position.set(sd * 1, 4.6, 0); g.add(l);
    add(l, Cyl(0.25, 0.2, 4.5, 5), lam('#ffb03a'), { y: -2.2 });
    for (const a of [-0.5, 0, 0.5]) add(l, Box(0.2, 0.2, 1.2), lam('#ffb03a'), { y: -4.5, z: 0.5, ry: a });
    return l;
  });
  if (hat) partyHat(body, 6.6);
  const rig = new THREE.Group(); rig.position.y = -GUMBALL_MID;
  rig.add(...g.children); g.add(rig);
  Object.assign(g.userData, { body, crank, globe, glass, balls, barrel, legs });
  return g;
}
function moveGumball(E, e, toP, dist, dt) {
  const G = E.G, p = G.player, M = GUMBALL;
  const next = (s) => { e.state = s; e.stateT = 0; };
  e.vel.set(0, 0, 0);
  const f = flat(p, _b);
  if (e.state === 'crank') {
    if (Math.floor(e.stateT * 10) !== Math.floor((e.stateT - dt) * 10)) G.audio.tone(1300, 0.03, { type: 'square', vol: 0.03 });
    if (e.stateT >= M.crank) { next('fire'); e.left = M.shots; e.gapT = 0; }
  } else if (e.state === 'fire') {
    e.gapT -= dt;
    if (e.gapT <= 0 && e.left > 0) {
      e.gapT = M.gap; e.left--;
      e.mesh.updateMatrixWorld(true);
      const from = e.mesh.userData.barrel.getWorldPosition(new THREE.Vector3());
      const t = dist / M.speed, aim = _a.copy(p.pos).addScaledVector(p.forward, p.speed * t * E.leadK()).sub(from).normalize().applyAxisAngle(Y, rand(-M.spread, M.spread));
      aim.y += M.g * t * 0.5 / M.speed;
      const s = E.fireOrb(from, aim, M.speed, M.dmg, ['#ff4a8a', '#3ab0ff', '#7ad84a', '#ffd23a', '#a87aff'][e.left % 5], 0.8);
      s.g = M.g; s.noGround = true; s.bounces = 0;
      s.fly = (sh) => {
        const g = ground(G, sh.pos.x, sh.pos.z, sh.pos.y) + 1;
        if (sh.pos.y < g && sh.vel.y < 0) {
          sh.pos.y = g; sh.vel.y = -sh.vel.y * 0.65; sh.vel.x *= 0.85; sh.vel.z *= 0.85;
          if (++sh.bounces > M.bounces) sh.life = 0;
          else G.audio.tone(900 + sh.bounces * 200, 0.05, { type: 'triangle', vol: 0.03 });
        }
      };
      e.fired = (e.fired || 0) + 1;
      G.audio.tone(500, 0.06, { type: 'square', vol: 0.04, slide: -200 });
    }
    if (e.left <= 0 && e.gapT <= 0) { next('run'); e.cd = rand(...M.every); }
  } else {
    // Running along the ground to stay ahead of you (on its chicken legs).
    e.state = 'run';
    const at = _a.copy(p.pos).addScaledVector(f, M.ahead).sub(e.pos).setY(0);
    if (at.lengthSq() > 25) { e.pos.addScaledVector(at.normalize(), M.run * dt); (e.dir ||= new THREE.Vector3(0, 0, 1)).lerp(at, 1 - Math.exp(-dt * 4)).normalize(); }
    e.cd = (e.cd ?? 1) - dt;
    if (e.cd <= 0 && dist < M.range && !p.dead && _c.subVectors(e.pos, p.pos).dot(f) > 0) { next('crank'); news(E, 'gumball', 'A Gumball Gatling! When it cranks its handle, a burst of bouncy gumballs is coming.', 'warn', 30); }
  }
  e.pos.y = ground(G, e.pos.x, e.pos.z) - 0.3 + GUMBALL_MID * (e.mesh.scale.x || 1);
}
function animGumball(E, e, dt) {
  const u = e.mesh.userData, pp = E.G.player.pos;
  if (e.dir) e.mesh.lookAt(_a.copy(e.pos).add(e.dir));
  // The globe turns to you (in the body's frame).
  e.mesh.updateMatrixWorld(true);
  const local = u.body.worldToLocal(_b.copy(pp));
  u.globe.rotation.y = Math.atan2(local.x, local.z);
  u.globe.rotation.x = -Math.atan2(local.y - 3.6, Math.hypot(local.x, local.z)) * 0.6;
  const running = e.state === 'run';
  u.legs.forEach((l, k) => { l.rotation.x = running ? Math.sin(e.t * 14 + k * PI) * 0.7 : 0; });
  u.body.position.y = 6 + (running ? Math.abs(Math.sin(e.t * 14)) * 0.5 : 0);
  if (e.state === 'crank') u.crank.rotation.x -= dt * 14;
  u.glass.material.opacity = e.state === 'crank' || e.state === 'fire' ? 0.55 + Math.sin(e.t * 30) * 0.1 : 0.35;
  u.balls.forEach((b, k) => { if (e.state === 'fire') b.position.y = -1 + (k % 4) * 0.6 + Math.sin(e.t * 25 + k) * 0.3; });
}

// Marble Roller. roll: its top speed over the ground (enemy units), rollK: how fast it gets there; g: gravity;
// bounce: what's left of a bounce (× its speed into the ground); wall: m a rise in the ground in front counts as a
// wall it bounces off; kick: every s (and when you're within near m ahead, up to up m above it) it kicks itself up at
// you (air s).
export const MARBLE = { roll: 62, rollK: 1.2, g: 45, bounce: 0.72, wall: 4, kick: [2.5, 4], near: 230, up: 170, air: 1.5, lead: 0.9, ahead: 1.5 };

function buildMarble(hat) {
  const g = new THREE.Group();
  const ball = new THREE.Group(); g.add(ball);
  add(ball, Sph(4, 14, 12), new THREE.MeshPhongMaterial({ color: '#bfe8ff', emissive: '#0a2a3a', shininess: 120, transparent: true, opacity: 0.55, depthWrite: false }));
  // The swirl inside.
  for (let k = 0; k < 3; k++) {
    const sw = add(ball, Tor(2.2 - k * 0.5, 0.35, 5, 20), lam(['#ff4a6a', '#ffd23a', '#3ab0ff'][k], { emissive: ['#5a0a1a', '#5a3a00', '#0a2a5a'][k] }), { rx: k * 1.1, ry: k * 0.7 });
    sw.scale.set(1, 1, 0.5);
  }
  add(ball, Sph(0.9, 8, 6), lam('#ffffff', { emissive: '#666666' }), { x: 1.6, y: 2.2, z: 2.2 }); // a shine
  const face = new THREE.Group(); g.add(face);
  eyes(face, 1.2, 0.8, 3.7, 0.6);
  brows(face, 1.2, 1.8, 3.9, 1, 0.45);
  Object.assign(g.userData, { ball, face });
  if (hat) partyHat(g, 4.5);
  return g;
}
function moveMarble(E, e, toP, dist, dt) {
  const G = E.G, p = G.player, M = MARBLE, d = e.def;
  e.vel.set(0, 0, 0);
  e.mv2 ||= new THREE.Vector3();
  const v = e.mv2, r = d.radius * (e.mesh.scale.x || 1) * 0.8;
  const f = flat(p, _b);
  const g0 = ground(G, e.pos.x, e.pos.z, e.pos.y) + r;
  const onGround = e.pos.y <= g0 + 0.5;
  if (onGround) {
    // Rolling at where you'll be.
    const at = _a.copy(p.pos).addScaledVector(f, p.speed * M.ahead).sub(e.pos).setY(0);
    if (at.lengthSq() > 1) { at.setLength(M.roll); v.x += (at.x - v.x) * (1 - Math.exp(-dt * M.rollK)); v.z += (at.z - v.z) * (1 - Math.exp(-dt * M.rollK)); }
  }
  // A kick up at you, off the ground (rolling or mid-bounce).
  const kick = () => {
    const flatD = Math.hypot(p.pos.x - e.pos.x, p.pos.z - e.pos.z);
    if (e.cd > 0 || flatD > M.near || p.dead || p.pos.y < e.pos.y - 5 || p.pos.y > e.pos.y + M.up) return false;
    if (_c.subVectors(e.pos, p.pos).dot(flat(p, _d)) < 0) return false; // never at your back
    e.cd = rand(...M.kick);
    const T = M.air, tgt = _a.copy(p.pos).addScaledVector(p.forward, p.speed * T * M.lead);
    v.subVectors(tgt, e.pos).multiplyScalar(1 / T); v.y += 0.5 * M.g * T;
    e.kicks = (e.kicks || 0) + 1;
    G.audio.tone(260, 0.3, { type: 'square', vol: 0.05, slide: 500 });
    G.fx.emit(e.pos, 16, { colors: ['#bfe8ff', '#ffffff', '#ffd23a'], speed: 18, life: 0.5, size: 5 });
    news(E, 'marble', 'A Marble Roller! It bounces like a pinball, and kicks itself up at you. Glass, but tough glass.', 'warn', 30);
    return true;
  };
  e.cd = (e.cd ?? 1.5) - dt;
  if (onGround) kick();
  v.y -= M.g * dt;
  // A wall in front (a block, a step): it bounces back off it.
  _c.copy(v).setY(0);
  if (_c.lengthSq() > 1) {
    _c.normalize().multiplyScalar(r + 2).add(e.pos);
    if (ground(G, _c.x, _c.z, e.pos.y) > e.pos.y - r + M.wall) { v.x *= -M.bounce; v.z *= -M.bounce; e.walls = (e.walls || 0) + 1; G.audio.tone(1400, 0.05, { type: 'triangle', vol: 0.04 }); }
  }
  e.pos.addScaledVector(v, dt);
  const g1 = ground(G, e.pos.x, e.pos.z, e.pos.y) + r;
  if (e.pos.y < g1) {
    e.pos.y = g1;
    if (kick()) { /* off it goes, at you */ } else if (v.y < -8) { v.y = -v.y * M.bounce; e.bounces = (e.bounces || 0) + 1; G.audio.tone(1000, 0.06, { type: 'triangle', vol: 0.04 }); G.fx.emit(_a.copy(e.pos).setY(e.pos.y - r), 8, { colors: ['#ffffff', '#bfe8ff'], speed: 10, life: 0.4, size: 4 }); }
    else v.y = 0;
  }
  const roof = G.terrain.ceilingHeight(e.pos.x, e.pos.z, e.pos.y) - r;
  if (e.pos.y > roof) { e.pos.y = roof; if (v.y > 0) v.y = -v.y * M.bounce; }
  e.spin = (e.spin || 0) + Math.hypot(v.x, v.z) * dt / r;
  e.state = e.pos.y <= ground(G, e.pos.x, e.pos.z, e.pos.y) + r + 0.5 ? 'roll' : 'air';
}
function animMarble(E, e, dt) {
  const u = e.mesh.userData, v = e.mv2;
  if (v && (v.x * v.x + v.z * v.z) > 1) e.mesh.lookAt(_a.copy(e.pos).add(_b.set(v.x, 0, v.z)));
  u.ball.rotation.x = e.spin || 0;
}


// The sky is swept (Enemies.clearAll): the bubble you're held in, the ink clouds and the ink on your view go too.
export function foeClear(E) {
  const G = E.G, F = E.foeState;
  if (F?.trap) G.scene.remove(F.trap.mesh);
  for (const c of F?.ink || []) G.scene.remove(c.g);
  const el = typeof document !== 'undefined' && document.getElementById('foe-ink');
  if (el) el.style.opacity = '0';
  E.foeState = {};
}

// =====================================================================================================================
// Batch 4.
// - Pong Paddles (Neon Grid): two neon paddles stand across your path ahead and bat a glowing ball back and forth,
//   faster each hit. Fly through between hits, or shoot both paddles down.
// - Magnet Bot (Metropolis, Blockland): a boxy robot that charges its horseshoe magnet, then pulls your plane towards
//   its spiky self. Its magnet glows while it pulls: that's its weak spot. Boost or turn away.
// - Alarm Clock Bomber (Metropolis, Stratosphere): flies above you ringing louder and louder, then drops ticking bells
//   that burst. Two hits while it rings snooze it.
// - Peekaboo Ghost (Haunted Hollow): fades when you look at it and drifts off; turn away and it creeps up, then pops
//   up beside you with a "Boo!".
// - Pumpkin Hopper (Haunted Hollow, Autumn Woods): a jack-o'-lantern on vine legs that hops along the ground and lobs
//   glowing seeds at where you'll be. Hurt it and its lid pops off: it gets cross and faster.

// Pong Paddles. ahead: m in front of you the court stands (across your path, width wide m), behind: once you're this
// far past it, it zips on ahead (zip s); speed: the ball's speed (enemy units) to start, up by faster each hit (to
// top); r: m round the ball that hits you, dmg; paddleHp: hits to break a paddle (both: it's beaten).
export const PONG = { ahead: 240, wide: 70, behind: 30, zip: 1.6, speed: 60, faster: 10, top: 130, r: 5, dmg: 14, paddleHp: 3 };

function buildPong(hat) {
  const g = new THREE.Group(), neonA = basic('#ff3ad0'), neonB = basic('#3af4ff'), frame = lam('#1a1a3a', { emissive: '#0a0a2a' });
  const paddles = [-1, 1].map((sd) => {
    const p = new THREE.Group(); p.position.x = sd * PONG.wide / 2; g.add(p);
    add(p, Box(2, 14, 2), frame);
    add(p, Box(2.3, 13, 0.5), sd < 0 ? neonA : neonB, { z: 1.1 });
    add(p, Box(2.3, 13, 0.5), sd < 0 ? neonA : neonB, { z: -1.1 });
    eyes(p, 0.5, 4.5, 1.4, 0.4, '#ffffff', '#1a1a3a');
    brows(p, 0.5, 5.2, 1.5, 0.5, 0.5, '#ffffff');
    return p;
  });
  const ball = add(g, Box(2.6, 2.6, 2.6), basic('#ffffff'));
  const glow = add(ball, Sph(2.6, 8, 6), basic('#fff6a0', { transparent: true, opacity: 0.35, depthWrite: false }));
  // A dashed net line between them, faint.
  for (let k = 0; k < 7; k++) add(g, Box(0.4, 0.4, 3), basic('#6a6aff', { transparent: true, opacity: 0.4 }), { y: -9, z: (k - 3) * 5 });
  g.userData.parts = paddles.map((pd, k) => ({ obj: pd, r: 6, mult: 1, hp: PONG.paddleHp, name: 'paddle' }));
  Object.assign(g.userData, { paddles, ball, glow });
  if (hat) partyHat(paddles[0], 7.6);
  return g;
}
function movePong(E, e, toP, dist, dt) {
  const G = E.G, p = G.player, P = PONG, u = e.mesh.userData;
  const f = flat(p, _b);
  e.vel.set(0, 0, 0);
  const spot = () => _a.copy(p.pos).addScaledVector(f, P.ahead).setY(p.pos.y);
  if (!e.court) { e.court = { across: new THREE.Vector3(-f.z, 0, f.x), at: e.pos.clone(), x: 0, dir: 1, speed: P.speed, y: 0 }; }
  const C = e.court;
  // Past it: it zips on ahead (and turns across your new heading).
  const ahead = _c.subVectors(e.pos, p.pos).dot(f);
  if ((ahead < -P.behind || dist > 520) && !e.zipT) { e.zipT = P.zip; C.to = spot().clone(); C.across.set(-f.z, 0, f.x); e.zips = (e.zips || 0) + 1; G.audio.tone(800, 0.3, { type: 'square', vol: 0.04, slide: 600 }); }
  if (e.zipT > 0) { e.zipT -= dt; C.at.lerp(C.to, 1 - Math.exp(-dt * 3)); if (e.zipT <= 0) e.zipT = 0; }
  C.at.y = Math.max(C.at.y, ground(G, C.at.x, C.at.z, C.at.y) + 12); // never in a hill
  e.pos.copy(C.at);
  const left = u.parts.filter((x) => !x.broken).length;
  if (left === 0) { e.hp = 0; return; } // both paddles down: beaten
  e.hp = 999;
  // The ball: back and forth between the paddles (across your path), at about your height, faster each hit.
  const half = P.wide / 2 - 2;
  C.x += C.dir * C.speed * dt;
  if (Math.abs(C.x) >= half) {
    C.x = Math.sign(C.x) * half;
    const side = C.x > 0 ? 1 : 0, paddle = u.parts[side];
    if (!paddle.broken) { C.dir = -C.dir; C.speed = Math.min(P.top, C.speed + P.faster); e.rallies = (e.rallies || 0) + 1; G.audio.tone(side ? 660 : 440, 0.06, { type: 'square', vol: 0.05 }); }
    else { C.x = 0; C.dir = -C.dir; } // that side's paddle is gone: a fresh serve from the middle
  }
  C.y += ((p.pos.y - e.pos.y) * 0.9 - C.y) * (1 - Math.exp(-dt * 1.5)); // the rally drifts to your height
  (e.ball ||= new THREE.Vector3()).copy(e.pos).addScaledVector(C.across, C.x).setY(e.pos.y + C.y);
  // The ball gets you (once a pass).
  e.ballCd = Math.max(0, (e.ballCd || 0) - dt);
  if (e.ballCd <= 0 && !p.dead && e.ball.distanceTo(p.pos) < P.r + 4 * (p.sizeScale || 1)) {
    e.ballCd = 1; e.hits = (e.hits || 0) + 1;
    p.damage(P.dmg);
    G.fx.emit(e.ball, 20, { colors: ['#ffffff', '#ff3ad0', '#3af4ff'], speed: 25, life: 0.5, size: 5 });
    news(E, 'pong', 'Pong! Time your pass between hits, or shoot both paddles.', 'bad', 20);
  }
  e.contactCd = Infinity; // its middle is empty air: only the ball hurts
}
function animPong(E, e, dt) {
  const u = e.mesh.userData, C = e.court;
  if (!C) return;
  e.mesh.lookAt(_a.copy(e.pos).add(_b.set(C.across.z, 0, -C.across.x)));
  e.mesh.rotateY(PI); // faces you, its x axis along across
  // Paddles follow the ball up and down a little; the ball is drawn in the court's own space.
  const ballY = C.y / (e.mesh.scale.x || 1);
  u.paddles.forEach((pd, k) => { pd.position.y += (ballY * 0.8 - pd.position.y) * (1 - Math.exp(-dt * 4)); pd.rotation.z = Math.sin(e.t * 3 + k) * 0.05; });
  u.ball.position.set(C.x / (e.mesh.scale.x || 1), ballY, 0);
  u.ball.rotation.x += dt * 5; u.ball.rotation.y += dt * 7;
  u.glow.scale.setScalar(1 + (C.speed - PONG.speed) / 80);
  if (Math.random() < dt * 30) { e.mesh.updateMatrixWorld(); E.G.fx.emit(u.ball.getWorldPosition(_a), 1, { colors: ['#ffffff', '#fff6a0'], speed: 2, life: 0.4, size: 4 }); }
}

// Magnet Bot. hold/side: where it hovers (it charges once it's ready m ahead of you); charge: s its magnet charges (crackles, glows); pull: s it pulls you (m/s
// towards it, capped at cap), zapping you (zap) if it reels you in within zapR m; every: s between pulls; magnetMult: damage on its magnet while it's lit.
export const MAGNET = { hold: 95, side: 40, up: 4, ready: 35, slowK: 0.5, zapR: 24, zap: 12, every: [3.5, 5], charge: 1, pull: 2.2, force: 22, cap: 30, range: 220, magnetMult: 2 };

function buildMagnet(hat) {
  const g = new THREE.Group(), steel = new THREE.MeshPhongMaterial({ color: '#8a96a8', emissive: '#181c24', shininess: 70, flatShading: true }), dark = lam('#2a2e38');
  add(g, Box(4, 4, 4), steel);
  for (const [x, y, z] of [[2, 2, 2], [-2, 2, 2], [2, -2, 2], [-2, -2, 2], [2, 2, -2], [-2, 2, -2], [2, -2, -2], [-2, -2, -2]]) add(g, Cone(0.4, 1.4, 4), dark, { x: x * 1.1, y: y * 1.1, z: z * 1.1, rx: Math.atan2(z, y), rz: -Math.atan2(x, y) }); // spikes
  const visor = add(g, Box(3, 1, 0.3), basic('#3af4ff'), { y: 0.6, z: 2.1 });
  for (const x of [-0.7, 0.7]) add(g, Box(0.5, 0.5, 0.2), basic('#ffffff'), { x, y: 0.6, z: 2.3 });
  add(g, Box(1.5, 0.25, 0.2), dark, { y: -0.8, z: 2.15 });
  const antenna = add(g, Cyl(0.08, 0.08, 2, 4), dark, { y: 3 });
  const tip = add(antenna, Sph(0.35, 5, 4), basic('#ff3b30'), { y: 1 });
  // Little jet feet, and the big horseshoe magnet out front (red and silver poles).
  for (const x of [-1.2, 1.2]) add(g, Cyl(0.5, 0.7, 1, 6), dark, { x, y: -2.4 });
  const magnet = new THREE.Group(); magnet.position.set(0, -0.5, 3.6); g.add(magnet);
  const red = lam('#e0453a', { emissive: '#3a0a08' });
  add(magnet, Tor(1.6, 0.6, 6, 12), red, { rz: PI / 2 });
  for (const sd of [-1, 1]) add(magnet, Box(1.3, 1.3, 1), lam('#e8ecf4'), { x: sd * 1.6, y: -0.2, z: 0.3 });
  const glow = add(magnet, Sph(2.4, 10, 8), basic('#9ad8ff', { transparent: true, opacity: 0, depthWrite: false }));
  const part = { obj: magnet, r: 2.2, mult: MAGNET.magnetMult, hp: Infinity, broken: true };
  g.userData.parts = [part];
  Object.assign(g.userData, { magnet, glow, visor, tip, part });
  if (hat) partyHat(g, 3.4);
  return g;
}
function moveMagnet(E, e, toP, dist, dt) {
  const G = E.G, p = G.player, M = MAGNET, d = e.def, u = e.mesh.userData;
  const next = (s) => { e.state = s; e.stateT = 0; };
  const f = flat(p, _b), along = _d.subVectors(e.pos, p.pos).dot(f);
  // Charging and pulling, it keeps ahead of you, but lets you gain on it (slowK of your speed): so the pull reels you in.
  const pace = () => e.vel.lerp(_c.copy(f).multiplyScalar(p.speed * M.slowK), 1 - Math.exp(-dt * 4));
  if (e.state === 'charge') {
    pace();
    if (Math.random() < dt * 20) G.fx.emit(_a.copy(e.pos).addScaledVector(toP, 4 / Math.max(dist, 1)), 1, { colors: ['#9ad8ff', '#ffffff'], speed: 12, life: 0.3, size: 3 });
    if (e.stateT >= M.charge) { next('pull'); e.pulls = (e.pulls || 0) + 1; G.audio.tone(90, M.pull, { type: 'sawtooth', vol: 0.05, slide: 40 }); news(E, 'magnet', 'A Magnet Bot is pulling you in! Turn away, or hit its glowing magnet.', 'bad', 20); }
  } else if (e.state === 'pull') {
    pace();
    // Towards it (never into a hill or a wall), while you're in range.
    if (!p.dead && dist < M.range && dist > 8) { if (shove(G, _a.copy(toP).negate().normalize().multiplyScalar(M.force * dt * 4), M.cap, 1.5)) e.pulled = (e.pulled || 0) + 1; }
    if (Math.random() < dt * 40) G.fx.emit(_a.copy(e.pos).addScaledVector(toP, Math.random()), 1, { colors: ['#9ad8ff', '#3af4ff', '#ffffff'], speed: 6, life: 0.4, size: 3 });
    // Reeled in close: its spikes crackle and zap you (once a pull).
    if (!e.zapped && dist < M.zapR && !p.dead) { e.zapped = true; e.zaps = (e.zaps || 0) + 1; p.damage(M.zap); next('idle'); e.cd = rand(...M.every); shove(G, _a.copy(toP).normalize().multiplyScalar(30), 35, 2); /* the zap knocks you off it */ G.fx.emit(p.pos, 20, { colors: ['#9ad8ff', '#ffffff'], speed: 30, life: 0.4, size: 4 }); G.audio.tone(1200, 0.2, { type: 'sawtooth', vol: 0.06, slide: -900 }); }
    if (e.stateT >= M.pull || along < -10) { next('idle'); e.cd = rand(...M.every); }
  } else {
    const sd = e.seed > PI ? 1 : -1;
    _a.copy(p.pos).addScaledVector(f, M.hold).addScaledVector(_c.set(-f.z, 0, f.x), sd * M.side).setY(p.pos.y + M.up + Math.sin(e.t * 1.6) * 5);
    toward(e, _a, Math.max(E.keepUp(d) * 1.2, p.speed * 2), 1.3, dt);
    e.cd -= dt;
    if (e.cd <= 0 && dist < M.range && along > M.ready && !p.dead) { next('charge'); e.zapped = false; G.audio.tone(400, M.charge, { type: 'square', vol: 0.03, slide: 800 }); }
  }
  u.part.broken = !(e.state === 'charge' || e.state === 'pull'); // the magnet is a weak spot only while it's lit
}
function animMagnet(E, e, dt) {
  const u = e.mesh.userData, pp = E.G.player.pos, lit = e.state === 'charge' ? e.stateT / MAGNET.charge : e.state === 'pull' ? 1 : 0;
  e.mesh.lookAt(pp.x, pp.y, pp.z);
  u.glow.material.opacity = lit * (0.35 + Math.sin(e.t * 30) * 0.1);
  u.glow.scale.setScalar(1 + lit * 0.4);
  u.magnet.rotation.z = e.state === 'pull' ? Math.sin(e.t * 40) * 0.05 : 0;
  u.tip.scale.setScalar(Math.floor(e.t * 4) % 2 ? 1.4 : 0.8);
}

// Alarm Clock Bomber. up/ahead: where it flies (m above you, m ahead); ring: s it rings, louder and louder; bells:
// ticking bells it drops then (they fall at g to your height, spread m/s apart, and burst there: blast m, dmg); snooze: hits while it rings that snooze it (+bonus); every.
export const CLOCK = { up: 45, ahead: 70, ring: 3, bells: 3, g: 25, spread: 6, fuse: 1, blast: 16, dmg: 14, snooze: 2, bonus: 40, every: [3, 5], range: 260, wobble: 30 };

function buildClock(hat) {
  const g = new THREE.Group(), case_ = lam('#ff5a4a', { emissive: '#3a0a08' }), brass = new THREE.MeshPhongMaterial({ color: '#ffcf3a', emissive: '#4a3000', shininess: 90, flatShading: true });
  add(g, Cyl(2.8, 2.8, 1.8, 16), case_, { rx: PI / 2 });
  add(g, Cyl(2.4, 2.4, 0.2, 16), lam('#fff8e8'), { z: 1, rx: PI / 2 }); // the face
  for (let k = 0; k < 12; k++) add(g, Box(0.18, 0.5, 0.1), lam('#2a2a2a'), { x: Math.sin(k * PI / 6) * 1.9, y: Math.cos(k * PI / 6) * 1.9, z: 1.15, rz: -k * PI / 6 });
  const hands = [add(g, Box(0.2, 1.6, 0.1), lam('#1a1a1a'), { z: 1.2 }), add(g, Box(0.15, 2.1, 0.1), lam('#1a1a1a'), { z: 1.25 })];
  hands.forEach((h) => { h.geometry.translate(0, 0.8, 0); });
  eyes(g, 0.8, 0.5, 1.3, 0.35, '#ffffff', '#c01818');
  brows(g, 0.8, 1.15, 1.35, 0.6, 0.5);
  const bells = [-1, 1].map((sd) => {
    const b = new THREE.Group(); b.position.set(sd * 1.7, 2.6, 0); b.rotation.z = -sd * 0.5; g.add(b);
    add(b, Sph(1.2, 10, 6), brass, { s: [1, 0.7, 1] });
    return b;
  });
  const hammer = add(g, Box(0.25, 1.4, 0.25), brass, { y: 3.2 });
  for (const sd of [-1, 1]) add(g, Cyl(0.15, 0.25, 1.4, 4), brass, { x: sd * 1.9, y: -2.8, rz: sd * 0.4 }); // little legs
  g.userData.wings = [-1, 1].map((sd) => {
    const w = new THREE.Group(); w.position.set(sd * 2.6, 0.5, -0.6); g.add(w);
    add(w, Sph(1, 6, 4), lam('#ffffff', { transparent: true, opacity: 0.8 }), { x: sd * 1.4, s: [1.5, 0.15, 0.8] });
    return w;
  });
  Object.assign(g.userData, { bells, hammer, hands });
  if (hat) partyHat(g, 4.2);
  return g;
}
function moveClock(E, e, toP, dist, dt) {
  const G = E.G, p = G.player, K = CLOCK, d = e.def;
  const next = (s) => { e.state = s; e.stateT = 0; };
  const f = flat(p, _b);
  _a.copy(p.pos).addScaledVector(f, K.ahead).addScaledVector(_c.set(-f.z, 0, f.x), Math.sin(e.t * 0.9 + e.seed) * K.wobble).setY(p.pos.y + K.up + Math.sin(e.t * 2) * 4);
  _a.y = Math.min(_a.y, G.terrain.ceilingHeight(_a.x, _a.z, p.pos.y) - 12);
  toward(e, _a, Math.max(E.keepUp(d), p.speed * 1.2), 1.5, dt);
  if (e.state === 'ring') {
    if (e.hp < (e.hp0 ?? e.hp)) e.snoozes = (e.snoozes || 0) + 1;
    e.hp0 = e.hp;
    const k = e.stateT / K.ring;
    if (Math.floor(e.stateT * (6 + 20 * k)) !== Math.floor((e.stateT - dt) * (6 + 20 * k))) G.audio.tone(1400 + 600 * k, 0.04, { type: 'square', vol: 0.02 + 0.05 * k });
    if (e.snoozes >= K.snooze) {
      next('snooze'); e.snoozed = (e.snoozed || 0) + 1;
      G.score += K.bonus; G.fx.popText(e.pos, `Snooze! +${K.bonus}`);
      G.audio.tone(300, 0.6, { type: 'sine', vol: 0.05, slide: -150 });
      news(E, 'snooze', 'Snoozed it! Hit an Alarm Clock Bomber while it rings and it drops nothing.', 'good', 30);
    } else if (e.stateT >= K.ring) {
      next('idle'); e.cd = rand(...K.every);
      for (let n = 0; n < K.bells; n++) dropBell(E, e, n);
      e.drops = (e.drops || 0) + 1;
    }
  } else if (e.state === 'snooze') {
    if (Math.random() < dt * 3) G.fx.popText(_a.copy(e.pos).setY(e.pos.y + 4), 'z');
    if (e.stateT >= 2.5) { next('idle'); e.cd = rand(...K.every); }
  } else {
    e.hp0 = e.hp;
    e.cd -= dt;
    if (e.cd <= 0 && dist < K.range && !p.dead) { next('ring'); e.snoozes = 0; news(E, 'clock', 'An Alarm Clock Bomber! When it rings, ticking bells are coming. Hit it twice while it rings to snooze it.', 'warn', 30); }
  }
}
// A ticking bell: falls (and drifts the way you fly), ticks, and bursts after its fuse or on the ground.
function dropBell(E, e, n) {
  const G = E.G, p = G.player, K = CLOCK;
  const m = new THREE.Mesh(mat('bellGeo', () => new THREE.SphereGeometry(1.4, 8, 6)), mat('bell', () => new THREE.MeshLambertMaterial({ color: '#ffcf3a', emissive: '#5a3a00' })));
  m.userData.keep = true;
  m.position.copy(e.pos).add(_a.set((n - 1) * 6, -2, 0));
  G.scene.add(m);
  // It falls (g) to your height in T s: it drifts forward just enough to meet you there, the three spread across.
  const f = flat(p, new THREE.Vector3()), drop = Math.max(8, m.position.y - p.pos.y), T = Math.sqrt((2 * drop) / K.g);
  const ahead = _a.subVectors(m.position, p.pos).dot(f);
  const v = f.clone().multiplyScalar((p.speed * T - ahead) / T).addScaledVector(_b.set(-f.z, 0, f.x), (n - 1) * K.spread);
  const s = { mesh: m, pos: m.position, vel: v, life: T + K.fuse, dmg: 8, r2: 16, g: K.g, noGround: true, bell: true, low: p.pos.y + 1 };
  s.fly = (sh, dt) => {
    sh.tick = (sh.tick || 0) + dt;
    sh.mesh.scale.setScalar(1 + (Math.floor(sh.tick * (4 + sh.tick * 8)) % 2) * 0.2);
    if (Math.floor(sh.tick * (4 + sh.tick * 8)) !== Math.floor((sh.tick - dt) * (4 + sh.tick * 8))) G.audio.tone(2000, 0.02, { type: 'square', vol: 0.02 });
    const g = ground(G, sh.pos.x, sh.pos.z, sh.pos.y) + 1;
    if (sh.life <= dt * 1.5 || sh.pos.y < g || (sh.vel.y < 0 && sh.pos.y < sh.low)) {
      sh.life = 0;
      G.fx.explosion(sh.pos);
      G.fx.emit(sh.pos, 30, { colors: ['#ffcf3a', '#ffffff', '#ff6a1a'], speed: 40, life: 0.5, size: 6, ring: true });
      const dd = sh.pos.distanceTo(p.pos);
      if (dd < K.blast && !p.dead) { p.damage(K.dmg * (1 - 0.5 * dd / K.blast)); E.foeBlasts = (E.foeBlasts || 0) + 1; }
      E.foeBursts = (E.foeBursts || 0) + 1;
    }
  };
  E.shots.push(s);
}
function animClock(E, e, dt) {
  const u = e.mesh.userData, ring = e.state === 'ring' ? e.stateT / CLOCK.ring : 0, pp = E.G.player.pos;
  e.mesh.lookAt(pp.x, pp.y, pp.z);
  e.mesh.rotateZ(ring > 0 ? Math.sin(e.stateT * (20 + 40 * ring)) * (0.05 + 0.2 * ring) : e.state === 'snooze' ? 0.3 : 0);
  u.hammer.rotation.z = ring > 0 ? Math.sin(e.stateT * 60) * 0.8 : 0;
  u.hands[0].rotation.z = -e.t * 0.5; u.hands[1].rotation.z = -e.t * 6;
  u.bells.forEach((b, k) => b.scale.setScalar(1 + ring * 0.3 * Math.abs(Math.sin(e.stateT * 50 + k))));
}

// Peekaboo Ghost (within peekR m it giggles, shows itself and swoops in at lunge m/s over your speed for peek s, then BOOs: a
// barrel roll dodges it). look: how directly you face it (cos of the angle) to make it shy; shy: it fades to fade and drifts
// off (shyK × its speed); creep: × its speed (or yours, if faster) when you look away; boo: m off it pops up (beside or behind you), a
// shock of dmg within booR m; after: s it takes to slink back out ahead (hold m).
export const GHOST = { look: Math.cos((32 * PI) / 180), fade: 0.4, shyK: 0.6, creep: 1.35, peekR: 45, peek: 0.7, lunge: 45, boo: 22, booR: 28, dmg: 14, after: 6, hold: 160, side: 70 };

function buildGhost(hat) {
  const g = new THREE.Group(), sheet = lam('#f4f0ff', { emissive: '#4a4060', transparent: true, opacity: 0.9 }), dark = basic('#1a1028', { transparent: true, opacity: 0.95 });
  const body = new THREE.Group(); g.add(body);
  add(body, Sph(3, 12, 10), sheet, { y: 1.5, s: [1, 1.1, 1] });
  add(body, Cyl(3, 3.6, 4, 12, 1), sheet, { y: -1 });
  const hem = [];
  for (let k = 0; k < 8; k++) hem.push(add(body, Cone(0.9, 1.8, 5), sheet, { x: Math.cos(k * PI / 4) * 3.2, y: -3.6, z: Math.sin(k * PI / 4) * 3.2, rx: PI }));
  const eyesG = [-1, 1].map((sd) => add(body, Sph(0.6, 8, 6), dark, { x: sd * 1.1, y: 2, z: 2.6, s: [1, 1.4, 0.6] }));
  const mouth = add(body, Sph(0.7, 8, 6), dark, { y: 0.4, z: 2.8, s: [1, 0.5, 0.5] });
  const arms = [-1, 1].map((sd) => add(body, Sph(0.9, 6, 5), sheet, { x: sd * 3, y: 0, z: 0.6, s: [0.7, 1.4, 0.7] }));
  Object.assign(g.userData, { body, hem, eyesG, mouth, arms, mats: [sheet, dark] });
  if (hat) partyHat(body, 4.6);
  return g;
}
function moveGhost(E, e, toP, dist, dt) {
  const G = E.G, p = G.player, H = GHOST, d = e.def;
  const next = (s) => { e.state = s; e.stateT = 0; };
  const facing = -toP.dot(p.forward) / Math.max(dist, 1); // 1: dead ahead of your nose
  e.alpha ??= 1;
  const f = flat(p, _b), sd = e.seed > PI ? 1 : -1;
  const hold = () => _a.copy(p.pos).addScaledVector(f, H.hold).addScaledVector(_c.set(-f.z, 0, f.x), sd * H.side).setY(p.pos.y + 10);
  if (e.state === 'peek') {
    // The wind-up: arms up, still coming. Then BOO, which hurts only if you're still close.
    e.alpha = 1;
    e.vel.lerp(_a.copy(toP).normalize().multiplyScalar(Math.max(E.chase(d), p.speed) + H.lunge), 1 - Math.exp(-dt * 4)); // it swoops in
    if (e.stateT >= H.peek) {
      next('boo'); e.boos = (e.boos || 0) + 1;
      G.audio.tone(180, 0.6, { type: 'sawtooth', vol: 0.08, slide: 400 });
      G.shake?.(0.5, 0.3);
      G.fx.emit(e.pos, 30, { colors: ['#f4f0ff', '#c8b0ff', '#ffffff'], speed: 30, life: 0.6, size: 7, ring: true });
      G.fx.popText(_a.copy(e.pos).setY(e.pos.y + 5), 'BOO!');
      if (dist < H.booR && !p.dodging) { p.damage(H.dmg); e.scares = (e.scares || 0) + 1; }
      e.vel.copy(toP).normalize().multiplyScalar(-40).setY(15);
    }
    return;
  }
  if (e.state === 'boo') {
    // After its BOO it slinks back out ahead of you, giggling, before it tries again.
    if (e.stateT < 0.5) e.vel.multiplyScalar(Math.exp(-dt * 3)); else toward(e, hold(), p.speed * 2, 1.5, dt);
    e.alpha = e.stateT < 0.5 ? 1 : 0.85;
    if (e.stateT >= H.after) next('idle');
    return;
  }
  if (facing > H.look && dist < 400) {
    // Seen: it goes shy, fading and drifting off.
    e.state = 'shy';
    e.alpha += (H.fade - e.alpha) * (1 - Math.exp(-dt * 6));
    e.vel.lerp(_a.copy(toP).normalize().multiplyScalar(-E.chase(d) * H.shyK).setY(2), 1 - Math.exp(-dt * 2));
    e.shyT = (e.shyT || 0) + dt;
  } else if (dist < 320) {
    // Unseen: it creeps up on you, then BOO.
    e.state = 'creep';
    e.alpha += (0.55 - e.alpha) * (1 - Math.exp(-dt * 3));
    e.vel.lerp(_a.copy(toP).normalize().multiplyScalar(Math.max(E.chase(d), p.baseSpeed / PACE) * H.creep), 1 - Math.exp(-dt * 2));
    // Close: it giggles and shows itself (the tell), then BOOs.
    if (dist < H.peekR && !p.dead) {
      next('peek'); e.peeks = (e.peeks || 0) + 1; e.alpha = 1;
      G.audio.tone(900, 0.3, { type: 'triangle', vol: 0.05, slide: 300 });
      G.fx.popText(_a.copy(e.pos).setY(e.pos.y + 5), 'hee hee');
      news(E, 'ghost', 'A Peekaboo Ghost! It hides when you look at it and sneaks up when you don\'t. When it giggles, turn or roll.', 'bad', 30);
    }
  } else {
    // Far off: it drifts out ahead of you, to one side.
    e.state = 'idle';
    e.alpha += (0.85 - e.alpha) * (1 - Math.exp(-dt * 2));
    toward(e, hold(), Math.max(E.keepUp(d) * 1.3, p.speed * 1.3), 1.2, dt);
  }
}
function animGhost(E, e, dt) {
  const u = e.mesh.userData, pp = E.G.player.pos;
  e.mesh.lookAt(pp.x, pp.y, pp.z);
  u.mats[0].opacity = 0.9 * (e.alpha ?? 1); u.mats[1].opacity = 0.95; // its eyes always show
  u.body.position.y = Math.sin(e.t * 2) * 0.8;
  u.hem.forEach((h, k) => { h.rotation.z = Math.sin(e.t * 4 + k) * 0.3; });
  const boo = e.state === 'boo' ? Math.max(0, 1 - e.stateT / 0.5) : 0;
  u.body.scale.setScalar(1 + boo * 0.5);
  u.mouth.scale.set(1 + boo, 0.5 + boo * 1.5, 0.5);
  const up = e.state === 'peek' ? 1.4 + Math.sin(e.t * 20) * 0.2 : boo > 0 ? 1.4 : 0.2 + Math.sin(e.t * 3) * 0.2;
  u.arms.forEach((a, k) => { a.rotation.z = (k ? -1 : 1) * up; });
  if (e.state === 'peek') u.body.rotation.z = Math.sin(e.t * 25) * 0.12; else u.body.rotation.z = 0; // a giggle wobble
  // Shy: its eyes squeeze shut.
  u.eyesG.forEach((o) => o.scale.set(1, e.state === 'shy' ? 0.3 : 1.4, 0.6));
}

// Pumpkin Hopper. ahead: s of your flight it hops to meet; hop: m a hop covers at most (s of it, how high); lob: every
// so many hops it lobs seeds (seeds of them at speed, dmg, gravity); cross: its hit points below this and its lid pops
// (faster hops, more seeds).
export const PUMPKIN = { ahead: 2.2, hop: 40, hopT: 0.55, high: 7, sit: 0.35, lob: 2, seeds: 3, seedSpeed: 60, seedDmg: 9, g: 30, spread: 0.12, cross: 3, crossK: 0.7, crossSeeds: 5, mid: 4 };

function buildPumpkin(hat) {
  const g = new THREE.Group(), orange = lam('#ff8a1f', { emissive: '#3a1a00' }), orange2 = lam('#e86a0a'), glowM = basic('#ffd23a'), vine = lam('#3a8a2a');
  const rig = new THREE.Group(); rig.position.y = -PUMPKIN.mid; g.add(rig);
  const body = new THREE.Group(); body.position.y = 4.4; rig.add(body);
  for (let k = 0; k < 8; k++) add(body, Sph(2, 8, 6), k % 2 ? orange : orange2, { x: Math.cos(k * PI / 4) * 1.2, z: Math.sin(k * PI / 4) * 1.2, s: [0.8, 1.1, 0.8] }); // ribs
  // The carved face, glowing from inside.
  for (const sd of [-1, 1]) add(body, Cone(0.55, 0.9, 3), glowM, { x: sd * 0.9, y: 0.6, z: 2.25, rx: -PI / 2 });
  add(body, Box(1.8, 0.4, 0.2), glowM, { y: -0.7, z: 2.3 });
  for (let k = 0; k < 3; k++) add(body, Box(0.35, 0.35, 0.2), orange, { x: (k - 1) * 0.6, y: -0.55, z: 2.4 }); // teeth
  brows(body, 0.9, 1.3, 2.3, 0.8, 0.5, '#5a2a00');
  const lid = new THREE.Group(); lid.position.y = 2; body.add(lid);
  add(lid, Sph(1.2, 7, 5), orange, { s: [1, 0.4, 1] });
  add(lid, Cyl(0.25, 0.35, 1.2, 5), lam('#5a3a1a'), { y: 0.6 });
  const light = add(body, Sph(1.3, 8, 6), basic('#ffb03a', { transparent: true, opacity: 0.5, depthWrite: false }));
  const legs = [-1, 1].map((sd) => {
    const l = new THREE.Group(); l.position.set(sd * 1, 2.8, 0); rig.add(l);
    add(l, Cyl(0.25, 0.25, 3, 5), vine, { y: -1.4, rz: sd * 0.2 });
    add(l, Sph(0.55, 5, 4), vine, { x: sd * 0.3, y: -2.9, s: [1.2, 0.5, 1.6] });
    return l;
  });
  for (let k = 0; k < 3; k++) add(body, Sph(0.35, 4, 3), vine, { x: Math.cos(k * 2) * 1.6, y: 1.8, z: Math.sin(k * 2) * 1.6 }); // leaves
  Object.assign(g.userData, { body, lid, light, legs });
  if (hat) partyHat(body, 3.2);
  return g;
}
function movePumpkin(E, e, toP, dist, dt) {
  const G = E.G, p = G.player, K = PUMPKIN;
  const next = (s) => { e.state = s; e.stateT = 0; };
  e.vel.set(0, 0, 0);
  const sc = e.mesh.scale.x || 1, cross = e.hp <= K.cross;
  if (cross && !e.crossed) { e.crossed = true; G.audio.tone(140, 0.4, { type: 'sawtooth', vol: 0.06, slide: -60 }); G.fx.emit(e.pos, 20, { colors: ['#ffd23a', '#ff8a1f'], speed: 20, life: 0.6, size: 6 }); }
  const sit = K.sit * (cross ? K.crossK : 1), hopT = K.hopT * (cross ? K.crossK : 1);
  if (e.state === 'hop') {
    const k = Math.min(1, e.stateT / hopT);
    e.pos.lerpVectors(e.hopA, e.hopB, k);
    e.pos.y += 4 * K.high * k * (1 - k);
    if (k >= 1) {
      next('sit');
      e.hops = (e.hops || 0) + 1;
      G.fx.emit(_a.copy(e.pos).setY(e.pos.y - K.mid * sc), 6, { colors: ['#8a6a4a', '#5a8a3a'], speed: 8, life: 0.5, size: 5, up: 5 });
      // Every few hops (each while it's cross) it lobs seeds.
      if ((cross || e.hops % K.lob === 0) && !p.dead && !e.quietBehind && dist < 300) lobSeeds(E, e, cross ? K.crossSeeds : K.seeds, dist);
    }
    return;
  }
  e.state = 'sit';
  e.lobNext = cross || ((e.hops || 0) + 1) % K.lob === 0; // the next landing lobs: its glow flares as it gets ready
  e.pos.y = ground(G, e.pos.x, e.pos.z) - 0.3 + K.mid * sc;
  if (e.stateT >= sit) {
    const to = _a.copy(p.pos).addScaledVector(flat(p, _b), p.speed * K.ahead).sub(e.pos).setY(0).clampLength(0, K.hop).add(e.pos);
    e.hopA = e.pos.clone(); e.hopB = to.clone().setY(ground(G, to.x, to.z) - 0.3 + K.mid * sc);
    next('hop');
    G.audio.tone(cross ? 300 : 220, 0.08, { type: 'triangle', vol: 0.03, slide: 200 });
  }
}
function lobSeeds(E, e, n, dist) {
  const G = E.G, p = G.player, K = PUMPKIN;
  const from = _c.copy(e.pos).setY(e.pos.y + 2);
  const t = Math.max(0.6, dist / K.seedSpeed), aim = _a.copy(p.pos).addScaledVector(p.forward, p.speed * t * Math.min(1, E.leadK() + 0.4)).sub(from).multiplyScalar(1 / t);
  aim.y += 0.5 * K.g * t;
  for (let k = 0; k < n; k++) {
    const dir = _d.copy(aim).applyAxisAngle(Y, (k - (n - 1) / 2) * K.spread);
    const s = E.fireOrb(from, dir, dir.length(), K.seedDmg, '#ffd23a', 0.8);
    s.g = K.g;
  }
  e.lobs = (e.lobs || 0) + 1;
  G.audio.tone(500, 0.15, { type: 'square', vol: 0.04, slide: -300 });
  news(E, 'pumpkin', 'A Pumpkin Hopper is lobbing seeds! Hurt it and it gets cross: faster, and more seeds.', 'warn', 30);
}
function animPumpkin(E, e, dt) {
  const u = e.mesh.userData, K = PUMPKIN, pp = E.G.player.pos;
  e.mesh.lookAt(pp.x, e.pos.y, pp.z);
  const squash = e.state === 'sit' ? 1 - 0.2 * Math.sin(Math.min(1, e.stateT / K.sit) * PI) : 1.1;
  u.body.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
  u.legs.forEach((l, k) => { l.rotation.x = e.state === 'hop' ? (k ? 0.5 : -0.5) : 0; });
  // Cross: its lid's off, floating above, and it glows hot.
  u.lid.position.y = e.crossed ? 4 + Math.sin(e.t * 5) * 0.5 : 2;
  u.lid.rotation.z = e.crossed ? Math.sin(e.t * 3) * 0.6 : 0;
  u.light.material.opacity = 0.35 + Math.sin(e.t * (e.crossed ? 14 : 4)) * 0.15 + (e.crossed ? 0.3 : 0);
  // Ready to lob (the hop before it): it glows hot and puffs up.
  const ready = e.state === 'sit' && e.lobNext && e.stateT > K.sit * 0.2;
  if (ready) { u.light.material.opacity = 0.9; u.body.scale.multiplyScalar(1.15); }
}

// =====================================================================================================================
// Batch 5.
// - Moon Mole (The Moon, Mars, Planet Pebble): digs along under the dust after your shadow (a mound you can see),
//   rumbles, then bursts up out of the ground at you in its fishbowl helmet, throwing up a ring of moon rocks at the top.
// - Gravity Hopper (Low Orbit, Meteor Belt, Ringworld, Alien World): a six-eyed alien frog riding a floating rock. It
//   hops about ahead of you; when its throat glows, its tongue shoots out, and if it catches you it reels you in. Roll
//   or shoot it twice to break free.
// - Patch-Up Hummingbird (rare, every land): zips from one hurt enemy to the next, patching them up. Shoot it first.
//   With no one to patch, it darts in and pecks.
// - Hiccup Imp (Mushroom Forest, Alien World): a purple puff that teleports in short hiccuping hops. A smoke puff shows
//   where it'll pop up next; it fires a spark after each hop.

// Moon Mole. dig: × your speed it digs after your shadow (lag s behind it), under the ground by deep m; rumble: s its
// mound rumbles (the tell) where your shadow will be once it's up (past m on); rise: m/s it bursts up, to your height (if you're within
// high m of the ground); rocks: thrown in a ring at the top, aimed of them at you (speed, dmg); fall: gravity back down; rest: s dug in.
export const MOLE = { dig: 1.15, lag: 1.1, deep: 3, every: [2.5, 4], rumble: 0.9, rise: 110, past: 22, high: 110, top: 4, rocks: 8, aimed: 2, rockSpeed: 45, rockDmg: 9, g: 45, rest: 1.5, mid: 3 };

function buildMole(hat) {
  const g = new THREE.Group(), fur = lam('#8a6a5a'), pink = lam('#ffa0b4'), glass = new THREE.MeshPhongMaterial({ color: '#cfeaff', transparent: true, opacity: 0.35, shininess: 120, depthWrite: false });
  const body = new THREE.Group(); g.add(body);
  add(body, Sph(2.2, 10, 8), fur, { s: [1, 1.25, 1] });
  add(body, Sph(1.4, 8, 6), lam('#b8968a'), { y: -0.4, z: 1.2, s: [1, 1.1, 0.6] }); // tummy
  add(body, Sph(0.55, 6, 5), pink, { y: 1, z: 2.1 }); // nose
  for (const sd of [-1, 1]) {
    add(body, Sph(0.25, 5, 4), lam('#1a1a1a'), { x: sd * 0.7, y: 1.6, z: 1.8 });
    add(body, Box(0.05, 0.05, 1.2), lam('#2a2a2a'), { x: sd * 0.8, y: 0.9, z: 2.2, ry: sd * 0.5 }); // whiskers
  }
  const paws = [-1, 1].map((sd) => add(body, Sph(0.8, 6, 4), pink, { x: sd * 1.9, y: 0.6, z: 1, s: [1.2, 0.5, 1] }));
  add(body, Sph(3.1, 12, 10), glass, { y: 0.8 }); // the fishbowl helmet
  add(body, Tor(2.3, 0.3, 6, 14), lam('#e0e4ec'), { y: -1.2, rx: PI / 2 });
  const mound = new THREE.Group(); g.add(mound);
  const dirt = lam('#c9a878'); // warm dug-up dirt, so it shows on grey moon dust
  add(mound, Sph(3, 8, 5), dirt, { s: [1.3, 0.45, 1.3] });
  for (let k = 0; k < 5; k++) add(mound, Sph(0.7, 4, 3), dirt, { x: Math.cos(k * 1.3) * 2.6, y: 0.2, z: Math.sin(k * 1.3) * 2.6 });
  const ring = add(mound, Tor(6, 0.5, 5, 18), basic('#ffd23a', { transparent: true, opacity: 0 }), { y: 0.3, rx: PI / 2 }); // pulses while it rumbles
  Object.assign(g.userData, { body, paws, mound, ring });
  if (hat) partyHat(body, 3.4);
  return g;
}
function moveMole(E, e, toP, dist, dt) {
  const G = E.G, p = G.player, M = MOLE, sc = e.mesh.scale.x || 1;
  const next = (s) => { e.state = s; e.stateT = 0; };
  e.vel.set(0, 0, 0);
  const floor = ground(G, e.pos.x, e.pos.z, e.pos.y);
  e.floor = floor;
  // Under the dust it can't bump you or be shot (bullets just kick up dirt).
  const under = e.state === 'dig' || e.state === 'rumble' || e.state === 'idle';
  e.shield = under ? 0 : 1;
  if (under) e.contactCd = Math.max(e.contactCd || 0, 0.1);
  if (e.state === 'rise') {
    e.pos.y += M.rise * dt;
    if (e.pos.y >= e.topY) {
      next('fall'); e.fallV = 0;
      e.bursts = (e.bursts || 0) + 1;
      for (let k = 0; k < M.rocks; k++) {
        const a = (k / M.rocks) * PI * 2 + e.seed;
        E.fireOrb(e.pos, _a.set(Math.cos(a), 0.15, Math.sin(a)), M.rockSpeed, M.rockDmg, '#b8b8c0', 1);
      }
      // And a couple flung right at where you're going.
      for (let k = 0; k < M.aimed; k++) E.fireOrb(e.pos, _a.copy(p.pos).addScaledVector(p.forward, (p.speed * dist / M.rockSpeed) * E.leadK()).sub(e.pos).applyAxisAngle(Y, (k - 0.5) * 0.12), M.rockSpeed, M.rockDmg, '#d8d8e0', 1.2);
      G.audio.tone(160, 0.3, { type: 'square', vol: 0.05, slide: -80 });
    }
    return;
  }
  if (e.state === 'fall') {
    e.fallV += M.g * dt;
    e.pos.y -= e.fallV * dt;
    if (e.pos.y <= floor + M.mid * sc) { next('rest'); G.fx.emit(_a.copy(e.pos).setY(floor), 14, { colors: ['#c8c8c8', '#8a8a8a'], speed: 18, life: 0.6, size: 7, up: 8 }); }
    return;
  }
  if (e.state === 'rest') {
    e.pos.y = floor + M.mid * sc;
    if (e.stateT >= M.rest) { next('dig'); e.cd = rand(...M.every); }
    return;
  }
  if (e.state === 'rumble') {
    e.pos.y = floor - M.deep * sc;
    if (Math.random() < dt * 50) G.fx.emit(_a.copy(e.pos).setY(floor + 1), 1, { colors: ['#c9a878', '#ffd23a', '#ffffff'], speed: 10, life: 0.8, size: 6, up: 60 });
    if (e.stateT >= M.rumble) {
      next('rise');
      e.topY = Math.max(floor + 12, p.pos.y + M.top);
      G.audio.tone(80, 0.5, { type: 'sawtooth', vol: 0.07, slide: 120 });
      G.fx.emit(_a.copy(e.pos).setY(floor + 1), 30, { colors: ['#d8d8d8', '#9a9a9a', '#ffffff'], speed: 35, life: 0.8, size: 8, up: 25 });
      news(E, 'mole', 'A Moon Mole! When the dust rumbles under you, move: it bursts up throwing rocks.', 'bad', 30);
    }
    return;
  }
  // Digging (idle too): after your shadow, a little behind it, under the dust.
  e.state = 'dig';
  const f = flat(p, _b), shadow = _a.copy(p.pos).addScaledVector(f, -p.speed * M.lag * 0.3).setY(0);
  const to = _c.copy(shadow).sub(_d.copy(e.pos).setY(0));
  const step = Math.min(to.length(), Math.max(p.speed * M.dig, 40) * dt);
  if (to.lengthSq() > 1e-6) e.pos.addScaledVector(to.normalize(), step);
  e.pos.y = ground(G, e.pos.x, e.pos.z, e.pos.y) - M.deep * sc;
  e.cd -= dt;
  const above = p.pos.y - floor;
  if (e.cd <= 0 && above < M.high && !p.dead && dist < 260) {
    // It pops up where your shadow will be when it's done rumbling.
    const at = _a.copy(p.pos).addScaledVector(f, (p.speed / PACE) * (M.rumble + (above + M.deep) / M.rise) + M.past); // enemy seconds are slower
    e.pos.x = at.x; e.pos.z = at.z;
    next('rumble');
  }
}
function animMole(E, e, dt) {
  const u = e.mesh.userData, sc = e.mesh.scale.x || 1, pp = E.G.player.pos;
  const under = e.state === 'dig' || e.state === 'rumble';
  u.body.visible = !under;
  u.mound.visible = under;
  u.mound.position.y = ((e.floor ?? e.pos.y) - e.pos.y) / sc;
  u.mound.scale.setScalar(e.state === 'rumble' ? 1.2 + Math.sin(e.t * 40) * 0.15 : 1);
  u.mound.rotation.y += dt * (e.state === 'rumble' ? 8 : 1);
  u.ring.material.opacity = e.state === 'rumble' ? 0.5 + Math.sin(e.t * 18) * 0.4 : 0;
  u.ring.scale.setScalar(e.state === 'rumble' ? 1 + (e.stateT / MOLE.rumble) * 0.6 : 1);
  if (e.state === 'dig' && Math.random() < dt * 5) E.G.fx.emit(_a.copy(e.pos).setY(e.floor ?? e.pos.y), 2, { colors: ['#c9a878', '#9a8a6a'], speed: 5, life: 0.6, size: 4, up: 4 }); // a dust trail
  if (!under) {
    e.mesh.lookAt(pp.x, e.pos.y, pp.z);
    u.body.rotation.x = e.state === 'rise' ? -0.4 : e.state === 'fall' ? 0.3 : 0;
    u.paws.forEach((w, k) => { w.rotation.z = Math.sin(e.t * 12 + k * PI) * (e.state === 'rest' ? 0.2 : 0.7); });
  }
}

// Gravity Hopper. hold/side: where it floats ahead of you; hop: every so many s it hops to a new spot (hopT s);
// throat: s its throat glows (the tell) before the tongue shoots (tongue m/s, reach m); a catch (within catchR m)
// reels you in (pull m/s, cap) for hold s, nibbling dmg every bite s; a roll, or two hits on it, breaks free.
export const HOPPER = { hold: 110, side: 35, up: 0, hop: [2.2, 3.4], hopT: 0.7, range: 100, throat: 0.7, tongue: 140, reach: 100, catchR: 8, pull: 30, cap: 34, hold2: 2.6, bite: 0.9, dmg: 5, free: 2, every: [4, 6] };

function buildHopper(hat) {
  const g = new THREE.Group(), skin = lam('#7aef5a', { emissive: '#103a08' }), belly = lam('#e8ffb0'), rockM = lam('#7a6a9a');
  const frog = new THREE.Group(); g.add(frog);
  add(frog, Sph(2.2, 10, 8), skin, { y: 1, s: [1.2, 0.9, 1.1] });
  add(frog, Sph(1.6, 8, 6), belly, { y: 0.6, z: 0.9, s: [1, 0.8, 0.6] });
  const throat = add(frog, Sph(1, 8, 6), basic('#ff6af0', { transparent: true, opacity: 0.0 }), { y: 0.3, z: 1.6 });
  // Six eyes on stalks.
  const stalks = [];
  for (let k = 0; k < 6; k++) {
    const a = (k - 2.5) * 0.45, st = new THREE.Group(); stalks.push(st); st.userData.z0 = -a * 0.6; st.position.set(Math.sin(a) * 1.4, 2.2, Math.cos(a) * 0.6); st.rotation.z = -a * 0.6; frog.add(st);
    add(st, Cyl(0.12, 0.15, 0.8, 4), skin, { y: 0.4 });
    add(st, Sph(0.35, 6, 5), lam('#ffffff'), { y: 0.9 });
    add(st, Sph(0.16, 4, 3), lam('#2a003a'), { y: 0.95, z: 0.28 });
  }
  const legs = [-1, 1].map((sd) => add(frog, Sph(0.9, 6, 4), skin, { x: sd * 1.9, y: 0, z: -0.6, s: [0.7, 0.6, 1.5] }));
  // Its tongue: a pink rope along +z from the mouth (scale.z = its length), with a sticky tip.
  const tongue = new THREE.Group(); tongue.position.set(0, 0.8, 2.1); frog.add(tongue);
  const ropeGeo = Cyl(0.25, 0.25, 1, 5); ropeGeo.rotateX(PI / 2); ropeGeo.translate(0, 0, 0.5);
  const rope = add(tongue, ropeGeo, basic('#ff6aa0'));
  const tip = add(g, Sph(0.9, 6, 5), basic('#ff3a8a'));
  tongue.visible = false; tip.visible = false;
  // The rock it rides, with little craters.
  const rock = add(g, Sph(3, 7, 5), rockM, { y: -1.8, s: [1.4, 0.55, 1.2] });
  for (let k = 0; k < 4; k++) add(rock, Sph(0.5, 4, 3), lam('#5a4a7a'), { x: Math.cos(k * 1.7) * 2, y: 0.8, z: Math.sin(k * 1.7) * 2 });
  Object.assign(g.userData, { frog, throat, legs, tongue, rope, tip, rock, stalks });
  if (hat) partyHat(frog, 3.2);
  return g;
}
function moveHopper(E, e, toP, dist, dt) {
  const G = E.G, p = G.player, H = HOPPER, d = e.def;
  const next = (s) => { e.state = s; e.stateT = 0; };
  const f = flat(p, _b), sd = e.seed > PI ? 1 : -1;
  const spot = () => _a.copy(p.pos).addScaledVector(f, H.hold).addScaledVector(_c.set(-f.z, 0, f.x), sd * H.side * Math.sin(e.t * 0.4 + e.seed)).setY(p.pos.y + H.up);
  e.hpWas ??= e.hp;
  if (e.state === 'grab' || e.state === 'reel') e.contactCd = Math.max(e.contactCd || 0, 0.3); // its tongue does the hurting, not a bump
  if (e.state === 'grab') {
    e.vel.multiplyScalar(Math.exp(-dt * 3));
    e.tongueLen = dist;
    const hurt = e.hp < e.hpWas; e.hpWas = e.hp;
    if (hurt) e.freeHits = (e.freeHits || 0) + 1;
    if (p.dodging || e.freeHits >= H.free || e.stateT >= H.hold2 || p.dead) {
      if (p.dodging || e.freeHits >= H.free) { e.breaks = (e.breaks || 0) + 1; news(E, 'hopperFree', 'Free! A roll, or two hits on it, breaks a Gravity Hopper\'s tongue.', 'good', 30); }
      next('reel'); e.cd = rand(...H.every);
      return;
    }
    shove(G, _c.copy(toP).negate().normalize().multiplyScalar(H.pull * dt * 4), H.cap, 1.5);
    e.biteT = (e.biteT || 0) - dt;
    if (e.biteT <= 0) { e.biteT = H.bite; p.damage(H.dmg); G.audio.tone(260, 0.08, { type: 'square', vol: 0.05 }); }
    return;
  }
  e.hpWas = e.hp;
  if (e.state === 'tongue') {
    e.vel.multiplyScalar(Math.exp(-dt * 3));
    e.tongueLen = Math.min(H.reach, (e.tongueLen || 0) + H.tongue * dt);
    e.mesh.updateMatrixWorld(true);
    const tipAt = e.mesh.userData.tip.getWorldPosition(_d);
    if (tipAt.distanceTo(p.pos) < H.catchR + 4 * (p.sizeScale || 1) && !p.dodging && !p.dead) {
      next('grab'); e.grabs = (e.grabs || 0) + 1; e.freeHits = 0; e.biteT = 0;
      G.audio.tone(500, 0.3, { type: 'sine', vol: 0.06, slide: -300 });
      news(E, 'hopper', 'A Gravity Hopper\'s got you by the tongue! Roll, or hit it twice, to break free.', 'bad', 30);
      return;
    }
    if (e.tongueLen >= H.reach || e.stateT > 1.2) next('reel');
    return;
  }
  if (e.state === 'reel') {
    e.tongueLen = Math.max(0, (e.tongueLen || 0) - H.tongue * 1.5 * dt);
    if (e.tongueLen <= 0) next('idle');
    toward(e, spot(), Math.max(E.keepUp(d), p.speed * 1.4), 1.2, dt);
    return;
  }
  if (e.state === 'throat') {
    e.vel.multiplyScalar(Math.exp(-dt * 3));
    if (e.stateT >= H.throat) { next('tongue'); e.tongueLen = 0; e.aim = _d.copy(p.pos).addScaledVector(p.forward, p.speed * 0.4).clone(); G.audio.tone(900, 0.15, { type: 'triangle', vol: 0.05, slide: -500 }); }
    return;
  }
  if (e.state === 'hop') {
    const k = Math.min(1, e.stateT / H.hopT);
    e.vel.set(0, 0, 0);
    e.pos.lerpVectors(e.hopA, e.hopB, k);
    e.pos.y += Math.sin(k * PI) * 12;
    if (k >= 1) next('idle');
    return;
  }
  // Idle: float on its rock about ahead of you; hop to a new rock now and then; tongue when you're close and ahead.
  toward(e, spot(), Math.max(E.keepUp(d) * 1.2, p.speed * 1.5), 1.2, dt);
  e.cd -= dt;
  e.hopCd = (e.hopCd ?? rand(...H.hop)) - dt;
  const front = -toP.dot(p.forward) / Math.max(dist, 1);
  if (e.cd <= 0 && dist < H.range && front > 0.5 && !p.dead) { next('throat'); G.audio.tone(200, H.throat, { type: 'sine', vol: 0.04, slide: 300 }); return; }
  if (e.hopCd <= 0) {
    e.hopCd = rand(...H.hop); e.hops = (e.hops || 0) + 1;
    e.hopA = e.pos.clone(); e.hopB = spot().clone().add(_c.set(rand(-20, 20), rand(-8, 8), rand(-10, 10)));
    next('hop'); G.audio.tone(330, 0.12, { type: 'triangle', vol: 0.03, slide: 300 });
  }
}
function animHopper(E, e, dt) {
  const u = e.mesh.userData, pp = E.G.player.pos, sc = e.mesh.scale.x || 1;
  const aim = e.state === 'tongue' && e.aim ? e.aim : pp;
  e.mesh.lookAt(aim.x, aim.y, aim.z);
  const len = e.tongueLen || 0, out = len > 0.5;
  u.tongue.visible = out; u.tip.visible = out;
  u.rope.scale.set(1, 1, len / sc);
  u.tip.position.set(0, 0.8 * 1, 2.1 + len / sc);
  u.throat.material.opacity = e.state === 'throat' ? 0.4 + 0.5 * (e.stateT / HOPPER.throat) : 0;
  u.throat.scale.setScalar(e.state === 'throat' ? 1 + e.stateT : 1);
  const hop = e.state === 'hop';
  u.frog.position.y = hop ? 2 : Math.sin(e.t * 3) * 0.2;
  u.legs.forEach((l) => { l.scale.z = hop ? 2.4 : 1.5; });
  u.rock.rotation.y += dt * 0.5;
  u.stalks.forEach((st, k) => { st.rotation.z = st.userData.z0 + Math.sin(e.t * 4 + k) * 0.2; });
}

// Patch-Up Hummingbird. near: m it looks for hurt enemies in; patch: hp it gives back each patch (each patchT s while
// hovering by its patient), never past the patient's own full hp; with no one to patch: it darts in and pecks (every
// s, a windup s tell, then dart s straight at × its speed, dmg).
export const HUMMER = { near: 260, patch: 2, patchT: 1.2, by: 9, hold: 90, side: 30, every: [4.5, 6], windup: 0.45, dart: 0.9, dartK: 1.8, peck: 8 };

function buildHummer(hat) {
  const g = new THREE.Group(), green = lam('#2ae0a0', { emissive: '#063a2a' }), throat = lam('#ff3a6a');
  const body = new THREE.Group(); g.add(body);
  add(body, Sph(1, 8, 6), green, { s: [0.8, 0.8, 1.5] });
  add(body, Sph(0.6, 6, 5), throat, { y: -0.2, z: 0.9 });
  add(body, Sph(0.7, 8, 6), green, { y: 0.4, z: 1.4 }); // head
  add(body, Cone(0.12, 2, 4), lam('#2a2a2a'), { y: 0.35, z: 2.9, rx: PI / 2 }); // beak
  eyes(body, 0.35, 0.6, 1.9, 0.18);
  add(body, Cone(0.5, 1.6, 4), green, { z: -1.8, rx: -PI / 2, s: [1.4, 1, 0.3] }); // tail
  // The bandage bag on a strap, with a little red cross.
  const bag = add(body, Box(1, 0.8, 0.7), lam('#ffffff'), { x: 0.9, y: -0.7, z: 0 });
  add(bag, Box(0.5, 0.15, 0.05), basic('#ff2a2a'), { z: 0.37 });
  add(bag, Box(0.15, 0.5, 0.05), basic('#ff2a2a'), { z: 0.37 });
  const wings = [-1, 1].map((sd) => {
    const w = new THREE.Group(); w.position.set(sd * 0.7, 0.4, 0.2); body.add(w);
    add(w, Sph(1, 6, 4), lam('#b8fff0', { transparent: true, opacity: 0.6 }), { x: sd * 1.3, s: [1.4, 0.08, 0.6] });
    return w;
  });
  const glow = add(g, Sph(1.6, 8, 6), basic('#8aff8a', { transparent: true, opacity: 0, depthWrite: false }), { z: 2.6 });
  Object.assign(g.userData, { body, wings, glow });
  if (hat) partyHat(body, 1.6);
  return g;
}
const fullHp = (x) => x.maxHp || x.hpMax || x.def.hp;
function moveHummer(E, e, toP, dist, dt) {
  const G = E.G, p = G.player, H = HUMMER, d = e.def;
  const next = (s) => { e.state = s; e.stateT = 0; };
  // Its patient: the nearest hurt enemy (no bosses, none that can't be patched).
  let pt = e.patient;
  if (!pt || pt.dead || pt.state === 'falling' || pt.hp >= fullHp(pt) || !E.list.includes(pt)) {
    pt = e.patient = null;
    let bd = H.near;
    for (const x of E.list) {
      if (x === e || x.dead || x.boss || x.def.hp >= 900 || x.type === e.type || x.state === 'falling' || x.hp >= fullHp(x)) continue;
      const dd = x.pos.distanceTo(e.pos);
      if (dd < bd) { bd = dd; pt = x; }
    }
    if (pt) { e.patient = pt; if (e.state !== 'patch') next('fly'); }
  }
  if (pt) {
    const by = _a.copy(pt.pos).add(_c.set(Math.sin(e.t * 3) * H.by, 3 + Math.sin(e.t * 5) * 1.5, Math.cos(e.t * 3) * H.by));
    // It matches its patient's own speed and closes in on top (a patient on the move can't leave it trailing).
    e.vel.lerp(_c.copy(by).sub(e.pos).multiplyScalar(1.5).add(pt.vel).clampLength(0, Math.max(90, pt.vel.length() * 1.5, (p.speed / PACE) * 2)), 1 - Math.exp(-dt * 3));
    if (e.pos.distanceTo(pt.pos) < H.by * 1.8) {
      if (e.state !== 'patch') next('patch');
      e.patchT = (e.patchT || 0) + dt;
      if (e.patchT >= H.patchT) {
        e.patchT = 0;
        pt.hp = Math.min(fullHp(pt), pt.hp + H.patch);
        e.patches = (e.patches || 0) + 1;
        G.fx.emit(pt.pos, 14, { colors: ['#8aff8a', '#ffffff'], speed: 12, life: 0.6, size: 5, up: 8 });
        G.fx.popText(_c.copy(pt.pos).setY(pt.pos.y + 5), `+${H.patch}`);
        G.audio.tone(1300, 0.1, { type: 'sine', vol: 0.04, slide: 400 });
        news(E, 'hummer', 'A Patch-Up Hummingbird is fixing up the others! Shoot it first.', 'warn', 30);
      }
    } else if (e.state === 'patch') next('fly');
    return;
  }
  // No one to patch: buzz about ahead of you, darting in to peck now and then.
  if (e.state === 'windup') {
    // The tell: it backs off a little, glows red and points its beak at you; then it darts, straight (no homing).
    e.vel.lerp(_a.copy(toP).normalize().multiplyScalar(-10), 1 - Math.exp(-dt * 4));
    if (e.stateT >= H.windup) { next('dart'); e.dartDir = toP.clone().normalize(); G.audio.tone(2000, 0.15, { type: 'triangle', vol: 0.04, slide: -800 }); }
    return;
  }
  if (e.state === 'dart') {
    e.vel.copy(e.dartDir).multiplyScalar(Math.max(E.chase(d), p.speed / PACE) * H.dartK);
    if (e.stateT >= H.dart || dist < 6) { next('idle'); e.cd = rand(...H.every); }
    return;
  }
  e.state = e.state === 'fly' || e.state === 'patch' ? 'idle' : e.state;
  const f = flat(p, _b), sd = e.seed > PI ? 1 : -1;
  toward(e, _a.copy(p.pos).addScaledVector(f, H.hold).add(_c.set(-f.z * sd * H.side + Math.sin(e.t * 4) * 8, 6 + Math.sin(e.t * 3) * 6, f.x * sd * H.side)), Math.max(E.keepUp(d) * 1.4, p.speed * 1.6), 2, dt);
  e.cd -= dt;
  if (e.cd <= 0 && dist < 140 && !p.dead) { next('windup'); G.audio.tone(900, H.windup, { type: 'sine', vol: 0.03, slide: 600 }); }
}
function animHummer(E, e, dt) {
  const u = e.mesh.userData, pp = E.G.player.pos;
  const at = e.patient && !e.patient.dead ? e.patient.pos : pp; // it hovers facing you (hummingbirds can fly backwards)
  e.mesh.lookAt(at.x, at.y, at.z);
  u.wings.forEach((w, k) => { w.rotation.z = Math.sin(e.t * 90 + k * PI) * 0.9; });
  u.body.position.y = Math.sin(e.t * 9) * 0.25;
  const wind = e.state === 'windup';
  u.glow.material.color.set(wind ? '#ff5a5a' : '#8aff8a');
  u.glow.material.opacity = e.state === 'patch' ? 0.3 + Math.sin(e.t * 12) * 0.2 : wind ? 0.4 + Math.sin(e.t * 30) * 0.2 : 0;
}

// Hiccup Imp. puff: s a smoke puff shows where it'll pop up next (a short hop, near..far m round a spot ahead of
// you); gone: s it's away between; spark after each hop (speed, dmg); every: s it sits between hiccups.
export const IMP = { ahead: 80, near: 25, far: 60, puff: 0.6, gone: 0.2, sit: [1.3, 2], spark: 75, sparkDmg: 8, sparks: 1, gap: 0.12 };

function buildImp(hat) {
  const g = new THREE.Group(), purple = lam('#a85aff', { emissive: '#2a0a4a' });
  const body = new THREE.Group(); g.add(body);
  for (let k = 0; k < 7; k++) add(body, Sph(1.3 + (k % 3) * 0.3, 7, 5), purple, { x: Math.cos(k) * 1.3, y: Math.sin(k * 2) * 0.8, z: Math.sin(k) * 1.1 }); // a puffy cloud
  eyes(body, 0.6, 0.5, 1.7, 0.4, '#ffffff', '#2a0a4a');
  const mouth = add(body, Sph(0.5, 6, 5), lam('#2a0a4a'), { y: -0.6, z: 1.8, s: [1, 0.6, 0.4] });
  for (const sd of [-1, 1]) add(body, Cone(0.35, 1.2, 4), lam('#ffd23a'), { x: sd * 0.9, y: 2, z: 0.4, rz: -sd * 0.4 }); // little horns
  add(body, Cone(0.3, 1.4, 4), purple, { y: -0.5, z: -2.2, rx: -PI / 2 - 0.4 }); // a pointy tail
  const puff = new THREE.Group(); puff.visible = false; g.add(puff); // where it'll pop up next (placed in world terms by animImp)
  for (let k = 0; k < 5; k++) add(puff, Sph(1.2, 6, 5), lam('#d8c8ff', { transparent: true, opacity: 0.7 }), { x: Math.cos(k * 1.3) * 1.4, y: Math.sin(k) * 0.6, z: Math.sin(k * 1.3) * 1.4 });
  Object.assign(g.userData, { body, mouth, puff });
  if (hat) partyHat(body, 2.8);
  return g;
}
function moveImp(E, e, toP, dist, dt) {
  const G = E.G, p = G.player, K = IMP, u = e.mesh.userData;
  const next = (s) => { e.state = s; e.stateT = 0; };
  e.vel.set(0, 0, 0);
  e.shield = e.state === 'gone' ? 0 : 1; // away between hops: nothing to hit
  if (e.state === 'puff') {
    if (e.stateT >= K.puff) { next('gone'); G.fx.emit(e.pos, 12, { colors: ['#d8c8ff', '#a85aff'], speed: 12, life: 0.4, size: 6 }); }
    return;
  }
  if (e.state === 'gone') {
    if (e.stateT >= K.gone) {
      e.pos.copy(e.to);
      next('pop'); e.hops = (e.hops || 0) + 1; e.sparksLeft = K.sparks; e.sparkT = 0.3;
      G.audio.tone(700, 0.08, { type: 'square', vol: 0.05, slide: 600 }); // hic!
      G.fx.popText(_a.copy(e.pos).setY(e.pos.y + 4), 'hic!');
      G.fx.emit(e.pos, 16, { colors: ['#d8c8ff', '#ffd23a'], speed: 20, life: 0.5, size: 6 });
    }
    return;
  }
  if (e.state === 'pop') {
    e.sparkT -= dt;
    if (e.sparksLeft > 0 && e.sparkT <= 0 && !p.dead && dist < 300) {
      e.sparkT = K.gap; e.sparksLeft--;
      const t = dist / K.spark;
      E.fireOrb(e.pos, _a.copy(p.pos).addScaledVector(p.forward, p.speed * t * E.leadK()).sub(e.pos), K.spark, K.sparkDmg, '#ffd23a', 0.8);
      e.fired = (e.fired || 0) + 1;
    }
    if (e.sparksLeft <= 0 || e.stateT > 1 || p.dead || dist >= 300) { next('sit'); e.cd = rand(...K.sit); }
    return;
  }
  // Sitting: bobbing about, keeping up with you (a hop always lands ahead), till the next hiccup.
  e.state = 'sit';
  e.cd -= dt;
  const f = flat(p, _b);
  e.pos.addScaledVector(f, p.speed * 0.6 * dt);
  if (e.cd <= 0) {
    const a = Math.random() * PI * 2, r = rand(K.near, K.far);
    const base = _a.copy(p.pos).addScaledVector(f, K.ahead + p.speed * (K.puff + K.gone));
    e.to = base.add(_c.set(Math.cos(a) * r, Math.sin(a) * r * 0.4, Math.sin(a) * r * 0.3)).clone();
    const lo = ground(G, e.to.x, e.to.z, e.to.y) + 12, hi = G.terrain.ceilingHeight(e.to.x, e.to.z, e.to.y) - 10;
    if (hi - lo < 10) { e.cd = 0.3; return; } // no room there (a low cave): it tries another spot in a moment
    e.to.y = Math.min(Math.max(e.to.y, lo), hi);
    next('puff');
    news(E, 'imp', 'A Hiccup Imp! The little smoke puff shows where it pops up next. It sparks after each hiccup.', 'warn', 30);
  }
}
function animImp(E, e, dt) {
  const u = e.mesh.userData, pp = E.G.player.pos;
  e.mesh.lookAt(pp.x, pp.y, pp.z);
  const gone = e.state === 'gone';
  u.body.visible = !gone;
  const shrink = e.state === 'puff' ? 1 - 0.5 * (e.stateT / IMP.puff) : e.state === 'pop' ? 1 + Math.max(0, 0.4 - e.stateT) : 1;
  u.body.scale.setScalar(shrink);
  u.body.rotation.z = Math.sin(e.t * 6) * 0.15;
  u.body.position.y = Math.sin(e.t * 4) * 0.4;
  u.mouth.scale.set(1, e.state === 'pop' ? 1.4 : 0.6, 0.4);
  u.puff.visible = e.state === 'puff' && !!e.to;
  if (u.puff.visible) {
    e.mesh.updateMatrixWorld(true);
    u.puff.position.copy(e.mesh.worldToLocal(_a.copy(e.to)));
    u.puff.rotation.y += dt * 3; u.puff.scale.setScalar(0.6 + Math.min(1, e.stateT / IMP.puff) * 0.6);
  }
}
// =====================================================================================================================
// Keeping them where you can shoot them (after every move). Your guns only fire forward, so a foe that sits on your
// tail can't be beaten. A flyer that's been behind you (outside your nose's 90°) for tail s swings back out in front,
// fast (fastK × your speed) and harmless (its attacks wait), till it's ahead again (or swing s): to a spot ahead m
// out, side m off your path. A
// ground foe left behind holds its fire, and once it's far behind (gone m) or has been behind for giveUp s, it
// quietly goes (new ones come up ahead).
// def.tail: its own tail s (the Peekaboo Ghost's creep from behind is the point of it, up to a limit); def.selfFront:
// one that puts itself back in front on its own (Pong Paddles, Hiccup Imp, Moon Mole, Yo-Yo Spider).
export const FRONT = { tail: 3, swing: 8, ahead: 130, side: 35, up: 8, fastK: 2.4, ahead2: 0.35, gone: 350, giveUp: 8 };
export function foeFront(E, e, toP, dist, dt) {
  const G = E.G, p = G.player, F = FRONT, d = e.def;
  if (p.dead || e.dead || d.selfFront) return;
  const front = -toP.dot(p.forward) / Math.max(dist, 1); // 1: dead ahead of your nose, -1: right behind you
  if (d.vent || d.hop) {
    if (front < 0.2) { e.cd = Math.max(e.cd || 0, 0.3); e.quietBehind = true; } else e.quietBehind = false;
    e.behindT = front < 0 ? (e.behindT || 0) + dt : 0;
    if (front < 0 && (dist > F.gone || e.behindT > F.giveUp)) e.vanish = true; // left behind: it gives up (new ones come up ahead)
    return;
  }
  if (e.swingT > 0) {
    e.swingT -= dt;
    const f = flat(p, _b), sd = e.seed > PI ? 1 : -1;
    _a.copy(p.pos).addScaledVector(f, F.ahead).addScaledVector(_c.set(-f.z, 0, f.x), sd * F.side).setY(p.pos.y + F.up);
    _a.y = Math.max(_a.y, ground(G, _a.x, _a.z, _a.y) + 15);
    e.vel.lerp(_c.copy(_a).sub(e.pos).normalize().multiplyScalar(Math.max(d.speed, p.speed / PACE) * F.fastK), 1 - Math.exp(-dt * 3));
    e.cd = Math.max(e.cd || 0, 0.5);
    e.contactCd = Math.max(e.contactCd || 0, 0.2); // it swoops past, it doesn't ram you from behind
    if (front > F.ahead2 || e.swingT <= 0) { e.swingT = 0; e.behindT = 0; }
    return;
  }
  e.behindT = front < 0 ? (e.behindT || 0) + dt : 0;
  if (e.behindT > (d.tail ?? F.tail)) { e.swingT = F.swing; e.swings = (e.swings || 0) + 1; }
}

// =====================================================================================================================
// The TYPES entries (enemies.js spreads them in). foe: one of these (own dice, own move, off in the smoke test); move /
// anim: see above; ownFace: its anim turns it (Enemies.animate leaves it be).
const F = (o) => ({ minScore: 0, foe: true, ownFace: true, kamikaze: false, ...o });
export const FOES = {
  pinwheelWasp: F({ hp: 4, radius: 5, dmg: 14, speed: 44, make: own(buildWasp), move: moveWasp, anim: animWasp, score: 140, weight: 1.5, max: 2, lands: ['Meadowlands', 'Giant\'s Garden'], name: 'Pinwheel Wasp', intro: 'A Pinwheel Wasp! When it turns its back and its tail spins up, a gust is coming. Roll through the ring, then watch for the sting.' }),
  copycatCrow: F({ hp: 4, radius: 5, dmg: 12, speed: 62, make: own(buildCrow), move: moveCrow, anim: animCrow, score: 150, weight: 1.2, max: 2, lands: ['Meadowlands', 'Autumn Woods'], name: 'Copycat Crow', intro: 'A Copycat Crow. It slides the other way when you turn, copies your rolls, and shoots back when you shoot. Rude.' }),
  dustBunny: F({ hp: 1, radius: 4, dmg: 8, speed: 46, make: own(buildBunny), move: moveBunny, anim: animBunny, score: 20, weight: 1.6, kamikaze: true, lands: ['Autumn Woods', 'Haunted Hollow'], name: 'Dust Bunnies', intro: 'Dust Bunnies! A puffed-up one is about to bump you. Leave a few alone and they roll up into something bigger.' }),
  dustBall: F({ hp: 6, radius: 6, dmg: 18, speed: 46, make: own(buildDustBall), move: moveDustBall, anim: animDustBall, score: 120, weight: 0, split: ['dustBunny', 3], lands: ['Autumn Woods', 'Haunted Hollow'], name: 'Dust Ball', quiet: true }),
  boomerangBeetle: F({ hp: 5, radius: 5, dmg: 14, speed: 46, make: own(buildBeetle), move: moveBeetle, anim: animBeetle, score: 150, weight: 1.6, max: 2, lands: ['Canyon Country', 'Lost Temple'], name: 'Boomerang Beetle', intro: 'A Boomerang Beetle! When it winds up, a boomerang is coming. It swings round behind you on the way back. Shoot it out of the air.' }),
  pogoCactus: F({ hp: 5, radius: 7, dmg: 16, speed: 0, make: own(buildCactus), move: moveCactus, anim: animCactus, score: 140, weight: 1.6, max: 2, vent: true, hop: true, markerUp: 10, lands: ['Dune Sea', 'Salt Mirror'], name: 'Pogo Cactus', intro: 'A Pogo Cactus! It bounces up to your height and sprays needles at the top. Shoot it while it coils its spring.' }),
  snowballRumbler: F({ hp: 4, radius: 5, dmg: 16, speed: 0, make: own(buildSnowball), move: moveSnowball, anim: animSnowball, score: 140, weight: 1.6, max: 2, vent: true, hop: true, markerUp: 9, lands: ['Frozen Peaks', 'Hollow Peaks'], name: 'Snowball Rumbler', intro: 'A Snowball Rumbler! It gets bigger the longer it rolls. When it crouches and crunches, it leaps at you.' }),
  yoyoSpider: F({ hp: 5, radius: 5, dmg: 15, speed: 40, make: own(buildSpider), move: moveSpider, anim: animSpider, selfFront: true, score: 140, weight: 1.6, max: 2, lands: ['Crystal Caverns', 'Lost Temple'], name: 'Yo-Yo Spider', intro: 'A Yo-Yo Spider! It spins, then drops across your path on its thread. Shoot the thread and down it goes.' }),
  lavaBlob: F({ hp: 6, radius: 6, dmg: 14, speed: 38, make: own(buildLavaBlob), move: moveLavaBlob, anim: animLavaBlob, score: 110, weight: 1.6, max: 2, split: ['lavaBlobling', 3], lands: ['Volcano Land'], name: 'Lava Lamp Blob', intro: 'A Lava Lamp Blob! It lobs lava, and bursts into little blobs. Leave them alone and they flow back together.' }),
  lavaBlobling: F({ hp: 1, radius: 3, dmg: 8, speed: 44, make: own((h) => buildLavaBlob(h, true)), move: moveBlobling, anim: animLavaBlob, score: 15, weight: 0, kamikaze: true, quiet: true, lands: ['Volcano Land'], name: 'Lava Blobling' }),
  bubbleFrog: F({ hp: 4, radius: 5, dmg: 12, speed: 46, make: own(buildFrog), move: moveFrog, anim: animFrog, score: 130, weight: 1.5, max: 2, lands: ['Tropical Archipelago', 'Sunken Reef'], name: 'Bubble Frog', intro: 'A Bubble Frog! When its cheeks puff up, bubbles are coming. One that catches you holds you still. Roll to pop out.' }),
  inkSquid: F({ hp: 4, radius: 5, dmg: 12, speed: 50, make: own(buildSquid), move: moveSquid, anim: animSquid, score: 140, weight: 1.5, max: 2, lands: ['Sunken Reef', 'Gas Giant'], name: 'Ink Squid', intro: 'An Ink Squid! Get close and it squirts ink and jets off. Fly through the cloud and you\'ll see spots.' }),
  windupKnight: F({ hp: 6, radius: 5, dmg: 20, speed: 48, make: own(buildKnight), move: moveKnight, anim: animKnight, score: 160, weight: 1.5, max: 2, lands: ['Princess Kingdom', 'Cloud Kingdom'], name: 'Wind-Up Knight', intro: 'A Wind-Up Knight! When its key spins up and ticks, it jousts. Its tin front bounces bullets: get behind it, or hit it while it runs down.' }),
  jackCloud: F({ hp: 5, radius: 5, dmg: 12, speed: 40, make: own(buildJack), move: moveJack, anim: animJack, score: 150, weight: 1.5, max: 2, reach: 55, scale: 1, lands: ['Cloud Kingdom', 'Sky Islands'], name: 'Jack-in-the-Cloud', intro: 'A Jack-in-the-Cloud! A rattling box is about to spring a punch. Its head takes double damage while it\'s out.' }),
  ribbonSerpent: F({ hp: 999, radius: 4, dmg: 16, speed: 52, make: own(buildRibbon), move: moveRibbon, anim: animRibbon, score: 220, weight: 1.1, max: 1, reach: 90, scale: 1, lands: ['Princess Kingdom', 'Sky Islands'], name: 'Ribbon Serpent', intro: 'A Ribbon Serpent! Its head can\'t be hurt until you\'ve shot off all the ribbon behind it.' }),
  gumballGatling: F({ hp: 7, radius: 5, dmg: 14, speed: 0, make: own(buildGumball), move: moveGumball, anim: animGumball, score: 150, weight: 1.6, max: 2, vent: true, hop: true, markerUp: 8, lands: ['Candy Kingdom'], name: 'Gumball Gatling', intro: 'A Gumball Gatling! When it cranks its handle, it sprays bouncy gumballs. Very sweet. Very rude.' }),
  marbleRoller: F({ hp: 6, radius: 5, dmg: 20, speed: 0, make: own(buildMarble), move: moveMarble, anim: animMarble, score: 150, weight: 1.6, max: 2, vent: true, hop: true, lands: ['Blockland'], name: 'Marble Roller', intro: 'A Marble Roller! It bounces off everything and kicks itself up at you. Pinball, but you are the ball. Wait, no, it is.' }),
  pongPaddles: F({ hp: 999, radius: 4, dmg: 14, speed: 0, make: own(buildPong), move: movePong, anim: animPong, selfFront: true, score: 160, weight: 1.5, max: 1, hop: true, reach: 50, scale: 1, lands: ['Neon Grid'], name: 'Pong Paddles', intro: 'Pong Paddles! They bat a glowing ball across your path, faster each hit. Time your pass, or shoot both paddles down.' }),
  magnetBot: F({ hp: 6, radius: 5, dmg: 16, speed: 46, make: own(buildMagnet), move: moveMagnet, anim: animMagnet, score: 150, weight: 1.5, max: 2, lands: ['Metropolis', 'Blockland'], name: 'Magnet Bot', intro: 'A Magnet Bot! When its magnet glows, it pulls you in towards its spikes. Turn away, or hit the glowing magnet for double damage.' }),
  alarmClock: F({ hp: 6, radius: 5, dmg: 12, speed: 50, make: own(buildClock), move: moveClock, anim: animClock, score: 150, weight: 1.5, max: 2, lands: ['Metropolis', 'Stratosphere'], name: 'Alarm Clock Bomber', intro: 'An Alarm Clock Bomber! When it rings, ticking bells are coming. Hit it twice while it rings to snooze it.' }),
  peekabooGhost: F({ hp: 5, radius: 5, dmg: 12, speed: 44, make: own(buildGhost), move: moveGhost, anim: animGhost, tail: 7, score: 150, weight: 1.6, max: 2, lands: ['Haunted Hollow'], name: 'Peekaboo Ghost', intro: 'A Peekaboo Ghost! It hides when you look at it and sneaks up when you don\'t. Keep it in your sights.' }),
  moonMole: F({ hp: 6, radius: 5, dmg: 18, speed: 0, make: own(buildMole), move: moveMole, anim: animMole, selfFront: true, score: 150, weight: 1.6, max: 2, vent: true, hop: true, markerUp: 8, lands: ['The Moon', 'Mars', 'Planet Pebble'], name: 'Moon Mole', intro: 'A Moon Mole! It digs after your shadow. When the dust rumbles, move: it bursts up throwing rocks.' }),
  gravityHopper: F({ hp: 6, radius: 5, dmg: 14, speed: 44, make: own(buildHopper), move: moveHopper, anim: animHopper, score: 150, weight: 1.5, max: 2, reach: 110, scale: 1, lands: ['Low Orbit', 'Meteor Belt', 'Ringworld', 'Alien World'], name: 'Gravity Hopper', intro: 'A Gravity Hopper! When its throat glows, its tongue shoots out. Caught? Roll, or hit it twice, to break free.' }),
  patchHummer: F({ hp: 3, radius: 3, dmg: 8, speed: 60, make: own(buildHummer), move: moveHummer, anim: animHummer, tail: 6, score: 130, weight: 0.5, max: 1, lands: ['Meadowlands', 'Autumn Woods', 'Canyon Country', 'Dune Sea', 'Frozen Peaks', 'Hollow Peaks', 'Crystal Caverns', 'Volcano Land', 'Tropical Archipelago', 'Metropolis', 'Sunken Reef', 'Giant\'s Garden', 'Mushroom Forest', 'Neon Grid', 'Princess Kingdom', 'Candy Kingdom', 'Blockland', 'Salt Mirror', 'Sky Islands', 'Cloud Kingdom', 'Stratosphere', 'Low Orbit', 'Meteor Belt', 'Gas Giant', 'The Moon', 'Mars', 'Planet Pebble', 'Ringworld', 'Alien World', 'Haunted Hollow', 'Lost Temple'], name: 'Patch-Up Hummingbird', intro: 'A Patch-Up Hummingbird! It patches up hurt enemies. Shoot it first.' }),
  hiccupImp: F({ hp: 4, radius: 4, dmg: 10, speed: 0, make: own(buildImp), move: moveImp, anim: animImp, selfFront: true, score: 140, weight: 1.5, max: 2, hop: true, lands: ['Mushroom Forest', 'Alien World'], name: 'Hiccup Imp', intro: 'A Hiccup Imp! The little smoke puff shows where it pops up next. It sparks after each hiccup.' }),
  pumpkinHopper: F({ hp: 6, radius: 5, dmg: 14, speed: 0, make: own(buildPumpkin), move: movePumpkin, anim: animPumpkin, score: 140, weight: 1.6, max: 2, vent: true, hop: true, markerUp: 9, lands: ['Haunted Hollow', 'Autumn Woods'], name: 'Pumpkin Hopper', intro: 'A Pumpkin Hopper! It hops along the ground lobbing glowing seeds. Hurt it and its lid pops: it gets cross, and faster.' }),
};
// Packs (Enemies.placeGroup) and small fry (count a third toward Hold The Line's caps).
export const FOE_SWARMS = { dustBunny: 4 };
export const FOE_SMALL = { dustBunny: 1 / 3, lavaBlobling: 1 / 3 };
// Sticker Book pages: [icon, caption once beaten, hint while it's a gap].
export const FOE_STICKERS = {
  pinwheelWasp: ['🌀', 'Huffed, puffed, and blew itself away.', 'Buzzes about green, grassy places.'],
  copycatCrow: ['🎩', 'Copied everything you did. Except winning.', 'Follows you about leafy lands, doing what you do.'],
  dustBunny: ['🐰', 'A fluffball with a grudge. Now just fluff.', 'Hops about in packs where it\'s dusty and dim.'],
  dustBall: ['🧶', 'All the dust bunnies at once. Then none of them.', 'What dust bunnies become when you leave them alone.'],
  boomerangBeetle: ['🪃', 'Threw it. It came back. You didn\'t miss.', 'Glints in the sun over red rock and old ruins.'],
  pogoCactus: ['🌵', 'Boing, boing, bonk.', 'Bounces about where it\'s dry and flat.'],
  snowballRumbler: ['⛄️', 'Rolled up big. Melted down small.', 'Rolls down cold mountainsides, getting bigger.'],
  yoyoSpider: ['🕷️', 'Up, down, up, down, snip.', 'Hangs about in dark, glittery places and old ruins.'],
  lavaBlob: ['🫠', 'Groovy. Gooey. Gone.', 'Floats about where the ground glows.'],
  lavaBlobling: ['🟠', 'A little blob that never got its big blob back.', 'Comes out of something bigger and gooier.'],
  bubbleFrog: ['🐸', 'Blew its last bubble. Pop.', 'Bobs about warm islands and under the sea.'],
  inkSquid: ['🦑', 'Inked you. Got inked back.', 'Darts about deep water and stripy clouds.'],
  windupKnight: ['🛡️', 'Wound up. Ran down. Fell over.', 'Jousts in the skies over castles.'],
  jackCloud: ['🎁', 'Surprise! Oh. It was you.', 'Waits on a little cloud, wrapped up.'],
  ribbonSerpent: ['🎀', 'All tied up in knots.', 'Weaves through pink skies and floating islands.'],
  gumballGatling: ['🍭', 'Out of gumballs. Out of luck.', 'Runs about somewhere sugary on funny legs.'],
  marbleRoller: ['🎱', 'Bounced once too often.', 'Rolls about where everything is a block.'],
  pongPaddles: ['🏓', 'Game, set, match.', 'Rallies across the sky where everything glows.'],
  magnetBot: ['🧲', 'Pulled itself to pieces.', 'Hums over tall towers and blocky streets.'],
  alarmClock: ['⏰️', 'Snoozed for good.', 'Rings over busy cities and high, thin air.'],
  peekabooGhost: ['👻', 'Peekaboo. Found you.', 'Hides when you look, where the trees are spooky.'],
  moonMole: ['🌑', 'Popped up once too often.', 'Digs about under grey and red dust.'],
  gravityHopper: ['🐸', 'Tongue-tied for good.', 'Hops about floating rocks far from home.'],
  patchHummer: ['🩹', 'Ran out of plasters.', 'Rare. Buzzes about anywhere, fixing things up.'],
  hiccupImp: ['😈', 'Hic! Hic! Gone.', 'Pops in and out where the mushrooms glow.'],
  pumpkinHopper: ['🎃', 'Lid off. Lights out.', 'Hops about where the leaves turn orange.'],
};
