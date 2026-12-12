// Escort mission: guard a slow cargo blimp across the land while raiders dive at it. The blimp has a health bar (top of
// the screen and over the blimp itself). Raiders circle it, then telegraph each dive: they stop, glow red and draw a
// red line to the blimp for ESCORT.tell s, then dive. Only one dives at a time. Shoot them first. The blimp waits for
// you if you wander off, and the mission is won when it reaches the green drop-off ring.
import * as THREE from 'three';
import { makeRing, makeTextSprite, disposeTree } from './models.js';
import { pick, rand } from './texts.js';
import { objective, groundAt, underRoof, flatForward, inFront, spinRing, anim } from './objectives.js';

// hp: the blimp's hull. speed: m/s along the route. trip: m from start to drop-off. ahead/side: where it starts.
// alt: m above the ground. raiders: how many come in all; alive: at most at once; every: s between arrivals.
// circle: s a raider circles before it may dive; tell: s of warning before a dive; dive: m/s; dmg: hull per hit;
// gap: s between one dive ending and the next tell; wait: m from you past which the blimp stops and waits.
export const ESCORT = {
  hp: 100, speed: 20, trip: 1400, ahead: 230, side: 70, alt: 75, raiders: 7, alive: 3, every: [3, 5],
  circle: [2.5, 4.5], tell: 1.4, dive: 75, dmg: 14, gap: 1.6, wait: 650, reach: 32, orbit: 95,
};

const Y = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
const lam = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, flatShading: true, ...o });
const glow = (c, o = {}) => new THREE.MeshBasicMaterial({ color: c, ...o });
function add(parent, geo, mat, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = null } = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  if (s) m.scale.set(...s);
  parent.add(m);
  return m;
}

// The cargo blimp, about 46 m long, nose along +Z. Propellers, swinging crates, blinking lights, a turning beacon and a
// tail pennant all move (see dressBlimp).
export function makeCargoBlimp() {
  const g = new THREE.Group(), body = new THREE.Group();
  g.add(body);
  const skin = lam('#f4efe2', { emissive: new THREE.Color('#000000') });
  add(body, new THREE.SphereGeometry(9, 16, 10), skin, { s: [1, 1, 2.55] });
  for (const z of [-12, 0, 12]) add(body, new THREE.TorusGeometry(9 * Math.sqrt(1 - (z / 23) ** 2) + 0.15, 0.7, 6, 20), lam('#e8562a'), { z });
  for (const [x, y] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) add(body, new THREE.BoxGeometry(x ? 7 : 0.6, y ? 7 : 0.6, 7), lam('#2a6ad8'), { x: x * 3.5, y: y * 3.5, z: -20 });
  // Gondola with lit windows, and a cargo net of three crates on ropes under it.
  const gondola = add(body, new THREE.BoxGeometry(4.5, 3, 12), lam('#5a4a3a'), { y: -10.5 });
  for (const s of [-1, 1]) for (let k = 0; k < 4; k++) add(gondola, new THREE.PlaneGeometry(1.6, 1.1), glow('#ffe08a', { side: THREE.DoubleSide }), { x: s * 2.27, y: 0.4, z: -4 + k * 2.7, ry: s * Math.PI / 2 });
  const sling = new THREE.Group();
  sling.position.set(0, -12, 0);
  body.add(sling);
  const crates = ['#c48a3a', '#8ac43a', '#3a9ad8'];
  crates.forEach((c, k) => {
    add(sling, new THREE.BoxGeometry(0.15, 7, 0.15), lam('#3a2a1a'), { x: (k - 1) * 3, y: -3.5 });
    add(sling, new THREE.BoxGeometry(3.2, 3.2, 3.2), lam(c), { x: (k - 1) * 3.4, y: -8.6 });
  });
  // Side propellers on struts, and a red and a green nav light; a turning beacon on top.
  const props = [];
  for (const s of [-1, 1]) {
    add(body, new THREE.BoxGeometry(5, 0.5, 0.8), lam('#3a3a44'), { x: s * 4.5, y: -9, z: -3 });
    const hub = new THREE.Group();
    hub.position.set(s * 7.2, -9, -4);
    body.add(hub);
    add(hub, new THREE.CylinderGeometry(0.7, 0.9, 2.2, 8), lam('#3a3a44'), { rx: Math.PI / 2 });
    const blades = add(hub, new THREE.BoxGeometry(6, 0.4, 0.2), lam('#d8d8e0'), { z: -1.3 });
    add(blades, new THREE.BoxGeometry(0.4, 6, 0.2), lam('#d8d8e0'));
    props.push(blades);
  }
  const lights = [add(body, new THREE.SphereGeometry(0.8, 6, 4), glow('#ff3a3a'), { x: -9, z: 2 }), add(body, new THREE.SphereGeometry(0.8, 6, 4), glow('#3aff6a'), { x: 9, z: 2 })];
  const beacon = new THREE.Group();
  beacon.position.y = 9.4;
  body.add(beacon);
  add(beacon, new THREE.SphereGeometry(1, 8, 6), glow('#ffd23a'));
  add(beacon, new THREE.BoxGeometry(0.4, 0.4, 5), glow('#fff3a0', { transparent: true, opacity: 0.55 }), { z: 2.5 });
  const pennant = add(body, new THREE.PlaneGeometry(7, 2.4), lam('#ffd23a', { side: THREE.DoubleSide }), { y: 4, z: -27.5, ry: Math.PI / 2 });
  pennant.geometry.translate(-3.5, 0, 0);
  const sign = makeTextSprite(['CARGO'], 7, { w: 512, h: 256, size: 150, bg: '#ffd23a' });
  sign.position.set(0, 13.5, 0);
  body.add(sign);
  Object.assign(g.userData, { body, skin, sling, props, lights, beacon, pennant });
  return g;
}

// One frame of the blimp's life: bob, roll, nose with the climb, spin, swing, blink, flutter. hurt: 0..1 hit flash.
function dressBlimp(blimp, t, dt, climb, hurt, frac) {
  const u = blimp.userData;
  u.body.position.y = Math.sin(t * 0.9) * 1.6;
  u.body.rotation.z = Math.sin(t * 0.6) * 0.05 + (hurt > 0 ? Math.sin(t * 40) * 0.08 * hurt : 0);
  u.body.rotation.x = THREE.MathUtils.clamp(-climb * 0.02, -0.2, 0.2);
  u.sling.rotation.x = Math.sin(t * 1.3) * 0.12;
  u.sling.rotation.z = Math.sin(t * 0.9 + 1) * 0.1;
  for (const p of u.props) p.rotation.z += dt * 18;
  u.lights.forEach((l, k) => { l.visible = Math.floor(t * 2 + k * 0.5) % 2 === 0; });
  u.beacon.rotation.y += dt * 3;
  u.pennant.rotation.y = Math.PI / 2 + Math.sin(t * 6) * 0.3;
  u.skin.emissive.setRGB(hurt * 0.7, 0, 0);
  u.skin.color.set('#f4efe2').lerp(_dark, (1 - frac) * 0.45); // scorched as the hull goes
}
const _dark = new THREE.Color('#6a5a4a');

// The bar over the blimp: a dark back and a fill that goes green → yellow → red.
function makeBar() {
  const g = new THREE.Group();
  const mk = (c, o) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ color: c, depthWrite: false, fog: false, transparent: true, opacity: o })); s.center.set(0, 0.5); g.add(s); return s; };
  const back = mk('#1a1a22', 0.7), fill = mk('#3aff6a', 1);
  back.scale.set(34, 3.4, 1); back.position.x = -17;
  fill.scale.set(32, 2.2, 1); fill.position.x = -16;
  g.userData = { fill };
  return g;
}
function setBar(bar, frac) {
  const f = bar.userData.fill;
  f.scale.x = Math.max(0.01, 32 * frac);
  f.material.color.setHSL(0.33 * frac, 0.9, 0.55);
}

// A raider's warning before its dive: a red glow on it and a red line to the blimp.
function warnOf(G, e) {
  if (!e.warn) {
    const halo = new THREE.Mesh(new THREE.SphereGeometry(e.radius * 1.6, 10, 8), glow('#ff3a2a', { transparent: true, opacity: 0.5, depthWrite: false }));
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: '#ff3a2a', transparent: true, opacity: 0.85 }));
    line.frustumCulled = false;
    G.scene.add(halo, line);
    e.warn = { halo, line };
  }
  return e.warn;
}
function dropWarn(G, e) {
  if (!e.warn) return;
  G.scene.remove(e.warn.halo, e.warn.line);
  e.warn.halo.geometry.dispose(); e.warn.halo.material.dispose();
  e.warn.line.geometry.dispose(); e.warn.line.material.dispose();
  e.warn = null;
}

export function mkEscort(G) {
  const E = G.enemies, S = ESCORT;
  const dir = flatForward(G).clone();
  const side = _a.crossVectors(dir, Y).normalize().multiplyScalar(pick([-1, 1]) * S.side);
  const start = G.player.pos.clone().addScaledVector(dir, S.ahead).add(side);
  const height = (x, z) => underRoof(G, x, z, groundAt(G, x, z) + S.alt, 30);
  start.y = Math.max(height(start.x, start.z), Math.min(G.player.pos.y, underRoof(G, start.x, start.z, 1e5, 30)));
  const end = start.clone().addScaledVector(dir, S.trip);
  end.y = height(end.x, end.z);

  const blimp = makeCargoBlimp();
  blimp.position.copy(start);
  blimp.lookAt(_b.copy(start).add(dir));
  const bar = makeBar();
  const dock = makeRing(30, '#3aff8a');
  dock.position.copy(end);
  dock.lookAt(_b.copy(end).sub(dir));
  const dockSign = makeTextSprite(['DROP-OFF'], 14, { w: 1024, h: 256, size: 150, bg: '#3aff8a' });
  dock.add(dockSign);
  dockSign.position.y = 44;
  G.scene.add(blimp, bar, dock);

  let hp = S.hp, hurt = 0, sent = 0, spawnT = 2, gapT = 0, diver = null, warned = false, waiting = false, shot = 0, hits = 0;
  let left = S.raiders;
  const raiders = [];
  const alive = () => raiders.filter((e) => !e.dead);
  const center = () => _b.copy(blimp.position).addScaledVector(Y, -3);

  // A raider's whole move, run by Enemies.update (e.steer): circle the blimp, warn, dive, and on contact hit it.
  const steer = (e, dt) => {
    const c = center(), go = (want, k) => e.vel.lerp(want, 1 - Math.exp(-dt * k));
    if (e.mode === 'circle') {
      e.ang += dt * 0.6 * e.spin;
      _a.set(c.x + Math.cos(e.ang) * S.orbit, c.y + 30 + Math.sin(e.t * 1.3 + e.seed) * 8, c.z + Math.sin(e.ang) * S.orbit).sub(e.pos);
      go(_a.multiplyScalar(1.2).clampLength(0, 70), 2);
      if (e.stateT > e.wait && !diver && gapT <= 0) {
        diver = e; e.mode = 'tell'; e.stateT = 0;
        G.audio.tone(980, 0.25, { type: 'square', vol: 0.06, slide: 300 });
        if (!warned) { warned = true; G.ui.notify('A raider glowing red is about to dive at the blimp. Shoot it!', 'warn', 4, 1); }
      }
    } else if (e.mode === 'tell') {
      go(_a.set(0, 0, 0), 4);
      const w = warnOf(G, e), k = 0.5 + 0.5 * Math.sin(e.stateT * 18);
      w.halo.position.copy(e.pos);
      w.halo.material.opacity = 0.25 + 0.45 * k;
      w.line.geometry.attributes.position.setXYZ(0, e.pos.x, e.pos.y, e.pos.z);
      w.line.geometry.attributes.position.setXYZ(1, c.x, c.y, c.z);
      w.line.geometry.attributes.position.needsUpdate = true;
      if (e.stateT > S.tell) { e.mode = 'dive'; e.stateT = 0; dropWarn(G, e); G.audio.whoosh(); }
    } else {
      go(_a.subVectors(c, e.pos).normalize().multiplyScalar(S.dive), 6);
      if (e.pos.distanceTo(c) < S.reach) {
        hp = Math.max(0, hp - S.dmg); hurt = 1; hits++;
        G.fx.explosion(e.pos);
        G.audio.hit();
        if (G.player.pos.distanceTo(c) < 200) G.shake?.(0.25, 0.25);
        if (hp > 0) G.ui.notify(pick(['The blimp took a hit!', 'Ouch! The cargo felt that.', 'Hull dented! Keep them off it!']), 'bad', 2.5, 0);
        e.hitBlimp = true;
        diver = null; gapT = S.gap;
        E.removeEnemy(e);
        return;
      }
      if (e.stateT > 4) { e.mode = 'circle'; e.stateT = 0; diver = null; gapT = S.gap; }
    }
    e.face = e.vel.lengthSq() > 1 ? e.vel : null;
  };

  const spawn = () => {
    const ang = Math.random() * Math.PI * 2, r = rand(220, 280), c = blimp.position;
    const at = new THREE.Vector3(c.x + Math.cos(ang) * r, c.y + rand(40, 70), c.z + Math.sin(ang) * r);
    at.y = underRoof(G, at.x, at.z, at.y, 15);
    const e = E.spawn(sent % 2 ? 'drone' : 'pigeon', at, { quest: true, anchor: c });
    Object.assign(e, { steer, mode: 'circle', ang: Math.atan2(at.z - c.z, at.x - c.x), spin: pick([-1, 1]), wait: rand(...S.circle) });
    raiders.push(e);
    sent++;
    left--;
  };

  return objective({
    type: 'escort', reward: 300, noun: 'the cargo blimp', needsEnemies: true, par: Infinity, blimp, dock,
    title: pick(['Escort The Cargo Blimp', 'Special Delivery', 'Blimp Bodyguard']),
    desc: `A cargo blimp has to cross the land to the green drop-off ring. Raiders will dive at it. A raider that glows red and draws a red line is about to dive: shoot it first. The blimp waits for you.`,
    caps: new Set(['easier', 'teleport']),
    signText: ['THE BLIMP', 'NEEDS YOU →'],
    hints: ['Red glow and a red line: that raider dives next. Shoot it first.', 'Stay close: the blimp stops when you wander off.', 'Only one raider dives at a time.'],
    health: () => hp, // (tests)
    hurtBy: (n) => { hp = Math.max(0, hp - n); }, // (tests)
    // The raider about to dive, then the nearest raider near the blimp, then the blimp.
    target() {
      if (diver && !diver.dead) return diver.pos;
      let best = null, bd = 260 ** 2;
      for (const e of alive()) { const d = e.pos.distanceToSquared(blimp.position); if (d < bd) { bd = d; best = e; } }
      return best ? best.pos : blimp.position;
    },
    onUpdate(dt, G) {
      if (diver?.dead) { diver = null; gapT = S.gap; }
      for (const e of raiders) if (e.dead && !e.counted) { e.counted = true; dropWarn(G, e); if (!e.hitBlimp) shot++; }
      gapT -= dt;
      hurt = Math.max(0, hurt - dt * 2.5);
      // The blimp: along its route at a steady pace, waiting while you're far; up and down with the ground.
      const far = G.player.pos.distanceTo(blimp.position) > S.wait;
      if (far !== waiting) { waiting = far; if (far) G.ui.notify('The blimp stopped to wait for you.', 'warn', 3, 0); }
      const to = _a.subVectors(end, blimp.position).setY(0), dist = to.length();
      const y0 = blimp.position.y;
      if (!waiting && dist > 1) blimp.position.addScaledVector(to.normalize(), Math.min(dist, S.speed * dt));
      const p = blimp.position, look = _b.copy(p).addScaledVector(dir, 60);
      const want = Math.max(height(p.x, p.z), height(look.x, look.z));
      p.y += (want - p.y) * (1 - Math.exp(-dt * 0.8));
      dressBlimp(blimp, this.t, dt, (p.y - y0) / Math.max(dt, 1e-3), hurt, hp / S.hp);
      if (hp < S.hp * 0.5 && Math.random() < dt * (hp < S.hp * 0.25 ? 14 : 6)) G.fx.emit(_b.copy(p).add(_a.set(rand(-4, 4), 4, rand(-12, 12))), 1, { colors: hp < S.hp * 0.25 ? ['#ff8a1f', '#555555'] : ['#666666', '#888888'], speed: 4, life: 1.6, size: 9, up: 10 });
      bar.position.set(p.x, p.y + 24 + blimp.userData.body.position.y, p.z);
      setBar(bar, hp / S.hp);
      if (dist < 400) dock.position.y += (p.y - dock.position.y) * (1 - Math.exp(-dt)); // the ring meets the blimp
      spinRing(dock, dt, this.t);
      anim(dock, dt);
      // Raiders: a new one every few seconds, never more than `alive` at once.
      spawnT -= dt;
      if (left > 0 && spawnT <= 0 && alive().length < S.alive) { spawn(); spawnT = rand(...S.every); }
      const pct = Math.round((hp / S.hp) * 100);
      this.progress = `🎈 Blimp ${pct}% · ${Math.round(dist)} m to go · ${shot} raider${shot === 1 ? '' : 's'} shot`;
      G.ui.bossBar({ name: 'Cargo Blimp', icon: '🎈', hp, maxHp: S.hp, note: waiting ? 'waiting for you' : '' });
      if (hp <= 0) {
        for (let k = 0; k < 3; k++) G.fx.explosion(_b.copy(p).add(_a.set(rand(-8, 8), rand(-6, 6), rand(-16, 16))));
        G.audio.explode();
        G.ui.notify('The cargo blimp went down. The raiders got the crates.', 'bad', 4, 1);
        return 'fail';
      }
      if (dist < 6) { G.fx.confetti(p); return 'done'; }
      return null;
    },
    easier() {
      hp = Math.min(S.hp, hp + 35);
      left = Math.max(0, left - 2);
      return 'The blimp patched its hull (+35), and two raiders gave up. Fewer raiders, more cargo.';
    },
    teleport(G) {
      const at = inFront(G, 200);
      blimp.position.set(at.x, height(at.x, at.z), at.z);
    },
    dispose(G) {
      G.ui.bossBar(null);
      for (const e of raiders) { dropWarn(G, e); if (!e.dead) E.removeEnemy(e); }
      G.scene.remove(blimp, bar, dock);
      disposeTree(blimp); disposeTree(bar); disposeTree(dock);
    },
  });
}
