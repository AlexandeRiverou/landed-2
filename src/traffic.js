// Sky traffic: friendly airliners, hot-air balloons and airships drift through every land, so the sky feels lived in
// and you weave between them. They aren't enemies: bullets pass through them and nothing targets them. Fly close past
// one without touching it and it's "+5 Close pass!" (once per craft). Bump into one and it's mild: no damage, you're
// nudged away (never down), lose a little speed, and the craft wobbles while its crew says sorry.
//
// Everything moves: airliners cross your path ahead with spinning fans, blinking nav lights and shimmering contrails;
// balloons turn slowly, bob, and their burners flicker and roar now and then; airships cruise with turning propellers,
// a waving banner and blinking lights. Each land picks a look: the open sky gets all three, the Crystal Caverns get
// glowing lantern balloons (kept between floor and ceiling), the Sunken Reef gets little yellow submarines, and space
// gets shuttles with engine flames and silver airships.
//
// Like the thermals it rolls its own dice (a small seeded generator), so the world's rolls stay the same. New craft
// hold off while a boss is up, so an arena stays clear.
import * as THREE from 'three';
import { seeded } from './thermals.js';
import { disposeTree } from './models.js';

export const TRAFFIC = {
  count: 4,               // craft around you at once
  near: 450, far: 900,    // a new one appears this far ahead
  drop: 1400,             // and goes once it's this far away
  every: [5, 12],         // s between new craft
  weights: { liner: 3, balloon: 4, airship: 2 },
  liner: { speed: 62, r: 5, half: 17, clear: 90 },      // capsule: half-length along its heading, radius
  balloon: { speed: 5, r: 11, half: 7, clear: 45 },     // capsule upright, basket to crown
  airship: { speed: 13, r: 8, half: 22, clear: 70 },
  pass: 30,               // m beyond its hull that counts as a close pass
  passScore: 5,
  bump: { push: 30, slow: 0.85, cooldown: 1.2, decay: 4 }, // m/s nudge (sideways and up only), speed kept, s
  plane: 4,               // the plane's own radius for bumps
};

// Per land: which craft, and how they're painted.
const LOOKS = {
  sky: { kinds: ['liner', 'balloon', 'airship'] },
  cave: { kinds: ['balloon'], lantern: true },
  reef: { kinds: ['airship'], sub: true },
  space: { kinds: ['liner', 'airship'], space: true },
};
const LIVERIES = ['#d8362a', '#2a6ad8', '#2aa84a', '#f2a01e', '#8a3ad8', '#1aa8b8'];
const STRIPES = [['#e8402a', '#ffd23a'], ['#2a7ae8', '#ffffff'], ['#3ab84a', '#f2e04a'], ['#d83a8a', '#ffb0d0'], ['#f28a1e', '#5a2ad8'], ['#1ab8a8', '#ffe8a0']];
const SORRY = ['Oops, sorry!', 'Pardon me!', 'Mind the paint!', 'Beep beep!', 'Excuse us!', 'Our bad!'];
const TIP = 'Friendly sky traffic! Weave close past them for points, but try not to bump.';

const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _Y = new THREE.Vector3(0, 1, 0);
const lam = (color, o = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...o });
const glow = (color, o = {}) => new THREE.MeshBasicMaterial({ color, ...o });
function add(parent, geo, mat, t = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(t.x || 0, t.y || 0, t.z || 0);
  m.rotation.set(t.rx || 0, t.ry || 0, t.rz || 0);
  if (t.s) m.scale.set(...t.s);
  parent.add(m);
  return m;
}

// An airliner (or, in space, a shuttle), about 40 m long, nose along +Z.
function makeLiner(R, look) {
  const g = new THREE.Group(), body = new THREE.Group();
  g.add(body);
  const pick = (a) => a[Math.floor(R() * a.length)];
  const white = lam(look.space ? '#e8eaf0' : '#f4f4f6'), trim = lam(look.space ? '#2a2a34' : pick(LIVERIES));
  add(body, new THREE.CylinderGeometry(2.6, 2.6, 30, 10), white, { rx: Math.PI / 2 });
  add(body, new THREE.ConeGeometry(2.6, 6, 10), white, { z: 18, rx: Math.PI / 2 });
  add(body, new THREE.ConeGeometry(2.6, 8, 10), trim, { z: -19, rx: -Math.PI / 2 });
  for (const s of [-1, 1]) {
    add(body, new THREE.BoxGeometry(16, 0.5, 5.5), white, { x: s * 9, y: -1, z: 0.5, ry: s * 0.3 });
    add(body, new THREE.BoxGeometry(6, 0.35, 2.6), white, { x: s * 3.5, y: 0.6, z: -17, ry: s * 0.3 });
    add(body, new THREE.BoxGeometry(0.12, 0.7, 22), glow(look.space ? '#9adfff' : '#ffe8a0'), { x: s * 2.62, y: 0.8, z: 1 });
  }
  add(body, new THREE.BoxGeometry(0.4, 6.5, 5), trim, { y: 3.6, z: -16, rx: -0.35 });
  add(body, new THREE.BoxGeometry(5.3, 0.6, 30.2), trim, { y: -0.4 }); // the cheat line
  const fans = [], trails = [];
  for (const s of [-1, 1]) {
    const pod = new THREE.Group();
    pod.position.set(s * 7, -2.2, 2.5);
    body.add(pod);
    add(pod, new THREE.CylinderGeometry(1.4, 1.2, 5, 10, 1, true), trim, { rx: Math.PI / 2 });
    const fan = add(pod, new THREE.BoxGeometry(2.4, 0.3, 0.1), lam('#3a3a44'), { z: 2.3 });
    add(fan, new THREE.BoxGeometry(0.3, 2.4, 0.1), lam('#3a3a44'));
    fans.push(fan);
    // A contrail (space: a short engine flame), a long tapering streak that shimmers.
    const len = look.space ? 9 : 70;
    const geo = new THREE.CylinderGeometry(look.space ? 1 : 0.5, look.space ? 0.1 : 2.6, len, 8, 1, true);
    geo.translate(0, -len / 2, 0);
    const trail = add(pod, geo, glow(look.space ? '#ffa03a' : '#ffffff', { transparent: true, opacity: look.space ? 0.85 : 0.35, depthWrite: false }), { z: -2.5, rx: Math.PI / 2 });
    trails.push(trail);
  }
  const lights = [
    add(body, new THREE.SphereGeometry(0.6, 6, 4), glow('#ff3a3a'), { x: -15.5, y: -1, z: -2 }),
    add(body, new THREE.SphereGeometry(0.6, 6, 4), glow('#3aff6a'), { x: 15.5, y: -1, z: -2 }),
  ];
  const strobe = add(body, new THREE.SphereGeometry(0.7, 6, 4), glow('#ffffff'), { y: 7, z: -17.5 });
  Object.assign(g.userData, { body, fans, trails, lights, strobe });
  return g;
}

// A hot-air balloon about 26 m tall: a striped teardrop envelope, ropes, a wicker basket and a burner. The base of the
// basket is at y = 0. Lantern balloons (in the caves) glow.
function makeBalloon(R, look) {
  const g = new THREE.Group(), body = new THREE.Group();
  g.add(body);
  const [c1, c2] = STRIPES[Math.floor(R() * STRIPES.length)];
  const pts = [];
  for (let i = 0; i <= 12; i++) { // a teardrop: narrow throat at the bottom, round crown at the top
    const t = i / 12, y = t * 20, r = t < 0.65 ? 2 + 9 * Math.sin((t / 0.65) * Math.PI / 2) ** 1.4 : 11 * Math.sqrt(Math.max(0, 1 - ((t - 0.65) / 0.35) ** 2));
    pts.push(new THREE.Vector2(Math.max(r, 0.01), y));
  }
  const geo = new THREE.LatheGeometry(pts, 16).toNonIndexed();
  const p = geo.attributes.position, col = [], ca = new THREE.Color(c1), cb = new THREE.Color(c2);
  for (let i = 0; i < p.count; i += 3) { // colour each triangle by the gore it sits in: crisp stripes
    const a = Math.atan2((p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)), (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)));
    const c = Math.floor(((a + Math.PI) / (Math.PI * 2)) * 16) % 2 ? ca : cb;
    for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const skin = look.lantern ? glow('#ffffff', { vertexColors: true, transparent: true, opacity: 0.85 }) : lam('#ffffff', { vertexColors: true, side: THREE.DoubleSide });
  const env = add(body, geo, skin, { y: 6 });
  add(body, new THREE.BoxGeometry(3, 2.2, 3), lam('#9a6a3a'), { y: 1.1 });
  add(body, new THREE.BoxGeometry(3.2, 0.4, 3.2), lam('#5a3a1e'), { y: 2.2 });
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) add(body, new THREE.BoxGeometry(0.12, 4, 0.12), lam('#3a2a1a'), { x: x * 1.4, y: 4.2, z: z * 1.4, rz: -x * 0.08, rx: z * 0.08 });
  add(body, new THREE.CylinderGeometry(0.5, 0.6, 0.8, 6), lam('#4a4a52'), { y: 4.4 });
  const flame = add(body, new THREE.ConeGeometry(0.6, 2.4, 6), glow('#ffb03a', { transparent: true, opacity: 0.9 }), { y: 6 });
  flame.geometry.translate(0, 1.2, 0);
  flame.position.y = 4.8;
  Object.assign(g.userData, { body, env, flame, blast: 0, nextBlast: 2 + R() * 6 });
  return g;
}

// An airship, about 56 m long, nose along +Z: a coloured hull, tail fins, a gondola with lit windows, a turning rear
// propeller and side props, blinking lights and a waving banner. Under the reef it's a little yellow submarine
// (conning tower, portholes, no banner); in space, silver with a glowing engine ring.
function makeAirship(R, look) {
  const g = new THREE.Group(), body = new THREE.Group();
  g.add(body);
  const hullC = look.sub ? '#f2c82a' : look.space ? '#c8ccd8' : ['#e8e2d0', '#d8e8f4', '#f4d8d8', '#e0f0d0'][Math.floor(R() * 4)];
  const trimC = look.sub ? '#2a3a4a' : look.space ? '#3a9aff' : LIVERIES[Math.floor(R() * LIVERIES.length)];
  const hull = lam(hullC), trim = lam(trimC);
  add(body, new THREE.SphereGeometry(8, 16, 10), hull, { s: [1, 1, 3.3] });
  for (const z of [-14, 10]) add(body, new THREE.TorusGeometry(8 * Math.sqrt(1 - (z / 26.4) ** 2) + 0.1, 0.6, 6, 20), look.space ? glow(trimC) : trim, { z });
  for (const [x, y] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) add(body, new THREE.BoxGeometry(x ? 7 : 0.5, y ? 7 : 0.5, 7), trim, { x: x * 3.2, y: y * 3.2, z: -22 });
  const win = glow(look.sub ? '#9ae8ff' : '#ffe08a', { side: THREE.DoubleSide });
  if (look.sub) {
    add(body, new THREE.BoxGeometry(3.5, 5, 7), hull, { y: 9, z: 4 });
    add(body, new THREE.CylinderGeometry(0.3, 0.3, 4, 6), trim, { y: 13, z: 6 });
    for (const s of [-1, 1]) for (let k = 0; k < 4; k++) add(body, new THREE.CircleGeometry(1, 10), win, { x: s * 7.6, y: 1, z: -9 + k * 6, ry: s * Math.PI / 2 });
  } else {
    const gondola = add(body, new THREE.BoxGeometry(4, 2.6, 14), trim, { y: -9.2, z: 3 });
    for (const s of [-1, 1]) for (let k = 0; k < 5; k++) add(gondola, new THREE.PlaneGeometry(1.5, 1), win, { x: s * 2.02, y: 0.3, z: -5 + k * 2.5, ry: s * Math.PI / 2 });
  }
  const props = [];
  const prop = (x, y, z, size) => {
    const hub = new THREE.Group();
    hub.position.set(x, y, z);
    body.add(hub);
    add(hub, new THREE.CylinderGeometry(0.6, 0.8, 2, 8), lam('#3a3a44'), { rx: Math.PI / 2 });
    const blades = add(hub, new THREE.BoxGeometry(size, 0.35, 0.2), lam('#d8d8e0'), { z: -1.2 });
    add(blades, new THREE.BoxGeometry(0.35, size, 0.2), lam('#d8d8e0'));
    props.push(blades);
  };
  prop(0, 0, -27, 6);
  for (const s of [-1, 1]) { add(body, new THREE.BoxGeometry(4.5, 0.4, 0.8), lam('#3a3a44'), { x: s * 7.5, y: -5, z: -2 }); prop(s * 10, -5, -3, 4.5); }
  const lights = [add(body, new THREE.SphereGeometry(0.7, 6, 4), glow('#ff3a3a'), { x: -8, z: 4 }), add(body, new THREE.SphereGeometry(0.7, 6, 4), glow('#3aff6a'), { x: 8, z: 4 })];
  let banner = null;
  if (!look.sub) {
    banner = new THREE.Group();
    banner.position.set(0, -3, -30);
    body.add(banner);
    const cloth = add(banner, new THREE.PlaneGeometry(14, 3.2, 8, 1), lam(look.space ? '#3a9aff' : '#ffd23a', { side: THREE.DoubleSide }), { ry: Math.PI / 2 });
    cloth.geometry.translate(-7.5, 0, 0);
    add(banner, new THREE.BoxGeometry(0.08, 0.08, 4), lam('#3a2a1a'), { z: 2 });
    banner.userData.cloth = cloth;
  }
  Object.assign(g.userData, { body, props, lights, banner });
  return g;
}

const MAKERS = { liner: makeLiner, balloon: makeBalloon, airship: makeAirship };

export class SkyTraffic {
  constructor(G) {
    this.G = G;
    this.look = null;
    this.list = [];
    this.off = typeof window !== 'undefined' && !!window.__smokeNoTraffic; // the smoke test measures other things undisturbed
    this.placeT = 0;
    this.shove = new THREE.Vector3();
    this.bumpT = 0;
    this.bumps = 0; this.passes = 0; // all told (for the tests)
    this.tip = false;
    this.rng = seeded(0x5a17c);
    this.R = (a, b) => a + this.rng() * (b - a);
  }

  get craft() { return this.list; }

  // The current zone's traffic: every land has some, its look from the land itself. Every zone entry starts afresh.
  configure(z) {
    while (this.list.length) this.drop(this.list.length - 1);
    this.shove.set(0, 0, 0);
    const w = z?.world || {};
    this.look = !z ? null : w.underwater ? LOOKS.reef : w.cave ? LOOKS.cave : z.sky === 'space' ? LOOKS.space : LOOKS.sky;
    this.placeT = 2;
    this.wind = this.R(0, Math.PI * 2); // which way this land's balloons drift
  }

  drop(i) {
    const c = this.list[i];
    this.G.scene.remove(c.group);
    disposeTree(c.group);
    this.list.splice(i, 1);
  }

  // Ground and roof at (x, z): where a craft may fly.
  band(x, z, kind) {
    const T = this.G.terrain, nog = this.G.zones?.current?.noGround;
    const ground = nog ? -Infinity : T.surfaceHeight(x, z);
    return { lo: ground + TRAFFIC[kind].clear, hi: T.ceilingHeight(x, z) - (kind === 'balloon' ? 32 : TRAFFIC[kind].r + 12) }; // a balloon's crown is 27 m up
  }

  // Spawn one craft somewhere ahead: airliners come in from the side to cross your path, balloons drift with the land's
  // wind, airships cruise their own way. All near your height, so you weave between them.
  place(kind) {
    const G = this.G, p = G.player, R = this.R, f = p.forward.clone().setY(0);
    if (f.lengthSq() < 1e-4) f.set(0, 0, 1);
    f.normalize();
    const side = _v.crossVectors(f, _Y).normalize(), s = this.rng() < 0.5 ? -1 : 1;
    const ahead = R(TRAFFIC.near, TRAFFIC.far);
    const off = kind === 'liner' ? R(320, 460) : kind === 'balloon' ? R(-220, 220) : R(60, 260);
    const x = p.pos.x + f.x * ahead + side.x * off * s, z = p.pos.z + f.z * ahead + side.z * off * s;
    const { lo, hi } = this.band(x, z, kind);
    if (hi - lo < 10) return null; // too tight between floor and roof here; another try soon
    const y = Math.min(hi, Math.max(lo, p.pos.y + R(-30, 50)));
    let dir;
    if (kind === 'liner') dir = side.clone().multiplyScalar(-s).addScaledVector(f, R(-0.6, 0.3)).normalize(); // across your path
    else if (kind === 'balloon') dir = new THREE.Vector3(Math.sin(this.wind), 0, Math.cos(this.wind));
    else { const a = R(0, Math.PI * 2); dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a)); }
    const group = MAKERS[kind](this.rng, this.look);
    group.position.set(x, y, z);
    G.scene.add(group);
    const c = { kind, group, x, y, z, home: y, dir, speed: TRAFFIC[kind].speed * R(0.85, 1.15), t: R(0, 10), wob: 0, near: false, bumped: false, passed: false, spin: R(-0.08, 0.08) };
    this.list.push(c);
    if (!this.tip && G.started) { this.tip = true; G.ui?.notify(TIP, 'info', 4, 1); }
    return c;
  }

  // The capsule a craft's hull fills (ends a and b, radius r), in the world.
  capsule(c) {
    const D = TRAFFIC[c.kind];
    if (c.kind === 'balloon') { _a.set(c.x, c.y + 4, c.z); _b.set(c.x, c.y + 4 + D.half * 2, c.z); }
    else { _a.set(c.x - c.dir.x * D.half, c.y, c.z - c.dir.z * D.half); _b.set(c.x + c.dir.x * D.half, c.y, c.z + c.dir.z * D.half); }
    return D.r;
  }

  // How far the point is from a craft's hull (negative: inside), and the closest hull point in `out`.
  gap(c, pt, out = _d) {
    const r = this.capsule(c);
    const ab = _v.subVectors(_b, _a), t = THREE.MathUtils.clamp(ab.dot(out.subVectors(pt, _a)) / ab.lengthSq(), 0, 1);
    out.copy(_a).addScaledVector(ab, t);
    return pt.distanceTo(out) - r;
  }

  update(dt) {
    const G = this.G;
    if (this.off || !this.look) { while (this.list.length) this.drop(this.list.length - 1); return; }
    const p = G.player, T = G.time;
    const boss = G.enemies?.list?.some((e) => e.boss && !e.dead);
    if (this.list.length < TRAFFIC.count && !boss && !G.terrain.stale && (this.placeT -= dt) <= 0) {
      const ks = this.look.kinds, W = TRAFFIC.weights;
      let roll = this.rng() * ks.reduce((s, k) => s + W[k], 0), kind = ks[0];
      for (const k of ks) if ((roll -= W[k]) < 0) { kind = k; break; }
      this.placeT = this.place(kind) ? this.R(...TRAFFIC.every) : 1;
    }
    // The nudge from a bump fades away.
    if (this.shove.lengthSq() > 0.01) { p.pos.addScaledVector(this.shove, dt); this.shove.multiplyScalar(Math.exp(-TRAFFIC.bump.decay * dt)); } else this.shove.set(0, 0, 0);
    this.bumpT -= dt;
    const flying = !p.dead && !p.landed;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const c = this.list[i], u = c.group.userData;
      c.t += dt;
      c.x += c.dir.x * c.speed * dt; c.z += c.dir.z * c.speed * dt;
      const { lo, hi } = this.band(c.x, c.z, c.kind);
      if (c.y < lo) c.y = Math.min(lo, c.y + 25 * dt + (lo - c.y) * 0.5 * dt * 4); // climbs over hills
      if (c.y > hi) c.y = Math.max(hi, c.y - 25 * dt);
      if (Math.hypot(c.x - p.pos.x, c.z - p.pos.z) > TRAFFIC.drop) { this.drop(i); continue; }
      c.wob = Math.max(0, c.wob - dt * 0.8);
      this.dress(c, u, dt, T);
      if (!flying) continue;
      // Close passes and bumps.
      const gap = this.gap(c, p.pos) - TRAFFIC.plane;
      if (gap < 0 && this.bumpT <= 0) this.bump(c);
      else if (gap < TRAFFIC.pass) c.near = true;
      else if (c.near && gap > TRAFFIC.pass + 10) {
        c.near = false;
        if (!c.bumped && !c.passed) {
          c.passed = true; this.passes++;
          G.score += TRAFFIC.passScore;
          G.fx?.popText(p.pos.clone().setY(p.pos.y + 6), `+${TRAFFIC.passScore} Close pass!`);
        }
      }
    }
  }

  // A friendly bump: pushed off sideways and up (never down), a little slower, a small jolt, an apology. No damage.
  bump(c) {
    const G = this.G, p = G.player, B = TRAFFIC.bump;
    const out = _a.subVectors(p.pos, _d); // _d: the closest hull point, from gap()
    out.y = Math.max(out.y, 0.3 * out.length());
    if (out.lengthSq() < 1e-6) out.set(0, 1, 0);
    this.shove.copy(out.normalize().multiplyScalar(B.push));
    p.speed *= B.slow;
    c.bumped = true; c.wob = 1; c.near = false;
    this.bumpT = B.cooldown; this.bumps++;
    G.shake?.(0.5, 0.3);
    G.fx?.popText(p.pos.clone().setY(p.pos.y + 6), SORRY[Math.floor(this.rng() * SORRY.length)]);
  }

  // One frame of a craft's life: everything on it keeps moving.
  dress(c, u, dt, T) {
    const g = c.group, w = c.wob, shake = w > 0 ? Math.sin(c.t * 30) * 0.12 * w : 0;
    g.position.set(c.x, c.y, c.z);
    if (c.kind === 'balloon') {
      g.rotation.y += c.spin * dt; // turns slowly
      u.body.position.y = Math.sin(c.t * 0.7) * 1.2;
      u.body.rotation.z = Math.sin(c.t * 0.5) * 0.03 + shake;
      if ((u.nextBlast -= dt) <= 0) { u.blast = 1.2; u.nextBlast = this.R(4, 9); }
      const roar = u.blast > 0 ? 2.4 : 1;
      if (u.blast > 0) { u.blast -= dt; c.y += 2 * dt; } else c.y += (c.home - c.y) * 0.15 * dt; // lifts on a roar, settles back
      u.flame.scale.set(1, roar * (0.75 + 0.35 * Math.sin(c.t * 23) * Math.sin(c.t * 7)), 1);
      u.flame.material.opacity = u.blast > 0 ? 1 : 0.55 + 0.3 * Math.abs(Math.sin(c.t * 11));
      u.env.scale.setScalar(1 + 0.012 * Math.sin(c.t * 1.3)); // the envelope breathes
      return;
    }
    g.rotation.set(0, Math.atan2(c.dir.x, c.dir.z), 0);
    for (const l of u.lights) l.visible = Math.floor(c.t * 1.6) % 2 === 0;
    if (c.kind === 'liner') {
      u.body.rotation.z = Math.sin(c.t * 0.4) * 0.06 + shake;
      u.body.position.y = Math.sin(c.t * 0.9) * 0.6;
      for (const f of u.fans) f.rotation.z += dt * 30;
      u.strobe.visible = (c.t % 1.3) < 0.12;
      u.trails.forEach((tr, k) => { tr.scale.set(1, 0.85 + 0.15 * Math.sin(c.t * 2 + k), 1); tr.material.opacity = (this.look.space ? 0.7 : 0.3) + 0.08 * Math.sin(c.t * 9 + k * 2); });
    } else {
      u.body.rotation.z = Math.sin(c.t * 0.5) * 0.04 + shake;
      u.body.rotation.x = Math.sin(c.t * 0.35) * 0.03;
      u.body.position.y = Math.sin(c.t * 0.8) * 1.4;
      for (const pr of u.props) pr.rotation.z += dt * 14;
      if (u.banner) u.banner.rotation.y = Math.sin(c.t * 3) * 0.25;
      if (this.look.sub && Math.floor(c.t * 2) !== Math.floor((c.t - dt) * 2) && this.G.fx) { // bubbles from the stern
        _v.set(c.x - c.dir.x * 28, c.y, c.z - c.dir.z * 28);
        this.G.fx.emit(_v, 3, { colors: ['#dff6ff', '#ffffff'], speed: 3, up: 6, life: 1.5, size: 3, drag: 1, rng: this.rng });
      }
    }
  }
}
