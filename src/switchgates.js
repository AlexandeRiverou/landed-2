// Switch gates: a rare find. Some minutes into a land with ground, out ahead, a huge stone bastion rises with a great
// round vault door in a carved facade: two giant stone guardians with glowing staffs stand either side and slowly turn
// their heads to watch you, braziers burn on the terrace, waterfalls pour off the cliff and banners ripple. Somewhere on
// the rock (high on a side, up top among the boulders, or under a ledge on the front) a small carved switch waits. Its
// gem breathes teal and glints now and then, and a faint trail of rune tiles runs across the rock from it to the door:
// follow the trail and you find it. There's no light column (David, Nov 24).
//
// Shoot the switch and the bastion wakes: a pulse of light races down the trail to the door, the carved rings around it
// spin, the guardians' eyes and staffs blaze, the ground shakes, and the door's eight petals spiral open. Inside is a
// lit hall: stone arches, crystal clusters in three colours, stalactites, a glowing water channel, carved murals that
// light up in a wave, drifting motes, and three big rune rings in a gentle weave. Thread every ring
// and a big gold coin by the far door is yours to fly through (one hangar coin). Out the other end is "Secret path!".
// The rock, the guardians and the shut door are solid (a bump costs a little hull and shoves you clear).
//
// It's found, not earned (unlike the secret portals, portals.js), and rare (David, Dec 23): the first one comes several
// minutes into a land, the next many minutes later, a few a flight at most. A gate pays once, and a flight's gates pay at
// most GATE.coins hangar coins (David, Dec 10: never a coin farm).
//
// Rolls its own dice (a small seeded generator), so the world's rolls stay the same.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seeded } from './thermals.js';
import { world } from './world.js';

export const GATE = {
  first: [240, 420],      // s in a land before its first gate can appear
  every: [720, 1080],     // s after a gate goes before the next can appear
  perFlight: 3,           // gates a flight at most
  near: 700, far: 1000,   // m ahead
  drop: 1800,             // gone once you're this far away
  slope: 45,              // the most the ground may vary under it (the rock reaches 60 m below the floor)
  W: 230, D: 190, H: 96,  // bastion width, depth (the hall's length), height above the hall's floor
  base: 60,               // rock goes this far below the floor, for slopes
  gateW: 44, gateH: 48,   // the hall's width and height
  doorR: 21,              // the round door's radius (its middle is gateH / 2 up)
  switchR: 5,             // m: a bullet this close to the switch flips it
  open: 6,                // s from the shot to a fully open door: the pulse runs, the rings spin, the petals open
  pulse: 1.6, spin: 1.6,
  ringR: 11,              // the rune rings' radius: big, in a gentle weave (David, Dec 23: the first ones were too hard)
  ringPad: 3,             // m past the rim still counts as threaded
  rings: 3,
  coinR: 6,               // fly this close to the coin (every ring threaded) to take it
  dmg: 6, bumpEvery: 1,
  switchScore: 15, ringScore: 10, pathScore: 50,
  coins: 2,               // most hangar coins a flight's gates can pay
  tipNear: 380,           // m: the first sealed gate this close gets a hint
};

const TEAL = '#5cf2d8', GOLD = '#ffcf5a';
const CRYSTAL = [TEAL, '#b88aff', '#ffcf6a'];
const TIP = 'A sealed vault door! A trail of runes on the rock leads to a hidden switch. Shoot it.';
const _l = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Color();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const smooth = (k) => { k = THREE.MathUtils.clamp(k, 0, 1); return k * k * (3 - 2 * k); };

// Soft vertical streaks, for falling water and the glowing channel (scrolled along v).
function streaks(rng) {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = 64; cv.height = 128;
  const x = cv.getContext('2d');
  if (!x) return null;
  x.fillStyle = 'rgba(255,255,255,0.35)';
  x.fillRect(0, 0, 64, 128);
  for (let i = 0; i < 40; i++) {
    const px = rng() * 64, len = 20 + rng() * 60, y0 = rng() * 128, a = 0.3 + rng() * 0.6;
    for (const off of [0, -128]) {
      const g = x.createLinearGradient(0, y0 + off, 0, y0 + off + len);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, `rgba(255,255,255,${a})`); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.fillRect(px, y0 + off, 1 + rng() * 3, len);
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export class SwitchGates {
  constructor(G) {
    this.G = G;
    this.gate = null;
    this.ok = false;
    this.waitT = 0;
    this.count = 0;       // gates raised this flight
    this.coinsLeft = GATE.coins;
    this.tip = false;
    this.opened = 0;      // gates opened this flight
    this.paths = 0;       // secret paths flown this flight
    this.rng = seeded(0x9a7e5);
    this.R = (a, b) => a + this.rng() * (b - a);
    this.off = typeof window !== 'undefined' && !!window.__smokeNoGates; // the smoke test measures other things undisturbed
  }

  resetRun() { this.coinsLeft = GATE.coins; this.count = this.opened = this.paths = 0; this.tip = false; }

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
    c.group.traverse((o) => { if (o.isMesh || o.isPoints) o.geometry.dispose(); });
    for (const m of c.mats) { m.map?.dispose(); m.dispose(); }
    this.gate = null;
    this.waitT = this.R(...GATE.every);
  }

  allowed() {
    const G = this.G;
    return this.ok && !this.off && this.count < GATE.perFlight && !G.rush?.on && !G.portals?.active && !G.objectives?.current?.lesson
      && !G.terrain.stale && !G.enemies?.list?.some((e) => e.boss && !e.dead);
  }

  // A site ahead: dry ground under its middle and both doors, not too steep, clear of the land's own castle. The front
  // door faces back toward you.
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
      const lo = Math.min(...hs), hi = Math.max(...hs);
      if (!forceAt && (Math.min(hs[12], hs[10], hs[14]) < world.seaLevel + 2 || hi - lo > GATE.slope)) continue;
      const castle = G.zones?.setPieces?.castle;
      if (!forceAt && castle && Math.hypot(castle.pos.x - x, castle.pos.z - z) < 350) continue;
      const keep = Math.random; // three rolls mesh ids from Math.random: our own dice for that too
      Math.random = this.rng;
      try { this.count++; return this.build(x, Math.max(hi, world.seaLevel + 1) + 1, z, yaw); } finally { Math.random = keep; }
    }
    return null;
  }

  build(x, y, z, yaw) {
    const R = this.R, C = GATE, mats = [], g = new THREE.Group();
    const pal = world.palette || {};
    const mat = (color, o = {}) => {
      const m = o.basic
        ? new THREE.MeshBasicMaterial({ color, transparent: true, opacity: o.opacity ?? 1, side: o.side ?? THREE.FrontSide, depthWrite: false, blending: o.add ? THREE.AdditiveBlending : THREE.NormalBlending, map: o.map || null, vertexColors: !!o.vc })
        : new THREE.MeshLambertMaterial({ color, flatShading: true, emissive: o.emissive || '#000000', side: o.side ?? THREE.FrontSide });
      mats.push(m); return m;
    };
    const rock = mat(pal.rock || '#827a6e'), rock2 = mat(pal.rock2 || '#5f574f'), moss = mat(pal.forest || '#3b742b');
    const hall = mat(_c.set(pal.rock2 || '#5f574f').multiplyScalar(0.42).getStyle(), { emissive: '#0a1a1e', side: THREE.DoubleSide });
    const dark = mat(_c.set(pal.rock2 || '#5f574f').multiplyScalar(0.55).getStyle()), bronze = mat('#b8873a'), iron = mat('#4a4038');
    const flameM = mat('#ffb040', { basic: true, opacity: 0.9, add: true }), bannerM = mat('#8a2a3a', { side: THREE.DoubleSide });
    const eyeM = mat(TEAL, { basic: true, opacity: 0.35, add: true }), glowM = mat('#9ff8ea', { basic: true, opacity: 0, add: true, side: THREE.DoubleSide });
    const add = (geo, m, px, py, pz, parent = g) => { const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); parent.add(o); return o; };
    // Static stone is merged per material at the end (a few draw calls, not hundreds).
    const bins = new Map();
    const statM = (geo, m, mtx) => {
      const gg = (geo.index ? geo.toNonIndexed() : geo).applyMatrix4(mtx);
      if (gg !== geo) geo.dispose();
      for (const k of Object.keys(gg.attributes)) if (!['position', 'normal', 'uv'].includes(k)) gg.deleteAttribute(k);
      if (!bins.has(m)) bins.set(m, []);
      bins.get(m).push(gg);
    };
    const local = (px, py, pz, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => _m.compose(_p.set(px, py, pz), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
    const stat = (geo, m, ...a) => statM(geo, m, local(...a));
    // Craggy rock: a subdivided box whose corners are nudged by a hash of their position (so seams stay shut).
    const crag = (sx, sy, sz, k) => {
      const geo = new THREE.BoxGeometry(sx, sy, sz, Math.ceil(sx / 18), Math.ceil(sy / 18), Math.ceil(sz / 18)), P = geo.attributes.position;
      for (let i = 0; i < P.count; i++) {
        const px = P.getX(i), py = P.getY(i), pz = P.getZ(i);
        const h = Math.sin(px * 12.9898 + py * 78.233 + pz * 37.719 + x) * 43758.5453, r = h - Math.floor(h);
        const nx = Math.abs(px) > sx / 2 - 0.1 ? Math.sign(px) : 0, ny = py > sy / 2 - 0.1 ? 1 : 0, nz = Math.abs(pz) > sz / 2 - 0.1 ? Math.sign(pz) : 0;
        P.setXYZ(i, px + nx * (r - 0.3) * k, py + ny * (r - 0.3) * k, pz + nz * (r - 0.3) * k);
      }
      return geo;
    };
    const W = C.W, D = C.D, H = C.H, B = C.base, gw = C.gateW, gh = C.gateH, half = D / 2, cy = gh / 2, dr = C.doorR, side = (W - gw) / 2;
    const solids = [];
    const box = (x0, x1, y0, y1, z0, z1) => solids.push({ x0, x1, y0, y1, z0, z1 });

    // ---- The bastion: two great flanks of rock, a roof over the hall, paving and a terrace before each door.
    for (const sx of [-1, 1]) {
      const cx = sx * (gw / 2 + side / 2);
      stat(crag(side, H + B, D, 5), rock, cx, (H - B) / 2, 0);
      box(cx - side / 2, cx + side / 2, -B, H, -half, half);
    }
    stat(crag(gw + 2, H - gh, D, 4), rock2, 0, (H + gh) / 2, 0);
    box(-gw / 2, gw / 2, gh, H, -half, half);
    stat(new THREE.BoxGeometry(gw, B, D), dark, 0, -B / 2, 0); box(-gw / 2, gw / 2, -B, 0, -half, half);
    for (const fz of [1, -1]) {
      stat(new THREE.BoxGeometry(130, B, 34), rock2, 0, -B / 2 - 0.3, fz * (half + 17));
      box(-65, 65, -B, -0.3, fz > 0 ? half : -half - 34, fz > 0 ? half + 34 : -half);
      for (let k = 0; k < 3; k++) stat(new THREE.BoxGeometry(130 - k * 14, 1.2, 3), rock, 0, -0.3 - k * 1.2 - 0.6, fz * (half + 34 - k * 3)); // steps
    }
    // On top: boulders, spires and tufts of green.
    const tops = [];
    for (let i = 0; i < 16; i++) {
      const tx = R(-W / 2 + 10, W / 2 - 10), tz = R(-half + 10, half - 10), s = R(4, 11);
      stat(new THREE.DodecahedronGeometry(s, 0), i % 3 ? rock : rock2, tx, H + s * 0.4, tz, R(0, 3), R(0, 3), 0); tops.push([tx, tz]);
    }
    for (let i = 0; i < 6; i++) stat(new THREE.ConeGeometry(R(5, 8), R(22, 44), 6), rock2, R(-W / 2 + 15, W / 2 - 15), H + 14, R(-half + 15, half - 15));
    for (let i = 0; i < 30; i++) stat(new THREE.ConeGeometry(R(1.5, 3), R(3, 7), 5), moss, R(-W / 2 + 4, W / 2 - 4), H + 2, R(-half + 4, half - 4));

    // ---- Each doorway (front: +z, back: -z): a carved facade with a round door of eight petals, rings that spin,
    // braziers, banners and two stone guardians. The front also gets two waterfalls.
    const gates = [], torches = [], banners = [], heads = [], falls = [];
    const petalM = mat('#5a4a3a'), seamM = mat(TEAL, { basic: true, opacity: 0.3, add: true });
    for (const fz of [1, -1]) {
      const gG = new THREE.Group();
      gG.position.z = fz * half; gG.rotation.y = fz > 0 ? 0 : Math.PI; g.add(gG);
      gG.updateMatrix();
      const toG = gG.matrix; // doorway frame → bastion frame, for the merged stone
      const gs = (geo, m, ...a) => statM(geo, m, local(...a).premultiply(toG)); // static stone in the doorway's frame
      // The facade: a carved slab with a round hole, a cornice and a frame of stone wedges.
      const sh = new THREE.Shape();
      sh.moveTo(-48, -2); sh.lineTo(48, -2); sh.lineTo(48, 84); sh.lineTo(-48, 84); sh.lineTo(-48, -2);
      const hole = new THREE.Path(); hole.absarc(0, cy, dr + 0.4, 0, Math.PI * 2, true); sh.holes.push(hole);
      gs(new THREE.ExtrudeGeometry(sh, { depth: 6, bevelEnabled: false, curveSegments: 28 }), rock2, 0, 0, 0);
      gs(new THREE.BoxGeometry(108, 6, 10), rock, 0, 86, 3);
      gs(new THREE.BoxGeometry(100, 3, 8), rock2, 0, 81, 5);
      for (let k = 0; k < 14; k++) { // pilasters' carved ribs
        const px = (k < 7 ? -1 : 1) * (40 + (k % 7) * 0.9);
        if (k % 7 === 0) gs(new THREE.BoxGeometry(5, 80, 2), rock, px, 40, 7);
      }
      for (let k = 0; k < 12; k++) { // wedge stones around the door
        const a = (k / 12) * Math.PI * 2;
        gs(new THREE.BoxGeometry(5, 7, 3), rock, Math.cos(a) * (dr + 11.5), cy + Math.sin(a) * (dr + 11.5), 7, 0, 0, a + Math.PI / 2);
      }
      gs(new THREE.TorusGeometry(dr + 1.8, 1.4, 6, 32), rock, 0, cy, 6.3);
      // Two carved rings that spin when the door wakes: bronze ticks on one, runes on the other.
      const ringA = new THREE.Group(), ringB = new THREE.Group();
      ringA.position.set(0, cy, 6.6); ringB.position.set(0, cy, 6.4); gG.add(ringA, ringB);
      add(new THREE.TorusGeometry(dr + 5, 1.1, 6, 36), bronze, 0, 0, 0, ringA);
      for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2, t = add(new THREE.BoxGeometry(1.2, 3, 1.4), bronze, Math.cos(a) * (dr + 5), Math.sin(a) * (dr + 5), 0.6, ringA); t.rotation.z = a; }
      add(new THREE.TorusGeometry(dr + 8.3, 1.5, 6, 40), rock2, 0, 0, 0, ringB);
      const runes = [];
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2 + 0.26, rn = add(new THREE.BoxGeometry(1.6, 2.6, 0.4), seamM, Math.cos(a) * (dr + 8.3), Math.sin(a) * (dr + 8.3), 1.4, ringB);
        rn.rotation.z = a; runes.push(rn);
      }
      // The door: eight petals that spiral back into the rock, with glowing seams, and the light inside behind them.
      const petals = [];
      for (let k = 0; k < 8; k++) {
        const a0 = (k / 8) * Math.PI * 2, a1 = ((k + 1) / 8) * Math.PI * 2, ps = new THREE.Shape();
        ps.moveTo(0, 0);
        for (let j = 0; j <= 6; j++) { const a = a0 + (a1 - a0) * (j / 6); ps.lineTo(Math.cos(a) * (dr + 1.2), Math.sin(a) * (dr + 1.2)); }
        ps.lineTo(0, 0);
        const pg = new THREE.Group(); pg.position.set(0, cy, 1.5); gG.add(pg);
        add(new THREE.ExtrudeGeometry(ps, { depth: 3, bevelEnabled: false }), petalM, 0, 0, 0, pg);
        const mid = (a0 + a1) / 2, seam = add(new THREE.BoxGeometry(0.5, dr - 3, 0.3), seamM, Math.cos(a0) * dr / 2, Math.sin(a0) * dr / 2, 3.2, pg);
        seam.rotation.z = a0 - Math.PI / 2;
        add(new THREE.BoxGeometry(dr * 0.5, 1, 0.6), bronze, Math.cos(mid) * dr * 0.6, Math.sin(mid) * dr * 0.6, 3.1, pg).rotation.z = mid + Math.PI / 2;
        petals.push({ g: pg, dir: new THREE.Vector2(Math.cos(mid), Math.sin(mid)) });
      }
      const eye = add(new THREE.CircleGeometry(3, 20), mat(TEAL, { basic: true, opacity: 0.3, add: true }), 0, cy, 4.7, gG);
      const glow = add(new THREE.CircleGeometry(dr, 32), glowM, 0, cy, -3, gG);
      // Braziers on the terrace.
      for (const sx of [-1, 1]) {
        gs(new THREE.CylinderGeometry(0.8, 1.2, 6, 6), iron, sx * (dr + 9), 3, 12);
        gs(new THREE.CylinderGeometry(3, 1.4, 2.2, 8), bronze, sx * (dr + 9), 7, 12);
        for (let k = 0; k < 2; k++) {
          const t = add(new THREE.ConeGeometry(1.6 - k * 0.5, 5 - k, 6), flameM, sx * (dr + 9) + (k ? 0.6 : 0), 10 - k * 0.5, 12, gG);
          torches.push({ mesh: t, ph: R(0, 6) });
        }
      }
      // Banners hanging from the cornice.
      for (const sx of [-1, 1]) {
        const bn = add(new THREE.PlaneGeometry(7, 22, 1, 6), bannerM, sx * 36, 70, 6.4, gG);
        banners.push({ mesh: bn, ph: R(0, 6), base: bn.geometry.attributes.position.array.slice() });
        gs(new THREE.CylinderGeometry(0.3, 0.3, 9, 4), bronze, sx * 36, 81.5, 6.6, 0, 0, Math.PI / 2);
      }
      // The guardians: giant stone figures with glowing eyes and staffs, standing on plinths. Their heads follow you.
      const eyes = [];
      for (const sx of [-1, 1]) {
        const k = 1.4, gx = sx * 52, gz = 15;
        gs(new THREE.BoxGeometry(18, 5, 18), rock2, gx, 2.5, gz);
        gs(new THREE.BoxGeometry(5, 14, 5), rock, gx - 3 * k, 5 + 7 * k, gz, 0, 0, 0, k, k, k);
        gs(new THREE.BoxGeometry(5, 14, 5), rock, gx + 3 * k, 5 + 7 * k, gz, 0, 0, 0, k, k, k);
        gs(new THREE.BoxGeometry(12, 17, 7), rock, gx, 5 + 22 * k, gz, 0, 0, 0, k, k, k);
        gs(new THREE.BoxGeometry(17, 4, 8.5), rock2, gx, 5 + 31.5 * k, gz, 0, 0, 0, k, k, k);
        gs(new THREE.BoxGeometry(4, 16, 4), rock, gx - sx * 10 * k, 5 + 24 * k, gz + 2, 0, 0, sx * 0.08, k, k, k); // the arm by its side
        gs(new THREE.BoxGeometry(4, 13, 4), rock, gx + sx * 9.5 * k, 5 + 27 * k, gz + 3, -0.5, 0, 0, k, k, k);   // the arm with the staff
        gs(new THREE.CylinderGeometry(0.8, 0.8, 70, 6), iron, gx + sx * 9.5 * k, 37, gz + 9);
        const tip = add(new THREE.OctahedronGeometry(2.6, 0), eyeM, gx + sx * 9.5 * k, 74, gz + 9, gG);
        const head = new THREE.Group(); head.position.set(gx, 5 + 37 * k, gz); gG.add(head);
        add(new THREE.BoxGeometry(7 * k, 8 * k, 7 * k), rock, 0, 0, 0, head);
        add(new THREE.BoxGeometry(8 * k, 2 * k, 8 * k), rock2, 0, 4.5 * k, 0, head);
        for (const ex of [-1.5, 1.5]) eyes.push(add(new THREE.BoxGeometry(1.4 * k, 0.8 * k, 0.4), eyeM, ex * k, 0.6 * k, 3.6 * k, head));
        eyes.push(tip);
        heads.push({ g: head, base: fz > 0 ? 0 : Math.PI });
        box(gx - 13, gx + 13, 0, 62, fz > 0 ? half + gz - 9 : -half - gz - 9, fz > 0 ? half + gz + 9 : -half - gz + 9);
      }
      // Waterfalls off the cliff, either side of the facade (front only), with a pool of foam below.
      if (fz > 0) {
        const tex = streaks(this.rng), waterM = mat(_c.set(pal.water || '#2b8bd1').lerp(new THREE.Color('#ffffff'), 0.55).getStyle(), { basic: true, opacity: 0.78, side: THREE.DoubleSide, map: tex });
        if (tex) tex.repeat.set(1, 3);
        for (const sx of [-1, 1]) {
          const fx = sx * R(80, 95);
          add(new THREE.PlaneGeometry(14, H + 2), waterM, fx, H / 2, 1.2, gG);
          gs(new THREE.CylinderGeometry(11, 12, 1.5, 12), rock2, fx, 0.4, 8);
          falls.push({ x: fx });
        }
        falls.mat = waterM;
      }
      gates.push({ g: gG, ringA, ringB, runes, petals, eye, glow, eyes, fz });
    }

    // ---- Inside: a lit hall.
    // Lining: dark stone faces over the hall's walls and ceiling, so it reads as a hall and not sunlit rock.
    for (const sx of [-1, 1]) { const w = add(new THREE.PlaneGeometry(D, gh), hall, sx * (gw / 2 - 0.3), cy, 0); w.rotation.y = -sx * Math.PI / 2; }
    add(new THREE.PlaneGeometry(gw, D), hall, 0, gh - 0.3, 0).rotation.x = Math.PI / 2;
    // The rune rings, in a gentle weave: a little to one side and up, then the other side and down.
    const ringM = mat(TEAL, { basic: true, opacity: 0, add: true, side: THREE.DoubleSide }), rings = [], first = R(0, 1) < 0.5 ? -1 : 1;
    for (let i = 0; i < C.rings; i++) {
      const alt = i % 2 ? -first : first, rz = half - D * (i + 1) / (C.rings + 1);
      const rx = alt * R(2, 5), ry = cy + (alt > 0 ? -1 : 1) * R(3, 6);
      const rg = new THREE.Group(); rg.position.set(rx, ry, rz); g.add(rg);
      add(new THREE.TorusGeometry(C.ringR, 0.9, 8, 28), ringM, 0, 0, 0, rg);
      const inner = add(new THREE.TorusGeometry(C.ringR - 1.8, 0.35, 6, 24), ringM, 0, 0, 0, rg);
      rings.push({ mesh: rg, inner, x: rx, y: ry, z: rz });
    }
    const clear = (zz, r = 11) => rings.every((q) => Math.abs(q.z - zz) > r);
    // Stone arches down the hall (not where a ring hangs). Their pillars are solid.
    for (let zz = half - 16; zz > -half + 12; zz -= 26) {
      if (!clear(zz)) continue;
      for (const sx of [-1, 1]) { stat(new THREE.BoxGeometry(3, gh, 3), rock2, sx * (gw / 2 - 1.5), cy, zz); box(sx > 0 ? gw / 2 - 3 : -gw / 2, sx > 0 ? gw / 2 : -gw / 2 + 3, 0, gh, zz - 1.5, zz + 1.5); }
      stat(new THREE.BoxGeometry(gw, 3, 3.4), rock2, 0, gh - 1.5, zz);
      for (const sx of [-1, 1]) stat(new THREE.BoxGeometry(5, 5, 3.4), rock2, sx * (gw / 2 - 4), gh - 4.5, zz, 0, 0, sx * Math.PI / 4);
    }
    // Stalactites.
    for (let i = 0; i < 22; i++) {
      const zz = R(-half + 8, half - 8), h = R(3, 8);
      if (!clear(zz, 9)) continue;
      stat(new THREE.ConeGeometry(R(0.8, 1.8), h, 5), rock2, R(-gw / 2 + 4, gw / 2 - 4), gh - h / 2, zz, Math.PI, 0, 0);
    }
    // Crystal clusters in three colours, along the foot and the top of both walls. They light up in a wave.
    const crystals = [];
    for (let i = 0; i < 14; i++) {
      const sx = i % 2 ? 1 : -1, zz = half - 10 - (i >> 1) * ((D - 20) / 6), low = (i >> 1) % 2 === 0, col = CRYSTAL[i % 3];
      const m = mat('#1a2a30', { basic: true, opacity: 0.92 }), n = 3 + Math.floor(R(0, 3));
      for (let k = 0; k < n; k++) {
        const cl = add(new THREE.OctahedronGeometry(R(1.2, 2.4), 0), m, sx * (gw / 2 - 1.5 - R(0, 2)), low ? R(1, 4) : gh - R(3, 6), zz + R(-3, 3));
        cl.scale.y = R(1.8, 3); cl.rotation.set(R(-0.4, 0.4), R(0, 3), sx * R(0.3, 0.8) * (low ? 1 : -1));
      }
      crystals.push({ mat: m, col: new THREE.Color(col), at: (half - zz) / D });
    }
    // Carved murals on both walls: rows of rune tiles that light up in a wave once the door opens.
    const glyphs = [], glyphM = mat('#ffffff', { basic: true, opacity: 1, add: true });
    for (const sx of [-1, 1]) for (let zz = half - 6; zz > -half + 6; zz -= 4.5) for (const yy of [14, 18, 30, 34]) {
      if (R(0, 1) < 0.35) continue;
      glyphs.push({ x: sx * (gw / 2 - 0.5), y: yy + R(-1, 1), z: zz + R(-1, 1), w: R(0.6, 2.6), h: R(0.6, 2), at: (half - zz) / D });
    }
    const glyph = new THREE.InstancedMesh(new THREE.BoxGeometry(0.2, 1, 1), glyphM, glyphs.length);
    glyphs.forEach((q, i) => { glyph.setMatrixAt(i, _m.compose(_p.set(q.x, q.y, q.z), _q.identity(), _s.set(1, q.h, q.w))); glyph.setColorAt(i, _c.setRGB(0, 0.05, 0.05)); });
    g.add(glyph);
    // A glowing water channel down the middle of the floor, with bronze edges.
    const chanTex = streaks(this.rng), chanM = mat('#5ad8ff', { basic: true, opacity: 0, add: true, map: chanTex });
    if (chanTex) chanTex.repeat.set(1, 6);
    add(new THREE.PlaneGeometry(6, D - 2), chanM, 0, 0.12, 0).rotation.x = -Math.PI / 2;
    for (const sx of [-1, 1]) stat(new THREE.BoxGeometry(0.8, 0.6, D - 2), bronze, sx * 3.4, 0.3, 0);
    // Drifting motes.
    const nm = 160, mp = new Float32Array(nm * 3), mo = [];
    for (let i = 0; i < nm; i++) { mo.push([R(-gw / 2 + 2, gw / 2 - 2), R(2, gh - 2), R(-half, half), R(0, 6)]); mp.set(mo[i].slice(0, 3), i * 3); }
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.BufferAttribute(mp, 3));
    const moteM = new THREE.PointsMaterial({ color: '#c8fff4', size: 1.1, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    mats.push(moteM);
    const motes = new THREE.Points(mg, moteM); motes.frustumCulled = false; g.add(motes);
    // The treasure: a big gold coin by the far door, for whoever threads every ring.
    const coin = new THREE.Group(), coinAt = new THREE.Vector3(0, cy, -half + 24);
    coin.position.copy(coinAt); coin.visible = false; g.add(coin);
    const goldM = mat(GOLD, { emissive: '#7a5200' }), haloM = mat(GOLD, { basic: true, opacity: 0.6, add: true, side: THREE.DoubleSide });
    add(new THREE.CylinderGeometry(4.2, 4.2, 0.9, 28), goldM, 0, 0, 0, coin).rotation.x = Math.PI / 2;
    add(new THREE.CylinderGeometry(3, 3, 1.2, 28), goldM, 0, 0, 0, coin).rotation.x = Math.PI / 2;
    add(new THREE.TorusGeometry(5.6, 0.3, 6, 32), haloM, 0, 0, 0, coin);

    // ---- The switch: a carved stone disc with a bronze rim and a dim gem, somewhere on the rock (never the door).
    const spot = Math.floor(R(0, 3)), sw = new THREE.Group(), gemM = mat(TEAL, { emissive: '#0a3a34' });
    add(new THREE.CylinderGeometry(3.2, 3.6, 1.2, 10), rock2, 0, 0, 0, sw);
    add(new THREE.TorusGeometry(3.2, 0.4, 6, 14), bronze, 0, 0.6, 0, sw).rotation.x = Math.PI / 2;
    const gem = add(new THREE.OctahedronGeometry(1.3, 0), gemM, 0, 1.3, 0, sw);
    const glintM = mat('#ffffff', { basic: true, opacity: 0, add: true, side: THREE.DoubleSide });
    const glint = add(new THREE.PlaneGeometry(6, 0.5), glintM, 0, 1.6, 0, sw);
    const glint2 = add(new THREE.PlaneGeometry(0.5, 6), glintM, 0, 1.6, 0, sw);
    const sx = R(0, 1) < 0.5 ? -1 : 1, F = half + 0.6, FF = half + 6.6, trail = [];
    if (spot === 0) { // high on a side, toward the front
      const sy = R(H * 0.55, H * 0.8), sz = R(-D / 4, D / 3);
      sw.position.set(sx * (W / 2 + 4), sy, sz); sw.rotation.z = -sx * Math.PI / 2;
      trail.push([sx * (W / 2 + 0.7), sy, sz, 'x'], [sx * (W / 2 + 0.7), sy, F, 'x'], [sx * (W / 2 - 1), sy, F, 'z']);
    } else if (spot === 1) { // up top among the boulders
      const ux = sx * R(75, W / 2 - 10), tz = R(-half + 12, half - 30);
      stat(new THREE.DodecahedronGeometry(6, 0), rock, ux + 7, H + 2, tz - 4, 1, 2, 0); // a boulder half hiding it
      sw.position.set(ux, H + 2.5, tz);
      trail.push([ux, H + 0.7, tz, 'y'], [ux, H + 0.7, half - 0.5, 'y'], [ux, H - 2, F, 'z']);
    } else { // under a ledge on the front
      const fx = sx * R(62, W / 2 - 14), sy = R(H * 0.6, H - 10);
      sw.position.set(fx, sy, half + 4); sw.rotation.x = Math.PI / 2;
      stat(new THREE.BoxGeometry(14, 2, 9), rock2, fx, sy + 6, half + 4);
      trail.push([fx, sy, F, 'z']);
    }
    g.add(sw);
    { // the rest of the trail: down the front face to door height, across to the facade, over it to the outer ring
      const last = trail[trail.length - 1], tx = last[0], s2 = Math.sign(tx || 1);
      trail.push([tx, cy, F, 'z'], [s2 * 49, cy, F, 'z'], [s2 * 47.5, cy, FF, 'z'], [s2 * (dr + 10.5), cy, FF, 'z']);
    }
    const tiles = [];
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1], b = trail[i], len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.max(1, Math.round(len / 2.2));
      for (let k = i === 1 ? 0 : 1; k <= n; k++) {
        const t = k / n;
        tiles.push({ p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], face: b[3] });
      }
    }
    const tileM = mat('#ffffff', { basic: true, opacity: 1, add: true });
    const tileMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.3, 1.3, 0.25), tileM, tiles.length);
    tiles.forEach((q, i) => {
      _e.set(q.face === 'y' ? -Math.PI / 2 : 0, q.face === 'x' ? Math.PI / 2 : 0, Math.PI / 4);
      tileMesh.setMatrixAt(i, _m.compose(_p.set(...q.p), _q.setFromEuler(_e), _s.set(1, 1, 1)));
      tileMesh.setColorAt(i, _c.setRGB(0, 0.1, 0.09));
    });
    g.add(tileMesh);

    // Merge the static stone.
    for (const [m, list] of bins) { const geo = mergeGeometries(list); for (const q of list) q.dispose(); geo.computeVertexNormals(); g.add(new THREE.Mesh(geo, m)); }

    g.position.set(x, y, z);
    g.rotation.y = yaw;
    this.G.scene.add(g);
    g.updateMatrixWorld(true);
    const c = this.gate = {
      group: g, mats, solids, gates, torches, banners, heads, falls, crystals, rings, ringM, glyph, glyphs, chanM, motes, mo, moteM,
      coin, coinAt, tiles, tileMesh, gem, gemM, glint, glint2, glintM, sw, spot,
      pos: g.position, yaw, state: 'sealed', t: 0, lit: 0, prev: null, run: null, paid: false, ringsPaid: new Set(), coinTaken: false, bumpT: 0, glintT: this.R(2, 4),
      switchPos: sw.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 1.3, 0).applyQuaternion(sw.getWorldQuaternion(new THREE.Quaternion()))),
    };
    return c;
  }

  // World → the bastion's own frame (the front door on +z, the floor at y = 0).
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
    const L = this.local(c, p.pos, _l);
    this.animate(c, dt, G.time, L);
    if (c.state === 'sealed') this.shots(c, dt);
    c.bumpT = Math.max(0, c.bumpT - dt);
    if (p.dead) { c.prev = null; return; }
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
    G.audio?.tone?.(440, 1.4, { type: 'sine', vol: 0.06, slide: 440 }); // the pulse racing down the trail
    G.audio?.noise?.(GATE.open - GATE.pulse, { vol: 0.22, freq: 180, delay: GATE.pulse });
    G.audio?.tone?.(55, GATE.open - GATE.pulse, { type: 'sawtooth', vol: 0.08, slide: -15, delay: GATE.pulse });
    G.ui.notify('The runes are waking... the vault door is opening!', 'good', 3, 1);
  }

  // Through the hall: in one door and out the other, threading the rings and, with every ring, taking the coin.
  path(c, L) {
    const G = this.G, p = G.player, P = c.prev, half = GATE.D / 2;
    if (!P) return;
    const inDoor = Math.hypot(L.x, L.y - GATE.gateH / 2) < GATE.doorR + 1;
    if (inDoor && Math.abs(P.z) > half && Math.abs(L.z) <= half) c.run = { from: Math.sign(P.z), rings: new Set(), coinPass: false };
    if (!c.run) return;
    for (let i = 0; i < c.rings.length; i++) {
      const r = c.rings[i];
      if (c.run.rings.has(i) || Math.sign(P.z - r.z) === Math.sign(L.z - r.z)) continue;
      if (Math.hypot(L.x - r.x, L.y - r.y) > GATE.ringR + GATE.ringPad) continue;
      c.run.rings.add(i);
      G.fx.emit(p.pos, 18, { colors: [TEAL, '#ffffff'], speed: 14, life: 0.7, size: 3 });
      G.audio?.ping?.(0, 1 + 0.25 * c.run.rings.size);
      if (!c.ringsPaid.has(i)) { // each ring pays once per gate
        c.ringsPaid.add(i);
        G.score += GATE.ringScore;
        G.fx.popText(p.pos.clone().setY(p.pos.y + 5), `+${GATE.ringScore} Ring ${c.run.rings.size}/${c.rings.length}`);
      }
    }
    // The coin: fly through it having threaded every ring on this run.
    if (c.coin.visible && !c.run.coinPass) {
      const all = c.run.rings.size === c.rings.length;
      if (all && L.distanceTo(c.coinAt) < GATE.coinR) this.takeCoin(c);
      else if (Math.sign(P.z - c.coinAt.z) !== Math.sign(L.z - c.coinAt.z)) {
        c.run.coinPass = true;
        if (!all) G.ui.notify(`The coin stays put. Thread all ${c.rings.length} rings on one run to claim it.`, 'info', 3, 1);
      }
    }
    if (Math.abs(P.z) <= half && Math.abs(L.z) > half && Math.sign(L.z) === -c.run.from) {
      c.run = null;
      if (c.paid) return;
      c.paid = true; this.paths++;
      G.score += GATE.pathScore;
      G.fx.popText(p.pos.clone().setY(p.pos.y + 7), `+${GATE.pathScore} Secret path!`);
      G.fx.emit(p.pos, 50, { colors: [TEAL, '#ffd890', '#ffffff'], speed: 26, life: 1.3, size: 4, gravity: -6 });
      G.audio?.success?.();
    }
  }

  takeCoin(c) {
    const G = this.G, p = G.player;
    c.coinTaken = true; c.coin.visible = false; c.run.coinPass = true;
    this.coinsLeft--;
    G.finds?.earn?.(1);
    const at = c.coin.getWorldPosition(new THREE.Vector3());
    G.fx.emit(at, 90, { colors: [GOLD, '#fff3b0', '#ffffff'], speed: 30, life: 1.4, size: 5, gravity: -4 });
    G.fx.sparkle?.(p.pos, GOLD);
    G.audio?.success?.(); G.audio?.sparkle?.();
    G.ui.callout?.('🪙 +1 HANGAR COIN', 'Secret path treasure: every ring threaded!', 2.4);
  }

  // Solid rock, guardians and arch pillars (and the shut door): push out of anything you're inside, with a small
  // knock at most once a second.
  collide(c, L) {
    const p = this.G.player, r = 2.5 * (p.sizeScale || 1), half = GATE.D / 2, dw = GATE.doorR;
    const doors = c.state !== 'open' ? [[half - 1, half + 6], [-half - 6, -half + 1]].map(([z0, z1]) => ({ x0: -dw, x1: dw, y0: GATE.gateH / 2 - dw, y1: GATE.gateH / 2 + dw, z0, z1 })) : [];
    for (const s of c.solids.concat(doors)) {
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

  animate(c, dt, T, L) {
    const G = this.G, C = GATE, near = Math.hypot(L.x, L.z) < 1200;
    for (const t of c.torches) { const k = 0.8 + 0.25 * Math.sin(T * 13 + t.ph) + 0.15 * Math.sin(T * 29 + t.ph * 2); t.mesh.scale.set(k, k * 1.2, k); }
    if (near) for (const b of c.banners) { // a slow ripple down the cloth
      const P = b.mesh.geometry.attributes.position;
      for (let i = 0; i < P.count; i++) P.setZ(i, b.base[i * 3 + 2] + Math.sin(T * 1.8 + b.ph + b.base[i * 3 + 1] * 0.3) * (11 - b.base[i * 3 + 1]) * 0.06);
      P.needsUpdate = true;
    }
    if (c.falls.mat?.map) c.falls.mat.map.offset.y = (T * 0.9) % 1;
    if (c.falls.length && this.rng() < dt * 4) { // mist at the foot of the falls
      const f = c.falls[Math.floor(this.rng() * c.falls.length)];
      c.gates[0].g.localToWorld(_a.set(f.x + this.R(-5, 5), 1.5, 8));
      G.fx.emit(_a, 2, { colors: ['#ffffff', '#dff4ff'], speed: 5, up: 4, life: 1.4, size: 6, drag: 1.2, rng: this.rng });
    }
    // The guardians watch you: their heads turn (a little) toward you.
    for (const h of c.heads) {
      h.g.getWorldPosition(_a);
      const want = Math.atan2(G.player.pos.x - _a.x, G.player.pos.z - _a.z) - c.yaw - h.base;
      const d = THREE.MathUtils.clamp(Math.atan2(Math.sin(want), Math.cos(want)), -0.7, 0.7);
      h.g.rotation.y += (d - h.g.rotation.y) * Math.min(1, dt * 1.5);
    }
    // The rune trail: dim and breathing while sealed; the pulse racing down it when shot; bright once open.
    const breath = 0.5 + 0.5 * Math.sin(T * 1.6), n = c.tiles.length;
    const head = c.state === 'sealed' ? -1e9 : (c.state === 'open' ? 1e9 : (c.t / C.pulse) * n);
    for (let i = 0; i < n; i++) {
      const lit = i < head ? 0.55 : 0, spark = Math.exp(-(((i - head) / 3) ** 2));
      const k = c.state === 'sealed' ? 0.12 + 0.1 * breath : lit + 0.9 * spark + 0.05;
      c.tileMesh.setColorAt(i, _c.setRGB(0.36 * k, k, 0.85 * k));
    }
    c.tileMesh.instanceColor.needsUpdate = true;
    if (c.state === 'sealed') {
      c.gemM.emissive.setRGB(0.04 + 0.18 * breath, 0.2 + 0.5 * breath, 0.18 + 0.44 * breath);
      c.gem.rotation.y += dt * 0.8;
      for (const gt of c.gates) { gt.eye.material.opacity = 0.2 + 0.2 * breath; for (const e of gt.eyes) e.material.opacity = 0.25 + 0.1 * breath; }
      // Now and then a glint: a quick little star on the gem.
      c.glintT -= dt;
      const gl = c.glintT < 0 ? Math.max(0, 1 + c.glintT / 0.35) : 0;
      if (c.glintT < -0.35) c.glintT = this.R(2.5, 5);
      c.glintM.opacity = 0.9 * Math.sin(gl * Math.PI);
      if (gl > 0 && G.camera) { c.glint.lookAt(G.camera.position); c.glint2.lookAt(G.camera.position); }
      return;
    }
    c.glintM.opacity = 0;
    c.gemM.emissive.set(TEAL);
    if (c.state === 'opening') {
      c.t += dt;
      const spin = smooth((c.t - C.pulse) / C.spin), iris = smooth((c.t - C.pulse - C.spin) / (C.open - C.pulse - C.spin));
      if (c.t > C.pulse && !c.shook) { c.shook = true; G.shake?.(0.35, C.open - C.pulse); }
      for (const gt of c.gates) {
        gt.ringA.rotation.z += dt * 2.4 * spin * (1 - iris * 0.8);
        gt.ringB.rotation.z -= dt * 1.6 * spin * (1 - iris * 0.8);
        for (const e of gt.eyes) e.material.opacity = 0.3 + 0.7 * spin;
        gt.eye.material.opacity = 0.4 + 0.6 * spin * (1 - iris);
        gt.petals.forEach((pt) => { pt.g.position.set(pt.dir.x * iris * (C.doorR + 6), C.gateH / 2 + pt.dir.y * iris * (C.doorR + 6), 1.5); pt.g.rotation.z = iris * 0.7; });
        gt.glow.material.opacity = 0.5 * iris;
        if (iris > 0 && iris < 1 && this.rng() < dt * 14) { // dust pouring off the cornice and rolling out of the door
          gt.g.localToWorld(_a.set(this.R(-30, 30), 84, 8));
          G.fx.emit(_a, 3, { colors: ['#c8b8a0', '#8a7e70'], speed: 4, life: 1.6, size: 5, gravity: 14, drag: 1, rng: this.rng });
          gt.g.localToWorld(_a.set(this.R(-C.doorR, C.doorR), 3, 9));
          G.fx.emit(_a, 2, { colors: ['#d8ccb8', '#a89a88'], speed: 7, up: 3, life: 1.2, size: 6, drag: 1.5, rng: this.rng });
        }
      }
      if (c.t >= C.open) {
        c.state = 'open'; G.audio?.sparkle?.();
        c.coin.visible = !c.coinTaken && this.coinsLeft > 0;
      }
    } else {
      for (const gt of c.gates) {
        gt.ringA.rotation.z += dt * 0.2; gt.ringB.rotation.z -= dt * 0.12;
        gt.glow.material.opacity = 0.34 + 0.08 * Math.sin(T * 2.2);
        for (const r of gt.runes) r.material.opacity = 0.55 + 0.25 * Math.sin(T * 3);
      }
    }
    // Inside comes alive in a wave down the hall: crystals, murals, the water, the motes, then the rings.
    c.lit = Math.min(1.6, c.lit + dt * (c.state === 'open' ? 0.7 : 0.2));
    for (const cr of c.crystals) {
      const on = THREE.MathUtils.clamp((c.lit - cr.at) * 3, 0, 1), tw = 0.85 + 0.15 * Math.sin(T * 3 + cr.at * 20);
      cr.mat.color.setRGB(0.1 + (cr.col.r - 0.1) * on * tw, 0.16 + (cr.col.g - 0.16) * on * tw, 0.19 + (cr.col.b - 0.19) * on * tw);
    }
    if (near) {
      c.glyphs.forEach((q, i) => {
        const on = THREE.MathUtils.clamp((c.lit - q.at) * 3, 0, 1), k = on * (0.45 + 0.2 * Math.sin(T * 2 + q.z * 0.3));
        c.glyph.setColorAt(i, _c.setRGB(0.3 * k, k, 0.85 * k));
      });
      c.glyph.instanceColor.needsUpdate = true;
      const P = c.motes.geometry.attributes.position;
      c.mo.forEach((m, i) => P.setXYZ(i, m[0] + Math.sin(T * 0.4 + m[3]) * 2, m[1] + Math.sin(T * 0.7 + m[3] * 2) * 1.5, m[2] + Math.cos(T * 0.3 + m[3]) * 2));
      P.needsUpdate = true;
    }
    const inside = THREE.MathUtils.clamp(c.lit - 0.4, 0, 1);
    c.chanM.opacity = 0.55 * inside;
    if (c.chanM.map) c.chanM.map.offset.y = (-T * 0.5) % 1;
    c.moteM.opacity = 0.8 * inside;
    c.ringM.opacity = THREE.MathUtils.clamp(c.lit - 0.6, 0, 1) * (0.7 + 0.2 * Math.sin(T * 4));
    c.rings.forEach((r, i) => { r.mesh.rotation.z = T * (i % 2 ? -0.8 : 0.8); r.inner.rotation.z = -T * 1.6; });
    if (c.coin.visible) {
      c.coin.rotation.y = T * 2;
      c.coin.position.y = c.coinAt.y + Math.sin(T * 2.4) * 0.6;
    }
  }
}
