// Buddy Plane power-up: a friendly wingman swoops in from behind, tucks in off your right wing and flies with you,
// turning its nose toward the nearest enemy and firing mint-green tracers at it (a good shot, not a perfect one). Its kills are yours (points,
// kill streak, trophies). It banks with you and into its own turns, bobs in the air, blinks its wingtip lights, flutters
// its pilot's scarf, waggles its wings hello and goodbye, does a victory roll after a kill, circles overhead while you
// are landed (or respawning), and peels off and climbs away when the power-up wears off. Enemies never target it.
import * as THREE from 'three';
import { makePlane, disposeTree } from './models.js';
import { pick, rand } from './texts.js';
import { groundAt } from './objectives.js';

// offset: formation spot off your right wing in m (right, up, back), wider when you're big (Mega Ram) and tighter
// under a low roof. It engages the nearest enemy within `range` m whose direction from you is at least `cone` (a
// cosine: -0.2 is about 100° off your nose, so not straight behind), after a `react` s look before its first shot at a
// new target. Every `every` s it fires a pair of plain (not homing) tracers, each doing dmg× your bullet damage (boss×
// that again on a boss), at your speed + `muzzle` m/s for `life` s. It's a good shot, not a perfect one (David, Nov 28:
// "make it fail sometimes, otherwise it becomes an auto-shooter"): it leads a moving target only `leadK` of the way,
// every volley wobbles up to `wobble` rad, and one volley in `miss` goes wide by `wide` rad. `scale` is its size (yours
// is 1). It takes `arrive` s to swoop into formation and `leave` s to fly off. While you're landed or down it circles
// `orbit` m out, `orbitUp` m over you.
export const BUDDY = { offset: [14, 3, 2], range: 320, cone: -0.2, react: 0.8, every: 1.1, dmg: 0.6, boss: 0.5, muzzle: 300, life: 1.7, leadK: 0.6, wobble: 0.025, miss: 0.35, wide: [0.06, 0.12], scale: 0.7, arrive: 2.2, leave: 3, orbit: 55, orbitUp: 40 };

const SKIN = { name: 'Buddy', body: '#2ec4a0', wing: '#f4fbff', accent: '#24406e', glow: '#000000' };
const LINES = {
  join: ['Buddy here. Got your six!', 'Wingman reporting for duty!', 'Did someone order backup?', 'On your right wing, partner!'],
  kill: ['Splash one!', 'Got \'em!', 'Bagged it!', 'Teamwork!', 'Too easy!', 'That one\'s for the team!'],
  boss: ['Big one down! We did it, partner!', 'Boss bagged! High five!'],
  leave: ['Low on fuel. Gotta fly!', 'Buddy out. Same time tomorrow?', 'Heading home. Give \'em heck!'],
};
// Per plane shape: wingtip light spot (x, y, z), canopy (y, z) and gun spots (x, y, z) in model space.
const RIG = {
  bee: { tip: [6, -0.8, -1.2], seat: [1.35, 0.7], gun: [2.6, -1.2, -2.4] },
  pup: { tip: [6.9, -0.2, -0.9], seat: [0.85, -1.4], gun: [2.8, -0.6, -2.2] },
};

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _m = new THREE.Matrix4(), _y = new THREE.Vector3(0, 1, 0);
const ease = (t) => t * t * (3 - 2 * t);

export class Buddy {
  constructor(G) {
    this.G = G;
    this.model = null;
    this.phase = null;            // 'arrive' | 'fly' | 'leave'; null when gone
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.face = new THREE.Vector3(0, 0, -1);
    this.lastPlayer = new THREE.Vector3();
    this.prev = new THREE.Vector3();
    this.tracer = new THREE.MeshBasicMaterial({ color: '#7affd8' });
    this.kills = 0;
  }

  get here() { return !!this.model; }

  // One frame: `active` is whether the power-up is still running.
  update(dt, active) {
    const G = this.G, p = G.player;
    if (active && !this.model) this.join();
    if (!this.model) return;
    if (!active && this.phase !== 'leave') this.depart();
    if (active && this.phase === 'leave') { this.phase = 'fly'; this.phaseT = 0; this.lastPlayer.copy(p.pos); } // picked up again on its way out
    this.t += dt; this.phaseT += dt;
    const before = this.prev.copy(this.pos);
    // Ride along with you, so it never lags a frame behind (a respawn jump snaps it instead).
    const moved = _v.subVectors(p.pos, this.lastPlayer);
    if (moved.lengthSq() > 200 * 200) this.pos.copy(this.spot(p.dead || p.landed));
    else if (this.phase !== 'leave') this.pos.add(moved);
    this.lastPlayer.copy(p.pos);

    let up = p.up, aim = null;
    if (this.phase === 'arrive') {
      const k = ease(Math.min(1, this.phaseT / BUDDY.arrive));
      this.pos.copy(this.frame(_v.copy(this.from).lerp(this.offset(), k)));
      this.wantFace(p.forward);
      if (this.phaseT >= BUDDY.arrive) this.settle();
    } else if (this.phase === 'fly') {
      const circling = p.dead || p.landed;
      this.pos.lerp(this.spot(circling), 1 - Math.exp(-dt * 5));
      if (circling) { up = _y; this.wantFace(_v.copy(this.vel).setY(0).normalize()); } else {
        const was = this.target?.e;
        this.target = this.pickTarget(dt);
        if (this.target && this.target.e !== was) this.cd = Math.max(this.cd, BUDDY.react); // a moment to line up a new one
        if (this.target) {
          aim = this.lead(this.target);
          this.wantFace(_v.copy(p.forward).lerp(aim, 0.65).normalize());
        } else this.wantFace(p.forward);
        this.cd -= dt;
        if (this.target && this.cd <= 0) { this.fire(this.target, aim); this.cd = BUDDY.every; }
      }
    } else {
      // Leaving: off to the right, climbing and pulling ahead, then gone.
      this.leaveVel.addScaledVector(this.leaveDir, 70 * dt);
      this.pos.addScaledVector(this.leaveVel, dt);
      up = _y;
      this.wantFace(_v.copy(this.leaveVel).normalize());
      if (this.phaseT >= BUDDY.leave) { this.remove(); return; }
    }
    this.vel.subVectors(this.pos, before).divideScalar(Math.max(dt, 1e-4));
    this.clampHeight();
    this.face.lerp(this.goal, 1 - Math.exp(-dt * 5)).normalize();
    this.pose(dt, up);
  }

  // Where it sits in your frame: right, up, back (m), with a slow bob so it feels hand-flown.
  offset() {
    const p = this.G.player, [r, u, b] = BUDDY.offset, s = Math.max(1, p.sizeScale);
    const roof = this.G.terrain.ceilingHeight(p.pos.x, p.pos.z, p.pos.y);
    const tight = Number.isFinite(roof) && roof - p.pos.y < 45 ? 0.6 : 1;
    const t = this.t || 0;
    return _w.set(r * s * tight + Math.sin(t * 0.9) * 1.5, u + Math.sin(t * 1.3) * 1.2, b + Math.sin(t * 0.7) * 2);
  }

  // A point in your frame → the world.
  frame(rel) {
    const p = this.G.player;
    return new THREE.Vector3().copy(p.pos).addScaledVector(p.right, rel.x).addScaledVector(p.up, rel.y).addScaledVector(p.forward, -rel.z);
  }

  // Where it wants to be now: the formation spot, or a lazy circle over you while you're landed or down.
  spot(circling) {
    const p = this.G.player;
    if (!circling) return this.frame(this.offset().clone());
    const a = (this.t || 0) * 0.6;
    return new THREE.Vector3(p.pos.x + Math.cos(a) * BUDDY.orbit, p.pos.y + BUDDY.orbitUp, p.pos.z + Math.sin(a) * BUDDY.orbit);
  }

  wantFace(dir) { if (dir.lengthSq() > 1e-6) this.goal.copy(dir); }

  // Stay out of the ground and the water, and under a cave or tunnel roof.
  clampHeight() {
    const G = this.G, q = this.pos;
    const floor = groundAt(G, q.x, q.z, q.y) + 6;
    if (q.y < floor) q.y = floor;
    const roof = G.terrain.ceilingHeight(q.x, q.z, q.y);
    if (Number.isFinite(roof) && q.y > roof - 5) q.y = Math.max(floor, roof - 5);
  }

  // Point the model, bank it into its turns, add the hello/goodbye wing waggle and the victory roll, animate the rig.
  pose(dt, up) {
    const m = this.model, g = m.group;
    const heading = Math.atan2(-this.face.x, -this.face.z);
    let dh = heading - (this.heading ?? heading);
    dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    this.heading = heading;
    this.bank += (THREE.MathUtils.clamp((dh / Math.max(dt, 1e-4)) * 0.35, -0.9, 0.9) - this.bank) * (1 - Math.exp(-dt * 4));
    _m.lookAt(this.pos, _v.copy(this.pos).add(this.face), up);
    g.quaternion.setFromRotationMatrix(_m);
    let roll = this.bank + Math.sin(this.t * 1.1) * 0.05;
    if (this.wag > 0) { this.wag = Math.max(0, this.wag - dt); roll += Math.sin(this.wag * 16) * 0.5 * Math.min(1, this.wag * 2); }
    if (this.rollT > 0) { this.rollT = Math.max(0, this.rollT - dt); roll += Math.PI * 2 * ease(1 - this.rollT / 0.9); }
    g.rotateZ(roll);
    g.position.copy(this.pos);
    g.scale.setScalar(BUDDY.scale * (this.phase === 'leave' ? Math.min(1, (BUDDY.leave - this.phaseT) * 1.5) : 1));
    m.prop.rotation.z += dt * 40;
    // Wingtip lights blink in turn; the scarf flutters faster when it banks.
    const blink = Math.sin(this.t * 6) > 0.4;
    m.lights[0].visible = blink; m.lights[1].visible = !blink;
    m.scarf.forEach((s, i) => { s.rotation.y = Math.sin(this.t * 11 - i * 0.9) * (0.25 + i * 0.12 + Math.abs(this.bank) * 0.3); s.rotation.x = Math.sin(this.t * 7 - i) * 0.12; });
    for (const f of m.flashes) { f.t = Math.max(0, f.t - dt); f.mesh.visible = f.t > 0; f.mesh.scale.setScalar(0.5 + f.t * 12); }
    // Contrails off the wingtips.
    if (this.phase !== 'arrive' || this.phaseT > 0.5) {
      g.updateMatrixWorld(true);
      for (const tip of m.tips) if (Math.random() < 0.45) this.G.fx.trail(tip.getWorldPosition(_w), '#ffffff');
    }
  }

  // The nearest enemy worth shooting, refreshed a few times a second.
  pickTarget(dt) {
    this.scan = (this.scan ?? 0) - dt;
    const keep = this.target && !this.target.e.dead && this.target.e.hp > 0;
    if (keep && this.scan > 0) { if (this.target.e.planet) this.target.at = this.target.e.planet.homeAt(this.pos) || this.target.at; return this.target; }
    this.scan = 0.25;
    const p = this.G.player, r2 = BUDDY.range * BUDDY.range;
    let best = null, bd = r2;
    for (const e of this.G.enemies.list) {
      if (e.dead || e.latched || e.shield === 0 || (e.mesh && !e.mesh.visible)) continue;
      const at = e.planet ? e.planet.homeAt(this.pos) : e.pos;
      if (!at) continue;
      const d = at.distanceToSquared(p.pos);
      if (d >= bd) continue;
      if (_v.subVectors(at, p.pos).normalize().dot(p.forward) < BUDDY.cone) continue;
      bd = d; best = { e, at };
    }
    return best;
  }

  // Unit direction to where the target will be when a tracer gets there.
  lead(t) {
    const p = this.G.player, speed = p.speed + BUDDY.muzzle;
    const d = t.at.distanceTo(this.pos);
    const at = _v.copy(t.at);
    if (t.e.vel && !t.e.planet) at.addScaledVector(t.e.vel, BUDDY.leadK * d / speed); // under-leads: fast movers slip past
    return new THREE.Vector3().subVectors(at, this.pos).normalize();
  }

  fire(t, dir) {
    const G = this.G, p = G.player, m = this.model;
    const speed = p.speed + BUDDY.muzzle, dmg = p.stats.damage * BUDDY.dmg * (t.e.boss ? BUDDY.boss : 1);
    m.group.updateMatrixWorld(true);
    // Its aim wobbles, and now and then a whole volley goes wide.
    const off = Math.random() < BUDDY.miss ? rand(...BUDDY.wide) : rand(0, BUDDY.wobble), spin = rand(0, Math.PI * 2);
    _w.set(Math.cos(spin), Math.sin(spin), 0).applyQuaternion(m.group.quaternion);
    dir = dir.clone().addScaledVector(_w.projectOnPlane(dir).normalize(), Math.tan(off)).normalize();
    for (const f of m.flashes) {
      const pos = f.mesh.getWorldPosition(new THREE.Vector3());
      const mesh = new THREE.Mesh(p.bulletGeo, this.tracer);
      mesh.position.copy(pos);
      G.scene.add(mesh);
      p.bullets.push({ mesh, pos, vel: dir.clone().multiplyScalar(speed), life: BUDDY.life, dmg, homing: false, buddy: true });
      f.t = 0.07;
    }
    G.audio.tone(560, 0.05, { type: 'square', vol: 0.03, slide: -220 });
  }

  // An enemy went down to one of its tracers (enemies.js kill): a cheer and, now and then, a victory roll.
  cheer(e) {
    if (!this.model || this.phase === 'leave') return;
    this.kills++;
    const G = this.G;
    if (!e.boss && G.time - (this.cheerAt ?? -Infinity) < 3.5) return;
    this.cheerAt = G.time;
    G.fx.popText(_v.copy(this.pos).addScaledVector(G.player.up, 7), `Buddy: ${pick(e.boss ? LINES.boss : LINES.kill)}`);
    if (e.boss || Math.random() < 0.5) this.rollT = 0.9;
    G.audio.tone(880, 0.09, { type: 'triangle', vol: 0.05, slide: 300 });
  }

  // ---------- coming and going ----------

  join() {
    const G = this.G, p = G.player;
    this.model = this.build(p.model?.kind === 'bee' ? 'pup' : 'bee');
    G.scene.add(this.model.group);
    this.phase = 'arrive'; this.phaseT = 0; this.t = 0;
    this.from = new THREE.Vector3(32, 45, 150); // swoops down from behind and above, on your right
    this.goal = p.forward.clone(); this.face.copy(p.forward);
    this.bank = 0; this.heading = undefined; this.wag = 0; this.rollT = 0; this.cd = 0.6; this.target = null; this.kills = 0;
    this.pos.copy(this.frame(this.from));
    this.lastPlayer.copy(p.pos);
    G.audio.tone(220, 0.9, { type: 'sawtooth', vol: 0.05, slide: 260 }); // the swoosh of it diving in
  }

  settle() {
    this.phase = 'fly'; this.phaseT = 0; this.wag = 1.2;
    this.G.fx.popText(_v.copy(this.pos).addScaledVector(this.G.player.up, 7), `Buddy: ${pick(LINES.join)}`);
  }

  depart() {
    const G = this.G, p = G.player;
    this.phase = 'leave'; this.phaseT = 0; this.wag = 1; this.target = null;
    this.leaveVel = p.forward.clone().multiplyScalar(p.speed);
    this.leaveDir = new THREE.Vector3().addScaledVector(p.right, 0.6).add(_v.set(0, 0.7, 0)).addScaledVector(p.forward, 0.5).normalize();
    if (!p.dead) G.ui.notify(`🛩️ Buddy: ${pick(LINES.leave)}${this.kills ? ` (${this.kills} down together)` : ''}`, 'info', 3, 0);
  }

  // Gone at once (a fresh run after a Game Over, or the leave flight is over).
  remove() {
    if (!this.model) return;
    this.G.scene.remove(this.model.group);
    disposeTree(this.model.group);
    this.model = null; this.phase = null; this.target = null;
  }

  // The plane: a plane shape you aren't flying, in Buddy's mint and navy paint, with a pilot in a leather helmet and
  // goggles, a red scarf, a gold star on the fin, little wing guns with muzzle flashes, and red/green wingtip lights.
  build(kind) {
    const plane = makePlane(kind), g = plane.group, rig = RIG[kind];
    plane.setSkin(SKIN);
    const lam = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, flatShading: true, ...o });
    const add = (geo, mat, x, y, z, parent = g) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); parent.add(o); return o; };
    const [sy, sz] = rig.seat;
    // Pilot: head, leather helmet with ear flaps, amber goggles.
    add(new THREE.SphereGeometry(0.5, 10, 8), lam('#f2c9a0'), 0, sy + 0.45, sz + 0.2);
    const helmet = add(new THREE.SphereGeometry(0.56, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), lam('#7a4a26'), 0, sy + 0.5, sz + 0.25);
    helmet.rotation.x = 0.25;
    for (const sx of [0.5, -0.5]) add(new THREE.BoxGeometry(0.14, 0.45, 0.3), lam('#7a4a26'), sx, sy + 0.25, sz + 0.25);
    for (const sx of [0.2, -0.2]) {
      const gg = add(new THREE.CylinderGeometry(0.16, 0.16, 0.12, 10), lam('#ffb84a', { emissive: '#ffb84a', emissiveIntensity: 0.4 }), sx, sy + 0.62, sz - 0.28);
      gg.rotation.x = Math.PI / 2;
    }
    // Scarf: a knot at the neck, then a chain of links trailing back over the fuselage.
    const red = lam('#e8343a');
    add(new THREE.TorusGeometry(0.42, 0.12, 6, 12), red, 0, sy + 0.08, sz + 0.25).rotation.x = Math.PI / 2;
    const scarf = [];
    let parent = g, x0 = 0.25, y0 = sy + 0.12, z0 = sz + 0.5;
    for (let i = 0; i < 4; i++) {
      const link = new THREE.Group();
      link.position.set(x0, y0, z0);
      add(new THREE.BoxGeometry(0.34 - i * 0.04, 0.06, 0.7), red, 0, 0, 0.35, link);
      parent.add(link);
      scarf.push(link);
      parent = link; x0 = 0; y0 = 0; z0 = 0.7;
    }
    // A gold star on each side of the fin (up on the upper wing for the biplane).
    const star = lam('#ffd23a', { emissive: '#ffb020', emissiveIntensity: 0.35 });
    if (kind === 'bee') add(new THREE.OctahedronGeometry(0.55, 0), star, 0, 2.3, 3.6).scale.set(0.5, 1, 1);
    else add(new THREE.OctahedronGeometry(0.6, 0), star, 0, 1.6, 4.1).scale.set(0.5, 1, 1);
    // Wing guns with a muzzle flash at each tip (hidden until it fires).
    const gunMat = lam('#3a3f4a'), flashMat = new THREE.MeshBasicMaterial({ color: '#b8ffe8', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    const flashes = [];
    for (const sd of [1, -1]) {
      const [gx, gy, gz] = rig.gun;
      add(new THREE.CylinderGeometry(0.16, 0.16, 1.6, 6), gunMat, sd * gx, gy, gz).rotation.x = Math.PI / 2;
      const f = add(new THREE.SphereGeometry(0.4, 8, 6), flashMat, sd * gx, gy, gz - 1.1);
      f.visible = false;
      flashes.push({ mesh: f, t: 0 });
    }
    // Wingtip lights: red on the left, green on the right, each with a soft glow.
    const lights = [], tips = [];
    for (const [sd, c] of [[-1, '#ff3a3a'], [1, '#3aff6a']]) {
      const [tx, ty, tz] = rig.tip;
      const tip = new THREE.Group();
      tip.position.set(sd * (tx + 0.3), ty, tz);
      add(new THREE.SphereGeometry(0.28, 8, 6), new THREE.MeshBasicMaterial({ color: c }), 0, 0, 0, tip);
      add(new THREE.SphereGeometry(0.8, 8, 6), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }), 0, 0, 0, tip);
      g.add(tip);
      lights.push(tip.children[1]);
      tips.push(tip);
    }
    return { ...plane, lights, tips, scarf, flashes };
  }
}
