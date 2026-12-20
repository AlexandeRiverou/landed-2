// Skydiver drops: a landing zone is painted on the ground with a glowing drop window above it. Fly through the
// window and press FIRE to send a skydiver out the door; they keep some of the plane's speed, free-fall, pop a
// striped canopy and drift with the wind (the windsock shows which way) onto the target. Rings score 3 / 2 / 1.
// Reach the goal in points with three jumpers; a spare or two volunteer if you fall short.
import * as THREE from 'three';
import { pick, rand } from './texts.js';
import { objective, pointAhead, groundAt, inFront, anim, moveToward } from './objectives.js';
import { disposeTree } from './models.js';
import { waterLine } from './world.js';

export const SKYDIVE = {
  R: 30,                      // target radius (m): bullseye inside 0.2 R, inner ring 0.5 R, outer ring R
  rings: [[0.2, 3, 'BULLSEYE!'], [0.5, 2, 'NICE!'], [1, 1, 'ON THE TARGET']],
  bonus: [0, 5, 12, 25],      // score per landing by points (modest: a drop can't be farmed)
  window: 110,                // the drop window: this far from the centre, horizontally (m)
  minH: 45, maxH: 260,        // and this high above the target (m)
  carry: 0.5,                 // the share of the plane's speed a jumper leaves with
  freeFall: 1.2,              // seconds before the canopy opens
  sink: 9,                    // descent under canopy (m/s)
  wind: [0.8, 1.6],           // m/s, one direction per drop zone
  jumpers: 3, spares: 3, goal: 3,
  cooldown: 0.8,              // seconds between jumps
};

const SUITS = ['#ff4d6d', '#3ad8ff', '#ffd23a', '#7cff6b', '#c38bff'];
const CANOPIES = [['#ff3a4a', '#ffffff'], ['#3a8bff', '#ffd23a'], ['#ff9a3a', '#7a3aff'], ['#2fd38a', '#ffffff'], ['#ff4dc4', '#3ad8ff']];
const basic = (color, o = {}) => new THREE.MeshBasicMaterial({ color, ...o });
const lambert = (color, o = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...o });

// The landing zone: scoring rings, a pulsing drop window above it, a windsock, flags and a small cheering crowd.
function makeZone(R) {
  const g = new THREE.Group();
  const bands = [['#ffffff', 1, 0.5], ['#ff3a4a', 0.5, 0.2], ['#ffd23a', 0.2, 0]];
  bands.forEach(([c, r1, r0], k) => {
    const m = new THREE.Mesh(new THREE.RingGeometry(R * r0, R * r1, 48), basic(c, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 - k }));
    m.rotation.x = -Math.PI / 2; m.position.y = 0.06 * k;
    g.add(m);
  });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.9, 6, 48), basic('#ff3a4a'));
  rim.rotation.x = Math.PI / 2; rim.position.y = 0.4;
  g.add(rim);
  // A cross on the bullseye, so it reads from 200 m up.
  for (const a of [0, Math.PI / 2]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(R * 0.36, 0.2, 1.6), basic('#1a1a2e'));
    bar.rotation.y = a; bar.position.y = 0.3;
    g.add(bar);
  }
  // The drop window: a tall translucent column with two spinning halo rings marking the band to jump from.
  const winMat = basic('#7cff9a', { transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
  const win = new THREE.Mesh(new THREE.CylinderGeometry(SKYDIVE.window, SKYDIVE.window, SKYDIVE.maxH - SKYDIVE.minH, 32, 1, true), winMat);
  win.position.y = (SKYDIVE.minH + SKYDIVE.maxH) / 2;
  const sky = new THREE.Group(); // the window keeps its heights when the zone grows (counter-scaled in y)
  sky.add(win);
  g.add(sky);
  const halos = [SKYDIVE.minH, SKYDIVE.minH + 90].map((y, k) => {
    const h = new THREE.Mesh(new THREE.TorusGeometry(SKYDIVE.window, 1.4, 6, 64), basic(k ? '#ffffff' : '#7cff9a', { transparent: true, opacity: 0.7 }));
    h.rotation.x = Math.PI / 2; h.position.y = y;
    sky.add(h);
    return h;
  });
  // Windsock: pole, a cone that swings to the wind and flutters.
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 22, 6), lambert('#dddddd'));
  pole.position.set(R + 8, 11, 0);
  const sock = new THREE.Group();
  sock.position.set(R + 8, 21, 0);
  const sockBody = new THREE.Group();
  for (let k = 0; k < 4; k++) {
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(2.4 - k * 0.45, 2.4 - (k + 1) * 0.45, 2.6, 8, 1, true), lambert(k % 2 ? '#ffffff' : '#ff7a1a', { side: THREE.DoubleSide }));
    seg.rotation.z = -Math.PI / 2; seg.position.x = 1.3 + k * 2.6;
    sockBody.add(seg);
  }
  sock.add(sockBody);
  g.add(pole, sock);
  // Pennant flags around the rim.
  const flags = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const f = new THREE.Group();
    f.position.set(Math.cos(a) * (R + 3), 0, Math.sin(a) * (R + 3));
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 8, 4), lambert('#ffffff'));
    st.position.y = 4;
    const cloth = new THREE.Mesh(new THREE.ConeGeometry(1.4, 4, 3), lambert(SUITS[k % SUITS.length]));
    cloth.rotation.z = -Math.PI / 2; cloth.position.set(2, 7, 0);
    f.add(st, cloth);
    g.add(f);
    flags.push(cloth);
  }
  // The crowd: a few bobbing fans by the windsock side who jump when a jumper lands well.
  const crowd = [];
  for (let k = 0; k < 9; k++) {
    const a = -0.5 + (k / 8) * 1.0, r = R + 14 + (k % 3) * 3;
    const fan = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 3, 6), lambert(SUITS[(k + 2) % SUITS.length]));
    body.position.y = 1.5;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.9, 6, 5), lambert('#f2c79a'));
    head.position.y = 3.6;
    fan.add(body, head);
    fan.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    g.add(fan);
    crowd.push({ fan, phase: k * 0.7, base: 0 });
  }
  g.userData = { sky, winMat, halos, sock, sockBody, flags, crowd, cheer: 0 };
  return g;
}

// A skydiver: helmet, suit, limbs, a striped canopy (hidden until it opens) and the lines down to the harness.
function makeJumper(k) {
  const g = new THREE.Group();
  const suit = lambert(SUITS[k % SUITS.length]);
  const body = new THREE.Group();
  const torso = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 0.9), suit);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.62, 8, 6), lambert('#ffffff'));
  head.position.y = 1.6;
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.35, 0.2), basic('#1a1a2e'));
  visor.position.set(0, 1.62, 0.55);
  const limb = (x, y, len, w) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, len, w), suit); m.geometry.translate(0, -len / 2, 0); m.position.set(x, y, 0); body.add(m); return m; };
  body.add(torso, head, visor);
  const arms = [limb(-0.85, 0.95, 1.8, 0.4), limb(0.85, 0.95, 1.8, 0.4)];
  const legs = [limb(-0.4, -1.1, 2, 0.5), limb(0.4, -1.1, 2, 0.5)];
  g.add(body);
  const canopy = new THREE.Group();
  const [c1, c2] = CANOPIES[k % CANOPIES.length];
  for (let s = 0; s < 8; s++) {
    const seg = new THREE.Mesh(new THREE.SphereGeometry(6, 4, 4, (s / 8) * Math.PI * 2, Math.PI / 4, 0, Math.PI * 0.42), lambert(s % 2 ? c1 : c2, { side: THREE.DoubleSide }));
    canopy.add(seg);
  }
  canopy.children.forEach((m) => { m.position.y = 0; });
  canopy.position.y = 7.5;
  const pts = [];
  for (let s = 0; s < 8; s++) { const a = (s / 8) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * 5.4, 2.4, Math.sin(a) * 5.4), new THREE.Vector3(0, -6.5, 0)); }
  const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7 }));
  canopy.add(lines);
  canopy.scale.setScalar(0.01);
  canopy.visible = false;
  g.add(canopy);
  g.userData = { body, arms, legs, canopy };
  return g;
}

export function mkSkydive(G) {
  const S = SKYDIVE;
  let spot = pointAhead(G, 520, 700, 0.7);
  for (let k = 0; k < 20 && !G.enemies.isGentleGround(spot.x, spot.z); k++) spot = pointAhead(G, 520, 700, 0.7);
  const zone = makeZone(S.R);
  zone.position.set(spot.x, groundAt(G, spot.x, spot.z) + 0.6, spot.z);
  G.scene.add(zone);
  const ang = rand(0, Math.PI * 2);
  const wind = new THREE.Vector3(Math.cos(ang), 0, Math.sin(ang)).multiplyScalar(rand(...S.wind));
  const jumpers = [];
  let goal = S.goal, points = 0, left = S.jumpers, spares = S.spares, held = false, cd = 0, warnedAt = -9, finish = 0;
  const tgt = new THREE.Vector3();
  const above = () => G.player.pos.y - zone.position.y;
  const inWindow = () => {
    const p = G.player.pos, d = Math.hypot(p.x - zone.position.x, p.z - zone.position.z);
    return { d, h: above(), ok: d < S.window * zone.scale.x && above() >= S.minH && above() <= S.maxH };
  };

  const release = (G) => {
    const p = G.player;
    const j = makeJumper(S.jumpers + S.spares - left - spares);
    j.position.copy(p.pos).addScaledVector(p.up, -2.5);
    G.scene.add(j);
    const v = p.forward.clone().multiplyScalar(p.speed * S.carry);
    v.y = Math.min(v.y, 0) - 2;
    jumpers.push({ g: j, v, t: 0, state: 'free', spin: rand(-2, 2), opened: 0 });
    left--;
    cd = S.cooldown;
    G.audio.whoosh();
    G.ui.notify(pick(['Geronimooo!', 'Jumper away!', 'See you on the ground!', 'Wheee!']), 'info', 1.5, 0);
  };

  const land = (G, J) => {
    const d = Math.hypot(J.g.position.x - zone.position.x, J.g.position.z - zone.position.z) / (S.R * zone.scale.x);
    const ring = S.rings.find(([r]) => d <= r);
    const got = ring ? ring[1] : 0;
    const water = !ring && G.terrain.surfaceHeight(J.g.position.x, J.g.position.z) < waterLine();
    points += got;
    J.state = 'landed'; J.t = 0; J.score = got;
    G.score += S.bonus[got];
    G.fx.popText(J.g.position.clone().setY(J.g.position.y + 6), ring ? `${ring[2]} +${got}` : water ? 'SPLASH' : 'MISSED');
    if (got === 3) { G.fx.confetti(J.g.position); G.audio.success(); zone.userData.cheer = 2.5; }
    else if (got) { G.fx.sparkle(J.g.position, '#ffd23a'); G.audio.ding(1 + got * 0.1); zone.userData.cheer = 1.2; }
    else if (water) G.fx.splash(J.g.position);
    else G.fx.dirt?.(J.g.position);
    this_.progressed = true;
  };

  let this_ = null;
  const obj = objective({
    type: 'skydive', reward: 170, noun: 'the drop zone',
    title: pick(['Skydiver Drops', 'Green Light, Go!', 'Bullseye From Above', 'Jump Master']),
    desc: `Fly through the glowing drop window over the target and press FIRE to drop a skydiver. Score ${goal} points: bullseye 3, red ring 2, white ring 1. Mind the windsock.`,
    caps: new Set(['grow', 'approach', 'teleport', 'easier']),
    signText: ['DROP ZONE', 'THAT WAY →'],
    hints: [
      'Press FIRE a little BEFORE you reach the target: jumpers keep some of your speed.',
      'The windsock points where the wind blows. Drop upwind and let it carry them in.',
      `Jump between ${S.minH} and ${S.maxH} m above the target. Lower means less drift.`,
    ],
    target() {
      if (!jumpers.some((J) => J.state !== 'landed')) return tgt.set(zone.position.x, zone.position.y + S.minH + 40, zone.position.z);
      return tgt.copy(zone.position).setY(zone.position.y + 10);
    },
    onUpdate(dt, G) {
      const u = zone.userData, p = G.player;
      anim(zone, dt);
      if (zone.userData.tpos) zone.userData.tpos.y = groundAt(G, zone.userData.tpos.x, zone.userData.tpos.z) + 0.6;
      // The drop zone is alive: the window glows (brighter when you're in it), halos spin, sock and flags flutter.
      u.sky.scale.set(1, 1 / zone.scale.x, 1);
      const w = inWindow();
      u.winMat.opacity = w.ok && left > 0 ? 0.22 + Math.sin(this.t * 8) * 0.06 : 0.1 + Math.sin(this.t * 2) * 0.03;
      u.winMat.color.set(w.ok && left > 0 ? '#7cff9a' : '#9adfff');
      u.halos.forEach((h, k) => { h.rotation.z += dt * (k ? -0.4 : 0.6); h.position.y = (k ? S.minH + 90 : S.minH) + Math.sin(this.t * 1.5 + k) * 3; });
      const wa = Math.atan2(-wind.z, wind.x), gust = 1 + Math.sin(this.t * 1.3) * 0.15;
      u.sock.rotation.y = wa + Math.sin(this.t * 2.1) * 0.12;
      u.sockBody.rotation.z = -0.25 + (wind.length() / S.wind[1]) * 0.22 * gust;
      u.sockBody.children.forEach((s, k) => { s.rotation.x = Math.sin(this.t * 7 + k) * 0.15 * (k + 1) / 4; });
      u.flags.forEach((f, k) => { f.parent.rotation.y = wa + Math.sin(this.t * 3 + k) * 0.25; f.scale.y = 1 + Math.sin(this.t * 9 + k) * 0.12; });
      u.cheer = Math.max(0, u.cheer - dt);
      for (const c of u.crowd) c.fan.position.y = Math.abs(Math.sin(this.t * (u.cheer > 0 ? 9 : 2.5) + c.phase)) * (u.cheer > 0 ? 2.2 : 0.35);

      // Jumping: a press of FIRE inside the window (one per press, a short gap between jumpers).
      cd = Math.max(0, cd - dt);
      const fire = !!G.fireHeld, press = fire && !held;
      held = fire;
      if (press && left > 0 && !p.dead && !p.landed && cd <= 0) {
        if (w.ok) release(G);
        else if (this.t - warnedAt > 2.5) {
          warnedAt = this.t;
          G.ui.notify(w.d >= S.window * zone.scale.x ? 'Not yet! Wait for the green drop window over the target.' : w.h < S.minH ? 'Too low for a parachute! Climb a bit first.' : 'Too high! The jumper wants to land today.', 'warn', 2.2, 0);
        }
      }

      // The jumpers: free fall (arms out, a slow tumble), then the canopy pops and they drift in on the wind.
      for (const J of jumpers) {
        const ud = J.g.userData;
        J.t += dt;
        if (J.state === 'free') {
          J.v.y = Math.max(J.v.y - 9.8 * dt, -40);
          const k = Math.exp(-dt * 0.8); J.v.x *= k; J.v.z *= k;
          J.g.rotation.y += J.spin * dt;
          ud.body.rotation.x = THREE.MathUtils.lerp(ud.body.rotation.x, -Math.PI / 2, 1 - Math.exp(-dt * 4)); // belly to earth
          ud.arms.forEach((a, s) => { a.rotation.z = (s ? 1 : -1) * (2.2 + Math.sin(J.t * 14) * 0.12); });
          ud.legs.forEach((l, s) => { l.rotation.z = (s ? 1 : -1) * 0.35; l.rotation.x = Math.sin(J.t * 10 + s) * 0.1; });
          if (J.t >= S.freeFall) { J.state = 'open'; J.t = 0; ud.canopy.visible = true; G.audio.pop(); }
        } else if (J.state === 'open') {
          J.opened = Math.min(1, J.opened + dt * 2.2);
          const o = J.opened, pop = o < 1 ? 1 + Math.sin(o * Math.PI) * 0.25 : 1;
          ud.canopy.scale.set(o * pop, Math.max(0.01, o), o * pop);
          J.v.y += (-S.sink - J.v.y) * (1 - Math.exp(-dt * 3));
          const k = 1 - Math.exp(-dt * 1.5);
          J.v.x += (wind.x - J.v.x) * k; J.v.z += (wind.z - J.v.z) * k;
          ud.body.rotation.x = THREE.MathUtils.lerp(ud.body.rotation.x, 0, 1 - Math.exp(-dt * 5)); // upright
          ud.arms.forEach((a, s) => { a.rotation.z = (s ? 1 : -1) * 2.8; });
          ud.legs.forEach((l, s) => { l.rotation.z = 0; l.rotation.x = Math.sin(J.t * 3 + s * Math.PI) * 0.25; });
          J.g.rotation.y += J.spin * 0.15 * dt;
          J.g.rotation.z = Math.sin(J.t * 1.8) * 0.12; // the swing under the canopy
          J.g.rotation.x = Math.cos(J.t * 1.4) * 0.08;
        } else {
          // Landed: the canopy flops over and deflates, they wave (or sulk), then pack up and go.
          ud.canopy.scale.y = Math.max(0.05, ud.canopy.scale.y - dt * 1.5);
          ud.canopy.position.y = Math.max(0.5, ud.canopy.position.y - dt * 6);
          ud.canopy.rotation.z = Math.min(1.3, ud.canopy.rotation.z + dt * 1.2);
          J.g.rotation.set(0, J.g.rotation.y, 0);
          ud.arms.forEach((a, s) => { a.rotation.z = J.score ? (s ? 1 : -1) * (2.6 + Math.sin(J.t * 12) * 0.4) : (s ? 1 : -1) * 0.2; });
          if (J.t > 4) { J.gone = true; G.scene.remove(J.g); disposeTree(J.g); }
          continue;
        }
        J.g.position.addScaledVector(J.v, dt);
        const floor = groundAt(G, J.g.position.x, J.g.position.z) + 2.6;
        if (J.g.position.y <= floor) { J.g.position.y = floor; land(G, J); }
      }
      for (let k = jumpers.length - 1; k >= 0; k--) if (jumpers[k].gone) jumpers.splice(k, 1);

      const falling = jumpers.filter((J) => J.state !== 'landed').length;
      // The goal reached: a moment to watch the last one wave before the objective wraps up.
      if (points >= goal && !falling) { finish += dt; if (finish >= 1.5) return 'done'; } else finish = 0;
      if (left === 0 && !falling && points < goal) {
        if (spares <= 0) { G.ui.notify('Out of jumpers! They all went home to practise.', 'bad', 3); return 'fail'; }
        spares--; left++;
        G.ui.notify(pick(['A spare jumper volunteered. Make it count!', 'One more jumper found hiding in the back.']), 'info', 2.5, 0);
      }
      this.progress = `🪂 ${points} / ${goal} pts · ${left} jumper${left === 1 ? '' : 's'} left · 💨 ${wind.length().toFixed(1)} m/s${w.ok && left > 0 ? ' · GREEN LIGHT: FIRE!' : ''}`;
      return null;
    },
    grow(f) { zone.userData.tscale = Math.min((zone.userData.tscale || 1) * f, 2); },
    approach(G, f) { moveToward(G, zone, f, 0); },
    teleport(G) { const p = inFront(G, 320); zone.userData.tpos = null; zone.position.set(p.x, groundAt(G, p.x, p.z) + 0.6, p.z); },
    easier() { goal = Math.max(2, goal - 1); wind.multiplyScalar(0.5); spares++; return `The wind calmed down and the goal is now ${goal} points. The jumpers are relieved.`; },
    dispose(G) { G.scene.remove(zone); disposeTree(zone); for (const J of jumpers) { G.scene.remove(J.g); disposeTree(J.g); } jumpers.length = 0; },
  });
  this_ = obj;
  // For tests and the developer menu: the live state.
  Object.defineProperty(obj, 'skydive', { value: { zone, wind, jumpers, get points() { return points; }, get left() { return left; }, get goal() { return goal; }, set goal(v) { goal = v; }, get spares() { return spares; } } });
  return obj;
}
