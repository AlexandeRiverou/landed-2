// Landmarks for the two newest lands (David picked them Dec 20).
//
// Haunted Hollow: the Lantern Tree. A huge, friendly old tree stands on a rise ahead, facing you. Its hollow trunk is
// a tunnel big enough to fly through (its "mouth", under two glowing eyes that blink), glowing pumpkin lanterns swing
// from its branches, more grin around its roots, and a band of friendly ghosts circles the crown, bobbing and waving.
// Flying through the hollow is "+30 Through the hollow!" once per tree; buzzing a ghost makes it spin with a giggle,
// "+10 Boo!", up to 3 per tree. The trunk and roots are solid: a bump costs a little hull at most once a second and
// shoves you clear, never a wreck. Ghosts and lanterns are harmless.
//
// Lost Temple: the Temple of Rolling Stones. A stepped stone temple wrapped in swaying vines, with torches on its top
// and a little shrine with a stone face. Every few seconds the face's eyes light up and a great stone ball rolls out of
// the shrine, bumps down the front stairs and along a long stone causeway towards you, then drops into a pit at its
// end. Flying through the shrine is "+30 Through the shrine!" once per temple; slipping past a rolling stone close but
// clean is "+15 Dodged the boulder!" once per roll. The temple, shrine and stones are solid: a bump costs a little
// hull at most once a second and shoves you clear.
import * as THREE from 'three';
import { rand } from './texts.js';

export const LANTERN = {
  near: 550, far: 900,    // a new tree appears this far ahead
  drop: 1500,             // and goes once it's this far behind
  foot: 26, slope: 14,    // footprint radius checked for flat-enough ground, and how much it may rise and fall
  H: 92,                  // trunk height
  R0: 24, R1: 11,         // trunk radius at the foot and at the top
  hole: [18, 42], holeW: 11, // the hollow: from this high to this high above the foot, half this wide
  ghosts: 6, orbit: 58, orbitY: 64, spin: 0.32, // the ghost band round the crown (rad/s)
  boop: 11, boops: 3, boopScore: 10,
  lanterns: 9,
  score: 30,
  dmg: 6, bumpEvery: 1,   // x1.5 enemy damage = 9 hull, at most once a second
};

export const TEMPLE = {
  near: 650, far: 950,
  drop: 1700,
  foot: 62, slope: 26,    // (the first tier is sunk deeper than this, so it never floats)
  tiers: 5, half: 60, step: 9, tierH: 12, // the stepped pyramid: base half-width, inset per tier, tier height
  stairW: 9,              // half the front stairway's width
  shrine: { open: 8, openH: 20, pillar: 6, depth: 9, lintel: 6 }, // the shrine on top: half the opening's width etc.
  causeway: 250,          // how far the stones roll out in front, towards you
  roadSlope: 45,          // how far the causeway's ground may rise or fall from the temple's foot
  ball: 7, balls: 2,      // stone radius, stones in play
  every: [3, 5],          // s between a stone dropping into the pit and the next rolling out
  speed: { stairs: 20, road: 24 }, // m/s
  near_: 12,              // within this of a stone's surface (and not touching it): dodged
  dodgeScore: 15,
  score: 30,
  dmg: 6, bumpEvery: 1,
};

const _local = new THREE.Vector3(), _w = new THREE.Vector3(), _v = new THREE.Vector3();
const WISPS = ['#c8ff8a', '#ffe08a', '#9affd8'];
const DUST = ['#b8a888', '#9a8a6a', '#d0c4a8'];
const LEAVES = ['#4a9a3a', '#6ab84a', '#2f7a2a'];

export class HollowTemple {
  constructor(G) {
    this.G = G;
    this.kind = null;
    this.tree = null; this.treeT = 0; this.treeTip = false;
    this.temple = null; this.templeT = 0; this.templeTip = false; this.stoneTip = false;
    this.treeMats = null; this.templeMats = null; // made with the first of each
  }

  configure(kind) {
    this.kind = kind === 'lanternTree' || kind === 'temple' ? kind : null;
    this.dropTree(); this.treeT = 0;
    this.dropTemple(); this.templeT = 0;
  }

  update(dt) {
    if (this.kind === 'lanternTree') this.updateTree(dt);
    else if (this.kind === 'temple') this.updateTemple(dt);
  }

  // ---- shared helpers ----------------------------------------------------------------------------------------------
  local(o, out) { // the player in a landmark's frame (local +z points back along your path when it was placed)
    const p = this.G.player.pos, dx = p.x - o.pos.x, dz = p.z - o.pos.z, cs = Math.cos(-o.yaw), sn = Math.sin(-o.yaw);
    return out.set(dx * cs + dz * sn, p.y - o.pos.y, -dx * sn + dz * cs);
  }
  world(o, lx, ly, lz, out) {
    const cs = Math.cos(o.yaw), sn = Math.sin(o.yaw);
    return out.set(o.pos.x + lx * cs + lz * sn, o.pos.y + ly, o.pos.z - lx * sn + lz * cs);
  }
  shove(o, px, pz) { // move the player by a local-frame offset
    const p = this.G.player.pos, cs = Math.cos(o.yaw), sn = Math.sin(o.yaw);
    p.x += px * cs + pz * sn; p.z += -px * sn + pz * cs;
  }
  // A spot ahead, dist in [near, far], whose ground (sampled at the given local offsets, +z towards you) stays within
  // slope and above the sea. Returns { x, y: lowest ground, z, yaw } or null.
  site(near, far, offs, slope) {
    const G = this.G, p = G.player, f = p.forward.clone().setY(0);
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    const yaw = Math.atan2(-f.x, -f.z), cs = Math.cos(yaw), sn = Math.sin(yaw);
    for (let tries = 0; tries < 4; tries++) {
      const d = rand(near, far), s = rand(-0.35, 0.35) * d;
      const x = p.pos.x + f.x * d - f.z * s, z = p.pos.z + f.z * d + f.x * s;
      const hs = offs.map(([a, b]) => G.terrain.surfaceHeight(x + a * cs + b * sn, z - a * sn + b * cs));
      const lo = Math.min(...hs), hi = Math.max(...hs);
      if (hi - lo > slope || lo < G.world.seaLevel + 2) continue;
      return { x, y: lo, z, yaw };
    }
    return null;
  }
  bump(o, dmg, colors, tip) {
    const G = this.G, p = G.player;
    if (o.bumpT > 0) return;
    o.bumpT = 1;
    p.damage(dmg);
    G.fx.emit(p.pos, 18, { colors, speed: 18, life: 0.8, size: 4 });
    if (tip) G.ui.notify(tip, 'warn', 4, 1);
  }
  score(n, text, colors) {
    const G = this.G, p = G.player;
    G.score += n;
    G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${n} ${text}`);
    G.fx.emit(p.pos, 30, { colors, speed: 16, life: 1.4, size: 3, gravity: -5 });
  }
  drop(o) {
    if (!o) return;
    this.G.scene.remove(o.group);
    for (const geo of o.geos) geo.dispose();
  }

  // ---- Haunted Hollow: the Lantern Tree ----------------------------------------------------------------------------
  dropTree() { this.drop(this.tree); this.tree = null; }

  trunkR(y) { // the trunk's radius at local height y (null above its top)
    const L = LANTERN;
    if (y > L.H + 6) return null;
    return L.R0 + (L.R1 - L.R0) * Math.max(0, Math.min(1, y / L.H));
  }

  placeTree() {
    const f = LANTERN.foot, d = 0.7 * f;
    const s = this.site(LANTERN.near, LANTERN.far, [[0, 0], [f, 0], [-f, 0], [0, f], [0, -f], [d, d], [-d, d], [d, -d], [-d, -d]], LANTERN.slope);
    return s && this.buildTree(s.x, s.y, s.z, s.yaw);
  }

  buildTree(x, y, z, yaw) {
    const L = LANTERN;
    const M = (this.treeMats ||= {
      bark: new THREE.MeshLambertMaterial({ color: '#5a4058', flatShading: true, side: THREE.DoubleSide }),
      bark2: new THREE.MeshLambertMaterial({ color: '#46304a', flatShading: true }),
      inside: new THREE.MeshLambertMaterial({ color: '#2a1a2e', emissive: '#3a2a10', emissiveIntensity: 0.6, side: THREE.BackSide }),
      eye: new THREE.MeshBasicMaterial({ color: '#e8ff7a' }),
      pumpkin: new THREE.MeshLambertMaterial({ color: '#ff8a1f', emissive: '#ff6a00', emissiveIntensity: 0.45, flatShading: true }),
      pumpkin2: new THREE.MeshLambertMaterial({ color: '#f07a1a', emissive: '#ff5a00', emissiveIntensity: 0.45, flatShading: true }),
      carve: new THREE.MeshBasicMaterial({ color: '#fff27a' }),
      stem: new THREE.MeshLambertMaterial({ color: '#4a7a2a', flatShading: true }),
      rope: new THREE.MeshLambertMaterial({ color: '#3a2a20' }),
      ghost: new THREE.MeshLambertMaterial({ color: '#f4f8ff', emissive: '#bcd8ff', emissiveIntensity: 0.55, transparent: true, opacity: 0.88, side: THREE.DoubleSide }),
      ghostFace: new THREE.MeshBasicMaterial({ color: '#2a2440' }),
      cheek: new THREE.MeshBasicMaterial({ color: '#ffb0c8' }),
    });
    const G = this.G, g = new THREE.Group(), geos = [];
    const mesh = (geo, mat, parent = g) => { geos.push(geo); const o = new THREE.Mesh(geo, mat); parent.add(o); return o; };
    const [h0, h1] = L.hole, rAt = (yy) => this.trunkR(yy);
    // The trunk: a solid foot sunk into the ground, the hollow (two side walls with the tunnel between, lit warmly
    // inside), and the upper trunk with a gnarled top.
    mesh(new THREE.CylinderGeometry(rAt(h0), L.R0 + 2, h0 + 10, 14), M.bark).position.y = (h0 - 10) / 2;
    const rm = rAt((h0 + h1) / 2), a = Math.asin(Math.min(0.95, L.holeW / rm)) + 0.04, arc = Math.PI - 2 * a;
    for (const t0 of [a, Math.PI + a]) mesh(new THREE.CylinderGeometry(rAt(h1), rAt(h0), h1 - h0, 10, 1, true, t0, arc), M.bark).position.y = (h0 + h1) / 2;
    for (const t0 of [a, Math.PI + a]) mesh(new THREE.CylinderGeometry(rAt(h1) - 3, rAt(h0) - 3, h1 - h0, 10, 1, true, t0, arc), M.inside).position.y = (h0 + h1) / 2;
    const floor = mesh(new THREE.BoxGeometry(L.holeW * 2, 0.6, rm * 2), M.inside); floor.position.y = h0 + 0.2; floor.material = M.bark2;
    mesh(new THREE.CylinderGeometry(L.R1, rAt(h1), L.H - h1, 14), M.bark).position.y = (h1 + L.H) / 2;
    const knob = mesh(new THREE.DodecahedronGeometry(L.R1 + 3, 0), M.bark2); knob.position.y = L.H + 2; knob.scale.set(1, 0.7, 1);
    // Bark ridges up the trunk and big roots round the foot.
    for (let k = 0; k < 10; k++) {
      const t = (k + 0.5) / 10 * Math.PI * 2;
      if (Math.abs(Math.sin(t)) < 0.5 && k % 2 === 0) continue; // keep the mouth's edges clean
      const ridge = mesh(new THREE.BoxGeometry(2.2, L.H * 0.9, 2.2), M.bark2);
      const r = (L.R0 + L.R1) / 2 + 0.6;
      ridge.position.set(Math.sin(t) * r, L.H * 0.45, Math.cos(t) * r);
      ridge.rotation.set(-Math.cos(t) * 0.07, 0, Math.sin(t) * 0.07);
    }
    for (let k = 0; k < 7; k++) {
      const t = (k + 0.3) / 7 * Math.PI * 2, root = mesh(new THREE.ConeGeometry(6, 26, 6), M.bark2);
      root.position.set(Math.sin(t) * (L.R0 + 6), 3, Math.cos(t) * (L.R0 + 6));
      root.rotation.set(Math.cos(t) * 1.25, 0, -Math.sin(t) * 1.25);
    }
    // The face: two glowing eyes above the mouth, with heavy brows. They blink.
    const eyes = [];
    for (const sx of [-1, 1]) {
      const yy = h1 + 10, r = rAt(yy);
      const e = mesh(new THREE.SphereGeometry(3.2, 10, 8), M.eye);
      e.position.set(sx * 7, yy, Math.sqrt(r * r - 49) - 0.6);
      e.scale.set(1, 1.3, 0.5);
      eyes.push(e);
      const brow = mesh(new THREE.BoxGeometry(8, 1.8, 3), M.bark2);
      brow.position.set(sx * 7, yy + 5.5, Math.sqrt(r * r - 49) + 0.4);
      brow.rotation.z = -sx * 0.2;
    }
    // Branches reaching out and up, each ending in a twig fork. Lanterns hang from them.
    const hooks = [];
    for (let k = 0; k < 7; k++) {
      const t = (k + 0.5) / 7 * Math.PI * 2 + 0.3, by = L.H * (0.62 + 0.05 * (k % 3)), len = 34 + 8 * (k % 2);
      const pivot = new THREE.Group(); pivot.position.set(0, by, 0); pivot.rotation.y = t; g.add(pivot);
      const arm = mesh(new THREE.CylinderGeometry(1.6, 3.4, len, 6), M.bark, pivot);
      arm.rotation.x = Math.PI / 2 - 0.42; // out along +z, tilted up
      arm.position.set(0, Math.sin(0.42) * len / 2, Math.cos(0.42) * len / 2);
      const tipY = by + Math.sin(0.42) * len, tipR = Math.cos(0.42) * len;
      for (const s of [-1, 1]) {
        const twig = mesh(new THREE.CylinderGeometry(0.6, 1.2, 12, 5), M.bark, pivot);
        twig.position.set(s * 3, Math.sin(0.42) * len + 4, Math.cos(0.42) * len + 2);
        twig.rotation.set(0.5, 0, s * 0.6);
      }
      hooks.push([Math.sin(t) * tipR * 0.8, tipY - 4, Math.cos(t) * tipR * 0.8], [Math.sin(t) * tipR * 0.45, by + Math.sin(0.42) * len * 0.45 - 1, Math.cos(t) * tipR * 0.45]);
    }
    // A pumpkin lantern: three squashed spheres for the ribs, a stem, and a carved face glowing from within.
    const pumpkin = (parent, r, mat) => {
      const pk = new THREE.Group(); parent.add(pk);
      for (const [sx, sz] of [[1, 1], [0.8, 1.15], [1.15, 0.8]]) mesh(new THREE.SphereGeometry(r, 10, 7), mat, pk).scale.set(sx, 0.78, sz);
      mesh(new THREE.CylinderGeometry(r * 0.12, r * 0.18, r * 0.5, 5), M.stem, pk).position.y = r * 0.85;
      for (const sx of [-1, 1]) { const e = mesh(new THREE.ConeGeometry(r * 0.2, r * 0.28, 3), M.carve, pk); e.position.set(sx * r * 0.35, r * 0.18, r * 0.98); e.rotation.x = Math.PI / 2; }
      const smile = mesh(new THREE.BoxGeometry(r * 0.9, r * 0.16, r * 0.1), M.carve, pk); smile.position.set(0, -r * 0.22, r * 0.97);
      return pk;
    };
    const lanterns = [];
    for (let k = 0; k < L.lanterns && k < hooks.length; k++) {
      const [hx, hy, hz] = hooks[(k * 3) % hooks.length]; // spread round the crown, tips and mid-branches
      const swing = new THREE.Group(); swing.position.set(hx, hy, hz); g.add(swing);
      const len = 8 + (k % 3) * 4;
      mesh(new THREE.CylinderGeometry(0.15, 0.15, len, 4), M.rope, swing).position.y = -len / 2;
      const pk = pumpkin(swing, 3.4, k % 2 ? M.pumpkin : M.pumpkin2); pk.position.y = -len - 2.6;
      pk.rotation.y = Math.atan2(hx, hz); // grinning outwards
      lanterns.push({ swing, phase: rand(0, 6), rate: rand(0.9, 1.4), amp: rand(0.12, 0.22) });
    }
    const patch = [];
    for (let k = 0; k < 9; k++) { // a pumpkin patch round the roots, every one grinning outwards
      const t = (k + 0.5) / 9 * Math.PI * 2 + 0.2;
      if (Math.abs(Math.sin(t)) < 0.35) continue; // not in the way of the mouth
      const r = rand(5, 8), pk = pumpkin(g, r, k % 2 ? M.pumpkin : M.pumpkin2), d = L.R0 + 16 + rand(0, 10);
      pk.position.set(Math.sin(t) * d, r * 0.6, Math.cos(t) * d);
      pk.rotation.y = t;
      patch.push(pk);
    }
    // Friendly ghosts: a round head and a tapering, wavy tail, little arms, dot eyes, an "o" mouth and rosy cheeks.
    const ghosts = [];
    for (let k = 0; k < L.ghosts; k++) {
      const gh = new THREE.Group(); g.add(gh);
      const body = new THREE.Group(); gh.add(body);
      mesh(new THREE.SphereGeometry(5, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.ghost, body);
      const tail = new THREE.Group(); body.add(tail);
      mesh(new THREE.CylinderGeometry(5, 1.2, 10, 14, 1, true), M.ghost, tail).position.y = -5;
      for (const sx of [-1, 1]) {
        const arm = mesh(new THREE.SphereGeometry(1.5, 8, 6), M.ghost, body);
        arm.position.set(sx * 5.4, -1.5, 0.5); arm.scale.set(1, 1.6, 1);
        const eye = mesh(new THREE.SphereGeometry(0.7, 6, 5), M.ghostFace, body); eye.position.set(sx * 1.8, 1.6, 4.5);
        const ch = mesh(new THREE.SphereGeometry(0.7, 6, 5), M.cheek, body); ch.position.set(sx * 3, 0.2, 4); ch.scale.set(1, 0.6, 0.4);
      }
      const mouth = mesh(new THREE.TorusGeometry(0.7, 0.3, 5, 10), M.ghostFace, body); mouth.position.set(0, -0.6, 4.8);
      ghosts.push({ group: gh, body, tail, arms: body.children.filter((c) => c.geometry?.type === 'SphereGeometry' && c.material === M.ghost && c.position.y < 0), a: (k / L.ghosts) * Math.PI * 2, phase: rand(0, 6), spinT: 0, boopT: 0 });
    }
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    G.scene.add(g);
    this.tree = { group: g, geos, pos: g.position, yaw, eyes, lanterns, patch, ghosts, blinkT: rand(2, 5), threaded: false, boops: 0, bumpT: 0, prevZ: null, wispAcc: 0 };
    return this.tree;
  }

  ghostPos(tr, gh, out) { // a ghost's place in the tree's frame
    const L = LANTERN, r = L.orbit + 6 * Math.sin(gh.a * 2 + gh.phase);
    return out.set(Math.sin(gh.a) * r, L.orbitY + 7 * Math.sin(this.G.time * 1.3 + gh.phase), Math.cos(gh.a) * r);
  }

  updateTree(dt) {
    const G = this.G, p = G.player, L = LANTERN;
    if (this.tree && Math.hypot(this.tree.pos.x - p.pos.x, this.tree.pos.z - p.pos.z) > L.drop) this.dropTree();
    if (!this.tree && !G.terrain.stale && (this.treeT -= dt) <= 0) { this.treeT = 0.5; this.placeTree(); }
    const tr = this.tree;
    if (!tr) return;
    const t = G.time;
    tr.bumpT = Math.max(0, tr.bumpT - dt);
    // Lanterns swing, the patch glows and breathes, the eyes blink, the ghosts circle and wave.
    for (const ln of tr.lanterns) { ln.swing.rotation.z = ln.amp * Math.sin(t * ln.rate + ln.phase); ln.swing.rotation.x = ln.amp * 0.5 * Math.sin(t * ln.rate * 0.7 + ln.phase * 2); }
    const glow = 0.4 + 0.12 * Math.sin(t * 7.1) + 0.08 * Math.sin(t * 12.7);
    this.treeMats.pumpkin.emissiveIntensity = glow;
    this.treeMats.pumpkin2.emissiveIntensity = 0.4 + 0.12 * Math.sin(t * 6.3 + 1) + 0.08 * Math.sin(t * 11.1);
    tr.patch.forEach((pk, k) => { const s = 1 + 0.03 * Math.sin(t * 1.6 + k); pk.scale.set(s, 1 / s, s); });
    tr.blinkT -= dt;
    const shut = tr.blinkT < 0.16 && tr.blinkT > 0;
    for (const e of tr.eyes) e.scale.y = shut ? 0.15 : 1.3;
    if (tr.blinkT <= 0) tr.blinkT = rand(2.5, 6);
    for (const gh of tr.ghosts) {
      gh.a += L.spin * dt;
      gh.boopT = Math.max(0, gh.boopT - dt);
      this.ghostPos(tr, gh, _v);
      gh.group.position.copy(_v);
      gh.group.rotation.y = gh.a + Math.PI / 2; // face along the orbit
      gh.spinT = Math.max(0, gh.spinT - dt);
      gh.body.rotation.y = gh.spinT > 0 ? (1 - gh.spinT / 0.9) * Math.PI * 2 : 0;
      gh.body.position.y = gh.spinT > 0 ? Math.sin((1 - gh.spinT / 0.9) * Math.PI) * 6 : 0;
      gh.tail.rotation.x = 0.25 * Math.sin(t * 3 + gh.phase);
      gh.tail.rotation.z = 0.15 * Math.sin(t * 2.3 + gh.phase);
      gh.arms.forEach((arm, k) => { arm.position.y = -1.5 + (k === 0 ? 1.6 * Math.max(0, Math.sin(t * 5 + gh.phase)) : 0); }); // one hand waves
    }
    // Wisps drift up out of the hollow (only when you're near enough to see them).
    if ((tr.wispAcc += dt) > 0.3 && p.pos.distanceToSquared(tr.pos) < 700 * 700) {
      tr.wispAcc = 0;
      this.world(tr, rand(-6, 6), rand(L.hole[0] + 2, L.hole[1] - 4), rand(-10, 10), _w);
      G.fx.emit(_w, 2, { colors: WISPS, speed: 3, up: 6, life: 2.4, size: 1.6, gravity: -3, drag: 0.8 });
    }
    if (p.dead) { tr.prevZ = null; return; }
    const Lp = this.local(tr, _local), r = 2.5 * (p.sizeScale || 1);
    // Ghost boops: harmless; a ghost you buzz spins and giggles.
    for (const gh of tr.ghosts) {
      if (gh.boopT > 0) continue;
      this.ghostPos(tr, gh, _v);
      if (_v.distanceTo(Lp) < L.boop + r) {
        gh.boopT = 3; gh.spinT = 0.9;
        if (tr.boops < L.boops) { tr.boops++; this.score(L.boopScore, 'Boo!', ['#f4f8ff', '#bcd8ff', '#ffb0c8']); }
      }
    }
    // The hollow: crossing the trunk's middle plane inside the tunnel.
    const [h0, h1] = L.hole, inHole = Lp.y > h0 + r && Lp.y < h1 - r && Math.abs(Lp.x) < L.holeW - r;
    if (!tr.threaded && tr.prevZ !== null && !p.landed && Math.sign(tr.prevZ) !== Math.sign(Lp.z) && inHole) {
      tr.threaded = true;
      this.score(L.score, 'Through the hollow!', ['#ff8a1f', '#fff27a', '#e8ff7a', '#f4f8ff']);
    }
    tr.prevZ = Lp.z;
    // The trunk is solid outside the tunnel.
    const R = this.trunkR(Lp.y), d = Math.hypot(Lp.x, Lp.z);
    if (R === null || Lp.y < -8 || d >= R + r || inHole) return;
    const hw = Math.sqrt(Math.max(0, R * R - L.holeW * L.holeW));
    if (Lp.y > h0 && Lp.y < h1 && Math.abs(Lp.z) < hw && Math.abs(Lp.x) < R) {
      this.shove(tr, Math.sign(Lp.x) * (L.holeW - r) - Lp.x, 0); // scraped a wall of the tunnel: back to the middle
    } else if (Lp.y > h0 - r && Lp.y <= h0 + r && Math.abs(Lp.x) < L.holeW) {
      this.G.player.pos.y += h0 + r - Lp.y; // the floor of the hollow
    } else {
      const k = d > 1e-3 ? (R + r - d) / d : 0;
      this.shove(tr, Lp.x * k, d > 1e-3 ? Lp.z * k : R + r);
    }
    this.bump(tr, L.dmg, ['#5a4058', '#ff8a1f', '#f4f8ff'], this.treeTip ? null : 'The Lantern Tree is solid! Fly through its hollow trunk for points.');
    this.treeTip = true;
  }

  // ---- Lost Temple: the Temple of Rolling Stones -------------------------------------------------------------------
  dropTemple() { this.drop(this.temple); this.temple = null; }

  get topY() { return TEMPLE.tiers * TEMPLE.tierH; }
  tierHalf(i) { return TEMPLE.half - i * TEMPLE.step; }

  placeTemple() {
    const T = TEMPLE, f = T.foot, offs = [[0, 0], [f, 0], [-f, 0], [0, f], [0, -f], [f, f], [-f, f], [f, -f], [-f, -f]];
    const s = this.site(T.near + T.causeway, T.far + T.causeway, offs, T.slope);
    if (!s) return null;
    // The causeway runs out towards you: its ground mustn't climb a hill or drop into the sea.
    const G = this.G, o = { pos: _v.set(s.x, s.y, s.z), yaw: s.yaw };
    for (let lz = T.half + 40; lz <= T.half + T.causeway + 10; lz += 45) {
      this.world(o, 0, 0, lz, _w);
      const h = G.terrain.surfaceHeight(_w.x, _w.z);
      if (Math.abs(h - s.y) > T.roadSlope || h < G.world.seaLevel + 1) return null;
    }
    return this.buildTemple(s.x, s.y, s.z, s.yaw);
  }

  buildTemple(x, y, z, yaw) {
    const T = TEMPLE, S = T.shrine, top = this.topY;
    const M = (this.templeMats ||= {
      stone: new THREE.MeshLambertMaterial({ color: '#9a9478', flatShading: true }),
      moss: new THREE.MeshLambertMaterial({ color: '#6f8a4e', flatShading: true }),
      dark: new THREE.MeshLambertMaterial({ color: '#4a4636', flatShading: true }),
      vine: new THREE.MeshLambertMaterial({ color: '#3f8a34', flatShading: true }),
      leaf: new THREE.MeshLambertMaterial({ color: '#5ab84a', flatShading: true }),
      ball: new THREE.MeshLambertMaterial({ color: '#8a826a', flatShading: true }),
      eye: new THREE.MeshLambertMaterial({ color: '#2a3a2a', emissive: '#7aff9a', emissiveIntensity: 0 }),
      pit: new THREE.MeshBasicMaterial({ color: '#141008' }),
      flame: new THREE.MeshBasicMaterial({ color: '#ffb43a', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
    });
    const G = this.G, g = new THREE.Group(), geos = [];
    const mesh = (geo, mat, parent = g) => { geos.push(geo); const o = new THREE.Mesh(geo, mat); parent.add(o); return o; };
    // The stepped pyramid (the first tier sunk 30 m so it never floats), with a mossy lip on every tier.
    for (let i = 0; i < T.tiers; i++) {
      const h = this.tierHalf(i), sunk = i === 0 ? 30 : 0;
      mesh(new THREE.BoxGeometry(h * 2, T.tierH + sunk, h * 2), i % 2 ? M.dark : M.stone).position.y = i * T.tierH + (T.tierH - sunk) / 2;
      mesh(new THREE.BoxGeometry(h * 2 + 1, 1.2, h * 2 + 1), M.moss).position.y = (i + 1) * T.tierH - 0.4;
    }
    // The front stairway, step by step from the ground to the top.
    const steps = T.tiers * 4, run = (T.half - this.tierHalf(T.tiers - 1)) / steps;
    for (let k = 0; k < steps; k++) {
      const sy = (k + 1) * (top / steps), sz = this.tierHalf(T.tiers - 1) + (steps - k) * run;
      mesh(new THREE.BoxGeometry(T.stairW * 2, sy, run + 0.2), k % 2 ? M.stone : M.dark).position.set(0, sy / 2, sz - run / 2);
    }
    // The shrine on top: two pillars, a lintel with a carved stone face whose eyes light up, and a stepped cap.
    for (const sx of [-1, 1]) mesh(new THREE.BoxGeometry(S.pillar, S.openH, S.depth), M.stone).position.set(sx * (S.open + S.pillar / 2), top + S.openH / 2, 0);
    mesh(new THREE.BoxGeometry((S.open + S.pillar) * 2, S.lintel, S.depth), M.dark).position.set(0, top + S.openH + S.lintel / 2, 0);
    mesh(new THREE.BoxGeometry((S.open + S.pillar) * 2 - 6, 4, S.depth - 2), M.stone).position.set(0, top + S.openH + S.lintel + 2, 0);
    mesh(new THREE.BoxGeometry(8, 3, S.depth - 4), M.moss).position.set(0, top + S.openH + S.lintel + 5.5, 0);
    const eyes = [];
    for (const sx of [-1, 1]) { const e = mesh(new THREE.BoxGeometry(2.6, 1.6, 0.8), M.eye); e.position.set(sx * 4, top + S.openH + S.lintel / 2 + 0.6, S.depth / 2 + 0.3); eyes.push(e); }
    mesh(new THREE.BoxGeometry(5, 1, 0.8), M.dark).position.set(0, top + S.openH + 1.6, S.depth / 2 + 0.3); // its stern little mouth
    // Torches at the top's corners.
    const flames = [];
    const th = this.tierHalf(T.tiers - 1) - 3;
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      mesh(new THREE.CylinderGeometry(0.8, 1, 7, 6), M.dark).position.set(sx * th, top + 3.5, sz * th);
      mesh(new THREE.CylinderGeometry(1.8, 1, 1.6, 6), M.stone).position.set(sx * th, top + 7.6, sz * th);
      const fl = mesh(new THREE.ConeGeometry(1.5, 4.5, 7), M.flame); fl.position.set(sx * th, top + 10.4, sz * th);
      flames.push(fl);
    }
    // Vines hang from the tiers' edges and sway; each a strand with a few leaves.
    const vines = [];
    for (let i = 1; i <= T.tiers; i++) {
      const h = this.tierHalf(i - 1), y0 = i * T.tierH;
      for (let k = 0; k < 6; k++) {
        const side = k % 4, u = rand(-0.85, 0.85) * h;
        const sx = side === 0 ? u : side === 1 ? h + 0.4 : side === 2 ? u : -h - 0.4, sz = side === 0 ? h + 0.4 : side === 1 ? u : side === 2 ? -h - 0.4 : u;
        if (side === 0 && Math.abs(sx) < T.stairW + 2) continue; // keep the stairway clear
        const v = new THREE.Group(); v.position.set(sx, y0, sz); g.add(v);
        const len = rand(7, T.tierH + 6);
        mesh(new THREE.BoxGeometry(0.5, len, 0.5), M.vine, v).position.y = -len / 2;
        for (let j = 1; j <= 3; j++) { const lf = mesh(new THREE.DodecahedronGeometry(1.1, 0), M.leaf, v); lf.position.set(rand(-0.8, 0.8), -len * j / 3.4, rand(-0.8, 0.8)); }
        vines.push({ g: v, phase: rand(0, 6), side });
      }
    }
    // The causeway: worn slabs along the ground in front, out towards you, with broken columns along it and the pit at
    // its end. Each slab sits on the ground under it.
    const ground = (lz) => { this.world({ pos: g.position, yaw }, 0, 0, lz, _w); return G.terrain.surfaceHeight(_w.x, _w.z) - y; };
    g.position.set(x, y, z); // (needed by ground)
    const road = [];
    for (let lz = T.half + 6; lz <= T.half + T.causeway; lz += 12) {
      const gy = ground(lz);
      road.push([lz, gy]);
      mesh(new THREE.BoxGeometry(22, 3, 11.4), (lz / 12) % 3 < 1 ? M.moss : M.stone).position.set(0, gy - 0.6, lz);
      if (Math.round(lz / 12) % 4 === 0) for (const sx of [-1, 1]) {
        const ch = rand(6, 16);
        mesh(new THREE.CylinderGeometry(1.8, 2.2, ch, 7), M.stone).position.set(sx * 16, gy + ch / 2 - 1, lz);
      }
    }
    const end = T.half + T.causeway + 10, endY = ground(end);
    const pit = mesh(new THREE.CircleGeometry(T.ball + 3, 18), M.pit); pit.rotation.x = -Math.PI / 2; pit.position.set(0, endY + 0.3, end);
    for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2, rs = mesh(new THREE.DodecahedronGeometry(2.2, 0), M.stone); rs.position.set(Math.cos(a) * (T.ball + 4.5), endY + 0.8, end + Math.sin(a) * (T.ball + 4.5)); }
    // The stones, waiting inside the shrine.
    const balls = [];
    for (let k = 0; k < T.balls; k++) {
      const b = mesh(new THREE.DodecahedronGeometry(T.ball, 1), M.ball);
      b.visible = false;
      balls.push({ mesh: b, state: 'wait', t: 1.2 + k * 4.5, s: 0, dodged: false, hit: false });
    }
    g.rotation.y = yaw;
    G.scene.add(g);
    this.temple = { group: g, geos, pos: g.position, yaw, eyes, flames, vines, road, end, endY, balls, threaded: false, bumpT: 0, prevZ: null, glowT: 0 };
    return this.temple;
  }

  // Where a stone is in the temple's frame, s metres along its route: out of the shrine, down the stairs (bumping
  // over the steps), along the causeway, into the pit. Returns false once it's past the end.
  stoneAt(tp, s, out) {
    const T = TEMPLE, R = T.ball, top = this.topY, th = this.tierHalf(T.tiers - 1);
    const a = th + 2, stairs = Math.hypot(T.half + 6 - a, top), roadLen = tp.end - (T.half + 6);
    if (s < a) return out.set(0, top + R, s); // rolling out of the shrine across the top
    s -= a;
    if (s < stairs) { const k = s / stairs; return out.set(0, top * (1 - k) + R + 1.5 * Math.abs(Math.sin(k * T.tiers * 4 * Math.PI)), a + (T.half + 6 - a) * k); }
    s -= stairs;
    if (s > roadLen) return null;
    const lz = T.half + 6 + s, r = tp.road;
    let gy = tp.endY;
    for (let k = 0; k < r.length - 1; k++) if (lz >= r[k][0] && lz <= r[k + 1][0]) { gy = r[k][1] + (r[k + 1][1] - r[k][1]) * (lz - r[k][0]) / (r[k + 1][0] - r[k][0]); break; }
    if (lz > r[r.length - 1][0]) gy = r[r.length - 1][1] + (tp.endY - r[r.length - 1][1]) * (lz - r[r.length - 1][0]) / (tp.end - r[r.length - 1][0]);
    return out.set(0, gy + R + 0.9, lz);
  }

  updateTemple(dt) {
    const G = this.G, p = G.player, T = TEMPLE, S = T.shrine;
    if (this.temple && Math.hypot(this.temple.pos.x - p.pos.x, this.temple.pos.z - p.pos.z) > T.drop) this.dropTemple();
    if (!this.temple && !G.terrain.stale && (this.templeT -= dt) <= 0) { this.templeT = 0.5; this.placeTemple(); }
    const tp = this.temple;
    if (!tp) return;
    const t = G.time, top = this.topY, near = p.pos.distanceToSquared(tp.pos) < 900 * 900;
    tp.bumpT = Math.max(0, tp.bumpT - dt);
    for (const v of tp.vines) { v.g.rotation.x = 0.12 * Math.sin(t * 1.1 + v.phase); v.g.rotation.z = 0.1 * Math.sin(t * 0.8 + v.phase * 1.7); }
    tp.flames.forEach((fl, k) => { const s = 1 + 0.18 * Math.sin(t * 13 + k * 2.1) + 0.1 * Math.sin(t * 21 + k); fl.scale.set(1 / s, s, 1 / s); });
    tp.glowT = Math.max(0, tp.glowT - dt);
    this.templeMats.eye.emissiveIntensity = Math.min(1.2, tp.glowT * 1.2);
    // The stones: wait in the shrine, roll out (the face's eyes light up), bump down the stairs, roll the causeway,
    // drop into the pit.
    const spd = (s) => (s < this.tierHalf(T.tiers - 1) + 2 + Math.hypot(T.half + 6 - this.tierHalf(T.tiers - 1) - 2, top) ? T.speed.stairs : T.speed.road);
    for (const b of tp.balls) {
      if (b.state === 'wait') {
        if ((b.t -= dt) > 0) continue;
        if (tp.balls.some((o) => o !== b && o.state === 'roll' && o.s < 40)) { b.t = 0.5; continue; } // not on top of another
        b.state = 'roll'; b.s = 0; b.dodged = false; b.hit = false; b.mesh.visible = true; tp.glowT = 1.6;
        b.wasStairs = true;
        this.stoneAt(tp, 0, b.mesh.position);
      } else if (b.state === 'roll') {
        const v = spd(b.s);
        b.s += v * dt;
        if (!this.stoneAt(tp, b.s, _v)) {
          b.state = 'sink'; b.t = 0.9;
          if (near) G.fx.emit(this.world(tp, 0, tp.endY + 2, tp.end, _w), 26, { colors: DUST, speed: 12, up: 8, life: 1.2, size: 5, drag: 0.7 });
          continue;
        }
        b.mesh.position.copy(_v);
        b.mesh.rotation.x += (v * dt) / T.ball;
        const onRoad = v === T.speed.road;
        if (onRoad && b.wasStairs) { b.wasStairs = false; if (near) G.fx.emit(this.world(tp, 0, _v.y - T.ball, _v.z, _w), 20, { colors: DUST, speed: 10, up: 6, life: 1, size: 5, drag: 0.7 }); }
      } else if (b.state === 'sink') {
        b.t -= dt;
        b.mesh.position.set(0, tp.endY + T.ball * (b.t / 0.9 * 2 - 1), tp.end);
        b.mesh.rotation.x += dt * 2;
        if (b.t <= 0) { b.state = 'wait'; b.t = rand(...T.every); b.mesh.visible = false; }
      }
    }
    if (p.dead) { tp.prevZ = null; return; }
    const Lp = this.local(tp, _local), r = 2.5 * (p.sizeScale || 1);
    let hit = false;
    // The stones: solid; a close, clean pass is a dodge.
    for (const b of tp.balls) {
      if (b.state !== 'roll') continue;
      const d = b.mesh.position.distanceTo(Lp);
      if (d < T.ball + r) {
        const k = d > 1e-3 ? (T.ball + r - d) / d : 1;
        this.shove(tp, (Lp.x - b.mesh.position.x) * k, (Lp.z - b.mesh.position.z) * k);
        p.pos.y += Math.max(0, (Lp.y - b.mesh.position.y) * k);
        b.hit = true; hit = true;
        if (!this.stoneTip) { this.stoneTip = true; G.ui.notify('Rolling stones! Slip past them close for points.', 'warn', 4, 1); }
      } else if (d < T.ball + T.near_ && !b.hit && !b.dodged) {
        b.dodged = true;
        this.score(T.dodgeScore, 'Dodged the boulder!', DUST);
      }
    }
    // The shrine: crossing its middle plane inside the opening.
    const inOpen = Math.abs(Lp.x) < S.open - r && Lp.y > top + r && Lp.y < top + S.openH - r;
    if (!tp.threaded && tp.prevZ !== null && !p.landed && Math.sign(tp.prevZ) !== Math.sign(Lp.z) && inOpen) {
      tp.threaded = true;
      this.score(T.score, 'Through the shrine!', ['#7aff9a', '#ffd23a', '#9a9478', ...LEAVES]);
    }
    tp.prevZ = Lp.z;
    // The pyramid's tiers and stairway, and the shrine's pillars and lintel.
    const i = Math.floor(Lp.y / T.tierH);
    if (Lp.y < top && Lp.y > -12) {
      const h = this.tierHalf(Math.max(0, i)) + r;
      const stair = Math.abs(Lp.x) < T.stairW + r && Lp.z > 0 && Lp.z < T.half + r && Lp.y < top * (1 - (Lp.z - this.tierHalf(T.tiers - 1)) / (T.half - this.tierHalf(T.tiers - 1)));
      if ((Math.abs(Lp.x) < h && Math.abs(Lp.z) < h) || stair) {
        const up = (Math.max(0, i) + 1) * T.tierH + r - Lp.y, ox = h - Math.abs(Lp.x), oz = h - Math.abs(Lp.z);
        if (up < Math.min(ox, oz) || stair) p.pos.y += Math.max(up, 0.5); // onto the step (or up the stairs)
        else if (ox < oz) this.shove(tp, Math.sign(Lp.x) * ox, 0);
        else this.shove(tp, 0, Math.sign(Lp.z) * oz);
        hit = true;
      }
    } else if (Lp.y >= top && Lp.y < top + S.openH + S.lintel + 6 && Math.abs(Lp.z) < S.depth / 2 + r && Math.abs(Lp.x) < S.open + S.pillar + r && !inOpen) {
      const ax = Math.abs(Lp.x), sx = Math.sign(Lp.x) || 1;
      if (ax < S.open && Lp.y < top + r) p.pos.y += top + r - Lp.y; // skimming the shrine's floor
      else if (ax < S.open) this.shove(tp, 0, (Math.sign(Lp.z) || 1) * (S.depth / 2 + r) - Lp.z); // under the lintel: back out
      else if (ax < S.open + S.pillar / 2 && Lp.y < top + S.openH) this.shove(tp, sx * (S.open - r) - Lp.x, 0); // grazed a pillar's inside
      else this.shove(tp, sx * (S.open + S.pillar + r) - Lp.x, 0);
      hit = true;
    }
    if (hit) this.bump(tp, T.dmg, ['#9a9478', '#6f8a4e', ...DUST], this.templeTip ? null : 'The temple is solid! Fly through the shrine on top for points.');
    if (hit) this.templeTip = true;
  }
}
