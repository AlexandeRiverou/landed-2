// 🛩️ Ace squadron: the Sour Kestrels, three named enemy aces who hunt you every few lands.
// Every ACES.every new lands you reach by flying objectives (not a jump from the dev menu), ACES.delay s after you
// arrive, they come up behind you in a V. They close in together; near you the V breaks into attack runs from three
// sides (the leader straight in, the wingmen scissoring in from left and right), each firing short bursts when its
// nose is on you and pulling away after a pass; then they regroup and come again. Each visit (this.visit) they're
// tougher: more hull, faster, quicker on the trigger, longer bursts. Down one and the others get angry (faster).
// Shoot all three down for the squadron bonus (score only, never coins: not a farm). After ACES.stay s the ones left
// fly home. Regular enemies hold off while they're up (enemies.js maybeSpawn). No visits in Relax, a Boss Rush, a
// campaign chapter, Hold The Line, a boss fight, Flight School or the Prism Vault: a due visit waits until the sky is
// clear. The aces roll no dice of their own while they fly (only spawning them does), so they can't shift the world.
import * as THREE from 'three';
import { makePlane } from './models.js';
import { waterLine } from './world.js';

export const ACES = {
  every: 3,        // new lands (reached by objectives) between visits
  delay: 10,       // s in the land before they show up
  far: 300,        // m behind you they arrive
  above: 25,       // m above you they arrive
  scale: 1.3,      // a bit bigger than a Deck Fighter: easier to see and hit
  slots: [[0, 0, 0], [-24, 2, -20], [24, 2, -20]], // the V: leader, left and right wing (m right, up, ahead of the leader)
  hp: 5, hpPer: 2, hpMax: 17,          // each ace's hull, + per visit
  speed: 64, speedPer: 3, speedMax: 79, // enemy units (Rival Pilot Gary: 62)
  fire: 2.4, firePer: 0.2, fireMin: 1.4, // s between bursts
  burst: 2, burstMax: 4,                 // shots a burst; +1 every second visit
  gap: 0.12, shot: 115, dmg: 6,          // s between a burst's shots, shot speed, damage a shot
  range: 280, nose: 0.85,                // fire only this close, nose this well on you (cos)
  breakAt: 260,    // m: the V breaks into attack runs
  attack: 12,      // s of attack runs, then they regroup
  regroup: 6,      // s regrouping (the leader pulls away, the wingmen catch up), then they close in again
  pass: 45,        // m: a run ends here (or after runMax s), then the ace extends (flies away, climbing) for extend s
  runMax: 7, extend: 3.2,
  side: 55,        // m off to its own side a wingman aims on a run (the scissors), shrinking as it closes
  score: 200, scorePer: 50,  // points an ace (before the streak multiplier), + per visit
  bonus: 500, bonusPer: 250, // all three down, + per visit
  stay: 75,        // s before the ones left fly home
  angry: 1.15,     // × speed for the ones left after a wingmate falls
  home: 700,       // m: flying home, gone this far away
  trail: 0.08,     // s between trail puffs
};

export const SQUAD = {
  name: 'The Sour Kestrels',
  pilots: [
    { name: 'Captain Vinegar', short: 'Vinegar', skin: { body: '#c0282d', wing: '#f2e6d0', accent: '#1d1d26' }, trail: ['#ff5a4a', '#ffd0c8'] },
    { name: 'Lieutenant Gripe', short: 'Gripe', skin: { body: '#2d5fc0', wing: '#f2e6d0', accent: '#ffd23a' }, trail: ['#5a9aff', '#d0e4ff'] },
    { name: 'Lieutenant Huffle', short: 'Huffle', skin: { body: '#3a9a4a', wing: '#f2e6d0', accent: '#ff8a3a' }, trail: ['#5ad06a', '#e0ffd0'] },
  ],
};

const ARRIVE = [
  'The Sour Kestrels are on your tail! Captain Vinegar, Lieutenant Gripe and Lieutenant Huffle. Three aces, zero manners.',
  'The Sour Kestrels are back (visit {n}). They practised. A bit.',
  'Visit {n}: the Sour Kestrels want a rematch. Vinegar is still sour about the last one.',
  'The Sour Kestrels again (visit {n}). Faster, meaner, same bad attitude.',
];
const DOWN = '{name} is down! {left} {are} furious.';
const LAST = '{name} is down! One Kestrel left: {left}.';
const ALL = 'Squadron down! The Sour Kestrels will remember this. +{bonus}';
const HOME = 'The Sour Kestrels are low on fuel and flying home. They\'ll be back.';

// A Kestrel's plane: a Dart (the pointy one) painted in its pilot's colours (see Aces.start). Faces +Z like every enemy.
export function makeAce() {
  const g = new THREE.Group(), p = makePlane('dart');
  p.group.rotation.y = Math.PI;
  g.add(p.group);
  g.userData.spin = [p.prop];
  g.userData.paint = (s) => p.setSkin(s);
  return g;
}

// What a visit brings (visit 1 is the first).
export function visitStats(v) {
  const k = Math.max(0, v - 1);
  return {
    hp: Math.min(ACES.hpMax, ACES.hp + ACES.hpPer * k),
    speed: Math.min(ACES.speedMax, ACES.speed + ACES.speedPer * k),
    fire: Math.max(ACES.fireMin, ACES.fire - ACES.firePer * k),
    burst: Math.min(ACES.burstMax, ACES.burst + Math.floor(k / 2)),
    score: ACES.score + ACES.scorePer * k,
    bonus: ACES.bonus + ACES.bonusPer * k,
  };
}

const UP = new THREE.Vector3(0, 1, 0);
const _w = new THREE.Vector3(), _h = new THREE.Vector3(), _r = new THREE.Vector3();

export class Aces {
  constructor(G) {
    this.G = G;
    this.reset();
  }

  // A fresh run: no lands counted, the next visit is visit 1.
  reset() {
    if (this.squad) this.end(false);
    this.lands = 0;   // new lands reached by objectives this run
    this.visit = 0;   // visits so far this run
    this.due = false; // a visit is waiting for a clear sky
    this.wait = 0;    // s left before it comes
    this.squad = null;
    this.downed = 0;  // whole squadrons shot down this run
  }

  // zones.js: a new land, reached by completing objectives.
  landed() {
    if (++this.lands % ACES.every) return;
    this.due = true;
    this.wait = ACES.delay;
  }

  // May a visit start now?
  ready() {
    const G = this.G, E = G.enemies, o = G.objectives.current;
    return G.started && !G.gameOver && !G.player.dead && !G.relax && !G.rush?.on && !G.campaign?.on && !G.portals?.vault
      && !E.frenzy && E.calmTimer <= 0 && E.spawnTimer < 1e6 && !E.planet() && !o?.calm && !E.list.some((e) => e.boss && !e.dead);
  }

  update(dt) {
    if (this.squad) { this.watch(dt); return; }
    if (!this.due || !this.ready()) return;
    this.wait -= dt;
    if (this.wait <= 0) this.start();
  }

  // Three aces in a V, ACES.far m behind you and ACES.above m up, heading your way. Returns the squad.
  start(visit = this.visit + 1) {
    const G = this.G, E = G.enemies, p = G.player;
    if (this.squad) this.end(false);
    this.due = false;
    this.visit = visit;
    const s = visitStats(visit);
    _h.copy(p.forward).setY(0);
    if (_h.lengthSq() < 1e-6) _h.set(0, 0, 1);
    _h.normalize();
    _r.crossVectors(_h, UP).normalize();
    const at = p.pos.clone().addScaledVector(_h, -ACES.far);
    const g = Math.max(G.terrain.surfaceHeight(at.x, at.z), waterLine());
    at.y = Math.min(Math.max(p.pos.y + ACES.above, g + 45), G.terrain.ceilingHeight(at.x, at.z) - 25);
    const sq = { visit, stats: s, members: [], phase: 'form', t: 0, phaseT: 0, angry: false, fleeing: false, told: 0 };
    SQUAD.pilots.forEach((pilot, i) => {
      const [x, y, z] = ACES.slots[i];
      const pos = at.clone().addScaledVector(_r, x).addScaledVector(UP, y).addScaledVector(_h, z);
      const e = E.spawn('ace', pos, { quiet: true, scale: ACES.scale });
      e.mesh.userData.paint(pilot.skin);
      Object.assign(e, { hp: s.hp, maxHp: s.hp, score: s.score, name: pilot.name, short: pilot.short });
      e.vel.copy(_h).multiplyScalar(s.speed);
      e.ace = { i, pilot, squad: sq, slot: ACES.slots[i], run: 'in', runT: 0, cd: ACES.fire * (0.5 + 0.25 * i), shots: 0, shotT: 0, trailT: 0, counted: false };
      sq.members.push(e);
    });
    this.squad = sq;
    this.watch(0); // the squadron's bar shows the moment they arrive
    G.ui.notify(ARRIVE[Math.min(visit - 1, ARRIVE.length - 1)].replace('{n}', visit), 'warn', 5, 2);
    G.audio.tone(520, 0.5, { type: 'sawtooth', vol: 0.05, slide: -260 });
    return sq;
  }

  // The squad's clock and phases, its losses, the bonus, flying home, and the bar.
  watch(dt) {
    const G = this.G, E = G.enemies, sq = this.squad;
    // Something cleared the sky for good (Relax, a Boss Rush, the Prism Vault): they go quietly.
    if (G.relax || G.rush?.on || G.portals?.vault || G.gameOver) { this.end(false); return; }
    sq.t += dt; sq.phaseT += dt;
    for (const e of sq.members) {
      if (!e.dead || e.ace.counted) continue;
      e.ace.counted = true;
      if (!e.paid) continue; // removed, not shot down (flew home, or cleared)
      const left = sq.members.filter((m) => !m.dead);
      sq.angry = true;
      if (left.length) {
        const names = left.map((m) => m.short).join(' and ');
        G.ui.notify((left.length === 1 ? LAST : DOWN).replace('{name}', e.name).replace('{left}', names).replace('{are}', left.length === 1 ? 'is' : 'are'), 'good', 3, 1);
      }
    }
    const alive = sq.members.filter((m) => !m.dead);
    if (!alive.length) {
      const all = sq.members.every((m) => m.paid);
      if (all) {
        G.score += sq.stats.bonus;
        this.downed++;
        G.ui.notify(ALL.replace('{bonus}', sq.stats.bonus), 'good', 4, 2);
        G.fx.popText(sq.members[sq.members.length - 1].pos, `SQUADRON DOWN +${sq.stats.bonus}`);
        G.audio.tone(660, 0.6, { type: 'triangle', vol: 0.07, slide: 440 });
      }
      this.end(all);
      return;
    }
    if (!sq.fleeing && sq.t >= ACES.stay) {
      sq.fleeing = true;
      sq.phase = 'home';
      G.ui.notify(HOME, 'info', 3, 1);
    }
    if (sq.fleeing) {
      for (const m of alive) if (m.pos.distanceTo(G.player.pos) > ACES.home) E.removeEnemy(m);
    } else {
      const lead = alive[0], d = lead.pos.distanceTo(G.player.pos);
      if (sq.phase === 'form' && d < ACES.breakAt) this.phase('attack');
      else if (sq.phase === 'attack' && sq.phaseT >= ACES.attack) this.phase('regroup');
      else if (sq.phase === 'regroup' && sq.phaseT >= ACES.regroup) this.phase('form');
    }
    if (!E.list.some((e) => e.boss && !e.dead)) {
      const hp = alive.reduce((s, m) => s + Math.max(0, m.hp), 0);
      G.ui.bossBar({ name: `${SQUAD.name} · ${alive.length}/3${sq.visit > 1 ? ` · visit ${sq.visit}` : ''}`, hp, maxHp: sq.stats.hp * 3, note: sq.fleeing ? 'flying home' : '' });
    }
  }

  phase(name) {
    const sq = this.squad;
    sq.phase = name;
    sq.phaseT = 0;
    for (const m of sq.members) { m.ace.run = 'in'; m.ace.runT = 0; }
  }

  // The visit is over (won: all three shot down). Any still up leave without a word.
  end(won) {
    const G = this.G, E = G.enemies, sq = this.squad;
    if (!sq) return;
    this.squad = null;
    for (const m of sq.members) if (!m.dead) E.removeEnemy(m);
    if (!E.list.some((e) => e.boss && !e.dead)) G.ui.bossBar(null);
    sq.won = won;
    this.last = sq; // (for the smoke test)
  }
}

// One ace's move, from Enemies.behave (steer: lerp the velocity toward a target velocity at rate k).
export function flyAce(E, e, toP, dist, dt, steer) {
  const G = E.G, p = G.player, a = e.ace, sq = a.squad, s = sq.stats;
  const speed = s.speed * (sq.angry ? ACES.angry : 1);
  const alive = sq.members.filter((m) => !m.dead), lead = alive[0] || e;
  a.runT += dt;
  if (sq.phase === 'home') {
    steer(_w.copy(toP).setY(0).normalize().multiplyScalar(-speed).setY(18), 1.2);
  } else if (sq.phase === 'form' || sq.phase === 'regroup') {
    if (e === lead) {
      if (sq.phase === 'form') steer(_w.copy(toP).normalize().multiplyScalar(speed), 1.2);
      else steer(_w.copy(toP).setY(0).normalize().multiplyScalar(-speed).setY(12), 1);
    } else {
      // Hold its slot in the V off the leader's heading (whoever leads now: a wing moves up when the leader falls).
      const k = alive.indexOf(e), slot = ACES.slots[Math.min(k, 2)];
      _h.copy(lead.vel).setY(0);
      if (_h.lengthSq() < 1) _h.copy(toP).setY(0);
      _h.normalize();
      _r.crossVectors(_h, UP).normalize();
      _w.copy(lead.pos).addScaledVector(_r, slot[0]).addScaledVector(UP, slot[1]).addScaledVector(_h, slot[2]).sub(e.pos).multiplyScalar(1.5);
      _w.add(_r.copy(lead.vel)); // keep pace with it
      steer(_w.clampLength(0, speed * 1.4), 2.5);
    }
  } else if (a.run !== 'extend') {
    // An attack run: straight in (the leader) or in from its own side (the wings), the side closing as it nears.
    const side = a.slot[0] ? Math.sign(a.slot[0]) * ACES.side * Math.min(1, dist / ACES.breakAt) : 0;
    _r.crossVectors(_h.copy(toP).setY(0).normalize(), UP).normalize();
    _w.copy(p.pos).addScaledVector(_r, side).sub(e.pos).normalize().multiplyScalar(speed);
    steer(_w, 1.6);
    if (dist < ACES.pass || a.runT > ACES.runMax) { a.run = 'extend'; a.runT = 0; }
  } else {
    steer(_w.copy(toP).normalize().multiplyScalar(-speed).setY(10), 1.2);
    if (a.runT > ACES.extend) { a.run = 'in'; a.runT = 0; }
  }
  // Guns: a burst when its nose is on you (in attack runs, and when the V closes in), one shot every ACES.gap s.
  a.cd -= dt;
  const v = e.vel.length();
  if (a.cd <= 0 && !p.dead && sq.phase !== 'home' && sq.phase !== 'regroup' && a.run !== 'extend' && dist < ACES.range && e.vel.dot(toP) > ACES.nose * v * dist) {
    a.cd = s.fire;
    a.shots = s.burst;
    a.shotT = 0;
    G.audio.tone(180, 0.12, { type: 'square', vol: 0.04, slide: -40 });
  }
  if (a.shots > 0 && (a.shotT -= dt) <= 0) {
    a.shots--;
    a.shotT = ACES.gap;
    E.fireOrb(e.pos, _w.copy(p.pos).sub(e.pos), ACES.shot, ACES.dmg, a.pilot.trail[0], 0.6);
  }
  // A thin trail in its pilot's colour, so you can tell the three apart and follow them.
  if ((a.trailT -= dt) <= 0) {
    a.trailT = ACES.trail;
    G.fx.emit(e.pos, 1, { colors: a.pilot.trail, speed: 2, life: 0.9, size: 4 });
  }
}
