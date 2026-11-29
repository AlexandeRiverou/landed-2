// More objective types: drifting and shrinking hoops, a shooting gallery, follow-the-leader,
// a ground bullseye, stunt flying (speed, upside down), pest control, survival and a sightseeing tour.
// Same contract as objectives.js: hooks the persuasion system can use on a player who ignores them.
import * as THREE from 'three';
import { makeRing, dressRing, makeGalleryTarget, makeGoose, makePlane, makeLandmark, disposeTree } from './models.js';
import { pick, rand, T } from './texts.js';
import { WAVES, GARY, FINAL_PUSH } from './enemies.js';
import { columnFade, columnHeight } from './lightcolumn.js';
import { objective, pointAhead, groundAt, clearance, inFront, faceFlat, anim, moveToward, spinRing, crossRing, underRoof, fitUnderRoof, loopDome, BUZZ } from './objectives.js';

const Y = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3(), _b = new THREE.Vector3();

// ---------- hoops with attitude ----------

export function mkMovingHoop(G) {
  const R = 18;
  const ring = dressRing(makeRing(R, '#7aff6a'), 'moving');
  const holder = new THREE.Object3D(); // the hoop's anchor; persuasion moves this, the hoop wanders around it
  holder.position.copy(pointAhead(G, 380, 560, 0.9, 60, 110));
  ring.position.copy(holder.position);
  faceFlat(ring, G.player.pos);
  G.scene.add(ring);
  const eight = Math.random() < 0.5;
  let amp = 1;
  return objective({
    type: 'moving', reward: 190, noun: 'the wandering hoop',
    title: pick(['The Hoop That Wanders', 'Catch Me If You Hoop', 'Restless Ring']),
    desc: pick(['This hoop has places to be. Fly through it while it drifts around.', 'A hoop that cannot sit still. Time your approach.']),
    caps: new Set(['grow', 'approach', 'teleport', 'easier']),
    signText: ['MOVING HOOP', 'THAT WAY →'],
    hints: ['Aim for where the hoop is GOING, not where it is.', 'Let go of boost near it and line it up calmly.'],
    target() { return ring.position; },
    onUpdate(dt, G) {
      spinRing(ring, dt, this.t);
      anim(holder, dt);
      anim(ring, dt);
      const t = this.t;
      if (eight) _a.set(Math.sin(t * 0.45) * 55, Math.sin(t * 0.9) * 18, Math.sin(t * 0.9) * 25);
      else _a.set(Math.sin(t * 0.6) * 30, Math.sin(t * 0.8) * 35, 0);
      ring.position.copy(holder.position).addScaledVector(_a, amp);
      ring.position.y = underRoof(G, ring.position.x, ring.position.z, Math.max(ring.position.y, clearance(G, ring.position.x, ring.position.z, 20) + 25));
      if (G.player.pos.distanceTo(ring.position) > 150) faceFlat(ring, G.player.pos, dt);
      const r = crossRing(ring, G.player.prevPos, G.player.pos, R);
      if (r === 'hit') return 'done';
      if (r === 'miss') G.ui.notify(pick(T.nearMiss), 'warn', 2.5, 0);
      return null;
    },
    grow(f) { ring.userData.tscale = Math.min((ring.userData.tscale || 1) * f, 6); },
    approach(G, f) { moveToward(G, holder, f); },
    teleport(G) { holder.userData.tpos = null; holder.position.copy(inFront(G, 190)); faceFlat(ring, G.player.pos); },
    easier() { amp *= 0.5; return 'The hoop had a nice cup of tea. It drifts much less now.'; },
    dispose(G) { G.scene.remove(ring); disposeTree(ring); },
  });
}

export function mkShrinkHoop(G) {
  const R = 16, START = 2.4, MIN = 0.3;
  const ring = dressRing(makeRing(R, '#ff9a3a'), 'shrink');
  ring.position.copy(pointAhead(G, 380, 560, 0.9));
  faceFlat(ring, G.player.pos);
  G.scene.add(ring);
  let size = START, rate = 0.03, warned = false;
  return objective({
    type: 'shrink', reward: 170, noun: 'the shrinking hoop',
    title: pick(['The Incredible Shrinking Hoop', 'Hoop On A Diet', 'Going, Going…']),
    desc: 'This hoop is shrinking. Fly through it before it disappears completely. No pressure.',
    caps: new Set(['grow', 'approach', 'teleport', 'easier']),
    signText: ['SHRINKING', 'HOOP →', 'HURRY!'],
    target() { return ring.position; },
    onUpdate(dt, G) {
      spinRing(ring, dt, this.t);
      anim(ring, dt);
      size -= dt * rate;
      ring.scale.setScalar(Math.max(MIN, size));
      if (G.player.pos.distanceTo(ring.position) > 150) faceFlat(ring, G.player.pos, dt);
      this.progress = `🔍 Hoop size: ${Math.max(0, Math.round((size / START) * 100))}%`;
      if (size < 0.8 && !warned) { warned = true; G.ui.notify('The hoop is tiny now. Last chance!', 'warn'); }
      if (size <= MIN) return 'fail';
      const r = crossRing(ring, G.player.prevPos, G.player.pos, R); // worldToLocal already accounts for the scale
      if (r === 'hit') return 'done';
      if (r === 'miss') G.ui.notify(pick(T.nearMiss), 'warn', 2.5, 0);
      return null;
    },
    grow(f) { size = Math.min(size * f, 3.5); warned = false; },
    approach(G, f) { moveToward(G, ring, f); },
    teleport(G) { ring.userData.tpos = null; ring.position.copy(inFront(G, 170)); faceFlat(ring, G.player.pos); },
    easier() { rate *= 0.5; return 'We told the hoop to stop dieting. It shrinks half as fast now.'; },
    dispose(G) { G.scene.remove(ring); disposeTree(ring); },
  });
}

// ---------- shooting gallery: carnival targets you have to SHOOT ----------
// The rule players learn: a glow means fly into it, a bullseye means shoot it.

export function mkGallery(G) {
  const n = 6, KNOCK = 0.2; // seconds a hit target spends tipping over before it's gone
  const center = pointAhead(G, 380, 520, 0.6, 50, 100);
  const items = [];
  for (let k = 0; k < n; k++) {
    const m = makeGalleryTarget();
    m.position.copy(center).add(new THREE.Vector3(rand(-70, 70), rand(-25, 35), rand(-70, 70)));
    m.position.y = underRoof(G, m.position.x, m.position.z, Math.max(m.position.y, clearance(G, m.position.x, m.position.z, 10) + 25), 15);
    m.userData.phase = Math.random() * 10;
    faceFlat(m, G.player.pos);
    G.scene.add(m);
    items.push(m);
  }
  let got = 0, scale = 1, quipped = false;
  const alive = () => items.filter((m) => !m.userData.got);
  return objective({
    type: 'gallery', reward: 170, noun: 'the targets',
    title: pick(['Shooting Gallery', 'Carnival Of Clank', 'Tin Can Alley']),
    desc: `${n} carnival targets. SHOOT them (Space / click). Ramming them voids the warranty.`,
    caps: new Set(['grow', 'approach', 'teleport']),
    signText: ['TARGETS', 'SHOOT THEM →'],
    hints: ['Point your nose at a target and hold Space.', 'Bullets travel far. Start shooting early.'],
    target() {
      let best = null, bd = Infinity;
      for (const m of alive()) { const d = m.position.distanceToSquared(G.player.pos); if (d < bd) { bd = d; best = m; } }
      return best ? best.position : null;
    },
    onUpdate(dt, G) {
      this.progress = `🎯 ${got} / ${n} hit`;
      const bullets = G.player.bullets, pp = G.player.pos;
      for (const m of items) { // a hit target tips over backwards, then it's gone
        const u = m.userData;
        if (!u.got || !m.visible) continue;
        u.knock += dt;
        u.body.rotation.x = -Math.PI / 2 * Math.min(1, u.knock / KNOCK);
        if (u.knock >= KNOCK) m.visible = false;
      }
      for (const m of alive()) {
        anim(m, dt);
        const ph = this.t + m.userData.phase;
        m.position.x += Math.sin(ph * 0.7) * dt * 6; // gentle sway: a moving target
        m.position.y = underRoof(G, m.position.x, m.position.z, m.position.y + Math.sin(ph) * dt * 3, 15);
        faceFlat(m, pp); // every frame: edge-on, a bullseye is a stick
        m.userData.body.rotation.z = Math.sin(ph * 1.3) * 0.12;
        if (!quipped && !G.player.dead && m.position.distanceTo(pp) < 10 * scale) { // ramming doesn't count, it just gets a remark
          quipped = true;
          G.ui.notify("Shoot it, don't hug it!", 'warn', 2.5);
        }
        const r2 = (6 * scale) ** 2;
        for (let b = bullets.length - 1; b >= 0; b--) {
          if (bullets[b].pos.distanceToSquared(_b.copy(m.position).setY(m.position.y + 1)) > r2) continue;
          G.player.removeBullet(b);
          m.userData.got = true;
          m.userData.knock = 0;
          got++;
          this.progressed = true;
          G.score += 10;
          G.fx.confetti(m.position);
          G.audio.clank();
          G.audio.pop();
          break;
        }
      }
      return got >= n ? 'done' : null;
    },
    grow(f) { scale = Math.min(scale * f, 4); for (const m of items) m.userData.tscale = scale; },
    approach(G, f) { for (const m of alive()) moveToward(G, m, f, 20); },
    teleport(G) {
      const c = inFront(G, 220);
      alive().forEach((m, k) => { m.userData.tpos = null; m.position.copy(c).add(new THREE.Vector3(Math.cos(k * 1.3) * 35, Math.sin(k) * 15, Math.sin(k * 1.3) * 35)); });
    },
    dispose(G) { for (const m of items) { G.scene.remove(m); disposeTree(m); } },
  });
}

// ---------- follow the leader ----------

const LEADERS = [
  { name: 'Larry', noun: 'Larry', title: ['Follow Larry', 'Wingman Duty', 'Larry\'s Scenic Route'],
    desc: 'Larry is Gary\'s nice cousin. He\'s giving you a tour. Stay close to him.' },
  { name: 'Professor Honk', noun: 'Professor Honk', title: ['Follow Professor Honk', 'Goose Migration Practice', 'The Honk Tour'],
    desc: 'A wise goose wants to show you the way. Stay in formation. Do not honk back.' },
];

export function mkFollow(G) {
  const L = pick(LEADERS);
  const goose = L.name !== 'Larry';
  const leader = new THREE.Group();
  if (goose) leader.add(makeGoose());
  else {
    const plane = makePlane();
    plane.setSkin({ body: '#3ad8ff', wing: '#ffffff', accent: '#ffd23a' });
    plane.group.rotation.y = Math.PI; // the plane model flies toward -Z, the leader moves along +Z
    plane.group.scale.setScalar(1.3);
    leader.add(plane.group);
    leader.userData.prop = plane.prop;
  }
  const f = new THREE.Vector3(G.player.forward.x, 0, G.player.forward.z).normalize();
  leader.position.copy(G.player.pos).addScaledVector(f, 220);
  leader.position.y = underRoof(G, leader.position.x, leader.position.z, Math.max(leader.position.y, clearance(G, leader.position.x, leader.position.z) + 60), 35);
  G.scene.add(leader);
  const heading = f.clone(), vel = f.clone().multiplyScalar(44);
  let need = 14, near = 90, time = 0, wasClose = false;
  return objective({
    type: 'follow', reward: 190, noun: L.noun,
    title: pick(L.title), desc: L.desc,
    caps: new Set(['easier', 'approach', 'teleport']),
    signText: [L.name.toUpperCase(), 'IS THAT WAY →'],
    hints: [`Boost to catch up, then match ${L.name}'s turns.`, `You only need to stay within ${near} m. Not ON him.`],
    target() { return leader.position; },
    onUpdate(dt, G) {
      const p = G.player, d = p.pos.distanceTo(leader.position);
      // Rubber band: speeds up when you're on his tail, waits for you when you fall behind.
      const speed = d < 50 ? 54 : d > 160 ? 34 : 44;
      heading.applyAxisAngle(Y, Math.sin(this.t * 0.25) * 0.35 * dt);
      const want = heading.clone().multiplyScalar(speed);
      const ground = clearance(G, leader.position.x + heading.x * 80, leader.position.z + heading.z * 80, 25);
      const cruise = underRoof(G, leader.position.x, leader.position.z, ground + 70 + Math.sin(this.t * 0.4) * 30, 35);
      want.y = THREE.MathUtils.clamp((cruise - leader.position.y) * 0.5, -12, 16);
      vel.lerp(want, 1 - Math.exp(-dt * 1.5));
      leader.position.addScaledVector(vel, dt);
      leader.position.y = underRoof(G, leader.position.x, leader.position.z, leader.position.y, 15); // stalactites come fast: never fly into one
      anim(leader, dt);
      leader.lookAt(_a.copy(leader.position).add(vel));
      const u = leader.children[0].userData;
      if (u.wings) { const k = Math.sin(this.t * 10) * 0.6; u.wings[0].rotation.z = -k; u.wings[1].rotation.z = k; }
      if (leader.userData.prop) leader.userData.prop.rotation.z += dt * 40;
      if (Math.random() < dt * 12) G.fx.emit(leader.position, 1, { color: '#ffffff', speed: 2, life: 1.6, size: 5 });
      const close = !p.dead && d < near;
      if (close) { time += dt; this.progressed = true; if (!wasClose) G.ui.notify(`In formation with ${L.name}! Stay there.`, 'info', 2, 0); }
      wasClose = close;
      this.progress = `🤝 ${time.toFixed(1)} / ${need}s near ${L.name} (${Math.round(d)} m)`;
      return time >= need ? 'done' : null;
    },
    approach(G, f) { leader.position.lerp(G.player.pos, f * 0.7); },
    teleport(G) { leader.position.copy(inFront(G, 120)); heading.set(G.player.forward.x, 0, G.player.forward.z).normalize(); },
    easier() { near += 40; need = Math.max(6, need - 3); return `${L.name} agreed that "close" can mean ${near} m. He\'s very understanding.`; },
    dispose(G) { G.scene.remove(leader); disposeTree(leader); },
  });
}

// ---------- ground target ----------

function makeTarget(R) {
  const g = new THREE.Group();
  const colors = ['#ff3a4a', '#ffffff', '#ff3a4a', '#ffffff', '#ffd23a'];
  colors.forEach((c, k) => {
    const r1 = R * (1 - k / colors.length), r0 = R * (1 - (k + 1) / colors.length);
    const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 40), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.05 * k;
    g.add(m);
  });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 30, 6), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
  pole.position.y = 15;
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(10, 6), new THREE.MeshBasicMaterial({ color: '#ff3a4a', side: THREE.DoubleSide }));
  flag.position.set(5, 26, 0);
  g.add(pole, flag);
  return g;
}

export function mkBullseye(G) {
  const R = 24;
  let spot = pointAhead(G, 450, 650, 0.7);
  for (let k = 0; k < 20 && !G.enemies.isGentleGround(spot.x, spot.z); k++) spot = pointAhead(G, 450, 650, 0.7);
  const target = makeTarget(R);
  target.position.set(spot.x, groundAt(G, spot.x, spot.z) + 1, spot.z);
  G.scene.add(target);
  let need = 10, hits = 0, scale = 1;
  return objective({
    type: 'bullseye', reward: 160, noun: 'the bullseye',
    title: pick(['Bullseye!', 'Target Practice', 'Ground Control To Major Bullet']),
    desc: `A giant target is painted on the ground. Shoot it ${need} times. Dive at it, guns blazing, then PULL UP.`,
    caps: new Set(['grow', 'approach', 'teleport', 'easier']),
    signText: ['BULLSEYE', 'SHOOT IT →'],
    hints: ['Point your nose down at the target and hold Space. Then pull up. PULL UP.', 'Start the dive from high up: more time to shoot.'],
    target() { return _b.set(target.position.x, target.position.y + 10, target.position.z); },
    onUpdate(dt, G) {
      anim(target, dt);
      if (target.userData.tpos) target.userData.tpos.y = groundAt(G, target.userData.tpos.x, target.userData.tpos.z) + 1;
      const bullets = G.player.bullets, r = R * scale;
      for (let b = bullets.length - 1; b >= 0; b--) {
        const bp = bullets[b].pos;
        if (bp.y - target.position.y > 18 || Math.hypot(bp.x - target.position.x, bp.z - target.position.z) > r) continue;
        G.player.removeBullet(b);
        hits++;
        this.progressed = true;
        G.fx.sparkle(bp, '#ffd23a');
        G.audio.ding(1 + hits * 0.05);
      }
      this.progress = `🎯 ${Math.min(hits, need)} / ${need} hits`;
      return hits >= need ? 'done' : null;
    },
    grow(f) { scale = Math.min(scale * f, 3); target.userData.tscale = scale; },
    approach(G, f) { moveToward(G, target, f, 0); },
    teleport(G) { const p = inFront(G, 280); target.userData.tpos = null; target.position.set(p.x, groundAt(G, p.x, p.z) + 1, p.z); },
    easier() { need = Math.max(hits + 2, need - 3); return `Only ${need} hits needed now. The target felt sorry for you.`; },
    dispose(G) { G.scene.remove(target); disposeTree(target); },
  });
}

// ---------- stunts ----------

export function mkSpeed(G) {
  const p = G.player;
  let factor = 1.4, need = 5, time = 0;
  return objective({
    type: 'speed', reward: 140, noun: 'the speed limit', virtual: true,
    title: pick(['Need For Speed (Mild)', 'Speeding Ticket Speedrun', 'Gotta Go Fast-ish']),
    desc: 'Go really fast for a few seconds. Boost (Shift), or dive. Ideally not into the ground.',
    caps: new Set(['easier']),
    signText: ['GO FAST', '>>> >>> >>>'],
    hints: ['Hold Shift to boost. Diving adds speed too.', 'Boost runs out: let it recharge, then go again. Time adds up.'],
    onUpdate(dt) {
      const goal = p.baseSpeed * factor;
      if (!p.dead && p.speed >= goal) { time += dt; this.progressed = true; }
      this.progress = `🏎 ${time.toFixed(1)} / ${need}s above ${Math.round(goal * 3.6)} km/h (now ${Math.round(p.speed * 3.6)})`;
      return time >= need ? 'done' : null;
    },
    easier() { factor = Math.max(1.15, factor - 0.1); need = Math.max(2, need - 1); return `Speed limit lowered to ${Math.round(p.baseSpeed * factor * 3.6)} km/h. Basically a brisk jog.`; },
  });
}

export function mkInverted(G) {
  const p = G.player;
  const cave = !!G.world.cave, dome = loopDome(G); // under a roof, a tall chamber for the half loop (see objectives.js)
  const flip = 'Pull up (W) until you\'re upside down at the top of a loop, then LET GO. You\'ll keep flying inverted.';
  let need = 4, time = 0, was = false;
  return objective({
    type: 'inverted', reward: 150, noun: 'the upside-down', virtual: !dome,
    title: pick(['Upside Down Appreciation Day', 'Australian Mode', 'Ceiling Is The New Floor']),
    desc: `Fly upside down for ${need} seconds. The world looks better from up there. Down there. You know what we mean.`,
    caps: new Set(['easier']),
    signText: ['FLIP IT', '↻ ↻ ↻'],
    // Under a cave roof, climbing first is the wrong advice.
    hints: cave ? [dome && 'Under the tall dome, pull up until you\'re upside down, then LET GO.', flip].filter(Boolean) : [flip, 'Climb a bit first so you have room.'],
    dome,
    target() { return dome ? dome.pos : null; },
    onUpdate(dt, G) {
      dome?.update(this.t);
      const inv = !p.dead && p.up.y < -0.3;
      if (inv) { time += dt; this.progressed = true; if (!was) G.ui.notify('Upside down! Hold it there!', 'info', 2, 0); }
      was = inv;
      this.progress = `🙃 ${time.toFixed(1)} / ${need}s inverted`;
      return time >= need ? 'done' : null;
    },
    easier() { need = Math.max(1.5, need - 1); return `Only ${need} seconds upside down now. Blood rushing to the head is optional.`; },
    dispose() { dome?.dispose(); },
  });
}

// ---------- enemy objectives ----------

export function mkPest(G) {
  const start = G.stats.kills;
  let need = 5;
  G.enemies.spawnTimer = Math.min(G.enemies.spawnTimer, 1.5);
  const nearest = () => {
    let best = null, bd = Infinity;
    for (const e of G.enemies.list) { if (e.quest) continue; const d = e.pos.distanceToSquared(G.player.pos); if (d < bd) { bd = d; best = e; } }
    return best;
  };
  return objective({
    type: 'pest', reward: 170, noun: 'the pests', needsEnemies: true,
    title: pick(['Pest Control', 'Sky Cleanup Crew', 'Exterminator Training']),
    desc: `Shoot down ${need} enemies. Any kind. The sky would like its personal space back.`,
    caps: new Set(['easier']),
    signText: ['PESTS', 'THAT WAY →'],
    hints: ['Enemies with a red marker are fair game. Hold Space.', 'Glowing parts are weak spots. Aim there.'],
    target() { return nearest()?.pos || null; },
    onUpdate() {
      const got = G.stats.kills - start;
      if (got !== this.last) { if (this.last !== undefined) this.progressed = true; this.last = got; }
      if (G.enemies.spawnTimer > 2 && G.enemies.list.every((e) => e.quest)) G.enemies.spawnTimer = 2; // nobody to shoot? send someone
      this.progress = `🪳 ${Math.min(got, need)} / ${need} shot down`;
      return got >= need ? 'done' : null;
    },
    easier() { need = Math.max(G.stats.kills - start + 1, need - 2); return `Quota lowered to ${need}. The pests unionized.`; },
  });
}

// Hold The Line ("The Rush"): five waves, each harder (enemies.js WAVES has their clocks, rosters and spawn rates).
// A beacon marks "the line": it's planted under you as each wave's countdown starts, so every wave starts at the line.
// Before each wave a big callout counts down (PREPARE FOR WAVE n, then 3, 2, 1: PREP s, then BEAT s each; a restarted
// wave skips straight to 3), and GO! starts it. A wave ends when its clock runs out, or early when everything
// it sent is down (CLEAR_PAY × the wave number in points). Either way the leftovers puff away and the hull gets MEND;
// the result shows for RESULT s, then the next countdown. Further than LINE_R m (flat) from the beacon the clock
// waits for you (a big TURN BACK callout says so, again every TURN_AGAIN s while you stay away); after MOVE_AFTER s
// out there in all during one wave, the line gives up and moves under you (THE LINE MOVED), so nobody waits forever.
// Wave 5 brings elite Gary (GARY): down him and the line holds at once. Shot down, the wave starts over from its countdown; the second time, the enemies go
// easier on you by themselves. From wave 2 the last FINAL_PUSH s of each wave are its final push (enemies.js): a
// FINAL PUSH! callout, reinforcements from a flank, the beacon pulsing red, shockwave rings on the ground under it
// and a tick for each of the last 3 s. Once the waves have gone easier on you there's no push.
// The beacon warms from gold to red, wave by wave (WAVE_GLOW), so the danger reads before anything spawns.
export const LINE_R = 550; // m (flat) from the beacon: past it the wave clock waits
const PREP = 1, BEAT = 0.8, GO_SHOW = 0.6, RESULT = 1.5, CLEAR_PAY = 40, MEND = 15;
export const WAVE_GLOW = ['#ffc23a', '#ffaa2e', '#ff8a26', '#ff6522', '#ff4128'];
// The final push: the beacon pulses smoothly to PUSH_RED and back at PUSH_STROBE Hz (slow enough to be safe for
// photosensitive players; steady red with reduced motion) and burns PUSH_BRIGHT ×
// as bright; rings (PUSH_RINGS, every PUSH_RING_T s) roll out from its foot to PUSH_RING_R m; PUSH_SHOW s callout.
const PUSH_RED = '#ff2020', _red = new THREE.Color('#ff2020'), PUSH_STROBE = 2, PUSH_BRIGHT = 1.6, PUSH_RINGS = 3, PUSH_RING_T = 1.2, PUSH_RING_R = 120, PUSH_SHOW = 1.6;
const TICKS = [440, 523, 659]; // Hz: 3, 2, 1 (rising)
const WAVE_TEXT = [
  'Warm-up. Stay near the beacon, they\'re stretching.', 'They brought friends. One of them shoots.', 'Crossfire. Weave like you mean it.',
  'Pincer! Left, right and centre.', 'FINAL WAVE: Gary\'s here. Gary brought everyone.',
];
const TURN_SHOW = 2.5; // s the TURN BACK callout shows
const TURN_AGAIN = 8; // s after a TURN BACK callout before it may show again (same wave)
const MOVE_AFTER = 12; // s outside the line in all during one wave: then the beacon moves under you
const MOVED_SHOW = 2.5; // s the THE LINE MOVED callout shows
// The beacon column: at least BEACON_H m tall, taller so it always passes your altitude (cloud and island lands put
// the ground far below), stopped by a roof, fading out at the top (lightcolumn.js); BEACON_R m wide (radius: seen from 400 m), BEACON_DIM opaque
// near it, brightening to BEACON_LIT from BEACON_NEAR × LINE_R out to the edge, so it stands out when you need it.
// Within BEACON_CLOSE m it fades down to BEACON_GHOST, so a column planted right under you never fills the screen.
const BEACON_H = 300, BEACON_R = 3, BEACON_DIM = 0.45, BEACON_LIT = 0.9, BEACON_NEAR = 0.8, BEACON_CLOSE = 60, BEACON_GHOST = 0.06;

// The line: a tall see-through column of light (a unit-tall cylinder, stretched by plantBeacon).
// The final push's shockwave rings: flat, red, lying on the ground at the beacon's foot (hidden till a push).
function makePushRings(G) {
  const g = new THREE.Group();
  for (let i = 0; i < PUSH_RINGS; i++) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 64), new THREE.MeshBasicMaterial({ color: PUSH_RED, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, fog: false, blending: THREE.AdditiveBlending }));
    m.rotation.x = -Math.PI / 2;
    g.add(m);
  }
  g.visible = false;
  G.scene.add(g);
  return g;
}
function makeBeacon(G, at) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(BEACON_R, BEACON_R, 1, 16, 1, true), new THREE.MeshBasicMaterial({ color: '#ffc23a', alphaMap: columnFade(), transparent: true, opacity: BEACON_DIM, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  plantBeacon(G, m, at);
  G.scene.add(m);
  return m;
}
// Stand it on the ground under `at`, tall enough to pass `at` (cut short under a roof).
function plantBeacon(G, m, at) {
  const ground = groundAt(G, at.x, at.z);
  m.userData.ground = ground;
  m.position.set(at.x, ground, at.z);
  stretchBeacon(G, m, at.y);
}
// Keep it on its ground, tall enough to pass y (you climb mid-wave): the cylinder is centred, so it stands at h / 2.
function stretchBeacon(G, m, y) {
  const ground = m.userData.ground, x = m.position.x, z = m.position.z;
  const h = columnHeight(ground, y, BEACON_H, G.terrain.ceilingHeight(x, z, y));
  m.scale.y = h;
  m.position.y = ground + h / 2;
}

export function mkSurvive(G) {
  const E = G.enemies, N = WAVES.length;
  let deaths = 0, gary = null, won = false;
  let outT = 0, sinceTurn = Infinity; // this wave: s spent outside the line, s since the last TURN BACK
  // phase 'count' (t: s into the countdown), 'wave' (clock: s survived), 'result', 'down' (shot down, waiting to respawn).
  const F = (E.frenzy = { wave: 1, phase: 'count', t: 0, clock: 0, step: -1, easier: 0, burst: false, first: false, spent: 0, cleared: false, score: G.score, restart: false });
  const beacon = makeBeacon(G, G.player.pos), rings = makePushRings(G);
  let pushT = 0, tick = 0; // s into this wave's final push; the last whole second ticked
  const glow = () => beacon.material.color.set(WAVE_GLOW[F.wave - 1]);
  E.clearRegulars(); // the stage is cleared for wave 1
  const call = (title, sub, secs) => G.ui.callout(title, sub, secs);
  // A countdown: the beacon moves under you, and a restarted wave skips PREPARE (straight to 3, 2, 1).
  const count = (n, restart) => {
    plantBeacon(G, beacon, G.player.pos);
    Object.assign(F, { wave: n, phase: 'count', t: restart ? PREP : 0, clock: 0, step: -1, restart, push: false });
    rings.visible = false;
    glow();
  };
  // Wave n starts: its clock and roster from zero, its first group ahead, Gary in wave 5.
  const go = () => {
    const W = WAVES[F.wave - 1];
    Object.assign(F, { phase: 'wave', clock: 0, spent: 0, first: true, burst: !!W.burst, push: false });
    pushT = 0;
    tick = 0;
    outT = 0;
    sinceTurn = Infinity;
    E.spawnTimer = 0;
    call('GO!', '', GO_SHOW);
    G.audio.ding(1.2);
    if (W.gary) gary = E.spawnGary();
  };
  // Leftovers puff away (no points); Gary goes too; a push ends.
  const clearOut = () => { E.clearRegulars(); gary = null; G.ui.bossBar(null); F.push = false; rings.visible = false; glow(); };
  // The final push starts: more on the roster (enemies.js roster()), a group from a flank at once, the alarm.
  const push = () => {
    F.push = true;
    pushT = 0;
    E.spawnGroup(E.pickType(WAVES[F.wave - 1].only) || E.pickType(), 'flank', Math.random() < 0.5 ? -1 : 1);
    E.spawnTimer = 0;
    rings.position.set(beacon.position.x, beacon.userData.ground + 0.5, beacon.position.z);
    rings.visible = true;
    call('FINAL PUSH!', 'They\'re throwing everything. Hold on.', PUSH_SHOW);
    G.audio.tone(220, 0.35, { type: 'sawtooth', vol: 0.12 });
    G.shake(0.35, 0.4);
  };
  // The push's look: the beacon pulses red and burns brighter, the rings roll out from its foot and fade.
  const dressPush = (dt, base) => {
    pushT += dt;
    const k = G.comfort?.reducedMotion ? 1 : 0.5 - 0.5 * Math.cos(pushT * PUSH_STROBE * Math.PI * 2); // 0 → 1 → 0, smooth
    beacon.material.color.set(WAVE_GLOW[F.wave - 1]).lerp(_red, k);
    beacon.material.opacity = Math.min(1, base * PUSH_BRIGHT);
    rings.children.forEach((r, i) => {
      const k = ((pushT / PUSH_RING_T) + i / PUSH_RINGS) % 1;
      r.scale.setScalar(4 + k * PUSH_RING_R);
      r.material.opacity = 0.75 * (1 - k);
    });
  };
  const downed = () => gary && (gary.dead || gary.state === 'falling');
  // The line held: every regular left pops into confetti (no points), and the sky stays quiet for a moment.
  const hold = (obj) => {
    won = true;
    if (gary && !gary.dead && !gary.paid && gary.state === 'falling') E.payout(gary); // shot out of the sky, not yet down
    G.ui.bossBar(null);
    G.ui.notify('THE LINE HELD!', 'good', 3, 1);
    call('THE LINE HELD!', '', 2.5);
    for (const e of E.regulars()) { G.fx.confetti(e.pos); E.removeEnemy(e); }
    E.calm(6);
    obj.progress = `🛡 WAVE ${F.wave}/${N} · HELD!`;
    return 'done';
  };
  const off = () => Math.hypot(G.player.pos.x - beacon.position.x, G.player.pos.z - beacon.position.z);
  const away = () => off() > LINE_R;
  return objective({
    type: 'survive', reward: 450, noun: 'the onslaught', virtual: true, needsEnemies: true, line: beacon, pushRings: rings,
    title: pick(['Hold The Line', 'Survive The Rush Hour', 'Enemy Party (You Are The Piñata)']),
    desc: `${N} waves, each worse than the last. Stay near the beacon and outlast each wave, or shoot down everything in it to clear it early. Every kill patches your hull a little. When the beacon flashes red, it's their final push.`,
    caps: new Set(['easier']),
    signText: ['SURVIVE!', '(GOOD LUCK)'],
    hints: ['Keep moving: weaving makes you harder to hit.', 'Kills patch your hull.', 'Stay near the beacon: away from it, the wave clock waits.', 'Save some boost for the final push.'],
    // Away from the line: the beacon. Else the nearest enemy, or the beacon if the sky is empty.
    target() {
      const p = G.player.pos;
      if (!away()) {
        let best = null, bd = Infinity;
        for (const e of E.regulars()) { const d = e.pos.distanceToSquared(p); if (d < bd) { bd = d; best = e; } }
        if (best) return best.pos;
      }
      return _b.set(beacon.position.x, p.y, beacon.position.z);
    },
    onUpdate(dt, G) {
      const p = G.player, head = `🛡 WAVE ${F.wave}/${N}`;
      this.progressed = F.phase !== 'wave' || !away(); // out past the line mid-wave isn't progress (persuasion may nag)
      stretchBeacon(G, beacon, p.pos.y);
      const d = off();
      beacon.material.opacity = d < BEACON_CLOSE ? THREE.MathUtils.mapLinear(d, 0, BEACON_CLOSE, BEACON_GHOST, BEACON_DIM)
        : THREE.MathUtils.mapLinear(THREE.MathUtils.clamp(d / LINE_R, BEACON_NEAR, 1), BEACON_NEAR, 1, BEACON_DIM, BEACON_LIT);
      if (F.push && F.phase === 'wave') dressPush(dt, beacon.material.opacity);
      if (gary) G.ui.bossBar(downed() ? null : { name: GARY.name, hp: gary.hp, maxHp: gary.maxHp });
      if (downed() && F.phase === 'wave') return hold(this); // Gary's down: the line holds, whatever's left
      if (p.dead) {
        if (F.phase !== 'down') {
          // Shot down: the wave starts over from its countdown once you're back (after a wave's result: the next one).
          clearOut();
          if (F.phase === 'result') F.wave++;
          F.restart = F.phase !== 'result';
          F.phase = 'down';
          if (++deaths === 2) { this.easier(); G.ui.notify('The enemies saw that. They feel a bit bad about it.', 'info', 4, 1); }
        }
        this.progress = `${head} · SHOT DOWN`;
        return null;
      }
      if (F.phase === 'down') count(F.wave, F.restart);
      if (F.phase === 'count') {
        F.t += dt;
        const step = F.t < PREP ? 0 : Math.min(3, 1 + Math.floor((F.t - PREP) / BEAT));
        if (step !== F.step) {
          F.step = step;
          const sub = F.restart ? `Wave ${F.wave} again, from the top.` : WAVE_TEXT[F.wave - 1];
          if (step === 0) call(`PREPARE FOR WAVE ${F.wave}`, sub, PREP + 0.1);
          else { call(String(4 - step), sub, BEAT + 0.1); G.audio.tone(TICKS[step - 1], 0.12, { type: 'triangle', vol: 0.15 }); }
        }
        if (F.t >= PREP + 3 * BEAT) go();
        this.progress = `${head} · GET READY`;
        return null;
      }
      if (F.phase === 'result') {
        F.t += dt;
        if (F.t >= RESULT) count(F.wave + 1, false);
        this.progress = `${head} · ${F.cleared ? 'CLEARED!' : 'SURVIVED'}`;
        return null;
      }
      // A wave. Away from the line its clock waits (the enemies don't); away too long, the line comes to you.
      let out = away();
      const need = E.waveTime();
      sinceTurn += dt;
      if (out && (outT += dt) >= MOVE_AFTER) {
        plantBeacon(G, beacon, p.pos);
        outT = 0;
        out = false;
        call('THE LINE MOVED', 'Fine. The line comes to you.', MOVED_SHOW);
      }
      if (out && sinceTurn > TURN_AGAIN) { sinceTurn = 0; call('TURN BACK', 'The clock waits for you.', TURN_SHOW); } // no countdown runs mid-wave
      if (!out) F.clock += dt;
      if (!F.push && F.wave > 1 && !F.easier && F.clock < need && F.clock >= need - FINAL_PUSH && !F.cleared) push();
      const secs = Math.ceil(Math.max(0, need - F.clock));
      if (F.push && secs <= 3 && secs > 0 && secs !== tick) { tick = secs; G.audio.tone(TICKS[3 - secs], 0.1, { type: 'square', vol: 0.12 }); }
      const alive = E.ofWave(F.wave), left = Math.ceil(Math.max(0, E.roster() - F.spent) + E.unitsOf(alive) - 1e-6);
      this.progress = out ? `${head} · PAUSED · BACK TO THE LINE` : `${head} · ${F.push ? 'FINAL PUSH · ' : ''}${secs}s · ${left} left`;
      F.cleared = F.spent >= E.roster() && !alive.length;
      if (F.clock < need && !F.cleared) return null;
      if (F.wave === N) {
        if (gary && !gary.dead) { G.fx.emit(gary.pos, 10, { colors: ['#ffffff', '#ffd0f4'], speed: 20, life: 0.8, size: 6 }); E.removeEnemy(gary); G.ui.notify('Gary remembers a dentist appointment. He leaves.', 'info', 3, 1); }
        gary = null;
        return hold(this);
      }
      // Wave over: a bonus for clearing it, a patch for the hull either way, and a breather.
      const bonus = F.cleared ? CLEAR_PAY * F.wave : 0;
      G.score += bonus;
      p.health = Math.min(p.maxHealth, p.health + MEND);
      clearOut();
      call(F.cleared ? `WAVE ${F.wave} CLEARED! +${bonus}` : `WAVE ${F.wave} SURVIVED`, `+${MEND} hull`, RESULT);
      if (F.cleared) G.audio.ding(1);
      Object.assign(F, { phase: 'result', t: 0 });
      return null;
    },
    easier() {
      F.easier++;
      return 'Waves are shorter and smaller now. The enemies are getting tired too.';
    },
    dispose(G) {
      E.frenzy = null;
      E.intros.length = 0; // intros still waiting: their enemies are gone
      if (gary && !gary.dead) E.removeEnemy(gary);
      G.ui.bossBar(null);
      if (!won) G.ui.callout(null);
      G.scene.remove(beacon);
      disposeTree(beacon);
      G.scene.remove(rings);
      disposeTree(rings);
    },
  });
}

// ---------- sightseeing tour: several landmarks in order ----------

export function mkTour(G) {
  const stops = [...BUZZ].sort(() => Math.random() - 0.5).slice(0, 3);
  const f = new THREE.Vector3(G.player.forward.x, 0, G.player.forward.z).normalize();
  let at = G.player.pos.clone().addScaledVector(f, 420);
  const sites = stops.map(([kind, name]) => {
    const g = new THREE.Group();
    const m = makeLandmark(kind, rand(4, 5.5));
    g.add(m);
    g.position.set(at.x, groundAt(G, at.x, at.z) - 2, at.z);
    fitUnderRoof(G, g, m.userData.height);
    G.scene.add(g);
    f.applyAxisAngle(Y, rand(-0.9, 0.9));
    at = at.clone().addScaledVector(f, rand(300, 380));
    return { g, m, name };
  });
  let idx = 0, R = 60;
  const top = new THREE.Vector3();
  const cur = () => sites[idx];
  return objective({
    type: 'tour', reward: 220, noun: 'the next sight',
    title: pick(['Sightseeing Tour', 'The Grand Tour Of Weird Stuff', 'Tourist Trap Express']),
    desc: `Visit ${sites.map((s) => `the ${s.name}`).join(', then ')}. In that order. Photos encouraged.`,
    caps: new Set(['grow', 'approach', 'teleport']),
    signText: ['TOUR', 'NEXT STOP →'],
    target() { const s = cur(); return top.set(s.g.position.x, underRoof(G, s.g.position.x, s.g.position.z, s.g.position.y + s.m.userData.height * s.g.scale.x + 15, 15), s.g.position.z); },
    onUpdate(dt, G) {
      for (const s of sites) { anim(s.g, dt); s.g.rotation.y += dt * 0.2; }
      const s = cur();
      if (s.g.userData.tpos) s.g.userData.tpos.y = groundAt(G, s.g.userData.tpos.x, s.g.userData.tpos.z) - 2;
      const d = G.player.pos.distanceTo(this.target());
      this.progress = `📸 Stop ${idx + 1} / ${sites.length}: the ${s.name}${d < R * 3 ? ' (closer…)' : ''}`;
      if (G.player.dead || d >= R) return null;
      G.fx.sparkle(top, '#ffd23a');
      G.audio.ding(1 + idx * 0.15);
      G.ui.notify(`📸 Snap! The ${s.name}: ${pick(['gorgeous', 'breathtaking', 'mildly unsettling', 'a solid 7/10', 'smaller than on the brochure'])}.`, 'good', 3, 0);
      idx++;
      this.progressed = true;
      return idx >= sites.length ? 'done' : null;
    },
    grow(f) { R *= f; for (const s of sites) s.g.userData.tscale = Math.min((s.g.userData.tscale || 1) * Math.sqrt(f), 3); },
    approach(G, f) { moveToward(G, cur().g, f, 0); },
    teleport(G) { const p = inFront(G, 260), g = cur().g; g.userData.tpos = null; g.position.set(p.x, groundAt(G, p.x, p.z) - 2, p.z); },
    dispose(G) { for (const s of sites) { G.scene.remove(s.g); disposeTree(s.g); } },
  });
}
