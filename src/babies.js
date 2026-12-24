// Lost baby planes: once in each land a tiny lost plane hides somewhere off your path: sitting in a field, perched on a
// hill, bobbing on the water, or (where there's no ground) tumbling in the sky. It's small and alive: it hops, looks
// around, flutters its wings, its propeller sputters out little puffs, and a "?" bubble bobs over it. Near it you hear
// it cheep (faster the closer you get) and the HUD notices. Fly close and it perks up and tucks in behind you.
//
// Then lead it home: its nest appears a good way off, with a big mama plane circling over it, and a little HUD chip
// points the way. The baby flies at your wing, in view the whole way, but it's small: it can't keep up with a long boost or a wild chase. Lose
// it and it stops where it is, circles and cries, and the chip points back to it. Bring it to the nest and the two
// loop together and fly off: points, and a hangar coin (at most BABY.coins a flight, so it's never a coin farm,
// David Dec 10).
//
// Rolls its own dice (a small seeded generator), so the world's rolls stay the same.
import * as THREE from 'three';
import { makeTextSprite } from './models.js';
import { groundAt } from './objectives.js';
import { seeded } from './thermals.js';
import { curveDrop } from './curve.js';
import { world } from './world.js';

export const BABY = {
  first: [40, 80],        // s into a land before its baby hides
  every: [300, 420],      // s after one goes (home or lost) before another can hide in the same land
  ahead: [450, 650],      // m ahead of you…
  side: [140, 240],       // …and this far off your line, left or right
  life: 240,              // s it waits to be found
  lose: 1800,             // m: a baby this far behind (waiting or lost) is gone
  catch: 20,              // m: fly this close and it joins you
  hear: 260,              // m: within this it cheeps, faster the closer you are
  hint: 200,              // m: within this the HUD notices
  keep: 62,               // m/s: its top speed. You cruise at 44 m/s; boost long and it falls behind
  wing: [8, 2.5, 5],      // m: where it flies beside you (right, up, back), so it stays in view
  stray: 200,             // m: further than this from you for strayT s and it's lost again
  strayT: 2.5,
  home: [1000, 1350],     // m from where you find it to the nest
  homeR: 50,              // m: the baby this close to the nest (sideways) and…
  homeUp: 150,            // …no higher than this over it is home
  hug: 7,                 // s the reunion lasts before the family flies off
  points: 150,            // a rescue
  joinPoints: 20,         // finding it
  coins: 2,               // most hangar coins a flight's rescues pay
};

const COLORS = [['#ff8fb1', '#ffd23a'], ['#6ad1ff', '#ff8a3a'], ['#9be36a', '#ff6a8a'], ['#ffb84a', '#6a7cff'], ['#c79bff', '#5ce0b8']];
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _v = new THREE.Vector3(), _q = new THREE.Quaternion();
const _m = new THREE.Matrix4(), _up = new THREE.Vector3(0, 1, 0);

// A chubby little plane, nose along -Z, about 3.4 m wingspan at scale 1. Big eyes on the nose, flutter-able wings,
// a propeller, a tail fin and a tuft on top.
function makePlane(col, trim, mats, scale = 1) {
  const lam = (c) => { const m = new THREE.MeshLambertMaterial({ color: c, flatShading: true }); mats.push(m); return m; };
  const add = (p, geo, m, x = 0, y = 0, z = 0, s = null, r = null) => {
    const o = new THREE.Mesh(geo, m); o.position.set(x, y, z);
    if (s) o.scale.set(...s); if (r) o.rotation.set(...r);
    p.add(o); return o;
  };
  const g = new THREE.Group(), body = new THREE.Group();
  g.add(body); g.scale.setScalar(scale);
  const paint = lam(col), tr = lam(trim), white = lam('#ffffff'), ink = lam('#231f2e');
  add(body, new THREE.SphereGeometry(1, 14, 10), paint, 0, 0, 0, [0.85, 0.8, 1.5]);
  add(body, new THREE.SphereGeometry(0.8, 12, 8), lam('#fff4e4'), 0, -0.3, -0.1, [0.85, 0.55, 1.3]);
  const eyes = [], pupils = [];
  for (const s of [-1, 1]) {
    const e = add(body, new THREE.SphereGeometry(0.34, 10, 8), white, s * 0.36, 0.28, -1.12);
    eyes.push(e);
    pupils.push(add(e, new THREE.SphereGeometry(0.17, 8, 6), ink, 0, 0.02, -0.24));
    add(body, new THREE.SphereGeometry(0.14, 6, 4), lam('#ff9aa8'), s * 0.62, -0.08, -1.0, [1, 0.6, 0.6]);
  }
  const wings = [];
  for (const s of [-1, 1]) {
    const w = new THREE.Group(); w.position.set(s * 0.5, -0.1, -0.1); body.add(w);
    add(w, new THREE.BoxGeometry(1.5, 0.16, 0.85), paint, s * 0.75, 0, 0);
    add(w, new THREE.BoxGeometry(0.3, 0.18, 0.86), tr, s * 1.4, 0, 0);
    wings.push(w);
  }
  const tail = new THREE.Group(); tail.position.set(0, 0.2, 1.25); body.add(tail);
  add(tail, new THREE.BoxGeometry(0.14, 0.85, 0.55), tr, 0, 0.45, 0.05, null, [-0.35, 0, 0]);
  add(tail, new THREE.BoxGeometry(1.5, 0.12, 0.45), paint, 0, 0, 0.1);
  add(body, new THREE.ConeGeometry(0.28, 0.4, 8), tr, 0, 0, -1.55, null, [-Math.PI / 2, 0, 0]);
  const prop = new THREE.Group(); prop.position.set(0, 0, -1.72); body.add(prop);
  add(prop, new THREE.BoxGeometry(1.9, 0.16, 0.06), white);
  add(prop, new THREE.BoxGeometry(0.16, 1.9, 0.06), white);
  for (let k = 0; k < 3; k++) add(body, new THREE.ConeGeometry(0.1, 0.45, 5), tr, (k - 1) * 0.16, 0.86, -0.25 + k * 0.08, null, [(k - 1) * 0.3, 0, (k - 1) * -0.4]);
  Object.assign(g.userData, { body, eyes, pupils, wings, prop, tail, blink: 2 });
  return g;
}

// Woven nest on a grassy mound with a windsock (or, with no ground, on a little floating rock under a balloon).
function makeNest(col, trim, mats, float) {
  const lam = (c) => { const m = new THREE.MeshLambertMaterial({ color: c, flatShading: true }); mats.push(m); return m; };
  const g = new THREE.Group(), twig = lam('#8a5a32'), twig2 = lam('#a8743e');
  const base = new THREE.Mesh(float ? new THREE.DodecahedronGeometry(16, 0) : new THREE.CylinderGeometry(14, 26, 10, 12), lam(float ? '#8a8494' : '#6cbf52'));
  base.position.y = float ? -10 : -2; if (float) base.scale.set(1.3, 0.6, 1.3);
  g.add(base);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(10, 3, 8, 22), twig);
  ring.rotation.x = Math.PI / 2; ring.position.y = 4; g.add(ring);
  const bed = new THREE.Mesh(new THREE.CylinderGeometry(9, 7, 2, 14), lam(trim)); bed.position.y = 3; g.add(bed);
  for (let k = 0; k < 22; k++) {
    const a = (k / 22) * Math.PI * 2, t = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 8), k % 2 ? twig : twig2);
    t.position.set(Math.cos(a) * 11, 4 + (k % 3) * 0.8, Math.sin(a) * 11);
    t.rotation.set(0.4 * Math.sin(k * 2.1), -a, 0.5 * Math.cos(k * 1.3)); g.add(t);
  }
  const eggs = [];
  for (let k = 0; k < 3; k++) { const e = new THREE.Mesh(new THREE.SphereGeometry(1.3, 10, 8), lam(k ? '#fff4e4' : col)); e.scale.y = 1.3; e.position.set((k - 1) * 2.6, 5.2, (k % 2) * 1.4); g.add(e); eggs.push(e); }
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 22, 6), lam('#e8e0d0'));
  pole.position.set(15, 11, 0); g.add(pole);
  const sock = new THREE.Group(); sock.position.set(15, 21, 0); g.add(sock);
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.6, 7, 10, 1, true), lam(col));
  cone.material.side = THREE.DoubleSide; cone.rotation.z = Math.PI / 2; cone.position.x = 3.5; sock.add(cone);
  let balloon = null;
  if (float) {
    balloon = new THREE.Group(); balloon.position.y = 44; g.add(balloon);
    const b = new THREE.Mesh(new THREE.SphereGeometry(10, 14, 10), lam(col)); b.scale.y = 1.15; balloon.add(b);
    for (const s of [-1, 1]) { const r = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 34, 4), lam('#e8e0d0')); r.position.set(s * 6, -24, 0); r.rotation.z = s * 0.18; balloon.add(r); }
  }
  Object.assign(g.userData, { sock, eggs, balloon });
  return g;
}

export class LostBabies {
  constructor(G) {
    this.G = G;
    this.baby = null;     // { g, state: 'hiding' | 'following' | 'lost' | 'home', pos, vel, … }
    this.nest = null;     // { g, mama, pos, … }
    this.ok = false;
    this.waitT = 0;
    this.coinsLeft = BABY.coins;
    this.found = this.saved = 0;   // this flight
    this.tip = false;
    this.trail = [];
    this.rng = seeded(0xba6e5);
    this.R = (a, b) => a + this.rng() * (b - a);
    this.off = typeof window !== 'undefined' && !!window.__smokeNoBabies; // the smoke test measures other things undisturbed
    this.chip = null;
    if (typeof document !== 'undefined') {
      this.chip = document.getElementById('baby-home');
      this.chipIco = this.chip?.querySelector('.ico');
      this.chipTxt = this.chip?.querySelector('b');
    }
  }

  resetRun() { this.coinsLeft = BABY.coins; this.found = this.saved = 0; this.tip = false; }

  // Each land starts afresh: whatever was out there goes, and this land's baby hides a little later.
  configure(z) {
    const going = this.baby && (this.baby.state === 'following' || this.baby.state === 'lost');
    if (going && !this.off) this.G.ui?.notify('Your baby plane saw its family in the clouds and flew off to them.', 'info', 3, 1);
    this.drop();
    this.ok = !!z;
    this.waitT = this.R(...BABY.first);
    this.rng = seeded((Math.floor((this.G.time || 0) * 1000) ^ 0xba6e5) | 0);
  }

  allowed() {
    const G = this.G;
    return this.ok && !this.off && !G.rush?.on && !G.portals?.active && !G.objectives?.current?.lesson && !G.terrain?.stale
      && !G.enemies?.list?.some((e) => e.boss && !e.dead);
  }

  disposeGroup(o) {
    if (!o) return;
    this.G.scene.remove(o.g);
    o.g.traverse((m) => { if (m.isMesh) m.geometry.dispose(); });
    for (const m of o.mats) { m.map?.dispose(); m.dispose(); }
  }

  drop() {
    this.disposeGroup(this.baby); this.disposeGroup(this.nest);
    this.baby = this.nest = null;
    this.trail.length = 0;
    this.waitT = this.R(...BABY.every);
    if (this.chip) this.chip.style.display = 'none';
  }

  // Where to sit: a few spots ahead and off to one side; on the ground (often the highest, a perch on a hill), or in
  // the sky where there's no ground. Under a roof it stays between floor and roof.
  spot(d, s) {
    const G = this.G, p = G.player, f = _a.copy(p.forward).setY(0);
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    const pos = new THREE.Vector3(p.pos.x + f.x * d - f.z * s, 0, p.pos.z + f.z * d + f.x * s);
    let g = groundAt(G, pos.x, pos.z, p.pos.y), float = g < -200 || world.floor < -200; // space: the ground is far below
    if (!float && this.rng() < 0.5) { // look round for a hill to perch on
      let best = g;
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2, x = pos.x + Math.cos(a) * 60, z = pos.z + Math.sin(a) * 60, h = groundAt(G, x, z, p.pos.y);
        if (h > best) { best = h; pos.x = x; pos.z = z; }
      }
      g = best;
    }
    pos.y = float ? p.pos.y + this.R(-30, 60) : g + 1.6;
    const roof = G.terrain.ceilingHeight?.(pos.x, pos.z, pos.y) ?? Infinity;
    if (pos.y > roof - 10) pos.y = Math.max(g + 1.6, roof - 10);
    return { pos, float };
  }

  // Hide a baby d m ahead (and s m off your line; the developer menu passes its own).
  hide(d = this.R(...BABY.ahead), s = (this.rng() < 0.5 ? -1 : 1) * this.R(...BABY.side)) {
    this.disposeGroup(this.baby); this.disposeGroup(this.nest);
    this.baby = this.nest = null; this.trail.length = 0;
    const { pos, float } = this.spot(d, s);
    const [col, trim] = COLORS[Math.floor(this.rng() * COLORS.length)];
    const mats = [], g = makePlane(col, trim, mats, 1);
    const bubble = makeTextSprite(['?'], 4, { w: 256, h: 256, size: 190, bg: '#ffffff' });
    mats.push(bubble.material);
    bubble.position.y = 3.2;
    g.add(bubble);
    g.position.copy(pos);
    g.rotation.y = this.rng() * Math.PI * 2;
    this.G.scene.add(g);
    this.baby = { g, mats, col, trim, bubble, state: 'hiding', pos: g.position, seat: pos.clone(), vel: new THREE.Vector3(), float,
      life: BABY.life, t: 0, cheepT: 0, hopT: 1, puffT: 0.5, strayT: 0, hinted: false, yaw: g.rotation.y };
    return this.baby;
  }

  // The nest, BABY.home m from here, away from you (roughly ahead), with mama circling over it.
  makeHome(at) {
    const G = this.G, b = this.baby, p = G.player, f = _a.copy(p.forward).setY(0);
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize().applyAxisAngle(_up, this.R(-0.9, 0.9));
    const d = at ?? this.R(...BABY.home), pos = new THREE.Vector3(b.pos.x + f.x * d, 0, b.pos.z + f.z * d);
    const g0 = groundAt(G, pos.x, pos.z, p.pos.y), float = g0 < -200 || world.floor < -200;
    pos.y = float ? THREE.MathUtils.clamp(p.pos.y, 120, 900) : g0 + 2;
    const roof = G.terrain.ceilingHeight?.(pos.x, pos.z, pos.y) ?? Infinity;
    if (pos.y > roof - 60) pos.y = Math.max(g0 + 2, roof - 60);
    const mats = [], g = makeNest(b.col, b.trim, mats, float);
    g.position.copy(pos);
    G.scene.add(g);
    const mama = makePlane(b.col, b.trim, mats, 3.4);
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.16, 6, 14), mats[mats.push(new THREE.MeshLambertMaterial({ color: b.trim, flatShading: true })) - 1]);
    scarf.rotation.x = Math.PI / 2; scarf.position.set(0, 0.1, -0.6); mama.userData.body.add(scarf);
    G.scene.add(mama);
    this.nest = { g, mats, mama, pos: g.position, float, ang: 0, puffT: 0 };
    mama.position.set(pos.x + 36, pos.y + 40, pos.z);
  }

  update(dt) {
    const G = this.G, p = G.player;
    if (!this.baby) {
      if (!this.allowed() || p.dead) return;
      this.waitT -= dt;
      if (this.waitT <= 0) { this.waitT = this.R(...BABY.every); this.hide(); }
      return;
    }
    const b = this.baby, T = (G.time || 0);
    b.t += dt;
    this.animate(b, dt, T);
    if (this.nest) this.animateNest(dt, T);
    const dist = p.pos.distanceTo(b.pos);
    if (b.state === 'hiding') {
      b.life -= dt;
      if (b.life <= 0 || dist > BABY.lose) { this.drop(); return; }
      this.cheep(b, dt, dist);
      if (!b.hinted && dist < BABY.hint && !p.dead) {
        b.hinted = true;
        G.ui?.notify(this.tip ? 'A tiny engine sputters nearby…' : 'A tiny engine sputters nearby… a lost baby plane? Find it and fly close!', 'info', 4, 1);
        this.tip = true;
      }
      if (dist < BABY.catch && !p.dead) this.join(b);
    } else if (b.state === 'following') {
      this.follow(b, dt, dist);
      if (this.nest && b.state === 'following') {
        const n = this.nest.pos, dy = b.pos.y - n.y;
        if (Math.hypot(b.pos.x - n.x, b.pos.z - n.z) < BABY.homeR && dy < BABY.homeUp && dy > -20) this.arrive(b);
      }
    } else if (b.state === 'lost') {
      this.cheep(b, dt, dist);
      if (dist > BABY.lose) { G.ui?.notify('Your lost baby plane found its own way home.', 'info', 3, 0); this.drop(); return; }
      if (dist < BABY.catch * 1.5 && !p.dead) {
        b.state = 'following'; b.strayT = 0; b.bubble.visible = false; this.trail.length = 0;
        G.ui?.notify('Got it back! Gently now: it can\'t keep up with a long boost.', 'good', 3, 0);
        this.chirp(1);
      }
    } else if (b.state === 'home') {
      b.t2 += dt;
      if (b.t2 > BABY.hug + 3) { this.drop(); return; }
    }
    this.updateChip();
  }

  cheep(b, dt, dist) {
    if (dist > BABY.hear) return;
    b.cheepT -= dt;
    if (b.cheepT > 0) return;
    const k = dist / BABY.hear;
    b.cheepT = 0.35 + 1.6 * k;
    this.chirp(1 - k);
  }

  chirp(k = 0.5) {
    const a = this.G.audio;
    if (!a?.tone) return;
    a.tone(1500 + 500 * k, 0.07, { type: 'triangle', vol: 0.05 + 0.1 * k, slide: 500 });
    a.tone(1900 + 500 * k, 0.06, { type: 'triangle', vol: 0.04 + 0.08 * k, slide: 400, delay: 0.09 });
  }

  join(b, homeAt) {
    const G = this.G, p = G.player;
    b.state = 'following'; b.bubble.visible = false; b.strayT = 0;
    this.found++;
    this.trail.length = 0;
    G.score += BABY.joinPoints;
    G.fx?.popText?.(b.pos.clone().setY(b.pos.y + 4), `+${BABY.joinPoints} Found a baby plane!`);
    G.fx?.emit?.(b.pos, 30, { colors: ['#ff8fb1', '#ffffff', b.col], speed: 14, life: 1, size: 3, gravity: -4 });
    b.vel.copy(p.forward).multiplyScalar(20).setY(14); // a happy hop up into the air
    this.chirp(1); G.audio?.ding?.();
    this.makeHome(homeAt);
    G.ui?.callout?.('🐣 LOST BABY PLANE', 'Lead it home to its nest. Easy on the boost!', 2.6);
  }

  // Fly at your wing (BABY.wing), no faster than BABY.keep.
  follow(b, dt, dist) {
    const G = this.G, p = G.player, T = G.time || 0;
    // Its spot: off your right wing, a little up and back, where the camera sees it, weaving gently around it.
    const [side, up, back] = BABY.wing;
    _a.copy(p.pos).addScaledVector(p.right, side + Math.sin(T * 1.3) * 2).addScaledVector(_up, up + Math.sin(T * 1.9) * 1.2)
      .addScaledVector(p.forward, -back);
    // Fly your speed plus a pull toward that spot, but never faster than it can go (BABY.keep).
    _b.copy(p.forward).multiplyScalar(p.speed || 0).addScaledVector(_v.subVectors(_a, b.pos), 2.5);
    if (_b.length() > BABY.keep) _b.setLength(BABY.keep);
    b.vel.lerp(_b, 1 - Math.exp(-dt * 6));
    b.pos.addScaledVector(b.vel, dt);
    const g = groundAt(G, b.pos.x, b.pos.z, b.pos.y);
    if (g > -200 && b.pos.y < g + 3) { b.pos.y = g + 3; b.vel.y = Math.max(0, b.vel.y); }
    if (dist > BABY.stray || p.dead) {
      b.strayT += dt;
      if (b.strayT > BABY.strayT) {
        b.state = 'lost'; b.bubble.visible = true; b.seat.copy(b.pos); b.vel.set(0, 0, 0);
        if (!p.dead) G.ui?.notify('Your baby plane couldn\'t keep up and got lost! Go back for it.', 'warn', 4, 1);
        G.audio?.sad?.();
      }
    } else b.strayT = 0;
  }

  arrive(b) {
    const G = this.G;
    b.state = 'home'; b.t2 = 0; this.saved++;
    G.score += BABY.points;
    const coin = this.coinsLeft > 0;
    if (coin) { this.coinsLeft--; G.finds?.earn?.(1); }
    G.fx?.popText?.(b.pos.clone().setY(b.pos.y + 5), `+${BABY.points} Home safe!`);
    G.fx?.emit?.(b.pos, 70, { colors: ['#ff6a8a', '#ff8fb1', '#ffffff', b.col], speed: 24, life: 1.5, size: 4, gravity: -5 });
    G.audio?.success?.(); G.audio?.cheer?.();
    G.ui?.callout?.('🐣 HOME SAFE!', coin ? '+1 HANGAR COIN · the family is back together' : 'The family is back together', 2.6);
    if (this.chip) this.chip.style.display = 'none';
  }

  // The little one's life: hops and looks around while waiting, flutters, sputters, blinks; banks along while flying.
  animate(b, dt, T) {
    const u = b.g.userData, G = this.G;
    u.blink -= dt;
    const shut = u.blink < 0 && u.blink > -0.14;
    if (u.blink < -0.14) u.blink = this.R(1.5, 4);
    for (const e of u.eyes) e.scale.y = shut ? 0.15 : 1;
    b.bubble.position.y = 3.2 + Math.sin(T * 3) * 0.25;
    if (b.state === 'hiding') {
      // Hop now and then, look this way and that, flutter the wings; the propeller coughs and stops.
      b.hopT -= dt;
      const hop = b.hopT < 0 ? Math.sin(Math.min(1, -b.hopT / 0.5) * Math.PI) : 0;
      if (b.hopT < -0.5) b.hopT = this.R(1.2, 3);
      const bob = b.float ? Math.sin(T * 1.4) * 1.2 : 0;
      b.pos.set(b.seat.x, b.seat.y + hop * 1.4 + bob, b.seat.z);
      b.g.rotation.set(b.float ? Math.sin(T * 0.7) * 0.4 : -0.05, b.yaw + Math.sin(T * 0.9) * 0.6, b.float ? Math.sin(T * 0.5) * 0.5 : Math.sin(T * 2.2) * 0.08);
      const fl = Math.sin(T * 14) * 0.35 * (0.4 + hop);
      u.wings[0].rotation.z = fl; u.wings[1].rotation.z = -fl;
      const cough = (T % 3) < 0.9;
      u.prop.rotation.z += dt * (cough ? 18 : 1.5);
      b.puffT -= dt;
      if (cough && b.puffT < 0 && G.player.pos.distanceTo(b.pos) < 600) {
        b.puffT = 0.25;
        b.g.localToWorld(_a.set(0, 0.2, -1.9));
        G.fx?.emit?.(_a, 2, { colors: ['#d8d8e0', '#ffffff'], speed: 2, up: 2, life: 1, size: 2.4, drag: 1.2, rng: this.rng });
      }
      for (const pp of u.pupils) pp.position.x = Math.sin(T * 0.9 + 1) * 0.08;
      return;
    }
    if (b.state === 'lost') {
      // Circles where it lost you, crying.
      const a = T * 1.6;
      b.pos.set(b.seat.x + Math.cos(a) * 9, b.seat.y + Math.sin(T * 2) * 1.5, b.seat.z + Math.sin(a) * 9);
      b.g.rotation.set(0, -a, 0.5);
      u.prop.rotation.z += dt * 30;
      const fl = Math.sin(T * 9) * 0.2; u.wings[0].rotation.z = fl; u.wings[1].rotation.z = -fl;
      return;
    }
    if (b.state === 'home') {
      // Snuggles up to mama: the two loop round the nest together, rising, then fly off up and away.
      const n = this.nest, k = b.t2;
      if (!n) return;
      const a = n.ang + 0.6, r = 12;
      const up = Math.max(0, k - BABY.hug) * 30;
      _a.set(n.mama.position.x + Math.cos(a) * r, n.mama.position.y + Math.sin(k * 4) * 3 + up * 0.2, n.mama.position.z + Math.sin(a) * r);
      b.pos.lerp(_a, 1 - Math.exp(-dt * 2.5));
      b.g.rotation.set(Math.sin(k * 3) * 0.3, -a - Math.PI / 2, 0.6);
      u.prop.rotation.z += dt * 30;
      if (this.rng() < dt * 3) G.fx?.emit?.(b.pos, 4, { colors: ['#ff6a8a', '#ff8fb1'], speed: 6, up: 4, life: 1.2, size: 3, rng: this.rng });
      if (k > BABY.hug + 2) b.g.scale.setScalar(Math.max(0.01, 1 - (k - BABY.hug - 2)));
      return;
    }
    // Following: nose along its flight, bank into turns, wiggle with joy.
    if (b.vel.lengthSq() > 4) {
      _v.copy(b.vel).normalize();
      _m.lookAt(_a.set(0, 0, 0), _v, _up);
      _q.setFromRotationMatrix(_m);
      b.g.quaternion.slerp(_q, 1 - Math.exp(-dt * 6));
    }
    u.body.rotation.z = Math.sin(T * 3) * 0.15;
    u.prop.rotation.z += dt * 40;
    const fl = Math.sin(T * 5) * 0.12; u.wings[0].rotation.z = fl; u.wings[1].rotation.z = -fl;
  }

  // Mama circles over the nest, wagging her wings; the windsock swings, the eggs wobble, the balloon bobs. Once home,
  // she and the baby rise and fly off, and the nest sinks away.
  animateNest(dt, T) {
    const n = this.nest, G = this.G, u = n.mama.userData, b = this.baby, home = b?.state === 'home';
    n.ang += dt * (home ? 1.3 : 0.55);
    const k = home ? b.t2 : 0, up = Math.max(0, k - BABY.hug) * 30, r = home ? 20 : 36;
    n.mama.position.set(n.pos.x + Math.cos(n.ang) * r, n.pos.y + 40 + Math.sin(T * 1.3) * 3 + up, n.pos.z + Math.sin(n.ang) * r);
    n.mama.rotation.set(home ? Math.sin(k * 3) * 0.3 : 0, -n.ang - Math.PI / 2, 0.45 + Math.sin(T * 2.6) * 0.25);
    u.prop.rotation.z += dt * 30;
    const fl = Math.sin(T * 2.6) * 0.15; u.wings[0].rotation.z = fl; u.wings[1].rotation.z = -fl;
    n.puffT -= dt;
    if (n.puffT < 0 && G.player.pos.distanceTo(n.pos) < 1800) { // a puffy smoke trail, so you can spot her from afar
      n.puffT = home ? 0.06 : 0.12;
      n.mama.localToWorld(_a.set(0, 0, 1.8));
      G.fx?.emit?.(_a, home ? 3 : 1, { colors: home ? ['#ff6a8a', '#ff8fb1'] : ['#ffffff', '#ffe8f0'], speed: 1, life: 2.2, size: 6, drag: 1.5, rng: this.rng });
    }
    const nu = n.g.userData;
    nu.sock.rotation.y = Math.sin(T * 0.7) * 0.8; nu.sock.rotation.z = Math.sin(T * 3.1) * 0.12;
    nu.eggs.forEach((e, i) => { e.rotation.z = Math.sin(T * 5 + i * 2) * (home ? 0.3 : 0.1); });
    if (nu.balloon) nu.balloon.position.y = 44 + Math.sin(T * 0.9) * 1.5;
    if (home && k > BABY.hug + 2) n.g.scale.setScalar(Math.max(0.01, 1 - (k - BABY.hug - 2)));
    if (home && k > BABY.hug + 2) n.mama.scale.setScalar(3.4 * Math.max(0.01, 1 - (k - BABY.hug - 2)));
  }

  // The HUD chip: points at the nest while the baby follows you, and back at the baby once it's lost.
  updateChip() {
    const el = this.chip, b = this.baby, G = this.G;
    if (!el) return;
    const to = b && !G.player.dead ? (b.state === 'following' && this.nest ? this.nest.pos : b.state === 'lost' ? b.pos : null) : null;
    if (!to || !G.camera || typeof innerWidth === 'undefined') { el.style.display = 'none'; return; }
    const cam = G.camera, w = innerWidth, h = innerHeight;
    _a.copy(to); _a.y += b.state === 'lost' ? 3 : 20;
    _a.y -= curveDrop(_a.x, _a.z, cam.position);
    _v.copy(_a).applyMatrix4(cam.matrixWorldInverse);
    const behind = _v.z > 0, cx = _v.x, cy = _v.y;
    _v.copy(_a).project(cam);
    let x, y;
    if (!behind && Math.abs(_v.x) < 0.9 && Math.abs(_v.y) < 0.85) { x = ((_v.x + 1) / 2) * w; y = ((1 - _v.y) / 2) * h; el.classList.remove('edge'); }
    else {
      const ang = Math.atan2(cy, cx);
      x = w / 2 + Math.cos(ang) * (w / 2 - 70); y = h / 2 - Math.sin(ang) * (h / 2 - 90);
      el.classList.add('edge');
    }
    el.style.display = 'flex';
    el.style.left = `${x}px`; el.style.top = `${y}px`;
    el.classList.toggle('lost', b.state === 'lost');
    const ico = b.state === 'lost' ? '🐣' : '🏠', txt = `${Math.round(G.player.pos.distanceTo(to))} m`;
    if (this.chipIco.textContent !== ico) this.chipIco.textContent = ico;
    if (this.chipTxt.textContent !== txt) this.chipTxt.textContent = txt;
  }
}
