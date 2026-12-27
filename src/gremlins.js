// Eraser gremlins (story campaign, campaign.js): little pink-and-blue rubber erasers with angry eyebrows that pop up
// out of the page on land you've already painted, waddle about scrubbing it, and rub the colour back out (paint.js
// erase). Every one scrubs a gray trail through your picture, and the 🎨 meter drops with it, but never below the last
// objective gate it reached, so a gremlin can cost you time, never an objective you already opened.
//
// Shoot them to save the picture: a few hits pop one in a splash of paint that colours its patch back in. They come in
// small packs, a red marker over each, a while into a chapter and only once some land is painted. They don't attack;
// they dodge: a bullet landing near one makes it scurry off sideways, so a lazy spray misses. Left alone they scrub for
// GREM.life s and then dig back into the page. Once a chapter's boss wakes (or out of the campaign) they all dig away.
// Hard mode brings bigger packs, more often, and tougher ones.
//
// Rolls its own dice (a seeded generator, also for the meshes' ids and their crumbs), so the world's rolls stay the same.
import * as THREE from 'three';
import { seeded } from './thermals.js';
import { makeMarker } from './enemies.js';
import { waterLine } from './world.js';

// first: s into a chapter before the first pack; minFill: meter share painted before any come; every: s between packs;
// pack: gremlins in a pack; cap: most at once; near: m from you a pack pops up (on painted land); spread: m between a
// pack's members; speed: m/s waddling; flee/fleeT: × speed and s of a scurry after a near miss; scare: m from a bullet's
// ground hit that sets one scurrying (within `splash` of its feet the hit counts); rub: m radius it erases; tick: s
// between rubs; hp: hits to pop one (× the bullet's damage); radius: m round its middle a bullet hits it; life: s it
// scrubs before digging away; save: m radius of the paint its pop throws back; points: a pop's score; size: model scale.
export const GREM = {
  first: 30, minFill: 0.1, every: [38, 55], pack: [2, 3], cap: 4, near: [260, 420], spread: 45, speed: 12, flee: 2.6, fleeT: 1.3,
  scare: 45, splash: 12, rub: 40, tick: 0.15, hp: 4, radius: 10, life: 45, save: 60, points: 30, size: 1.7,
};
// Hard mode: extra gremlins a pack, × the time between packs, × hit points, more at once.
export const GREM_HARD = { pack: 1, every: 0.7, hp: 1.5, cap: 2 };
const CRUMBS = ['#ff9bb0', '#e8dfd6', '#8a8a8a', '#3a7bd5'];
const SPLAT = ['#ff4f7a', '#ffb02e', '#ffe14a', '#4fd17a', '#3ab8ff', '#9a6aff'];
const UP = 4; // m above its feet a gremlin's middle is (× size)
const _v = new THREE.Vector3();

export class Gremlins {
  constructor(G, campaign) {
    this.G = G;
    this.C = campaign;
    this.list = [];
    this.rng = seeded(0xe7a5e);
    this.R = (a, b) => a + this.rng() * (b - a);
    this.reset();
  }

  reset() {
    this.clear();
    this.packT = GREM.first;
    this.popped = 0; // gremlins popped this chapter
  }

  clear() {
    for (const g of this.list) this.G.scene?.remove(g.group);
    this.list.length = 0;
  }

  get alive() { return this.list.filter((g) => g.state !== 'gone' && g.state !== 'burrow').length; }

  // The numbers for this chapter (hard mode on top).
  get rules() {
    const h = this.C.tough ? GREM_HARD : null;
    return { pack: GREM.pack.map((n) => n + (h ? h.pack : 0)), every: GREM.every.map((s) => s * (h ? h.every : 1)), hp: GREM.hp * (h ? h.hp : 1), cap: GREM.cap + (h ? h.cap : 0) };
  }

  // A pack pops up. force (the dev menu): right ahead of you, painted or not (its spot is painted for it).
  spawnPack(force = false) {
    const G = this.G, p = G.player, r = this.rules;
    let spot = null;
    if (force) {
      const fx = p.forward.x, fz = p.forward.z, f = Math.hypot(fx, fz) || 1;
      spot = { x: p.pos.x + (fx / f) * 220, z: p.pos.z + (fz / f) * 220 };
      this.C.addPaint(this.C.paint.stamp(spot.x, spot.z, 160));
    } else {
      let best = 0.3;
      for (let k = 0; k < 12; k++) {
        const a = this.rng() * Math.PI * 2, d = this.R(...GREM.near), x = p.pos.x + Math.cos(a) * d, z = p.pos.z + Math.sin(a) * d;
        if (!this.land(x, z)) continue;
        const c = this.C.paint.coverage(x, z, 40);
        if (c > best) { best = c; spot = { x, z }; }
      }
      if (!spot) return 0;
    }
    const n = Math.min(r.cap - this.alive, Math.round(this.R(r.pack[0], r.pack[1] + 0.999) - 0.5));
    let made = 0;
    for (let k = 0; k < n; k++) {
      const a = this.rng() * Math.PI * 2, d = k ? this.R(15, GREM.spread) : 0, x = spot.x + Math.cos(a) * d, z = spot.z + Math.sin(a) * d;
      if (!force && !this.land(x, z)) continue;
      this.add(x, z, r.hp);
      made++;
    }
    if (made) {
      G.ui.notify(made > 1 ? `✏️ ${made} eraser gremlins are rubbing out your picture! Shoot them!` : '✏️ An eraser gremlin is rubbing out your picture! Shoot it!', 'warn', 3.5, 1);
      G.audio.nag?.();
    }
    return made;
  }

  // Dry land (gremlins don't swim or walk on lava seas).
  land(x, z) {
    const g = this.G.terrain.surfaceHeight(x, z);
    return g > waterLine() + 2;
  }

  add(x, z, hp) {
    const keep = Math.random; // three rolls ids for new meshes from Math.random: use our own dice for that too
    Math.random = this.rng;
    let m;
    try { m = build(); } finally { Math.random = keep; }
    const y = this.G.terrain.surfaceHeight(x, z);
    m.group.position.set(x, y - UP * GREM.size * 2, z);
    m.group.scale.setScalar(GREM.size);
    this.G.scene.add(m.group);
    const g = {
      ...m, pos: new THREE.Vector3(x, y, z), yaw: this.rng() * Math.PI * 2, turn: 0, wanderT: 0, rubT: 0, t: this.rng() * 10,
      hp, state: 'pop', stateT: 0, life: GREM.life, flash: 0, fleeDir: 0,
    };
    this.list.push(g);
    return g;
  }

  // A bullet in flight (player.js updateBullets): true when it hit a gremlin (the bullet is spent).
  hit(b) {
    if (!this.list.length) return false;
    for (const g of this.list) {
      if (g.state === 'gone' || g.state === 'burrow' || g.state === 'dead') continue;
      _v.copy(g.pos); _v.y += UP * GREM.size;
      if (_v.distanceToSquared(b.pos) < GREM.radius * GREM.radius) { this.hurt(g, b.dmg ?? 1); return true; }
    }
    return false;
  }

  // A bullet hit the ground at pos (campaign.js shotPaint): close to a gremlin's feet it hits it, a bit further off it
  // scares it into a scurry.
  nearMiss(pos, dmg = 1) {
    for (const g of this.list) {
      if (g.state !== 'scrub' && g.state !== 'flee') continue;
      const dx = g.pos.x - pos.x, dz = g.pos.z - pos.z, d = Math.hypot(dx, dz);
      if (d < GREM.splash) { this.hurt(g, dmg); continue; }
      if (d < GREM.scare && g.state === 'scrub') {
        g.state = 'flee'; g.stateT = 0;
        const away = Math.atan2(dx, dz), side = this.rng() < 0.5 ? -1 : 1;
        g.fleeDir = away + side * this.R(0.6, 1.2); // off sideways, not straight away
      }
    }
  }

  hurt(g, dmg) {
    const G = this.G;
    g.hp -= dmg;
    g.flash = 0.12;
    G.fx.emit(g.group.position.clone().setY(g.pos.y + UP * GREM.size), 6, { colors: CRUMBS, speed: 22, life: 0.6, size: 3, gravity: -40, up: 12, rng: this.rng });
    G.audio.clank?.();
    if (g.hp <= 0) this.pop(g);
  }

  // Popped: a splash of paint where it stood (the picture saved), crumbs and a few points.
  pop(g) {
    const G = this.G, C = this.C;
    g.state = 'dead'; g.stateT = 0;
    C.addPaint(C.paint.stamp(g.pos.x, g.pos.z, GREM.save));
    const at = g.pos.clone(); at.y += UP * GREM.size;
    G.fx.emit(at, 40, { colors: SPLAT, speed: 45, life: 1.1, size: 7, gravity: -40, up: 30, rng: this.rng });
    G.fx.emit(at, 24, { colors: CRUMBS, speed: 30, life: 0.9, size: 4, gravity: -50, up: 20, rng: this.rng });
    G.audio.pop();
    G.score += GREM.points;
    this.popped++;
    G.stickers?.beat('gremlin'); // the Sticker Book: the first one popped earns its sticker
    if (!this.list.some((o) => o !== g && (o.state === 'pop' || o.state === 'scrub' || o.state === 'flee'))) G.ui.notify('🎨 Every eraser gremlin popped. Your picture is safe!', 'good', 2.5, 1);
  }

  update(dt) {
    const G = this.G, C = this.C, p = G.player;
    const painting = C.on && C.phase === 'paint' && !C.chapter.siege;
    if (painting) {
      this.packT -= dt;
      if (this.packT <= 0) {
        const r = this.rules;
        if (C.fill >= GREM.minFill && this.alive < r.cap && !p.dead && this.spawnPack()) this.packT = this.R(...r.every);
        else this.packT = 5; // not yet: look again soon
      }
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const g = this.list[i];
      g.t += dt; g.stateT += dt;
      if (!painting && g.state !== 'dead' && g.state !== 'burrow') { g.state = 'burrow'; g.stateT = 0; }
      if (g.state === 'scrub' || g.state === 'flee') {
        g.life -= dt;
        if (g.life <= 0 || g.pos.distanceTo(p.pos) > 1800) { g.state = 'burrow'; g.stateT = 0; }
      }
      this.move(g, dt);
      if (g.state === 'gone') { G.scene.remove(g.group); this.list.splice(i, 1); }
    }
  }

  move(g, dt) {
    const G = this.G, C = this.C, S = GREM.size;
    let ground = G.terrain.surfaceHeight(g.pos.x, g.pos.z), sink = 0, walk = 0;
    if (g.state === 'pop') { // climbing up out of the page
      sink = Math.max(0, 1 - g.stateT / 0.8);
      if (g.stateT >= 0.8) { g.state = 'scrub'; g.stateT = 0; }
      if (this.rng() < dt * 20) G.fx.emit(_v.set(g.pos.x, ground + 1, g.pos.z), 2, { colors: CRUMBS, speed: 14, life: 0.5, size: 3, gravity: -40, up: 10, rng: this.rng });
    } else if (g.state === 'scrub' || g.state === 'flee') {
      if (g.state === 'flee') {
        walk = GREM.speed * GREM.flee;
        g.yaw = turn(g.yaw, g.fleeDir, dt * 8);
        if (g.stateT >= GREM.fleeT) { g.state = 'scrub'; g.stateT = 0; }
      } else {
        walk = GREM.speed;
        g.wanderT -= dt;
        if (g.wanderT <= 0) { // head for the most painted land of three tries ahead
          g.wanderT = this.R(2.5, 4.5);
          let best = -1;
          for (const off of [-0.9, 0, 0.9]) {
            const a = g.yaw + off + this.R(-0.3, 0.3), x = g.pos.x + Math.sin(a) * 70, z = g.pos.z + Math.cos(a) * 70;
            const c = this.land(x, z) ? C.paint.coverage(x, z, 30) : -1;
            if (c > best) { best = c; g.turn = a; }
          }
          if (best < 0) g.turn = g.yaw + Math.PI; // water everywhere ahead: back the way it came
        }
        g.yaw = turn(g.yaw, g.turn, dt * 1.5);
      }
      const nx = g.pos.x + Math.sin(g.yaw) * walk * dt, nz = g.pos.z + Math.cos(g.yaw) * walk * dt;
      if (this.land(nx, nz)) { g.pos.x = nx; g.pos.z = nz; ground = G.terrain.surfaceHeight(nx, nz); }
      else { g.yaw += Math.PI * 0.6; g.wanderT = 0; }
      g.rubT -= dt;
      if (g.rubT <= 0) {
        g.rubT = GREM.tick;
        const lost = C.paint.erase(g.pos.x - Math.sin(g.yaw) * 6, g.pos.z - Math.cos(g.yaw) * 6, GREM.rub);
        if (lost > 0) {
          C.rubOut(lost);
          if (this.rng() < 0.5) G.fx.emit(_v.set(g.pos.x - Math.sin(g.yaw) * 8, ground + 2, g.pos.z - Math.cos(g.yaw) * 8), 2, { colors: CRUMBS, speed: 10, life: 0.7, size: 3, gravity: -30, up: 8, rng: this.rng });
        }
      }
    } else if (g.state === 'burrow') { // digging back into the page
      sink = Math.min(1, g.stateT / 0.9);
      if (g.stateT >= 0.9) g.state = 'gone';
    } else if (g.state === 'dead') { // a squash and it's gone (the burst already flew)
      const k = g.stateT / 0.18;
      g.group.scale.set(S * (1 + k * 0.6), S * Math.max(0.05, 1 - k), S * (1 + k * 0.6));
      if (g.stateT >= 0.18) g.state = 'gone';
    }
    g.pos.y = ground;
    // The model: a waddle, a scrub and angry little arms.
    const m = g.group, w = walk > 0 ? Math.min(1, walk / GREM.speed) : 0.3, ph = g.t * (g.state === 'flee' ? 16 : 9);
    m.position.set(g.pos.x, ground - sink * UP * S * 2 + Math.abs(Math.sin(ph)) * 0.5 * S * w, g.pos.z);
    m.rotation.y = g.yaw;
    if (g.state !== 'dead') {
      g.body.rotation.z = Math.sin(ph) * 0.13 * (0.4 + w);
      g.body.rotation.x = g.state === 'flee' ? 0.25 : 0.1 + Math.sin(ph * 2) * 0.05; // leaning into the scrub
      const sq = 1 + Math.sin(ph * 2) * 0.05;
      g.body.scale.set(1 / sq, sq, 1);
      g.legs.forEach((l, k) => { l.rotation.x = Math.sin(ph + (k % 2 ? Math.PI : 0) + (k > 1 ? Math.PI : 0)) * 0.7 * w; });
      g.arms.forEach((a, k) => { a.rotation.x = -1.1 + Math.sin(ph * 1.5 + k * Math.PI) * 0.7; });
      g.brows.forEach((b, k) => { b.rotation.z = (k ? 1 : -1) * (0.45 + Math.sin(g.t * 3) * 0.1); });
      g.pupils.forEach((pu) => { pu.position.x = pu.userData.x + Math.sin(g.t * 2.3) * 0.25; });
      g.marker.visible = g.state === 'scrub' || g.state === 'flee';
    }
    g.flash = Math.max(0, g.flash - dt);
    const glow = g.flash > 0 ? 1 : 0;
    for (const mt of g.mats) mt.emissive.setScalar(glow * 0.8);
  }
}

// Turn angle a toward b by at most max (radians).
function turn(a, b, max) {
  let d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  return a + Math.max(-max, Math.min(max, d));
}

// One gremlin: a chunky pink eraser with a blue sleeve, worn gray at the front where it scrubs, two big angry eyes,
// stubby legs and little scrubbing arms. Its forward is +z. Units before GREM.size.
function build() {
  const mats = [];
  const lam = (c) => { const m = new THREE.MeshLambertMaterial({ color: c, flatShading: true }); mats.push(m); return m; };
  const pink = lam('#ff8fa8'), blue = lam('#3a7bd5'), worn = lam('#c9b8bc'), white = lam('#ffffff'), ink = lam('#22202a'), stripe = lam('#f4f1ea');
  const group = new THREE.Group(), body = new THREE.Group();
  body.position.y = 1.6;
  group.add(body);
  const box = (w, h, d, mat, x, y, z) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); b.position.set(x, y, z); body.add(b); return b; };
  box(6, 4.2, 4.6, pink, 0, 2.6, 1.4);          // the pink rubber
  box(6.2, 4.4, 3.6, blue, 0, 2.6, -2.2);       // the paper sleeve
  box(6.25, 0.6, 3.65, stripe, 0, 3.4, -2.2);   // its white stripe
  box(5.4, 1.4, 1.2, worn, 0, 1.0, 3.4);        // the worn, smudgy front edge
  // Eyes on the front face, with angry brows.
  const pupils = [], brows = [];
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(1.05, 10, 8), white);
    eye.position.set(s * 1.4, 3.3, 3.6);
    eye.scale.z = 0.6;
    body.add(eye);
    const pu = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), ink);
    pu.position.set(s * 1.4 - s * 0.15, 3.15, 4.15);
    pu.userData.x = pu.position.x;
    body.add(pu); pupils.push(pu);
    const br = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.35, 0.4), ink);
    br.position.set(s * 1.4, 4.45, 3.75);
    body.add(br); brows.push(br);
  }
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.45, 0.3), ink);
  mouth.position.set(0, 1.95, 3.72);
  body.add(mouth);
  for (const x of [-0.6, 0.6]) box(0.45, 0.45, 0.2, white, x, 1.75, 3.85); // two little teeth
  // Stubby legs (front pair then back pair), pivoting at the hips.
  const legs = [];
  for (const [x, z] of [[-1.8, 1.8], [1.8, 1.8], [-1.8, -1.8], [1.8, -1.8]]) {
    const hip = new THREE.Group();
    hip.position.set(x, 1.7, z);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.6, 1.8, 6), pink);
    leg.position.y = -0.9;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.5, 1.6), blue);
    foot.position.set(0, -1.75, 0.3);
    hip.add(leg, foot);
    group.add(hip); legs.push(hip);
  }
  // Arms out the sides, scrubbing back and forth.
  const arms = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Group();
    sh.position.set(s * 3.2, 3, 1.2);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 2.2, 6), pink);
    arm.position.y = -1.1;
    const mitt = new THREE.Mesh(new THREE.SphereGeometry(0.65, 8, 6), white);
    mitt.position.y = -2.3;
    sh.add(arm, mitt);
    body.add(sh); arms.push(sh);
  }
  const marker = makeMarker();
  marker.position.y = 11;
  group.add(marker);
  return { group, body, legs, arms, pupils, brows, marker, mats };
}
