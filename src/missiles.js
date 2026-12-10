// Lock-on Missiles: a second weapon, bought once in the Hangar (hangar.js UPGRADES). Hold F (controller Y, touch 🚀)
// and a ring closes on the enemy nearest your nose (a boss first); once it's locked, let go and one heavy homing
// missile flies at it. It then reloads slowly (MISSILE.recharge s), so it's a shot you save for something big.
// Letting go before the lock, or with nothing in front of you, fires nothing and keeps the missile.
// A missile rides in the player's bullet list (player.js updateBullets steers it here), so everything that bullets
// hit, it hits too: once, for MISSILE.dmg, with a bang.
import * as THREE from 'three';
import { curveDrop } from './curve.js';

export const MISSILE = {
  recharge: 50,   // s to reload after a shot (only while flying)
  lock: 0.8,      // s on one target to lock
  range: 700,     // m: how far a target can be
  cone: 0.8,      // cos of the half-angle ahead of the nose a target must be in (~37°)
  speed: 150,     // m/s on top of your speed at launch
  turn: 3.5,      // how hard it homes
  life: 6,        // s before it goes off on its own
  dmg: 24,        // per hit, on anything: one-shots any regular enemy, a big chunk of a boss (they have 70-300)
  crater: { r: 22, depth: 7 }, // a missile into the ground
};

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _m = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0);

export class Missiles {
  constructor(G) {
    this.G = G;
    this.charge = 1;      // 0..1: 1 is ready
    this.target = null;   // the enemy the ring is on
    this.lockT = 0;
    this.held = false;
    this.ring = document.getElementById('lock-ring');
    this.bar = document.getElementById('missile-bar');
    this.fill = document.getElementById('missile-fill');
    this.touch = document.getElementById('t-missile');
    this.refresh();
  }

  get owned() { return !!this.G.hangar?.hasUpgrade('missiles'); }
  get ready() { return this.charge >= 1; }
  get locked() { return !!this.target && this.lockT >= MISSILE.lock; }

  // Show or hide the HUD bar and the touch button (bought or not).
  refresh() {
    const on = this.owned;
    this.bar?.classList.toggle('hidden', !on);
    this.touch?.classList.toggle('hidden', !on);
    if (!on) this.drop();
  }

  resetRun() { this.charge = 1; this.drop(); this.held = false; }

  drop() { this.target = null; this.lockT = 0; if (this.ring) this.ring.style.display = 'none'; }

  // The enemy to lock on to: in range, ahead of the nose, and closest to where it points (bosses count double).
  pick() {
    const G = this.G, p = G.player;
    let best = null, bs = -Infinity;
    for (const e of G.enemies.list) {
      if (e.dead || e.hp <= 0 || e.latched) continue;
      _v.subVectors(e.pos, p.pos);
      const d = _v.length();
      if (d < 1 || d > MISSILE.range + (e.radius || 0)) continue;
      const c = _v.dot(p.forward) / d;
      if (c < MISSILE.cone) continue;
      const s = c * 2 - d / MISSILE.range + (e.boss ? 1 : 0);
      if (s > bs) { bs = s; best = e; }
    }
    return best;
  }

  update(dt, input) {
    const G = this.G, p = G.player;
    if (!this.owned) return;
    if (this.charge < 1) {
      this.charge = Math.min(1, this.charge + dt / MISSILE.recharge);
      if (this.charge >= 1) { G.ui.notify('🚀 Missile reloaded.', 'info', 2); G.audio.tone?.(520, 0.12, { type: 'triangle', vol: 0.05, slide: 260 }); }
    }
    if (this.fill) { this.fill.style.width = `${this.charge * 100}%`; this.fill.classList.toggle('ready', this.ready); }
    if (this.touch) { // touch: gray with a circle filling round the edge while it reloads
      this.touch.style.setProperty('--reload', `${Math.round(this.charge * 360)}deg`);
      this.touch.classList.toggle('reloading', !this.ready);
    }
    const hold = !!input.missile && !p.dead && !G.relax;
    const pressed = hold && !this.held, released = !hold && this.held;
    this.held = hold;
    if (pressed && !this.ready) G.ui.notify(`🚀 Reloading: ${Math.ceil((1 - this.charge) * MISSILE.recharge)} s to go.`, 'info', 2);
    if (released) {
      if (this.ready && this.locked) this.fire();
      else if (this.ready && !this.target) G.ui.notify('🚀 Nothing to lock on to. Point your nose at an enemy.', 'info', 2);
      this.drop();
      return;
    }
    if (!hold || !this.ready) { this.drop(); return; }
    const t = this.pick();
    if (t !== this.target) { this.target = t; this.lockT = 0; }
    if (!t) { this.drawRing(); return; }
    const was = this.locked;
    this.lockT += dt;
    if (this.locked && !was) { G.audio.tone?.(1200, 0.1, { type: 'square', vol: 0.04 }); G.input?.rumble?.(0.2, 60); }
    else if (!this.locked && Math.floor(this.lockT * 8) !== Math.floor((this.lockT - dt) * 8)) G.audio.tone?.(900, 0.03, { type: 'square', vol: 0.025 });
    this.drawRing();
  }

  // The lock ring over the target: wide and amber while locking, closing to a tight red ring once locked.
  drawRing() {
    const r = this.ring, t = this.target, cam = this.G.camera;
    if (!r) return;
    if (!t) { r.style.display = 'none'; return; }
    _v.copy(t.pos);
    _v.y -= curveDrop(_v.x, _v.z, cam.position);
    _w.copy(_v).applyMatrix4(cam.matrixWorldInverse);
    _v.project(cam);
    if (_w.z > 0 || Math.abs(_v.x) > 1.1 || Math.abs(_v.y) > 1.1) { r.style.display = 'none'; return; }
    const k = Math.min(1, this.lockT / MISSILE.lock), size = 110 - 60 * k;
    r.style.display = 'block';
    r.style.left = `${((_v.x + 1) / 2) * innerWidth}px`;
    r.style.top = `${((1 - _v.y) / 2) * innerHeight}px`;
    r.style.width = r.style.height = `${size}px`;
    r.classList.toggle('locked', this.locked);
  }

  fire() {
    const G = this.G, p = G.player, t = this.target;
    this.charge = 0;
    const m = makeMissile();
    m.scale.setScalar(p.sizeScale);
    const pos = p.pos.clone().addScaledVector(p.up, -0.8 * p.sizeScale).addScaledVector(p.forward, 4 * p.sizeScale);
    const vel = p.forward.clone().multiplyScalar(p.speed + MISSILE.speed);
    m.position.copy(pos);
    G.scene.add(m);
    p.bullets.push({ mesh: m, pos, vel, life: MISSILE.life, dmg: MISSILE.dmg, homing: false, missile: t, crater: MISSILE.crater });
    G.audio.whoosh?.();
    G.input?.rumble?.(0.4, 120);
    G.ui.notify(`🚀 Missile away! Reload ${MISSILE.recharge} s.`, 'good', 2);
  }

  // Per frame from player.js: home on the locked target while it lives, point the nose along the flight, smoke.
  steer(b, dt) {
    const e = b.missile;
    if (e && !e.dead && e.hp > 0 && this.G.enemies.list.includes(e)) {
      const at = e.planet ? e.planet.homeAt(b.pos) || e.pos : e.pos;
      const speed = b.vel.length();
      _v.subVectors(at, b.pos).setLength(speed);
      b.vel.lerp(_v, 1 - Math.exp(-dt * MISSILE.turn)).setLength(speed);
    } else b.missile = true; // its target is gone: fly on straight
    _m.lookAt(_v.set(0, 0, 0), b.vel, UP); // -Z (the nose) along the flight
    b.mesh.quaternion.setFromRotationMatrix(_m);
    const fx = this.G.fx;
    _w.copy(b.vel).setLength(-2.5).add(b.pos);
    fx.trail(_w, '#ffffff');
    fx.trail(_w, '#ffb03a');
  }

  // A missile's end (hit, ground or out of fuel): a proper bang.
  boom(b) {
    const G = this.G;
    G.fx.explosion(b.pos);
    G.fx.emit(b.pos, 60, { colors: ['#ffffff', '#ffd23a'], speed: 110, life: 0.5, size: 9 }); // a bright shock flash
    G.audio.explode?.();
    G.shake?.(0.8, 0.3);
    G.input?.rumble?.(0.6, 180);
  }
}

// A stubby cartoon missile, nose along -Z (like the plane): white body, red nose and fins, a flame at the back.
let parts = null;
function makeMissile() {
  parts ||= {
    body: new THREE.CylinderGeometry(0.45, 0.45, 3.2, 8).rotateX(Math.PI / 2),
    nose: new THREE.ConeGeometry(0.45, 1.1, 8).rotateX(-Math.PI / 2),
    fin: new THREE.BoxGeometry(0.08, 0.9, 0.7),
    flame: new THREE.ConeGeometry(0.4, 1.6, 8).rotateX(Math.PI / 2),
    white: new THREE.MeshLambertMaterial({ color: '#f4f1e8' }),
    red: new THREE.MeshLambertMaterial({ color: '#e8402a' }),
    fire: new THREE.MeshBasicMaterial({ color: '#ffb03a' }),
  };
  const g = new THREE.Group();
  g.add(new THREE.Mesh(parts.body, parts.white));
  const nose = new THREE.Mesh(parts.nose, parts.red); nose.position.z = -2.15; g.add(nose);
  for (let i = 0; i < 4; i++) {
    const f = new THREE.Mesh(parts.fin, parts.red);
    f.position.set(Math.cos(i * Math.PI / 2) * 0.55, Math.sin(i * Math.PI / 2) * 0.55, 1.2);
    f.rotation.z = i * Math.PI / 2;
    g.add(f);
  }
  const flame = new THREE.Mesh(parts.flame, parts.fire); flame.position.z = 2.4; g.add(flame);
  return g;
}
