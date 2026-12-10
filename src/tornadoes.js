// Twisters: big roaming tornadoes in the Dune Sea. A tall funnel of sand that snakes and bends, its streaky walls and
// dark core turning at different speeds, a churning dust skirt at its foot, rocks, cactus bits and tumbleweeds whirling
// round it, a faint haze of dust where it fans out at the top (no storm cloud: it's a desert) and a low rumble as you come near. It roams across the dunes (and turns
// back towards you if you get too far away), lives a minute or so, dies down, and a while later another spins up ahead.
//
// Anything it catches it whirls round and flings out. Fly into it and it carries you round its funnel, up and spinning,
// then throws you out hard ("+20 Flung by the twister!", once per twister); you keep the stick the whole time. It can't
// hurt you itself, but where it throws you is up to it. Lure enemies through it and it does the same to them: they're
// whirled round, flung out ("+15 Twister toss!") and fall out of the sky, and the crash is your kill (the usual points).
// Bosses (and the things guarding them, things on the ground or in the water) are too big or too stuck for it. While a
// boss is up it catches nothing new, you and the boss's helpers included, so it never changes a fight.
//
// Like the thermals it rolls its own dice (a small seeded generator), so the land's rolls and the smoke test's seeded
// worlds stay the same.
import * as THREE from 'three';
import { VERT, FRAG, seeded } from './thermals.js';

const _q = new THREE.Quaternion(), _Y = new THREE.Vector3(0, 1, 0), _Z = new THREE.Vector3(0, 0, 1);
const _c = new THREE.Color(), _c2 = new THREE.Color();

export const TWISTER = {
  count: 1,               // at once
  first: 3,               // s into the land before the first one spins up
  gap: [8, 16],           // s between one dying down and the next
  near: 450, far: 800,    // born this far ahead
  drop: 1500,             // gone once it's this far away
  stray: 700,             // further than this from you, it turns back your way
  roam: [11, 17],         // m/s across the dunes
  height: 480,            // m, full grown
  base: 9, top: 85,       // funnel radius at the ground and at the cloud (m), full grown
  grab: 12,               // m beyond the funnel wall it catches things
  grow: 6,                // s to spin up to full size
  life: [55, 85],         // s until it starts to die down
  fadeOut: 8,             // s to die down
  // You, caught: carried round, up and spinning for `hold` s (or until you fly out), then thrown.
  hold: 1.6,
  orbit: 1.5,             // rad/s round the funnel (capped at `orbitMax` m/s)
  orbitMax: 55,
  pull: 16,               // m/s in towards the funnel
  lift: 30,               // m/s up
  spin: 2.4,              // rad/s your heading turns
  wobble: 0.35,           // rad of wing rock
  throw: 120,             // m/s out of the funnel (dies away over about a second)
  throwUp: 30,            // m/s up with it
  damp: 1.8,              // how fast the throw dies away (1/s)
  cooldown: 4,            // s before it can catch you again
  score: 20,
  // Enemies, caught: whirled round and up for `toss` s, then flung out falling.
  toss: 1.3,
  tossSpin: 2.2,          // rad/s round the funnel
  tossOut: 75, tossUp: 25,
  bonus: 15,
  motes: 380,             // sand in the funnel
  skirt: 90,              // dust churning at its foot
  debris: 16,
  rumble: 600,            // m: you hear it from this close
};

const LOOK = {
  wall: ['#b48a58', '#8e8478'],   // the funnel's outer wall, foot to top
  core: ['#6a5038', '#5e564e'],   // its dark core
  sand: ['#e2c08e', '#c9a06c', '#b0875a', '#f0d6aa', '#9a7a58'],
  skirt: '#c49a68',
  cloud: '#dcc39a',      // the dust haze it fans out into at the top: pale sand, not a storm cloud
  tip: 'A twister! It flings anything it catches. Lure enemies through it, or ride it if you dare.',
};

export class Tornadoes {
  constructor(G) {
    this.G = G;
    this.on = false;
    this.list = [];
    this.caught = [];     // enemies it's whirling: { e, c, t, a, r }
    this.held = null;     // the twister that has you
    this.holdT = 0;
    this.fling = new THREE.Vector3(); // the throw still carrying you (m/s)
    this.spinK = 0;       // how much of the spin is still on you (0..1)
    this.sway = 0;        // rad of wing rock it has put on now
    this.spun = 0;        // rad it has turned you, all told (for the tests)
    this.thrown = 0;      // times it has thrown you (for the tests)
    this.tossed = 0;      // enemies it has flung (for the tests)
    this.cd = 0;
    this.placeT = 0;
    this.rumbleT = 0;
    this.tip = false;
    this.rng = seeded(0x7a15e);
    this.R = (a, b) => a + this.rng() * (b - a);
    this.mats = null;
  }

  get twisters() { return this.list; }

  // The Dune Sea has them, nowhere else. Every zone entry starts afresh.
  configure(on) {
    this.on = !!on;
    while (this.list.length) this.drop(this.list.length - 1);
    this.caught.length = 0;
    this.held = null; this.holdT = 0; this.fling.set(0, 0, 0); this.spinK = 0; this.cd = 0;
    this.placeT = TWISTER.first;
    this.rng = seeded((Math.floor((this.G.time || 0) * 1000) ^ 0x7a15e) | 0);
  }

  // Developer menu: one spins up just ahead of you (full grown) as soon as the ground is ready.
  summon() { this.want = true; this.placeT = 0; }

  makeMats() {
    const G = this.G;
    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: innerHeight * 0.6 } }]);
    if (G.fx?.uniforms?.uScale) uniforms.uScale = G.fx.uniforms.uScale;
    this.mats = {
      motes: new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, fog: true }),
      veil: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
      cloud: new THREE.MeshLambertMaterial({ color: LOOK.cloud, transparent: true, depthWrite: false, flatShading: true }),
      rock: new THREE.MeshLambertMaterial({ color: '#8a6a4a', flatShading: true }),
      cactus: new THREE.MeshLambertMaterial({ color: '#4f7a3a', flatShading: true }),
      weed: new THREE.MeshBasicMaterial({ color: '#a88a5a', wireframe: true }),
    };
  }

  // The funnel's radius at height fraction t (0 at the ground, 1 at the cloud), full grown.
  radius(t) { return TWISTER.base + (TWISTER.top - TWISTER.base) * Math.max(0, t) ** 1.7; }

  // Where the funnel's middle has snaked to at height fraction t (offset from its foot, full grown): it sways as a
  // whole and ripples along its length.
  bend(c, t, T, out = { x: 0, z: 0 }) {
    const w = Math.max(0, t) ** 1.3;
    out.x = (Math.sin(T * 0.45 + c.ph) * 24 + Math.sin(T * 1.15 + t * 4 + c.ph) * 7) * w;
    out.z = (Math.cos(T * 0.38 + c.ph * 1.7) * 24 + Math.cos(T * 1.3 + t * 3.5 + c.ph) * 7) * w;
    return out;
  }

  // A streaky band of the funnel wall: an open tapered tube whose sand comes in twisting streaks, fading in at its
  // foot and out at its top so the bands blend into one funnel.
  band(rb, rt, h, color, alpha, twist) {
    const geo = new THREE.CylinderGeometry(rt, rb, h, 28, 3, true);
    geo.translate(0, h / 2, 0);
    const p = geo.attributes.position, col = [];
    _c.set(color);
    for (let i = 0; i < p.count; i++) {
      const v = p.getY(i) / h, a = Math.atan2(p.getZ(i), p.getX(i));
      const streak = 0.35 + 0.65 * Math.max(0, Math.sin(a * 4 + v * twist));
      const edge = Math.min(1, v / 0.3) * Math.min(1, (1 - v) / 0.3);
      col.push(_c.r, _c.g, _c.b, alpha * streak * (0.35 + 0.65 * edge));
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
    return geo;
  }

  build(x, y, z, grown = false) {
    if (!this.mats) this.makeMats();
    const G = this.G, R = this.R, M = this.mats, H = TWISTER.height;
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const body = new THREE.Group(); // everything that grows with it (scaled as a whole)
    g.add(body);
    const geos = [], veil = M.veil.clone(), cloud = M.cloud.clone(); // its own, so it fades on its own
    veil.opacity = 0; cloud.opacity = 0;
    // The funnel: overlapping bands up its height, an outer streaky wall and a darker core inside it turning the
    // other way, each band spinning faster the lower it is.
    const bands = [], N = 14;
    for (const core of [false, true]) {
      const [c0, c1] = core ? LOOK.core : LOOK.wall;
      for (let i = 0; i < N; i++) {
        const t0 = i / N, t1 = Math.min(1, (i + 1.5) / N), k = core ? 0.55 : 1;
        _c.set(c0).lerp(_c2.set(c1), (t0 + t1) / 2);
        const geo = this.band(this.radius(t0) * k, this.radius(t1) * k, (t1 - t0) * H, `#${_c.getHexString()}`, core ? 0.5 : 0.38, R(2, 5));
        const m = new THREE.Mesh(geo, veil);
        m.position.y = t0 * H;
        m.rotation.y = R(0, 6);
        m.renderOrder = core ? 1 : 2;
        body.add(m);
        geos.push(geo);
        bands.push({ mesh: m, t: (t0 + t1) / 2, spin: (core ? -1 : 1) * (2.6 - 1.8 * t0) * R(0.9, 1.1) });
      }
    }
    // The dust skirt at its foot: a wide churning ring, and a second, lower and wider, turning the other way.
    const skirts = [];
    for (const [rb, rt, h, a, s] of [[22, 48, 26, 0.42, 3.2], [40, 75, 14, 0.3, -1.9]]) {
      const geo = this.band(rb, rt, h, LOOK.skirt, a, 3);
      const m = new THREE.Mesh(geo, veil);
      m.renderOrder = 3;
      body.add(m);
      geos.push(geo);
      skirts.push({ mesh: m, spin: s });
    }
    // Overhead, only a faint haze: the funnel fans out into thin dust that drifts round and fades into the sky.
    const cap = this.band(TWISTER.top * 1.1, TWISTER.top * 1.6, 34, LOOK.cloud, 0.16, 2);
    const capM = new THREE.Mesh(cap, veil);
    capM.position.y = H - 6;
    body.add(capM);
    geos.push(cap);
    const puffGeo = new THREE.IcosahedronGeometry(1, 1);
    geos.push(puffGeo);
    const puffs = new THREE.Group();
    puffs.position.y = H + 8;
    for (let k = 0; k < 9; k++) {
      const m = new THREE.Mesh(puffGeo, cloud), a = (k / 9) * Math.PI * 2 + R(-0.3, 0.3), r = R(80, 150);
      m.position.set(Math.cos(a) * r, R(-8, 10), Math.sin(a) * r);
      m.scale.set(R(30, 48), R(7, 12), R(30, 48));
      puffs.add(m);
    }
    body.add(puffs);
    // Sand whirling up the funnel and dust churning out round its foot.
    const n = TWISTER.motes + TWISTER.skirt;
    const motes = { a: new Float32Array(n), h: new Float32Array(n), w: new Float32Array(n), up: new Float32Array(n), rj: new Float32Array(n), base: new Float32Array(n) };
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 4), size = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const skirt = i >= TWISTER.motes;
      motes.a[i] = R(0, Math.PI * 2);
      motes.h[i] = R(0, 1);
      motes.w[i] = R(1.4, 2.6) * (skirt ? 0.8 : 1);
      motes.up[i] = skirt ? R(0.35, 0.7) : R(28, 48) / H; // the skirt's "h" is how far out it has churned
      motes.rj[i] = R(0.7, 1.15);
      _c.set(LOOK.sand[i % LOOK.sand.length]);
      col.set([_c.r, _c.g, _c.b], i * 4);
      motes.base[i] = R(0.45, 0.85);
      size[i] = skirt ? R(9, 16) : R(5, 10);
    }
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    mg.setAttribute('pcolor', new THREE.BufferAttribute(col, 4));
    mg.setAttribute('size', new THREE.BufferAttribute(size, 1));
    const points = new THREE.Points(mg, M.motes);
    points.frustumCulled = false;
    body.add(points);
    geos.push(mg);
    // Debris whirling round it: rocks, bits of cactus, tumbleweeds.
    const bits = [], rockGeo = new THREE.DodecahedronGeometry(1, 0), cactusGeo = new THREE.CylinderGeometry(0.5, 0.6, 4, 6), weedGeo = new THREE.IcosahedronGeometry(1.8, 1);
    geos.push(rockGeo, cactusGeo, weedGeo);
    const junk = new THREE.Group();
    for (let k = 0; k < TWISTER.debris; k++) {
      const kind = k % 4 === 0 ? 'cactus' : k % 3 === 0 ? 'weed' : 'rock';
      const m = new THREE.Mesh(kind === 'cactus' ? cactusGeo : kind === 'weed' ? weedGeo : rockGeo, M[kind]);
      if (kind === 'rock') m.scale.setScalar(R(1.2, 2.6));
      junk.add(m);
      bits.push({ mesh: m, h: R(0.04, 0.85), a: R(0, 6), w: R(1.3, 2.4), rj: R(1.05, 1.4), bob: R(0, 6), tx: R(-4, 4), tz: R(-4, 4) });
    }
    body.add(junk);
    G.scene.add(g);
    const c = {
      x, y, z, group: g, body, bands, skirts, cap: capM, puffs, points, motes, n, junk, bits, geos, veil, cloud,
      ph: R(0, 6), age: grown ? TWISTER.grow : 0, life: R(...TWISTER.life), s: grown ? 1 : 0, fade: 0, vis: 0,
      head: R(0, Math.PI * 2), speed: R(...TWISTER.roam), thrown: false,
    };
    this.list.push(c);
    return c;
  }

  drop(i) {
    const c = this.list[i];
    this.G.scene.remove(c.group);
    for (const geo of c.geos) geo.dispose();
    c.veil.dispose(); c.cloud.dispose();
    if (this.held === c) this.held = null;
    this.caught = this.caught.filter((k) => k.c !== c);
    this.list.splice(i, 1);
  }

  // Dry ground at (x, z), or null.
  ground(x, z) {
    const G = this.G, h = G.terrain.surfaceHeight(x, z);
    return h >= G.world.seaLevel + 2 ? h : null;
  }

  place(d0) {
    const G = this.G, p = G.player, R = this.R, f = p.forward.clone().setY(0);
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    for (let tries = 0; tries < 4; tries++) {
      const d = d0 ?? R(TWISTER.near, TWISTER.far), s = d0 ? 0 : R(-0.5, 0.5) * d;
      const x = p.pos.x + f.x * d - f.z * s, z = p.pos.z + f.z * d + f.x * s;
      const h = this.ground(x, z);
      if (h === null) continue;
      // three gives every new mesh, geometry and material an id from Math.random: roll those from our dice too.
      const keep = Math.random;
      Math.random = this.rng;
      try { return this.build(x, h - 3, z, d0 !== undefined); } finally { Math.random = keep; }
    }
    return null;
  }

  // How big it is now (0.3 just spun up, 1 full grown): its height and width alike.
  scale(c) { return 0.3 + 0.7 * c.s; }

  // Is (x, y, z) inside twister c's reach? Returns the height fraction and the funnel's middle there, or null.
  inside(c, x, y, z, out = {}) {
    if (c.s < 0.4 || c.fade > 0.6) return null;
    const k = this.scale(c), t = (y - c.y) / (TWISTER.height * k);
    if (t < -0.02 || t > 1) return null;
    const b = this.bend(c, t, this.G.time);
    const cx = c.x + b.x * k, cz = c.z + b.z * k, r = (this.radius(t) * k + TWISTER.grab) * (1 - 0.5 * c.fade);
    if ((x - cx) ** 2 + (z - cz) ** 2 >= r * r) return null;
    out.t = t; out.x = cx; out.z = cz; out.r = r;
    return out;
  }

  // A twister's life: spins up, roams the dunes (turning back towards you if it strays too far, and away from the
  // water), dies down. Returns false once it's gone.
  live(c, dt, T) {
    const p = this.G.player;
    c.age += dt;
    const g = Math.min(1, c.age / TWISTER.grow);
    c.s = g * g * (3 - 2 * g);
    c.fade = Math.max(0, Math.min(1, (c.age - c.life) / TWISTER.fadeOut));
    c.vis = Math.min(1, c.age / 2) * (1 - c.fade);
    if (c.fade >= 1) return false;
    c.head += Math.sin(T * 0.13 + c.ph) * 0.35 * dt;
    const dx = p.pos.x - c.x, dz = p.pos.z - c.z;
    if (dx * dx + dz * dz > TWISTER.stray ** 2) { // turn back your way
      const want = Math.atan2(dz, dx), d = Math.atan2(Math.sin(want - c.head), Math.cos(want - c.head));
      c.head += Math.sign(d) * Math.min(Math.abs(d), 0.4 * dt);
    }
    const nx = c.x + Math.cos(c.head) * c.speed * dt, nz = c.z + Math.sin(c.head) * c.speed * dt;
    const h = this.ground(nx, nz);
    if (h === null) c.head += Math.PI * 0.6 * Math.min(1, dt * 4);
    else {
      c.x = nx; c.z = nz;
      c.y += (h - 3 - c.y) * Math.min(1, dt * 1.2);
    }
    c.group.position.set(c.x, c.y, c.z);
    return true;
  }

  update(dt) {
    if (!this.on) return;
    if (!this.G.zones.current?.twisters) { this.configure(false); return; } // the land changed under it without a zone entry
    const G = this.G, p = G.player, T = G.time;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const c = this.list[i];
      if (Math.hypot(c.x - p.pos.x, c.z - p.pos.z) > TWISTER.drop) { this.drop(i); this.placeT = Math.max(this.placeT, 2); }
      else if (!this.live(c, dt, T)) { this.drop(i); this.placeT = this.R(...TWISTER.gap); }
    }
    if (this.list.length < TWISTER.count && !G.terrain.stale && (this.placeT -= dt) <= 0) {
      this.placeT = 1;
      if (this.place(this.want ? 330 : undefined)) this.want = false;
    }
    this.carryYou(dt, T);
    this.carryThem(dt, T);
    this.rumble(dt);
    for (const c of this.list) this.animate(c, dt, T);
  }

  // You: caught, carried round and up and spun, then thrown. You keep the stick throughout.
  carryYou(dt, T) {
    const G = this.G, p = G.player;
    const boss = G.enemies?.list?.some((e) => e.boss && !e.dead);
    const flying = !p.dead && !p.landed && !p.maneuver;
    this.cd = Math.max(0, this.cd - dt);
    if (!flying) { this.held = null; this.fling.set(0, 0, 0); this.spinK = 0; }
    let at = null;
    if (flying && !boss && this.cd <= 0) {
      for (const c of this.list) if ((at = this.inside(c, p.pos.x, p.pos.y, p.pos.z))) { if (this.held !== c) { this.held = c; this.holdT = 0; } break; }
    }
    if (this.held && at) {
      const c = this.held;
      this.holdT += dt;
      if (!this.tip) { this.tip = true; G.ui.notify(LOOK.tip, 'warn', 4, 1); }
      let dx = p.pos.x - at.x, dz = p.pos.z - at.z;
      const r = Math.hypot(dx, dz) || 1;
      dx /= r; dz /= r;
      const v = Math.min(TWISTER.orbitMax, TWISTER.orbit * Math.max(r, 12)); // round the funnel, the way it turns
      p.pos.x += (-dz * v - dx * TWISTER.pull) * dt;
      p.pos.z += (dx * v - dz * TWISTER.pull) * dt;
      p.pos.y += TWISTER.lift * dt;
      this.spinK = 1;
      if (this.rng() < dt * 4) G.shake?.(0.35, 0.2);
      if (this.holdT >= TWISTER.hold) this.throwYou(c, dx, dz);
    } else if (this.held) { // flew out of it: it throws you on the way
      const c = this.held;
      if (this.holdT >= 0.15) {
        const k = this.scale(c), b = this.bend(c, (p.pos.y - c.y) / (TWISTER.height * k), T);
        let dx = p.pos.x - (c.x + b.x * k), dz = p.pos.z - (c.z + b.z * k);
        const r = Math.hypot(dx, dz) || 1;
        this.throwYou(c, dx / r, dz / r);
      } else this.held = null;
    }
    // The throw carries you on, dying away; the spin and the wing rock die away with it.
    if (this.fling.lengthSq() > 0.01) {
      p.pos.addScaledVector(this.fling, dt);
      this.fling.multiplyScalar(Math.exp(-dt * TWISTER.damp));
    } else this.fling.set(0, 0, 0);
    if (!this.held) this.spinK *= Math.exp(-dt * 2.5); // the spin settles soon after the throw, so you fly out, not round
    const k = flying ? this.spinK : 0, sway = TWISTER.wobble * k * Math.sin(T * 3.1);
    if (k > 0.002 || Math.abs(sway - this.sway) > 1e-4) {
      p.quat.premultiply(_q.setFromAxisAngle(_Y, TWISTER.spin * k * dt));
      p.quat.multiply(_q.setFromAxisAngle(_Z, sway - this.sway)).normalize();
      p.updateAxes();
      this.spun += TWISTER.spin * k * dt;
    }
    this.sway = flying ? sway : 0;
  }

  // Out you go: away from the funnel, swung round with it, and up.
  throwYou(c, dx, dz) {
    const G = this.G, p = G.player, o = 0.87, s = 0.5; // mostly out, swung 30° round the way it turns
    this.fling.set((dx * o - dz * s) * TWISTER.throw, TWISTER.throwUp, (dz * o + dx * s) * TWISTER.throw);
    this.held = null; this.holdT = 0; this.cd = TWISTER.cooldown; this.thrown++;
    this.lastThrow = this.fling.length();
    G.shake?.(1.1, 0.6);
    G.audio.whoosh();
    G.audio.noise(0.9, { vol: 0.3, freq: 500 });
    G.fx.emit(p.pos, 24, { colors: LOOK.sand, speed: 30, up: 10, life: 1.2, size: 6, drag: 1, rng: this.rng });
    if (!c.thrown) {
      c.thrown = true;
      G.score += TWISTER.score;
      G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${TWISTER.score} Flung by the twister!`);
    }
  }

  // What it can pick up: flying regular enemies (not a boss, its guards, or anything on the ground, in the water or
  // clinging to you), not already falling.
  liftable(e) {
    const d = e.def;
    return !e.dead && !e.boss && !e.guard && !e.planet && !e.latched && !e.twisted && e.state !== 'falling' && !d.ground && !d.sea && !d.swim && !d.vent && !d.hop;
  }

  // Enemies: caught, whirled round and up, flung out falling. The crash is your kill (enemies.js pays it out).
  carryThem(dt, T) {
    const G = this.G, E = G.enemies;
    if (!E) return;
    const boss = E.list.some((e) => e.boss && !e.dead); // a boss fight is left as it is: no new catches (its helpers included)
    for (const c of boss ? [] : this.list) {
      for (const e of E.list) {
        if (!this.liftable(e) || this.caught.some((k) => k.e === e)) continue;
        const at = this.inside(c, e.pos.x, e.pos.y, e.pos.z);
        if (at) this.caught.push({ e, c, t: 0, a: Math.atan2(e.pos.z - at.z, e.pos.x - at.x), r: Math.max(8, Math.hypot(e.pos.x - at.x, e.pos.z - at.z)) });
      }
    }
    for (let i = this.caught.length - 1; i >= 0; i--) {
      const k = this.caught[i], e = k.e, c = k.c;
      if (e.dead || !E.list.includes(e)) { this.caught.splice(i, 1); continue; }
      k.t += dt;
      const sc = this.scale(c), t = Math.max(0, (e.pos.y - c.y) / (TWISTER.height * sc)), b = this.bend(c, t, T);
      k.a += TWISTER.tossSpin * dt;
      k.r += (this.radius(t) * sc * 0.7 + 6 - k.r) * Math.min(1, dt * 2);
      const cx = c.x + b.x * sc, cz = c.z + b.z * sc, ox = Math.cos(k.a), oz = Math.sin(k.a);
      e.pos.set(cx + ox * k.r, e.pos.y + 22 * dt, cz + oz * k.r);
      e.vel.set(-oz * k.r * TWISTER.tossSpin, 22, ox * k.r * TWISTER.tossSpin);
      e.mesh.rotation.y += dt * 9;
      e.mesh.rotation.z = Math.sin(T * 7 + k.a) * 0.6;
      if (k.t >= TWISTER.toss) {
        e.state = 'falling';
        e.twisted = true;
        e.vel.set((ox - oz) * Math.SQRT1_2 * TWISTER.tossOut, TWISTER.tossUp, (oz + ox) * Math.SQRT1_2 * TWISTER.tossOut);
        this.caught.splice(i, 1);
        this.tossed++;
        G.score += TWISTER.bonus;
        G.fx.popText(e.pos.clone().setY(e.pos.y + 8), `+${TWISTER.bonus} Twister toss!`);
        G.fx.emit(e.pos, 12, { colors: LOOK.sand, speed: 25, life: 0.9, size: 5, rng: this.rng });
      }
    }
  }

  // A low rumble when you're near one (louder the closer), and a bit of shake right beside it.
  rumble(dt) {
    const G = this.G, p = G.player;
    if ((this.rumbleT -= dt) > 0) return;
    this.rumbleT = 0.8;
    let d = Infinity;
    for (const c of this.list) if (c.vis > 0.3) d = Math.min(d, Math.hypot(c.x - p.pos.x, c.z - p.pos.z));
    if (d >= TWISTER.rumble) return;
    const k = 1 - d / TWISTER.rumble;
    G.audio.noise(1.2, { vol: 0.04 + 0.16 * k * k, freq: 220 + 160 * k });
    if (d < 140 && !p.dead) G.shake?.(0.15 + 0.3 * (1 - d / 140), 0.6);
  }

  // Keep it all moving: the bands spin and follow the snaking funnel, the skirt churns, the cloud turns, the sand
  // whirls up and the debris round.
  animate(c, dt, T) {
    const H = TWISTER.height, k = this.scale(c), vis = c.vis, b = { x: 0, z: 0 };
    c.body.scale.setScalar(k);
    c.veil.opacity = vis;
    c.cloud.opacity = 0.14 * vis;
    for (const s of c.bands) {
      this.bend(c, s.mesh.position.y / H, T, b);
      s.mesh.position.x = b.x; s.mesh.position.z = b.z;
      s.mesh.rotation.y += s.spin * dt;
    }
    for (const s of c.skirts) {
      s.mesh.rotation.y += s.spin * dt;
      const p = 1 + 0.08 * Math.sin(T * 2.3 + s.spin);
      s.mesh.scale.set(p, 1 + 0.15 * Math.sin(T * 1.7 + s.spin), p);
    }
    this.bend(c, 1, T, b);
    c.cap.position.x = b.x; c.cap.position.z = b.z;
    c.cap.rotation.y += 0.35 * dt;
    c.puffs.position.x = b.x; c.puffs.position.z = b.z;
    c.puffs.rotation.y += 0.12 * dt;
    const m = c.motes, pos = c.points.geometry.attributes.position, col = c.points.geometry.attributes.pcolor;
    for (let i = 0; i < c.n; i++) {
      if (i < TWISTER.motes) { // up the funnel, round and round
        m.h[i] += m.up[i] * dt;
        if (m.h[i] > 1) m.h[i] -= 1;
        const h = m.h[i];
        m.a[i] += m.w[i] * (1.8 - h) * dt;
        const r = this.radius(h) * m.rj[i];
        this.bend(c, h, T, b);
        pos.setXYZ(i, Math.cos(m.a[i]) * r + b.x, h * H, Math.sin(m.a[i]) * r + b.z);
        col.setW(i, vis * m.base[i] * Math.min(1, h / 0.04) * Math.min(1, (1 - h) / 0.1));
      } else { // churned out round the foot
        m.h[i] += m.up[i] * dt;
        if (m.h[i] > 1) m.h[i] -= 1;
        const h = m.h[i];
        m.a[i] += m.w[i] * (1 - 0.6 * h) * dt;
        const r = 14 + 85 * h * m.rj[i];
        pos.setXYZ(i, Math.cos(m.a[i]) * r, 4 + 30 * Math.sin(h * Math.PI) * m.rj[i], Math.sin(m.a[i]) * r);
        col.setW(i, vis * m.base[i] * Math.min(1, h / 0.1) * Math.min(1, (1 - h) / 0.35));
      }
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    c.junk.visible = vis > 0.3;
    for (const d of c.bits) {
      d.a += d.w * (1.5 - d.h) * dt;
      const h = d.h + 0.03 * Math.sin(T * 1.3 + d.bob), r = this.radius(h) * d.rj;
      this.bend(c, h, T, b);
      d.mesh.position.set(Math.cos(d.a) * r + b.x, h * H, Math.sin(d.a) * r + b.z);
      d.mesh.rotation.x += d.tx * dt; d.mesh.rotation.z += d.tz * dt;
    }
  }
}
