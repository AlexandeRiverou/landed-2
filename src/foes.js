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
// Pogo Cactus. sit: s it coils its spring (it shakes: here it comes); hop: s in the air; reach: m it hops at most (to
// where you'll be over the ground); high: its bounce's height range (m over the ground; it aims at your height);
// needles: in the ring at the top, at speed (enemy units) and dmg, aimed: extra ones at you; range: m it bothers.
export const POGO = { mid: 6, sit: 0.9, hop: 2, reach: 140, high: [30, 90], needles: 10, aimed: 2, speed: 60, dmg: 9, range: 380, lead: 1.2 };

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
    if (e.stateT >= P.sit && dist < P.range && !p.dead) {
      // Hop at where you'll be (over the ground), as high as you fly (within its range).
      const from = e.pos.clone(), lead = _a.copy(p.pos).addScaledVector(flat(p, _b), p.speed * P.hop * 0.6).sub(from).setY(0);
      const to = from.clone().add(lead.clampLength(0, P.reach));
      const g0 = ground(G, from.x, from.z), g1 = ground(G, to.x, to.z);
      e.hopA = from; e.hopB = to.setY(g1 - 0.3 + P.mid * (e.mesh.scale.x || 1));
      e.hopH = THREE.MathUtils.clamp(p.pos.y - Math.max(g0, g1) - P.mid, P.high[0], P.high[1]);
      e.sprayed = false;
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
// The TYPES entries (enemies.js spreads them in). foe: one of these (own dice, own move, off in the smoke test); move /
// anim: see above; ownFace: its anim turns it (Enemies.animate leaves it be).
const F = (o) => ({ minScore: 0, foe: true, ownFace: true, kamikaze: false, ...o });
export const FOES = {
  pinwheelWasp: F({ hp: 4, radius: 5, dmg: 14, speed: 44, make: own(buildWasp), move: moveWasp, anim: animWasp, score: 140, weight: 1.5, max: 2, lands: ['Meadowlands', 'Giant\'s Garden'], name: 'Pinwheel Wasp', intro: 'A Pinwheel Wasp! When it turns its back and its tail spins up, a gust is coming. Roll through the ring, then watch for the sting.' }),
  copycatCrow: F({ hp: 4, radius: 5, dmg: 12, speed: 62, make: own(buildCrow), move: moveCrow, anim: animCrow, score: 150, weight: 1.2, max: 2, lands: ['Meadowlands', 'Autumn Woods'], name: 'Copycat Crow', intro: 'A Copycat Crow. It slides the other way when you turn, copies your rolls, and shoots back when you shoot. Rude.' }),
  dustBunny: F({ hp: 1, radius: 4, dmg: 8, speed: 46, make: own(buildBunny), move: moveBunny, anim: animBunny, score: 20, weight: 1.6, kamikaze: true, lands: ['Autumn Woods', 'Haunted Hollow'], name: 'Dust Bunnies', intro: 'Dust Bunnies! A puffed-up one is about to bump you. Leave a few alone and they roll up into something bigger.' }),
  dustBall: F({ hp: 6, radius: 6, dmg: 18, speed: 46, make: own(buildDustBall), move: moveDustBall, anim: animDustBall, score: 120, weight: 0, split: ['dustBunny', 3], lands: ['Autumn Woods', 'Haunted Hollow'], name: 'Dust Ball', quiet: true }),
  boomerangBeetle: F({ hp: 5, radius: 5, dmg: 14, speed: 46, make: own(buildBeetle), move: moveBeetle, anim: animBeetle, score: 150, weight: 1.6, max: 2, lands: ['Canyon Country', 'Lost Temple'], name: 'Boomerang Beetle', intro: 'A Boomerang Beetle! When it winds up, a boomerang is coming. It swings round behind you on the way back. Shoot it out of the air.' }),
  pogoCactus: F({ hp: 6, radius: 7, dmg: 16, speed: 0, make: own(buildCactus), move: moveCactus, anim: animCactus, score: 140, weight: 1.6, max: 2, vent: true, hop: true, markerUp: 10, lands: ['Dune Sea', 'Salt Mirror'], name: 'Pogo Cactus', intro: 'A Pogo Cactus! It bounces up to your height and sprays needles at the top. Shoot it while it coils its spring.' }),
};
// Packs (Enemies.placeGroup) and small fry (count a third toward Hold The Line's caps).
export const FOE_SWARMS = { dustBunny: 4 };
export const FOE_SMALL = { dustBunny: 1 / 3 };
// Sticker Book pages: [icon, caption once beaten, hint while it's a gap].
export const FOE_STICKERS = {
  pinwheelWasp: ['🌀', 'Huffed, puffed, and blew itself away.', 'Buzzes about green, grassy places.'],
  copycatCrow: ['🎩', 'Copied everything you did. Except winning.', 'Follows you about leafy lands, doing what you do.'],
  dustBunny: ['🐰', 'A fluffball with a grudge. Now just fluff.', 'Hops about in packs where it\'s dusty and dim.'],
  dustBall: ['🧶', 'All the dust bunnies at once. Then none of them.', 'What dust bunnies become when you leave them alone.'],
  boomerangBeetle: ['🪃', 'Threw it. It came back. You didn\'t miss.', 'Glints in the sun over red rock and old ruins.'],
  pogoCactus: ['🌵', 'Boing, boing, bonk.', 'Bounces about where it\'s dry and flat.'],
};
