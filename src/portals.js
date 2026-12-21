// Secret portals and the Prism Vault. Play earns a portal: a boss beaten, or PORTAL.need objectives done in one
// flight. Up to PORTAL.max a flight (David, Dec 20: more secret gates): after one is used or missed, another boss or
// PORTAL.more objectives earn the next, and each opens a harder trial (TRIALS) that pays a little more. Then a glowing ring opens somewhere hidden ahead (low, behind a peak or up high, like the hidden finds) for
// PORTAL.life s. Fly through it and you're warped to the Prism Vault: a short course of prisms weaving between crystal
// spires over a glowing floor, against the clock. When the clock runs out, every star is taken, you bump into the floor
// or a spire, or you stray off the course, the vault sends you back to the ring you went in by, heading the same way.
//
// David's rule (Dec 10): a bonus world must never be an easy way to get coins without properly playing. So:
//   - prisms pay score only;
//   - hangar coins only for a clean clear (every star, before the clock, without a bump): VAULT.coin, 3 since
//     David's Dec 11 ask, shown big at the end of the run;
//   - at most PORTAL.max portals per flight (so at most 3 + 3 + 4 = 10 coins, and only for three clean clears of ever
//     harder trials), each earned by real play; never in Boss Rush or Flight School, and a dev-menu "Complete
//     objective" earns nothing.
//
// While you're in the vault the world holds still (main.js steps only the plane, this module, the camera and the HUD)
// and the vault is drawn instead of the world: its own scene, lit on its own. Terrain asks for the ground and roof are
// answered by the vault (terrain.js), and the plane bumps rather than crashes on its floor (player.js).
import * as THREE from 'three';
import { world } from './world.js';
import { rand } from './texts.js';

export const PORTAL = {
  need: 3,       // objectives done in one flight (not forced) that earn the first portal; a boss beaten earns it at once
  more: 5,       // after a portal is used or missed: objectives (or a boss) that earn the next one
  max: 3,        // portals a flight, one per trial in TRIALS
  delay: 6,      // s after earning it before it opens: the success banner goes first
  life: 90,      // s it stays open; missed, it closes, and that was this flight's portal
  R: 9,          // ring radius (m); fly through its middle, within R - 1
  hint: 280,     // m: within this, one "something hums nearby" line
  hum: 220,      // m: within this it hums now and then, more often closer
};
export const VAULT = {
  stars: 22,     // on the course
  gap: 46,       // m between stars
  lead: 230,     // m from where you arrive to the first star: room to settle in after the countdown
  ready: 3,      // s of "3, 2, 1, GO!" before the clock starts
  starR: 7,      // m: pickup radius
  time: 32,      // s on the clock
  starPts: 25,   // score per star
  clearPts: 400, // score bonus for a clean clear
  coin: 3,       // hangar coins for a clean clear (never more)
  cheer: 2.6,    // s the clean-clear coin callout holds before the vault sends you back
  floor: 400,    // m: the vault floor's height
  fly: 70,       // m: the course's mean height over the floor
  leave: 260,    // m off the course: the vault lets you go
  spires: 30,    // crystal spires beside the course
  flash: 0.6,    // s of white flash on the way in and out
};
// The vault's trials, one per portal of a flight, in this order: each harder than the last (smaller prisms, a tighter
// line, closer spires, less time) and worth a little more. Fair: the first few prisms always weave gently, spires
// never stand on the line, and the clock leaves slack at cruising speed (the smoke test checks the pace each needs).
export const TRIALS = [
  { id: 'prism', name: 'Prism Run', line: 'take every prism', stars: VAULT.stars, gap: VAULT.gap, starR: VAULT.starR, time: VAULT.time, coin: VAULT.coin, path: 'weave', spireOff: [16, 60], ring: '#9b6bff' },
  { id: 'needle', name: 'Needle Run', line: 'thread the small prisms', stars: 18, gap: 50, starR: 5, time: 30, coin: 3, path: 'needle', spireOff: [13, 40], ring: '#ff7ad9' },
  { id: 'corkscrew', name: 'Corkscrew', line: 'follow the spiral', stars: 20, gap: 46, starR: 6, time: 30, coin: 4, path: 'corkscrew', spireOff: [14, 50], ring: '#ffc24a' },
];

const Y = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _f = new THREE.Vector3();
const VIOLET = '#9b6bff', CYAN = '#6ff6ff';

export class Portals {
  constructor(G) {
    this.G = G;
    this.trials = TRIALS;  // for tests
    this.off = false;     // tests: no portal while other systems are being measured
    this.portal = null;   // { pos, normal, mesh, t, life, hinted }
    this.active = false;  // in the vault
    this.vault = null;    // the run in the vault (see enter)
    this.scene = null;    // the vault's own scene, built on first use
    this.flash = 0;
    this.buildDom();
    this.resetRun();
  }

  // ---------- earning ----------

  // A fresh flight: no portal earned yet, none open, and out of the vault.
  resetRun() {
    if (this.active) this.exit('reset');
    this.closePortal();
    this.done = 0;          // objectives done this flight (not forced)
    this.earned = false;    // a portal is earned and not yet used or missed (pending, open or in the vault)
    this.gates = 0;         // portals earned this flight (at most PORTAL.max); the next trial is TRIALS[gates - 1]
    this.pending = -1;      // s until it opens; -1: nothing waiting
    this.last = null;       // the last vault run's result, for tests and the HUD
  }

  // Can this flight earn a portal at all? Not in Boss Rush or Flight School, and not while switched off (tests switch
  // hidden finds off while they measure other systems; no surprise portals then either).
  allowed() {
    const G = this.G;
    return !this.off && !G.finds?.off && !G.rush?.on && !G.campaign?.on && !G.objectives?.current?.lesson;
  }

  // objectives.js complete(): count real play. A boss earns a portal at once; otherwise PORTAL.need objectives earn the
  // first, and PORTAL.more each one after.
  objective(obj, forced) {
    if (forced || this.earned || this.gates >= PORTAL.max || !obj || obj.lesson || !this.allowed()) return;
    this.done++;
    if (obj.type === 'boss' || this.done >= (this.gates ? PORTAL.more : PORTAL.need)) this.earn();
  }

  earn() {
    if (this.earned || this.gates >= PORTAL.max) return;
    this.earned = true;
    this.gates++;
    this.pending = PORTAL.delay;
  }

  // The trial behind this flight's current (or last) portal.
  trial() { return TRIALS[Math.min(TRIALS.length, Math.max(1, this.gates)) - 1]; }

  // A portal used or missed: count afresh toward the next one, if this flight has one left.
  spent() {
    this.earned = false;
    this.done = 0;
  }

  // ---------- the portal in the world ----------

  // Open it now, hidden ahead (or at pos, facing your way). Developer menu and tests can force it.
  open(pos = null) {
    const G = this.G, p = G.player;
    this.closePortal();
    this.pending = -1;
    if (!this.earned) { this.earned = true; this.gates = Math.min(PORTAL.max, this.gates + 1); } // developer menu
    let at = pos;
    if (!at) {
      at = G.finds.hidingSpot().pos;
      const g = G.terrain.surfaceHeight(at.x, at.z, at.y), roof = G.terrain.ceilingHeight(at.x, at.z, at.y);
      at.y = Math.max(at.y, g + PORTAL.R + 4);
      if (at.y > roof - PORTAL.R - 4) at.y = (g + roof) / 2;
    }
    // It faces you: the ring stands upright across your line, so flying on at it goes through.
    const normal = _f.copy(p.forward).setY(0);
    if (normal.lengthSq() < 1e-6) normal.set(0, 0, -1);
    normal.normalize();
    const mesh = this.ringMesh(), T = this.trial();
    mesh.userData.ring.material.color.set(T.ring); // each trial's ring has its own colour
    mesh.position.copy(at);
    mesh.lookAt(_v.copy(at).add(normal));
    G.scene.add(mesh);
    this.portal = { pos: mesh.position, normal: normal.clone(), mesh, t: 0, life: PORTAL.life, hinted: false, hum: 0, side: null };
    const which = this.gates > 1 ? `Secret portal ${this.gates} of ${PORTAL.max}: the ${T.name}!` : 'You earned a secret portal!';
    G.ui.notify(`🌀 ${which} It's hidden out there: low, behind a peak or up high. It closes in ${PORTAL.life} s.`, 'good', 5, 1);
    G.audio.sparkle();
    return this.portal;
  }

  closePortal() {
    if (!this.portal) return;
    this.G.scene.remove(this.portal.mesh);
    this.portal = null;
  }

  ringMesh() {
    if (!this.ringProto) {
      const g = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.TorusGeometry(PORTAL.R, 0.9, 10, 48), new THREE.MeshBasicMaterial({ color: VIOLET }));
      const rim = new THREE.Mesh(new THREE.TorusGeometry(PORTAL.R + 1.3, 0.25, 6, 48), new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0.7 }));
      const swirl = new THREE.Mesh(new THREE.CircleGeometry(PORTAL.R - 0.6, 48), new THREE.MeshBasicMaterial({
        map: swirlTexture(), transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      // Little shards orbit the ring, so it reads as alive from far off.
      const shards = new THREE.Group();
      const sg = new THREE.OctahedronGeometry(0.9, 0), sm = new THREE.MeshBasicMaterial({ color: '#d9c8ff' });
      for (let i = 0; i < 8; i++) {
        const s = new THREE.Mesh(sg, sm), a = (i / 8) * Math.PI * 2;
        s.position.set(Math.cos(a) * (PORTAL.R + 3), Math.sin(a) * (PORTAL.R + 3), 0);
        shards.add(s);
      }
      g.add(ring, rim, swirl, shards);
      Object.assign(g.userData, { swirl, shards, rim, ring });
      this.ringProto = g;
    }
    return this.ringProto;
  }

  updatePortal(dt) {
    const G = this.G, p = G.player, P = this.portal;
    if (!P) {
      if (this.pending >= 0 && this.allowed() && !p.dead && !world.underwater) {
        this.pending -= dt;
        if (this.pending < 0) this.open();
      }
      return;
    }
    P.t += dt;
    P.life -= dt;
    const u = P.mesh.userData;
    u.swirl.rotation.z -= dt * 2.4;
    u.shards.rotation.z += dt * 0.7;
    u.rim.scale.setScalar(1 + 0.05 * Math.sin(P.t * 4));
    if (P.life <= 0 || world.underwater) {
      this.closePortal();
      this.spent();
      G.ui.notify(this.gates < PORTAL.max ? '🌀 The secret portal closed. Beat a boss or keep finishing objectives to earn another.' : '🌀 The secret portal closed. That was this flight\'s last one.', 'info', 3);
      return;
    }
    const d = p.pos.distanceTo(P.pos);
    if (d < PORTAL.hint && !P.hinted) { P.hinted = true; G.ui.notify('🌀 Something hums nearby. A portal?', 'info', 3, 1); }
    if (d < PORTAL.hum) {
      P.hum -= dt;
      if (P.hum <= 0) { P.hum = 0.4 + (d / PORTAL.hum) * 1.4; G.audio.tone(220 + (1 - d / PORTAL.hum) * 160, 0.35, { type: 'sine', vol: 0.06 }); }
    }
    // Through it: you crossed the ring's plane this frame, inside the ring.
    const now = _v.copy(p.pos).sub(P.pos).dot(P.normal), was = _w.copy(p.prevPos).sub(P.pos).dot(P.normal);
    if (Math.sign(now) !== Math.sign(was) || now === 0) {
      _v.copy(p.pos).sub(P.pos);
      const across = _v.addScaledVector(P.normal, -now).length();
      if (across < PORTAL.R - 1) this.enter();
    }
  }

  // ---------- the Prism Vault ----------

  // Warp in (to this flight's trial, or the one given: developer menu, tests): keep where you were, build the course ahead of you, and put the plane at its start.
  enter(trial = null) {
    const G = this.G, p = G.player;
    if (this.active) return;
    if (!this.scene) this.buildScene();
    const back = { pos: (this.portal?.pos || p.pos).clone(), quat: p.quat.clone(), speed: p.speed };
    this.closePortal();
    this.pending = -1; // (developer menu: straight in while one waits to open)
    const T = trial || this.trial();
    const yaw = Math.atan2(-p.forward.x, -p.forward.z);
    const origin = new THREE.Vector3(p.pos.x, VAULT.floor + VAULT.fly, p.pos.z);
    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)), side = new THREE.Vector3(-fwd.z, 0, fwd.x);
    this.vault = { T, back, origin, fwd, side, t: 0, ready: VAULT.ready, count: 0, time: T.time, got: 0, bumped: false, ended: null, endT: 0, score: 0 };
    this.root.position.set(origin.x, 0, origin.z);
    this.layCourse();
    this.active = true;
    this.scene.add(p.model.group);
    p.pos.copy(origin);
    p.prevPos.copy(origin);
    p.quat.setFromAxisAngle(Y, yaw);
    p.updateAxes();
    Object.assign(p, { maneuver: null, landed: null, dodging: false, speed: Math.max(p.speed, p.baseSpeed) });
    p.gust?.set(0, 0, 0); p.wind?.set(0, 0, 0); p.gale?.set(0, 0, 0);
    if (G.camPeek) G.camPeek.w = 0;
    if (G.finds.pip) G.finds.pip.style.display = 'none'; // the hidden-find marker points into the world
    this.flash = G.comfort?.reducedMotion ? 0 : 1;
    this.hud.style.display = 'block';
    document.body.classList.add('in-vault'); // the world's objective card steps aside (style.css)
    this.refreshHud();
    G.audio.zap(); G.audio.sparkle();
    G.ui.notify(`💎 PRISM VAULT · ${T.name.toUpperCase()}: take all ${T.stars} prisms in ${T.time} s without a bump for 🪙 ${T.coin} hangar coins.`, 'good', 4, 1);
  }

  // The course: stars every T.gap m on a line ahead (its shape set by the trial), and crystal spires beside it (never
  // on it).
  layCourse() {
    const V = this.vault, T = V.T, n = T.stars, pts = [];
    const ph = [rand(0, 6), rand(0, 6), rand(0, 6)], amp = rand(38, 55), sgn = Math.random() < 0.5 ? -1 : 1;
    for (let i = 0; i < n; i++) {
      const along = VAULT.lead + i * T.gap;
      const k = Math.min(1, (i + 1) / 5); // the first few stars weave gently: time to find the line
      let lat, up;
      if (T.path === 'needle') { // quicker, narrower swings, up and down too
        lat = k * sgn * (30 * (Math.sin(i * 0.6 + ph[0]) - Math.sin(ph[0])) + 10 * (Math.sin(i * 0.23 + ph[1]) - Math.sin(ph[1])));
        up = k * 20 * (Math.sin(i * 0.7 + ph[2]) - Math.sin(ph[2]));
      } else if (T.path === 'corkscrew') { // round and round: side to side and up and down a quarter turn apart
        const a = i * 0.45;
        lat = k * sgn * 32 * Math.sin(a);
        up = k * 28 * (1 - Math.cos(a));
      } else {
        lat = k * sgn * (amp * (Math.sin(i * 0.42 + ph[0]) - Math.sin(ph[0])) + 18 * (Math.sin(i * 0.19 + ph[1]) - Math.sin(ph[1])));
        up = 26 * Math.sin(i * 0.5 + ph[2]) - 26 * Math.sin(ph[2]) * Math.max(0, 1 - i / 3);
      }
      pts.push(new THREE.Vector3().copy(V.origin).addScaledVector(V.fwd, along).addScaledVector(V.side, lat).setY(V.origin.y + up));
    }
    V.pts = pts;
    // Dense samples of the line (with your run-in from the start), to keep spires off it and to tell when you stray.
    const line = [V.origin.clone(), ...pts];
    const dense = [];
    for (let i = 0; i < line.length - 1; i++) for (let k = 0; k < 4; k++) dense.push(line[i].clone().lerp(line[i + 1], k / 4));
    dense.push(line[line.length - 1].clone());
    V.dense = dense;
    // Stars (the trial may use fewer than there are: the rest hide, already "got").
    this.stars.forEach((s, i) => {
      if (i >= n) { s.visible = false; s.userData.got = true; return; }
      s.position.copy(pts[i]).sub(this.root.position);
      s.visible = true;
      s.scale.setScalar(T.starR / VAULT.starR);
      s.userData.got = false;
      s.userData.pop = 0;
    });
    // The faint dotted trail that shows the line.
    const arr = this.trail.geometry.attributes.position.array;
    for (let i = 0; i < pts.length; i++) {
      arr[i * 3] = pts[i].x - V.origin.x; arr[i * 3 + 1] = pts[i].y; arr[i * 3 + 2] = pts[i].z - V.origin.z;
    }
    this.trail.geometry.attributes.position.needsUpdate = true;
    this.trail.geometry.setDrawRange(0, n);
    this.trail.computeLineDistances();
    // Spires: beside the line, some taller than it, so cutting corners costs you.
    const spires = [];
    this.spires.forEach((m) => {
      let x = 0, z = 0, ok = false, r = 0, h = 0;
      for (let tries = 0; tries < 20 && !ok; tries++) {
        const a = pts[Math.floor(Math.random() * pts.length)];
        const off = (Math.random() < 0.5 ? -1 : 1) * rand(T.spireOff[0], T.spireOff[1]);
        x = a.x + V.side.x * off + V.fwd.x * rand(-20, 20); z = a.z + V.side.z * off + V.fwd.z * rand(-20, 20);
        r = rand(5, 11); h = rand(VAULT.fly * 0.5, VAULT.fly + 45);
        ok = dense.every((q) => Math.hypot(q.x - x, q.z - z) > r + 9) && spires.every((s) => Math.hypot(s.x - x, s.z - z) > s.r + r + 4);
      }
      m.visible = ok;
      if (!ok) return;
      m.position.set(x - V.origin.x, VAULT.floor, z - V.origin.z);
      m.scale.set(r, h, r);
      m.rotation.y = rand(0, Math.PI * 2);
      spires.push({ x, z, r, h });
    });
    V.spires = spires;
  }

  // Back out to the ring you went in by, heading the same way, with a moment's grace.
  exit(why) {
    const G = this.G, p = G.player, V = this.vault;
    if (!this.active) return;
    this.active = false;
    G.scene.add(p.model.group);
    p.pos.copy(V.back.pos);
    p.prevPos.copy(V.back.pos);
    p.quat.copy(V.back.quat);
    p.updateAxes();
    p.speed = Math.max(V.back.speed, p.baseSpeed);
    p.invuln = Math.max(p.invuln, 2);
    this.hud.style.display = 'none';
    document.body.classList.remove('in-vault');
    this.flash = G.comfort?.reducedMotion ? 0 : 1;
    const clean = why === 'clear', T = V.T;
    this.spent();
    const more = this.gates < PORTAL.max ? ' Another portal waits for more good flying.' : '';
    let line;
    if (clean) {
      G.score += VAULT.clearPts;
      G.finds.earn(T.coin);
      line = `💎 CLEAN CLEAR! All ${T.stars} prisms: +${VAULT.clearPts} and 🪙 +${T.coin} hangar coins (${G.finds.coins} in the Hangar).${more}`;
    } else if (why !== 'reset') {
      const how = why === 'bump' ? 'Bonk! The vault spat you out.' : why === 'stray' ? 'You flew off the course.' : 'Time\'s up.';
      line = `${how} 💎 ${V.got}/${T.stars} prisms, +${V.score}. Take them all without a bump for ${T.coin} hangar coins.${more}`;
      G.audio.whoosh();
    }
    this.last = { why, trial: T.id, got: V.got, score: V.score + (clean ? VAULT.clearPts : 0), coin: clean ? T.coin : 0 };
    if (line) G.ui.notify(line, clean ? 'good' : 'info', 5, 1);
    this.vault = null;
  }

  // Called from player.js when the plane touches the vault floor: no crash, but the run is over.
  bump() {
    const V = this.vault;
    if (!this.active || V.ended) return;
    V.bumped = true;
    this.finish('bump');
  }

  finish(why) {
    const V = this.vault;
    if (V.ended) return;
    V.ended = why;
    V.endT = why === 'clear' ? VAULT.cheer : 0.25;
    if (why === 'bump') { this.G.audio.hit(); this.G.shake(0.8, 0.4); }
    // A clean clear: the coins, big, before the vault sends you back (David, Dec 11: make the win plain to see).
    if (why === 'clear') {
      this.G.ui.callout(`🪙 +${V.T.coin} HANGAR COINS`, `CLEAN CLEAR! ${V.T.name}, all ${V.T.stars} prisms · +${VAULT.clearPts}`, VAULT.cheer + 0.6);
      this.G.ui.el.call.classList.add('gold');
      this.G.audio.success();
    }
  }

  updateVault(dt) {
    const G = this.G, p = G.player, V = this.vault;
    V.t += dt;
    if (V.ended) {
      V.endT -= dt;
      if (V.endT <= 0) this.exit(V.ended);
      return;
    }
    // "3, 2, 1, GO!" first: the clock waits, and the first prism is far enough ahead to settle in (VAULT.lead).
    if (V.ready > 0) {
      V.ready -= dt;
      const n = Math.ceil(V.ready);
      if (V.ready <= 0) { G.ui.callout('GO!', `${V.T.name}: ${V.T.line}, touch nothing`, 0.9); G.audio.zap(); }
      else if (n !== V.count) { V.count = n; G.ui.callout(String(n), 'Find the line of prisms ahead', 1); G.audio.ding(0.8); }
    } else V.time -= dt;
    // Stars: take the ones you fly through.
    const R2 = V.T.starR * V.T.starR, n = V.T.stars;
    this.stars.forEach((s, i) => {
      if (s.userData.got || i >= n) return;
      _v.copy(V.pts[i]);
      if (_v.distanceToSquared(p.pos) < R2) {
        s.userData.got = true;
        V.got++;
        V.score += VAULT.starPts;
        G.score += VAULT.starPts;
        G.audio.ding(1 + V.got * 0.03);
        this.refreshHud();
        if (V.got === n && !V.bumped) this.finish('clear');
      }
    });
    if (V.ended) return;
    // Spires: a cone from the floor; inside it is a bump.
    const y = p.pos.y - VAULT.floor;
    for (const s of V.spires) {
      if (y > s.h) continue;
      if (Math.hypot(p.pos.x - s.x, p.pos.z - s.z) < s.r * (1 - y / s.h) + 1.2) { this.finish('bump'); return; }
    }
    // Off the course, or out of time.
    let near = Infinity;
    for (const q of V.dense) near = Math.min(near, (q.x - p.pos.x) ** 2 + (q.z - p.pos.z) ** 2);
    if (Math.sqrt(near) > VAULT.leave) return this.finish('stray');
    if (V.time <= 0) return this.finish('time');
    this.refreshHud();
  }

  update(dt) {
    if (this.flash > 0) { this.flash = Math.max(0, this.flash - dt / VAULT.flash); this.flashEl.style.opacity = String(this.flash); }
    if (this.active) {
      this.updateVault(dt);
      if (this.active) this.animateScene(dt); // the run may have just ended
    } else if (!this.G.player.dead) this.updatePortal(dt);
  }

  // The HUD's marker and edge arrow (ui.js) point here in the vault: the next prism, not the world's objective.
  target() {
    const V = this.vault;
    if (!this.active || !V || V.ended) return null;
    const i = this.stars.findIndex((s) => !s.userData.got);
    return i < 0 ? null : V.pts[i];
  }

  // Terrain hooks (terrain.js): in the vault the floor is the ground and there is no roof.
  floorAt() { return VAULT.floor; }

  // ---------- the vault's look ----------

  buildScene() {
    const S = new THREE.Scene();
    S.background = new THREE.Color('#1a0f3d');
    S.fog = new THREE.Fog('#2a1660', 300, 1500);
    S.add(new THREE.HemisphereLight('#c9b4ff', '#3a1a6a', 1.1));
    const sun = new THREE.DirectionalLight('#fff0d0', 1.2);
    sun.position.set(200, 600, 100);
    S.add(sun);
    // The sky: a starfield dome that follows the plane (fog off, so it shows through).
    const n = 900, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      _v.set(rand(-1, 1), rand(0.05, 1), rand(-1, 1)).normalize().multiplyScalar(2200);
      pos.set([_v.x, _v.y, _v.z], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.sky = new THREE.Points(sg, new THREE.PointsMaterial({ color: '#ffffff', size: 2.2, sizeAttenuation: false, fog: false, transparent: true }));
    S.add(this.sky);
    // Everything else sits under one root, moved to where the vault opens.
    const root = new THREE.Group();
    this.root = root;
    S.add(root);
    // The floor: a glowing grid.
    const floor = new THREE.Mesh(new THREE.CircleGeometry(2600, 48), new THREE.MeshLambertMaterial({ map: gridTexture(), color: '#ffffff', emissive: '#2a1060' }));
    floor.material.map.repeat.set(60, 60);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = VAULT.floor;
    root.add(floor);
    // Far crystal mountains all round, for a horizon.
    const mountGeo = new THREE.ConeGeometry(1, 1, 5), mountMat = new THREE.MeshLambertMaterial({ color: '#6c4bd6', emissive: '#2b1170', flatShading: true });
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(mountGeo, mountMat), a = (i / 40) * Math.PI * 2 + rand(-0.05, 0.05), d = rand(1100, 1600), r = rand(60, 160), h = rand(180, 520);
      m.position.set(Math.cos(a) * d, VAULT.floor + h / 2, Math.sin(a) * d);
      m.scale.set(r, h, r);
      root.add(m);
    }
    // Spires: unit cones scaled per course (their base sits on the floor).
    const spireGeo = new THREE.ConeGeometry(1, 1, 6);
    spireGeo.translate(0, 0.5, 0);
    const spireMat = new THREE.MeshLambertMaterial({ color: '#8fe8ff', emissive: '#1f6a8a', flatShading: true, transparent: true, opacity: 0.92 });
    this.spires = [];
    for (let i = 0; i < VAULT.spires; i++) { const m = new THREE.Mesh(spireGeo, spireMat); m.visible = false; root.add(m); this.spires.push(m); }
    // Floating shards high up, drifting: decoration only, well above the course.
    this.floaters = new THREE.Group();
    const fg = new THREE.OctahedronGeometry(1, 0), fm = new THREE.MeshLambertMaterial({ color: '#ffb8f0', emissive: '#6a1a5a', flatShading: true });
    for (let i = 0; i < 30; i++) {
      const m = new THREE.Mesh(fg, fm);
      m.position.set(rand(-900, 900), VAULT.floor + rand(220, 420), rand(-900, 900));
      m.scale.setScalar(rand(6, 18));
      m.userData.spin = rand(0.2, 0.8);
      this.floaters.add(m);
    }
    root.add(this.floaters);
    // Prisms (David, Dec 11: something of the vault's own, not stars or coins): a tall faceted crystal in a rainbow
    // hue along the course, a white-hot core inside it and a soft glow of its colour behind. (In code they're "stars".)
    const prismGeo = new THREE.OctahedronGeometry(2.6, 0), coreGeo = new THREE.OctahedronGeometry(1, 0);
    const coreMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    const glowTex = glowTexture();
    this.stars = [];
    for (let i = 0; i < VAULT.stars; i++) {
      const s = new THREE.Group();
      const hue = (i / VAULT.stars) * 0.85;
      const col = new THREE.Color().setHSL(hue, 0.9, 0.62);
      const mat = new THREE.MeshPhongMaterial({ color: col, emissive: col.clone().multiplyScalar(0.35), specular: '#ffffff', shininess: 90, flatShading: true, transparent: true, opacity: 0.88 });
      const body = new THREE.Mesh(prismGeo, mat), core = new THREE.Mesh(coreGeo, coreMat);
      body.scale.set(1, 1.7, 1);
      core.scale.set(0.8, 1.4, 0.8);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: col, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.scale.setScalar(15);
      s.add(glow, body, core);
      s.userData.body = body;
      s.userData.core = core;
      s.userData.glow = glow;
      root.add(s);
      this.stars.push(s);
    }
    // The next prism to take gets a cyan ring round it.
    this.next = new THREE.Mesh(new THREE.TorusGeometry(VAULT.starR, 0.35, 6, 40), new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0.8 }));
    root.add(this.next);
    // The dotted line between prisms.
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(VAULT.stars * 3), 3));
    this.trail = new THREE.Line(tg, new THREE.LineDashedMaterial({ color: '#d8c8ff', dashSize: 3, gapSize: 5, transparent: true, opacity: 0.45 }));
    root.add(this.trail);
    this.scene = S;
  }

  animateScene(dt) {
    const V = this.vault, p = this.G.player;
    this.sky.position.copy(p.pos);
    for (const m of this.floaters.children) { m.rotation.x += dt * m.userData.spin; m.rotation.y += dt * m.userData.spin * 0.7; }
    let next = -1;
    this.stars.forEach((s, i) => {
      const u = s.userData;
      if (u.got) {
        if (s.visible) { u.pop += dt; s.scale.setScalar(1 + u.pop * 4); u.glow.material.opacity = 1; if (u.pop > 0.25) s.visible = false; }
        return;
      }
      if (next < 0) next = i;
      u.body.rotation.y += dt * 1.6;
      u.core.rotation.y -= dt * 3;
      s.position.y = V.pts[i].y + Math.sin(V.t * 2 + i) * 0.6;
    });
    this.next.visible = next >= 0;
    if (next >= 0) {
      this.next.position.copy(this.stars[next].position);
      this.next.lookAt(p.pos);
      this.next.scale.setScalar((1 + 0.1 * Math.sin(V.t * 6)) * V.T.starR / VAULT.starR);
    }
  }

  // ---------- HUD ----------

  buildDom() {
    const hud = document.createElement('div');
    hud.id = 'vault-hud';
    hud.style.display = 'none';
    document.body.append(hud);
    this.hud = hud;
    const fl = document.createElement('div');
    fl.id = 'vault-flash';
    document.body.append(fl);
    this.flashEl = fl;
  }

  refreshHud() {
    const V = this.vault;
    if (!V) return;
    this.hud.textContent = `🌀 ${V.T.name.toUpperCase()} · 💎 ${V.got}/${V.T.stars} · ⏱ ${Math.max(0, Math.ceil(V.time))}`;
    this.hud.classList.toggle('late', V.time < 8);
  }
}

// ---------- textures ----------

function canvas(n) { const c = document.createElement('canvas'); c.width = c.height = n; return [c, c.getContext('2d')]; }

function swirlTexture() {
  const [c, x] = canvas(128);
  const g = x.createRadialGradient(64, 64, 4, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.35, 'rgba(160,110,255,0.7)'); g.addColorStop(1, 'rgba(40,10,120,0.1)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  x.strokeStyle = 'rgba(120,240,255,0.55)'; x.lineWidth = 3;
  for (let arm = 0; arm < 4; arm++) {
    x.beginPath();
    for (let t = 0; t < 1; t += 0.02) {
      const a = arm * (Math.PI / 2) + t * 5, r = t * 60;
      x.lineTo(64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
    }
    x.stroke();
  }
  return new THREE.CanvasTexture(c);
}

function gridTexture() {
  const [c, x] = canvas(64);
  x.fillStyle = '#3b1f7a'; x.fillRect(0, 0, 64, 64);
  x.strokeStyle = '#b48cff'; x.lineWidth = 2; x.strokeRect(1, 1, 62, 62);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function glowTexture() {
  const [c, x] = canvas(64);
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.4, 'rgba(255,220,120,0.35)'); g.addColorStop(1, 'rgba(255,200,80,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
