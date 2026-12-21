// Switch gates: now and then, out ahead in a land with ground, a huge stone bastion stands with a giant sealed gate
// in its face. Somewhere on the rock (high on a side, up on the top among the boulders, or tucked under a ledge on
// the front) a small carved switch with a dim gem waits; its gem breathes the same teal as the runes on the doors and
// now and then it glints, but there's no light column (David, Nov 24) and nothing points at it. Shoot the switch and
// the whole bastion wakes up: the ground shakes, dust pours off the lintel, both pairs of doors grind open, and the
// crystals inside light up one by one along a short secret path through the rock with three rune rings to thread.
// Fly in one end and out the other for "Secret path!", plus one hangar coin if you threaded every ring. The rock is
// solid (a bump costs a little hull and shoves you clear) and so are the doors while they're shut.
//
// This is a find in the world, not an earned bonus round like the secret portals (portals.js): nothing earns it, you
// spot it. To keep it from being a coin farm (David, Dec 10) a land gets one gate a while after you arrive, the next
// only minutes later, a gate pays once, and a flight's gates pay at most GATE.coins hangar coins.
//
// Rolls its own dice (a small seeded generator), so the world's rolls stay the same.
import * as THREE from 'three';
import { seeded } from './thermals.js';
import { world } from './world.js';

export const GATE = {
  first: [40, 90],        // s in a land before its first gate appears
  every: [150, 240],      // s after a gate goes before the next can appear
  near: 700, far: 1000,   // m ahead
  drop: 1800,             // gone once you're this far away
  slope: 45,              // the most the ground may vary under it (the rock reaches 60 m below the floor)
  W: 190, D: 170, H: 82,  // bastion width, depth (the path's length), height above the gate's floor
  base: 60,               // rock goes this far below the floor, for slopes
  gateW: 40, gateH: 46,   // each gateway
  switchR: 5,             // m: a bullet this close to the switch flips it
  open: 4.2,              // s for the doors to grind open
  ringR: 8,               // the rune rings' radius: they weave side to side and high to low, so threading all three takes flying
  rings: 3,
  dmg: 6, bumpEvery: 1,
  switchScore: 15, ringScore: 10, pathScore: 50,
  coins: 2,               // most hangar coins a flight's gates can pay
  tipNear: 380,           // m: the first sealed gate this close gets a hint
};

const TEAL = '#5cf2d8';
const TIP = 'A sealed stone gate! A hidden switch somewhere on the rock opens it. Look for a small glinting gem and shoot it.';
const _l = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Color();

export class SwitchGates {
  constructor(G) {
    this.G = G;
    this.gate = null;
    this.ok = false;
    this.waitT = 0;
    this.coinsLeft = GATE.coins;
    this.tip = false;
    this.opened = 0;      // gates opened this flight
    this.paths = 0;       // secret paths flown this flight
    this.rng = seeded(0x9a7e5);
    this.R = (a, b) => a + this.rng() * (b - a);
    this.off = typeof window !== 'undefined' && !!window.__smokeNoGates; // the smoke test measures other things undisturbed
  }

  resetRun() { this.coinsLeft = GATE.coins; this.opened = this.paths = 0; this.tip = false; }

  // Each land starts afresh: only where there's ground under an open sky (no caves, reef, space or tiny planets).
  configure(z) {
    this.drop();
    const w = z?.world || {};
    this.ok = !!z && !z.noGround && !w.cave && !w.underwater && !w.curve && !w.axisCurve;
    this.waitT = this.R(...GATE.first);
    this.rng = seeded((Math.floor((this.G.time || 0) * 1000) ^ 0x9a7e5) | 0);
  }

  drop() {
    const c = this.gate;
    if (!c) return;
    this.G.scene.remove(c.group);
    c.group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    for (const m of c.mats) { m.map?.dispose(); m.dispose(); }
    this.gate = null;
    this.waitT = this.R(...GATE.every);
  }

  allowed() {
    const G = this.G;
    return this.ok && !this.off && !G.rush?.on && !G.portals?.active && !G.objectives?.current?.lesson && !G.terrain.stale
      && !G.enemies?.list?.some((e) => e.boss && !e.dead);
  }

  // A site ahead: dry ground, not too steep, clear of the land's own castle. The gate faces back toward you.
  place(forceAt) {
    const G = this.G, p = G.player, T = G.terrain, R = this.R;
    const f = p.forward.clone().setY(0);
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    for (let tries = 0; tries < (forceAt ? 1 : 10); tries++) {
      const d = forceAt ?? R(GATE.near, GATE.far), s = forceAt ? 0 : R(-0.4, 0.4) * d;
      const x = p.pos.x + f.x * d - f.z * s, z = p.pos.z + f.z * d + f.x * s;
      const yaw = Math.atan2(p.pos.x - x, p.pos.z - z), cs = Math.cos(yaw), sn = Math.sin(yaw);
      const hs = [];
      for (const a of [-1, -0.5, 0, 0.5, 1]) for (const b of [-1, -0.5, 0, 0.5, 1]) {
        const lx = a * GATE.W / 2, lz = b * GATE.D / 2;
        hs.push(T.surfaceHeight(x + lx * cs + lz * sn, z - lx * sn + lz * cs));
      }
      const lo = Math.min(...hs), hi = Math.max(...hs), mid = hs[12], gates = [hs[10], hs[14]]; // middle, each gateway
      if (!forceAt && (Math.min(mid, ...gates) < world.seaLevel + 2 || hi - lo > GATE.slope)) continue;
      const castle = G.zones?.setPieces?.castle;
      if (!forceAt && castle && Math.hypot(castle.pos.x - x, castle.pos.z - z) < 350) continue;
      const keep = Math.random; // three rolls mesh ids from Math.random: our own dice for that too
      Math.random = this.rng;
      try { return this.build(x, Math.max(hi, world.seaLevel + 1) + 1, z, yaw); } finally { Math.random = keep; }
    }
    return null;
  }

  build(x, y, z, yaw) {
    const R = this.R, C = GATE, mats = [], g = new THREE.Group();
    const pal = world.palette || {};
    const mat = (color, o = {}) => {
      const m = o.basic
        ? new THREE.MeshBasicMaterial({ color, transparent: true, opacity: o.opacity ?? 1, side: o.side ?? THREE.FrontSide, depthWrite: false, blending: o.add ? THREE.AdditiveBlending : THREE.NormalBlending })
        : new THREE.MeshLambertMaterial({ color, flatShading: true, emissive: o.emissive || '#000000' });
      mats.push(m); return m;
    };
    const rock = mat(pal.rock || '#827a6e'), rock2 = mat(pal.rock2 || '#5f574f'), moss = mat(pal.forest || '#3b742b');
    const dark = mat(_c.set(pal.rock2 || '#5f574f').multiplyScalar(0.55).getStyle()), bronze = mat('#b8873a');
    const runeM = mat(TEAL, { basic: true, opacity: 0.35, add: true }), glowM = mat('#ffd890', { basic: true, opacity: 0, add: true, side: THREE.DoubleSide });
    const flameM = mat('#ffb040', { basic: true, opacity: 0.9, add: true }), bannerM = mat('#8a2a3a', { side: THREE.DoubleSide });
    const add = (geo, m, px, py, pz, parent = g) => { const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); parent.add(o); return o; };
    // Craggy rock: a subdivided box whose corners are nudged by a hash of their position (so seams stay shut).
    const crag = (sx, sy, sz, k) => {
      const geo = new THREE.BoxGeometry(sx, sy, sz, Math.ceil(sx / 18), Math.ceil(sy / 18), Math.ceil(sz / 18)), P = geo.attributes.position;
      for (let i = 0; i < P.count; i++) {
        const px = P.getX(i), py = P.getY(i), pz = P.getZ(i);
        const h = Math.sin(px * 12.9898 + py * 78.233 + pz * 37.719 + x) * 43758.5453, r = h - Math.floor(h);
        const nx = Math.abs(px) > sx / 2 - 0.1 ? Math.sign(px) : 0, ny = py > sy / 2 - 0.1 ? 1 : 0, nz = Math.abs(pz) > sz / 2 - 0.1 ? Math.sign(pz) : 0;
        P.setXYZ(i, px + nx * (r - 0.3) * k, py + ny * (r - 0.3) * k, pz + nz * (r - 0.3) * k);
      }
      geo.computeVertexNormals();
      return geo;
    };
    const W = C.W, D = C.D, H = C.H, B = C.base, gw = C.gateW, gh = C.gateH, side = (W - gw) / 2;
    const solids = [];
    const box = (x0, x1, y0, y1, z0, z1) => solids.push({ x0, x1, y0, y1, z0, z1 });
    // The bastion: two great flanks of rock and a roof over the path between them.
    for (const sx of [-1, 1]) {
      const cx = sx * (gw / 2 + side / 2);
      add(crag(side, H + B, D, 5), rock, cx, (H - B) / 2, 0);
      box(cx - side / 2, cx + side / 2, -B, H, -D / 2, D / 2);
    }
    add(crag(gw + 2, H - gh, D, 4), rock2, 0, (H + gh) / 2, 0);
    box(-gw / 2, gw / 2, gh, H, -D / 2, D / 2);
    add(new THREE.BoxGeometry(gw, B, D), dark, 0, -B / 2, 0); box(-gw / 2, gw / 2, -B, 0, -D / 2, D / 2); // the path's paving
    for (const fz of [1, -1]) { // a stone terrace before each gateway, so it never stands on stilts or in a bank
      add(new THREE.BoxGeometry(gw + 24, B, 26), rock2, 0, -B / 2 - 0.3, fz * (D / 2 + 13));
      box(-gw / 2 - 12, gw / 2 + 12, -B, -0.3, fz > 0 ? D / 2 : -D / 2 - 26, fz > 0 ? D / 2 + 26 : -D / 2);
    }
    // On top: boulders, spires and tufts of green.
    const tops = [];
    for (let i = 0; i < 16; i++) {
      const tx = R(-W / 2 + 10, W / 2 - 10), tz = R(-D / 2 + 10, D / 2 - 10), s = R(4, 11);
      const b = add(new THREE.DodecahedronGeometry(s, 0), i % 3 ? rock : rock2, tx, H + s * 0.4, tz);
      b.rotation.set(R(0, 3), R(0, 3), 0); tops.push([tx, tz, s]);
    }
    for (let i = 0; i < 5; i++) add(new THREE.ConeGeometry(R(5, 8), R(22, 40), 6), rock2, R(-W / 2 + 15, W / 2 - 15), H + 12, R(-D / 2 + 15, D / 2 - 15));
    for (let i = 0; i < 26; i++) add(new THREE.ConeGeometry(R(1.5, 3), R(3, 7), 5), moss, R(-W / 2 + 4, W / 2 - 4), H + 2, R(-D / 2 + 4, D / 2 - 4));
    // Each gateway (front: +z, back: -z): a carved frame, a keystone, torches, banners and two great doors.
    const gates = [], torches = [], banners = [];
    for (const fz of [1, -1]) {
      const zf = fz * D / 2, gG = new THREE.Group();
      gG.position.z = zf; gG.rotation.y = fz > 0 ? 0 : Math.PI; g.add(gG);
      for (const sx of [-1, 1]) {
        add(new THREE.BoxGeometry(7, gh + 8, 5), rock2, sx * (gw / 2 + 3.5), (gh + 8) / 2, 1.5, gG); // pillars
        for (let k = 0; k < 4; k++) add(new THREE.BoxGeometry(0.6, 5, 0.3), runeM, sx * (gw / 2 + 3.5), 8 + k * 9, 4.2, gG);
        const t = add(new THREE.ConeGeometry(1.4, 4, 6), flameM, sx * (gw / 2 + 9), gh * 0.55 + 2.5, 2.4, gG);
        add(new THREE.CylinderGeometry(0.5, 0.8, 4, 6), bronze, sx * (gw / 2 + 9), gh * 0.55 - 0.5, 2.2, gG);
        torches.push({ mesh: t, ph: R(0, 6) });
        const bn = add(new THREE.PlaneGeometry(7, 18, 1, 4), bannerM, sx * (gw / 2 + 20), gh * 0.75, 0.6, gG);
        banners.push({ mesh: bn, ph: R(0, 6), base: bn.geometry.attributes.position.array.slice() });
      }
      add(new THREE.BoxGeometry(gw + 22, 8, 6), rock2, 0, gh + 4, 1.5, gG); // lintel
      add(new THREE.BoxGeometry(8, 10, 7), bronze, 0, gh + 4, 2, gG); // keystone
      const doors = [];
      for (const sx of [-1, 1]) { // hinged at the outer edge; the leaf reaches to the middle
        const hinge = new THREE.Group(); hinge.position.set(sx * gw / 2, 0, -1); gG.add(hinge);
        add(new THREE.BoxGeometry(gw / 2, gh, 3), dark, -sx * gw / 4, gh / 2, 0, hinge);
        for (const by of [0.2, 0.5, 0.8]) add(new THREE.BoxGeometry(gw / 2 - 1, 1.2, 3.6), bronze, -sx * gw / 4, gh * by, 0, hinge);
        const half = add(new THREE.CircleGeometry(8, 16, sx > 0 ? -Math.PI / 2 : Math.PI / 2, Math.PI), runeM, 0, gh * 0.55, 1.9, hinge);
        half.position.x = -sx * gw / 2; // the emblem's half on this leaf, centred on the seam
        doors.push({ hinge, sx });
      }
      const glow = add(new THREE.PlaneGeometry(gw - 2, gh - 2), glowM, 0, gh / 2, -4, gG); // light spilling out once open
      gates.push({ g: gG, doors, glow, fz });
    }
    // Inside: crystal clusters along the walls (dark until the gate opens) and three rune rings to thread.
    const crystals = [];
    for (let i = 0; i < 14; i++) {
      const sx = i % 2 ? 1 : -1, cz = D / 2 - 10 - (i >> 1) * ((D - 20) / 6), m = mat('#1a2a30', { basic: true, opacity: 0.9 });
      const cl = add(new THREE.OctahedronGeometry(R(1.6, 2.6), 0), m, sx * (gw / 2 - 1.5), R(4, gh - 6), cz);
      cl.scale.y = 2.2; cl.rotation.z = sx * 0.5;
      crystals.push({ mesh: cl, mat: m, at: (D / 2 - cz) / D });
    }
    const ringM = mat(TEAL, { basic: true, opacity: 0, add: true, side: THREE.DoubleSide }), rings = [], first = R(0, 1) < 0.5 ? -1 : 1;
    for (let i = 0; i < C.rings; i++) { // alternate sides and heights: a weave, not a straight line
      const alt = i % 2 ? -first : first, rz = D / 2 - D * (i + 1) / (C.rings + 1);
      const rx = alt * R(gw / 2 - C.ringR - 5, gw / 2 - C.ringR - 2), ry = alt > 0 ? R(C.ringR + 2, C.ringR + 6) : R(gh - C.ringR - 6, gh - C.ringR - 2);
      const m = add(new THREE.TorusGeometry(C.ringR, 0.9, 8, 28), ringM, rx, ry, rz);
      rings.push({ mesh: m, x: rx, y: ry, z: rz });
    }
    // The switch: a carved stone disc with a bronze rim and a dim gem, set somewhere on the rock (never the gate).
    const spot = Math.floor(R(0, 3)), sw = new THREE.Group(), gemM = mat(TEAL, { emissive: '#0a3a34' });
    add(new THREE.CylinderGeometry(3.2, 3.6, 1.2, 10), rock2, 0, 0, 0, sw);
    add(new THREE.TorusGeometry(3.2, 0.4, 6, 14), bronze, 0, 0.6, 0, sw).rotation.x = Math.PI / 2;
    const gem = add(new THREE.OctahedronGeometry(1.3, 0), gemM, 0, 1.3, 0, sw);
    const glintM = mat('#ffffff', { basic: true, opacity: 0, add: true, side: THREE.DoubleSide });
    const glint = add(new THREE.PlaneGeometry(6, 0.5), glintM, 0, 1.6, 0, sw);
    const glint2 = add(new THREE.PlaneGeometry(0.5, 6), glintM, 0, 1.6, 0, sw);
    if (spot === 0) { const sx = R(0, 1) < 0.5 ? -1 : 1; sw.position.set(sx * (W / 2 + 4), R(H * 0.55, H * 0.8), R(-D / 4, D / 3)); sw.rotation.z = -sx * Math.PI / 2; }
    else if (spot === 1) { const [tx, tz] = tops[0]; sw.position.set(THREE.MathUtils.clamp(tx + 14, -W / 2 + 6, W / 2 - 6), H + 2.5, THREE.MathUtils.clamp(tz, -D / 2 + 6, D / 2 - 6)); }
    else { const sx = R(0, 1) < 0.5 ? -1 : 1; sw.position.set(sx * R(gw / 2 + 32, W / 2 - 12), R(H * 0.6, H - 10), D / 2 + 4); sw.rotation.x = Math.PI / 2; add(new THREE.BoxGeometry(14, 2, 9), rock2, sw.position.x, sw.position.y + 6, D / 2 + 4); }
    g.add(sw);
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    this.G.scene.add(g);
    g.updateMatrixWorld(true);
    const c = this.gate = {
      group: g, mats, solids, gates, torches, banners, crystals, rings, ringM, runeM, gem, gemM, glint, glint2, glintM, sw, spot,
      pos: g.position, yaw, state: 'sealed', t: 0, lit: 0, prev: null, run: null, paid: false, ringsPaid: new Set(), bumpT: 0, glintT: this.R(2, 4),
      switchPos: sw.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 1.3, 0).applyQuaternion(sw.getWorldQuaternion(new THREE.Quaternion()))),
    };
    return c;
  }

  // World → the bastion's own frame (the front gate on +z, the floor at y = 0).
  local(c, v, out) {
    const dx = v.x - c.pos.x, dz = v.z - c.pos.z, cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
    return out.set(dx * cs - dz * sn, v.y - c.pos.y, dx * sn + dz * cs);
  }

  update(dt) {
    const G = this.G, p = G.player;
    let c = this.gate;
    if (c && Math.hypot(c.pos.x - p.pos.x, c.pos.z - p.pos.z) > GATE.drop) { this.drop(); c = null; }
    if (!c) {
      if (this.allowed() && (this.waitT -= dt) <= 0) { if (!this.place()) this.waitT = 1; }
      return;
    }
    this.animate(c, dt, G.time);
    if (c.state === 'sealed') this.shots(c, dt);
    c.bumpT = Math.max(0, c.bumpT - dt);
    if (p.dead) { c.prev = null; return; }
    const L = this.local(c, p.pos, _l);
    if (c.state === 'sealed' && !this.tip && Math.hypot(L.x, L.z - GATE.D / 2) < GATE.tipNear) { this.tip = true; G.ui.notify(TIP, 'info', 5, 1); }
    if (c.state === 'open') this.path(c, L);
    c.prev = c.prev ? c.prev.copy(L) : L.clone();
    this.collide(c, L);
  }

  // Bullets (and missiles) that pass close to the switch flip it.
  shots(c, dt) {
    const p = this.G.player, r2 = GATE.switchR ** 2;
    for (let i = p.bullets.length - 1; i >= 0; i--) {
      const b = p.bullets[i], seg = _a.copy(b.vel).multiplyScalar(-dt), to = _b.subVectors(c.switchPos, b.pos);
      const t = THREE.MathUtils.clamp(to.dot(seg) / Math.max(1e-6, seg.lengthSq()), 0, 1);
      if (to.sub(seg.multiplyScalar(t)).lengthSq() > r2) continue;
      p.removeBullet(i);
      this.flip(c);
      return;
    }
  }

  flip(c) {
    const G = this.G;
    if (c.state !== 'sealed') return;
    c.state = 'opening'; c.t = 0;
    this.opened++;
    G.score += GATE.switchScore;
    G.fx.popText(c.switchPos.clone().setY(c.switchPos.y + 6), `+${GATE.switchScore} Hidden switch!`);
    G.fx.sparkle(c.switchPos, TEAL);
    G.audio?.clank?.(); G.audio?.ding?.(0.75);
    G.audio?.noise?.(GATE.open, { vol: 0.22, freq: 180 }); G.audio?.tone?.(55, GATE.open, { type: 'sawtooth', vol: 0.08, slide: -15 });
    G.shake?.(0.35, GATE.open);
    G.ui.notify('Something heavy is moving... the gate is opening!', 'good', 3, 1);
  }

  // Through the secret path: in one gateway and out the other, threading the rings on the way.
  path(c, L) {
    const G = this.G, p = G.player, P = c.prev, half = GATE.D / 2;
    if (!P) return;
    const inGate = Math.abs(L.x) < GATE.gateW / 2 && L.y > -2 && L.y < GATE.gateH;
    if (inGate && Math.abs(P.z) > half && Math.abs(L.z) <= half) c.run = { from: Math.sign(P.z), rings: new Set() };
    if (!c.run) return;
    for (let i = 0; i < c.rings.length; i++) {
      const r = c.rings[i];
      if (c.run.rings.has(i) || Math.sign(P.z - r.z) === Math.sign(L.z - r.z)) continue;
      if (Math.hypot(L.x - r.x, L.y - r.y) > GATE.ringR) continue;
      c.run.rings.add(i);
      if (!c.ringsPaid.has(i)) { // each ring pays once per gate
        c.ringsPaid.add(i);
        G.score += GATE.ringScore;
        G.fx.popText(p.pos.clone().setY(p.pos.y + 5), `+${GATE.ringScore}`);
      }
      G.fx.emit(p.pos, 18, { colors: [TEAL, '#ffffff'], speed: 14, life: 0.7, size: 3 });
      G.audio?.ping?.(0, 1 + 0.25 * c.run.rings.size);
    }
    if (Math.abs(P.z) <= half && Math.abs(L.z) > half && Math.sign(L.z) === -c.run.from) {
      const all = c.run.rings.size === c.rings.length;
      c.run = null;
      if (c.paid) return;
      c.paid = true; this.paths++;
      G.score += GATE.pathScore;
      const coin = all && this.coinsLeft > 0;
      if (coin) { this.coinsLeft--; G.finds?.earn?.(1); }
      G.fx.popText(p.pos.clone().setY(p.pos.y + 7), `+${GATE.pathScore} Secret path!`);
      G.fx.emit(p.pos, 50, { colors: [TEAL, '#ffd890', '#ffffff'], speed: 26, life: 1.3, size: 4, gravity: -6 });
      G.audio?.success?.();
      G.ui.notify(coin ? `🗝️ Secret path! Every ring threaded: 🪙 +1 hangar coin.` : all ? '🗝️ Secret path! (This flight\'s gate coins are all found.)' : `🗝️ Secret path! Thread all ${c.rings.length} rings next time for a hangar coin.`, 'good', 3.5, 1);
    }
  }

  // Solid rock (and shut doors): push out of anything you're inside, with a small knock at most once a second.
  collide(c, L) {
    const p = this.G.player, r = 2.5 * (p.sizeScale || 1), list = c.solids;
    const shut = c.state !== 'open' ? [[GATE.D / 2 - 4, GATE.D / 2 + 1], [-GATE.D / 2 - 1, -GATE.D / 2 + 4]] : [];
    const doors = shut.map(([z0, z1]) => ({ x0: -GATE.gateW / 2, x1: GATE.gateW / 2, y0: 0, y1: GATE.gateH, z0, z1 }));
    for (const s of list.concat(doors)) {
      if (L.y < s.y0 - r || L.y > s.y1 + r || L.x < s.x0 - r || L.x > s.x1 + r || L.z < s.z0 - r || L.z > s.z1 + r) continue;
      const outs = [[s.x0 - r - L.x, 0, 0], [s.x1 + r - L.x, 0, 0], [0, 0, s.z0 - r - L.z], [0, 0, s.z1 + r - L.z], [0, s.y1 + r - L.y, 0]];
      let best = outs[0];
      for (const o of outs) if (Math.abs(o[0] + o[1] + o[2]) < Math.abs(best[0] + best[1] + best[2])) best = o;
      const [px, py, pz] = best, cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
      p.pos.x += px * cs + pz * sn; p.pos.y += py; p.pos.z += -px * sn + pz * cs;
      L.x += px; L.y += py; L.z += pz;
      this.bump(c);
    }
  }

  bump(c) {
    if (c.bumpT > 0) return;
    c.bumpT = GATE.bumpEvery;
    const G = this.G;
    G.player.damage(GATE.dmg);
    G.fx.emit(G.player.pos, 16, { colors: ['#a89a88', '#ffffff'], speed: 18, life: 0.8, size: 4 });
  }

  animate(c, dt, T) {
    const G = this.G, C = GATE;
    for (const t of c.torches) { const k = 0.8 + 0.25 * Math.sin(T * 13 + t.ph) + 0.15 * Math.sin(T * 29 + t.ph * 2); t.mesh.scale.set(k, k * 1.2, k); }
    for (const b of c.banners) { // a slow ripple down the cloth
      const P = b.mesh.geometry.attributes.position;
      for (let i = 0; i < P.count; i++) P.setZ(i, b.base[i * 3 + 2] + Math.sin(T * 1.8 + b.ph + b.base[i * 3 + 1] * 0.3) * (9 - b.base[i * 3 + 1]) * 0.07);
      P.needsUpdate = true;
    }
    if (c.state === 'sealed') {
      const breath = 0.5 + 0.5 * Math.sin(T * 1.6);
      c.runeM.opacity = 0.2 + 0.25 * breath;
      c.gemM.emissive.setRGB(0.04 + 0.18 * breath, 0.2 + 0.5 * breath, 0.18 + 0.44 * breath);
      c.gem.rotation.y += dt * 0.8;
      // Now and then a glint: a quick little star on the gem, the only thing that gives it away.
      c.glintT -= dt;
      const gl = c.glintT < 0 ? Math.max(0, 1 + c.glintT / 0.35) : 0;
      if (c.glintT < -0.35) c.glintT = this.R(2.5, 5);
      c.glintM.opacity = 0.9 * Math.sin(gl * Math.PI);
      if (gl > 0 && G.camera) { c.glint.lookAt(G.camera.position); c.glint2.lookAt(G.camera.position); }
      return;
    }
    c.glintM.opacity = 0;
    if (c.state === 'opening') {
      c.t += dt;
      const k = Math.min(1, c.t / C.open), e = k * k * (3 - 2 * k);
      for (const gt of c.gates) {
        for (const d of gt.doors) d.hinge.rotation.y = -d.sx * e * 1.6; // swing inward against the walls
        gt.glow.material.opacity = 0.45 * e;
        if (this.rng() < dt * 14) { // dust pouring off the lintel and rolling out at the foot of the doors
          gt.g.localToWorld(_a.set(this.R(-C.gateW / 2, C.gateW / 2), C.gateH + 1, 3));
          G.fx.emit(_a, 3, { colors: ['#c8b8a0', '#8a7e70'], speed: 4, life: 1.6, size: 5, gravity: 14, drag: 1, rng: this.rng });
          gt.g.localToWorld(_a.set(this.R(-C.gateW / 2, C.gateW / 2), 1, 4));
          G.fx.emit(_a, 2, { colors: ['#d8ccb8', '#a89a88'], speed: 7, up: 3, life: 1.2, size: 6, drag: 1.5, rng: this.rng });
        }
      }
      c.runeM.opacity = 0.45 + 0.4 * Math.sin(k * Math.PI);
      c.gemM.emissive.set(TEAL);
      if (k >= 1) { c.state = 'open'; G.audio?.sparkle?.(); }
    }
    // Inside comes alive: the crystals light in a wave down the path, then the rings shine and turn.
    c.lit = Math.min(1.6, c.lit + dt * (c.state === 'open' ? 0.7 : 0.25));
    for (const cr of c.crystals) {
      const on = THREE.MathUtils.clamp((c.lit - cr.at) * 3, 0, 1), tw = 0.85 + 0.15 * Math.sin(T * 3 + cr.at * 20);
      cr.mat.color.setRGB(0.1 + 0.26 * on * tw, 0.16 + 0.79 * on * tw, 0.19 + 0.66 * on * tw);
    }
    c.ringM.opacity = THREE.MathUtils.clamp(c.lit - 0.6, 0, 1) * (0.7 + 0.2 * Math.sin(T * 4));
    c.rings.forEach((r, i) => { r.mesh.rotation.z = T * (i % 2 ? -0.8 : 0.8); });
    for (const gt of c.gates) gt.glow.material.opacity = 0.32 + 0.08 * Math.sin(T * 2.2);
  }
}
