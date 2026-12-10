// Thermals: columns of warm air rising off the hot ground of Canyon Country and Volcano Land. Each one shows as a
// slow spiral of dust motes (ash flecks and a few dim embers over the volcanoes) that starts tight at a little dust
// devil on the ground and widens into a loose funnel as it climbs, wrapped in two faint shimmer ribbons, with a
// pair of hawks circling at the top in the canyons. Fly into one and the warm air carries you up hard: a strong lift
// that eases in and out (strongest at the core, nothing at the edge or near the top), never touching the controls.
// Stay in for a moment and it's "+10 Riding the thermal!", once per column.
//
// Each thermal lives a while: it's born as a small, faint dust devil, grows into a full tall column (its lift
// growing with it), wanders slowly across the ground, then thins out and fades away (its lift with it), and another
// is born somewhere ahead. The hawks glide in once it has grown and drift off high as it fades.
//
// Kept apart from the volcano's fire geysers: a thermal never goes up near a vent, and one a new vent appears beside
// fades out of the list (another rises elsewhere). The vents are never moved for it, and everything here rolls its own
// dice (a small seeded generator, also for its sparkle), so the land's own rolls and the smoke test's seeded worlds
// stay the same. While a boss is up the air goes still (the columns keep swirling, but nothing lifts you), so a
// thermal never carries you over a boss's wall or out of its reach.
import * as THREE from 'three';

const _q = new THREE.Quaternion(), _Y = new THREE.Vector3(0, 1, 0), _Z = new THREE.Vector3(0, 0, 1);

export const THERMAL = {
  count: 3,               // kept around you at once
  near: 250, far: 750,    // a new one is born this far ahead
  drop: 1100,             // and goes once it's this far away
  apart: 220,             // from each other
  clear: 120,             // from a fire geyser (both ways)
  dry: 6,                 // Volcano Land: only on rock at least this high above the lava (as the geysers)
  radius: 36,             // the lifting core's radius (m), full grown
  height: 420,            // how high the warm air rises above its ground, full grown
  rise: 55,               // m/s up at the core, falling off as sqrt(1 - (r/R)²), and over the top `fade` of the column
  fade: 0.3,
  ease: 0.35,             // s for the lift to ease in or out
  ride: 1.2,              // s inside (with real lift) before it counts as riding
  minLift: 8,             // m/s: what counts as real lift for riding
  score: 10,
  grow: 9,                // s from a small dust devil to a full column
  life: [35, 70],         // s from birth until it starts to fade
  fadeOut: 9,             // s to thin out and vanish
  drift: [3, 7],          // m/s it wanders across the ground
  motes: 120,             // dust or ash per column (Volcano Land: `embers` of them are dim embers)
  embers: 18,
  hawks: 2,               // Canyon Country only
  spin: 0.5,              // rad/s the swirl turns your heading at full lift (the same way the dust devil spins)
  sway: 0.12,             // rad: the gentle side-to-side rock of the wings while you're in it
};

// Per land: the dust colours (and the ash land's embers), the shimmer's tint, whether hawks circle, the tip.
const LOOKS = {
  canyon: {
    motes: ['#e8c49a', '#d9a46c', '#f2dcc0', '#c98a5a', '#b9774a'], moteA: [0.35, 0.7], size: [4, 7],
    shimmer: '#fff2dc', shimmerA: 0.09, devil: '#d8aa78', devilA: 0.22, hawks: true,
    tip: 'Warm air rising! Fly into the swirling dust to be lifted.',
  },
  ash: {
    motes: ['#6a5e5a', '#857a74', '#4e4442', '#9a8e86'], moteA: [0.4, 0.75], size: [4, 7],
    embers: ['#d8743a', '#c45a2a', '#e89a4a'], emberA: [0.55, 0.8],
    shimmer: '#f0e2d8', shimmerA: 0.085, devil: '#5e5250', devilA: 0.25, hawks: false,
    tip: 'Warm air rising! Fly into the swirling ash to be lifted.',
  },
};

export const VERT = `
attribute float size;
attribute vec4 pcolor;
uniform float uScale;
varying vec4 vC;
#include <fog_pars_vertex>
void main() {
  vC = pcolor;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); // named like three's own shaders so the curvature patch finds it
  gl_PointSize = size * uScale / max(1.0, -mvPosition.z);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
export const FRAG = `
varying vec4 vC;
#include <fog_pars_fragment>
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  gl_FragColor = vec4(vC.rgb, vC.a * (1.0 - d * 2.0));
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

// A small seeded generator (mulberry32), so a thermal never takes a roll from the world's dice.
export function seeded(s) {
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const _c = new THREE.Color();
const _l = { x: 0, z: 0 };

export class Thermals {
  constructor(G) {
    this.G = G;
    this.kind = null;
    this.list = [];
    this.lift = 0;      // m/s up right now (eased)
    this.sway = 0;      // rad of wing rock the swirl has put on now
    this.spun = 0;      // rad the swirl has turned you, all told (for the tests)
    this.placeT = 0;
    this.tip = false;
    this.rng = seeded(0x7e4a1);
    this.R = (a, b) => a + this.rng() * (b - a);
    this.mats = null;   // made with the first thermal, so a run that never meets one never builds them
  }

  get columns() { return this.list; }

  // Is (x, z) within `d` m of a thermal?
  near(x, z, d = THERMAL.clear) {
    return this.list.some((c) => (c.x - x) ** 2 + (c.z - z) ** 2 < d * d);
  }

  // The current zone's thermals ('canyon', 'ash' or none). Every zone entry starts afresh, like the set pieces.
  configure(kind) {
    this.kind = LOOKS[kind] ? kind : null;
    while (this.list.length) this.drop(this.list.length - 1);
    this.lift = 0; this.sway = 0;
    this.placeT = 0;
    this.rng = seeded((Math.floor((this.G.time || 0) * 1000) ^ 0x7e4a1) | 0);
  }

  makeMats() {
    const G = this.G;
    const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: innerHeight * 0.6 } }]);
    if (G.fx?.uniforms?.uScale) uniforms.uScale = G.fx.uniforms.uScale; // shared, so it follows the window size
    this.mats = {
      motes: new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, fog: true }),
      veil: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
      hawk: new THREE.MeshLambertMaterial({ color: '#6b4a32', flatShading: true }),
      hawkDark: new THREE.MeshLambertMaterial({ color: '#3e2a1e', flatShading: true }),
      hawkPale: new THREE.MeshLambertMaterial({ color: '#d8c4a4', flatShading: true }),
    };
  }

  // A twisting strip winding up the column: `turns` times round, from a tight start to the funnel's wide top, its
  // alpha fading in from the ground and out near the top (and rippling, so it reads as moving air, not a tube).
  ribbon(H, R, turns, width, color, alpha, phase) {
    const seg = 96, pos = [], col = [], idx = [];
    _c.set(color);
    for (let i = 0; i <= seg; i++) {
      const t = i / seg, a = phase + t * turns * Math.PI * 2, r = R * (0.45 + 0.9 * t), y = t * H;
      const env = Math.min(1, t / 0.12) * Math.min(1, (1 - t) / 0.3) * (0.6 + 0.4 * Math.sin(t * 23 + phase * 3));
      for (const s of [-1, 1]) {
        pos.push(Math.cos(a) * r, y + s * width * (0.5 + t), Math.sin(a) * r);
        col.push(_c.r, _c.g, _c.b, alpha * Math.max(0, env));
      }
      if (i < seg) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
    geo.setIndex(idx);
    return geo;
  }

  // The little dust devil at the foot: a low open funnel whose dust comes in streaks, spinning fast.
  devil(R, color, alpha) {
    const geo = new THREE.CylinderGeometry(R * 0.75, R * 0.25, 30, 20, 6, true);
    geo.translate(0, 15, 0);
    const p = geo.attributes.position, col = [];
    _c.set(color);
    for (let i = 0; i < p.count; i++) {
      const t = p.getY(i) / 30, a = Math.atan2(p.getZ(i), p.getX(i));
      const streak = 0.5 + 0.5 * Math.sin(a * 5 + t * 9);
      col.push(_c.r, _c.g, _c.b, alpha * (1 - t) * (1 - t) * streak);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
    return geo;
  }

  // A hawk: a low-poly body, two long wings that flex and now and then beat, a fanned tail. About 5 m across.
  hawk() {
    const M = this.mats, g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.45, 2.4, 6), M.hawk);
    body.rotation.x = -Math.PI / 2; // nose along -z
    g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.38, 6, 4), M.hawkPale);
    head.position.set(0, 0.12, -1.15);
    g.add(head);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.06, 0.9), M.hawkDark);
    tail.position.set(0, 0, 1.4);
    g.add(tail);
    const wings = [];
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(s * 0.3, 0.1, -0.15);
      const inner = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.07, 1.0), M.hawk);
      inner.position.x = s * 0.7;
      pivot.add(inner);
      const tipP = new THREE.Group();
      tipP.position.x = s * 1.4;
      const outer = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.06, 0.7), M.hawkDark);
      outer.position.set(s * 0.6, 0, 0.1);
      tipP.add(outer);
      pivot.add(tipP);
      g.add(pivot);
      wings.push({ pivot, tipP, s });
    }
    return { group: g, wings, geos: [body.geometry, head.geometry, tail.geometry, ...wings.flatMap((w) => [w.pivot.children[0].geometry, w.tipP.children[0].geometry])] };
  }

  build(x, y, z) {
    if (!this.mats) this.makeMats();
    const G = this.G, L = LOOKS[this.kind], R = this.R, H = THERMAL.height, Rad = THERMAL.radius, M = this.mats;
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const geos = [];
    // Dust motes (or ash flecks and embers) on spiral paths: each its own height, speed and phase.
    const n = THERMAL.motes, ne = L.embers ? THERMAL.embers : 0;
    const motes = { a: new Float32Array(n), h: new Float32Array(n), w: new Float32Array(n), up: new Float32Array(n), rj: new Float32Array(n), base: new Float32Array(n) };
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 4), size = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const ember = i < ne;
      motes.a[i] = R(0, Math.PI * 2);
      motes.h[i] = R(0, 1);
      motes.w[i] = R(0.25, 0.55) * (ember ? 0.7 : 1);
      motes.up[i] = R(9, 16) * (ember ? 1.3 : 1);
      motes.rj[i] = ember ? R(0.1, 0.45) : R(0.55, 1.15); // embers ride up the core
      _c.set(ember ? L.embers[i % L.embers.length] : L.motes[i % L.motes.length]);
      col.set([_c.r, _c.g, _c.b], i * 4);
      motes.base[i] = ember ? R(...L.emberA) : R(...L.moteA);
      size[i] = ember ? R(2.5, 4) : R(...L.size);
    }
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    mg.setAttribute('pcolor', new THREE.BufferAttribute(col, 4));
    mg.setAttribute('size', new THREE.BufferAttribute(size, 1));
    const points = new THREE.Points(mg, M.motes);
    points.frustumCulled = false;
    g.add(points);
    geos.push(mg);
    // Two faint shimmer ribbons, turning slowly in opposite directions, and the dust devil at the foot.
    const veils = [], veil = M.veil.clone(); // its own, so it fades on its own
    veil.opacity = 0;
    for (let k = 0; k < 2; k++) {
      const geo = this.ribbon(H, Rad, k ? 2.2 : 1.6, k ? 7 : 9, L.shimmer, L.shimmerA, R(0, 6));
      const m = new THREE.Mesh(geo, veil);
      m.rotation.order = 'XZY'; // spin first, then the lean, so the lean doesn't turn with the spin
      m.renderOrder = 2;
      g.add(m);
      geos.push(geo);
      veils.push({ mesh: m, spin: (k ? -1 : 1) * R(0.12, 0.2) });
    }
    const dg = this.devil(Rad, L.devil, L.devilA), devil = new THREE.Mesh(dg, veil);
    g.add(devil);
    geos.push(dg);
    // Hawks circling high up (the canyons only).
    const hawks = [];
    if (L.hawks) {
      for (let k = 0; k < THERMAL.hawks; k++) {
        const h = this.hawk();
        g.add(h.group);
        geos.push(...h.geos);
        h.group.visible = false; // they glide in once it has grown
        hawks.push({ ...h, a: R(0, 6), r: R(34, 56), y: H * R(0.78, 0.92), w: R(0.22, 0.32) * (k ? 1.1 : 1), flap: R(4, 12), t0: R(0, 6) });
      }
    }
    G.scene.add(g);
    const c = {
      x, y, z, top: y + H * 0.25, group: g, points, motes, n, veils, veil, devil, hawks, geos, t0: R(0, 10), lean: R(0, 6), ride: 0, scored: false,
      age: 0, life: R(...THERMAL.life), size: 0, fade: 0, vis: 0, head: R(0, Math.PI * 2), speed: R(...THERMAL.drift),
    };
    this.list.push(c);
    return c;
  }

  drop(i) {
    const c = this.list[i];
    this.G.scene.remove(c.group);
    for (const geo of c.geos) geo.dispose();
    c.veil.dispose();
    this.list.splice(i, 1);
  }

  // The ground a thermal can stand on at (x, z), or null: dry land (Volcano Land: rock well above the lava).
  ground(x, z) {
    const G = this.G, h = G.terrain.surfaceHeight(x, z), sea = G.world.seaLevel;
    return h >= sea + (this.kind === 'ash' ? THERMAL.dry : 2) ? h : null;
  }

  place() {
    const G = this.G, p = G.player, R = this.R, f = p.forward.clone().setY(0);
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    const vents = G.zones?.setPieces?.geysers || [];
    for (let tries = 0; tries < 4; tries++) {
      const d = R(THERMAL.near, THERMAL.far), s = R(-0.6, 0.6) * d;
      const x = p.pos.x + f.x * d - f.z * s, z = p.pos.z + f.z * d + f.x * s;
      if (this.near(x, z, THERMAL.apart)) continue;
      if (vents.some((v) => (v.mouth.x - x) ** 2 + (v.mouth.z - z) ** 2 < THERMAL.clear ** 2)) continue;
      const h = this.ground(x, z);
      if (h === null) continue;
      // three gives every new mesh, geometry and material a random id from Math.random: roll those from our own dice
      // too, so building a thermal never shifts the world's rolls.
      const keep = Math.random;
      Math.random = this.rng;
      try { return this.build(x, h - 2, z); } finally { Math.random = keep; }
    }
    return null;
  }

  // Where the top of column c has drifted to (x, z offset, m): it leans and sways slowly. At height fraction h the
  // column is offset by this × h², the motes, the hawks and the lift alike.
  lean(c, T) {
    const lean = 10 + 5 * Math.sin(T * 0.11 + c.t0), la = c.lean + T * 0.05;
    _l.x = Math.cos(la) * lean; _l.z = Math.sin(la) * lean;
    return _l;
  }

  // How tall column c is now (m): it rises as it grows.
  tall(c) { return THERMAL.height * (0.25 + 0.75 * c.size); }

  // How hard the air at (x, y, z) lifts (m/s), from column c (0 outside it). A young column is narrow and weak, a
  // fading one weakens to nothing.
  liftAt(c, x, y, z) {
    if (y < c.y - 5 || y > c.top || c.size <= 0) return 0;
    const Hc = this.tall(c), h = (y - c.y) / Hc, l = this.lean(c, this.G.time), k = Math.max(0, h) ** 2 * (0.25 + 0.75 * c.size); // follows the column's lean, as the motes
    const r2 = ((x - c.x - l.x * k) ** 2 + (z - c.z - l.z * k) ** 2) / (THERMAL.radius * c.size) ** 2;
    if (r2 >= 1) return 0;
    const v = Math.min(1, (c.top - y) / (Hc * THERMAL.fade));
    return THERMAL.rise * Math.sqrt(1 - r2) * v * c.size * c.size * (1 - c.fade);
  }

  // A column's life: born small, grows, wanders, fades. It steers clear of the fire geysers and turns back from the
  // edge of dry ground; if it ends up off dry ground anyway it starts to fade. Returns false once it's gone.
  live(c, dt, T, vents) {
    c.age += dt;
    const g = Math.min(1, c.age / THERMAL.grow);
    c.size = g * g * (3 - 2 * g); // smoothstep: a small devil first, then it fills out
    c.fade = Math.max(0, Math.min(1, (c.age - c.life) / THERMAL.fadeOut));
    c.vis = Math.min(1, c.age / 2.5) * (1 - c.fade);
    if (c.fade >= 1) return false;
    // Wander: the heading turns slowly back and forth.
    c.head += Math.sin(T * 0.07 + c.t0) * 0.25 * dt;
    const nx = c.x + Math.cos(c.head) * c.speed * dt, nz = c.z + Math.sin(c.head) * c.speed * dt;
    const look = THERMAL.clear + 20, ahead = (x, z) => vents.some((v) => (v.mouth.x - x) ** 2 + (v.mouth.z - z) ** 2 < look * look);
    const h = this.ground(nx, nz);
    if (h === null || ahead(nx, nz)) c.head += Math.PI * 0.6 * Math.min(1, dt * 4); // turn away
    else {
      c.x = nx; c.z = nz;
      c.y += (h - 2 - c.y) * Math.min(1, dt * 0.8); // follows the ground, gently
    }
    if (this.ground(c.x, c.z) === null && c.age < c.life) c.life = c.age; // stranded: fade out
    c.top = c.y + this.tall(c);
    c.group.position.set(c.x, c.y, c.z);
    return true;
  }

  update(dt) {
    if (!this.kind) return;
    const G = this.G, p = G.player, T = G.time;
    const vents = G.zones?.setPieces?.geysers || [];
    for (let i = this.list.length - 1; i >= 0; i--) {
      const c = this.list[i];
      if (Math.hypot(c.x - p.pos.x, c.z - p.pos.z) > THERMAL.drop) this.drop(i);
      else if (vents.some((v) => (v.mouth.x - c.x) ** 2 + (v.mouth.z - c.z) ** 2 < THERMAL.clear ** 2)) this.drop(i); // a vent came up beside it
      else if (!this.live(c, dt, T, vents)) this.drop(i); // faded away
    }
    if (this.list.length < THERMAL.count && !G.terrain.stale && (this.placeT -= dt) <= 0) { this.placeT = 0.5; this.place(); }
    // The lift: from the strongest column you're in, eased in and out. Not while landed, wrecked, mid-stunt or in a boss fight.
    const boss = G.enemies?.list?.some((e) => e.boss && !e.dead);
    const flying = !p.dead && !p.landed && !p.maneuver && !boss;
    let target = 0, inside = null;
    if (flying) {
      for (const c of this.list) {
        const l = this.liftAt(c, p.pos.x, p.pos.y, p.pos.z);
        if (l > target) { target = l; inside = c; }
      }
    }
    this.lift += (target - this.lift) * (1 - Math.exp(-dt * 3 / THERMAL.ease));
    if (flying && this.lift > 0.01) p.pos.y += this.lift * dt;
    // The swirl: while it lifts you, it also turns you slowly round with the devil's spin and rocks the wings a little,
    // both eased in and out with the lift, so it never takes the stick from you.
    const k = flying ? Math.min(1, this.lift / THERMAL.rise) : 0;
    const sway = THERMAL.sway * k * Math.sin(T * 1.7);
    if (k > 0.002) {
      p.quat.premultiply(_q.setFromAxisAngle(_Y, THERMAL.spin * k * dt));
      p.quat.multiply(_q.setFromAxisAngle(_Z, sway - this.sway)).normalize();
      p.updateAxes();
      this.spun += THERMAL.spin * k * dt;
    }
    this.sway = sway;
    for (const c of this.list) {
      if (c === inside && target >= THERMAL.minLift) c.ride += dt; else c.ride = 0;
      if (!c.scored && c.ride >= THERMAL.ride) {
        c.scored = true;
        G.score += THERMAL.score;
        G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${THERMAL.score} Riding the thermal!`);
        G.fx.emit(p.pos, 14, { colors: LOOKS[this.kind].motes, speed: 8, up: 10, life: 1.2, size: 4, drag: 1, rng: this.rng });
        if (!this.tip) { this.tip = true; G.ui.notify(LOOKS[this.kind].tip, 'info', 4, 1); }
      }
      this.animate(c, dt, T);
    }
  }

  // Keep it all moving: the motes spiral up and wrap round, the column leans and sways, the ribbons turn and breathe,
  // the dust devil spins, the hawks circle, banked, gliding with now and then a few wingbeats.
  animate(c, dt, T) {
    const H = THERMAL.height, m = c.motes, pos = c.points.geometry.attributes.position, col = c.points.geometry.attributes.pcolor;
    const sy = 0.25 + 0.75 * c.size, sx = (0.12 + 0.88 * c.size) * (1 + 0.35 * c.fade); // grows; spreads thin as it fades
    const Rad = THERMAL.radius * sx, Hc = H * sy, vis = c.vis;
    const { x: lx, z: lz } = this.lean(c, T); // where the top of the column has drifted to
    for (let i = 0; i < c.n; i++) {
      m.h[i] += (m.up[i] / H) * dt;
      if (m.h[i] > 1) m.h[i] -= 1;
      const h = m.h[i];
      m.a[i] += m.w[i] * (1.6 - h) * dt * 2;
      const r = Rad * (0.25 + 0.95 * h) * m.rj[i] * (1 + 0.08 * Math.sin(T * 1.3 + i));
      pos.setXYZ(i, Math.cos(m.a[i]) * r + lx * h * h * sy, h * Hc, Math.sin(m.a[i]) * r + lz * h * h * sy);
      col.setW(i, vis * m.base[i] * Math.min(1, h / 0.06) * Math.min(1, (1 - h) / 0.12)); // in from the ground, out near the top (some reach the hawks)
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    c.veil.opacity = vis;
    for (const [k, v] of c.veils.entries()) {
      v.mesh.rotation.y += v.spin * dt;
      v.mesh.rotation.x = (lz / H) * 0.9 + 0.015 * Math.sin(T * 0.4 + k);
      v.mesh.rotation.z = -(lx / H) * 0.9;
      v.mesh.scale.set(sx * (1 + 0.05 * Math.sin(T * 0.7 + k * 2)), sy, sx * (1 + 0.05 * Math.cos(T * 0.6 + k)));
    }
    c.devil.rotation.y += dt * (1.6 + 1.4 * (1 - c.size)); // a young devil spins fast and tight
    const ds = 0.3 + 0.7 * c.size;
    c.devil.scale.set(ds * (1 + 0.12 * Math.sin(T * 1.9 + c.t0)), ds * (1 + 0.15 * Math.sin(T * 1.3 + c.t0)), ds * (1 + 0.12 * Math.cos(T * 1.7 + c.t0)));
    for (const h of c.hawks) {
      // They glide in from far off once it has grown, and drift off high as it fades.
      const here = Math.max(0, Math.min(1, (c.size - 0.6) / 0.4)) * (1 - c.fade), away = 1 - here;
      h.group.visible = here > 0.02;
      if (!h.group.visible) continue;
      h.a += h.w * dt * (1 - 0.6 * away);
      const y = h.y * sy + 4 * Math.sin(T * 0.3 + h.t0) + away * 140;
      const k = (Math.min(y, Hc) / H) ** 2, r = h.r * (1 + 4 * away);
      h.group.position.set(Math.cos(h.a) * r + lx * k, y, Math.sin(h.a) * r + lz * k);
      h.group.rotation.set(0, Math.PI - h.a, 0, 'YXZ'); // nose along the circle's tangent
      h.group.rotateZ(-0.35); // banked into the turn (local +x points at the column's middle, so that wing dips)
      const beat = ((T + h.t0) % h.flap) < 1.2; // mostly gliding, now and then a few wingbeats
      const flex = beat ? 0.5 * Math.sin(T * 11) : 0.06 * Math.sin(T * 1.5 + h.t0) + 0.08;
      for (const w of h.wings) {
        w.pivot.rotation.z = w.s * flex;
        w.tipP.rotation.z = w.s * (beat ? 0.3 * Math.sin(T * 11 - 0.6) : 0.12);
      }
    }
  }
}
