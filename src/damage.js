// Visible damage: your plane shows how hurt it is, so you feel the danger without watching the hull bar.
// Below DAMAGE.light of its hull the plane trails a thin wisp of grey smoke; below DAMAGE.heavy the smoke thickens and
// darkens and the engine sputters now and then (the prop stalls, the plane shudders, a cough and a puff of black);
// below DAMAGE.critical it trails black smoke with licks of flame and sputters every couple of seconds.
// Looks and sound only: nothing here changes how the plane flies, so a hurt plane is exactly as fast as a fresh one.
// It stays out of the way: small, short-lived puffs leave the plane's belly and sink behind it, and a puff melts
// away as it nears the camera, so the smoke never hides an objective, a boss or the ground ahead.
// The smoke is one instanced mesh of low-poly puffs (one draw call), reused from a fixed pool. It rolls its own dice
// (rnd), so how hurt you are never shifts the rolls the game makes with Math.random.
import * as THREE from 'three';

export const DAMAGE = {
  light: 0.7, heavy: 0.45, critical: 0.2, // hull fractions (at or below) where each stage starts
  rate: [0, 3, 7, 12],                     // smoke puffs per s, by stage (0 none, 1 light, 2 heavy, 3 critical)
  color: [null, ['#b5b1ab', '#9d9993'], ['#6e6a65', '#57534f'], ['#34302d', '#26221f']],
  size: [0, 0.3, 0.42, 0.58],              // puff radius at birth (m, before the plane's own scale); grows GROW× over its life
  life: [0, 0.5, 0.65, 0.8],                // s a puff lasts
  gap: [null, null, [5, 9], [1.6, 3.2]],   // s between sputters (none while lightly hurt)
  flames: 6,                               // flame licks per s when critical
  sputter: 0.45,                           // s a sputter lasts
};
const GROW = 1.6, POOL = 64;
const NOSE = -1.5, LIFT = -0.9; // where the smoke leaves the plane: m ahead of its middle (behind, here) and above it (below)
// A puff closer to the camera than CLEAR_NEAR m is gone, and shrinks from CLEAR_FAR m in: nothing fills the screen.
const CLEAR_NEAR = 12, CLEAR_FAR = 22;
const FLAME = ['#ffd06a', '#ff8a2a', '#ff5a1f'];
let seed = 0x5eed;
const rnd = () => { // mulberry32
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _c = new THREE.Color();

// 0 none, 1 light, 2 heavy, 3 critical, from the hull fraction left.
export function damageStage(f) {
  return f > DAMAGE.light ? 0 : f > DAMAGE.heavy ? 1 : f > DAMAGE.critical ? 2 : 3;
}

export class Damage {
  constructor(G) {
    this.G = G;
    // three.js names each new mesh, material and geometry with Math.random: build them on our own dice, so adding
    // the smoke doesn't shift every roll the game makes after boot (the world seed included).
    const roll = Math.random;
    Math.random = rnd;
    try {
      const mat = new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true, transparent: true, opacity: 0.4, depthWrite: false });
      this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), mat, POOL);
    } finally { Math.random = roll; }
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    G.scene.add(this.mesh);
    this.puffs = [];        // live: { pos, vel, t, life, r, spin, rot }
    this.free = [];
    this.stage = 0;
    this.carry = 0;         // fractional puffs owed from the last frame
    this.flameCarry = 0;
    this.nextSputter = 0;   // s until the next sputter
    this.sputterT = 0;      // s left in the sputter running now (0: none)
    this.sputters = 0;      // how many this run (tests read it)
    for (let i = 0; i < POOL; i++) this.mesh.setColorAt(i, _c.set('#888888'));
  }

  update(dt) {
    const G = this.G, p = G.player;
    const f = p.maxHealth > 0 ? p.health / p.maxHealth : 1;
    const stage = p.dead ? 0 : damageStage(f);
    if (stage !== this.stage) {
      if (stage >= 2 && stage > this.stage) this.nextSputter = Math.min(this.nextSputter, 0.6); // getting worse: a cough comes soon
      this.stage = stage;
    }
    const g = p.model.group, k = g.scale.x || 1;
    if (stage) {
      // Smoke from the cowl, streaming back as the plane flies on.
      this.carry += dt * DAMAGE.rate[stage] * (this.sputterT > 0 ? 2.5 : 1);
      while (this.carry >= 1) { this.carry--; this.puff(p, k, stage); }
      if (stage === 3) {
        this.flameCarry += dt * DAMAGE.flames;
        if (this.flameCarry >= 1) {
          this.flameCarry -= 1;
          G.fx.emit(this.cowl(p, k), 2, { colors: FLAME, speed: 3, life: 0.2, size: 2.2 * k, rng: rnd });
        }
      }
      const gap = DAMAGE.gap[stage];
      if (gap && (this.nextSputter -= dt) <= 0) {
        this.sputter(p, k);
        this.nextSputter = gap[0] + rnd() * (gap[1] - gap[0]);
      }
    }
    // A sputter: the prop all but stops and the plane shudders (the model only: the flight path stays true).
    p.propMul = 1;
    if (this.sputterT > 0) {
      this.sputterT = Math.max(0, this.sputterT - dt);
      if (!p.dead) {
        const a = this.sputterT / DAMAGE.sputter;
        p.propMul = 0.12;
        g.rotateZ(Math.sin(G.time * 55) * 0.09 * a);
        g.rotateX(Math.sin(G.time * 41) * 0.04 * a);
      }
    }
    this.draw(dt);
  }

  cowl(p, k) {
    return _v.copy(p.pos).addScaledVector(p.forward, NOSE * k).addScaledVector(p.up, LIFT * k);
  }

  puff(p, k, stage, big = 1) {
    let q = this.free.pop();
    if (!q) {
      if (this.puffs.length >= POOL) q = this.puffs.shift(); // the oldest goes first
      else q = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), rot: new THREE.Euler() };
    }
    const jit = 0.6 * k;
    q.pos.copy(this.cowl(p, k)).add(_s.set((rnd() - 0.5) * jit, (rnd() - 0.5) * jit, (rnd() - 0.5) * jit));
    q.vel.copy(p.forward).multiplyScalar(-4 - rnd() * 3).addScaledVector(p.up, -2); // drifts back and sinks, under your line of sight
    q.vel.y -= 1.5;
    q.t = 0;
    q.life = DAMAGE.life[stage] * (0.8 + rnd() * 0.4);
    q.r = DAMAGE.size[stage] * k * big * (0.8 + rnd() * 0.4);
    q.rot.set(rnd() * 6, rnd() * 6, rnd() * 6);
    q.spin = (rnd() - 0.5) * 2;
    const pal = DAMAGE.color[stage];
    q.color = pal[Math.floor(rnd() * pal.length)];
    this.puffs.push(q);
  }

  sputter(p, k) {
    const G = this.G;
    this.sputterT = DAMAGE.sputter;
    this.sputters++;
    for (let i = 0; i < 2; i++) this.puff(p, k, 3, 1.1); // a cough of black
    G.fx.emit(this.cowl(p, k), 4, { colors: FLAME, speed: 6, life: 0.2, size: 3 * k, rng: rnd });
    G.audio.sputter?.();
  }

  draw(dt) {
    const list = this.puffs, cam = this.G.camera.position;
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      const q = list[i];
      q.t += dt;
      if (q.t >= q.life) { this.free.push(q); continue; }
      list[n] = q;
      q.pos.addScaledVector(q.vel, dt);
      q.vel.multiplyScalar(Math.exp(-dt * 1.5));
      q.rot.x += q.spin * dt; q.rot.y += q.spin * dt * 0.7;
      const a = q.t / q.life;
      // Swells as it spreads, then shrinks away (a low-poly puff can't fade, so it melts), and melts near the camera.
      const near = THREE.MathUtils.clamp((q.pos.distanceTo(cam) - CLEAR_NEAR) / (CLEAR_FAR - CLEAR_NEAR), 0, 1);
      const r = q.r * (1 + (GROW - 1) * Math.sqrt(a)) * (a > 0.65 ? 1 - (a - 0.65) / 0.35 : 1) * near;
      _m.compose(q.pos, _q.setFromEuler(q.rot), _s.setScalar(Math.max(0.01, r)));
      this.mesh.setMatrixAt(n, _m);
      this.mesh.setColorAt(n, _c.set(q.color));
      n++;
    }
    list.length = n;
    this.mesh.count = n;
    if (n) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor.needsUpdate = true;
    }
  }

  // Clear the sky of smoke (a fresh run).
  reset() {
    for (const q of this.puffs) this.free.push(q);
    this.puffs.length = 0;
    this.mesh.count = 0;
    this.sputterT = 0;
    this.nextSputter = 0;
    this.sputters = 0;
    this.stage = 0;
  }
}
